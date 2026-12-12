"""Expand a Unity scene + nested prefabs into world placements (v2).
Prefab overrides are keyed by (target fileID, propertyPath); overrides of an outer instance
are translated into a nested prefab's own fileIDs with Unity's rule
    outerId = (instanceId XOR innerId) & 0x7FFFFFFFFFFFFFFF.
Handles transform overrides, m_IsActive, m_Name and renderer material overrides.
"""
import re, json, sys, os, collections
sys.path.insert(0, os.path.dirname(__file__))
import expand as E  # reuse helpers (compose, docs, vec, fid, mat_info, MESHMAP, PRIM, P)

MASK = 0x7FFFFFFFFFFFFFFF
OUT = []

def xid(a, b):
    return str((int(a) ^ int(b)) & MASK)

def parse_mods(t):
    mods = {}
    for pm in re.finditer(r'- target: \{fileID: (-?\d+)[^}]*\}\n\s+propertyPath: (\S+)\n\s+value: (.*)\n\s+objectReference: \{fileID: (-?\d+)(?:, guid: (\w+))?', t):
        tgt, prop, val, ofid, oguid = pm.groups()
        mods[(tgt, prop)] = (val.strip(), oguid)
    return mods

def expand(path, parent_world, mods):
    """mods: {(fileId in this file, prop): (value, guid)}. Returns {transformId: world} for this file."""
    if path.lower().endswith('.fbx'):
        OUT.append({'kind': 'model', 'ref': [path], 'pos': parent_world[0], 'rot': parent_world[1], 'scl': parent_world[2]})
        return {}
    D = E.docs(os.path.join(E.root, path))
    go, T, inst, strip = {}, {}, {}, {}
    for i, (ty, t, st) in D.items():
        if ty == 1 and not st:
            mm = re.search(r'm_Name: (.*)', t); act = re.search(r'm_IsActive: (\d)', t)
            go[i] = {'name': mm.group(1).strip() if mm else '', 'active': act.group(1) == '1' if act else True,
                     'comps': re.findall(r'component: \{fileID: (-?\d+)\}', t)}
        if ty in (4, 224) and not st:
            T[i] = {'p': E.vec(t, 'm_LocalPosition', 3, [0, 0, 0]), 'r': E.vec(t, 'm_LocalRotation', 4, [0, 0, 0, 1]),
                    's': E.vec(t, 'm_LocalScale', 3, [1, 1, 1]), 'father': E.fid(t, 'm_Father'), 'go': E.fid(t, 'm_GameObject')}
        if ty in (4, 224) and st:
            strip[i] = E.fid(t, 'm_PrefabInstance')
        if ty == 1001:
            src = re.search(r'm_SourcePrefab: \{fileID: \d+, guid: (\w+)', t).group(1)
            inst[i] = {'src': E.P(src), 'mods': parse_mods(t), 'father': E.fid(t, 'm_TransformParent')}

    def m(tid, prop, d):
        v = mods.get((tid, prop))
        return v[0] if v else d

    def local(tid):
        tr = T[tid]
        f = lambda k, d: float(m(tid, k, d))
        return ([f('m_LocalPosition.' + c, tr['p'][j]) for j, c in enumerate('xyz')],
                [f('m_LocalRotation.' + c, tr['r'][j]) for j, c in enumerate('xyzw')],
                [f('m_LocalScale.' + c, tr['s'][j]) for j, c in enumerate('xyz')])

    memo, inst_res = {}, {}

    def world_of(tid):
        if tid == '0': return parent_world
        if tid in memo: return memo[tid]
        if tid in strip:
            iid = strip[tid]; res = run_inst(iid)
            inner_root = res.get('__root__')
            w = res.get(xid(tid, iid), inner_root or parent_world)
        elif tid in T:
            w = E.compose(world_of(T[tid]['father']), local(tid))
        else:
            w = parent_world
        memo[tid] = w
        return w

    def inst_active(iid):
        i = inst[iid]
        # instance root GameObject active flag (any GO target set to 0 inside its own mods)
        for (tg, pr), (v, _) in i['mods'].items():
            pass
        return True

    def run_inst(iid):
        if iid in inst_res: return inst_res[iid]
        inst_res[iid] = {}  # guard against cycles
        i = inst[iid]
        # nested mods: the instance's own (already inner ids) overridden by our outer ones translated
        nm = dict(i['mods'])
        for (tg, pr), v in mods.items():
            nm[(xid(tg, iid), pr)] = v
        par = world_of(i['father'])
        if i['src'].lower().endswith('.fbx'):
            # FBX instance: overrides on its root transform carry the placement
            tg = next((tg for (tg, pr) in nm if pr == 'm_LocalPosition.x'), None)
            g = lambda k, d: float(nm[(tg, k)][0]) if (tg, k) in nm else d
            loc = ([g('m_LocalPosition.' + c, 0) for c in 'xyz'], [g('m_LocalRotation.' + c, 1 if c == 'w' else 0) for c in 'xyzw'], [g('m_LocalScale.' + c, 1) for c in 'xyz'])
            par = E.compose(par, loc)
            nm_name = next((v[0] for (tg2, pr), v in nm.items() if pr == 'm_Name'), '')
            OUT.append({'kind': 'model', 'ref': [i['src']], 'name': nm_name, 'pos': par[0], 'rot': par[1], 'scl': par[2]})
            inst_res[iid] = {}
            return {}
        res = expand(i['src'], par, nm)
        inst_res[iid] = res
        return res

    # GameObject activity (with overrides)
    def go_active(gid):
        g = go.get(gid)
        if not g: return True
        return m(gid, 'm_IsActive', '1' if g['active'] else '0') == '1'

    def t_active(tid):
        while tid in T:
            if not go_active(T[tid]['go']): return False
            tid = T[tid]['father']
        return True

    def inst_is_active(iid):
        # stripped GameObjects of the instance root carry m_IsActive overrides in the instance mods
        for (tg, pr), (v, _) in inst[iid]['mods'].items():
            if pr == 'm_IsActive' and v == '0':
                # only the root GO matters here; nested children handled in the recursion
                src_docs = E.docs(os.path.join(E.root, inst[iid]['src'])) if not inst[iid]['src'].lower().endswith('.fbx') else {}
                ty = src_docs.get(tg, (None,))[0]
                if ty == 1:
                    # is it the source root GameObject? (its transform has no father)
                    for j, (ty2, t2, st2) in src_docs.items():
                        if ty2 in (4, 224) and E.fid(t2, 'm_GameObject') == tg and E.fid(t2, 'm_Father') == '0':
                            return False
                elif inst[iid]['src'].lower().endswith('.fbx'):
                    return False
        f = inst[iid]['father']
        return f == '0' or (t_active(f) if f in T else True)

    result = {}
    for tid, tr in T.items():
        w = world_of(tid)
        result[tid] = w
        if tr['father'] == '0': result['__root__'] = w
        g = go.get(tr['go'])
        if not g or not t_active(tid): continue
        mesh = None; mats = []
        for c in g['comps']:
            if c not in D: continue
            ty, t, st = D[c]
            if ty == 33:
                mm = re.search(r'm_Mesh: \{fileID: (-?\d+), guid: (\w+)', t)
                if mm:
                    fb = E.P(mm.group(2)).split('/')[-1].replace('.fbx', '')
                    mesh = ('prim', E.PRIM.get(mm.group(1), mm.group(1))) if mm.group(2).startswith('0000') else ('mesh', E.P(mm.group(2)), E.MESHMAP.get((fb, mm.group(1)), '?' + mm.group(1)))
            if ty == 23:
                if m(c, 'm_Enabled', '1') == '0': mesh = mesh  # renderer disabled handled below
                guids = re.findall(r'- \{fileID: 2100000, guid: (\w+)', t)
                for k in range(len(guids)):
                    ov = mods.get((c, 'm_Materials.Array.data[%d]' % k))
                    if ov and ov[1]: guids[k] = ov[1]
                mats = [E.mat_info(x) for x in guids]
                if m(c, 'm_Enabled', '1') == '0': mats = None
        if mesh and mats is not None:
            OUT.append({'kind': mesh[0], 'ref': list(mesh[1:]), 'name': m(tr['go'], 'm_Name', g['name']), 'pos': w[0], 'rot': w[1], 'scl': w[2], 'mats': mats})
    for iid in inst:
        if not inst_is_active(iid): continue
        res = run_inst(iid)
        for k, v in res.items():
            if k != '__root__': result[xid(k, iid)] = v
        if '__root__' in res and '__root__' not in result and inst[iid]['father'] == '0':
            result['__root__'] = res['__root__']
    return result

_mat0 = E.mat_info
NL = chr(10)
def mat_info(guid):
    r = _mat0(guid)
    pth = os.path.join(E.root, E.P(guid))
    if not os.path.exists(pth): return r
    s = open(pth, encoding='utf8').read()
    lines = s.split(NL)
    for key in ('- _BaseMap:', '- _MainTex:'):
        for n, l in enumerate(lines):
            if l.strip() == key and 'fileID: 0}' not in lines[n + 1]:
                sc = re.search(r'x: ([-\d.e]+), y: ([-\d.e]+)', lines[n + 2]); of = re.search(r'x: ([-\d.e]+), y: ([-\d.e]+)', lines[n + 3])
                r['st'] = [float(sc.group(1)), float(sc.group(2)), float(of.group(1)), float(of.group(2))]
                break
        if 'st' in r: break
    for k in ('_Surface', '_AlphaClip', '_Cutoff', '_Cull', '_Smoothness', '_Metallic'):
        f = re.search(r'- ' + k + r': ([-\d.e]+)', s)
        if f: r[k.strip('_')] = float(f.group(1))
    for n, l in enumerate(lines):
        if l.strip() == '- _BumpMap:':
            mm = re.search(r'guid: (\w+)', lines[n + 1])
            if mm: r['normal'] = E.P(mm.group(1))
            break
    return r
E.mat_info = mat_info
E.root = sys.argv[1]
expand(sys.argv[2], ([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]), {})
json.dump(OUT, open(sys.argv[3], 'w'), indent=0)
print(len(OUT), collections.Counter((o['kind'], o.get('ref', [''])[-1]) for o in OUT).most_common(60))
