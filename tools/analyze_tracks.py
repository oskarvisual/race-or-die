#!/usr/bin/env python3
"""Analyse the RACE OR DIE racetrack backgrounds.

The tracks are prerendered artwork, so the playable surface has to be
recovered from the pixels. This script classifies every pixel of a track
background into surface types (asphalt, kerb, grass, sand, ...) and writes
a low resolution mask that the track generator turns into collision
polygons, checkpoints and AI waypoints.

Usage:
    python3 tools/analyze_tracks.py

Masks are written to tools/track-masks/track-0N.png (1 mask pixel = 8x8
source pixels) together with a JSON description.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
TRACKS = PROJECT / "public" / "assets" / "tracks"
OUT = PROJECT / "tools" / "track-masks"
SCALE = 4  # one mask pixel per 4x4 source pixels

# Surface class ids -> names.
SURFACES = {
    0: "void",
    1: "asphalt",
    2: "kerb",
    3: "grass",
    4: "sand",
}
ID = {name: idx for idx, name in SURFACES.items()}

PALETTE = {
    "void": (0, 0, 0),
    "asphalt": (220, 40, 40),
    "kerb": (255, 150, 20),
    "grass": (30, 190, 60),
    "sand": (40, 90, 240),
}


def classify(px: np.ndarray) -> np.ndarray:
    """Classify an HxWx3 uint8 array into surface class ids."""
    r = px[..., 0].astype(np.int16)
    g = px[..., 1].astype(np.int16)
    b = px[..., 2].astype(np.int16)
    mx = px.max(axis=-1).astype(np.int16)
    mn = px.min(axis=-1).astype(np.int16)
    sat = mx - mn

    out = np.zeros(px.shape[:2], dtype=np.uint8)

    # Sand / gravel: warm and bright, moderately saturated.
    sand = (r > 150) & (g > 115) & (b < 170) & (r > b + 30) & (sat > 20)
    out[sand] = ID["sand"]

    # Grass: green clearly dominant.
    grass = (g > r + 10) & (g > b + 10) & (g > 50)
    out[grass] = ID["grass"]

    # Asphalt: dark and low-saturation.
    asphalt = (mx < 140) & (sat < 48) & (mn < 115)
    out[asphalt] = ID["asphalt"]

    # Kerb: the saturated red rumble strips that line the circuit.
    kerb_red = (r > 135) & (g < 100) & (b < 100) & (r > g + 65)
    out[kerb_red] = ID["kerb"]

    # The white halves of the kerbs read as very bright neutral pixels;
    # keep them on the road so the kerb band stays continuous.
    kerb_white = (mn > 190) & (sat < 45)
    out[kerb_white & (out == ID["grass"])] = ID["asphalt"]

    # Road markings: the dashed white centre lines and the painted grid
    # boxes on the start straight are white or light grey paint on the
    # road. They must not punch holes in the drivable area, so any bright
    # neutral pixel that sits inside a road neighbourhood becomes road.
    paint = (mn > 150) & (sat < 40)
    near_road = (
        (out == ID["asphalt"]) | (out == ID["kerb"])
        | np.roll((out == ID["asphalt"]) | (out == ID["kerb"]), 1, axis=0)
        | np.roll((out == ID["asphalt"]) | (out == ID["kerb"]), -1, axis=0)
        | np.roll((out == ID["asphalt"]) | (out == ID["kerb"]), 1, axis=1)
        | np.roll((out == ID["asphalt"]) | (out == ID["kerb"]), -1, axis=1)
    )
    out[paint & near_road] = ID["asphalt"]

    return out


def find_start_line(mask: np.ndarray, src: np.ndarray) -> tuple[int, int]:
    """Locate the checkered start/finish band in mask coordinates.

    The band is a run of alternating pure black and pure white squares that
    sits on the road. The start straight is in the lower part of every
    track, so the search is restricted there.
    """
    H, W = mask.shape[:2]
    white = (src[..., 0] > 232) & (src[..., 1] > 232) & (src[..., 2] > 232)
    black = (src[..., 0] < 26) & (src[..., 1] < 26) & (src[..., 2] < 26)

    def shift(a: np.ndarray, dy: int, dx: int) -> np.ndarray:
        out = np.zeros_like(a)
        ys = slice(max(0, dy), H + min(0, dy))
        yd = slice(max(0, -dy), H + min(0, -dy))
        xs = slice(max(0, dx), W + min(0, dx))
        xd = slice(max(0, -dx), W + min(0, -dx))
        out[yd, xd] = a[ys, xs]
        return out

    near_black = shift(black, 1, 0) | shift(black, 0, 1)
    checker = white & near_black
    on_road = (mask == ID["asphalt"]) | (mask == ID["kerb"])
    cand = checker & on_road
    lower = np.zeros_like(cand)
    lower[int(H * 0.55):] = True
    cand = cand & lower

    col_scores = cand.sum(axis=0)
    row_scores = cand.sum(axis=1)
    best_col = int(np.argmax(col_scores))
    best_row = int(np.argmax(row_scores))
    if col_scores[best_col] >= row_scores[best_row]:
        ys = np.nonzero(cand[:, best_col])[0]
        if len(ys) == 0:
            return W // 2, int(H * 0.78)
        return best_col, int(ys.mean())
    xs = np.nonzero(cand[best_row, :])[0]
    if len(xs) == 0:
        return W // 2, int(H * 0.78)
    return int(xs.mean()), best_row


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for n in (1, 2, 3):
        folder = TRACKS / f"track-0{n}"
        img = Image.open(folder / "background.webp").convert("RGB")
        a = np.array(img)
        H, W = a.shape[:2]
        small = np.array(img.resize((W // SCALE, H // SCALE), Image.LANCZOS))
        mask = classify(small)
        sx, sy = find_start_line(mask, small)

        pal = np.zeros((256, 3), dtype=np.uint8)
        for name, idx in ID.items():
            pal[idx] = PALETTE[name]
        out = Image.fromarray(mask, mode="P")
        out.putpalette(pal.reshape(-1))
        out.save(OUT / f"track-0{n}.png")

        counts = {SURFACES[i]: int((mask == i).sum()) for i in SURFACES}
        meta = {
            "source": f"public/assets/tracks/track-0{n}/background.webp",
            "sourceSize": [W, H],
            "maskSize": [W // SCALE, H // SCALE],
            "maskScale": SCALE,
            "startLineMask": [sx, sy],
            "startLineSource": [sx * SCALE, sy * SCALE],
            "surfacePixels": counts,
        }
        (OUT / f"track-0{n}.json").write_text(json.dumps(meta, indent=2))
        print(f"track-0{n}: start line mask=({sx},{sy}) source=({sx*SCALE},{sy*SCALE})")
        print("   ", counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
