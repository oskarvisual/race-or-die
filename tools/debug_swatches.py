"""Debug helper: render the Kenney `race` car with each atlas swatch replaced
by a distinct saturated colour, so the painted-body regions can be identified
visually. Not part of the game build.

Usage: blender -b --python tools/debug_swatches.py
"""
import os
import sys
import site
import tempfile
from pathlib import Path

# Blender's bundled interpreter omits the user site-packages directory.
for _extra in (
    site.getusersitepackages(),
    os.path.expanduser("~/.local/lib/python3.13/site-packages"),
    os.path.expanduser("~/Library/Python/3.11/lib/python/site-packages"),
):
    if _extra and os.path.isdir(_extra) and _extra not in sys.path:
        sys.path.append(_extra)

import bpy
import numpy as np
from PIL import Image

PROJECT = Path(os.environ.get("ROD_PROJECT", Path.cwd())).resolve()
SRC = PROJECT / "resources" / "source-models" / "Models" / "GLB format"
OUT = Path(tempfile.gettempdir()) / "rod-swatch-debug"
OUT.mkdir(exist_ok=True)

SWATCHES = [(7, 4), (7, 5), (7, 6), (7, 7), (13, 8), (13, 9), (13, 10), (13, 11),
             (1, 2), (1, 3), (5, 4), (9, 8)]
HUES = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0), (255, 0, 255),
        (0, 255, 255), (255, 128, 0), (128, 0, 255), (0, 128, 0), (128, 255, 0),
        (0, 0, 128), (255, 128, 128)]

atlas = Image.open(SRC / "Textures" / "colormap.png").convert("RGBA")
arr = np.array(atlas).copy()
for (col, row), hue in zip(SWATCHES, HUES):
    x0, y0 = col * 32, (15 - row) * 32
    arr[y0:y0 + 32, x0:x0 + 32, :3] = hue

tmp = Path(tempfile.gettempdir()) / "rod-swatch-debug.png"
Image.fromarray(arr, mode="RGBA").save(tmp)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.resolution_x = scene.render.resolution_y = 512
for _engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try:
        scene.render.engine = _engine
        break
    except TypeError:
        continue
scene.view_settings.view_transform = 'Standard'

world = bpy.data.worlds.new("W")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.7, 0.75, 0.85, 1)

ld = bpy.data.lights.new("K", type='AREA')
ld.energy = 1500
ld.size = 10
lo = bpy.data.objects.new("K", ld)
scene.collection.objects.link(lo)
lo.location = (-5, -5, 10)
from mathutils import Vector
lo.rotation_euler = (Vector((0, 0, 0)) - Vector(lo.location)).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.import_scene.gltf(filepath=str(SRC / "race.glb"))
for obj in bpy.data.objects:
    if obj.type == 'MESH':
        for slot in obj.material_slots:
            for node in slot.material.node_tree.nodes:
                if node.type == 'TEX_IMAGE':
                    node.image = bpy.data.images.load(str(tmp), check_existing=False)

cam_d = bpy.data.cameras.new("C")
cam_d.type = 'ORTHO'
cam_d.ortho_scale = 3.2
cam = bpy.data.objects.new("C", cam_d)
scene.collection.objects.link(cam)
cam.location = (0, 0, 20)
cam.rotation_euler = (0, 0, 0)
scene.camera = cam

scene.render.filepath = str(OUT / "swatches.png")
bpy.ops.render.render(write_still=True)
print("SWATCH_DEBUG_WRITTEN", OUT / "swatches.png")
