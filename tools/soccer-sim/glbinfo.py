import json,struct,sys
for p in sys.argv[1:]:
    d=open(p,'rb').read(); l=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+l])
    print('==',p.split('/')[-1])
    nodes=j['nodes']
    for i,n in enumerate(nodes[:40]):
        print(i,n.get('name'),'r',[round(x,3) for x in n.get('rotation',[])],'t',[round(x,3) for x in n.get('translation',[])],'s',[round(x,3) for x in n.get('scale',[])], 'mesh' if 'mesh' in n else '', 'skin' if 'skin' in n else '')
    for a in j.get('animations',[]):
        acc=j['accessors'][a['samplers'][0]['input']]
        print('anim',a['name'],'channels',len(a['channels']),'max t',acc.get('max'))
    print('materials',[m.get('name') for m in j.get('materials',[])],'images',[i.get('name') for i in j.get('images',[])])
