import re,json,sys,os,math
root=sys.argv[1]; G=json.load(open(os.path.join(root,'_guidmap.json')))
P=lambda g: G.get(g,g)
MESHMAP={('AssetPack1','-6827640314013697367'):'Seat',('AssetPack1','3613567641014311022'):'Cone',('AssetPack1','6449465647257487582'):'HIDLight',('AssetPack1','799630224794598043'):'GarbageCan',
('Banners','-6162202931277242596'):'SmallFlag',('Banners','-7031950121555987765'):'BigFlag',('Bush','-1989671472096670474'):'Bush3',('Bush','-7230796161561921262'):'Bush2',('Bush','-7633896560097655829'):'Bush1',
('Equipments','-4224193870148154796'):'Stick',('Equipments','-4229366642811611999'):'Smallhurdle2',('Equipments','-4262199435531160813'):'GoalnetSmall',('Equipments','-692669775053099761'):'Circle3',('Equipments','-786122504899417723'):'Circle2',('Equipments','-876490656561179385'):'Circle1',('Equipments','3087824032960191400'):'Mannequin5',('Equipments','3606980085331973642'):'Smallhurdle1',('Equipments','4102605665743292813'):'Cone2',('Equipments','7274642469693264367'):'MannequinGreen',('Equipments','7901568066644674479'):'Cone1',('Equipments','9094062614678196994'):'MannequinOrange',
('ExtrudedField','8625446876307811499'):'ExtrudedGround',('Fence','-4224193870148154796'):'Stick',('Fence','4596239184023814631'):'Fence',
('Grass','-8085974789787604652'):'Grass4',('Grass','1486484728803586241'):'Grass3',('Grass','1529260590574202774'):'Grass2',('Grass','3284317394355905387'):'Grass1'}
PRIM={'10202':'cube','10206':'cylinder','10207':'sphere','10209':'plane','10210':'quad'}
def qmul(a,b):
    ax,ay,az,aw=a; bx,by,bz,bw=b
    return [aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz]
def qrot(q,v):
    p=qmul(qmul(q,[v[0],v[1],v[2],0]),[-q[0],-q[1],-q[2],q[3]]); return p[:3]
def compose(parent,local):
    # TRS composition (assumes no skew)
    pp,pr,ps=parent; lp,lr,ls=local
    sp=[lp[i]*ps[i] for i in range(3)]
    return ([pp[i]+qrot(pr,sp)[i] for i in range(3)], qmul(pr,lr), [ps[i]*ls[i] for i in range(3)])
def docs(path):
    s=open(path,encoding='utf8').read(); out={}
    for part in re.split(r'^--- ', s, flags=re.M)[1:]:
        h=part.split('\n',1)[0]; mm=re.match(r'!u!(\d+) &(-?\d+)( stripped)?',h)
        if mm: out[mm.group(2)]=(int(mm.group(1)),part,bool(mm.group(3)))
    return out
def vec(t,key,n,d):
    mm=re.search(r'\n\s*'+key+r': \{([^}]*)\}',t)
    if not mm: return d
    dd=dict((k.strip(),float(v)) for k,v in (x.split(':') for x in mm.group(1).split(',')))
    return [dd.get(c,0) for c in 'xyzw'[:n]]
def fid(t,key):
    mm=re.search(key+r': \{fileID: (-?\d+)',t); return mm.group(1) if mm else '0'
def mat_info(guid):
    p=os.path.join(root,P(guid))
    if not os.path.exists(p): return {'path':P(guid)}
    s=open(p,encoding='utf8').read()
    tex=None
    for key in ['_BaseMap','_MainTex','_BaseColorMap','_Albedo']:
        mm=re.search(r'- '+key+r':\n\s+m_Texture: \{fileID: \d+, guid: (\w+)',s)
        if mm: tex=P(mm.group(1)); break
    col=None
    for key in ['_BaseColor','_Color']:
        mm=re.search(r'- '+key+r': \{r: ([\d.e-]+), g: ([\d.e-]+), b: ([\d.e-]+), a: ([\d.e-]+)\}',s)
        if mm: col=[float(x) for x in mm.groups()]; break
    sh=re.search(r'm_Shader: \{fileID: (-?\d+), guid: (\w+)',s)
    return {'path':P(guid).split('/')[-1],'tex':tex,'color':col,'shader':P(sh.group(2)).split('/')[-1] if sh else None}
OUT=[]
def expand(path, world, mods_root=None, depth=0, active=True):
    if path.lower().endswith('.fbx'):
        OUT.append({'kind':'model','fbx':path,'pos':world[0],'rot':world[1],'scl':world[2]}); return
    D=docs(os.path.join(root,path))
    go={}
    for i,(ty,t,st) in D.items():
        if ty==1 and not st:
            mm=re.search(r'm_Name: (.*)',t); act=re.search(r'm_IsActive: (\d)',t)
            go[i]={'name':mm.group(1).strip() if mm else '','active':act.group(1)=='1' if act else True,'comps':re.findall(r'component: \{fileID: (-?\d+)\}',t)}
    T={}; inst={}
    for i,(ty,t,st) in D.items():
        if ty in (4,224) and not st:
            T[i]={'p':vec(t,'m_LocalPosition',3,[0,0,0]),'r':vec(t,'m_LocalRotation',4,[0,0,0,1]),'s':vec(t,'m_LocalScale',3,[1,1,1]),'father':fid(t,'m_Father'),'go':fid(t,'m_GameObject')}
        if ty==1001:
            src=re.search(r'm_SourcePrefab: \{fileID: \d+, guid: (\w+)',t).group(1)
            mods={}
            for pm in re.finditer(r'target: \{fileID: (-?\d+)[^}]*\}\n\s+propertyPath: (\S+)\n\s+value: (.*)\n',t):
                mods[pm.group(2)]=pm.group(3).strip()
            inst[i]={'src':P(src),'mods':mods,'father':fid(t,'m_TransformParent')}
    strip={}
    for i,(ty,t,st) in D.items():
        if ty in (4,224) and st: strip[i]=fid(t,'m_PrefabInstance')
    def world_of(tid, cache={}):
        if tid in strip:
            pr,lo=world_of_inst(strip[tid]); return compose(pr,lo)
        if tid not in T: return world
        tr=T[tid]
        if tid==rootT and mods_root is not None:
            m=mods_root; g=lambda k,d: float(m[k]) if k in m else d
            loc=([g('m_LocalPosition.'+c,tr['p'][j]) for j,c in enumerate('xyz')],[g('m_LocalRotation.'+c,tr['r'][j]) for j,c in enumerate('xyzw')],[g('m_LocalScale.'+c,tr['s'][j]) for j,c in enumerate('xyz')])
        else: loc=(tr['p'],tr['r'],tr['s'])
        par=world if tr['father']=='0' else world_of(tr['father'])
        return compose(par,loc)
    def world_of_inst(iid):
        i=inst[iid]; m=i['mods']; g=lambda k,d: float(m[k]) if k in m else d
        loc=([g('m_LocalPosition.'+c,0) for c in 'xyz'],[g('m_LocalRotation.'+c,1 if c=='w' else 0) for c in 'xyzw'],[g('m_LocalScale.'+c,1) for c in 'xyz'])
        par=world if i['father']=='0' else world_of(i['father'])
        return par, loc
    roots=[k for k,v in T.items() if v['father']=='0']
    rootT=roots[0] if roots else None
    if rootT is None and mods_root:
        for i in inst.values():
            if i['father']=='0': i['mods']={**i['mods'], **mods_root}
    # is gameobject active (incl ancestors)
    def is_active(tid):
        while tid in T:
            g=go.get(T[tid]['go'])
            if g and not g['active']: return False
            tid=T[tid]['father']
        return True
    for tid,tr in T.items():
        g=go.get(tr['go']);
        if not g or not is_active(tid): continue
        mesh=None; mats=[]
        for c in g['comps']:
            if c in D:
                ty,t,st=D[c]
                if ty==33:
                    mm=re.search(r'm_Mesh: \{fileID: (-?\d+), guid: (\w+)',t)
                    if mm:
                        fb=P(mm.group(2)).split('/')[-1].replace('.fbx','')
                        mesh=('prim',PRIM.get(mm.group(1),mm.group(1))) if mm.group(2).startswith('0000') else ('mesh',P(mm.group(2)),MESHMAP.get((fb,mm.group(1)),'?'+mm.group(1)))
                if ty in (23,):
                    mats=[mat_info(x) for x in re.findall(r'- \{fileID: 2100000, guid: (\w+)',t)]
                if ty==108:
                    OUT.append({'kind':'light','name':g['name'],'w':world_of(tid),'raw':re.search(r'm_Type: (\d)',t).group(1)})
        if mesh:
            w=world_of(tid)
            OUT.append({'kind':mesh[0],'ref':list(mesh[1:]),'name':g['name'],'pos':w[0],'rot':w[1],'scl':w[2],'mats':mats})
    for iid,i in inst.items():
        if i['mods'].get('m_IsActive')=='0': continue
        par,loc=world_of_inst(iid)
        if i['src'].lower().endswith('.fbx'):
            w=compose(par,loc); OUT.append({'kind':'model','ref':[i['src']],'name':i['mods'].get('m_Name',''),'pos':w[0],'rot':w[1],'scl':w[2]})
        else:
            expand(i['src'], par, mods_root=i['mods'], depth=depth+1)
expand(sys.argv[2], ([0,0,0],[0,0,0,1],[1,1,1]))
json.dump(OUT,open(sys.argv[3],'w'),indent=0)
import collections
print(len(OUT), collections.Counter((o['kind'], o.get('ref',[''])[-1] if o['kind']!='light' else o['name']) for o in OUT).most_common(60))
