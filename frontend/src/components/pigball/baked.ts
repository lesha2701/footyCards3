/** The footballers of «Матч 3D» as data for the GPU: the career model merged
 * into one geometry, a lighter copy of it for the far side of the pitch (a
 * half-edge collapse by quadric error, so what's left keeps its skin weights),
 * and every clip baked into a float texture of bone matrices. No skeletons or
 * mixers at run time: 25 people cost one or two draw calls. */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export const BAKE_FPS = 30;
/** Contact times (s) of clips swapped in at load (the AA Soccer pack's strikes): they win over the moves' own timings. */
export const CLIP_CONTACT: Record<string, number> = {};
/** The stretch (s) of a clip swapped in at load that its act is fitted to: a slide's plant to on his
 * feet, a dive's take-off (and its end). */
export const CLIP_SPAN: Record<string, [number, number]> = {};

export type Merged = {
  pos: Float32Array;
  uv: Float32Array;
  bones: Uint8Array;
  weights: Float32Array;
  part: Float32Array;
  index: Uint32Array;
};

/** `contact`: for a carrying loop, the time (s) his touching foot meets the ball. */
export type ClipRow = { first: number; count: number; duration: number; contact?: number; contact2?: number };

/** A carrying loop made of a locomotion clip: one foot — his strong one — plays
 * the ball once a cycle, a push with the laces / outside as in the real game
 * (and in the big football games' per-foot dribble sets), instead of a take
 * that taps it between both insides. `push` scales the swing (1 at a run). */
export type Touch = { foot: "Right" | "Left"; push: number };
/** A football stance laid over a clip, degrees: `lean` the trunk forward over the ball, `head` it
 * down at it, `knees` both knees bent (thigh forward, shin back, foot kept flat; the hips sink so
 * the lower foot stays on the ground), `arms` out from his sides for balance, `elbows` bent more. */
export type Posture = { lean: number; head: number; knees: number; arms: number; elbows: number };
/** `columns` frames side by side: phones cap a texture's side at 4096, and the
 * clips are longer than that as one column. */
export type Baked = {
  texture: THREE.DataTexture; rows: Record<string, ClipRow>; height: number; columns: number;
  /** The bones by name, and where each joint is in the bind pose (x, y, z per bone):
   * enough to find a joint of any baked frame on the CPU (`jointAt`). */
  bones: string[]; bind: Float32Array;
};

/** A drawn pose: up to four baked frames (`r`) and their weights (`w`, summing
 * to one) — a loop between two frames, a sideways loop blended in, a fade. */
export type Pose = { r: number[]; w: number[] };

type Vec = { x: number; y: number; z: number; set: (x: number, y: number, z: number) => unknown };

/** Where joint `bone` is (model space, m) in one baked frame. */
export function jointRow<T extends Vec>(baked: Baked, row: number, bone: number, out: T): T {
  const d = baked.texture.image.data as unknown as Float32Array;
  const width = baked.texture.image.width, frame = baked.bones.length * 3;
  const bx = baked.bind[bone * 3], by = baked.bind[bone * 3 + 1], bz = baked.bind[bone * 3 + 2];
  let at = (Math.floor(row / baked.columns) * width + (row % baked.columns) * frame + bone * 3) * 4;
  const x = d[at] * bx + d[at + 1] * by + d[at + 2] * bz + d[at + 3];
  at += 4;
  const y = d[at] * bx + d[at + 1] * by + d[at + 2] * bz + d[at + 3];
  at += 4;
  const z = d[at] * bx + d[at + 1] * by + d[at + 2] * bz + d[at + 3];
  out.set(x, y, z);
  return out;
}

const scratch = new THREE.Vector3();

/** Where joint `bone` is (model space, m) in a drawn pose. */
export function jointAt(baked: Baked, pose: Pose, bone: number, out: THREE.Vector3): THREE.Vector3 {
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < 4; k++) {
    if (pose.w[k] <= 0) continue;
    jointRow(baked, pose.r[k], bone, scratch);
    x += scratch.x * pose.w[k]; y += scratch.y * pose.w[k]; z += scratch.z * pose.w[k];
  }
  return out.set(x, y, z);
}

const ATLAS_WIDTH = 2048;
const UP = new THREE.Vector3(0, 1, 0);

/** skin, shirt, shorts, socks, hair, the rest (boots). */
export const partOf = (name: string) =>
  /Shirt/i.test(name) ? 1 : /Shorts/i.test(name) ? 2 : /Socks/i.test(name) ? 3 : /Body/i.test(name) ? 0 : /Hair/i.test(name) ? 4 : 5;

/** The whole model in its bind pose, on one bone list. */
export function mergeModel(gltf: GLTF, onto?: GLTF): { merged: Merged; boneNames: string[] } {
  const skinned = (g: GLTF) => {
    const out: THREE.SkinnedMesh[] = [];
    const root = cloneSkinned(g.scene);
    root.updateMatrixWorld(true);
    root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
    return out;
  };
  const meshes = skinned(gltf);
  // `onto`: another model on the same skeleton (another file) — its space and bone order, so
  // the clips baked for it move this one.
  const ref = onto ? skinned(onto)[0].skeleton : meshes[0].skeleton;
  const boneNames = ref.bones.map((b) => b.name);
  const pos: number[] = [], uv: number[] = [], bones: number[] = [], weights: number[] = [], part: number[] = [], index: number[] = [];
  const v = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry;
    const base = pos.length / 3;
    const position = g.getAttribute("position");
    // The file is quantized mesh by mesh, each scale hidden in that mesh's
    // inverse bind matrices: one common space means undoing the difference.
    const at = m.skeleton.bones.findIndex((b) => ref.bones.some((r) => r.name === b.name));
    const refAt = ref.bones.findIndex((b) => b.name === m.skeleton.bones[at].name);
    // Through the world: another file may hold the same rig at another scale (cm vs m).
    const toCommon = ref.boneInverses[refAt].clone().invert()
      .multiply(ref.bones[refAt].matrixWorld.clone().invert())
      .multiply(m.skeleton.bones[at].matrixWorld)
      .multiply(m.skeleton.boneInverses[at]);
    const si = g.getAttribute("skinIndex"), sw = g.getAttribute("skinWeight"), tu = g.getAttribute("uv");
    const remap = m.skeleton.bones.map((b) => Math.max(0, boneNames.indexOf(b.name)));
    const p = partOf(m.name);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(toCommon);
      pos.push(v.x, v.y, v.z);
      uv.push(tu.getX(i), tu.getY(i));
      for (let k = 0; k < 4; k++) {
        bones.push(remap[si.getComponent(i, k)]);
        weights.push(sw.getComponent(i, k));
      }
      part.push(p);
    }
    const idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
  }
  return {
    boneNames,
    merged: {
      pos: new Float32Array(pos), uv: new Float32Array(uv), bones: new Uint8Array(bones),
      weights: new Float32Array(weights), part: new Float32Array(part), index: new Uint32Array(index),
    },
  };
}

/** Symmetric 4×4 quadric, 10 numbers. */
const addPlane = (q: Float64Array, at: number, a: number, b: number, c: number, d: number, w: number) => {
  q[at] += w * a * a; q[at + 1] += w * a * b; q[at + 2] += w * a * c; q[at + 3] += w * a * d;
  q[at + 4] += w * b * b; q[at + 5] += w * b * c; q[at + 6] += w * b * d;
  q[at + 7] += w * c * c; q[at + 8] += w * c * d; q[at + 9] += w * d * d;
};
const errorAt = (q: Float64Array, a: number, r: number, x: number, y: number, z: number) =>
  (q[a] + q[r]) * x * x + 2 * (q[a + 1] + q[r + 1]) * x * y + 2 * (q[a + 2] + q[r + 2]) * x * z + 2 * (q[a + 3] + q[r + 3]) * x
  + (q[a + 4] + q[r + 4]) * y * y + 2 * (q[a + 5] + q[r + 5]) * y * z + 2 * (q[a + 6] + q[r + 6]) * y
  + (q[a + 7] + q[r + 7]) * z * z + 2 * (q[a + 8] + q[r + 8]) * z + (q[a + 9] + q[r + 9]);

/** Decimates to about `target` triangles. Vertices seamed in the source (the
 * same place, the same part) move as one, so no cracks open along them. */
export function simplify(m: Merged, target: number): Merged {
  const n = m.pos.length / 3;
  const scale = 1e5;
  const weld = new Map<string, number>();
  const root = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${m.part[i]}:${Math.round(m.pos[i * 3] * scale)}:${Math.round(m.pos[i * 3 + 1] * scale)}:${Math.round(m.pos[i * 3 + 2] * scale)}`;
    const at = weld.get(k);
    if (at === undefined) { weld.set(k, i); root[i] = i; } else root[i] = at;
  }
  const tris = Int32Array.from(m.index, (i) => root[i]);
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  let alive = tris.length / 3;
  const quad = new Float64Array(n * 10);
  const edgeCount = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  const accumulate = () => {
    quad.fill(0);
    edgeCount.clear();
    for (let t = 0; t < tris.length; t += 3) {
      const a = find(tris[t]), b = find(tris[t + 1]), c = find(tris[t + 2]);
      if (a === b || b === c || a === c) continue;
      const ax = m.pos[a * 3], ay = m.pos[a * 3 + 1], az = m.pos[a * 3 + 2];
      const ux = m.pos[b * 3] - ax, uy = m.pos[b * 3 + 1] - ay, uz = m.pos[b * 3 + 2] - az;
      const vx = m.pos[c * 3] - ax, vy = m.pos[c * 3 + 1] - ay, vz = m.pos[c * 3 + 2] - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-12;
      const area = l * 0.5;
      nx /= l; ny /= l; nz /= l;
      const d = -(nx * ax + ny * ay + nz * az);
      for (const v of [a, b, c]) addPlane(quad, v * 10, nx, ny, nz, d, area);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = key(p, q);
        edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
      }
    }
    // Open edges (sleeves, collars) hold their outline.
    edgeCount.forEach((count, k) => {
      if (count !== 1) return;
      const a = Math.floor(k / n), b = k % n;
      const dx = m.pos[b * 3] - m.pos[a * 3], dy = m.pos[b * 3 + 1] - m.pos[a * 3 + 1], dz = m.pos[b * 3 + 2] - m.pos[a * 3 + 2];
      const w = (dx * dx + dy * dy + dz * dz) * 40;
      for (const v of [a, b]) {
        addPlane(quad, v * 10, 1, 0, 0, -m.pos[v * 3], w);
        addPlane(quad, v * 10, 0, 1, 0, -m.pos[v * 3 + 1], w);
        addPlane(quad, v * 10, 0, 0, 1, -m.pos[v * 3 + 2], w);
      }
    });
  };
  for (let pass = 0; pass < 40 && alive > target; pass++) {
    accumulate();
    const edges: { k: number; to: number; from: number; cost: number }[] = [];
    edgeCount.forEach((_, k) => {
      const a = Math.floor(k / n), b = k % n;
      if (m.part[a] !== m.part[b]) return;
      const ea = errorAt(quad, a * 10, b * 10, m.pos[a * 3], m.pos[a * 3 + 1], m.pos[a * 3 + 2]);
      const eb = errorAt(quad, a * 10, b * 10, m.pos[b * 3], m.pos[b * 3 + 1], m.pos[b * 3 + 2]);
      edges.push(ea < eb ? { k, to: a, from: b, cost: ea } : { k, to: b, from: a, cost: eb });
    });
    edges.sort((p, q) => p.cost - q.cost);
    const touched = new Uint8Array(n);
    const quota = Math.max(1, Math.min(Math.ceil((alive - target) / 3), Math.ceil(edges.length * 0.06)));
    let done = 0;
    for (const e of edges) {
      if (done >= quota) break;
      if (touched[e.to] || touched[e.from]) continue;
      touched[e.to] = 1; touched[e.from] = 1;
      parent[e.from] = e.to;
      done += 1;
    }
    if (!done) break;
    alive = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = find(tris[t]), b = find(tris[t + 1]), c = find(tris[t + 2]);
      if (a !== b && b !== c && a !== c) alive += 1;
    }
  }
  // What's left, on the first copy of each surviving vertex.
  const newAt = new Int32Array(n).fill(-1);
  const keep: number[] = [];
  const index: number[] = [];
  const out = (original: number) => {
    const r = find(root[original]);
    if (newAt[r] < 0) { newAt[r] = keep.length; keep.push(r); }
    return newAt[r];
  };
  for (let t = 0; t < m.index.length; t += 3) {
    const a = out(m.index[t]), b = out(m.index[t + 1]), c = out(m.index[t + 2]);
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  const pick = <T extends Float32Array | Uint8Array>(src: T, size: number, dst: T) => {
    keep.forEach((i, at) => {
      for (let k = 0; k < size; k++) dst[at * size + k] = src[i * size + k];
    });
    return dst;
  };
  const c = keep.length;
  return {
    pos: pick(m.pos, 3, new Float32Array(c * 3)), uv: pick(m.uv, 2, new Float32Array(c * 2)),
    bones: pick(m.bones, 4, new Uint8Array(c * 4)), weights: pick(m.weights, 4, new Float32Array(c * 4)),
    part: pick(m.part, 1, new Float32Array(c)), index: new Uint32Array(index),
  };
}

/** The bone palettes of every clip, row by row (a 3×4 matrix = 3 texels). */
/** `turns`: degrees to turn a whole clip about the vertical, round the hips —
 * for a take whose body faces another way than every other clip's (a blend
 * between two opposite bodies squashes the model flat). */
/** Turns `bone` by the world rotation `r` (about its own joint). */
function turnWorld(bone: THREE.Object3D, r: THREE.Quaternion) {
  const wq = bone.getWorldQuaternion(new THREE.Quaternion());
  const pq = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  bone.quaternion.copy(pq.invert().multiply(r).multiply(wq));
  bone.updateMatrixWorld(true);
}

/** Two-bone IK: the arm (shoulder `a`, elbow `b`, wrist `c`) bent and swung so the wrist is at `t`,
 * the elbow bending the way it already bends. */
function reach(a: THREE.Object3D, b: THREE.Object3D, c: THREE.Object3D, t: THREE.Vector3) {
  const S = a.getWorldPosition(new THREE.Vector3()), E = b.getWorldPosition(new THREE.Vector3()), W = c.getWorldPosition(new THREE.Vector3());
  const la = E.distanceTo(S), lb = W.distanceTo(E);
  const d = Math.min(t.distanceTo(S), la + lb - 1e-3);
  // The elbow: opened or closed till shoulder to wrist is `d`.
  const axis = new THREE.Vector3().subVectors(E, S).cross(new THREE.Vector3().subVectors(W, E));
  if (axis.lengthSq() < 1e-10) axis.set(1, 0, 0); else axis.normalize();
  const cur = new THREE.Vector3().subVectors(S, E).angleTo(new THREE.Vector3().subVectors(W, E));
  const want = Math.acos(Math.max(-1, Math.min(1, (la * la + lb * lb - d * d) / (2 * la * lb))));
  turnWorld(b, new THREE.Quaternion().setFromAxisAngle(axis, cur - want));
  // The shoulder: the whole arm swung so the wrist points at the target.
  const W2 = c.getWorldPosition(new THREE.Vector3());
  const from = W2.sub(S).normalize(), to = new THREE.Vector3().subVectors(t, S).normalize();
  turnWorld(a, new THREE.Quaternion().setFromUnitVectors(from, to));
}

/** Clips where both hands hold one thing (the bat): each frame both wrists brought together on it,
 * a grip apart, where they meet — retargeted onto other shoulders they drift apart and the arms kink. */
/** How far out the gripping hands go: this share of the arm's length from the shoulder. */
const REACH = 0.86;
function gripper(byName: Map<string, THREE.Bone>, gap: number) {
  const find = (re: RegExp) => [...byName.values()].find((b) => re.test(b.name));
  const arm = (side: string) => [find(new RegExp(`${side}Arm$`)), find(new RegExp(`${side}ForeArm$`)), find(new RegExp(`${side}Hand$`))];
  const [la, lb, lc] = arm("Left"), [ra, rb, rc] = arm("Right");
  if (!la || !lb || !lc || !ra || !rb || !rc) return null;
  return () => {
    const L = lc.getWorldPosition(new THREE.Vector3()), R = rc.getWorldPosition(new THREE.Vector3());
    const mid = L.clone().add(R).multiplyScalar(0.5), dir = L.clone().sub(R);
    if (dir.lengthSq() < 1e-8) return;
    // Out in front, not in at the chest: the hands met where they were would fold both elbows out
    // like a penguin's wings — the meeting point goes out till each arm is near straight, as a
    // batter's arms are through the swing.
    const SL = la.getWorldPosition(new THREE.Vector3()), SR = ra.getWorldPosition(new THREE.Vector3());
    const chest = SL.clone().add(SR).multiplyScalar(0.5), half = SL.distanceTo(SR) / 2;
    const len = lb.getWorldPosition(new THREE.Vector3()).distanceTo(SL) + lc.getWorldPosition(new THREE.Vector3()).distanceTo(lb.getWorldPosition(new THREE.Vector3()));
    const out = Math.sqrt(Math.max(0, (len * REACH) ** 2 - half * half));
    const off = mid.clone().sub(chest);
    if (off.length() < out && off.lengthSq() > 1e-8) mid.copy(chest).add(off.setLength(out));
    dir.normalize().multiplyScalar(gap / 2);
    reach(la, lb, lc, mid.clone().add(dir));
    reach(ra, rb, rc, mid.clone().sub(dir));
  };
}

/** A dribbler's head (degrees): tipped `down` at the ball, nodding `bob` up and down with each
 * step (two a clip loop) and swaying `sway` side to side once a loop — never stiff, never up. */
export type Nod = { down: number; bob: number; sway: number };
function nodder(byName: Map<string, THREE.Bone>, nod: Nod) {
  const neck = [...byName.values()].find((b) => /Neck$/.test(b.name)), head = [...byName.values()].find((b) => /Head$/.test(b.name));
  if (!neck || !head) return null;
  const q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  return (u: number) => {
    const pitch = ((nod.down + nod.bob * Math.sin(u * Math.PI * 4)) * Math.PI) / 180;
    const yaw = ((nod.sway * Math.sin(u * Math.PI * 2)) * Math.PI) / 180;
    // Two fifths from the neck, the rest from the head.
    turnWorld(neck, q.setFromAxisAngle(X, pitch * 0.4));
    turnWorld(head, q.setFromAxisAngle(X, pitch * 0.6).multiply(new THREE.Quaternion().setFromAxisAngle(Y, yaw)));
  };
}

/** `space`: a model on its own skeleton (the footballer's bones, turned as his, its joints moved to
 * its own body — the hippo's shoulders): baked on that skeleton for vertices in the footballer's
 * bind space (`mergeModel` onto him) — this maps them to the world (his bone's world × its inverse bind). */
export function bakeClips(gltf: GLTF, clips: Record<string, THREE.AnimationClip>, boneNames: string[], touches: Record<string, Touch[]> = {}, turns: Record<string, number> = {}, postures: Record<string, Posture> = {}, grips: Record<string, number> = {}, nods: Record<string, Nod> = {}, space?: THREE.Matrix4): Baked {
  const model = cloneSkinned(gltf.scene);
  model.updateMatrixWorld(true);
  const mixer = new THREE.AnimationMixer(model);
  const byName = new Map<string, THREE.Bone>();
  let mesh: THREE.SkinnedMesh | null = null;
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) byName.set(o.name, o as THREE.Bone);
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh ??= o as THREE.SkinnedMesh;
  });
  const bones = boneNames.map((n) => byName.get(n)!);
  // Straight from the file: skeleton.pose() would rewrite the bones' local
  // scale, and the clips, which key only rotations and positions, keep it.
  const skeleton = (mesh as unknown as THREE.SkinnedMesh).skeleton;
  const restInv = space
    ? boneNames.map((n) => byName.get(n)!.matrixWorld.clone().invert().multiply(space))
    : boneNames.map((n) => skeleton.boneInverses[skeleton.bones.findIndex((b) => b.name === n)]);

  const hips = [...byName.values()].find((b) => /Hips$/.test(b.name));
  const wq = new THREE.Quaternion(), tq = new THREE.Quaternion();
  const rows: Baked["rows"] = {};
  let height = 0;
  for (const [name, clip] of Object.entries(clips)) {
    const count = Math.max(2, Math.ceil(clip.duration * BAKE_FPS) + 1);
    rows[name] = { first: height, count, duration: clip.duration };
    height += count;
  }
  const frame = bones.length * 3;
  const columns = Math.floor(ATLAS_WIDTH / frame);
  const width = columns * frame;
  const lines = Math.ceil(height / columns);
  const data = new Float32Array(width * lines * 4);
  const m = new THREE.Matrix4();
  for (const [name, clip] of Object.entries(clips)) {
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const { first, count } = rows[name];
    // Each foot's touch found on the clip as it is, then all applied frame by frame.
    const touch = (touches[name] ?? []).map((t) => toucher(model, byName, mixer, clip, t)).filter((t) => t !== null);
    if (touch[0]) rows[name].contact = touch[0].contact;
    if (touch[1]) rows[name].contact2 = touch[1].contact;
    const stance = postures[name] ? poser(byName, postures[name]) : null;
    const grip = grips[name] ? gripper(byName, grips[name]) : null;
    const nodding = nods[name] ? nodder(byName, nods[name]) : null;
    // How far to sink him: the mean rise over the frames with a foot planted.
    let sink = 0;
    if (stance) {
      let sum = 0, n = 0;
      for (let r = 0; r < count; r++) {
        mixer.setTime(Math.min(clip.duration - 1e-4, r / BAKE_FPS));
        model.updateMatrixWorld(true);
        const m = stance(null);
        if (m.planted) { sum += m.rose; n += 1; }
      }
      sink = n ? sum / n : 0;
    }
    for (let r = 0; r < count; r++) {
      mixer.setTime(Math.min(clip.duration - 1e-4, r / BAKE_FPS));
      model.updateMatrixWorld(true);
      if (turns[name] && hips) {
        hips.getWorldQuaternion(wq);
        hips.quaternion.multiply(tq.setFromAxisAngle(UP.clone().applyQuaternion(wq.invert()), (turns[name] * Math.PI) / 180));
        hips.updateMatrixWorld(true);
      }
      stance?.(sink);
      grip?.();
      nodding?.(r / Math.max(1, count - 1));
      for (const t of touch) t.apply(r / BAKE_FPS);
      const row = first + r;
      let at = (Math.floor(row / columns) * width + (row % columns) * frame) * 4;
      for (let b = 0; b < bones.length; b++) {
        m.multiplyMatrices(bones[b].matrixWorld, restInv[b]);
        const e = m.elements;
        for (let row = 0; row < 3; row++) {
          data[at++] = e[row]; data[at++] = e[row + 4]; data[at++] = e[row + 8]; data[at++] = e[row + 12];
        }
      }
    }
    action.stop();
  }
  const texture = new THREE.DataTexture(data, width, lines, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  const bind = new Float32Array(bones.length * 3);
  const inv = new THREE.Matrix4();
  restInv.forEach((r, b) => {
    const e = inv.copy(r).invert().elements;
    bind[b * 3] = e[12]; bind[b * 3 + 1] = e[13]; bind[b * 3 + 2] = e[14];
  });
  return { texture, rows, height, columns, bones: boneNames, bind };
}

/** Lays `p` over the pose the mixer has just set (world axes: his own left and forward). */
function poser(byName: Map<string, THREE.Bone>, p: Posture) {
  const find = (part: string) => [...byName.values()].find((b) => new RegExp(`${part}$`).test(b.name));
  const hips = find("Hips"), spine = [find("Spine"), find("Spine1"), find("Spine2")], neck = find("Neck"), head = find("Head");
  const legs = (["Left", "Right"] as const).map((s) => ({ thigh: find(`${s}UpLeg`), shin: find(`${s}Leg`), foot: find(`${s}Foot`), toe: find(`${s}ToeBase`) }));
  const arms = (["Left", "Right"] as const).map((s) => ({ arm: find(`${s}Arm`), fore: find(`${s}ForeArm`), out: s === "Left" ? 1 : -1 }));
  if (!hips || !hips.parent || legs.some((l) => !l.thigh || !l.shin || !l.foot)) return null;
  const up = new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), left = new THREE.Vector3(), fwd = new THREE.Vector3();
  const q = new THREE.Quaternion(), w = new THREE.Quaternion(), axis = new THREE.Vector3();
  const turn = (bone: THREE.Bone | undefined, world: THREE.Vector3, deg: number) => {
    if (!bone || !deg) return;
    bone.getWorldQuaternion(w);
    axis.copy(world).applyQuaternion(w.invert());
    bone.quaternion.multiply(q.setFromAxisAngle(axis, (deg * Math.PI) / 180));
    bone.updateMatrixWorld(true);
  };
  const low = () => Math.min(...legs.map((l) => (l.toe ?? l.foot)!.getWorldPosition(a).y));
  /** Lays the stance on and sinks the hips by `drop` (null: as far as this pose's lower foot rose);
   * returns how far it rose and whether a foot was on the ground before. */
  return (drop: number | null) => {
    legs[0].thigh!.getWorldPosition(a); legs[1].thigh!.getWorldPosition(b);
    left.subVectors(a, b).setY(0).normalize();
    fwd.crossVectors(left, up).normalize();
    const ground = low();
    // About his left: negative swings forward / bends the trunk down, positive back.
    for (const l of legs) {
      turn(l.thigh, left, -p.knees * 0.6);
      turn(l.shin, left, p.knees);
      turn(l.foot, left, -p.knees * 0.4);
    }
    for (const s of spine) turn(s, left, p.lean / spine.length);
    turn(neck, left, p.head * 0.4);
    turn(head, left, p.head * 0.6);
    for (const x of arms) {
      turn(x.arm, fwd, p.arms * x.out);
      turn(x.fore, left, -p.elbows);
    }
    // The hips sink, once for the whole loop: as far as a foot on the ground rose.
    const rose = low() - ground;
    hips.getWorldPosition(a);
    a.y -= drop ?? rose;
    hips.parent!.worldToLocal(a);
    hips.position.copy(a);
    hips.updateMatrixWorld(true);
    return { rose, planted: ground < 0.04 };
  };
}

/** Degrees of the push at its peak: the thigh up, the knee opened, the toe
 * down (laces) and turned in (the outside of the boot), and how long (s) on
 * each side of the contact it takes. */
const PUSH = { hip: 14, knee: 12, toe: 22, turn: 14, half: 0.14 };

function toucher(model: THREE.Object3D, byName: Map<string, THREE.Bone>, mixer: THREE.AnimationMixer, clip: THREE.AnimationClip, t: Touch) {
  const find = (part: string) => [...byName.values()].find((b) => new RegExp(`${part}$`).test(b.name));
  const side = t.foot, other = side === "Right" ? "Left" : "Right";
  const hips = find("Hips"), thigh = find(`${side}UpLeg`), shin = find(`${side}Leg`), foot = find(`${side}Foot`), otherThigh = find(`${other}UpLeg`);
  if (!hips || !thigh || !shin || !foot || !otherThigh) return null;
  const up = new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), left = new THREE.Vector3(), fwd = new THREE.Vector3();
  const frame = () => {
    // His own left and forward in this pose (the hips swing through a stride).
    const l = side === "Right" ? otherThigh : thigh, r = side === "Right" ? thigh : otherThigh;
    l.getWorldPosition(a); r.getWorldPosition(b);
    left.subVectors(a, b).setY(0).normalize();
    fwd.crossVectors(left, up).normalize();
  };
  // The contact: when the touching foot is furthest out in front of him.
  let contact = 0, best = -1e9;
  const steps = 90;
  for (let k = 0; k < steps; k++) {
    const time = (clip.duration * k) / steps;
    mixer.setTime(Math.min(clip.duration - 1e-4, time));
    model.updateMatrixWorld(true);
    frame();
    foot.getWorldPosition(a); hips.getWorldPosition(b);
    const ahead = a.sub(b).dot(fwd);
    if (ahead > best) { best = ahead; contact = time; }
  }
  const q = new THREE.Quaternion(), w = new THREE.Quaternion(), axis = new THREE.Vector3();
  /** Turns a bone by `deg` about a world axis, round its own joint. */
  const turn = (bone: THREE.Bone, world: THREE.Vector3, deg: number) => {
    bone.getWorldQuaternion(w);
    axis.copy(world).applyQuaternion(w.invert());
    bone.quaternion.multiply(q.setFromAxisAngle(axis, (deg * Math.PI) / 180));
    bone.updateMatrixWorld(true);
  };
  const toeIn = side === "Right" ? 1 : -1;
  return {
    contact,
    apply(time: number) {
      let d = Math.abs(time - contact);
      d = Math.min(d, clip.duration - d);
      if (d >= PUSH.half) return;
      const k = 0.5 * (1 + Math.cos((Math.PI * d) / PUSH.half)) * t.push;
      frame();
      // Rotating about his left: negative swings a limb forward, positive drops the toe.
      turn(thigh, left, -PUSH.hip * k);
      turn(shin, left, -PUSH.knee * k);
      turn(foot, left, PUSH.toe * k);
      turn(foot, up, PUSH.turn * k * toeIn);
    },
  };
}
