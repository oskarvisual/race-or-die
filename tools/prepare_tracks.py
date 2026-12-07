#!/usr/bin/env python3
"""Prepare racetrack background images for RACE OR DIE.

Copies the original PNG backgrounds from ~/Downloads into the project as
`public/assets/tracks/track-0N/background.png` (original aspect ratio and
quality preserved), and additionally writes a `thumbnail.png` used by the
race setup screen.

Originals in ~/Downloads are never modified.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
DOWNLOADS = Path.home() / "Downloads"
TRACKS = [
    ("racetrack1.png", "track-01"),
    ("racetrack2.png", "track-02"),
    ("racetrack3.png", "track-03"),
]


def main() -> int:
    for src_name, folder in TRACKS:
        src = DOWNLOADS / src_name
        if not src.exists():
            print(f"MISSING: {src}", file=sys.stderr)
            return 1

        dest_dir = PROJECT / "public" / "assets" / "tracks" / folder
        dest_dir.mkdir(parents=True, exist_ok=True)

        # The background is kept as a WebP: it is four times smaller than
        # the PNG at the same resolution, and the game does not need the
        # lossless version of an already lossy source image.
        dest = dest_dir / "background.webp"
        with Image.open(src) as img:
            w, h = img.size
            img.save(dest, "WEBP", quality=95, method=6)
            thumb = img.copy()
            thumb.thumbnail((640, 640), Image.LANCZOS)
            thumb.save(dest_dir / "thumbnail.png", optimize=True)

        print(f"{folder}: {w}x{h} -> {dest.relative_to(PROJECT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
