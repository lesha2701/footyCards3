import bpy, sys, os, glob
argv = sys.argv[sys.argv.index('--')+1:]
src_root, out_root = argv[0], argv[1]
files = [p for p in glob.glob(os.path.join(src_root,'**','*.fbx'), recursive=True)]
for p in files:
    rel = os.path.relpath(p, src_root).replace(chr(92),'/')
    out = os.path.join(out_root, rel[:-4].replace('/','__').replace(' ','_') + '.glb')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.fbx(filepath=p, automatic_bone_orientation=False, ignore_leaf_bones=False)
    except Exception as e:
        print('IMPORT FAIL', rel, e); continue
    is_anim = '/Animations/' in rel and 'Avatar' not in rel
    if is_anim:
        for o in list(bpy.data.objects):
            if o.type == 'MESH': bpy.data.objects.remove(o, do_unlink=True)
    acts = [a.name for a in bpy.data.actions]
    try:
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True,
            export_animation_mode='ACTIONS', export_force_sampling=True, export_apply=False,
            export_yup=True, export_skins=True, export_image_format='AUTO')
        print('OK', rel, 'actions', acts, 'objs', len(bpy.data.objects))
    except Exception as e:
        print('EXPORT FAIL', rel, e)
