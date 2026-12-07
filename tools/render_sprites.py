"""RACE OR DIE - asset rendering (Blender).

Runs inside Blender (`blender -b --python tools/render_sprites.py`) and produces
transparent, top-down 2.5D sprites for every 3D source model.

Design notes
------------
* The camera is an orthographic top-down camera looking straight down (-Z).
  This reproduces the "miniature toy photographed from above" look of the
  racetrack backgrounds.
* A consistent 3-point studio light rig is used for every model, so all
  sprites share the same lighting and shadow direction.
* Models are scaled to a common target world size so the relative scale of
  cars, cones, tyres, trees and barriers is physically sensible.
* Car variants recolour ONLY the painted bodywork. The Kenney car kit packs
  body, glass, tyres and lights into a single shared atlas texture
  (`colormap.png`). We clone the atlas, replace only the pixels that the
  body mesh actually samples for its painted panels, and assign the clone to
  the material. Tyres, windows and headlights keep their original pixels -
  there is no global tint anywhere.

Outputs PNG with alpha into public/assets/<category>/.
"""
from __future__ import annotations

import math
import os
import site
import sys
import tempfile
from pathlib import Path

import bpy
import mathutils
from mathutils import Vector

# Blender's bundled interpreter does not include the user site-packages
# directory, where Pillow/numpy are installed. Add it explicitly so the
# atlas manipulation helpers can be imported.
for _extra in (
    site.getusersitepackages(),
    os.path.expanduser("~/.local/lib/python3.13/site-packages"),
    os.path.expanduser("~/Library/Python/3.11/lib/python/site-packages"),
):
    if _extra and os.path.isdir(_extra) and _extra not in sys.path:
        sys.path.append(_extra)

PROJECT = Path(os.environ.get("ROD_PROJECT", Path.cwd())).resolve()
SOURCE = PROJECT / "resources" / "source-models"
OUT = PROJECT / "public" / "assets"

RESOLUTION = 512
CAR_RESOLUTION = 768
SAMPLES = 96


def log(msg: str) -> None:
    print(f"[render_sprites] {msg}", flush=True)


# --------------------------------------------------------------------------
# Scene setup
# --------------------------------------------------------------------------
def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.resolution_x = RESOLUTION
    scene.render.resolution_y = RESOLUTION
    scene.render.resolution_percentage = 100
    for _engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            scene.render.engine = _engine
            break
        except TypeError:
            continue
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    eevee = getattr(scene, "eevee", None)
    if eevee is not None:
        for attr, value in (
            ("taa_render_samples", SAMPLES),
            ("use_gtao", True),
            ("gtao_distance", 3.0),
            ("use_shadows", True),
            ("use_raytracing", True),
        ):
            if hasattr(eevee, attr):
                setattr(eevee, attr, value)


def build_lighting() -> None:
    """Consistent studio 3-point light rig, identical for every sprite."""
    world = bpy.data.worlds.new("Studio")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.62, 0.70, 0.85, 1.0)
        bg.inputs[1].default_value = 0.55

    def area(name: str, loc: tuple, energy: float, size: float, color: tuple):
        data = bpy.data.lights.new(name, type='AREA')
        data.energy = energy
        data.size = size
        data.color = color
        obj = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = loc
        direction = Vector((0.0, 0.0, 0.0)) - Vector(loc)
        obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    # Key light from the upper-left: shadows fall to the lower-right,
    # matching the racetrack art direction.
    area("Key", (-6.0, -5.0, 11.0), 1400.0, 9.0, (1.0, 0.97, 0.90))
    area("Fill", (7.0, 6.0, 7.0), 420.0, 12.0, (0.85, 0.90, 1.0))
    area("Rim", (0.0, 9.0, 4.0), 260.0, 8.0, (1.0, 1.0, 1.0))
    area("Top", (0.0, 0.0, 14.0), 300.0, 14.0, (1.0, 0.98, 0.95))


def add_shadow_catcher(size: float, z: float = 0.0):
    """A transparent plane that catches the model's shadow.

    `z` is the plane's height in world space. Because the camera looks
    straight down, the plane must sit *below* the model to produce a
    believable contact shadow.
    """
    mesh = bpy.data.meshes.new("ShadowCatcher")
    verts = [(-size, -size, z), (size, -size, z), (size, size, z), (-size, size, z)]
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    mesh.update()
    obj = bpy.data.objects.new("ShadowCatcher", mesh)
    bpy.context.scene.collection.objects.link(obj)
    try:
        obj.is_shadow_catcher = True
    except AttributeError:
        pass
    return obj


def fix_imported_materials(objs: list) -> None:
    """Repair materials after an FBX import.

    Some of the Quaternius FBX props import with `Alpha = 0` on the
    Principled BSDF and with a Normal Map node that points at a texture
    that was never embedded in the file. The first makes the object render
    fully transparent, the second breaks shading. Both are repaired here so
    the props render correctly.
    """
    for obj in mesh_objects(objs):
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or not getattr(mat, "use_nodes", False):
                continue
            tree = mat.node_tree
            # Drop normal map nodes without a usable image.
            for node in list(tree.nodes):
                if node.type != 'NORMAL_MAP':
                    continue
                color_input = node.inputs.get("Color")
                has_image = bool(color_input and color_input.links) or bool(
                    getattr(node, "image", None)
                )
                if not has_image:
                    tree.nodes.remove(node)
            for node in tree.nodes:
                if node.type != 'BSDF_PRINCIPLED':
                    continue
                alpha = node.inputs.get("Alpha")
                if alpha is not None and alpha.default_value < 1.0:
                    alpha.default_value = 1.0
                # Some FBX files carry a stray emission colour equal to the
                # base colour; neutralise it so lighting reads correctly.
                emission = node.inputs.get("Emission Color")
                strength = node.inputs.get("Emission Strength")
                if emission is not None and strength is not None:
                    strength.default_value = 0.0


def import_model(path: Path) -> list:
    before = set(bpy.data.objects)
    ext = path.suffix.lower()
    if ext == ".glb":
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path))
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=str(path))
    else:
        raise ValueError(f"unsupported model format: {path}")
    objs = [o for o in bpy.data.objects if o not in before]
    fix_imported_materials(objs)
    return objs


def mesh_objects(objs: list) -> list:
    return [o for o in objs if o.type == 'MESH']


def normalize_scale(objs: list, target: float) -> None:
    """Uniformly scale so the model's largest screen-plane span equals `target`.

    The camera looks straight down -Z, so the visible plane is world X/Y.
    The span is measured there, which for the Kenney car (after it has been
    laid down) is its length.
    """
    meshes = mesh_objects(objs)
    if not meshes:
        return
    bpy.context.view_layer.update()
    pts = []
    for obj in meshes:
        for corner in obj.bound_box:
            pts.append(obj.matrix_world @ Vector(corner))
    if not pts:
        return
    span = max(max(p.x for p in pts) - min(p.x for p in pts),
               max(p.y for p in pts) - min(p.y for p in pts))
    if span <= 0:
        return
    factor = target / span
    for obj in meshes:
        obj.scale = (obj.scale.x * factor, obj.scale.y * factor, obj.scale.z * factor)
    bpy.context.view_layer.update()


def place_on_ground(objs: list) -> None:
    """Drop the model so its base rests on Z=0 and it is centred on X/Y."""
    meshes = mesh_objects(objs)
    if not meshes:
        return
    bpy.context.view_layer.update()
    pts = []
    for obj in meshes:
        for corner in obj.bound_box:
            pts.append(obj.matrix_world @ Vector(corner))
    if not pts:
        return
    min_z = min(p.z for p in pts)
    cx = (max(p.x for p in pts) + min(p.x for p in pts)) / 2.0
    cy = (max(p.y for p in pts) + min(p.y for p in pts)) / 2.0
    for obj in meshes:
        obj.location.x -= cx
        obj.location.y -= cy
        obj.location.z -= min_z
    bpy.context.view_layer.update()


def setup_camera(target_size: float, margin: float = 1.32) -> None:
    cam_data = bpy.data.cameras.new("TopCam")
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = target_size * margin
    cam_data.clip_start = 0.01
    cam_data.clip_end = 300.0
    cam = bpy.data.objects.new("TopCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (0.0, 0.0, 40.0)
    cam.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.scene.camera = cam


def rotate_model(objs: list, axis: str, degrees: float) -> None:
    """Rotate the imported model around a world axis through the origin.

    The rotation is applied to `rotation_euler` (not baked into
    `matrix_world`) so that later scaling of `obj.scale` keeps the rotation
    intact.
    """
    from mathutils import Euler
    meshes = mesh_objects(objs)
    if not meshes:
        return
    # Rotation is applied about the model centre, so first move the origin
    # to the centre of the bounding box.
    bpy.context.view_layer.update()
    pts = []
    for obj in meshes:
        for corner in obj.bound_box:
            pts.append(obj.matrix_world @ Vector(corner))
    if not pts:
        return
    cx = (max(p.x for p in pts) + min(p.x for p in pts)) / 2.0
    cy = (max(p.y for p in pts) + min(p.y for p in pts)) / 2.0
    cz = (max(p.z for p in pts) + min(p.z for p in pts)) / 2.0
    for obj in meshes:
        obj.location = (obj.location.x - cx, obj.location.y - cy, obj.location.z - cz)

    idx = {'X': 0, 'Y': 1, 'Z': 2}[axis]
    for obj in meshes:
        euler = Euler(obj.rotation_euler, 'XYZ')
        euler[idx] += math.radians(degrees)
        obj.rotation_euler = euler
    bpy.context.view_layer.update()


def render_to(path: Path, resolution: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    log(f"wrote {path.relative_to(PROJECT)}")


# --------------------------------------------------------------------------
# Car variants
# --------------------------------------------------------------------------
CAR_COLORS = {
    "red": (0.80, 0.10, 0.09),
    "blue": (0.09, 0.24, 0.72),
    "green": (0.08, 0.50, 0.18),
    "yellow": (0.95, 0.72, 0.05),
    "orange": (0.93, 0.38, 0.03),
    "purple": (0.42, 0.12, 0.60),
    "white": (0.93, 0.93, 0.91),
    "black": (0.09, 0.09, 0.10),
}

# Atlas swatches (32x32 grid in the 512x512 colormap) that hold the painted
# bodywork of the Kenney `race` car, expressed as (col, row-from-bottom).
#
# Derived from the UV footprint of the body mesh and verified visually with
# tools/debug_swatches.py:
#   (13,8..11)  - the main body panels (hood, roof, sills, bumpers)
#   (7,4..7)    - the nose panel and the lower flanks
#
# Wheels, glass and lights are deliberately excluded:
#   tyres use (5,4..7); glass uses (1,2)/(1,3); headlights use (9,8..11).
# Those swatches are never recoloured, so tyres stay black, windows stay
# clear and lights keep their own colour.
PAINT_SWATCHES = [
    (13, 8), (13, 9), (13, 10), (13, 11),
    (7, 4), (7, 5), (7, 6), (7, 7),
]


def swatch_rect(cell: tuple[int, int]) -> tuple[int, int, int, int]:
    """(col, row-from-bottom) -> pixel rect (x0, y0, x1, y1) from top-left."""
    col, row = cell
    x0 = col * 32
    y0 = (15 - row) * 32
    return (x0, y0, x0 + 32, y0 + 32)


def recolor_atlas(base_image, color, rects):
    """Clone the atlas, replacing only the given swatch rectangles."""
    import numpy as np
    arr = np.array(base_image.convert("RGBA")).copy()
    for (x0, y0, x1, y1) in rects:
        region = arr[y0:y1, x0:x1, :3].astype(np.float32)
        lum = region.mean(axis=2)
        shade = np.clip(lum / max(lum.mean(), 1e-5), 0.6, 1.4)
        target = np.array(color, dtype=np.float32) * 255.0
        arr[y0:y1, x0:x1, :3] = np.clip(
            target[None, None, :] * shade[:, :, None], 0, 255
        ).astype(np.uint8)
    from PIL import Image
    return Image.fromarray(arr, mode="RGBA")


def render_car_variants(model_path: Path, out_dir: Path, target_size: float) -> None:
    from PIL import Image as PILImage

    atlas_path = model_path.parent / "Textures" / "colormap.png"
    base_atlas = PILImage.open(atlas_path).convert("RGBA")
    rects = [swatch_rect(c) for c in PAINT_SWATCHES]

    for name, color in CAR_COLORS.items():
        reset_scene()
        build_lighting()
        objs = import_model(model_path)
        # The Kenney car is modelled with its length along Z, its width along
        # X and its roof facing +Y. Laying it down by -90 deg about X maps
        # length -> world Y (screen up), width -> world X (screen right) and
        # roof -> world -Z (towards the camera). The nose then points up the
        # screen, which is the convention used for the in-game sprite (the
        # car drives "north").
        rotate_model(objs, 'X', -90.0)
        normalize_scale(objs, target_size)
        place_on_ground(objs)

        new_atlas = recolor_atlas(base_atlas, color, rects)
        tmp_atlas = Path(tempfile.gettempdir()) / f"rod-colormap-{name}.png"
        new_atlas.save(tmp_atlas)

        for obj in mesh_objects(objs):
            for slot in obj.material_slots:
                mat = slot.material
                if mat is None or not getattr(mat, "use_nodes", False):
                    continue
                for node in mat.node_tree.nodes:
                    if node.type == 'TEX_IMAGE':
                        node.image = bpy.data.images.load(str(tmp_atlas), check_existing=False)
                        node.image.name = f"colormap_{name}"

        # No shadow catcher: EEVEE's shadow-catcher support is unreliable
        # across Blender versions and the catcher plane renders opaque.
        # Soft contact shadows are generated from the sprite silhouette by
        # tools/make_shadows.py instead.
        setup_camera(target_size)
        render_to(out_dir / f"car-{name}.png", CAR_RESOLUTION)


# --------------------------------------------------------------------------
# Props
# --------------------------------------------------------------------------
# Each prop is authored standing up in the source kit; a top-down camera only
# sees it properly once it has been laid down. `axis`/`degrees` describe the
# rotation applied before rendering, and `target` is the world size of the
# longest screen-plane dimension.
PROPS = [
    # (source, output, target size, resolution, lay-down rotation)
    ("ConcreteBarrier.obj", "concrete-barrier.png", 6.0, 512, ('X', -90.0)),
    ("TrafficCone.fbx", "traffic-cone.png", 2.0, 384, ('X', -90.0)),
    ("Debris_Tires.fbx", "tires.png", 2.8, 512, ('X', -90.0)),
    ("Resource_PineTree_Group.fbx", "pine-tree.png", 5.4, 512, ('X', -90.0)),
    ("Normal Trees.fbx", "tree.png", 4.2, 512, ('X', -90.0)),
]


def render_props() -> None:
    for src_name, out_name, target, res, rot in PROPS:
        src = SOURCE / src_name
        if not src.exists():
            log(f"SKIP missing {src_name}")
            continue
        reset_scene()
        build_lighting()
        objs = import_model(src)
        rotate_model(objs, rot[0], rot[1])
        normalize_scale(objs, target)
        place_on_ground(objs)
        setup_camera(target)
        render_to(OUT / "environment" / out_name, res)


def main() -> None:
    log(f"project: {PROJECT}")
    car_source = SOURCE / "Models" / "GLB format" / "race.glb"
    if car_source.exists():
        render_car_variants(car_source, OUT / "vehicles", 2.6)
    else:
        log(f"SKIP missing car source {car_source}")
    render_props()
    log("done")


if __name__ == "__main__":
    main()
