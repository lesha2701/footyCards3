// Football (Soccer) Simulator v1.1a — web port: asset loading.
// Models/animations are the asset's own FBX files converted to GLB (Blender, headless).
// The player rig (A-pose, unoriented bones) differs from the Mixamo clips (T-pose,
// oriented bones), so clips are retargeted in world space like Unity's Humanoid does.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export const BASE = "/soccer-sim-assets/";
const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

export function loadGLB(name: string): Promise<any> {
  return new Promise((res, rej) => loader.load(BASE + "glb/" + name + ".glb", (g) => {
    // Gamma colour space (as the Unity project): no sRGB decode for embedded maps
    g.scene.traverse((o: any) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) if (m.map) m.map.colorSpace = THREE.NoColorSpace; });
    res(g);
  }, undefined, rej));
}
const texCache = new Map<string, THREE.Texture>();
export function tex(name: string, srgb = true, repeat = false): THREE.Texture {
  const key = name + srgb + repeat;
  let t = texCache.get(key);
  if (!t) {
    t = texLoader.load(BASE + "tex/" + encodeURIComponent(name));
    // the Unity project runs in Gamma colour space: textures are sampled raw, no sRGB decode
    void srgb;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texCache.set(key, t);
  }
  return t;
}
export function loadImage(name: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = BASE + "tex/" + encodeURIComponent(name);
  });
}

// ---------------------------------------------------------------- retargeting
const MAP: Record<string, { child?: string }> = {
  Hips: { child: "Spine" }, Spine: { child: "Spine1" }, Spine1: { child: "Spine2" }, Spine2: { child: "Neck" },
  Neck: { child: "Head" }, Head: {},
  LeftShoulder: { child: "LeftArm" }, LeftArm: { child: "LeftForeArm" }, LeftForeArm: { child: "LeftHand" }, LeftHand: {},
  RightShoulder: { child: "RightArm" }, RightArm: { child: "RightForeArm" }, RightForeArm: { child: "RightHand" }, RightHand: {},
  LeftUpLeg: { child: "LeftLeg" }, LeftLeg: { child: "LeftFoot" }, LeftFoot: { child: "LeftToeBase" }, LeftToeBase: {},
  RightUpLeg: { child: "RightLeg" }, RightLeg: { child: "RightFoot" }, RightFoot: { child: "RightToeBase" }, RightToeBase: {},
};
function bonesByName(root: THREE.Object3D) {
  const m: Record<string, THREE.Object3D> = {};
  // Mixamo rigs ("mixamorig5:Hips", sanitised by GLTFLoader to "mixamorig5Hips") answer to the bare bone name too
  root.traverse((o: any) => {
    if (!m[o.name]) m[o.name] = o;
    const bare = o.name.replace(/^mixamorig\d*:?/, "");
    if (bare !== o.name && !m[bare]) m[bare] = o;
  });
  return m;
}
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
function wq(o: THREE.Object3D) { return o.getWorldQuaternion(new THREE.Quaternion()); }
function wp(o: THREE.Object3D) { return o.getWorldPosition(new THREE.Vector3()); }

export interface ClipDef { name: string; first: number; last: number; loop: boolean; anim?: string }
/** Own ground pace of the last retargeted clip (m/s on the target, from the source hips travel). */
export const clipPace: Record<string, number> = {};
/** Key moments of a retargeted clip (s): fastest swing of each foot / of both hands, relative to the hips. */
export const clipMarks: Record<string, { dur: number; rf: number; lf: number; hands: number; handsUp: number; handsDown: number; endY: number }> = {};

export function retarget(targetRoot: THREE.Object3D, src: any, def: ClipDef, fps = 30): THREE.AnimationClip {
  const T = bonesByName(targetRoot);
  const srcScene: THREE.Object3D = src.scene;
  const S = bonesByName(srcScene);
  targetRoot.updateMatrixWorld(true);
  const mixer = new THREE.AnimationMixer(srcScene);
  // rest (bind) pose of the source = node defaults before any action is applied
  srcScene.updateMatrixWorld(true);
  const names = Object.keys(MAP).filter((n) => T[n] && S[n]);
  const tRest: Record<string, THREE.Quaternion> = {}, sRest: Record<string, THREE.Quaternion> = {}, A: Record<string, THREE.Quaternion> = {};
  for (const n of names) { tRest[n] = wq(T[n]); sRest[n] = wq(S[n]); }
  for (const n of names) {
    const c = MAP[n].child;
    if (c && T[c] && S[c]) {
      const dt = wp(T[c]).sub(wp(T[n])).normalize();
      const ds = wp(S[c]).sub(wp(S[n])).normalize();
      A[n] = new THREE.Quaternion().setFromUnitVectors(dt, ds);
    }
  }
  // leaves inherit their parent's alignment
  const parentOf: Record<string, string> = { Head: "Neck", LeftHand: "LeftForeArm", RightHand: "RightForeArm", LeftToeBase: "LeftFoot", RightToeBase: "RightFoot" };
  for (const n of names) if (!A[n]) A[n] = (A[parentOf[n]] || new THREE.Quaternion()).clone();
  const tHipsY = wp(T.Hips).y, sHipsY = wp(S.Hips).y;
  const tHipsRestLocal = T.Hips.position.clone();

  const anim = def.anim ? src.animations.find((a: THREE.AnimationClip) => a.name === def.anim) : src.animations[0];
  if (!anim) throw new Error("no clip " + def.anim);
  const action = mixer.clipAction(anim);
  // LoopOnce + clamp: setTime(duration) must give the last frame, not wrap back to the first
  action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true;
  action.play();
  const t0 = def.first / fps, t1 = Math.max(def.first + 1, def.last) / fps;
  const times: number[] = [];
  for (let t = t0; t <= t1 + 1e-6; t += 1 / fps) times.push(t);
  mixer.setTime(t0); srcScene.updateMatrixWorld(true);
  const hipsStart = wp(S.Hips);
  // in-place takes: the pace is how fast the planted (lower) foot goes back under the hips
  let footDist = 0, footTime = 0, prevFoot: THREE.Vector3 | null = null, prevSide = "";
  const ends = ["RightFoot", "LeftFoot", "RightHand", "LeftHand"].map((n) => S[n]);
  let prevEnds: THREE.Vector3[] | null = null;
  const peak = [0, 0, 0, 0], peakT = [0, 0, 0, 0];
  let handsTop = -1e9, handsTopT = 0, handsLow = 1e9, handsLowT = 0, endY = 0;
  const qv: Record<string, number[]> = {};
  for (const n of names) qv[n] = [];
  const pv: number[] = [];
  // order: process target bones parent-first
  const ordered: THREE.Object3D[] = [];
  T.Hips.traverse((o) => ordered.push(o));
  const worldOut = new Map<THREE.Object3D, THREE.Quaternion>();
  const parentW = new THREE.Quaternion();
  const hipsParent = T.Hips.parent!;
  hipsParent.updateMatrixWorld(true);
  const hipsParentInv = hipsParent.matrixWorld.clone().invert();
  const hipsParentWq = wq(hipsParent);
  for (const t of times) {
    mixer.setTime(t);
    srcScene.updateMatrixWorld(true);
    if (S.LeftFoot && S.RightFoot) {
      const h = wp(S.Hips), l = wp(S.LeftFoot), r = wp(S.RightFoot);
      const side = l.y < r.y ? "L" : "R", f = (side === "L" ? l : r).sub(h); f.y = 0;
      if (prevFoot && side === prevSide) { footDist += f.distanceTo(prevFoot); footTime += 1 / fps; }
      prevFoot = f; prevSide = side;
    }
    if (ends.every(Boolean)) {
      const h = wp(S.Hips), cur = ends.map((b) => wp(b).sub(h));
      if (prevEnds) {
        const sp = cur.map((c, i) => c.distanceTo(prevEnds![i]) * fps);
        for (let i = 0; i < 2; i++) if (sp[i] > peak[i]) { peak[i] = sp[i]; peakT[i] = t - t0; }
        const hs = sp[2] + sp[3];
        if (hs > peak[2]) { peak[2] = hs; peakT[2] = t - t0; }
      }
      const hy = cur[2].y + cur[3].y;
      if (hy > handsTop) { handsTop = hy; handsTopT = t - t0; }
      const hw = wp(S.RightHand).y + wp(S.LeftHand).y;
      if (hw < handsLow) { handsLow = hw; handsLowT = t - t0; }
      endY = h.y;
      prevEnds = cur;
    }
    worldOut.clear();
    for (const o of ordered) {
      const n = o.name;
      // parent world
      if (o === T.Hips) parentW.copy(hipsParentWq);
      else parentW.copy(worldOut.get(o.parent!)!);
      let w: THREE.Quaternion;
      if (qv[n]) {
        w = wq(S[n]).multiply(_q.copy(sRest[n]).invert()).multiply(A[n]).multiply(tRest[n]);
        const local = parentW.clone().invert().multiply(w);
        qv[n].push(local.x, local.y, local.z, local.w);
      } else {
        w = parentW.clone().multiply(o.quaternion);
      }
      worldOut.set(o, w);
    }
    // hips height only (root motion is off in the asset's animator)
    const sy = wp(S.Hips).y;
    const world = _v.set(0, 0, 0);
    T.Hips.parent!.getWorldPosition(_v2);
    const restWorld = T.Hips.getWorldPosition(new THREE.Vector3());
    world.copy(restWorld);
    world.y = tHipsY * (sy / sHipsY);
    const local = world.applyMatrix4(hipsParentInv);
    pv.push(local.x, local.y, local.z);
  }
  void tHipsRestLocal;
  const travel = wp(S.Hips).sub(hipsStart); travel.y = 0;
  const travelPace = travel.length() / Math.max(1e-3, t1 - t0), footPace = footTime > 0 ? footDist / footTime : 0;
  clipPace[def.name] = (travelPace > 0.3 ? travelPace : footPace) * (tHipsY / sHipsY);
  clipMarks[def.name] = { dur: t1 - t0, rf: peakT[0], lf: peakT[1], hands: peakT[2], handsUp: handsTopT, handsDown: handsLowT, endY: (endY / sHipsY) * tHipsY };
  action.stop();
  const rel = times.map((t) => t - t0);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const n of names) tracks.push(new THREE.QuaternionKeyframeTrack(`${T[n].name}.quaternion`, rel, qv[n]));
  tracks.push(new THREE.VectorKeyframeTrack(`${T.Hips.name}.position`, rel, pv));
  // restore target rest pose (retarget reads it)
  return new THREE.AnimationClip(def.name, rel[rel.length - 1], tracks);
}

// --------------------------------------------------------------------- kits
export interface KitSpec { schema: string; c1: number[]; c2: number[]; skin: number[]; boot: number[]; sock: number[]; gloves?: boolean }
let maskCache: Record<string, ImageData> = {};
const KS = 1024;
async function maskData(name: string): Promise<ImageData> {
  if (maskCache[name]) return maskCache[name];
  const im = await loadImage(name);
  const c = document.createElement("canvas");
  c.width = c.height = KS;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0, KS, KS);
  maskCache[name] = g.getImageData(0, 0, KS, KS);
  return maskCache[name];
}
const lin2s = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
export async function kitTexture(k: KitSpec): Promise<THREE.Texture> {
  const [kit, skin, boots, acc, ao, fake, gloves] = await Promise.all([
    maskData(k.schema + ".png"), maskData("FaceAndSkin.png"), maskData("Boots.png"),
    maskData("Accessories1.png"), maskData("PlayerAO.png"), maskData("FakeClothAreas.png"), maskData("GKGloves.png").catch(() => null as any),
  ]);
  const c = document.createElement("canvas");
  c.width = c.height = KS;
  const g = c.getContext("2d")!;
  const out = g.createImageData(KS, KS);
  const o = out.data;
  // Unity colours are given in gamma space already (material colours) → write directly
  const C1 = k.c1.map((x) => x * 255), C2 = k.c2.map((x) => x * 255), SK = k.skin.map((x) => x * 255);
  const BT = k.boot.map((x) => x * 255), SO = k.sock.map((x) => x * 255);
  for (let i = 0; i < KS * KS * 4; i += 4) {
    const kr = kit.data[i] / 255, kb = kit.data[i + 2] / 255, kg = kit.data[i + 1] / 255;
    let r = 40, gg = 40, b = 40;
    // base kit: blue → first colour, red → second colour, grey → logo area
    const sum = kr + kb;
    if (sum > 0.05) {
      r = (C1[0] * kb + C2[0] * kr) / Math.max(1, sum);
      gg = (C1[1] * kb + C2[1] * kr) / Math.max(1, sum);
      b = (C1[2] * kb + C2[2] * kr) / Math.max(1, sum);
    } else if (kg > 0.1) { r = gg = b = 200; }
    // sock accessory (red channel)
    const ac = acc.data[i] / 255;
    if (ac > 0.05) { r += (SO[0] - r) * ac; gg += (SO[1] - gg) * ac; b += (SO[2] - b) * ac; }
    // skin (green channel carries the face detail)
    const sg = skin.data[i + 1] / 255;
    if (sg > 0.08) {
      const detail = Math.min(1.35, (skin.data[i] / 255) / 0.59);
      r = SK[0] * detail; gg = SK[1] * detail; b = SK[2] * detail;
    }
    // boots
    const bt = boots.data[i] / 255;
    if (bt > 0.05) { r += (BT[0] - r) * bt; gg += (BT[1] - gg) * bt; b += (BT[2] - b) * bt; }
    if (k.gloves && gloves) {
      const gl = gloves.data[i + 3] / 255 * (gloves.data[i] + gloves.data[i + 1] + gloves.data[i + 2] > 30 ? 1 : 0);
      if (gl > 0.05) { r += (30 - r) * gl; gg += (30 - gg) * gl; b += (30 - b) * gl; }
    }
    // cloth folds + baked AO
    const f = fake.data[i] / 255;
    const a = ao.data[i] / 255;
    const shade = (1 - 0.35 * f) * (0.35 + 0.65 * a);
    o[i] = Math.min(255, r * shade); o[i + 1] = Math.min(255, gg * shade); o[i + 2] = Math.min(255, b * shade); o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}
void lin2s;

// ----------------------------------------------------------------- player model
export interface PlayerTemplate { scene: THREE.Object3D; clips: Record<string, THREE.AnimationClip>; hairs: Record<string, THREE.Object3D> }
export const HAIR_FILES = ["Hair1", "HairDaily03", "Hair12", "Hair9", "HairBonus", "Hair3"]; // PlayerGraphic.hairRenderers order
export const FACIAL_FILES = ["Facial_02", "Facial_06", "Facial_08"];

export async function loadPlayerTemplate(clipsMeta: Record<string, ClipDef[]>, onProgress: (s: string) => void): Promise<PlayerTemplate> {
  const g = await loadGLB("PlayerModel__Player_Mobile_Mesh");
  const scene = g.scene as THREE.Object3D;
  const clips: Record<string, THREE.AnimationClip> = {};
  const files = Object.keys(clipsMeta).filter((k) => clipsMeta[k].length);
  let n = 0;
  await Promise.all(files.map(async (f) => {
    const src = await loadGLB(f);
    for (const def of clipsMeta[f]) clips[def.name] = retarget(scene, src, def);
    onProgress(`Анимации ${++n}/${files.length}`);
  }));
  const hairs: Record<string, THREE.Object3D> = {};
  await Promise.all([...HAIR_FILES, ...FACIAL_FILES].map(async (h) => {
    const gg = await loadGLB("PlayerModel__HairAndBeards__" + h);
    hairs[h] = gg.scene;
  }));
  return { scene, clips, hairs };
}

export function clonePlayer(t: PlayerTemplate) {
  return SkeletonUtils.clone(t.scene) as THREE.Object3D;
}
