// Football (Soccer) Simulator v1.1a — standalone web port (dev stand).
// Scene = Stadium1_Small.unity (placements parsed from the scene/prefabs),
// camera = StadiumCamera.asset through MatchCameraSystem, engine = ./engine.ts.
import * as THREE from "three";
import { BASE, loadGLB, tex, kitTexture, loadPlayerTemplate, clonePlayer, HAIR_FILES, FACIAL_FILES, retarget, clipPace, clipMarks, type PlayerTemplate } from "./assets";
// v2 stand (soccer-sim-v2.html): straight lens, near touchline at the bottom edge, AA Soccer Mega Animations Pack clips
const V2 = true; // the v1 look (lens distortion, the asset's own clips) was retired 2026-12-12
import { Match, Player, CLIP, FIELD_X, FIELD_Z, GOAL_MID, type Team } from "./engine";
import { MatchSound } from "./sfx";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import { makeGrassMaterials } from "./grass";
import { makePostFX } from "./postfx";

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const status = (s: string) => { $("#loading-text").textContent = s; };

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
// The Unity project uses Gamma colour space and URP without tonemapping:
// all colours/textures are raw, lighting is computed on gamma values.
THREE.ColorManagement.enabled = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
$("#stage").appendChild(renderer.domElement);
const scene = new THREE.Scene();
// TimeOfDaySystem templates (Code/Graphics/TimeOfDay/Templates, quality entry 2 "Good" = the
// project's current quality level). MatchSettingsPanel defaults SETTING_DAYTIME to 2 = Night.
const TODS: Record<string, { ambient: number; fog: number[]; fogStart: number; fogEnd: number; intensity: number; color: number[]; rot: number[]; spots: number }> = {
  morning: { ambient: 0.7924528, fog: [0.654902, 0.77254903, 0.76153415], fogStart: 80, fogEnd: 190, intensity: 1.2, color: [1, 1, 1], rot: [44, -25], spots: 0 },
  afternoon: { ambient: 0.7264151, fog: [0.85882354, 0.90588236, 0.72156864], fogStart: 90, fogEnd: 180, intensity: 1, color: [1, 1, 1], rot: [50, 30], spots: 200 },
  night: { ambient: 0.6792453, fog: [0.7122642, 0.93161726, 1], fogStart: 80, fogEnd: 220, intensity: 0.15, color: [1, 1, 1], rot: [58.30001, 316.22], spots: 2950 },
};
const TOD = TODS[new URLSearchParams(location.search).get("time") || "night"] || TODS.night;
scene.background = new THREE.Color(TOD.fog[0], TOD.fog[1], TOD.fog[2]);
scene.fog = new THREE.Fog(scene.background.getHex(), TOD.fogStart, TOD.fogEnd);
// MatchCameraSystem.prefab: near clip 7, far 1000, fov 25
const camera = new THREE.PerspectiveCamera(25, 1, 7, 1000);
(window as any).__cam = camera;
// Unity is left-handed: render the whole Unity-space world through an X mirror.
const world = new THREE.Group();
world.scale.x = -1;
scene.add(world);
(window as any).__scene = scene;
// Unity's diffuse has no 1/PI, three's has: scale punctual + ambient lights by PI.
// Ambient mode Flat (RenderSettings.m_AmbientMode 3).
scene.add(new THREE.AmbientLight(new THREE.Color(TOD.ambient, TOD.ambient, TOD.ambient), Math.PI));
const sunColor = new THREE.Color(TOD.color[0], TOD.color[1], TOD.color[2]);
const sun = new THREE.DirectionalLight(sunColor, TOD.intensity * Math.PI);
const fwdU = (pitch: number, yaw: number) => { // Quaternion.Euler(pitch, yaw, *) * Vector3.forward
  const rx = THREE.MathUtils.degToRad(pitch), ry = THREE.MathUtils.degToRad(yaw);
  return new THREE.Vector3(Math.sin(ry) * Math.cos(rx), -Math.sin(rx), Math.cos(ry) * Math.cos(rx));
};
const sunDirU = fwdU(TOD.rot[0], TOD.rot[1]);
sun.position.set(sunDirU.x * 100, -sunDirU.y * 100, -sunDirU.z * 100);
scene.add(sun);
// DefaultStadiumEnvironment.prefab "Spots": 4 Spot Light.prefab (range 200, angle 110, inner 0)
const SPOT_COLOR = new THREE.Color(0.9254902, 1, 0.92156863);
const spotsU = ([[96, 74.9, 225], [-10.19, -11.65, 45], [96.84, -11.65, -45], [-10.7, 74.9, 135]] as number[][]).map(([x, z, yaw]) => ({ pos: new THREE.Vector3(x, 28.27, z), dir: fwdU(12.63, yaw) }));
if (TOD.spots > 0) for (const sp of spotsU) {
  const l = new THREE.SpotLight(SPOT_COLOR, TOD.spots * Math.PI, 200, THREE.MathUtils.degToRad(55), 1, 2);
  l.position.set(-sp.pos.x, sp.pos.y, sp.pos.z);
  l.target.position.set(-(sp.pos.x + sp.dir.x * 10), sp.pos.y + sp.dir.y * 10, sp.pos.z + sp.dir.z * 10);
  scene.add(l, l.target);
}
const grassLight = { color: sunColor.clone().multiplyScalar(TOD.intensity), dirU: sunDirU, fog: scene.fog as THREE.Fog, spots: spotsU, spotColor: SPOT_COLOR.clone().multiplyScalar(TOD.spots) };
const grass = makeGrassMaterials(grassLight);
const post = makePostFX(renderer, scene, camera, !V2);
const FX = new URLSearchParams(location.search).get("fx") !== "0"; // ?fx=0: no post-processing (weak phones)

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  post.setSize(w, h, renderer.getPixelRatio());
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// Unity transform helper: group with Unity TRS inside the mirrored world
function unityGroup(pos: number[], rot: number[], scl: number[]) {
  const g = new THREE.Group();
  g.position.set(pos[0], pos[1], pos[2]);
  g.quaternion.set(rot[0], rot[1], rot[2], rot[3]);
  g.scale.set(scl[0], scl[1], scl[2]);
  return g;
}
// meshes come from right-handed FBX; Unity's importer mirrors X
function mirror(o: THREE.Object3D) { const m = new THREE.Group(); m.scale.x = -1; m.add(o); return m; }

// ---------------------------------------------------------------- stadium
const matCache = new Map<string, THREE.Material>();
function unityMat(m: any): THREE.Material | null {
  if (!m) return null;
  const key = m.path;
  if (matCache.has(key)) return matCache.get(key)!;
  // URP Lit properties from the .mat: _BaseMap tiling/offset, _Surface, _AlphaClip/_Cutoff, _Cull, _Smoothness, _BumpMap
  const name = m.tex ? m.tex.split("/").pop().replace(/\.tga$/i, ".png") : null;
  const withST = (t: THREE.Texture) => {
    if (!m.st || (m.st[0] === 1 && m.st[1] === 1 && m.st[2] === 0 && m.st[3] === 0)) return t;
    const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(m.st[0], m.st[1]); c.offset.set(m.st[2], m.st[3]); c.needsUpdate = true;
    return c;
  };
  const transparent = m.Surface === 1, clip = m.AlphaClip === 1;
  const foliage = /Leaves|Grass_MAT/i.test(m.path); // transparent+clip foliage: cutout avoids sorting artefacts
  const normal = m.normal && /\.(png|tga)$/i.test(m.normal) ? m.normal.split("/").pop().replace(/\.tga$/i, ".png") : null;
  const mat = new THREE.MeshStandardMaterial({
    map: name ? withST(tex(name)) : null,
    normalMap: normal ? withST(tex(normal, false)) : null,
    color: m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : 0xffffff,
    roughness: 1 - (m.Smoothness ?? 0.5) * 0.8, metalness: m.Metallic ?? 0,
    transparent: transparent && !foliage, depthWrite: !transparent || foliage,
    alphaTest: foliage ? 0.4 : clip ? Math.max(0.01, m.Cutoff ?? 0) : 0,
    side: m.Cull === 0 || foliage ? THREE.DoubleSide : THREE.FrontSide,
  });
  matCache.set(key, mat);
  return mat;
}
function glbNameFor(fbxPath: string) {
  if (fbxPath.includes("GoalNet")) return "GoalNet__Goalnet3";
  const i = fbxPath.indexOf("/Model/");
  return fbxPath.slice(i + 7).replace(/\.fbx$/i, "").split("/").join("__");
}

async function buildStadium(layout: any[]) {
  const glbs = new Map<string, any>();
  const need = new Set<string>();
  for (const o of layout) if ((o.kind === "mesh" || o.kind === "model") && o.ref) need.add(glbNameFor(o.ref[0]));
  await Promise.all([...need].map(async (n) => glbs.set(n, await loadGLB(n))));
  const geoCache = new Map<string, { geo: THREE.BufferGeometry; node: THREE.Object3D; mat: THREE.Material }>();
  for (const o of layout) {
    if (Math.abs(o.pos?.[0] ?? 0) > 160 || Math.abs(o.pos?.[2] ?? 0) > 160) continue;
    // training goals and the lone fence posts behind each goal: from the TV camera they read as stray goal posts
    if (V2 && (/^GoalnetSmall/.test(o.name || "") || (o.ref?.[1] === "Stick" && /Fence\.fbx$/.test(o.ref?.[0] || "")))) continue;
    // owner: no clutter round the pitch — the training kit (mannequins, hurdles, cones, rings, cone sticks), the cones,
    // benches and bins are left out; banners go too; fence, floodlights and the greenery stay
    if (V2 && (/Equipments\.fbx$/.test(o.ref?.[0] || "") || ["Cone", "GarbageCan", "Seat"].includes(o.ref?.[1]) || /Banners\.fbx$/.test(o.ref?.[0] || ""))) continue;
    if (o.kind === "mesh") {
      const gname = glbNameFor(o.ref[0]);
      const key = gname + "/" + o.ref[1];
      let entry = geoCache.get(key);
      if (!entry) {
        const sceneG = glbs.get(gname).scene as THREE.Object3D;
        const node = sceneG.getObjectByName(o.ref[1]) as THREE.Mesh;
        if (!node) continue;
        entry = { geo: (node as any).geometry, node, mat: (node as any).material };
        geoCache.set(key, entry);
      }
      const mesh = new THREE.Mesh(entry.geo, unityMat(o.mats?.[0]) || entry.mat);
      mesh.quaternion.copy(entry.node.quaternion);
      // Z-up (3ds Max) sources: Unity bakes the axis conversion the other way round for a lone mesh
      if (Math.abs(mesh.quaternion.x - Math.SQRT1_2) < 1e-3 && Math.abs(mesh.quaternion.w - Math.SQRT1_2) < 1e-3) mesh.quaternion.x = -mesh.quaternion.x;
      mesh.scale.copy(entry.node.scale);
      const g = unityGroup(o.pos, o.rot, o.scl);
      g.add(mirror(mesh));
      world.add(g);
    } else if (o.kind === "model") {
      const src = glbs.get(glbNameFor(o.ref[0])).scene.clone(true);
      src.traverse((m: any) => {
        if (!m.isMesh) return;
        const n = m.material?.name || "";
        // GoalnetHome.prefab materials: goalPole (posts/bar 0.887 grey, metallic 0.2, smoothness 0.3), goalBackPole
        // (the support frame behind the net, blue-grey 0.345/0.41/0.585), goalGroundPole (0.47 grey), goalNetHome
        // (goalNet2.png, alpha clip, two-sided)
        const kind = /Net/i.test(n) || m.name === "exported" ? "net" : /Back/i.test(n) || m.name === "Shape004" ? "back" : /Ground/i.test(n) || m.name === "Shape003001" ? "ground" : "pole";
        // GoalnetHome.prefab transform overrides (Unity X = -glTF X): the back-pole frame sits 0.72 m nearer the goal,
        // the net is lifted 8 cm, moved 0.102 m and squeezed to 0.97 in depth so it hangs from the crossbar
        if (kind === "back") {
          m.position.x -= 0.72;
          // the owner's call: the two back stanchions half as thick (15 → 7.5 cm) and a faded white instead of the
          // asset's blue-grey goalBackPole. Each pole is a tube along the mesh's z: pull x/y halfway to its axis.
          if (!m.userData.thin) {
            m.userData.thin = true;
            m.geometry = m.geometry.clone();
            const pa = m.geometry.attributes.position as THREE.BufferAttribute;
            for (const side of [-1, 1]) {
              let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
              for (let i = 0; i < pa.count; i++) if (Math.sign(pa.getY(i)) === side) { x0 = Math.min(x0, pa.getX(i)); x1 = Math.max(x1, pa.getX(i)); y0 = Math.min(y0, pa.getY(i)); y1 = Math.max(y1, pa.getY(i)); }
              const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
              for (let i = 0; i < pa.count; i++) if (Math.sign(pa.getY(i)) === side) pa.setXY(i, cx + (pa.getX(i) - cx) * 0.5, cy + (pa.getY(i) - cy) * 0.5);
            }
            pa.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
          }
          m.material = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.78, 0.76), metalness: 0, roughness: 0.95 });
          m.castShadow = true;
          return;
        }
        if (kind === "net") {
          m.position.x -= 0.102; m.position.y += 0.08; m.scale.x *= 0.97;
          const t = tex("goalNet2.png", true, true);
          t.repeat.set(1.9, 1.9); // goalNetHome.mat Tiling
          m.material = netMaterial(t);
        } else if (kind === "ground") m.material = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.47, 0.47, 0.47), roughness: 1 });
        // goalPole: matt light grey (0.887 albedo × the ×π sun went over 1 and bloomed: "подсветка")
        else { m.material = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.887, 0.887, 0.887), metalness: 0.2, roughness: 0.701 }); m.castShadow = true; } // goalPole.mat
      });
      const g = unityGroup(o.pos, o.rot, o.scl);
      g.add(mirror(src));
      world.add(g);
    } else if (o.kind === "prim") {
      const name = o.name;
      if (name === "Grass") {
        const geo = new THREE.BufferGeometry();
        const x0 = 42.6 - 50, x1 = 42.6 + 50, z0 = 29.95 - 50, z1 = 29.95 + 50;
        geo.setAttribute("position", new THREE.Float32BufferAttribute([x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1], 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
        geo.setIndex([0, 2, 1, 0, 3, 2]);
        // GrassLayersModded: 5 shell layers, TotalHeight 0.2 (quad sits at y -0.035)
        grass.mats.forEach((mat, l) => {
          const field = new THREE.Mesh(geo, mat);
          field.position.y = -0.035;
          field.renderOrder = -10 + l;
          world.add(field);
        });
      } else if (name === "Pole") {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 2, 10), new THREE.MeshStandardMaterial({ color: 0xffffff }));
        const g = unityGroup(o.pos, o.rot, o.scl); g.add(m); world.add(g);
      } else if (name === "Flag") {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ color: 0xffd21a, side: THREE.DoubleSide }));
        m.rotation.x = -Math.PI / 2;
        const g = unityGroup(o.pos, o.rot, o.scl); g.add(m); world.add(g);
      }
    }
  }
}

// ---------------------------------------------------------------- players
const SKIN = [[0, [0.953, 0.747, 0.553]], [0.556, [0.613, 0.424, 0.309]], [0.774, [0.151, 0.1, 0.079]], [1, [0.038, 0.025, 0.019]]] as [number, number[]][];
function skinColor(i: number) { // SkinColors.asset gradient
  const t = i / 6;
  for (let k = 1; k < SKIN.length; k++) if (t <= SKIN[k][0]) {
    const [t0, c0] = SKIN[k - 1], [t1, c1] = SKIN[k]; const f = (t - t0) / (t1 - t0);
    return c0.map((v, j) => v + (c1[j] - v) * f);
  }
  return SKIN[SKIN.length - 1][1];
}
const HAIR_COLORS = [0x5a3a22, 0x3a2414, 0x141010, 0xe8d08a, 0xd9b44a, 0x8a8a8a, 0xeeeeee, 0x3c8a3c, 0x1e4a1e, 0x3a5ad0, 0x1a2a6a, 0xd06a5a, 0xa02020, 0xe8a060, 0xd06a1a];
const BOOTS = [[0.05, 0.05, 0.05], [0.95, 0.95, 0.95], [0, 0.82, 1], [1, 0.4, 0], [0.9, 0.1, 0.4]];

interface View { arms?: { bone: THREE.Bone | null; elbow: THREE.Object3D | null; hand: THREE.Object3D | null; sign: number }[]; one?: { a: THREE.AnimationAction; until: number; yaw: number }; turnRef?: { dir: THREE.Vector3; t: number }; lastSp?: number; hands?: THREE.Object3D[]; feet?: THREE.Object3D[]; fo?: number[]; fpos?: THREE.Vector3; p: Player; root: THREE.Group; mixer: THREE.AnimationMixer; acts: Record<string, THREE.AnimationAction>; cur: THREE.AnimationAction | null; actAt: number; shadow: THREE.Mesh; label?: HTMLElement }
const views: View[] = [];
(window as any).__views = views;
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const playerShadowMat = new THREE.MeshBasicMaterial({ map: tex("playerShadow.png"), transparent: true, depthWrite: false, opacity: 0.75, color: 0x000000 });
const ballShadowMat = new THREE.MeshBasicMaterial({ map: tex("ballShadow.png"), transparent: true, depthWrite: false, opacity: 0.8, color: 0x000000 });

async function makePlayerView(tpl: PlayerTemplate, p: Player, kitTex: Map<string, THREE.Texture>, kitKey: (p: Player) => Promise<string>) {
  const body = clonePlayer(tpl);
  const key = await kitKey(p);
  const mat = new THREE.MeshStandardMaterial({ map: kitTex.get(key)!, normalMap: tex("PlayerNormal.png", false), roughness: 0.78 });
  body.traverse((o: any) => { if (o.isSkinnedMesh) { o.material = mat; o.frustumCulled = false; } });
  const inner = mirror(body);
  const root = new THREE.Group();
  root.add(inner);
  world.add(root);
  body.updateMatrixWorld(true);
  // hair & beard (PlayerGraphic.hairRenderers / facialHairRenderers), attached to the head bone
  const head = body.getObjectByName("Head")!;
  const addHair = (file: string, color: number) => {
    const h = tpl.hairs[file].clone(true);
    h.traverse((o: any) => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color, roughness: 0.9 }); });
    body.add(h);
    body.updateMatrixWorld(true);
    head.attach(h);
  };
  if (p.data.HairStyles > 0 && HAIR_FILES[p.data.HairStyles - 1]) addHair(HAIR_FILES[p.data.HairStyles - 1], HAIR_COLORS[p.data.HairColor] ?? 0x222222);
  if (p.data.FacialHairStyles > 0 && FACIAL_FILES[p.data.FacialHairStyles - 1]) addHair(FACIAL_FILES[p.data.FacialHairStyles - 1], HAIR_COLORS[p.data.FacialHairColor] ?? 0x222222);
  const mixer = new THREE.AnimationMixer(body);
  const acts: Record<string, THREE.AnimationAction> = {};
  for (const [n, c] of Object.entries(tpl.clips)) {
    const a = mixer.clipAction(c);
    if (!LOOPS.has(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    acts[n] = a;
  }
  const shadow = new THREE.Mesh(shadowGeo, playerShadowMat);
  shadow.scale.set(1.6, 1, 1.6);
  shadow.position.y = 0.02;
  world.add(shadow);
  const v: View = { p, root, mixer, acts, cur: null, actAt: -1, shadow };
  const hand = (side: string) => { let f: THREE.Object3D | undefined; body.traverse((o) => { if (!f && /(^|[^A-Za-z])?(Left|Right)Hand$/.test(o.name) && o.name.endsWith(side + "Hand")) f = o; }); return f; };
  const hl = hand("Left"), hr = hand("Right");
  if (hl && hr) v.hands = [hl, hr];
  const foot = (side: string) => { let f: THREE.Object3D | undefined; body.traverse((o) => { if (!f && o.name.endsWith(side + "ToeBase")) f = o; }); if (!f) body.traverse((o) => { if (!f && o.name.endsWith(side + "Foot")) f = o; }); return f; };
  const fl = foot("Left"), fr = foot("Right");
  if (fl && fr) v.feet = [fl, fr];
  mixer.setTime(Math.random() * 5);
  views.push(v);
  return v;
}
// AA Soccer Mega Animations Pack: aa-full.glb = 214 takes on a Mixamo rig (Blender aa_export.py + retarget_aa.py from
// ft3-pigaa/tools/match-3d), retargeted here under their own names (Player_RunF_RF, Goal_CatchBall_L_Succ, …).
// The engine plays them by name and times ball contact from their key moments (engine CLIP).
const ACT_SCALE: Record<string, number> = {};
const AA_LOOP = /(Idle|Idel|Waiting|WalkF|WalkB|JogF|JogB|RunF|CMove|CIdle_[RL]$|Dribble[FBLR]|Goal_Move_|ThrowB_Idle|Ball_Jog|Ball_Run|Down_F|HoldBall_[RLF][DU]$)/;
const AA_ONCE = /(Turn|Brake|SpeedUp|Emo|Celebration)/;
async function loadAAClips(tpl: PlayerTemplate) {
  let src: any;
  try { src = await loadGLB("aa-full"); } catch { src = await loadGLB("aa-moves"); }
  const anims: THREE.AnimationClip[] = src.animations;
  for (let i = 0; i < anims.length; i++) {
    const take = anims[i].name;
    if (i % 12 === 0) { status(`Анимации AA Soccer Mega Animations Pack… ${i}/${anims.length}`); await new Promise((r) => setTimeout(r)); }
    try {
      tpl.clips[take] = retarget(tpl.scene, src, { name: take, first: 0, last: Math.round(anims[i].duration * 30), loop: true, anim: take });
      CLIP[take] = clipMarks[take];
      if (AA_LOOP.test(take) && !AA_ONCE.test(take)) LOOPS.add(take);
    } catch (e) { console.warn("AA clip", take, e); }
  }
  (window as any).__aaPace = clipPace; (window as any).__aaMarks = clipMarks;
}
const LOOPS = new Set([...(V2 ? ["Jog", "SidestepL", "GKIdleNormal"] : []), "Idle", "Running", "Walk Forward", "Walk Backward", "Backward", "LeftStrafe", "RightStrafe", "Left Walk", "Right Walk", "DribbleNew", "GKIdleHolding", "Sidestep", "Spin", "ThrowIdle", "Backward Left", "GKAir"]);

// GoalNetShader.shadergraph: the net's vertices are pushed away from the ball within MaxRadius, scaled by the global
// _NetsFactor that Ball.LateUpdate raises on a goal (lerp ×5/s up for 0.25 s, ×0.5/s back) plus a scrolling noise
// wobble, so the net bellies out round the ball and settles slowly
const NET = { ball: { value: new THREE.Vector3(0, -50, 0) }, factor: { value: 0 }, time: { value: 0 }, vel: { value: new THREE.Vector3() } };
function netMaterial(map: THREE.Texture) {
  // goalNetHome.mat on GoalNetShader: Color 1.2 × goalNet2, Metallic 0.4, Smoothness 0.15, AlphaThreshold 0.3, cull off
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.3, side: THREE.DoubleSide, color: new THREE.Color(0.8, 0.8, 0.8), roughness: 0.85, metalness: 0.4 }); // 1.2 in Unity; ours is darkened so the bloom pass does not make it glow
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNetBall = NET.ball; sh.uniforms.uNetFactor = NET.factor; sh.uniforms.uNetTime = NET.time; sh.uniforms.uNetVel = NET.vel;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uNetBall; uniform float uNetFactor; uniform float uNetTime; uniform vec3 uNetVel;")
      .replace("#include <project_vertex>", `
        // GoalNetShader.shadergraph, node for node (world space = Unity/engine coords; our world mirrors X):
        //   d = |P - _BallPosition|; k = clamp(MaxRadius - d, 0, MaxRadius) * DistortPower * pow(max(MaxRadius - d, 0), DistanceToRadiusPower)
        //   h = clamp((P.y - MinVertexHeight) * HeightMultiplier, 0, MaxHeightPower); behind = clamp(MinPoint - P.x) (home) / clamp(P.x - 85) (away)
        //   off = N * k * h * behind; off += off * voronoi; P' = lerp(P, P + off, _NetsFactor)
        // goalNetHome.mat: MaxRadius 8, DistortPower 0.0009, DistanceToRadiusPower 2.75, HeightMultiplier 3, MaxHeightPower 0.4, MinVertexHeight -0.02
        vec4 nw = modelMatrix * vec4(transformed, 1.0);
        vec3 pe = vec3(-nw.x, nw.y, nw.z);
        vec3 be = vec3(-uNetBall.x, uNetBall.y, uNetBall.z);
        vec3 nwn = normalize(mat3(modelMatrix) * objectNormal);
        vec3 ne = vec3(-nwn.x, nwn.y, nwn.z);
        float nd = distance(pe, be);
        float nr = max(8.0 - nd, 0.0);
        float nk = clamp(8.0 - nd, 0.0, 8.0) * 0.0009 * pow(nr, 2.75);
        float nh = clamp((pe.y + 0.02) * 3.0, 0.0, 0.4);
        float nb = pe.x < 42.5 ? clamp(0.0 - pe.x, 0.0, 1.0) : clamp(pe.x - 85.0, 0.0, 1.0);
        vec3 off = ne * nk * nh * nb;
        float vor = 0.5 + 0.5 * sin(pe.y * 4.0 + pe.z * 3.0 + uNetTime * 0.6) * sin(pe.z * 5.0 - pe.y * 2.0 - uNetTime * 0.4); // stands in for the voronoi sample
        off += off * vor;
        pe += off * uNetFactor;
        nw.xyz = vec3(-pe.x, pe.y, pe.z);
        transformed = (inverse(modelMatrix) * nw).xyz;
        #include <project_vertex>`);
  };
  return m;
}
function fadeTo(v: View, name: string, speed = 1, fade = 0.22) {
  const a = v.acts[name];
  if (!a) return;
  a.timeScale = speed;
  if (v.cur === a) return;
  a.reset().setEffectiveWeight(1).play();
  if (v.cur) v.cur.crossFadeTo(a, fade, false);
  v.cur = a;
}
// dribbling one-shots: a burst of pace (DSpeedUp) or a sharp turn with the ball (DTurnJog L/R/B). The turn takes keep
// the body's turn in the hips, so the root holds its old heading until the take ends.
function dribbleOneShot(v: View, sp: number, f: string, t: number): string | null {
  const p = v.p;
  if (v.one && t < v.one.until) return null;
  const vd = p.vel.clone().setY(0);
  const prevSp = v.lastSp ?? sp; v.lastSp = sp;
  if (sp < 1) { v.turnRef = undefined; return null; }
  vd.normalize();
  if (!v.turnRef || t - v.turnRef.t > 0.35) v.turnRef = { dir: vd.clone(), t };
  const ref = v.turnRef.dir;
  const cos = THREE.MathUtils.clamp(ref.dot(vd), -1, 1), ang = THREE.MathUtils.radToDeg(Math.acos(cos));
  const right = vd.x * ref.z - vd.z * ref.x;
  let take: string | null = null;
  if (ang > 135) take = `Player_DTurnJogB_${f}`;
  else if (ang > 60) take = right > 0 ? `Player_DTurnJogR_${f}` : `Player_DTurnJogL_${f}`;
  else if ((prevSp < 2.2 && sp > 3.2) || (prevSp < 3.6 && sp > 4.2)) take = `Player_DSpeedUp_${f}`;
  if (!take || !v.acts[take]) return null;
  const a = v.acts[take];
  const stat = ((window as any).__oneShots ||= {}); stat[take] = (stat[take] || 0) + 1;
  a.reset().setEffectiveWeight(1).play();
  a.timeScale = 1.15;
  if (v.cur && v.cur !== a) v.cur.crossFadeTo(a, 0.12, false);
  v.cur = a;
  const dur = (CLIP[take]?.dur ?? 0.8) / 1.15;
  const yaw = take.includes("SpeedUp") ? Math.atan2(vd.x, vd.z) : Math.atan2(ref.x, ref.z);
  v.one = { a, until: t + dur * 0.85, yaw };
  v.turnRef = { dir: vd.clone(), t: t + dur };
  return take;
}
// The AA run/jog takes come over onto this body with the upper arms ~15° too far out (elbows 13–16 cm outside the
// shoulders, hands swinging 35 cm out to the sides; the walk is fine). Pull both upper arms in towards the body
// round the body's forward axis while a running take plays. The sign is found once per arm by trying it.
const TUCK = /RunF|JogF|JogB|WalkF|WalkB|Dribble|DSpeedUp|DTurnJog|SpeedUp|RunBrake|CMove|Ball_Run|Ball_Jog/;
function tuckArms(v: View) {
  if ((window as any).__noTuck) return;
  const name = v.cur?.getClip().name || "";
  if (!TUCK.test(name) || (v.p.action && v.p.action.clip && !TUCK.test(v.p.action.clip) && match.time < v.p.actionUntil)) return;
  const arms = (v.arms ||= ["Left", "Right"].map((n) => {
    const f = (k: string) => { let b: THREE.Bone | null = null; v.root.traverse((o: any) => { if (!b && o.isBone && o.name.replace(/^mixamorig\d*:?/, "") === k) b = o; }); return b as THREE.Bone | null; };
    return { bone: f(n + "Arm"), elbow: f(n + "ForeArm") as THREE.Object3D | null, hand: f(n + "Hand") as THREE.Object3D | null, sign: 0 };
  }));
  // The AA running takes swing the elbows ~20 cm out past the shoulders on this rig ("chicken wings"). Each arm is
  // kept exactly as animated (its forward/back swing and bend) except sideways: the elbow is held 17–23 cm off the
  // body's midline, beside the torso, and the hand outside the torso (never into it, never across it). Done as a
  // direct aim of the bone at the corrected point — no guessed rotation signs, so an arm can never fold up or cross.
  v.root.updateMatrixWorld(true);
  const aimTo = (bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) => {
    const par = bone.parent!;
    const o = par.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const c = par.worldToLocal(child.getWorldPosition(new THREE.Vector3())).sub(o).normalize();
    const t = par.worldToLocal(v.root.localToWorld(target.clone())).sub(o).normalize();
    if (c.dot(t) > 0.99995) return;
    bone.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(c, t));
    bone.updateMatrixWorld(true);
  };
  for (const a of arms) {
    if (!a.bone || !a.elbow || !a.hand || !a.bone.parent) continue;
    const sh = v.root.worldToLocal(a.bone.getWorldPosition(new THREE.Vector3()));
    const side = Math.sign(sh.x) || 1;
    // upper arm: same length and the same swing, only the elbow's sideways offset is limited
    const el = v.root.worldToLocal(a.elbow.getWorldPosition(new THREE.Vector3()));
    const len = el.distanceTo(sh);
    const ex = side * THREE.MathUtils.clamp(el.x * side, 0.17, 0.23);
    if (Math.abs(ex - el.x) > 0.005) {
      const tgt = el.clone(); tgt.x = ex;
      // keep the upper-arm length: re-solve its height so the bone is not stretched
      const dxz = Math.hypot(tgt.x - sh.x, tgt.z - sh.z);
      tgt.y = sh.y - Math.sqrt(Math.max(0.0001, len * len - dxz * dxz)) * Math.sign(sh.y - el.y || 1);
      aimTo(a.bone, a.elbow, tgt);
    }
    // forearm: the hand stays beside the hip / in front of the belly, outside the torso and on its own side
    const e2 = v.root.worldToLocal(a.elbow.getWorldPosition(new THREE.Vector3()));
    const hd = v.root.worldToLocal(a.hand.getWorldPosition(new THREE.Vector3()));
    const flen = hd.distanceTo(e2);
    const minX = hd.z > e2.z + 0.12 ? 0.1 : 0.15; // in front of the body it may come in further
    const hx = side * THREE.MathUtils.clamp(hd.x * side, minX, 0.25);
    if (Math.abs(hx - hd.x) > 0.005) {
      const tgt = hd.clone(); tgt.x = hx;
      const d = tgt.clone().sub(e2).setLength(flen);
      aimTo(a.elbow, a.hand, e2.clone().add(d));
    }
  }
}
function driveAnimation(v: View, t: number, dt: number) {
  const p = v.p;
  if (p.action && t < p.actionUntil + 0.05) {
    if (v.actAt !== p.action.at) {
      v.actAt = p.action.at; v.one = undefined;
      const a = v.acts[p.action.clip];
      if (a) {
        a.reset(); a.timeScale = (p.action.speed || 1) * (ACT_SCALE[p.action.clip] || 1); a.setEffectiveWeight(1).play();
        // an action may be started part-way in (a first touch joins its take at the contact frame)
        if (t > p.action.at + 0.02) a.time = Math.min(a.getClip().duration, (t - p.action.at) * a.timeScale);
        if (v.cur && v.cur !== a) v.cur.crossFadeTo(a, 0.1, false); v.cur = a;
      }
    }
  } else {
    const sp = p.vel.length();
    const f = p.dir;
    const fwd = p.vel.x * f.x + p.vel.z * f.z;
    const right = p.vel.x * f.z - p.vel.z * f.x; // Unity left-handed right = (f.z, 0, -f.x)
    let clip = "Idle", s = 1, handled = false;
    if (p.gkHolding && match.phase !== "playing" && (sp < 0.3 || !V2)) clip = "ThrowIdle";
    else if (p.gkHolding && !V2) clip = "GKIdleHolding"; // v2: the AA keeper walks/runs with the ball in his hands (below)
    else if (p.gkHolding && sp < 0.3) clip = "Goal_Ball_Idle";
    else if (sp < 0.3) clip = p.isGK ? "GKIdleNormal" : "Idle";
    else if (V2 && CLIP["Player_RunF_RF"]) {
      // AA takes; each loop plays at its own measured ground pace (feet don't slide)
      const pace = (c: string, d: number) => (clipPace[c] > 0.3 ? clipPace[c] : d);
      const lat = Math.abs(right) > Math.abs(fwd);
      if (p.isGK) {
        if (p.gkHolding) { clip = sp < 0.3 ? "Goal_Ball_Idle" : sp < 3 ? "Goal_Ball_Jog_F_RF" : "Goal_Ball_Run_F_RF"; }
        else if (sp < 0.3) clip = match.ball.pos.distanceTo(p.pos) > 40 ? `Goal_Waiting0${(p.team!.side % 3) + 1}` : "Goal_Idel";
        else if (sp > 3.2) clip = "Player_RunF_RF";
        else if (lat) clip = right > 0 ? "Goal_Move_R" : "Goal_Move_L";
        else clip = fwd > 0 ? (sp > 2 ? "Player_JogF_RF" : "Goal_Move_F_RF") : "Goal_Move_B_RF";
      } else if (p.gkHolding) clip = match.phase === "throwin" ? "Player_ThrowB_Idle" : "Player_Idle";
      else if (sp < 0.3) {
        clip = p.jockey ? "Player_CIdle_R" : match.phase !== "playing" && match.phase !== "goal" ? `Player_Waiting0${(p.idx % 6) + 1}` : "Player_Idle";
      } else if (p.holding) {
        // AA dribbling set: his stronger foot leads (a quarter of the players are left-footed); burst = DSpeedUp,
        // sharp change of direction = DTurnJog L/R/B (played as one-shots below)
        const f = p.idx % 4 === 1 ? "L" : "R";
        clip = lat && sp < 3 ? (right > 0 ? "Player_DribbleR_R" : "Player_DribbleL_L") : fwd < 0 ? `Player_DribbleB_${f}` : sp > 4.4 ? `Player_RunF_${f}F` : `Player_DribbleF_${f}`;
        const one = dribbleOneShot(v, sp, f, t);
        if (one) clip = one;
      } else if (p.jockey) {
        clip = lat ? (right > 0 ? "Player_CMoveR" : "Player_CMoveL") : fwd > 0 ? "Player_CMoveF_R" : "Player_CMoveB_R";
      } else if (fwd > sp * 0.5 || sp > 0.7) clip = sp < 1.8 ? "Player_WalkF_RF" : sp < 4.3 ? "Player_JogF_RF" : "Player_RunF_RF";
      else if (fwd < -sp * 0.6) clip = sp < 1.8 ? "Player_WalkB_RF" : "Player_JogB_RF";
      else clip = "Player_WalkF_RF"; // turning into the run: no crab-walk
      if (!v.acts[clip]) clip = "Player_Idle";
      if (v.one && t < v.one.until) { v.mixer.update(dt); v.root.position.copy(p.pos); v.root.rotation.y = v.one.yaw; v.shadow.position.set(p.pos.x, 0.02, p.pos.z); tuckArms(v); return; }
      if (v.one) { v.one = undefined; }
      s = sp < 0.3 ? 1 : sp / pace(clip, sp);
      fadeTo(v, clip, THREE.MathUtils.clamp(s, 0.6, 1.8), 0.2);
      handled = true;
    }
    else if (p.holding) { clip = "DribbleNew"; s = sp / 3.0; }
    else if (fwd > sp * 0.6) { if (sp < 1.7) { clip = "Walk Forward"; s = sp / 1.35; } else { clip = "Running"; s = sp / 3.7; } }
    else if (fwd < -sp * 0.6) { if (sp < 1.7) { clip = "Walk Backward"; s = sp / 1.2; } else { clip = "Backward"; s = sp / 2.6; } }
    else if (p.isGK) { clip = "Sidestep"; s = sp / 2.2; }
    else if (right > 0) { clip = sp < 1.7 ? "Right Walk" : "RightStrafe"; s = sp / (sp < 1.7 ? 1.2 : 2.8); }
    else { clip = sp < 1.7 ? "Left Walk" : "LeftStrafe"; s = sp / (sp < 1.7 ? 1.2 : 2.8); }
    if (!handled) fadeTo(v, clip, THREE.MathUtils.clamp(s, 0.5, 1.6));
  }
  v.mixer.update(dt);
  v.root.position.copy(p.pos);
  v.root.rotation.y = Math.atan2(p.dir.x, p.dir.z);
  tuckArms(v);
  if (p.gkHolding && v.hands) {
    // ball between the palms (throw-ins, keeper): engine space = the mirrored world group's local space
    v.root.updateMatrixWorld(true);
    const a = v.hands[0].getWorldPosition(new THREE.Vector3()), b = v.hands[1].getWorldPosition(new THREE.Vector3());
    const c = a.add(b).multiplyScalar(0.5);
    p.handBall = world.worldToLocal(c);
  } else p.handBall = null;
  v.shadow.position.set(p.pos.x, 0.02, p.pos.z);
  footContact(v);
}
// Dribbling: the frame his playing foot is furthest out in front (it swings through the ball) is reported to the
// engine, which plays the ball then — the ball and the boot meet in the picture.
function footContact(v: View) {
  const p = v.p;
  if (!p.holding || p.gkHolding || !v.feet || !v.cur) { v.fo = undefined; p.footTouch = null; return; }
  const lead = p.idx % 4 === 1 ? 0 : 1; // his stronger foot (the dribble takes' _L / _R)
  v.root.updateMatrixWorld(true);
  const w = world.worldToLocal(v.feet[lead].getWorldPosition(new THREE.Vector3()));
  const fo = (w.x - p.pos.x) * p.dir.x + (w.z - p.pos.z) * p.dir.z;
  const h = v.fo;
  if (h && h.length === 2 && h[1] >= h[0] && h[1] > fo && h[1] > 0.28 && v.fpos && v.fpos.y < 0.4) {
    const c = v.cur, per = c.getClip().duration / Math.max(0.3, Math.abs(c.timeScale));
    p.footTouch = { x: v.fpos.x, z: v.fpos.z, period: per, reach: h[1] };
  }
  v.fo = h ? [h[h.length - 1], fo] : [fo];
  v.fpos = w;
}

// ---------------------------------------------------------------- camera
function clampWithCurve(value: number, min: number, max: number, c: (x: number) => number): [number, number] {
  const cl = THREE.MathUtils.clamp(value, min, max), size = max - min, perc = (cl - min) / size;
  return [THREE.MathUtils.lerp(min + size / 2, cl, c(perc)), perc];
}
// Unity AnimationCurve.Evaluate: cubic Hermite between keys (time, value, inSlope, outSlope), clamped outside
type Key = [number, number, number, number];
const curve = (k: Key[]) => (t: number) => {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) {
    const [t0, p0, , o0] = k[i - 1], [t1, p1, i1] = k[i];
    const dt = t1 - t0, u = (t - t0) / dt, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * o0 * dt + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * i1 * dt;
  }
  return k[k.length - 1][1];
};
// Cameras/StadiumCamera.asset ("Stadium") and Cameras/HighStadiumCamera.asset ("StadiumHigh")
const XR: Key[] = [[0, 0, 1.2697928, 1.2697928], [0.18582903, 0.4103938, 1.3737785, 1.3737785], [0.49680325, 0.5884964, 0.06594356, 0.06594356], [0.85056186, 0.37628978, -1.447963, -1.447963], [1.0021765, 0.014480714, -1.5956024, -1.5956024]];
const YR: Key[] = [[0, 0, 3.7306018, 3.7306018], [0.08533931, 0.90514255, 1.0481633, 1.0481633], [0.5008685, 1.0033249, 0.16864564, 0.16864564], [0.9365031, 0.93901813, -0.34909987, -0.34909987], [1.0021765, 0.014480714, -3.5779543, -3.5779543]];
const XP: Key[] = [[0, 0, 3.7306018, 3.7306018], [1.0021765, 0.014480714, -3.5779543, -3.5779543]];
const OFF: Key[] = [[0, 0.99938965, -2.2270107, -2.2270107], [0.9963989, 0.008766174, -0.49461746, -0.49461746]];
const ZOOM: Key[] = [[0.0027168253, 0.70311517, 0.9064437, 0.9064437], [0.49700564, 1.0020661, 0, 0], [1.0014954, 0.7004332, -0.817519, -0.817519]];
const CAMS = {
  stadium: { Z: -43.4, Y: 15.9, minXR: -28.9, minXP: 20, maxXP: 65, zz: curve([[0.007171631, 0.003112793, 0, 0], [1.0003967, 1.0011597, 0, 0]]), zzMul: 0.05, zoomMul: 40 },
  high: { Z: -39.4, Y: 19.9, minXR: -20, minXP: 40, maxXP: 45, zz: curve([[0, 0, 0, 0], [1, 1, 0, 0]]), zzMul: 0.005, zoomMul: 25 },
};
const CAM = CAMS[(new URLSearchParams(location.search).get("cam") as "stadium" | "high") || "high"] || CAMS.high;
const SC = {
  Z: CAM.Z, Y: CAM.Y, minXR: CAM.minXR, maxXR: 61, xr: curve(XR),
  minYR: -80, maxYR: 80, yr: curve(YR),
  minXP: CAM.minXP, maxXP: CAM.maxXP, xp: curve(XP), minZZ: 0, maxZZ: 60, zz: CAM.zz, zzMul: CAM.zzMul,
  maxZOff: 30, off: curve(OFF), offMul: new THREE.Vector3(0, 5, 10), zoomMul: CAM.zoomMul, zoom: curve(ZOOM),
};
// v2: without the lens distortion the near touchline falls just below the frame: tilt down a little so it runs along the bottom edge
const V2_PITCH_UP = -1.2;
const camU = { pos: new THREE.Vector3(42.5, 15.9, -43.4), q: new THREE.Quaternion(), fov: 14, init: false };
const norm = (a: number) => { a %= 360; return a > 180 ? a - 360 : a; };
function unityEuler(x: number, y: number) { // Quaternion.Euler(x, y, 0) in Unity space (Y then X)
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), 0, "YXZ"));
}
function stadiumCamera(target: THREE.Vector3, dt: number) {
  const [cx, perc] = clampWithCurve(target.x, SC.minXP, SC.maxXP, SC.xp);
  let zoom = SC.zoom(perc) * SC.zoomMul;
  const zz = clampWithCurve(target.z, SC.minZZ, SC.maxZZ, SC.zz);
  zoom /= SC.zzMul * zz[0] + 1;
  const yAdd = SC.offMul.clone().multiplyScalar(SC.off(target.z / SC.maxZOff));
  const pos = new THREE.Vector3(cx, SC.Y, SC.Z).add(yAdd);
  // LookRotation(target - pos).eulerAngles in Unity (left-handed): yaw = atan2(dx, dz), pitch = -asin(dy)
  const d = target.clone().sub(pos).normalize();
  const yaw = THREE.MathUtils.radToDeg(Math.atan2(d.x, d.z)), pitch = THREE.MathUtils.radToDeg(-Math.asin(d.y));
  const [xr] = clampWithCurve(norm(pitch), SC.minXR, SC.maxXR, SC.xr);
  const [yr] = clampWithCurve(norm(yaw), SC.minYR, SC.maxYR, SC.yr);
  const rot = unityEuler(xr - (V2 ? V2_PITCH_UP : 0), yr);
  if (!camU.init) { camU.pos.copy(pos); camU.q.copy(rot); camU.fov = zoom; camU.init = true; }
  // MatchCameraSystem: CameraPositionSpeed 0.1, CameraRotationSpeed 0.1, powers 1.5
  const pd = (camU.pos.distanceTo(pos) + 1);
  camU.pos.lerp(pos, Math.min(1, dt * 1.2 * 0.1 * pd * 1.5)); // Update() uses fixedDeltaTime 0.02 per frame (~x1.2 at 60 fps)
  const rd = 1 + THREE.MathUtils.radToDeg(camU.q.angleTo(rot));
  camU.q.slerp(rot, Math.min(1, dt * 1.2 * 0.1 * rd * 1.5));
  camU.fov = THREE.MathUtils.lerp(camU.fov, zoom, Math.min(1, dt * 1.2 * 0.3)); // CameraZoomSpeed 0.3
  // Unity → three (mirror X): forward f=(sin y cos x, -sin x, cos y cos x) in Unity
  const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(camU.q);
  camera.position.set(-camU.pos.x, camU.pos.y, camU.pos.z);
  camera.up.set(0, 1, 0);
  camera.lookAt(camera.position.clone().add(new THREE.Vector3(-fw.x, fw.y, fw.z)));
  // FOV is vertical in Unity; keep the asset's framing on very wide phone screens
  camera.fov = camU.fov * (camera.aspect > 1.9 ? 1 : 1.9 / Math.max(1, camera.aspect));
  camera.updateProjectionMatrix();
}

// v2 broadcast camera for a phone in landscape: higher (30° down) and closer than the asset's StadiumHigh, follows the
// ball along the touchline and across the pitch; the near touchline never rises above the bottom edge, so no strip of
// run-off is wasted below it.
const BC = { pitch: 30, dist: 46, vfov: 22, nearMargin: 2.2 };
const bc = { x: 42.5, z: 30, init: false };
function broadcastCamera(target: THREE.Vector3, dt: number) {
  const vfov = camera.aspect >= 1.9 ? BC.vfov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BC.vfov / 2)) * 1.9 / Math.max(0.5, camera.aspect)));
  const th = THREE.MathUtils.degToRad(BC.pitch), half = THREE.MathUtils.degToRad(vfov / 2);
  const H = BC.dist * Math.sin(th), D = BC.dist * Math.cos(th);
  const bottom = -D + H / Math.tan(th + half), top = -D + H / Math.tan(th - half); // ground z of the frame edges vs the look point
  const zMin = -BC.nearMargin - bottom, zMax = Math.max(zMin, FIELD_Z + 5 - top);
  const tx = THREE.MathUtils.clamp(target.x, 11, FIELD_X - 11), tz = THREE.MathUtils.clamp(target.z + 2, zMin, zMax);
  if (!bc.init) { bc.x = tx; bc.z = tz; bc.init = true; }
  bc.x += (tx - bc.x) * (1 - Math.exp(-dt * 2.0));
  bc.z += (tz - bc.z) * (1 - Math.exp(-dt * 1.6));
  const camX = THREE.MathUtils.lerp(FIELD_X / 2, bc.x, 0.8); // a little pan towards the goals, like a TV camera on the halfway line
  camera.position.set(-camX, H, bc.z - D);
  camera.up.set(0, 1, 0);
  camera.lookAt(-bc.x, 0, bc.z);
  camera.fov = vfov;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- boot
let match: Match;
async function boot() {
  status("Загрузка данных ассета…");
  const data = await (await fetch(BASE + "data.json")).json();
  const layout = await (await fetch(BASE + "layout.json")).json();
  const qs = new URLSearchParams(location.search);
  const home = Math.max(0, data.teams.findIndex((t: any) => t.name === (qs.get("home") || "Royal")));
  let away = Math.max(0, data.teams.findIndex((t: any) => t.name === (qs.get("away") || "Catalagna")));
  if (away === home) away = (home + 1) % data.teams.length;
  status("Стадион Stadium1_Small…");
  await buildStadium(layout);
  status("Игрок + ретаргет анимаций…");
  const tpl = await loadPlayerTemplate(data.clips, status);
  if (V2) await loadAAClips(tpl);
  match = new Match(data, home, away);
  (window as any).__match = match;
  status("Форма команд…");
  const kitTex = new Map<string, THREE.Texture>();
  const kitKey = async (p: Player) => {
    let spec: any;
    const sk = skinColor(p.data.SkinColor);
    const boot = BOOTS[p.data.BootColor] || BOOTS[0];
    if (p.isReferee) spec = { schema: "RefereeKitMask", c1: [0.08, 0.08, 0.08], c2: [0.95, 0.85, 0.1], skin: sk, boot: BOOTS[0], sock: [0.1, 0.1, 0.1] };
    else {
      const team = p.team as Team;
      const kit = team.side === 0 ? team.data.home : team.data.away;
      spec = p.isGK
        ? { schema: kit.GKKitMaterial, c1: kit.GKColor1, c2: kit.GKColor2, skin: sk, boot, sock: kit.GKColor2, gloves: true }
        : { schema: kit.KitMaterial, c1: kit.Color1, c2: kit.Color2, skin: sk, boot, sock: kit.Color2 };
    }
    const key = JSON.stringify(spec);
    if (!kitTex.has(key)) kitTex.set(key, await kitTexture(spec));
    return key;
  };
  for (const p of [...match.allPlayers, ...match.referees]) await makePlayerView(tpl, p, kitTex, kitKey);
  for (const r of match.referees) { r.pos.set(FIELD_X / 2 - 6, 0, FIELD_Z / 2 + 8); }
  match.referees[1].pos.set(60, 0, -1.2); match.referees[2].pos.set(25, 0, FIELD_Z + 1.2);
  // ball (BallGraphic1: ballSchemaTexture, BallShadow)
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), new THREE.MeshStandardMaterial({ map: tex("ballSchemaTexture.png"), roughness: 1, metalness: 0 })); // BallShader: texture × BallColor(1), metallic 0, smoothness 0
  world.add(ballMesh);
  const ballShadow = new THREE.Mesh(shadowGeo, ballShadowMat);
  world.add(ballShadow);
  // FIFA-style marker under the player you control
  // the user's man (FIFA): a thin, dim ring on the grass with a small pointer the way he faces — no glow (bright
  // colours here go through the bloom and turned it into a neon blob under the ball)
  const ringTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d")!;
    g.strokeStyle = "rgba(150,190,80,.8)"; g.lineWidth = 9;
    g.beginPath(); g.arc(128, 128, 104, -Math.PI / 2 + 0.38, -Math.PI / 2 - 0.38 + Math.PI * 2); g.stroke();
    g.fillStyle = "rgba(150,190,80,.9)";
    g.beginPath(); g.moveTo(128, 4); g.lineTo(108, 34); g.lineTo(148, 34); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  })();
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
  ring.rotation.order = "YXZ"; ring.rotation.x = -Math.PI / 2; ring.visible = false; ring.renderOrder = 2;
  world.add(ring);
  setupUI(data);
  $("#loading").style.display = "none";
  let last = performance.now();
  // ?goals: a goal reel to judge the goal frame and the net — a striker shoots from 11–20 m, the keeper is held
  // still for the shot, ten goals then the match carries on normally
  const demo = { on: new URLSearchParams(location.search).has("goals"), goals: 0, next: 0, side: 0 as 0 | 1, shooter: null as Player | null, shootAt: 0, placedT: 0, aim: 0 };
  // ---- goal replay: the last seconds are recorded every frame (ball, net, every body's position, heading, take and
  // take time); 1.6 s after a goal the play is shown again — the build-up from the broadcast camera, then the shot
  // and the ball in the net slowed down from a camera at the post
  type Snap = { t: number; b: number[]; q: number[]; net: number; nv: number[]; lt: number; v: { x: number; z: number; ry: number; c: string; at: number }[] };
  const hist: Snap[] = [];
  const rp = { look: new THREE.Vector3(), on: false, frames: [] as Snap[], rt: 0, goalT: 0, at: 0, gx: 0, prevPhase: "", kickT: 0, cam: new THREE.Vector3(), mid: new THREE.Vector3(), L: -1, side: 1, fov: 42 };
  (window as any).__rp = rp;
  const record = () => {
    hist.push({
      t: match.time, b: match.ball.pos.toArray(), q: match.ball.rot.toArray() as number[], net: NET.factor.value, nv: NET.vel.value.toArray(),
      lt: views.findIndex((v) => v.p === (match.ball.holder || match.ball.lastTouch)),
      v: views.map((v) => ({ x: v.root.position.x, z: v.root.position.z, ry: v.root.rotation.y, c: v.cur?.getClip().name || "", at: v.cur?.time || 0 })),
    });
    while (hist.length && hist[0].t < match.time - 9) hist.shift();
  };
  const replayFrame = (dt: number, draw: boolean) => {
    const f = rp.frames, t0 = f[0].t;
    // slow motion from just before the strike until the ball has settled in the net
    const tt = t0 + rp.rt;
    const gap = tt > rp.kickT - 0.35 && tt < rp.goalT + 0.5 ? 0 : Math.min(Math.abs(tt - (rp.kickT - 0.35)), Math.abs(tt - (rp.goalT + 0.5)));
    const rt0 = rp.rt;
    rp.rt += dt * THREE.MathUtils.lerp(0.35, 1, THREE.MathUtils.clamp(gap / 0.6, 0, 1));
    sound.replay(rt0 === 0 ? t0 - 0.01 : t0 + rt0, t0 + rp.rt, camera, draw);
    let i = f.findIndex((s) => s.t >= t0 + rp.rt);
    if (i < 0) {
      // back to live: every body restarts its take from the live state
      rp.on = false; $("#replay").style.display = "none"; camera.near = 7; camera.updateProjectionMatrix();
      for (const v of views) {
        v.mixer.stopAllAction(); v.cur = null; v.actAt = -1; v.one = undefined;
        driveAnimation(v, match.time, 0);
        const a = v.p.action;
        const c = v.cur as THREE.AnimationAction | null;
        if (a && c) { c.time = Math.min(c.getClip().duration, (match.time - a.at) * c.timeScale); v.mixer.update(0); }
      }
      return;
    }
    const sn = f[i];
    ballMesh.position.fromArray(sn.b); ballMesh.quaternion.fromArray(sn.q);
    ballShadow.position.set(sn.b[0], 0.03, sn.b[2]);
    NET.factor.value = sn.net; NET.vel.value.fromArray(sn.nv); ballMesh.getWorldPosition(NET.ball.value); NET.time.value += dt;
    views.forEach((v, k) => {
      const s2 = sn.v[k]; if (!s2) return;
      v.root.position.set(s2.x, 0, s2.z); v.root.rotation.y = s2.ry; v.shadow.position.set(s2.x, 0.02, s2.z);
      const a = v.acts[s2.c];
      if (a) {
        if (v.cur !== a) { v.mixer.stopAllAction(); a.reset().setEffectiveWeight(1).play(); v.cur = a; }
        a.time = s2.at; v.mixer.update(0);
      }
      tuckArms(v);
    });
    ring.visible = false;
    // TV-style replay from behind the scorer: the camera rides 7 m behind him and a little to the side, the goal ahead
    // (keeper facing the lens), stops at the strike and tightens on the goal as the ball flies in — no cuts
    const bp = new THREE.Vector3().fromArray(sn.b);
    const G = new THREE.Vector3(rp.gx, 1.0, GOAL_MID);
    const tt2 = t0 + rp.rt;
    const sh = rp.L >= 0 && sn.v[rp.L] ? new THREE.Vector3(sn.v[rp.L].x, 0, sn.v[rp.L].z) : bp.clone().setY(0);
    if (tt2 <= rp.kickT || rp.rt === 0) {
      const back = sh.clone().sub(new THREE.Vector3(G.x, 0, G.z)).normalize();
      const sideV = new THREE.Vector3(-back.z, 0, back.x).multiplyScalar(rp.side);
      const want2 = sh.clone().addScaledVector(back, 7).addScaledVector(sideV, 2.2).setY(2.3);
      rp.cam.lerp(want2, rp.rt === 0 ? 1 : Math.min(1, dt * 2.5));
    }
    // aim: the ball, leaning towards the goal so both stay in frame; after the strike, more and more the goal
    const prog = tt2 <= rp.kickT ? 0 : THREE.MathUtils.clamp((tt2 - rp.kickT) / Math.max(0.3, rp.goalT - rp.kickT), 0, 1);
    const want = bp.clone().lerp(G, 0.35 + 0.35 * prog); want.y = 1.0;
    rp.look.lerp(want, rp.rt === 0 ? 1 : Math.min(1, dt * 4));
    const cp = rp.cam;
    camera.position.set(-cp.x, cp.y, cp.z); camera.lookAt(-rp.look.x, rp.look.y, rp.look.z);
    // zoom in on the goal while the ball is on its way (long shot: tighter)
    const dist = cp.distanceTo(G);
    const fovT = THREE.MathUtils.lerp(48, THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(7 / dist)), 22, 48), prog);
    rp.fov += (fovT - rp.fov) * Math.min(1, dt * 3);
    camera.near = 0.3; // the broadcast camera's 7 m near plane would cut away the turf in front of this camera
    // 44° framed for 16:9; on a narrower screen keep the same width in view
    const vf = THREE.MathUtils.degToRad(rp.fov), wide = 16 / 9;
    camera.fov = camera.aspect >= wide ? rp.fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(vf / 2) * wide / camera.aspect));
    camera.updateProjectionMatrix();
    if (draw) {
      grass.shared.uCamPosU.value.set(-camera.position.x, camera.position.y, camera.position.z);
      const fw = camera.getWorldDirection(new THREE.Vector3());
      grass.shared.uCamFwdU.value.set(-fw.x, fw.y, fw.z);
      if (FX) post.render(); else renderer.render(scene, camera);
    }
  };
  const frame = (dt: number, draw = true) => {
    if (rp.on) return replayFrame(dt, draw);
    if (match.phase === "goal" && rp.prevPhase !== "goal") { if (demo.on) demo.goals++; rp.goalT = match.time; rp.at = match.time + 1.3; rp.gx = match.ball.pos.x < FIELD_X / 2 ? 0 : FIELD_X; }
    rp.prevPhase = match.phase;
    if (match.phase === "goal" && rp.at && match.time >= rp.at) {
      rp.at = 0;
      // the strike: the last man to touch the ball before it went in (a keeper's touch on the way in does not
      // count) and the last frame the ball was at his feet/head
      const before = hist.filter((s) => s.t <= rp.goalT);
      const keeper = (k: number) => k >= 0 && views[k].p.isGK && Math.abs(views[k].root.position.x - rp.gx) < 20;
      let L = -1;
      for (let k = before.length - 1; k >= 0; k--) { const lt = before[k].lt; if (lt >= 0 && !keeper(lt)) { L = lt; break; } }
      let ki = before.length - 1;
      if (L >= 0) for (let k = before.length - 1; k >= 0; k--) {
        const s2 = before[k].v[L];
        if (before[k].lt === L && Math.hypot(before[k].b[0] - s2.x, before[k].b[2] - s2.z) < 1.1) { ki = k; break; }
      }
      const kick = before[Math.max(0, ki)] || hist[hist.length - 1];
      rp.kickT = kick.t; rp.L = L; rp.fov = 48;
      rp.side = (L >= 0 ? kick.v[L].z : GOAL_MID) > GOAL_MID ? 1 : -1;
      // camera: square on to the shooter→goal line, on the shooter's side of the pitch, back far enough for both
      const S = L >= 0 ? new THREE.Vector3(kick.v[L].x, 0, kick.v[L].z) : new THREE.Vector3().fromArray(kick.b).setY(0);
      const G = new THREE.Vector3(rp.gx, 0, GOAL_MID);
      rp.mid.copy(S).lerp(G, 0.5).setY(1);
      const line = G.clone().sub(S); const len = Math.max(6, line.length()); line.normalize();
      const perp = new THREE.Vector3(-line.z, 0, line.x);
      // on the shooter's flank; a central shot is filmed from the main-stand side (low z, where the broadcast camera is)
      const flank = Math.abs(S.z - GOAL_MID) < 4 ? -1 : Math.sign(S.z - GOAL_MID);
      if (perp.z * flank < 0) perp.negate();
      rp.cam.copy(rp.mid).addScaledVector(perp, THREE.MathUtils.clamp(len * 0.95, 13, 26)).addScaledVector(line, -len * 0.1).setY(3 + len * 0.06);
      // clip: from 2.6 s before the strike (the pass or the run that set it up)
      const st = Math.max(rp.kickT - 2.6, rp.goalT - 6, demo.on ? demo.placedT + 0.05 : -1);
      rp.frames = hist.filter((s) => s.t >= st);
      if (rp.frames.length > 10) { rp.on = true; rp.rt = 0; $("#replay").style.display = "block"; $("#toast").classList.remove("show"); return replayFrame(0, draw); }
    }
    pollInput();
    if (demo.on && demo.goals < 10 && match.phase === "playing" && match.time > demo.next) {
      const team = match.teams[demo.side], opp = match.teams[1 - demo.side];
      const p = team.players.find((x) => x.role === "ST") || team.players[10];
      // the striker gets the ball 17–24 m out and carries it in for a second, then shoots for a corner; the keeper
      // plays normally (he reads the shot and dives — some get saved, the reel runs until ten go in)
      const d = 17 + Math.random() * 7, z = GOAL_MID + (Math.random() - 0.5) * 16;
      p.pos.set(team.targetGoalX - team.attackDir * d, 0, z); p.vel.set(0, 0, 0);
      p.dir.set(team.attackDir, 0, 0);
      for (const o of opp.players) if (!o.isGK && Math.abs(o.pos.z - z) < 10 && (o.pos.x - p.pos.x) * team.attackDir > -3) o.pos.x -= team.attackDir * 14; // clear the lane
      match.giveBall(p);
      demo.shooter = p; demo.shootAt = match.time + 1.1; demo.placedT = match.time;
      demo.aim = (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 1.5);
      demo.next = match.time + 6;
      demo.side = (1 - demo.side) as 0 | 1;
    }
    if (demo.shooter && match.time >= demo.shootAt) {
      const p = demo.shooter; demo.shooter = null;
      if (match.ball.holder === p && match.phase === "playing") match.shoot(p, demo.aim, 1);
    }
    match.update(dt);
    sound.drain(match.time, camera, draw && dt > 0);
    {
      // how close the play is to a goal: ball in the last 30 m, a shot in flight, a corner
      const b = match.ball, gx = b.pos.x < FIELD_X / 2 ? 0 : FIELD_X, dd = Math.abs(b.pos.x - gx);
      const nearGoal = THREE.MathUtils.clamp((30 - dd) / 22, 0, 1) * THREE.MathUtils.clamp(1.4 - Math.abs(b.pos.z - GOAL_MID) / 25, 0, 1);
      const danger = match.phase === "goal" ? 1 : match.phase === "corner" ? 0.7 : b.shotBy ? 1 : nearGoal * 0.9;
      sound.crowd(dt, danger, draw && dt > 0);
    }
    for (const v of views) driveAnimation(v, match.time, dt);
    ballMesh.position.copy(match.ball.pos);
    ring.visible = !!match.userPlayer;
    if (match.userPlayer) { const u = match.userPlayer; ring.position.set(u.pos.x, 0.04, u.pos.z); ring.rotation.y = Math.atan2(u.dir.x, u.dir.z) + Math.PI; }
    {
      // Ball.OnGoal: the factor climbs for 0.25 s after the ball crosses, then eases back (NETS_FACTOR_SPEED 5 / 0.5)
      const scored = match.phase === "goal" && match.time - match.phaseT < 0.25;
      NET.factor.value = THREE.MathUtils.lerp(NET.factor.value, scored ? 1 : 0, Math.min(1, dt * (scored ? 5 : 0.5)));
      ballMesh.getWorldPosition(NET.ball.value);
      if (!scored || NET.vel.value.lengthSq() === 0) {
        const v = match.ball.vel; NET.vel.value.set(-v.x, v.y, v.z).normalize(); // engine → world (X mirrored)
      }
      NET.time.value += dt;
    }
    ballMesh.quaternion.copy(match.ball.rot);
    const h = match.ball.pos.y;
    ballShadow.position.set(match.ball.pos.x, 0.03, match.ball.pos.z);
    const s = 0.45 + h * 0.15; ballShadow.scale.set(s, 1, s);
    (ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.8 - h * 0.15);
    record();
    const tgt = match.phase === "goal" && match.lastScorer ? match.lastScorer.pos.clone().setY(0.5) : match.ball.pos.clone();
    if (V2) broadcastCamera(tgt, dt); else stadiumCamera(tgt, dt);
    const ov = (window as any).__camOverride; // debug close-up: {p:[x,y,z], t:[x,y,z], fov} in Unity space
    const fo = (window as any).__follow; // debug: {i, dist, h, ang} camera in front of player view i (world space)
    if (fo && views[fo.i]) {
      camera.near = 0.3;
      const r = views[fo.i].root, w = r.getWorldPosition(new THREE.Vector3());
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(r.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
      fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), fo.ang || 0);
      camera.position.copy(w).addScaledVector(fwd, fo.dist || 4).setY(fo.h || 1.3);
      camera.lookAt(w.x, 0.95, w.z); camera.fov = fo.fov || 35; camera.updateProjectionMatrix();
    } else if (ov) { camera.near = 0.3; camera.position.set(-ov.p[0], ov.p[1], ov.p[2]); camera.lookAt(-ov.t[0], ov.t[1], ov.t[2]); camera.fov = ov.fov || 30; camera.updateProjectionMatrix(); }
    if (draw) {
      // field shader needs camera position/forward in Unity space (X mirrored)
      grass.shared.uCamPosU.value.set(-camera.position.x, camera.position.y, camera.position.z);
      const f = camera.getWorldDirection(new THREE.Vector3());
      grass.shared.uCamFwdU.value.set(-f.x, f.y, f.z);
      if (FX) post.render(); else renderer.render(scene, camera);
      updateUI();
    }
  };
  let heldSound = false;
  const loop = () => {
    const now = performance.now();
    if (paused !== heldSound) { heldSound = paused; sound.hold(paused); }
    frame(paused ? 0 : Math.min(0.05, (now - last) / 1000) * speedMul);
    last = now;
    requestAnimationFrame(loop);
  };
  loop();
  // debug: advance the simulation even when the tab is in the background
  (window as any).__step = (sec: number) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) frame(1 / 30, i === n - 1); return match.phase; };
}

// ---------------------------------------------------------------- UI / input
let speedMul = 1;
let paused = false;
const sound = new MatchSound("/soccer-sim-assets/");
(window as any).__sound = sound; // debug
let switchLock = 0;
const keys = new Set<string>();
const joy = { x: 0, z: 0, active: false };
function pollInput() {
  if (!match.userTeam) { match.userPlayer = null; return; }
  // auto-switch to the teammate closest to the ball (TeamInputListener)
  const team = match.userTeam;
  const inp = ctlInput();
  if (match.ball.holder?.team === team) match.userPlayer = match.ball.holder;
  else {
    const b = match.ball.holder ? match.ball.holder.pos : match.ball.predict(0.4);
    const order = team.players.filter((p) => !p.isGK).sort((a, c) => a.pos.distanceTo(b) - c.pos.distanceTo(b));
    if (inp.switch) {
      // СМЕНА: the man nearest the ball who is not the one we have now
      inp.switch = false;
      match.userPlayer = order.find((p) => p !== match.userPlayer) || order[0];
      switchLock = match.time + 1.5;
    } else if (match.time > switchLock && (!match.userPlayer || match.userPlayer.isGK || match.userPlayer.pos.distanceTo(b) > order[0].pos.distanceTo(b) + 4)) match.userPlayer = order[0];
  }
  updatePad();
  let x = 0, z = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) x -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD")) x += 1;
  if (keys.has("ArrowUp") || keys.has("KeyW")) z += 1;
  if (keys.has("ArrowDown") || keys.has("KeyS")) z -= 1;
  if (joy.active) { x = joy.x; z = joy.z; }
  match.input.x = x; match.input.z = z;
}
// FIFA-style controls.
// Attack: A pass · B shot · X lob / cross · Y through ball — each fires on release, held longer = harder (the ring on
//   the button fills); sprint held.
// Defence: A pressure (contain, held) · B tackle · X slide · Y team-mate press (held) · L switch player · sprint held.
// Keyboard: J/Space = A, K/Enter = B, U = X, I = Y, Q/Tab = switch, Shift = sprint, arrows/WASD move.
type Btn = "A" | "B" | "X" | "Y" | "S" | "L";
const BTNS: Btn[] = ["A", "B", "X", "Y", "S", "L"];
const held: Record<Btn, number> = { A: 0, B: 0, X: 0, Y: 0, S: 0, L: 0 };
const heldAtt: Record<Btn, boolean> = { A: false, B: false, X: false, Y: false, S: false, L: false };
const CHARGE_MS = 900;
const ctlInput = () => match.input as any;
const attacking = () => !!match.userTeam && (match.ball.holder?.team === match.userTeam || (!match.ball.holder && match.possession === match.userTeam));
function press(b: Btn) {
  if (!match?.userTeam || held[b]) return;
  held[b] = performance.now();
  const inp = ctlInput();
  const att = attacking();
  heldAtt[b] = att;
  if (b === "S") inp.sprint = true;
  else if (b === "L") inp.switch = true;
  else if (!att) {
    if (b === "A") inp.contain = true;
    if (b === "B") inp.tackle = true;
    if (b === "X") inp.slide = true;
    if (b === "Y") inp.press = true;
  }
  $("#b" + b)?.classList.add("on");
}
function release(b: Btn) {
  if (!held[b]) return;
  const ms = performance.now() - held[b];
  held[b] = 0;
  const inp = ctlInput();
  if (b === "S") inp.sprint = false;
  if (b === "A") inp.contain = false;
  if (b === "Y") inp.press = false;
  if (heldAtt[b] && "ABXY".includes(b) && match.userTeam) {
    inp.power = Math.min(1, 0.25 + ms / CHARGE_MS);
    if (b === "A") inp.pass = true;
    if (b === "B") inp.shoot = true;
    if (b === "X") inp.lob = true;
    if (b === "Y") inp.through = true;
  }
  const el = $("#b" + b);
  el?.classList.remove("on"); el?.style.setProperty("--charge", "0");
}
const KEYMAP: Record<string, Btn> = { KeyJ: "A", Space: "A", KeyK: "B", Enter: "B", KeyU: "X", KeyI: "Y", KeyQ: "L", Tab: "L", ShiftLeft: "S", ShiftRight: "S" };
addEventListener("keydown", (e) => { keys.add(e.code); const b = KEYMAP[e.code]; if (b) { e.preventDefault(); if (!e.repeat) press(b); } });
addEventListener("keyup", (e) => { keys.delete(e.code); const b = KEYMAP[e.code]; if (b) release(b); });
function updatePad() {
  if (!match.userTeam) return;
  const att = attacking();
  document.body.classList.toggle("def", !att);
  const L = att ? { A: "ПАС", B: "УДАР", X: "НАВЕС", Y: "НА ХОД" } : { A: "ПРЕС-<br>СИНГ", B: "ОТБОР", X: "ПОДКАТ", Y: "ПОМОЩЬ" };
  for (const k of ["A", "B", "X", "Y"] as const) {
    const el = $("#b" + k); if (el.dataset.l !== L[k]) { el.innerHTML = `<span>${L[k]}</span>`; el.dataset.l = L[k]; }
    // the charge ring of a held attacking button
    if (held[k] && heldAtt[k]) el.style.setProperty("--charge", String(Math.min(1, 0.25 + (performance.now() - held[k]) / CHARGE_MS)));
  }
}

function setupUI(data: any) {
  const [a, b] = match.teams;
  const col = (c: number[]) => `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`;
  $("#t1").textContent = a.data.name.slice(0, 3).toUpperCase();
  $("#t2").textContent = b.data.name.slice(0, 3).toUpperCase();
  $("#c1").style.background = col(a.data.home.Color1);
  $("#c2").style.background = col(b.data.away.Color1);
  $("#ctl").onclick = () => {
    match.userTeam = match.userTeam ? null : match.teams[0];
    $("#ctl").textContent = match.userTeam ? "🤖 Авто" : "🎮 Играть";
    document.body.classList.toggle("user", !!match.userTeam);
  };
  const nextSpeed = () => { speedMul = speedMul === 1 ? 2 : speedMul === 2 ? 4 : 1; $("#spd").textContent = `×${speedMul}`; $("#mSpd").textContent = `Скорость: ×${speedMul}`; };
  $("#spd").onclick = nextSpeed;
  // ---- pause menu + "are you sure?" on exit / back / restart (owner's request: a stray tap must not end the match)
  const menuOv = $("#menuOv"), askOv = $("#askOv");
  const releaseAll = () => { for (const b of BTNS) if (held[b]) { held[b] = 0; heldAtt[b] = false; $("#b" + b)?.classList.remove("on"); } const i = ctlInput(); i.sprint = i.contain = i.press = false; keys.clear(); joy.active = false; joy.x = joy.z = 0; $("#joy").classList.remove("on"); };
  const setPaused = (on: boolean) => {
    paused = on; menuOv.classList.toggle("show", on); $("#pause").textContent = on ? "▶" : "❚❚";
    $("#mCtl").textContent = match.userTeam ? "🤖 Отдать ИИ" : "🎮 Играть самому";
    if (on) releaseAll();
  };
  let askYes: (() => void) | null = null, wasPaused = false;
  const ask = (title: string, text: string, yes: () => void) => {
    wasPaused = paused; if (!paused) { paused = true; releaseAll(); }
    $("#askTitle").textContent = title; $("#askText").textContent = text; askYes = yes; askOv.classList.add("show");
  };
  const closeAsk = () => { askOv.classList.remove("show"); askYes = null; paused = wasPaused || menuOv.classList.contains("show"); };
  $("#askNo").onclick = closeAsk;
  $("#askYes").onclick = () => { const f = askYes; closeAsk(); f?.(); };
  // the back gesture / browser Back first lands on our guard entry: ask instead of leaving
  let guarded = false, leaving = false;
  const guard = () => { if (!guarded) { history.pushState({ simGuard: 1 }, ""); guarded = true; } };
  const leave = () => {
    leaving = true;
    const tg = (window as any).Telegram?.WebApp;
    if (history.length > (guarded ? 2 : 1)) history.go(guarded ? -2 : -1);
    else if (tg?.close) tg.close();
    else location.href = "/";
  };
  const askExit = () => ask("Выйти из матча?", "Матч не сохранится.", leave);
  guard();
  addEventListener("popstate", () => {
    if (leaving) return;
    guarded = false;
    guard(); // stay on the page until the player confirms
    if (!askOv.classList.contains("show")) askExit();
  });
  addEventListener("beforeunload", (e) => { if (!leaving) { e.preventDefault(); e.returnValue = ""; } });
  const tgBack = (window as any).Telegram?.WebApp?.BackButton;
  if (tgBack) { tgBack.show(); tgBack.onClick(askExit); }
  $("#pause").onclick = () => setPaused(!paused);
  $("#mResume").onclick = () => setPaused(false);
  $("#mSpd").onclick = nextSpeed;
  const sndLabel = () => { $("#mSnd").textContent = sound.on ? "🔊 Звук: вкл" : "🔇 Звук: выкл"; };
  sndLabel();
  $("#mSnd").onclick = () => { sound.setOn(!sound.on); if (sound.on) sound.hold(true); sndLabel(); };
  $("#mCtl").onclick = () => { $("#ctl").click(); setPaused(false); };
  $("#mRestart").onclick = () => ask("Начать заново?", "Текущий матч будет сброшен.", () => { leaving = true; location.reload(); });
  $("#mExit").onclick = askExit;
  addEventListener("keydown", (e) => {
    if (e.code !== "Escape" && e.code !== "KeyP") return;
    if (askOv.classList.contains("show")) closeAsk(); else setPaused(!paused);
  });
  // a hidden tab (incoming call, app switch) pauses the match
  document.addEventListener("visibilitychange", () => { if (document.hidden && !paused) setPaused(true); });
  for (const b of BTNS) {
    const el = $("#b" + b);
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic */ } press(b); });
    const up = (e: Event) => { e.preventDefault(); release(b); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  }
  // floating stick (FIFA Mobile): it appears where the left thumb lands, anywhere on the left half
  const zone = $("#stickZone"), joyEl = $("#joy"), knob = $("#knob");
  const R = 52; let ax = 0, ay = 0, jid = -1;
  const move = (e: PointerEvent) => {
    let dx = (e.clientX - ax) / R, dy = (e.clientY - ay) / R;
    const l = Math.hypot(dx, dy); if (l > 1) { ax += (dx / l) * (l - 1) * R; ay += (dy / l) * (l - 1) * R; dx /= l; dy /= l; } // the base follows a thumb that runs off
    joyEl.style.transform = `translate(${ax - R}px, ${ay - R}px)`;
    knob.style.transform = `translate(${dx * R * 0.62}px, ${dy * R * 0.62}px)`;
    joy.x = dx; joy.z = -dy; joy.active = Math.hypot(dx, dy) > 0.12;
  };
  zone.addEventListener("pointerdown", (e) => {
    if (jid >= 0) return; jid = e.pointerId; try { zone.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    ax = e.clientX; ay = e.clientY; joyEl.classList.add("on"); move(e);
  });
  zone.addEventListener("pointermove", (e) => { if (e.pointerId === jid) move(e); });
  const end = (e: PointerEvent) => { if (e.pointerId !== jid) return; jid = -1; joy.active = false; joy.x = joy.z = 0; joyEl.classList.remove("on"); joyEl.style.transform = ""; knob.style.transform = ""; };
  zone.addEventListener("pointerup", end); zone.addEventListener("pointercancel", end);
  void data;
}
let lastEvents = 0;
function updateUI() {
  const [a, b] = match.teams;
  $("#score").textContent = `${a.score} - ${b.score}`;
  const m = Math.floor(match.minutes), s = Math.floor((match.minutes % 1) * 60);
  $("#time").textContent = match.phase === "fulltime" ? "КОНЕЦ" : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  if (match.events.length && match.events[match.events.length - 1].t !== lastEvents) {
    const e = match.events[match.events.length - 1];
    lastEvents = e.t;
    const el = $("#toast");
    el.textContent = e.text;
    el.className = "glass show " + e.type;
    clearTimeout((el as any)._t);
    (el as any)._t = setTimeout(() => (el.className = "glass"), e.type === "goal" ? 4500 : 2000);
  }
  const tot = match.stats.poss[0] + match.stats.poss[1] || 1;
  $("#stats").textContent = `Владение ${Math.round((match.stats.poss[0] / tot) * 100)}% · Удары ${match.stats.shots[0]}–${match.stats.shots[1]} · Пасы ${match.stats.passes[0]}–${match.stats.passes[1]}`;
  const up = match.userPlayer;
  $("#me").textContent = up ? `▶ ${up.data.Name} #${up.number}` : "";
  void GOAL_MID;
}

boot().catch((e) => { status("Ошибка: " + (e?.message || e)); console.error(e); });
