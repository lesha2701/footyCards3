"""The Meshy beach footballer onto the footballer's skeleton (footballer-hq.glb).

blender -b -P rig.py -- <hq.glb> <meshy.glb> <out.glb> [faces]

1. The Meshy mesh decimated, scaled to the footballer's height, feet on the ground.
2. Its arms' A-pose angle measured; the footballer posed the same way, his meshes evaluated.
3. Weights copied from them (nearest face, interpolated), four a vertex, normalized.
4. The rest made the A-pose, the arms posed back up, the mesh baked into the T-pose; rest back.
5. Faces split by the texture: white cloth -> Shirt (above the waist) / Shorts, dark on the head
   top -> Hair, the rest -> Body (bare skin, barefoot).
"""
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
HQ, MESHY, OUT = args[0], args[1], args[2]
FACES = int(args[3]) if len(args) > 3 else 16000

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=HQ)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
hq_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('HQ_')]
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o not in hq_meshes:
        bpy.data.objects.remove(o)
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=MESHY)
new = next(o for o in bpy.data.objects if o not in before and o.type == 'MESH')
new.name = 'BS_Body'
ctx = bpy.context


def activate(o):
    bpy.ops.object.mode_set(mode='OBJECT') if ctx.object and ctx.object.mode != 'OBJECT' else None
    for x in ctx.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    ctx.view_layer.objects.active = o


# 1. decimate, apply transforms, fit.
activate(new)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
d = new.modifiers.new('dec', 'DECIMATE')
d.ratio = FACES / len(new.data.polygons)
bpy.ops.object.modifier_apply(modifier='dec')


def world_pts(o):
    m = o.matrix_world
    return np.array([tuple(m @ v.co) for v in o.data.vertices])


p0 = world_pts(new)
print('AFTERDEC nan', np.isnan(p0).any(axis=1).sum(), np.nanmin(p0,axis=0), np.nanmax(p0,axis=0))
hq_pts = np.concatenate([world_pts(o) for o in hq_meshes])
top_hq, bot_hq = hq_pts[:, 2].max(), hq_pts[:, 2].min()
p = world_pts(new)
k = (top_hq - bot_hq) / (p[:, 2].max() - p[:, 2].min())
body_hq = world_pts(next(o for o in hq_meshes if o.name == 'HQ_Body'))


def torso_centre(pts, lo, hi):
    sel = pts[(pts[:, 2] > lo) & (pts[:, 2] < hi) & (np.abs(pts[:, 0]) < 0.2)]
    return sel[:, 0].mean(), sel[:, 1].mean()


new.scale = (k, k, k)
activate(new)
bpy.ops.object.transform_apply(scale=True)
p = world_pts(new)
dz = bot_hq - p[:, 2].min()
for v in new.data.vertices:
    v.co.z += dz
new.data.update()
p = world_pts(new)
cx, cy = torso_centre(p, 0.95, 1.35)
hx, hy = torso_centre(hq_pts, 0.95, 1.35)
for v in new.data.vertices:
    v.co.x += hx - cx
    v.co.y += hy - cy
new.data.update()
print('FIT scale', k, 'dz', dz, cx, cy, hx, hy, bot_hq, top_hq)


# 2. arm angles (below horizontal) on both, from the upper arms' vertices.
def arm_angle(pts, side):
    sel = pts[(pts[:, 0] * side > 0.3) & (pts[:, 2] > 0.75) & (pts[:, 2] < 1.6)]
    c = sel.mean(axis=0)
    xz = sel[:, [0, 2]] - c[[0, 2]]
    w, v = np.linalg.eigh(xz.T @ xz)
    dx, dz = v[:, -1]
    if dx * side < 0:
        dx, dz = -dx, -dz
    return math.atan2(-dz, dx * side), len(sel)


p = world_pts(new)
print('PTS', p.min(axis=0), p.max(axis=0), len(p))
print('ARMOBJ', arm.matrix_world, arm.parent, [ (pb.name, tuple(arm.matrix_world @ pb.head)) for pb in arm.pose.bones if pb.name.endswith('LeftArm') or pb.name.endswith('Hips')])
rot = {}
for side in (1, -1):
    a_new, n1 = arm_angle(p, side)
    a_hq, n2 = arm_angle(hq_pts, side)
    rot[side] = a_new - a_hq
    print('ARM side', side, 'meshy', math.degrees(a_new), n1, 'hq', math.degrees(a_hq), n2)


def arm_bones():
    out = {}
    for pb in arm.pose.bones:
        if pb.name.endswith('LeftArm') or pb.name.endswith('RightArm'):
            x = (arm.matrix_world @ pb.head).x
            out[1 if x > 0 else -1] = pb
    return out


def pose_arms(sign):
    activate(arm)
    bpy.ops.object.mode_set(mode='POSE')
    axis = Vector((0, 1, 0))
    for side, pb in arm_bones().items():
        h = arm.matrix_world @ pb.head
        r = Matrix.Translation(h) @ Matrix.Rotation(sign * rot[side] * side, 4, axis) @ Matrix.Translation(-h)
        pb.matrix = arm.matrix_world.inverted() @ (r @ (arm.matrix_world @ pb.matrix))
        ctx.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')


pose_arms(1)
# check: the hands went down.
for side, pb in arm_bones().items():
    print('POSED', side, tuple(round(x, 3) for x in (arm.matrix_world @ pb.tail)))

# the footballer's meshes as posed, with their weights.
dg = ctx.evaluated_depsgraph_get()
parts = []
for o in hq_meshes:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    c = bpy.data.objects.new('SRC_' + o.name, me)
    c.matrix_world = o.matrix_world.copy()
    for g in o.vertex_groups:
        c.vertex_groups.new(name=g.name)
    ctx.collection.objects.link(c)
    parts.append(c)
activate(parts[0])
for c in parts:
    c.select_set(True)
bpy.ops.object.join()
src = ctx.view_layer.objects.active
src.name = 'SRC'

# 3. weights.
activate(new)
new.vertex_groups.clear()
dt = new.modifiers.new('dt', 'DATA_TRANSFER')
dt.object = src
dt.use_vert_data = True
dt.data_types_verts = {'VGROUP_WEIGHTS'}
dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'
dt.layers_vgroup_select_dst = 'NAME'
bpy.ops.object.datalayout_transfer(modifier='dt')
bpy.ops.object.modifier_apply(modifier='dt')
FIX_ARMPITS = False
if FIX_ARMPITS:
    # Arms hung by the sides: the torso beside them must not follow the arm, nor the arm the torso.
    # Per height, the gap between the torso's and the arm's vertices splits them.
    names = {g.index: g.name for g in new.vertex_groups}
    ARMISH = ('Arm', 'ForeArm', 'Hand')


    def chain(n, side):
        sd = 'Left' if side > 0 else 'Right'
        return sd in n and any(k in n.split(':')[-1] for k in ARMISH) and 'Shoulder' not in n


    shoulder_z = {}
    for side, pb in arm_bones().items():
        shoulder_z[side] = (arm.matrix_world @ pb.head).z
    co = np.array([tuple(v.co) for v in new.data.vertices])
    fixed = 0
    for side in (1, -1):
        top = shoulder_z[side] - 0.06
        split = 0.2
        z = top
        while z > 0.68:
            sl = np.where((co[:, 2] <= z) & (co[:, 2] > z - 0.02) & (co[:, 0] * side > 0.05))[0]
            xs = np.sort(co[sl, 0] * side)
            cand = xs[(xs > 0.1) & (xs < 0.4)]
            if len(cand) > 2:
                gaps = np.diff(cand)
                i = int(np.argmax(gaps))
                if gaps[i] > 0.006:
                    split = (cand[i] + cand[i + 1]) / 2
            for vi in sl:
                v = new.data.vertices[int(vi)]
                is_arm = co[vi, 0] * side > split
                ws = [(names[g.group], g.weight) for g in v.groups]
                keep = [(n, w) for n, w in ws if chain(n, side) == is_arm or 'Shoulder' in n]
                if not keep or len(keep) == len(ws):
                    continue
                tot = sum(w for _, w in keep)
                for n, _ in ws:
                    new.vertex_groups[n].remove([v.index])
                for n, w in keep:
                    new.vertex_groups[n].add([v.index], w / tot, 'REPLACE')
                fixed += 1
            z -= 0.02
    print('ARMPIT fixed', fixed)

bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
print('GROUPS', len(new.vertex_groups))

# 4. into the T-pose.
activate(arm)
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
am = new.modifiers.new('arm', 'ARMATURE')
am.object = arm
# the rest is now the A-pose: undo the rotation in the pose, bake it into the mesh.
pose_arms(-1)
activate(new)
bpy.ops.object.modifier_apply(modifier='arm')
activate(arm)
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
for side, pb in arm_bones().items():
    print('REST', side, tuple(round(x, 3) for x in (arm.matrix_world @ pb.tail)))

# 5. split by the texture.
mat = new.data.materials[0]
img = None
for n in mat.node_tree.nodes:
    if n.type == 'BSDF_PRINCIPLED':
        l = n.inputs['Base Color'].links
        if l:
            img = l[0].from_node.image
W, H = img.size
px = np.empty(W * H * 4, dtype=np.float32)
img.pixels.foreach_get(px)
px = px.reshape(H, W, 4)
me = new.data
uvl = me.uv_layers.active.data
cls = []
mw = new.matrix_world
for f in me.polygons:
    u = sum(uvl[li].uv.x for li in f.loop_indices) / f.loop_total
    v = sum(uvl[li].uv.y for li in f.loop_indices) / f.loop_total
    r, g, b, _ = px[min(H - 1, max(0, int(v * H))), min(W - 1, max(0, int(u * W)))]
    z = (mw @ f.center).z
    lo, hi = min(r, g, b), max(r, g, b)
    if lo > 0.45 and hi - lo < 0.1:
        cls.append('Shirt' if z > 0.875 else 'Shorts')
    elif hi < 0.13 and z > 1.66:
        cls.append('Hair')
    else:
        cls.append('Body')
print('CLASSES', {c: cls.count(c) for c in set(cls)})
for name in ('Shirt', 'Shorts', 'Hair'):
    activate(new)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(new.data)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        f.select_set(False)
    keep = []
    for f, c in zip(bm.faces, cls):
        f.select_set(c == name)
        if c != name:
            keep.append(c)
    bmesh.update_edit_mesh(new.data)
    before = set(bpy.data.objects)
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    part = next(o for o in bpy.data.objects if o not in before)
    part.name = 'BS_' + name
    part.data.name = 'BS_' + name
    cls = keep
new.data.name = 'BS_Body'

# texture down to 1024.
img.scale(1024, 1024)

# out: the skeleton and the four meshes.
for o in list(bpy.data.objects):
    if o.type == 'MESH' and not o.name.startswith('BS_'):
        bpy.data.objects.remove(o)
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.parent = arm
        o.matrix_parent_inverse = arm.matrix_world.inverted()
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            mm = o.modifiers.new('arm', 'ARMATURE')
            mm.object = arm
for o in bpy.data.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False,
                          export_skins=True, export_image_format='JPEG', export_jpeg_quality=82,
                          export_apply=False, export_yup=True)
print('DONE', OUT)
