import re,json,os,sys,shutil,glob
S,OUT=sys.argv[1],sys.argv[2]
A=os.path.join(S,'fss_pkg','Assets','FootballSimulator'); G=json.load(open(os.path.join(S,'fss_pkg','_guidmap.json')))
# formations
src=open(os.path.join(A,'Code/Data/FormationRules.cs'),encoding='utf8').read()
forms={}
for m in re.finditer(r'Formations\.(_\w+), new TeamFormation\(\) \{ Positions = new Positions\[\] \{(.*?)\}',src,re.S):
    forms[m.group(1)]=re.findall(r'Positions\.(\w+)',m.group(2))
order=re.findall(r'(_\d\w*)',open(os.path.join(A,'Code/Data/Formations.cs'),encoding='utf8').read())
fp=open(os.path.join(A,'Resources/Singletons/FormalPositioning.asset'),encoding='utf8').read()
formal={m.group(1):[float(m.group(2)),float(m.group(3))] for m in re.finditer(r'- Name: (\w+)\n\s+Position: \d+\n\s+HorizontalPlacement: ([\d.e-]+)\n\s+VerticalPlacement: ([\d.e-]+)',fp)}
# teams
teams=[]
for p in sorted(glob.glob(os.path.join(A,'Resources/Database/*.asset'))):
    s=open(p,encoding='utf8').read()
    docs={}
    for part in re.split(r'^--- ',s,flags=re.M)[1:]:
        mm=re.match(r'!u!\d+ &(-?\d+)',part); docs[mm.group(1)]=part
    tdoc=[d for d in docs.values() if 'TeamName:' in d][0]
    def kit(fid):
        d=docs[fid]; out={}
        for k in ['Color1','Color2','TextColor','GKColor1','GKColor2']:
            mm=re.search(r'\n  '+k+r': \{r: ([\d.e-]+), g: ([\d.e-]+), b: ([\d.e-]+)',d); out[k]=[float(x) for x in mm.groups()]
        for k in ['KitMaterial','GKKitMaterial']:
            mm=re.search(k+r': \{fileID: \d+, guid: (\w+)',d); out[k]=G.get(mm.group(1),'').split('/')[-1].replace('.png','')
        return out
    players=[]
    for fid in re.findall(r'- \{fileID: (-?\d+)\}',tdoc.split('Players:')[1].split('Formation:')[0]):
        d=docs[fid]; pl={}
        for k,v in re.findall(r'\n  (\w+): ([^\n{]+)',d):
            if k.startswith('m_') or k=='team': continue
            try: pl[k]=float(v)
            except: pl[k]=v.strip()
        players.append(pl)
    f=int(re.search(r'Formation: (\d+)',tdoc).group(1))
    teams.append({'name':re.search(r'TeamName: (.*)',tdoc).group(1).strip(),'formation':order[f],'home':kit(re.search(r'HomeKit: \{fileID: (-?\d+)',tdoc).group(1)),'away':kit(re.search(r'AwayKit: \{fileID: (-?\d+)',tdoc).group(1)),'players':players})
json.dump({'formations':forms,'formal':formal,'teams':teams},open(os.path.join(OUT,'data.json'),'w'),indent=1)
shutil.copy(os.path.join(S,'stadium_layout.json'),os.path.join(OUT,'layout.json'))
print('teams',[(t['name'],t['formation'],len(t['players'])) for t in teams])
# glbs
for f in glob.glob(os.path.join(S,'glb','*.glb')):
    n=os.path.basename(f)
    if 'Tree' in n: continue
    shutil.copy(f,os.path.join(OUT,'glb',n.replace('FootballPlayer__','').replace('TrainingField__Model__','').replace('Animations__','anim__')))
# textures
tex=['Arts/FootballPlayer/PlayerModel/Textures/KitSchemas/*.png','Arts/FootballPlayer/PlayerModel/Textures/KitMasks/*.png','Arts/FootballPlayer/PlayerModel/Textures/PlayerAO.png','Arts/FootballPlayer/PlayerModel/Textures/PlayerNormal.png','Arts/FootballPlayer/PlayerModel/Textures/Hairs/*.png',
 'Arts/Shaders/FieldGrassShader/Textures/*.png','Arts/Balls/Textures/*.png','Arts/EventRenderers/Textures/*.png','Arts/GoalNet/Textures/*.png','Arts/Textures/*.png','Arts/Textures/BallDropPoint/*.png',
 'Arts/TrainingField/Textures/*.png','Arts/UI/**/*.png']
n=0
for pat in tex:
    for f in glob.glob(os.path.join(A,pat),recursive=True):
        shutil.copy(f,os.path.join(OUT,'tex',os.path.basename(f))); n+=1
print('textures',n)
