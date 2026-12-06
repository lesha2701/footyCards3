"""The walk of «Хрюкбол»: the `walk` clip of three.js's Xbot.glb (a Mixamo
walk, mrdoob/three.js r160 examples/models/gltf, MIT) carried over to the
career footballer's rig -> frontend/src/assets/3d/walk.glb.

    python retarget_walk.py <Xbot.glb> <footballer.glb> <out.glb>

Both are Mixamo skeletons, but their bones rest differently (Xbot's at
identity, ours as Blender's FBX import left them), so the clip can't just be
renamed: each bone's world rotation is taken relative to its source rest and
put on the target's rest, then made local again down the target's own
hierarchy. The hips' travel is scaled by the ratio of the hips' heights. Only
the skeleton and the clip go out; the game plays it on the footballer's model
by bone name (and strips the forward travel, as with every loop).
"""
import json
import math
import struct
import sys


# --- quaternions (x, y, z, w) -------------------------------------------------------------------

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def qinv(a):
    return (-a[0], -a[1], -a[2], a[3])


def qrot(q, v):
    x, y, z, _ = qmul(qmul(q, (v[0], v[1], v[2], 0.0)), qinv(q))
    return (x, y, z)


def qnorm(q):
    n = math.sqrt(sum(c * c for c in q)) or 1.0
    return tuple(c / n for c in q)


def slerp(a, b, t):
    d = sum(x * y for x, y in zip(a, b))
    if d < 0:
        b = tuple(-c for c in b)
        d = -d
    if d > 0.9995:
        return qnorm(tuple(x + (y - x) * t for x, y in zip(a, b)))
    th = math.acos(d)
    s = math.sin(th)
    wa, wb = math.sin((1 - t) * th) / s, math.sin(t * th) / s
    return tuple(wa * x + wb * y for x, y in zip(a, b))


# --- glb ------------------------------------------------------------------------------------------

def load(path):
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack('<I', d[off:off + 4])[0]
    return j, d[off + 8:off + 8 + bl]


def accessor(j, b, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
    assert a['componentType'] == 5126, 'float data only'
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 4 * n)
    return [struct.unpack_from('<%df' % n, b, o + k * stride) for k in range(a['count'])]


class Rig:
    def __init__(self, j):
        self.nodes = j['nodes']
        self.parent = {}
        for i, n in enumerate(self.nodes):
            for c in n.get('children', []):
                self.parent[c] = i
        self.by = {}
        for i, n in enumerate(self.nodes):
            name = n.get('name', '')
            if ':' in name:
                self.by[name.split(':', 1)[1]] = i

    def rest(self, i):
        n = self.nodes[i]
        return (tuple(n.get('translation', (0, 0, 0))), tuple(n.get('rotation', (0, 0, 0, 1))), tuple(n.get('scale', (1, 1, 1))))

    def world(self, i, local):
        """World (position, rotation, uniform scale) of node i, with `local` overriding rests."""
        chain = []
        k = i
        while True:
            chain.append(k)
            if k not in self.parent:
                break
            k = self.parent[k]
        pos, rot, sc = (0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0), 1.0
        for k in reversed(chain):
            t, r, s = self.rest(k)
            if k in local:
                t, r = local[k]
            p = qrot(rot, tuple(c * sc for c in t))
            pos = (pos[0] + p[0], pos[1] + p[1], pos[2] + p[2])
            rot = qnorm(qmul(rot, r))
            sc = sc * s[0]
        return pos, rot, sc


def main(src_path, dst_path, out_path):
    sj, sb = load(src_path)
    tj, _ = load(dst_path)
    src, dst = Rig(sj), Rig(tj)
    clip = next(a for a in sj['animations'] if a['name'] == 'walk')
    tracks = {}
    for ch in clip['channels']:
        node = ch['target']['node']
        smp = clip['samplers'][ch['sampler']]
        tracks[(node, ch['target']['path'])] = (accessor(sj, sb, smp['input']), accessor(sj, sb, smp['output']))
    times = max((v[0] for v in tracks.values()), key=len)
    duration = times[-1][0]
    fps = 30
    frames = int(round(duration * fps))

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
    # Parents first, so a bone's target parent world is ready when it's needed.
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
    print('hips height', sh0[1], '->', dh0[1], 'ratio', ratio)

    out_t = []
    out_rot = {n: [] for n in names}
    out_hips = []
    for f in range(frames + 1):
        t = min(duration, f / fps)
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
        # The hips' travel, in the target's world, back into its parent's frame.
        sp = src.world(hs, sl)[0]
        move = tuple((a - b) * ratio for a, b in zip(sp, sh0))
        want = tuple(a + b for a, b in zip(dh0, move))
        parent = dst.parent[hd]
        pp, pr, ps = dst.world(parent, {})
        rel = qrot(qinv(pr), tuple(a - b for a, b in zip(want, pp)))
        out_hips.append(tuple(c / ps for c in rel))
        out_t.append(t)

    # The skeleton (target's nodes, rests) and the one clip.
    keep = sorted({dst.by[n] for n in names} | {dst.parent[hd]})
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

    tin = add(out_t, 'SCALAR')
    samplers, channels = [], []
    for n in names:
        samplers.append({'input': tin, 'output': add(out_rot[n], 'VEC4'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': remap[dst.by[n]], 'path': 'rotation'}})
    samplers.append({'input': tin, 'output': add(out_hips, 'VEC3'), 'interpolation': 'LINEAR'})
    channels.append({'sampler': len(samplers) - 1, 'target': {'node': remap[hd], 'path': 'translation'}})
    root = remap[dst.parent[hd]]
    gltf = {
        'asset': {'version': '2.0', 'generator': 'retarget_walk.py'},
        'scene': 0, 'scenes': [{'nodes': [root]}], 'nodes': nodes,
        'animations': [{'name': 'walk', 'samplers': samplers, 'channels': channels}],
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
    print('wrote', out_path, total, 'bytes,', len(names), 'bones,', frames + 1, 'frames,', round(duration, 3), 's')


if __name__ == '__main__':
    main(*sys.argv[1:4])
