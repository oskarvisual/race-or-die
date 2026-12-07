#!/usr/bin/env python3
"""Produce a coordinate-gridded version of a track background so that
racing lines can be authored by hand against real pixel positions.

Usage:
    python3 tools/grid_overlay.py 1
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

PROJECT = Path(__file__).resolve().parents[1]
TRACKS = PROJECT / "public" / "assets" / "tracks"

# Grid step in source pixels. 1254 / 12 = 104.5, so a 12x12 grid gives
# handy round numbers.
STEP = 100


def main() -> int:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    folder = TRACKS / f"track-0{n}"
    img = Image.open(folder / "background.webp").convert("RGB")
    W, H = img.size
    draw = ImageDraw.Draw(img, "RGBA")
    for i, x in enumerate(range(0, W + 1, STEP)):
        draw.line([(x, 0), (x, H)], fill=(255, 0, 255, 120), width=2)
        draw.text((x + 4, 4), str(x), fill=(255, 255, 0, 255))
    for i, y in enumerate(range(0, H + 1, STEP)):
        draw.line([(0, y), (W, y)], fill=(255, 0, 255, 120), width=2)
        draw.text((4, y + 4), str(y), fill=(0, 255, 255, 255))
    dest = PROJECT / "tools" / f"grid-0{n}.png"
    img.save(dest)
    print(f"wrote {dest} (grid step {STEP}px)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
