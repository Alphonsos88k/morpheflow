"""morpheFlow recipe library: tested helpers the Blender agent calls instead of writing raw geometry code."""

import bpy
from mathutils import Vector

_PRESET_OFFSETS: dict[str, tuple[float, float, float]] = {
    "isometric": (0.7, -0.7, 0.65),
    "three_quarter": (0.65, -0.8, 0.45),
    "front": (0.0, -1.0, 0.25),
    "top": (0.0, -0.15, 1.0),
    "low_angle": (0.45, -0.9, 0.08),
}

_LIGHT_PRESETS: dict[str, list[tuple[str, str, tuple[float, float, float], float, tuple[float, float, float]]]] = {
    "warm_torches": [
        ("Key_Torch", "AREA", (4.0, -3.5, 4.5), 320.0, (1.0, 0.68, 0.38)),
        ("Fill_Cool", "AREA", (-4.5, -2.5, 3.0), 140.0, (0.52, 0.72, 1.0)),
        ("Rim_Back", "AREA", (0.0, 5.0, 4.0), 220.0, (1.0, 0.85, 0.7)),
    ],
    "bright_isometric": [
        ("Key_Sun", "SUN", (4.0, -4.0, 8.0), 3.5, (1.0, 0.96, 0.9)),
        ("Fill_Sky", "AREA", (-5.0, -3.0, 5.0), 240.0, (0.72, 0.88, 1.0)),
        ("Rim_Warm", "AREA", (2.5, 5.0, 4.5), 260.0, (1.0, 0.82, 0.55)),
    ],
    "studio": [
        ("Key_Studio", "AREA", (4.0, -4.0, 5.0), 300.0, (1.0, 0.98, 0.95)),
        ("Fill_Studio", "AREA", (-4.5, -3.0, 3.5), 160.0, (0.85, 0.92, 1.0)),
        ("Rim_Studio", "AREA", (-1.0, 4.5, 4.0), 240.0, (1.0, 1.0, 1.0)),
    ],
    "dramatic": [
        ("Key_Spot", "AREA", (3.5, -3.0, 5.5), 420.0, (1.0, 0.82, 0.64)),
        ("Fill_Shadow", "AREA", (-5.0, -2.0, 2.0), 45.0, (0.35, 0.48, 0.78)),
        ("Rim_Edge", "AREA", (-2.0, 5.0, 3.5), 320.0, (0.85, 0.92, 1.0)),
    ],
}


def _srgb_channel(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def _hex_to_rgba(hex_color: str) -> tuple[float, float, float, float]:
    raw = hex_color.strip().lstrip("#")
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    if len(raw) < 6:
        return (0.8, 0.8, 0.8, 1.0)
    try:
        r = _srgb_channel(int(raw[0:2], 16) / 255.0)
        g = _srgb_channel(int(raw[2:4], 16) / 255.0)
        b = _srgb_channel(int(raw[4:6], 16) / 255.0)
        return (r, g, b, 1.0)
    except ValueError:
        return (0.8, 0.8, 0.8, 1.0)


def _material(
    name: str,
    rgba: tuple[float, float, float, float],
    flat_shaded: bool = False,
) -> bpy.types.Material:
    """Returns a colored Principled BSDF material, reusing it if it already exists."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        if flat_shaded:
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.9
            for spec_key in ("Specular IOR Level", "Specular"):
                if spec_key in bsdf.inputs:
                    bsdf.inputs[spec_key].default_value = 0.1
    return mat


def _ensure_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if not col:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def hello_recipe() -> str:
    """Connection test: adds a red cube resting on a ground plane.

    Returns:
        A short description of what was created.
    """
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    plane = bpy.context.active_object
    plane.name = "Ground"
    plane.data.materials.append(_material("Ground_Grey", (0.5, 0.5, 0.5, 1)))

    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.5))
    cube = bpy.context.active_object
    cube.name = "Red_Cube"
    cube.data.materials.append(_material("Cube_Red", (0.8, 0.05, 0.05, 1)))
    return "Added Red_Cube on Ground."


def setup_scene(
    clear_default: bool = True,
    collections: tuple[str, ...] = ("Subject", "Environment", "Props", "Lights"),
) -> str:
    """Configures metric meter units, optional clean start, and scene collections.

    Args:
        clear_default: When True, removes existing objects from the scene before building.
        collections: Collection names to ensure under the scene root.
    """
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    if clear_default:
        for obj in list(scene.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    for name in collections:
        _ensure_collection(name)
    return f"Scene ready with metric units and collections: {', '.join(collections)}."


def palette_materials(hex_colors: list[str], flat_shaded: bool = False) -> list[str]:
    """Creates reusable Principled BSDF materials from Scene Spec hex colors.

    Args:
        hex_colors: Colors formatted as #RRGGBB or #RGB.
        flat_shaded: When True, uses high roughness and low specular for stylized looks.
    """
    names: list[str] = []
    for idx, hex_str in enumerate(hex_colors, start=1):
        name = f"Palette_{idx}"
        _material(name, _hex_to_rgba(hex_str), flat_shaded=flat_shaded)
        names.append(name)
    return names


def camera_preset(preset: str = "isometric", distance: float = 10.0, lens_mm: float = 50.0) -> str:
    """Creates or updates the active scene camera aimed at the subject origin.

    Args:
        preset: One of isometric, three_quarter, front, top, or low_angle.
        distance: Distance from the origin in meters.
        lens_mm: Focal length in millimeters.
    """
    scene = bpy.context.scene
    cam_obj = bpy.data.objects.get("Scene_Camera")
    if not cam_obj or cam_obj.type != "CAMERA":
        cam_data = bpy.data.cameras.new("Scene_Camera")
        cam_obj = bpy.data.objects.new("Scene_Camera", cam_data)
    if cam_obj.name not in scene.collection.objects:
        scene.collection.objects.link(cam_obj)

    offset = Vector(_PRESET_OFFSETS.get(preset, _PRESET_OFFSETS["isometric"])).normalized()
    cam_obj.location = offset * max(distance, 1.0)
    cam_obj.data.lens = lens_mm
    direction = Vector((0.0, 0.0, 0.8)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    return f"Active camera '{cam_obj.name}' set to '{preset}' ({lens_mm}mm)."


def light_rig(preset: str = "warm_torches") -> str:
    """Creates a three-point lighting rig inside the Lights collection.

    Args:
        preset: One of warm_torches, bright_isometric, studio, or dramatic.
    """
    col = _ensure_collection("Lights")
    rig = _LIGHT_PRESETS.get(preset, _LIGHT_PRESETS["warm_torches"])
    created: list[str] = []
    for name, kind, loc, energy, rgb in rig:
        light_data = bpy.data.lights.new(name=name, type=kind)
        light_data.energy = energy
        light_data.color = rgb
        if kind == "AREA":
            light_data.size = 3.0
        obj = bpy.data.objects.new(name, light_data)
        obj.location = loc
        direction = Vector((0.0, 0.0, 0.8)) - obj.location
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        col.objects.link(obj)
        created.append(name)
    return f"Created light rig '{preset}': {', '.join(created)}."


def apply_render_look(render_mode: str = "full", engine: str = "EEVEE") -> str:
    """Applies full-resolution or pixelated low-res render settings.

    Args:
        render_mode: Either 'full' (1920x1080) or 'low_res' (320x240 crisp pixels).
        engine: Either 'EEVEE' or 'CYCLES'.
    """
    scene = bpy.context.scene
    render = scene.render
    target = engine.upper()
    if target in ("EEVEE", "BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        for candidate in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                render.engine = candidate
                break
            except TypeError:
                continue
    elif target == "CYCLES":
        render.engine = "CYCLES"

    if render_mode == "low_res":
        render.resolution_x = 320
        render.resolution_y = 240
        render.resolution_percentage = 100
        render.filter_size = 0.01
        if render.engine == "CYCLES" and hasattr(scene, "cycles"):
            scene.cycles.use_denoising = False
    else:
        render.resolution_x = 1920
        render.resolution_y = 1080
        render.resolution_percentage = 100
        render.filter_size = 1.5
    return f"Render configured: mode={render_mode}, engine={render.engine}."
