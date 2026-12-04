/** Makes piglets of the footballers: a snout with nostrils and two ears on the
 * head bone, a curly tail on the hips, all built round the model's own head in
 * its rest pose and appended to the merged geometry, so the baked clips move
 * them with everything else and the whole side still costs one draw. */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { Merged } from "./baked";

/** The squad's shader paints this part a dark pink-brown (the nostrils). */
export const PART_DARK = 6;
/** ...and this one white (the eyes). */
export const PART_WHITE = 7;
const SKIN = 0;

type Fit = {
  head: number; hips: number;
  /** World (rest pose) ← the merged model's space, per bone. */
  headM: THREE.Matrix4; hipsM: THREE.Matrix4;
  /** Where the head bone is (world, rest pose): the big head grows round it. */
  neck: THREE.Vector3;
};

/** A cartoon's head: this much bigger than a footballer's. */
const BIG_HEAD = 1.4;

/** The head and hips bones and their rest transforms. */
export function pigFit(gltf: GLTF, boneNames: string[]): Fit | null {
  const scene = cloneSkinned(gltf.scene);
  scene.updateMatrixWorld(true);
  let mesh: THREE.SkinnedMesh | null = null;
  scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh ??= o as THREE.SkinnedMesh; });
  if (!mesh) return null;
  const sk = (mesh as THREE.SkinnedMesh).skeleton;
  const find = (re: RegExp) => boneNames.findIndex((n) => re.test(n));
  // Mixamo names them "mixamorig5Head" and the like.
  const head = find(/Head$/i), hips = find(/Hips$/i);
  if (head < 0 || hips < 0) return null;
  const at = (i: number) => {
    const k = sk.bones.findIndex((b) => b.name === boneNames[i]);
    return new THREE.Matrix4().multiplyMatrices(sk.bones[k].matrixWorld, sk.boneInverses[k]);
  };
  const hb = sk.bones[sk.bones.findIndex((b) => b.name === boneNames[head])];
  return { head, hips, headM: at(head), hipsM: at(hips), neck: new THREE.Vector3().setFromMatrixPosition(hb.matrixWorld) };
}

type Box = { min: THREE.Vector3; max: THREE.Vector3; tip: THREE.Vector3; tipAt: number; n: number };

/** The world box of the vertices a bone carries (of the given parts), and the one furthest forward. */
function boxOf(m: Merged, bone: number, toWorld: THREE.Matrix4, parts: number[]): Box {
  const min = new THREE.Vector3(1e9, 1e9, 1e9), max = new THREE.Vector3(-1e9, -1e9, -1e9), tip = new THREE.Vector3(0, 0, -1e9);
  const v = new THREE.Vector3();
  let tipAt = 0, n = 0;
  const count = m.pos.length / 3;
  for (let i = 0; i < count; i++) {
    if (!parts.includes(m.part[i])) continue;
    let w = 0;
    for (let k = 0; k < 4; k++) if (m.bones[i * 4 + k] === bone) w += m.weights[i * 4 + k];
    if (w < 0.6) continue;
    v.set(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]).applyMatrix4(toWorld);
    min.min(v); max.max(v);
    if (v.z > tip.z) { tip.copy(v); tipAt = i; }
    n += 1;
  }
  return { min, max, tip, tipAt, n };
}

/** The model with a pig's snout, ears and tail. Returns it as it was if the
 * rig isn't the one expected. */
/** Blows the head up round the neck, as far as each vertex is the head's. */
function bigHead(m: Merged, fit: Fit) {
  const inv = fit.headM.clone().invert();
  const v = new THREE.Vector3(), g = new THREE.Vector3();
  const count = m.pos.length / 3;
  for (let i = 0; i < count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (m.bones[i * 4 + k] === fit.head) w += m.weights[i * 4 + k];
    if (w <= 0) continue;
    v.set(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
    g.copy(v).applyMatrix4(fit.headM).sub(fit.neck).multiplyScalar(BIG_HEAD).add(fit.neck).applyMatrix4(inv);
    v.lerp(g, w);
    m.pos[i * 3] = v.x; m.pos[i * 3 + 1] = v.y; m.pos[i * 3 + 2] = v.z;
  }
}

export function pigify(source: Merged, fit: Fit | null): Merged {
  if (!fit) return source;
  const m: Merged = { ...source, pos: source.pos.slice() };
  bigHead(m, fit);
  // Pigs have no haircut: its triangles go.
  const kept: number[] = [];
  for (let t = 0; t < m.index.length; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2];
    if (m.part[a] === 4 || m.part[b] === 4 || m.part[c] === 4) continue;
    kept.push(a, b, c);
  }
  m.index = new Uint32Array(kept);
  const head = boxOf(m, fit.head, fit.headM, [SKIN]);
  if (head.n < 20) return m;
  const hips = boxOf(m, fit.hips, fit.hipsM, [0, 1, 2]);
  const w = head.max.x - head.min.x, h = head.max.y - head.min.y;
  const cx = (head.min.x + head.max.x) / 2, cz = (head.min.z + head.max.z) / 2;
  const u = m.uv[head.tipAt * 2], v = m.uv[head.tipAt * 2 + 1];

  const pieces: { geo: THREE.BufferGeometry; bone: number; toCommon: THREE.Matrix4; part: number }[] = [];
  const headInv = fit.headM.clone().invert(), hipsInv = fit.hipsM.clone().invert();
  const onHead = (geo: THREE.BufferGeometry, part = SKIN) => pieces.push({ geo, bone: fit.head, toCommon: headInv, part });

  // The snout: a short fat cylinder out of the face, at the nose.
  const r = w * 0.25, len = w * 0.3;
  const sy = head.tip.y - h * 0.02;
  const front = head.tip.z + len * 0.55;
  onHead(new THREE.CylinderGeometry(r * 0.96, r * 0.88, len, 16, 1).rotateX(Math.PI / 2).translate(cx, sy, front - len / 2));
  // Its flat end, a touch darker in the middle, and two nostrils.
  onHead(new THREE.CircleGeometry(r * 0.96, 16).translate(cx, sy, front + 0.001));
  for (const side of [-1, 1]) onHead(new THREE.CircleGeometry(r * 0.2, 10).translate(cx + side * r * 0.38, sy, front + 0.003), PART_DARK);
  // Ears: big flat triangles up on the sides, flopping forward.
  for (const side of [-1, 1]) {
    const ear = new THREE.ConeGeometry(w * 0.26, h * 0.5, 3, 1).scale(1, 1, 0.3);
    ear.rotateZ(-side * 0.6).rotateX(0.5);
    ear.translate(cx + side * w * 0.36, head.max.y - h * 0.08, cz + w * 0.04);
    onHead(ear);
  }
  // Cartoon eyes: big white balls over the snout, black pupils looking ahead.
  const eyeR = w * 0.13;
  for (const side of [-1, 1]) {
    const ex = cx + side * w * 0.21, ey = sy + h * 0.17, ez = head.tip.z + eyeR * 0.05;
    onHead(new THREE.SphereGeometry(eyeR, 12, 8).scale(1, 1.2, 0.9).translate(ex, ey, ez), PART_WHITE);
    onHead(new THREE.SphereGeometry(eyeR * 0.45, 8, 6).translate(ex + side * eyeR * 0.1, ey - eyeR * 0.05, ez + eyeR * 0.62), PART_DARK);
  }
  // The tail: a curl on the seat of the shorts.
  if (hips.n > 20) {
    const hw = hips.max.x - hips.min.x;
    const tail = new THREE.TorusGeometry(hw * 0.1, hw * 0.03, 6, 14, Math.PI * 1.65).rotateY(Math.PI / 2);
    tail.translate((hips.min.x + hips.max.x) / 2, (hips.min.y + hips.max.y) / 2 + hw * 0.05, hips.min.z - hw * 0.08);
    pieces.push({ geo: tail, bone: fit.hips, toCommon: hipsInv, part: SKIN });
  }

  // Appended, in the merged model's space, carried wholly by their bone.
  let extraV = 0, extraI = 0;
  for (const p of pieces) {
    extraV += p.geo.getAttribute("position").count;
    extraI += p.geo.getIndex() ? p.geo.getIndex()!.count : p.geo.getAttribute("position").count;
  }
  const n0 = m.pos.length / 3;
  const out: Merged = {
    pos: new Float32Array((n0 + extraV) * 3), uv: new Float32Array((n0 + extraV) * 2),
    bones: new Uint8Array((n0 + extraV) * 4), weights: new Float32Array((n0 + extraV) * 4),
    part: new Float32Array(n0 + extraV), index: new Uint32Array(m.index.length + extraI),
  };
  out.pos.set(m.pos); out.uv.set(m.uv); out.bones.set(m.bones); out.weights.set(m.weights); out.part.set(m.part); out.index.set(m.index);
  let at = n0, ai = m.index.length;
  const q = new THREE.Vector3();
  for (const p of pieces) {
    const pos = p.geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      q.fromBufferAttribute(pos, i).applyMatrix4(p.toCommon);
      out.pos.set([q.x, q.y, q.z], (at + i) * 3);
      out.uv.set([u, v], (at + i) * 2);
      out.bones.set([p.bone, 0, 0, 0], (at + i) * 4);
      out.weights.set([1, 0, 0, 0], (at + i) * 4);
      out.part[at + i] = p.part;
    }
    const idx = p.geo.getIndex();
    const count = idx ? idx.count : pos.count;
    for (let k = 0; k < count; k++) out.index[ai + k] = at + (idx ? idx.getX(k) : k);
    ai += count;
    at += pos.count;
    p.geo.dispose();
  }
  return out;
}
