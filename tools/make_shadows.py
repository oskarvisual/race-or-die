#!/usr/bin/env python3
"""Generate soft drop shadows for the RACE OR DIE vehicle sprites.

The Kenney car kit is rendered top-down without a baked shadow (EEVEE's
shadow catcher is unreliable across Blender versions). Instead the shadow is
derived from the sprite's own silhouette: the alpha channel is offset
down-right, squashed vertically (to imitate a low sun), blurred and tinted
black. The result is a soft, toy-like contact shadow that can be composited
under the vehicle in-game.

Run after tools/render_sprites.py.
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageFilter

PROJECT = Path(__file__).resolve().parents[1]
VEHICLES = PROJECT / "public" / "assets" / "vehicles"

# The sun in the racetrack artwork sits to the upper-left, so shadows fall
# to the lower-right.
OFFSET_X = 14
OFFSET_Y = 16
SQUASH = 0.82          # vertical compression of the silhouette
BLUR_RADIUS = 9
MAX_ALPHA = 110        # keeps the shadow subtle over the bright grass


def make_shadow(src: Path, dst: Path) -> None:
    img = Image.open(src).convert("RGBA")
    w, h = img.size
    alpha = img.getchannel("A")

    # Silhouette = alpha channel of the sprite.
    silhouette = alpha.resize((w, int(h * SQUASH)), Image.LANCZOS)
    sw, sh = silhouette.size
    canvas = Image.new("L", (w, h), 0)
    canvas.paste(silhouette, (0, sh))
    canvas = canvas.filter(ImageFilter.GaussianBlur(BLUR_RADIUS))

    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.putalpha(canvas.point(lambda v: int(v * MAX_ALPHA / 255)))

    shifted = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shifted.paste(shadow, (OFFSET_X, OFFSET_Y))
    shifted.save(dst, optimize=True)


def main() -> int:
    if not VEHICLES.exists():
        print(f"no vehicles dir: {VEHICLES}", file=sys.stderr)
        return 1
    count = 0
    for src in sorted(VEHICLES.glob("car-*.webp")):
        dst = src.with_name(src.stem.replace("car-", "shadow-") + ".webp")
        make_shadow(src, dst)
        print(f"wrote {dst.relative_to(PROJECT)}")
        count += 1
    print(f"generated {count} shadows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
