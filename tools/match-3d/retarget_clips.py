"""Mixamo clips (glbs from fbx_to_glb.py, one action each) carried over to the
career footballer's rig, all in one glb -> frontend/src/assets/3d/locomotion.glb.

    python retarget_clips.py <footballer.glb> <out.glb> <clip.glb> [<clip.glb> ...]

The same carry-over as retarget_walk.py (each bone's world rotation relative to
its source rest, put on the target's rest; the hips' travel scaled by the ratio
of the hips' heights), for many clips, each named after its file. The hips keep
their travel: the game strips it (`inPlace`) and measures the clip's pace from it.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from retarget_walk import Rig, accessor, load, qinv, qmul, qnorm, qrot, slerp  # noqa: E402

import json  # noqa: E402
import struct  # noqa: E402

FPS = 30


def carry(src_path, dst):
    sj, sb = load(src_path)
    src = Rig(sj)
    clip = sj['animations'][0]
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

    names = [n for n in dst.by if n in src.by]

    def depth(i, rig):
        d = 0
        while i in rig.parent:
            i = rig.parent[i]
            d += 1
        return d
    names.sort(key=lambda n: depth(dst.by[n], dst))
    src_rest = {n: src.world(src.by[n], {})[1] for n in names}
    dst_rest = {n: dst.world(dst.by[n], {})[1] for n in names}
    hs, hd = src.by['Hips'], dst.by['Hips']
    sh0, dh0 = src.world(hs, {})[0], dst.world(hd, {})[0]
    ratio = dh0[1] / sh0[1]
    out_t, out_rot, out_hips = [], {n: [] for n in names}, []
    for f in range(frames + 1):
        t = t0 + min(duration, f / FPS)
        sl = {}
        for n in names:
            i = src.by[n]
            tr, r, _ = src.rest(i)
            sl[i] = (sample(i, 'translation', t, tr), sample(i, 'rotation', t, r))
        dl = {}
        for n in names:
            si, di = src.by[n], dst.by[n]
            ws = src.world(si, sl)[1]
            delta = qmul(ws, qinv(src_rest[n]))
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
    travel = tuple(round(b - a, 3) for a, b in zip(out_hips[0], out_hips[-1]))
    return names, out_t, out_rot, out_hips, duration, travel, ratio


def main(dst_path, out_path, *clips):
    tj, _ = load(dst_path)
    dst = Rig(tj)
    hd = dst.by['Hips']
    blob = bytearray()
    views, accs = [], []

    def add(values, typ):
        n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[typ]
        off = len(blob)
        flat = [c for v in values for c in (v if isinstance(v, tuple) else (v,))]
        blob.extend(struct.pack('<%df' % len(flat), *flat))
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(flat) * 4})
        a = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(values), 'type': typ}
        if typ == 'SCALAR':
            a['min'] = [min(values)]
            a['max'] = [max(values)]
        accs.append(a)
        return len(accs) - 1

    keep_names = None
    anims = []
    for path in clips:
        name = os.path.splitext(os.path.basename(path))[0]
        names, out_t, out_rot, out_hips, duration, travel, ratio = carry(path, dst)
        keep_names = keep_names or names
        tin = add(out_t, 'SCALAR')
        samplers, channels = [], []
        for n in names:
            samplers.append({'input': tin, 'output': add(out_rot[n], 'VEC4'), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': n, 'path': 'rotation'}})
        samplers.append({'input': tin, 'output': add(out_hips, 'VEC3'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': 'Hips', 'path': 'translation'}})
        anims.append({'name': name, 'samplers': samplers, 'channels': channels})
        print(name, round(duration, 3), 's, hips travel (in the parent frame of the hips)', travel, 'ratio', round(ratio, 4))

    keep = sorted({dst.by[n] for n in keep_names} | {dst.parent[hd]})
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
    root = remap[dst.parent[hd]]
    gltf = {
        'asset': {'version': '2.0', 'generator': 'retarget_clips.py'},
        'scene': 0, 'scenes': [{'nodes': [root]}], 'nodes': nodes, 'animations': anims,
        'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }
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
