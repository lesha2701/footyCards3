"""AA Soccer takes -> one glb (armature only, every wanted take an action)."""
import bpy, sys
args = sys.argv[sys.argv.index('--')+1:]
src, out, want = args[0], args[1], args[2].split(',')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src, automatic_bone_orientation=False, ignore_leaf_bones=True)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
for o in list(bpy.context.scene.objects):
    if o.type != 'ARMATURE': bpy.data.objects.remove(o, do_unlink=True)
keep = {}
for a in list(bpy.data.actions):
    short = a.name.split('|')[1].replace('AA_Soccer_', '') if '|' in a.name else a.name
    if short in want: a.name = short; a.use_fake_user = True; keep[short] = a
    else: bpy.data.actions.remove(a)
print('kept', len(keep), sorted(keep))
print('missing', [w for w in want if w not in keep])
arm.animation_data_create()
arm.animation_data.action = next(iter(keep.values()))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_force_sampling=True,
    export_frame_step=1, export_skins=False, export_morph=False, export_def_bones=False, export_apply=False,
    export_optimize_animation_size=False, export_animation_mode='ACTIONS', export_anim_single_armature=True)
print('done')
