import re,json,sys,os
root=sys.argv[1]; m=json.load(open(os.path.join(root,'_guidmap.json')))
def docs(path):
    s=open(path,encoding='utf8').read()
    out={}
    for part in re.split(r'^--- ', s, flags=re.M)[1:]:
        h=part.split('\n',1)[0]
        mm=re.match(r'!u!(\d+) &(-?\d+)( stripped)?',h)
        if mm: out[mm.group(2)]=(int(mm.group(1)),part, bool(mm.group(3)))
    return out
def vec(t,key,n):
    mm=re.search(key+r': \{([^}]*)\}',t)
    if not mm: return None
    d=dict((k.strip(),float(v)) for k,v in (x.split(':') for x in mm.group(1).split(',')))
    return [d[c] for c in 'xyzw'[:n]]
def fid(t,key):
    mm=re.search(key+r': \{fileID: (-?\d+)',t); return mm.group(1) if mm else '0'
def scene(path):
    D=docs(path); nodes={}
    names={}
    for i,(ty,t,st) in D.items():
        if ty==1:
            mm=re.search(r'm_Name: (.*)',t); names[i]=mm.group(1).strip() if mm else ''
    for i,(ty,t,st) in D.items():
        if ty==4 and not st:
            nodes[i]=dict(kind='t',pos=vec(t,'m_LocalPosition',3),rot=vec(t,'m_LocalRotation',4),scl=vec(t,'m_LocalScale',3),parent=fid(t,'m_Father'),name=names.get(fid(t,'m_GameObject'),''))
        if ty==1001:
            src=re.search(r'm_SourcePrefab: \{fileID: \d+, guid: (\w+)',t).group(1)
            mods={}
            for pm in re.finditer(r'propertyPath: (\S+)\n\s+value: (.*)\n',t):
                mods[pm.group(1)]=pm.group(2).strip()
            def g(k,d):
                try: return float(mods.get(k,d))
                except: return d
            pos=[g('m_LocalPosition.'+c,0) for c in 'xyz']; rot=[g('m_LocalRotation.'+c,1 if c=='w' else 0) for c in 'xyzw']; scl=[g('m_LocalScale.'+c,1) for c in 'xyz']
            nodes['P'+i]=dict(kind='p',prefab=m.get(src,src),pos=pos,rot=rot,scl=scl,parent=fid(t,'m_TransformParent'),name=mods.get('m_Name',''),active=mods.get('m_IsActive','1'))
    # stripped transforms map to prefab instance
    strip={}
    for i,(ty,t,st) in D.items():
        if ty==4 and st: strip[i]='P'+fid(t,'m_PrefabInstance')
    for n in nodes.values():
        if n['parent'] in strip: n['parent']=strip[n['parent']]
    return nodes
out=scene(sys.argv[2])
json.dump(out,open(sys.argv[3],'w'))
import collections
print(len(out), collections.Counter(n['kind'] for n in out.values()))
for k,n in list(out.items()):
    if n['kind']=='t' and n['parent']=='0': print('ROOT',k,n['name'],n['pos'],n['scl'])
