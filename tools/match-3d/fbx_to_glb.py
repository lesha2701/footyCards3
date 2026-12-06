"""Mixamo FBX clips (downloaded "Without Skin", "In Place" off) -> one glb each,
for retarget_clips.py to carry over to the career footballer's rig.

    blender -b -P fbx_to_glb.py -- <out_dir> <clip.fbx> [<clip.fbx> ...]

Each file keeps its armature and its one action, renamed after the file
("left strafe.fbx" -> "left_strafe"); the hips keep their travel (the root
motion the game measures the clip's pace from).
"""
import os
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
out_dir, files = args[0], args[1:]
os.makedirs(out_dir, exist_ok=True)

for path in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, ignore_leaf_bones=True)
    name = os.path.splitext(os.path.basename(path))[0].strip().replace(" ", "_").lower()
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    action = arm.animation_data.action if arm.animation_data else None
    if action is None:
        print("no action in", path)
        continue
    action.name = name
    # Only the armature goes out: no meshes, so the skin is never needed.
    for o in list(bpy.context.scene.objects):
        if o.type not in ("ARMATURE",):
            bpy.data.objects.remove(o, do_unlink=True)
    start, end = (int(round(v)) for v in action.frame_range)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = start, end
    out = os.path.join(out_dir, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", export_animations=True, export_anim_single_armature=True,
        export_force_sampling=True, export_frame_step=1, export_skins=False, export_morph=False,
        export_def_bones=False, export_optimize_animation_size=False, export_apply=False,
        export_animation_mode="ACTIONS",
    )
    print("wrote", out, start, end)
