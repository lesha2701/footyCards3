import tarfile, sys, os, json
src, dst = sys.argv[1], sys.argv[2]
n=0; files={}
try:
    with tarfile.open(src, 'r|') as t:
        for m in t:
            if not m.isfile(): continue
            parts = m.name.replace(chr(92),'/').lstrip('./').split('/')
            if len(parts)!=2 or '..' in parts: continue
            g, kind = parts
            f = t.extractfile(m); data=f.read()
            files.setdefault(g,{})[kind]=data
            n+=1
except Exception as e:
    print('ERR', repr(e))
out_map={}
for g,d in files.items():
    if 'pathname' not in d: continue
    p = d['pathname'].decode('utf8').splitlines()[0].strip()
    if '..' in p: continue
    if 'asset' in d:
        fp=os.path.join(dst,p); os.makedirs(os.path.dirname(fp),exist_ok=True)
        open(fp,'wb').write(d['asset'])
    if 'asset.meta' in d:
        fp=os.path.join(dst,p+'.meta'); os.makedirs(os.path.dirname(fp),exist_ok=True)
        open(fp,'wb').write(d['asset.meta'])
    out_map[g]=p
json.dump(out_map, open(os.path.join(dst,'_guidmap.json'),'w'), indent=0)
print('entries',n,'assets',len(out_map))