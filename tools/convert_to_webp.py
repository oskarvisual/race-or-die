#!/usr/bin/env python3
"""Convert the rendered sprites to WebP.

The renderer writes PNGs because Blender's alpha handling is simplest
with PNG. The game only needs the images, and WebP is several times
smaller at the same quality, so the PNGs are converted and removed once
they have been rendered.

The contact shadows are generated from the car's alpha channel, so this
runs after tools/make_shadows.py.

Usage:
    python3 tools/convert_to_webp.py
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
ASSETS = PROJECT / "public" / "assets"

# The folders whose PNGs are converted.
FOLDERS = ["vehicles", "environment", "tracks"]


def convert(path: Path, quality: int) -> None:
    with Image.open(path) as img:
        if img.mode not in ("RGBA", "RGB"):
            return
        dst = path.with_suffix(".webp")
        img.save(dst, "WEBP", quality=quality, method=6)
    path.unlink()


def main() -> int:
    count = 0
    for folder in FOLDERS:
        base = ASSETS / folder
        if not base.exists():
            continue
        for src in sorted(base.rglob("*.png")):
            if src.name == "thumbnail.png":
                continue
            # The track backgrounds are large; they get a higher quality
            # so that the fine detail of the artwork survives.
            quality = 95 if "tracks" in folder else 92
            convert(src, quality)
            count += 1
    print(f"converted {count} images to WebP")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
