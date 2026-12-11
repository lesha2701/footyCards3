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
// The Meshy footballer put on the same skeleton (white kit, own texture): «Хрюкбол»'s
// «Футболисты». Built from the Meshy model by a Blender weight transfer off footballer.glb.
import footballerHqUrl from "@/assets/3d/footballer-hq.glb?url";
// «Хрюкбол»'s mischief (Mixamo, the same way as the locomotion): punches, the punched man's
// reaction and dizziness, a slip on a tomato, a trip, a stumble.
import pigballMovesUrl from "@/assets/3d/pigball-moves.glb?url";
// The Meshy wolf cub, put on the same skeleton the same way (fitted by the arms' height).
import footballerWolfUrl from "@/assets/3d/footballer-wolf.glb?url";
// The Meshy shark and piglet, the same way («Акулы»; the piglet takes the cartoon pig's place).
import footballerSharkUrl from "@/assets/3d/footballer-shark.glb?url";
import footballerPigletUrl from "@/assets/3d/footballer-piglet.glb?url";
// The Meshy bee (fitted by the arms, so tall with its big head: drawn smaller, `scale`).
import footballerBeeUrl from "@/assets/3d/footballer-bee.glb?url";
// The Meshy beach girl (white bikini, socks and boots: the kit takes the team's colours).
import footballerBeachUrl from "@/assets/3d/footballer-beach.glb?url";
// «Пеналду»: the owner's star footballer, the same way.
import footballerPenaldoUrl from "@/assets/3d/footballer-penaldo.glb?url";
// The Meshy blonde and the paratrooper, the same way.
import footballerBlondeUrl from "@/assets/3d/footballer-blonde.glb?url";
import footballerParaUrl from "@/assets/3d/footballer-para.glb?url";
// The Meshy polar bear (head on the head bone, arms pulled in) and his super's fridge (2.5k triangles, 1.7 m).
import footballerBearUrl from "@/assets/3d/footballer-bear.glb?url";
import fridgeUrl from "@/assets/3d/pigball-fridge.glb?url";
// «Пепел» the ninja: the footballer with the Meshy ninja's hood and mask on the head bone, arms in dark wraps.
import footballerNinjaUrl from "@/assets/3d/footballer-ninja.glb?url";
// The Meshy golden hen (3k triangles): the chicken that runs about the pitch.
import henUrl from "@/assets/3d/pigball-hen.glb?url";
import type { Breed } from "./squad";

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

/** `scale`: drawn this size, so that he stands as tall as the footballer. */
export type Players = { near: Merged; far: Merged; map: THREE.Texture | null; hairMap: THREE.Texture | null; hq: boolean; scale?: number };

export type MatchAssets = {
  near: Merged;
  far: Merged;
  /** The footballers as they are (no snout, ears, big head): «Хрюкбол» played by people. */
  people: Players;
  /** The Meshy players by breed, loaded only for the breeds on the pitch (`loadMatchAssets`):
   * null — the file didn't load (the footballers play; for pigs the cartoon pig). */
  breeds: Partial<Record<Breed, Players | null>>;
  /** The chicken (null: not loaded — the one of primitives runs). */
  hen: THREE.Object3D | null;
  /** «Холодильник» (the bear's super), or null if it didn't load. */
  fridge: THREE.Object3D | null;
  baked: Baked;
  moves: Moves;
  paces: Paces;
  map: THREE.Texture | null;
  hairMap: THREE.Texture | null;
};

/** A model's height at rest: its longest extent. */
function tallest(m: Merged): number {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < m.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
  }
  return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
}

const breathe = () => new Promise((r) => setTimeout(r, 0));

let cache: Promise<MatchAssets> | null = null;

async function load(onProgress: (share: number) => void): Promise<MatchAssets> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const tick = <T,>(p: Promise<T>) => p.then((v) => { done += 1; onProgress((done / 10) * 0.8); return v; });
  const [gltf, base, oneOnOne, own, walk, loco, mischief, hqGltf, henGltf, fridgeGltf] = await Promise.all([
    tick(loader.loadAsync(FOOTBALLER_URL)),
    tick(loader.loadAsync(MOVES_URL)),
    tick(loader.loadAsync(ONE_ON_ONE_MOVES_URL)),
    tick(loader.loadAsync(MATCH_MOVES_URL).catch((): GLTF | null => null)),
    tick(loader.loadAsync(walkUrl).catch((): GLTF | null => null)),
    tick(loader.loadAsync(locomotionUrl).catch((): GLTF | null => null)),
    // `?old=1` on the dev stand: the old footballer, to compare.
    tick(loader.loadAsync(pigballMovesUrl).catch((): GLTF | null => null)),
    tick(import.meta.env.DEV && /[?&]old=1/.test(location.search) ? Promise.resolve(null) : loader.loadAsync(footballerHqUrl).catch((): GLTF | null => null)),
    tick(loader.loadAsync(henUrl).catch((): GLTF | null => null)),
    tick(loader.loadAsync(fridgeUrl).catch((): GLTF | null => null)),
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
  for (const clip of mischief?.animations ?? []) clips[clip.name] = inPlace(clip, up);
  for (const clip of loco?.animations ?? []) {
    const name = LOCOMOTION[clip.name];
    if (name) { const c = inPlace(clip, up); c.name = name; clips[name] = c; }
  }
  onProgress(0.85);
  await breathe();
  const { merged, boneNames } = mergeModel(gltf);
  const fit = pigFit(gltf, boneNames);
  const near = pigify(merged, fit);
  const lightModel = simplify(merged, FAR_TRIS);
  const far = pigify(lightModel, fit);
  let people: MatchAssets["people"] = { near: merged, far: lightModel, map: null, hairMap: null, hq: false };
  if (hqGltf) {
    const hq = mergeModel(hqGltf, gltf).merged;
    let hqMap: THREE.Texture | null = null;
    hqGltf.scene.traverse((o) => { hqMap ??= ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map ?? null; });
    people = { near: hq, far: simplify(hq, FAR_TRIS), map: hqMap, hairMap: hqMap, hq: true };
  }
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
  rig = { gltf, merged };
  return {
    near, far, people, breeds: {}, hen: henGltf?.scene ?? null, fridge: fridgeGltf?.scene ?? null, baked, moves, map, hairMap,
    paces: {
      run: asset.timing.runSpeed, sprint: asset.timing.sprintSpeed, back: asset.timing.backSpeed, walk: WALK_PACE,
    },
  };
}

/** Each Meshy player's file (pigs: the piglet; `?old=1` on the dev stand: the cartoon pig). */
const BREED_URLS: Partial<Record<Breed, string>> = {
  wolves: footballerWolfUrl, sharks: footballerSharkUrl, bees: footballerBeeUrl, girls: footballerBeachUrl,
  penaldo: footballerPenaldoUrl, blondes: footballerBlondeUrl, paras: footballerParaUrl, bears: footballerBearUrl, ninjas: footballerNinjaUrl,
  ...(import.meta.env.DEV && /[?&]old=1/.test(location.search) ? {} : { pigs: footballerPigletUrl }),
};

/** The footballer the Meshy players are put on (set once the base is loaded). */
let rig: { gltf: GLTF; merged: Merged } | null = null;

/** A Meshy model on the footballer's skeleton, with its own texture. */
function meshy(g: GLTF | null): Players | null {
  if (!g || !rig) return null;
  const m = mergeModel(g, rig.gltf).merged;
  let tex: THREE.Texture | null = null;
  g.scene.traverse((o) => { tex ??= ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map ?? null; });
  // Taller than the footballer by more than a touch: drawn down to his height.
  const k = tallest(rig.merged) / tallest(m);
  return { near: m, far: simplify(m, FAR_TRIS), map: tex, hairMap: tex, hq: true, scale: k < 0.92 ? k : 1 };
}

/** The Meshy players of these breeds, each file downloaded once and only when someone plays it
 * (a weak phone needn't hold all of them). */
async function loadBreeds(assets: MatchAssets, breeds: readonly Breed[]): Promise<void> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const wanted = [...new Set(breeds)].filter((b) => BREED_URLS[b] && !(b in assets.breeds));
  const files = await Promise.all(wanted.map((b) => loader.loadAsync(BREED_URLS[b]!).catch((): GLTF | null => null)));
  await breathe();
  wanted.forEach((b, i) => { assets.breeds[b] = meshy(files[i]); });
}

/** Another mode's own Meshy footballer (a file put on the same skeleton), once the base is loaded. */
const extra = new Map<string, Promise<Players | null>>();
export function loadMeshyPlayers(url: string): Promise<Players | null> {
  let p = extra.get(url);
  if (!p) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    p = loader.loadAsync(url).then((g) => meshy(g), (): Players | null => null);
    extra.set(url, p);
  }
  return p;
}

/** Once a session (a failed attempt can be retried), then the players of these breeds. */
export function loadMatchAssets(onProgress: (share: number) => void, breeds: readonly Breed[] = []): Promise<MatchAssets> {
  cache ??= load(onProgress).catch((e) => {
    cache = null;
    throw e;
  });
  return cache.then(async (assets) => { await loadBreeds(assets, breeds); return assets; });
}
