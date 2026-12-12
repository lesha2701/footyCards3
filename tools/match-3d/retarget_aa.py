"""AA Soccer Mega Animations Pack (activeanimation, Unity Asset Store, bought by the owner)
on the career footballer's Mixamo rig -> one glb of clips, like retarget_clips.py.

    blender -b -P aa_export.py -- AA_Soccer_Mega_Animations_Pack.fbx takes.glb <take,take,...>
    python retarget_aa.py <footballer.glb> <takes.glb> <out.glb> [name=Take ...]

The pack's rig is a 3ds Max Biped resting with its arms down; ours rests in a T-pose. So each
mapped bone takes the source bone's world rotation away from its rest, and before that the
rest is swung onto ours (`swing`: the rotation that turns the source bone's direction at rest
onto the target's), so the target's limbs point where the source's do. The hips also take the
source's travel, scaled by the hips' heights. Fingers stay at rest. Sampled at 30 fps.
"""
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from retarget_walk import Rig, accessor, load, qinv, qmul, qnorm, qrot, slerp  # noqa: E402

FPS = 30
# Mixamo bone (no prefix) <- Biped bone (no "Robot:" prefix).
BONES = {
    'Hips': 'Bip01 Pelvis', 'Spine': 'Bip01 Spine', 'Spine1': 'Bip01 Spine2', 'Spine2': 'Bip01 Spine3',
    'Neck': 'Bip01 Neck', 'Head': 'Bip01 Head',
}
for side, s in (('Left', 'L'), ('Right', 'R')):
    BONES.update({
        f'{side}Shoulder': f'Bip01 {s} Clavicle', f'{side}Arm': f'Bip01 {s} UpperArm',
        f'{side}ForeArm': f'Bip01 {s} Forearm', f'{side}Hand': f'Bip01 {s} Hand',
        f'{side}UpLeg': f'Bip01 {s} Thigh', f'{side}Leg': f'Bip01 {s} Calf',
        f'{side}Foot': f'Bip01 {s} Foot', f'{side}ToeBase': f'Bip01 {s} Toe0',
    })
# The joint each bone points at (its direction at rest); bones without one keep their parent's swing.
AIM = {'Hips': 'Spine', 'Spine': 'Spine1', 'Spine1': 'Spine2', 'Spine2': 'Neck', 'Neck': 'Head'}
for side in ('Left', 'Right'):
    AIM.update({f'{side}Shoulder': f'{side}Arm', f'{side}Arm': f'{side}ForeArm', f'{side}ForeArm': f'{side}Hand',
                f'{side}UpLeg': f'{side}Leg', f'{side}Leg': f'{side}Foot', f'{side}Foot': f'{side}ToeBase'})
INHERIT = {'Head': 'Neck', 'LeftHand': 'LeftForeArm', 'RightHand': 'RightForeArm',
           'LeftToeBase': 'LeftFoot', 'RightToeBase': 'RightFoot'}


def unit(v):
    n = math.sqrt(sum(c * c for c in v)) or 1.0
    return tuple(c / n for c in v)


def swing(a, b):
    """The shortest rotation taking unit a onto unit b."""
    d = sum(x * y for x, y in zip(a, b))
    c = (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
    return qnorm((c[0], c[1], c[2], 1.0 + d))


def main(dst_path, src_path, out_path, *renames):
    rename = dict(r.split('=', 1) for r in renames)
    tj, _ = load(dst_path)
    dst = Rig(tj)
    sj, sb = load(src_path)
    src = Rig(sj)
    names = [n for n in BONES if n in dst.by and BONES[n] in src.by]

    def depth(i):
        d = 0
        while i in dst.parent:
            i = dst.parent[i]
            d += 1
        return d
    names.sort(key=lambda n: depth(dst.by[n]))
    sb_ = {n: src.by[BONES[n]] for n in names}
    src_rest = {n: src.world(sb_[n], {})[1] for n in names}
    dst_rest = {n: dst.world(dst.by[n], {})[1] for n in names}
    spos = {n: src.world(sb_[n], {})[0] for n in names}
    dpos = {n: dst.world(dst.by[n], {})[0] for n in names}
    sw = {}
    for n in names:
        if n in AIM and AIM[n] in names:
            a = unit(tuple(x - y for x, y in zip(spos[AIM[n]], spos[n])))
            b = unit(tuple(x - y for x, y in zip(dpos[AIM[n]], dpos[n])))
            sw[n] = swing(a, b)
    for n in names:
        if n not in sw:
            sw[n] = sw.get(INHERIT.get(n), (0.0, 0.0, 0.0, 1.0))
    # Source rest swung onto the target's pose: the delta is taken from there.
    src_aligned = {n: qnorm(qmul(sw[n], src_rest[n])) for n in names}
    hs, hd = sb_['Hips'], dst.by['Hips']
    sh0, dh0 = src.world(hs, {})[0], dst.world(hd, {})[0]
    ratio = dh0[1] / sh0[1]

    blob = bytearray()
    views, accs = [], []

    def add(values, typ):
        flat = [c for v in values for c in (v if isinstance(v, tuple) else (v,))]
        off = len(blob)
        blob.extend(struct.pack('<%df' % len(flat), *flat))
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(flat) * 4})
        a = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(values), 'type': typ}
        if typ == 'SCALAR':
            a['min'], a['max'] = [min(values)], [max(values)]
        accs.append(a)
        return len(accs) - 1

    anims = []
    for clip in sj['animations']:
        tracks = {}
        for ch in clip['channels']:
            smp = clip['samplers'][ch['sampler']]
            tracks[(ch['target']['node'], ch['target']['path'])] = (accessor(sj, sb, smp['input']), accessor(sj, sb, smp['output']))
        times = max((v[0] for v in tracks.values()), key=len)
        t0, duration = times[0][0], times[-1][0] - times[0][0]
        frames = int(round(duration * FPS))

        def sample(node, path, t, rest):
            if (node, path) not in tracks:
                return rest
            ts, vs = tracks[(node, path)]
            if t <= ts[0][0]:
                return vs[0]
            for k in range(1, len(ts)):
                if t <= ts[k][0]:
                    u = (t - ts[k - 1][0]) / ((ts[k][0] - ts[k - 1][0]) or 1)
                    if path == 'rotation':
                        return slerp(vs[k - 1], vs[k], u)
                    return tuple(a + (b - a) * u for a, b in zip(vs[k - 1], vs[k]))
            return vs[-1]

        out_t, out_rot, out_hips = [], {n: [] for n in names}, []
        chain = set()
        for n in names:
            i = sb_[n]
            while True:
                chain.add(i)
                if i not in src.parent:
                    break
                i = src.parent[i]
        for f in range(frames + 1):
            t = t0 + min(duration, f / FPS)
            sl = {}
            for i in chain:
                tr, r, _ = src.rest(i)
                sl[i] = (sample(i, 'translation', t, tr), sample(i, 'rotation', t, r))
            dl = {}
            for n in names:
                di = dst.by[n]
                ws = src.world(sb_[n], sl)[1]
                delta = qmul(ws, qinv(src_aligned[n]))
                wt = qnorm(qmul(delta, dst_rest[n]))
                parent = dst.parent.get(di)
                pw = dst.world(parent, dl)[1] if parent is not None else (0.0, 0.0, 0.0, 1.0)
                local = qnorm(qmul(qinv(pw), wt))
                tr, _, _ = dst.rest(di)
                dl[di] = (tr, local)
                out_rot[n].append(local)
            sp = src.world(hs, sl)[0]
            move = tuple((a - b) * ratio for a, b in zip(sp, sh0))
            want = tuple(a + b for a, b in zip(dh0, move))
            parent = dst.parent[hd]
            pp, pr, ps = dst.world(parent, {})
            rel = qrot(qinv(pr), tuple(a - b for a, b in zip(want, pp)))
            out_hips.append(tuple(c / ps for c in rel))
            out_t.append(f / FPS)
        name = rename.get(clip['name'], clip['name'])
        tin = add(out_t, 'SCALAR')
        samplers, channels = [], []
        for n in names:
            samplers.append({'input': tin, 'output': add(out_rot[n], 'VEC4'), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': n, 'path': 'rotation'}})
        samplers.append({'input': tin, 'output': add(out_hips, 'VEC3'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': 'Hips', 'path': 'translation'}})
        anims.append({'name': name, 'samplers': samplers, 'channels': channels})
        travel = tuple(round(b - a, 3) for a, b in zip(out_hips[0], out_hips[-1]))
        print(name, round(duration, 3), 's travel', travel)

    keep = sorted({dst.by[n] for n in names} | {dst.parent[hd]})
    # every ancestor of a kept bone stays, so the hierarchy holds
    more = set(keep)
    for i in list(keep):
        while i in dst.parent:
            i = dst.parent[i]
            more.add(i)
    keep = sorted(more)
    remap = {old: k for k, old in enumerate(keep)}
    nodes = []
    for old in keep:
        n = dict(dst.nodes[old])
        n.pop('mesh', None)
        n.pop('skin', None)
        kids = [remap[c] for c in n.get('children', []) if c in remap]
        if kids:
            n['children'] = kids
        else:
            n.pop('children', None)
        nodes.append(n)
    for a in anims:
        for ch in a['channels']:
            ch['target']['node'] = remap[dst.by[ch['target']['node']]]
    roots = [remap[i] for i in keep if i not in dst.parent]
    gltf = {'asset': {'version': '2.0', 'generator': 'retarget_aa.py'}, 'scene': 0, 'scenes': [{'nodes': roots}],
            'nodes': nodes, 'animations': anims, 'accessors': accs, 'bufferViews': views,
            'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    blob += b'\0' * ((4 - len(blob) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(blob)
    with open(out_path, 'wb') as fh:
        fh.write(struct.pack('<III', 0x46546C67, 2, total))
        fh.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        fh.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
    print('wrote', out_path, total, 'bytes,', len(anims), 'clips')


if __name__ == '__main__':
    main(*sys.argv[1:])
