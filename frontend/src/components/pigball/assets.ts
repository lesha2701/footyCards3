/** Everything «Хрюкбол» downloads and prepares once, before the kick-off:
 * the footballers of «Ферги Тайм», made piglets (`pig.ts`). */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import { FOOTBALLER_URL, HIPS, MOVES_URL, inPlace, prepareFootballer, upAxis } from "@/components/career/goal3d/footballer";
import { ONE_ON_ONE_MOVES_URL, prepareMoves, type Moves } from "@/components/oneOnOne/moves";

import { bakeClips, mergeModel, simplify, type Baked, type Merged } from "./baked";
import { pigFit, pigify } from "./pig";
import type { Paces } from "./anim";

import matchMovesUrl from "@/assets/3d/match-moves.glb?url";
// A Mixamo walk (three.js's Xbot) put on the footballer's rig: tools/match-3d/retarget_walk.py.
import walkUrl from "@/assets/3d/walk.glb?url";
// Mixamo's Locomotion Pack and more of its clips, put on the footballer's rig:
// tools/match-3d/fbx_to_glb.py, then retarget_clips.py.
import locomotionUrl from "@/assets/3d/locomotion.glb?url";

export const MATCH_MOVES_URL = matchMovesUrl;
/** The light model everybody far from the camera wears. */
const FAR_TRIS = 3200;
/** The walk's own pace (m/s): its planted foot goes back under him this fast. */
const WALK_PACE = 1.5;
/** The locomotion pack's clips under the names the game plays them by. */
const LOCOMOTION: Record<string, string> = {
  left_strafe: "jog_strafe_l", right_strafe: "jog_strafe_r",
  left_strafe_walking: "walk_strafe_l", right_strafe_walking: "walk_strafe_r",
  run_to_stop: "run_to_stop", left_turn_90: "turn_l", right_turn_90: "turn_r",
  running_backward: "back_run", jog: "jog", running_turn_180: "run_turn_180", idle_to_sprint: "start_sprint",
  fall_flat: "fall_run", running_jump: "run_jump", look_behind_run: "run_look", running_right_turn: "run_turn_r",
};

export type MatchAssets = {
  near: Merged;
  far: Merged;
  baked: Baked;
  moves: Moves;
  paces: Paces;
  map: THREE.Texture | null;
  hairMap: THREE.Texture | null;
};

const breathe = () => new Promise((r) => setTimeout(r, 0));

let cache: Promise<MatchAssets> | null = null;

async function load(onProgress: (share: number) => void): Promise<MatchAssets> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const tick = <T,>(p: Promise<T>) => p.then((v) => { done += 1; onProgress((done / 6) * 0.8); return v; });
  const [gltf, base, oneOnOne, own, walk, loco] = await Promise.all([
    tick(loader.loadAsync(FOOTBALLER_URL)),
    tick(loader.loadAsync(MOVES_URL)),
    tick(loader.loadAsync(ONE_ON_ONE_MOVES_URL)),
    tick(loader.loadAsync(MATCH_MOVES_URL).catch((): GLTF | null => null)),
    tick(loader.loadAsync(walkUrl).catch((): GLTF | null => null)),
    tick(loader.loadAsync(locomotionUrl).catch((): GLTF | null => null)),
  ]);
  await breathe();
  const asset = prepareFootballer(gltf, base);
  const moves = prepareMoves(gltf, oneOnOne);
  const hips = gltf.animations.find((c) => c.name === "idle")?.tracks.find((tr) => HIPS.test(tr.name));
  const up = hips ? upAxis(hips) : 1;
  const clips: Record<string, THREE.AnimationClip> = { ...asset.clips, ...moves.clips };
  // The engine moves the keeper through his dive; the career's clips carry
  // him themselves, and would take him twice as far.
  for (const name of ["gk_dive_left", "gk_dive_right"]) {
    const raw = gltf.animations.concat(base.animations).find((c) => c.name === name);
    if (raw) clips[name] = inPlace(raw, up);
  }
  for (const clip of own?.animations ?? []) clips[clip.name] = inPlace(clip, up);
  for (const clip of walk?.animations ?? []) clips[clip.name] = inPlace(clip, up);
  for (const clip of loco?.animations ?? []) {
    const name = LOCOMOTION[clip.name];
    if (name) { const c = inPlace(clip, up); c.name = name; clips[name] = c; }
  }
  onProgress(0.85);
  await breathe();
  const { merged, boneNames } = mergeModel(gltf);
  const fit = pigFit(gltf, boneNames);
  const near = pigify(merged, fit);
  const far = pigify(simplify(merged, FAR_TRIS), fit);
  onProgress(0.92);
  await breathe();
  // The backward run was turned to travel forward: he'd face his own back.
  const baked = bakeClips(gltf, clips, boneNames, {}, { run_back: 180 });
  let map: THREE.Texture | null = null, hairMap: THREE.Texture | null = null;
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat?.map) return;
    if (/Hair/i.test(mesh.name)) hairMap ??= mat.map;
    else map ??= mat.map;
  });
  onProgress(1);
  return {
    near, far, baked, moves, map, hairMap,
    paces: {
      run: asset.timing.runSpeed, sprint: asset.timing.sprintSpeed, back: asset.timing.backSpeed, walk: WALK_PACE,
    },
  };
}

/** Once a session; a failed attempt can be retried. */
export function loadMatchAssets(onProgress: (share: number) => void): Promise<MatchAssets> {
  cache ??= load(onProgress).catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}
