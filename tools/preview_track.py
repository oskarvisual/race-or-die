#!/usr/bin/env python3
"""Render a debugging overlay of a track: the mask, the derived racing line,
the checkpoints, the start grid and the barrier outline, drawn on top of the
original background image.

Usage:
    python3 tools/preview_track.py 1
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

PROJECT = Path(__file__).resolve().parents[1]
TRACKS = PROJECT / "public" / "assets" / "tracks"


def main() -> int:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    folder = TRACKS / f"track-0{n}"
    bg = Image.open(folder / "background.webp").convert("RGBA")
    W, H = bg.size

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    coll = json.loads((folder / "collisions.json").read_text())
    for barrier in coll.get("barriers", []):
        pts = [(p["x"] * W, p["y"] * H) for p in barrier["points"]]
        if len(pts) > 2:
            draw.line(pts + [pts[0]], fill=(255, 0, 255, 220), width=3)

    wp = json.loads((folder / "waypoints.json").read_text())["waypoints"]
    pts = [(p["x"] * W, p["y"] * H) for p in wp]
    if len(pts) > 1:
        draw.line(pts, fill=(0, 200, 255, 255), width=4)

    cps = json.loads((folder / "checkpoints.json").read_text())["checkpoints"]
    for i, c in enumerate(cps):
        r = c["r"] * W
        x, y = c["x"] * W, c["y"] * H
        draw.ellipse([x - r, y - r, x + r, y + r], outline=(255, 255, 0, 230), width=3)
        draw.text((x - 6, y - 8), str(i), fill=(255, 255, 255, 255))

    cfg = json.loads((folder / "track.config.json").read_text())
    sx = cfg["startLine"]["x"] * W
    sy = cfg["startLine"]["y"] * H
    draw.ellipse([sx - 18, sy - 18, sx + 18, sy + 18], outline=(255, 80, 80, 255), width=5)

    for g in cfg["startGrid"]:
        gx, gy = g["x"] * W, g["y"] * H
        draw.rectangle([gx - 16, gy - 16, gx + 16, gy + 16], outline=(80, 255, 120, 255), width=3)

    out = bg.copy()
    out.alpha_composite(overlay)
    dest = PROJECT / "tools" / f"preview-track-0{n}.png"
    out.convert("RGB").save(dest)
    print(f"wrote {dest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
