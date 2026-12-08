#!/usr/bin/env python3
"""Render a sheet of the car models in the Kenney kit, top-down.

The point is to see which of the models reads best from a helicopter
view, where the top of the car is what the player mostly looks at.

Usage:
    ROD_PROJECT=<project> blender -b --python tools/compare_cars.py
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

for _extra in (
    os.path.expanduser("~/.local/lib/python3.13/site-packages"),
    os.path.expanduser("~/Library/Python/3.11/lib/python/site-packages"),
):
    if os.path.isdir(_extra) and _extra not in sys.path:
        sys.path.append(_extra)

import bpy
from mathutils import Vector

PROJECT = Path(os.environ.get("ROD_PROJECT", Path.cwd())).resolve()
SRC = PROJECT / "resources" / "source-models" / "Models" / "GLB format"
OUT = Path(tempfile.gettempdir()) / "rod-car-compare"
OUT.mkdir(exist_ok=True)

CARS = [
    "race",
    "race-future",
    "sedan-sports",
    "hatchback-sports",
    "kart-oobi",
    "kart-ooli",
    "police",
    "taxi",
]


def world_bounds(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        if obj.type != "MESH":
            continue
        m = obj.matrix_world
        for v in obj.data.vertices:
            p = m @ v.co
            for i in range(3):
                lo[i] = min(lo[i], p[i])
                hi[i] = max(hi[i], p[i])
    return lo, hi


def render(name: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.engine = "BLENDER_EEVEE"
    sc.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("W")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.55, 0.63, 0.80, 1.0)
    bg.inputs[1].default_value = 0.42

    def area(n, loc, energy, size, color):
        d = bpy.data.lights.new(n, type="AREA")
        d.energy = energy
        d.size = size
        d.color = color
        o = bpy.data.objects.new(n, d)
        sc.collection.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    area("Key", (-7, -4.5, 7.5), 2600, 6, (1, 0.95, 0.86))
    area("Fill", (7.5, 5.5, 5.5), 700, 10, (0.78, 0.86, 1))
    area("Rim", (1.5, 8.5, 3.2), 420, 7, (1, 1, 1))
    area("Top", (0, 0, 13), 500, 12, (1, 0.98, 0.94))

    bpy.ops.import_scene.gltf(filepath=str(SRC / f"{name}.glb"))
    objs = [o for o in bpy.data.objects if o.type == "MESH"]

    # Lay the car down so the camera sees the roof.
    for obj in objs:
        obj.rotation_euler = (-1.5708, 0, 0)

    bpy.context.view_layer.update()
    lo, hi = world_bounds(objs)
    span = max(hi.x - lo.x, hi.y - lo.y)
    factor = 2.6 / span
    for obj in objs:
        obj.scale = (obj.scale.x * factor, obj.scale.y * factor, obj.scale.z * factor)
    bpy.context.view_layer.update()

    lo, hi = world_bounds(objs)
    cx = (hi.x + lo.x) / 2
    cy = (hi.y + lo.y) / 2
    for obj in objs:
        obj.location.x -= cx
        obj.location.y -= cy
        obj.location.z -= lo.z
    bpy.context.view_layer.update()

    cd = bpy.data.cameras.new("C")
    cd.type = "ORTHO"
    cd.ortho_scale = 2.6 * 1.16
    c = bpy.data.objects.new("C", cd)
    sc.collection.objects.link(c)
    c.location = (0, 0, 40)
    c.rotation_euler = (0, 0, 0)
    sc.camera = c

    sc.render.filepath = str(OUT / f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name)


for car in CARS:
    if (SRC / f"{car}.glb").exists():
        render(car)
print("OUT", OUT)
