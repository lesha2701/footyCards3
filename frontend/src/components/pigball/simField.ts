/** «Поле» (dev only, `?arena=field`): the training ground of the «Football (Soccer) Simulator»
 * asset around the «Хрюкбол» pitch — its grass shader (GrassLayers.hlsl with TrainingField.mat,
 * as ported in ft3-soccersim `src/soccerSim/grass.ts`) and its fence, bushes, banners, kit and
 * floodlights from `layout.json`. The asset's field is 87 × 60 m, ours 36 × 22: the places are
 * drawn in to ours (`KX`, `KZ`), the things keep their own size. The asset's files live in
 * `public/soccer-sim-assets/` (paid, kept out of git). */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { HALF_L, HALF_W } from "@/lib/pigball/core";

const BASE = "/soccer-sim-assets/";
/** The asset's field in its Unity space: the centre and the half sizes (goal lines, touchlines). */
const CX = 42.6, CZ = 29.95, UL = 43.4, UW = 30;
const KX = (HALF_L + 1.5) / UL, KZ = (HALF_W + 1.5) / UW;
/** Beyond the asset's field its things come in closer still: this share of the distance. */
const OUT = 0.4;
/** The grass blades' height (m; the asset's 0.2 reads as a meadow on our small pitch). */
const BLADES = 0.1;
/** The asset's trees and bushes: this much of their size, at least this far behind our far boards. */
const TREE_SCALE = 0.35, TREE_BACK = 3.5;

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function tex(name: string, colour = true, repeat = false): THREE.Texture {
  const key = name + colour + repeat;
  let t = texCache.get(key);
  if (!t) {
    // The asset's PNGs cut to 1024 px webp (`tex1k/`, made from `tex/` with Pillow): ~2 MB, not 42.
    t = texLoader.load(BASE + "tex1k/" + encodeURIComponent(name.replace(/\.png$/i, ".webp")));
    // The Unity project is in gamma space: colour maps are sRGB to our linear pipeline.
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texCache.set(key, t);
  }
  return t;
}
const loadGLB = (name: string) => new Promise<{ scene: THREE.Object3D }>((res, rej) => loader.load(BASE + "glb/" + name + ".glb", res, undefined, rej));

// ------------------------------------------------------------------ grass (GrassLayersModded)
const vert = /* glsl */ `
uniform float uLayer;
uniform float uTotalHeight;
varying vec2 vUv;
varying vec3 vPosU;
void main() {
  vec3 p = position + vec3(0.0, 1.0, 0.0) * (uLayer * uTotalHeight);
  vUv = uv;
  vPosU = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const frag = /* glsl */ `
uniform float uLayer;
uniform sampler2D tBase; uniform vec4 stBase; uniform float uBasePower;
uniform vec3 uBaseColor; uniform vec3 uTopColor;
uniform sampler2D tNoise; uniform vec4 stDetail; uniform vec4 stSmooth; uniform float uDetailDepth; uniform float uSmoothDepth;
uniform sampler2D tLines; uniform vec4 stLines; uniform vec3 uLinesColor;
uniform sampler2D tVoronoi; uniform vec4 stLinesNoise; uniform float uLinesNoisePower;
uniform sampler2D tPatH; uniform vec4 stPatH; uniform float uPatHPower;
uniform sampler2D tPatV; uniform vec4 stPatV; uniform float uPatVPower;
uniform sampler2D tArea; uniform vec4 stArea;
uniform vec3 uOutColor; uniform float uOutPower;
uniform vec4 stHeight; uniform float uHeightPower;
uniform sampler2D tStaticDirt;
uniform vec3 uCamPosU; uniform vec3 uCamFwdU;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vPosU;
vec2 T(vec2 uv, vec4 st) { return uv * st.xy + st.zw; }
void main() {
  vec2 worldUV = vPosU.xz;
  vec2 uv = vUv;
  float heightMap = texture2D(tVoronoi, T(uv, stHeight)).r;
  heightMap += (1.0 - heightMap) * (1.0 - uHeightPower);
  float fieldArea = texture2D(tArea, T(uv, stArea)).r;
  float dirtMap = texture2D(tStaticDirt, uv).r * 2.0 + (1.0 - fieldArea) / 2.0;
  heightMap = mix(heightMap, 2.0, min(1.0, dirtMap));
  float height = uLayer * heightMap;
  float detailNoise = texture2D(tNoise, T(worldUV, stDetail)).r;
  float smoothNoise = texture2D(tNoise, T(worldUV, stSmooth)).r;
  detailNoise = 1.0 - (1.0 - detailNoise) * uDetailDepth;
  smoothNoise = 1.0 - (1.0 - smoothNoise) * uSmoothDepth;
  if (detailNoise * smoothNoise - height < 0.0) discard;
  vec3 baseTex = texture2D(tBase, T(uv, stBase)).rgb;
  vec3 albedo = mix(uBaseColor, uTopColor, height);
  albedo = mix(albedo, vec3(0.0), heightMap * uHeightPower);
  albedo = mix(albedo, baseTex * uBaseColor, uBasePower);
  float pH = texture2D(tPatH, T(uv, stPatH)).r * uPatHPower * fieldArea;
  float pV = texture2D(tPatV, T(uv, stPatV)).r * uPatVPower * fieldArea;
  vec3 nv = normalize(uCamFwdU); nv.y = 0.0;
  vec3 vtp = normalize(vPosU - uCamPosU); vtp.y = 0.0;
  float camToPix = dot(nv, vtp);
  float defH = abs(nv.x);
  float dotAbs = 1.0 - abs(camToPix);
  float sideH = mix(dotAbs, 0.0, defH);
  float sideV = mix(0.0, dotAbs, defH);
  float patV = (1.0 - defH) * pV + sideV * pV;
  float patH = defH * pH + sideH * pH;
  albedo = albedo * (1.0 - patH);
  albedo = albedo * (1.0 - patV);
  float lineNoise = texture2D(tVoronoi, T(uv, stLinesNoise)).r * uLinesNoisePower;
  float lineTex = texture2D(tLines, T(uv, stLines)).r;
  float lineA = fieldArea * (lineTex + lineNoise * lineTex);
  albedo = albedo * (1.0 - lineA) + uLinesColor * lineA;
  albedo = mix(albedo, albedo * uOutColor, (1.0 - fieldArea) * uOutPower);
  albedo = mix(albedo, vec3(0.0), dirtMap);
  // The sun only, as the asset (no ambient on its grass); written as is — Unity's gamma look.
  gl_FragColor = vec4(albedo * uLight, 1.0);
}`;

function grassMaterials(layers = 5) {
  const t = (n: string) => { const x = tex(n, false, true); x.anisotropy = 8; return x; };
  const ST = (x: number, y: number, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
  const shared = {
    uTotalHeight: { value: BLADES },
    tBase: { value: t("fieldGrass.png") }, stBase: { value: ST(11, 11) }, uBasePower: { value: 0.5 },
    uBaseColor: { value: new THREE.Vector3(0, 1, 0.10369277) }, uTopColor: { value: new THREE.Vector3(1, 1, 1) },
    tNoise: { value: t("heightNoise.png") }, stDetail: { value: ST(0.1 / KX, 0.1 / KZ) }, stSmooth: { value: ST(-0.36 / KX, 0.15 / KZ) },
    uDetailDepth: { value: 1 }, uSmoothDepth: { value: 0.666 },
    tLines: { value: t("field_lines.png") }, stLines: { value: ST(1.165, 1.66, -0.0815, -0.325) }, uLinesColor: { value: new THREE.Vector3(1, 1, 1) },
    tVoronoi: { value: t("voronoi.png") }, stLinesNoise: { value: ST(70, 70) }, uLinesNoisePower: { value: 3 },
    tPatH: { value: t("grassPatternHorizontal.png") }, stPatH: { value: ST(20.99, 13.04, 0, 0.31) }, uPatHPower: { value: 0.12 },
    tPatV: { value: t("grassPatternVertical.png") }, stPatV: { value: ST(14.15, 20, -1.35, 0) }, uPatVPower: { value: 0.12 },
    tArea: { value: t("field_area.png") }, stArea: { value: ST(0.89, 1.28, 0.055, -0.135) },
    uOutColor: { value: new THREE.Vector3(2.828427, 2.828427, 2.828427) }, uOutPower: { value: 1 },
    stHeight: { value: ST(7, 7) }, uHeightPower: { value: 0.4 },
    tStaticDirt: { value: t("staticDirtTexture_27440.png") },
    uCamPosU: { value: new THREE.Vector3() }, uCamFwdU: { value: new THREE.Vector3(0, 0, 1) },
    uLight: { value: new THREE.Vector3(1, 1, 1) },
  };
  const mats: THREE.ShaderMaterial[] = [];
  for (let l = 0; l < layers; l++) {
    mats.push(new THREE.ShaderMaterial({ uniforms: { ...shared, uLayer: { value: l / (layers - 1) } }, vertexShader: vert, fragmentShader: frag }));
  }
  return { mats, shared };
}

// ------------------------------------------------------------------ the props
type UMat = { path: string; tex?: string; normal?: string; color?: number[]; st?: number[]; Surface?: number; AlphaClip?: number; Cutoff?: number; Cull?: number; Smoothness?: number; Metallic?: number };
type UObj = { kind: string; ref?: string[]; name?: string; pos?: number[]; rot?: number[]; scl?: number[]; mats?: (UMat | null)[] };

function glbNameFor(fbxPath: string) {
  const i = fbxPath.indexOf("/Model/");
  return fbxPath.slice(i + 7).replace(/\.fbx$/i, "").split("/").join("__");
}

export type SimField = { group: THREE.Group; update: (camera: THREE.Camera) => void; dispose: () => void };

/** The backdrop round the pitch: a painted band (sky and clouds, low far hills, a tree line, a hedge) on an oval ring
 * close behind the boards instead of the asset's tree models — one 2048×512 canvas, nothing to download. */
const PANORAMA = true;
/** An oval ring just behind the boards (m from the centre along and across), this tall. */
const PANO_RX = HALF_L + 7, PANO_RZ = HALF_W + 6, PANO_H = 22;
const HEDGE = 440;
function panorama() {
  const W = 2048, H = 512;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  // A seeded wobble: the same skyline every match.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Tiles round the ring with no seam: every bump is a sum of whole waves.
  const wave = (x: number, parts: [number, number, number][]) => parts.reduce((a, [k, amp, ph]) => a + amp * Math.sin((x / W) * Math.PI * 2 * k + ph), 0);
  const ridge = (base: number, parts: [number, number, number][], fill: string) => {
    g.fillStyle = fill;
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, base - wave(x, parts));
    g.lineTo(W, H); g.closePath(); g.fill();
  };
  // The sky: deep blue up top paling to a haze at the horizon, a few soft clouds drifting.
  const sky = g.createLinearGradient(0, 0, 0, HEDGE);
  sky.addColorStop(0, "#3f86d8"); sky.addColorStop(0.55, "#86bdee"); sky.addColorStop(0.85, "#cfe4f6"); sky.addColorStop(1, "#e6f1fa");
  g.fillStyle = sky; g.fillRect(0, 0, W, HEDGE);
  for (let k = 0; k < 14; k++) {
    const cx = rnd() * W, cy = 50 + rnd() * 150, cw = 50 + rnd() * 70;
    for (let q = 0; q < 6; q++) {
      const px = cx + (q - 2.5) * cw * 0.32 + (rnd() - 0.5) * 12, py = cy + (rnd() - 0.3) * cw * 0.12, r = cw * (0.22 + rnd() * 0.16);
      for (const dx of [0, W, -W]) {
        g.fillStyle = "rgba(255,255,255,.75)"; g.beginPath(); g.arc(px + dx, py, r, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(200,220,240,.35)"; g.beginPath(); g.ellipse(px + dx, py + r * 0.55, r, r * 0.3, 0, 0, Math.PI * 2); g.fill();
      }
    }
  }
  // Far hills low on the horizon, hazy blue-green; nearer ones a little darker.
  ridge(372, [[2, 18, 0.5], [5, 8, 1.7], [11, 3, 0.2]], "#b4d0c4");
  ridge(392, [[3, 14, 2.1], [7, 7, 0.9], [13, 3, 2.6]], "#93bca0");
  // A low tree line: round crowns of three greens, trunks hidden behind the hedge.
  const crowns = ["#3f7d3c", "#4b8c44", "#5a9a4e"];
  for (let pass = 0; pass < 3; pass++) {
    g.fillStyle = crowns[pass];
    for (let x = -40; x < W + 40; x += 14 + rnd() * 20) {
      const r = 12 + rnd() * 14, y = HEDGE - r * (0.8 + rnd() * 0.4) - wave(x, [[4, 6, 1.1]]) + pass * 6;
      for (const dx of [0, W, -W]) { g.beginPath(); g.arc(x + dx, y, r, 0, Math.PI * 2); g.fill(); }
    }
  }
  // A few poplars standing above the crowns.
  g.fillStyle = "#356f34";
  for (let k = 0; k < 7; k++) {
    const x = rnd() * W, h = 50 + rnd() * 25, w = 9 + rnd() * 5;
    for (const dx of [0, W, -W]) { g.beginPath(); g.ellipse(x + dx, HEDGE - h * 0.6, w, h * 0.6, 0, 0, Math.PI * 2); g.fill(); }
  }
  // The hedge along the bottom, flat on top.
  g.fillStyle = "#2f6a2c";
  g.fillRect(0, HEDGE, W, H - HEDGE);
  g.fillStyle = "#3b7a35";
  for (let x = 0; x < W; x += 10) { g.beginPath(); g.arc(x, HEDGE + 4, 8 + rnd() * 4, 0, Math.PI * 2); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.x = 2;
  const geo = new THREE.CylinderGeometry(1, 1, PANO_H, 96, 1, true);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, alphaTest: 0.02 });
  const mesh = new THREE.Mesh(geo, mat);
  // The hedge's foot just below the grass.
  mesh.scale.set(PANO_RX, 1, PANO_RZ);
  mesh.position.y = PANO_H / 2 - PANO_H * (H - HEDGE) / H - 0.3;
  mesh.renderOrder = -1;
  return { mesh, own: [tex, geo, mat] as { dispose: () => void }[] };
}

export function makeSimField(sunDir: THREE.Vector3): SimField {
  // The asset's Unity space (left-handed: drawn through an X mirror), its field centre on ours.
  const group = new THREE.Group();
  const u = new THREE.Group();
  u.scale.x = -1;
  u.position.set(CX, 0, -CZ);
  group.add(u);
  // Past the asset's own ground: plain grass out to the horizon, no sky showing under it.
  const outerGeo = new THREE.CircleGeometry(400, 48);
  const outerMat = new THREE.MeshLambertMaterial({ color: "#3d7a2c" });
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.15;
  group.add(outer);
  const pano = PANORAMA ? panorama() : null;
  if (pano) group.add(pano.mesh);
  const own: { dispose: () => void }[] = [outerGeo, outerMat, ...(pano ? pano.own : [])];
  // The asset has its fence, flags, bushes and trees along one touchline: turned round (half a turn
  // about the field's centre) they stand behind our far boards, not between the camera and the play.
  const drawIn = (v: number, c: number, half: number, k: number) => {
    const d = v - c, a = Math.abs(d);
    return c + Math.sign(d) * (a <= half ? a * k : half * k + (a - half) * OUT);
  };
  const at = (p: number[]) => new THREE.Vector3(drawIn(2 * CX - p[0], CX, UL, KX), p[1], drawIn(2 * CZ - p[2], CZ, UW, KZ));
  const halfTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  // Our near touchline in the asset's space (three z = its z − CZ): no foliage between it and the camera.
  const nearZ = CZ + HALF_W + 0.5;

  const grass = grassMaterials();
  // Unity-space grass: the asset's 100 × 100 quad drawn in like the places, uv as the asset's.
  const geo = new THREE.BufferGeometry();
  const x0 = CX - 50 * KX, x1 = CX + 50 * KX, z0 = CZ - 50 * KZ, z1 = CZ + 50 * KZ;
  geo.setAttribute("position", new THREE.Float32BufferAttribute([x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1], 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  own.push(geo, ...grass.mats);
  grass.mats.forEach((mat, l) => {
    const field = new THREE.Mesh(geo, mat);
    field.position.y = -0.035;
    field.renderOrder = -10 + l;
    u.add(field);
  });
  const ndl = Math.max(0, sunDir.clone().normalize().y);
  grass.shared.uLight.value.setScalar(0.35 + ndl * 0.75);

  const mats = new Map<string, THREE.Material>();
  const unityMat = (m: UMat | null | undefined): THREE.Material | null => {
    if (!m) return null;
    const hit = mats.get(m.path);
    if (hit) return hit;
    const name = m.tex ? m.tex.split("/").pop()!.replace(/\.tga$/i, ".png") : null;
    const withST = (t: THREE.Texture) => {
      if (!m.st || (m.st[0] === 1 && m.st[1] === 1 && m.st[2] === 0 && m.st[3] === 0)) return t;
      const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(m.st[0], m.st[1]); c.offset.set(m.st[2], m.st[3]); c.needsUpdate = true;
      own.push(c);
      return c;
    };
    const transparent = m.Surface === 1, clip = m.AlphaClip === 1;
    const foliage = /Leaves|Grass_MAT/i.test(m.path);
    const normal = m.normal && /\.(png|tga)$/i.test(m.normal) ? m.normal.split("/").pop()!.replace(/\.tga$/i, ".png") : null;
    const mat = new THREE.MeshStandardMaterial({
      map: name ? withST(tex(name)) : null,
      normalMap: normal ? withST(tex(normal, false)) : null,
      color: m.color ? new THREE.Color().setRGB(m.color[0], m.color[1], m.color[2], THREE.SRGBColorSpace) : 0xffffff,
      roughness: 1 - (m.Smoothness ?? 0.5) * 0.8, metalness: m.Metallic ?? 0,
      transparent: transparent && !foliage, depthWrite: !transparent || foliage,
      alphaTest: foliage ? 0.4 : clip ? Math.max(0.01, m.Cutoff ?? 0) : 0,
      side: m.Cull === 0 || foliage ? THREE.DoubleSide : THREE.FrontSide,
    });
    mats.set(m.path, mat);
    own.push(mat);
    return mat;
  };

  let gone = false;
  void (async () => {
    const layout: UObj[] = await (await fetch(BASE + "layout.json")).json();
    const keep = layout.filter((o) => o.kind === "mesh" && o.ref && o.pos
      // Not the asset's goals (ours are the game's), not its training goals or lone posts, no ad banners.
      // Nor its ground round the pitch (ours is plain grass), floodlight masts, training kit, cones and bins.
      && !/GoalNet|Banners|ExtrudedField|Equipments/.test(o.ref[0]) && !/^(HIDLight|Cone|GarbageCan|Seat)/.test(o.ref[1] ?? "")
      // Nor the grass tufts (2.4 MB of the 4.7): from our camera the shell grass is enough.
      && !/Foliage\/Grass/.test(o.ref[0])
      // Nor its trees, bushes and fence: the backdrop is a painted panorama (`panorama` below).
      && !(PANORAMA && /\/Foliage\/|Fence/.test(o.ref[0]))
      && !/^GoalnetSmall/.test(o.name || "") && !(o.ref[1] === "Stick" && /Fence\.fbx$/.test(o.ref[0]))
      && Math.abs(o.pos[0]) < 160 && Math.abs(o.pos[2]) < 160);
    const names = [...new Set(keep.map((o) => glbNameFor(o.ref![0])))];
    const glbs = new Map<string, THREE.Object3D>();
    await Promise.all(names.map(async (n) => { try { glbs.set(n, (await loadGLB(n)).scene); } catch { /* that prop just isn't there */ } }));
    if (gone) return;
    for (const o of keep) {
      const src = glbs.get(glbNameFor(o.ref![0]));
      const node = src?.getObjectByName(o.ref![1]) as THREE.Mesh | undefined;
      if (!node?.geometry) continue;
      const mesh = new THREE.Mesh(node.geometry, unityMat(o.mats?.[0]) || node.material);
      mesh.quaternion.copy(node.quaternion);
      if (Math.abs(mesh.quaternion.x - Math.SQRT1_2) < 1e-3 && Math.abs(mesh.quaternion.w - Math.SQRT1_2) < 1e-3) mesh.quaternion.x = -mesh.quaternion.x;
      mesh.scale.copy(node.scale);
      // Meshes come from right-handed FBX: Unity's importer mirrors X.
      const mirror = new THREE.Group(); mirror.scale.x = -1; mirror.add(mesh);
      const g = new THREE.Group();
      g.position.copy(at(o.pos!));
      const foliage = /\/Foliage\//.test(o.ref![0]);
      if (g.position.z > nearZ && foliage) continue;
      // Behind the far boards the trees stand back and smaller: from the camera up on the near
      // side a tall one reaches over the far third of the pitch.
      if (foliage && g.position.z < CZ - HALF_W) g.position.z = Math.min(g.position.z, CZ - HALF_W - TREE_BACK);
      // Behind the goals nothing tall (trees, the big flags): from the camera they stand in front
      // of a goal. Only the far corners keep their trees.
      const end = Math.abs(g.position.x - CX) > HALF_L;
      if (end && foliage && g.position.z > CZ - HALF_W) continue;
      // The ground under it all sinks a touch below our boards' feet.
      if (o.name === "ExtrudedField") g.position.y -= 0.06;
      if (o.rot) g.quaternion.set(o.rot[0], o.rot[1], o.rot[2], o.rot[3]);
      g.quaternion.premultiply(halfTurn);
      if (o.scl) g.scale.set(o.scl[0], o.scl[1], o.scl[2]);
      if (foliage) g.scale.multiplyScalar(TREE_SCALE);
      g.add(mirror);
      u.add(g);
    }
  })();

  const cam = new THREE.Vector3(), fwd = new THREE.Vector3();
  return {
    group,
    update: (camera) => {
      // The grass's mowing stripes turn with the view: the camera in the asset's own space.
      camera.getWorldPosition(cam);
      camera.getWorldDirection(fwd);
      grass.shared.uCamPosU.value.set(CX - cam.x, cam.y, cam.z + CZ);
      grass.shared.uCamFwdU.value.set(-fwd.x, fwd.y, fwd.z);
    },
    dispose: () => { gone = true; own.forEach((d) => d.dispose()); },
  };
}
