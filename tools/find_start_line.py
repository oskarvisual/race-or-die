#!/usr/bin/env python3
"""Locate the start/finish line on a racetrack background.

The start/finish line is a narrow band of alternating black and white
squares painted across the road. It is found by counting, for every
column of the lower half of the image, how many *pure white* pixels it
contains. The white squares of the checkerboard are the brightest thing
on the track surface, so the columns of the band stand out clearly
against the road.

Usage:
    python3 tools/find_start_line.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
TRACKS = PROJECT / "public" / "assets" / "tracks"
MASKS = PROJECT / "tools" / "track-masks"


def find(src: np.ndarray) -> tuple[int, int]:
    """Return the (x, y) of the centre of the start/finish band."""
    h, w = src.shape[:2]
    lum = src.astype(np.float64).mean(axis=2)
    white = lum > 235
    dark = lum < 95

    # Only the lower half of the image is searched: the start straight is
    # always at the bottom of these tracks.
    lower = int(h * 0.62)

    # The checkerboard is the only thing on the track that alternates
    # between pure white and pure dark over and over. Counting the
    # alternations per column finds it; the white kerb and the painted
    # grid boxes do not alternate.
    alternations = np.zeros((h, w), dtype=int)
    for y in range(1, h):
        alternations[y] = (
            (white[y] & dark[y - 1]) | (dark[y] & white[y - 1])
        ).astype(int)
    counts = alternations[lower:].sum(axis=0)

    # The checkerboard also has a lot of pure white pixels: the white
    # squares are the brightest thing on the track. Combine the two
    # signals so that neither the kerb nor the grandstand wins.
    white_counts = white[lower:].sum(axis=0)
    combined = counts.astype(np.float64) * np.minimum(white_counts, 60)
    counts = combined.astype(int)

    # The checkerboard band is a narrow group of adjacent columns that
    # all score high. Find the best group.
    order = np.argsort(counts)[::-1]
    best_x = int(order[0])
    if counts[best_x] < 8:
        return w // 2, int(h * 0.78)

    # Collect the columns that score at least 80% of the best, and that
    # are close to the best column.
    threshold = counts[best_x] * 0.8
    cols = [x for x in range(w) if counts[x] >= threshold]
    # Keep the run that contains the best column.
    runs: list[list[int]] = []
    for x in sorted(cols):
        if runs and x - runs[-1][-1] <= 3:
            runs[-1].append(x)
        else:
            runs.append([x])
    run = max(runs, key=lambda r: (len(r), r[0]))
    centre_x = int(np.mean(run))

    # The vertical extent of the band. The checkerboard alternates
    # bright and dark with a short pitch, so the band is the stretch of
    # the column where the luminance changes sign most often.
    col = lum[:, centre_x]
    bright = col > 190
    dark = col < 110
    alternations = np.zeros(h, dtype=int)
    for y in range(1, h):
        if (bright[y] and dark[y - 1]) or (dark[y] and bright[y - 1]):
            alternations[y] = 1
    # Smooth the alternation count over a 40 pixel window.
    window = np.convolve(alternations, np.ones(41, dtype=int), mode="same")
    window[:lower] = 0
    # The band is the run of rows around the peak where the alternation
    # count is high; its centre is the middle of the start line.
    peak = int(np.argmax(window))
    threshold = window[peak] * 0.5
    rows = np.nonzero(window >= threshold)[0]
    rows = rows[rows >= lower]
    if len(rows) == 0:
        return centre_x, peak
    band_y = int(np.median(rows))
    return centre_x, band_y


def main() -> int:
    for n in (1, 2, 3):
        path = TRACKS / f"track-0{n}" / "background.png"
        src = np.array(Image.open(path).convert("RGB"))
        x, y = find(src)
        print(f"track-0{n}: start line at source ({x}, {y})")
        crop = Image.open(path).convert("RGB").crop(
            (max(0, x - 130), max(0, y - 130), x + 130, y + 130)
        ).resize((390, 390), Image.LANCZOS)
        crop.save(PROJECT / "tools" / f"startline-0{n}.png")

        # Write the corrected start line back into the mask metadata.
        meta_path = MASKS / f"track-0{n}.json"
        if meta_path.exists():
            meta = json.loads(meta_path.read_text())
            meta["startLineSource"] = [x, y]
            meta["startLineMask"] = [
                int(round(x / meta.get("maskScale", 4))),
                int(round(y / meta.get("maskScale", 4))),
            ]
            meta_path.write_text(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
