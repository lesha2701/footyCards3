/** Everything «Хрюкбол» downloads and prepares once, before the kick-off:
 * the footballers of «Ферги Тайм», made piglets (`pig.ts`). */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import { FOOTBALLER_URL, HIPS, MOVES_URL, inPlace, prepareFootballer, upAxis } from "@/components/career/goal3d/footballer";
import { ONE_ON_ONE_MOVES_URL, prepareMoves, type Moves } from "@/components/oneOnOne/moves";

import { CLIP_CONTACT, CLIP_SPAN, bakeClips, mergeModel, simplify, type Baked, type Merged, type Nod, type Posture, type Touch } from "./baked";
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
// The bat swings (Mixamo «Baseball Hit» ×2 and «Hit On Legs», the same way): the batter's punch.
import pigballBatUrl from "@/assets/3d/pigball-bat.glb?url";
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
// The Meshy hippo: shoulders fitted to the skeleton's, his thick arms turned up and shortened
// about his own shoulders, the white kit told apart by its colour and cut by his own heights.
import footballerHippoUrl from "@/assets/3d/footballer-hippo.glb?url";
// The Meshy golden hen (3k triangles): the chicken that runs about the pitch.
import henUrl from "@/assets/3d/pigball-hen.glb?url";
// The AA Soccer Mega Animations Pack (activeanimation, Unity Asset Store, bought): real football
// mocap carried over to the footballer's rig by tools/match-3d/retarget_aa.py.
import aaMovesUrl from "@/assets/3d/aa-moves.glb?url";
import type { Breed } from "./squad";

export const MATCH_MOVES_URL = matchMovesUrl;
/** The batter's swing turned a quarter round: Mixamo's batter stands side-on to the pitcher, ours
 * swings at the man in front of him. */
const BAT_TURN = 90;
/** Both hands on the bat's handle, this far apart (m, the model's own size). */
const BAT_GRIP = 0.09;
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

/** A take that turns him round, kept facing the way it starts: his hips' turn about the vertical
 * is taken out frame by frame (the lean, the legs, the foot round the ball stay), as the engine
 * turns him itself — or he'd turn twice. */
function unturned(clip: THREE.AnimationClip, up: number): THREE.AnimationClip {
  const out = clip.clone();
  const track = out.tracks.find((tr) => /Hips\.quaternion$/.test(tr.name));
  if (!track) return out;
  const v = track.values, q = new THREE.Quaternion(), d = new THREE.Quaternion();
  const first = new THREE.Quaternion(v[0], v[1], v[2], v[3]).invert();
  for (let o = 0; o < v.length; o += 4) {
    q.set(v[o], v[o + 1], v[o + 2], v[o + 3]);
    // The turn since the first frame (in the parent's frame), its part about the vertical undone.
    d.copy(q).multiply(first);
    const t = [0, 0, 0];
    t[up] = [d.x, d.y, d.z][up];
    d.set(t[0], t[1], t[2], d.w).normalize().invert();
    q.premultiply(d);
    v[o] = q.x; v[o + 1] = q.y; v[o + 2] = q.z; v[o + 3] = q.w;
  }
  return out;
}

/** A take mirrored left for right (his left foot does what his right did): the rig is symmetric,
 * so a bone's turn is its twin's with the sideways axis flipped. */
function mirrored(clip: THREE.AnimationClip): THREE.AnimationClip {
  const out = clip.clone();
  for (const tr of out.tracks) {
    const dot = tr.name.lastIndexOf(".");
    const bone = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    tr.name = (bone.includes("Left") ? bone.replace("Left", "Right") : bone.replace("Right", "Left")) + "." + prop;
    const v = tr.values;
    if (prop === "quaternion") for (let o = 0; o < v.length; o += 4) { v[o + 1] = -v[o + 1]; v[o + 2] = -v[o + 2]; }
    else if (prop === "position") for (let o = 0; o < v.length; o += 3) v[o] = -v[o];
  }
  return out;
}

/** The AA pack's takes under the game's names (`?aa=0` on the dev stand: the old clips, to compare). */
const AA_CLIPS: Record<string, string> = {
  Player_DribbleF_R: "dribble_walk", Player_RunF_RF: "run", Player_Idle: "idle", Player_CIdle_R: "offensive_idle",
  Player_CMoveL: "jockey_l", Player_CMoveR: "jockey_r", Player_GShoot_R: "shot_r", Player_GPass_P1_R: "pass_r",
  Player_FPass_P1_R: "chip_r", Player_ChestStop: "chest_trap", Player_Celebration_01: "celebrate", Player_Emo_Sad01: "dejected",
  Goal_Idel: "gk_idle", Goal_Move_L: "gk_sidestep_l", Goal_Move_R: "gk_sidestep_r",
  Player_FShoot_R: "volley_r", Player_SShoot: "scissor", Player_Tackle_R: "tackle_r",
  Player_SlideTackle_R: "slide_tackle_r", Player_SlideTackle_L: "slide_tackle_l", Player_LossBalance_B: "stumble_backwards",
  Goal_HitBall_L_Succ: "gk_dive_left", Goal_HitBall_R_Succ: "gk_dive_right", Goal_Ball_ThrowBall: "gk_throw",
  Player_Celebration_02: "celebrate_2", Player_Celebration_05: "celebrate_3", Player_Emo_Cheer01: "celebrate_4",
  Player_DribbleF_L: "dribble_walk_l", Player_JogF_RF: "jog",
  // The keeper: catches by the ball's height and side, the ball held to his chest, punted.
  Goal_CatchBall_F_Succ: "gk_catch", Goal_CatchBall_LD_Succ: "gk_catch_low", Goal_CatchBall_UP_Succ: "gk_catch_high",
  Goal_CatchBall_L_Succ: "gk_catch_l", Goal_CatchBall_R_Succ: "gk_catch_r", Goal_Ball_Idle: "gk_hold",
  Goal_Ball_KickWithHand: "gk_punt", Goal_HoldBall_GetUp_LD: "gk_up_ball_l", Goal_HoldBall_GetUp_RD: "gk_up_ball_r",
  // Caught in the dive (down with it in his arms), up again after one turned away, the low one
  // to his right, a punch straight on, running with it in his hands.
  Goal_HoldBall_LD: "gk_dive_hold_l", Goal_HoldBall_RD: "gk_dive_hold_r", Goal_GetUp_LD: "gk_getup_l", Goal_GetUp_RD: "gk_getup_r",
  Goal_CatchBall_RD_Succ: "gk_catch_low_r", Goal_HitBall_F_Succ: "gk_punch", Goal_Ball_Run_F_RF: "gk_run_ball",
};
/** The AA turns with the ball and touches on the run (`unturned`: the engine turns him itself). */
const AA_TURNS: Record<string, string> = {
  Player_DTurnJogL_R: "dturn_l_r", Player_DTurnJogL_L: "dturn_l_l", Player_DTurnJogR_R: "dturn_r_r", Player_DTurnJogR_L: "dturn_r_l",
  Player_AdjustJog_FarL01: "adjust_far_l", Player_AdjustJog_FarR01: "adjust_far_r",
  Player_AdjustJog_CloseL01: "adjust_close_l", Player_AdjustJog_CloseR01: "adjust_close_r",
  Player_DTurnJogB_R: "dturn_b_r", Player_DTurnJogB_L: "dturn_b_l",
  Player_DSpeedUp_R: "dspeed_r", Player_DSpeedUp_L: "dspeed_l",
};
/** Where those touches meet the ball (s), measured on the retargeted clips. */
const AA_TURN_CONTACT: Record<string, number> = {
  dturn_l_r: 0.22, dturn_r_l: 0.22, dturn_l_l: 0.35, dturn_r_r: 0.35, adjust_far_l: 0.23, adjust_far_r: 0.23,
  adjust_close_l: 0.37, adjust_close_r: 0.37, dturn_b_r: 0.23, dturn_b_l: 0.23, dspeed_r: 0.2, dspeed_l: 0.2,
};
/** Clips made of two AA takes back to back (they meet in the same pose): down flat, then up. */
const AA_JOINED: Record<string, [string, string]> = { trip: ["Player_FallDownF", "Player_GetUp_FDown"] };
/** Where the AA strikes meet the ball (s), measured on the retargeted clips. */
const AA_CONTACT: Record<string, number> = { shot_r: 0.2, pass_r: 0.27, chip_r: 0.27, volley_r: 0.43, scissor: 0.73, gk_throw: 1.9, gk_punt: 1.95 };
/** The slides' plant to on his feet, the dives' take-off to the landing (s), measured on the hips. */
const AA_SPAN: Record<string, [number, number]> = {
  slide_tackle_r: [0.35, 2.3], slide_tackle_l: [0.35, 2.3], gk_dive_left: [0.45, 1.3], gk_dive_right: [0.45, 1.3],
};
/** The AA run's own pace (m/s): its planted foot goes back under him this fast. */
const AA_RUN_PACE = 4.33;

/** The carrying loops and the clips they're made of; how hard the foot swings through the ball. */
const CARRY: [string, string][] = [["carry_run", "run"], ["carry_sprint", "sprint"]];
/** Both feet play it, a step each (his right a touch firmer): close control, not a kick and chase. */
const CARRY_TOUCH: Record<string, Touch[]> = {
  carry_run: [{ foot: "Right", push: 0.8 }, { foot: "Left", push: 0.65 }],
  // The dribble and the run with it: his right foot plays it, the left only carries him.
  dribble_run: [{ foot: "Right", push: 0.6 }],
  dribble_walk: [{ foot: "Right", push: 0.4 }],
  carry_sprint: [{ foot: "Right", push: 0.9 }],
};

/** The AA takes play the ball themselves: only a light push on the contact. */
const AA_TOUCH: Record<string, Touch[]> = {
  dribble_walk: [{ foot: "Right", push: 0.25 }],
  dribble_run: [{ foot: "Right", push: 0.6 }],
  dribble_walk_l: [{ foot: "Left", push: 0.25 }],
  dribble_run_l: [{ foot: "Left", push: 0.6 }],
  carry_sprint: [{ foot: "Right", push: 0.9 }],
};

/** The close-control dribble, made of the run: shorter, quicker steps (every leg and arm swing
 * pulled in towards its middle pose), knees bent, the trunk and head over the ball, arms out. */
const DRIBBLE_SWING = 0.7;
const DRIBBLE_WALK_SWING = 0.75;
/** With the ball at his feet his eyes go down to it and his head moves with his stride (the AA
 * run and jog carry it high and still — a runner's head, not a dribbler's). */
const RUN_NOD: Nod = { down: 20, bob: 4, sway: 3 }, SPRINT_NOD: Nod = { down: 12, bob: 5, sway: 2 }, WALK_NOD: Nod = { down: 0, bob: 4, sway: 3 };
const DRIBBLE_NODS: Record<string, Nod> = {
  dribble_run: RUN_NOD, dribble_run_l: RUN_NOD, carry_sprint: SPRINT_NOD, carry_sprint_l: SPRINT_NOD,
  dribble_walk: WALK_NOD, dribble_walk_l: WALK_NOD,
  // The strides between touches (in space): the same head, or it would jump up and down.
  jog_free: RUN_NOD, jog_free_l: RUN_NOD, carry_free: SPRINT_NOD, carry_free_l: SPRINT_NOD,
};
const DRIBBLE_POSTURE: Posture = { lean: 11, head: 13, knees: 16, arms: 14, elbows: 12 };
const SWING = /(UpLeg|Leg|Foot|ToeBase|Arm|ForeArm)$/;

/** `b` played straight after `a`, as one clip (tracks both share; `a`'s others hold their last key). */
function joined(a: THREE.AnimationClip, b: THREE.AnimationClip): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const ta of a.tracks) {
    const tb = b.tracks.find((t) => t.name === ta.name);
    if (!tb) { tracks.push(ta); continue; }
    const times = Array.from(ta.times).concat(Array.from(tb.times, (t) => t + a.duration + 1 / 30));
    const values = Array.from(ta.values).concat(Array.from(tb.values));
    const Track = ta.constructor as new (name: string, times: number[], values: number[]) => THREE.KeyframeTrack;
    tracks.push(new Track(ta.name, times, values));
  }
  return new THREE.AnimationClip(a.name, a.duration + 1 / 30 + b.duration, tracks);
}

/** `clip` with each limb's swing scaled by `k` about its mean pose. */
function narrower(clip: THREE.AnimationClip, k: number): THREE.AnimationClip {
  const tracks = clip.tracks.map((tr) => {
    if (!(tr instanceof THREE.QuaternionKeyframeTrack) || !SWING.test(tr.name.split(".")[0])) return tr;
    const v = tr.values, n = v.length / 4;
    const mean = new THREE.Quaternion(0, 0, 0, 0), q = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      const s = i && q.dot(new THREE.Quaternion().fromArray(v, 0)) < 0 ? -1 : 1;
      mean.set(mean.x + q.x * s, mean.y + q.y * s, mean.z + q.z * s, mean.w + q.w * s);
    }
    mean.normalize();
    const out = new Float32Array(v.length);
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      new THREE.Quaternion().copy(mean).slerp(q, k).toArray(out, i * 4);
    }
    return new THREE.QuaternionKeyframeTrack(tr.name, Array.from(tr.times), Array.from(out));
  });
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** `scale`: drawn this size, so that he stands as tall as the footballer. */
/** `baked`: the clips baked on the model's own skeleton (its joints moved to its body), else the footballer's. */
export type Players = { near: Merged; far: Merged; map: THREE.Texture | null; hairMap: THREE.Texture | null; hq: boolean; scale?: number; baked?: Baked };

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
  const tick = <T,>(p: Promise<T>) => p.then((v) => { done += 1; onProgress((done / 11) * 0.8); return v; });
  const [gltf, base, oneOnOne, own, walk, loco, mischief, hqGltf, henGltf, fridgeGltf, batGltf] = await Promise.all([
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
    tick(loader.loadAsync(pigballBatUrl).catch((): GLTF | null => null)),
  ]);
  const aa = import.meta.env.DEV && /[?&]aa=0/.test(location.search) ? null : await loader.loadAsync(aaMovesUrl).catch((): GLTF | null => null);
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
  for (const clip of batGltf?.animations ?? []) clips[clip.name] = inPlace(clip, up);
  for (const clip of loco?.animations ?? []) {
    const name = LOCOMOTION[clip.name];
    if (name) { const c = inPlace(clip, up); c.name = name; clips[name] = c; }
  }
  let runPace = asset.timing.runSpeed;
  if (aa) {
    for (const clip of aa.animations) {
      const name = AA_CLIPS[clip.name];
      if (!name) continue;
      const c = inPlace(clip, up);
      c.name = name;
      clips[name] = c;
    }
    for (const [name, [a, b]] of Object.entries(AA_JOINED)) {
      const one = aa.animations.find((c) => c.name === a), two = aa.animations.find((c) => c.name === b);
      if (!one || !two) continue;
      const c = joined(inPlace(one, up), inPlace(two, up));
      c.name = name;
      clips[name] = c;
    }
    for (const clip of aa.animations) {
      const name = AA_TURNS[clip.name];
      if (!name) continue;
      const c = unturned(inPlace(clip, up), up);
      c.name = name;
      clips[name] = c;
    }
    Object.assign(CLIP_CONTACT, AA_CONTACT, AA_TURN_CONTACT);
    Object.assign(CLIP_SPAN, AA_SPAN);
    runPace = AA_RUN_PACE;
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
  // Carrying loops: the run clips with his right foot pushing the ball once a cycle on its contact
  // frame (the engine's stride cycle plays them, so the foot meets the ball when the ball is there).
  for (const [carry, from] of CARRY) if (clips[from]) clips[carry] = clips[from];
  let postures: Record<string, Posture> = { dribble_run: DRIBBLE_POSTURE, dribble_walk: DRIBBLE_POSTURE };
  if (aa && clips.dribble_walk) {
    // The real dribble walking it; running and sprinting with it, the AA run (as in any match: a
    // runner's stride, not quick little dribbling steps) — his left foot's run mirrored. `run_free`:
    // the plain run (`run`, `run_l`): the same stride, no touch, for a footfall that goes by without one.
    // At a run (2.4–6 m/s, a top-flight dribbler's pace) it's the AA jog — arms low, the ball
    // kept close; only a sprint with it is the full run with the arms pumping.
    const mid = clips.jog ?? clips.run;
    if (mid) {
      clips.dribble_run = clips.jog_free = mid;
      clips.dribble_run_l = clips.jog_free_l = mirrored(mid);
    }
    if (clips.run) {
      clips.carry_sprint = clips.carry_free = clips.run;
      clips.run_l = mirrored(clips.run);
      clips.carry_free_l = clips.run_l;
    }
    postures = {};
  } else {
    if (clips.run) clips.dribble_run = narrower(clips.run, DRIBBLE_SWING);
    // Walking it: the jog drawn in further, the same stance.
    if (clips.jog) clips.dribble_walk = narrower(clips.jog, DRIBBLE_WALK_SWING);
  }
  const bakeOn = (g: GLTF, space?: THREE.Matrix4) => bakeClips(g, space ? ownClips(clips) : clips, boneNames, aa ? AA_TOUCH : CARRY_TOUCH, { run_back: 180, baseball_hit: BAT_TURN }, postures, { baseball_hit: BAT_GRIP }, DRIBBLE_NODS, space);
  const baked = bakeOn(gltf);
  let map: THREE.Texture | null = null, hairMap: THREE.Texture | null = null;
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat?.map) return;
    if (/Hair/i.test(mesh.name)) hairMap ??= mat.map;
    else map ??= mat.map;
  });
  onProgress(1);
  rig = { gltf, merged, bakeOn };
  return {
    near, far, people, breeds: {}, hen: henGltf?.scene ?? null, fridge: fridgeGltf?.scene ?? null, baked, moves, map, hairMap,
    paces: {
      run: runPace, sprint: asset.timing.sprintSpeed, back: asset.timing.backSpeed, walk: WALK_PACE,
    },
  };
}

/** Each Meshy player's file (pigs: the piglet; `?old=1` on the dev stand: the cartoon pig). */
const BREED_URLS: Partial<Record<Breed, string>> = {
  wolves: footballerWolfUrl, sharks: footballerSharkUrl, bees: footballerBeeUrl, girls: footballerBeachUrl,
  penaldo: footballerPenaldoUrl, blondes: footballerBlondeUrl, paras: footballerParaUrl, bears: footballerBearUrl, ninjas: footballerNinjaUrl, hippos: footballerHippoUrl,
  ...(import.meta.env.DEV && /[?&]old=1/.test(location.search) ? {} : { pigs: footballerPigletUrl }),
};

/** The footballer the Meshy players are put on (set once the base is loaded). */
let rig: { gltf: GLTF; merged: Merged; bakeOn: (g: GLTF, space?: THREE.Matrix4) => Baked } | null = null;

/** Breeds on a skeleton of their own (the footballer's bones, its arm joints at their shoulders). */
const OWN_RIG: Partial<Record<Breed, true>> = { hippos: true };

/** The clips for a skeleton of its own: its joints stay where it has them (no bone's position
 * keyed but the hips', which carries him). */
function ownClips(clips: Record<string, THREE.AnimationClip>): Record<string, THREE.AnimationClip> {
  const out: Record<string, THREE.AnimationClip> = {};
  for (const [name, c] of Object.entries(clips)) {
    const tracks = c.tracks.filter((t) => !t.name.endsWith(".position") || HIPS.test(t.name));
    out[name] = tracks.length === c.tracks.length ? c : new THREE.AnimationClip(c.name, c.duration, tracks);
  }
  return out;
}

/** The footballer's bind space in the world (his first skinned mesh's bone × its inverse bind). */
function bindSpace(g: GLTF): THREE.Matrix4 {
  let mesh: THREE.SkinnedMesh | null = null;
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh ??= o as THREE.SkinnedMesh; });
  const sk = (mesh as unknown as THREE.SkinnedMesh).skeleton;
  return sk.bones[0].matrixWorld.clone().multiply(sk.boneInverses[0]);
}

/** A Meshy model on the footballer's skeleton, with its own texture. */
/** Drawn at this scale, whatever its height: the hippo stays a head taller than the rest. */
const OWN_SCALE: Partial<Record<Breed, number>> = { hippos: 0.86 };

function meshy(g: GLTF | null, breed?: Breed): Players | null {
  if (!g || !rig) return null;
  const m = mergeModel(g, rig.gltf).merged;
  let tex: THREE.Texture | null = null;
  g.scene.traverse((o) => { tex ??= ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map ?? null; });
  // Taller than the footballer by more than a touch: drawn down to his height.
  const k = tallest(rig.merged) / tallest(m);
  const own = breed ? OWN_SCALE[breed] : undefined;
  const baked = breed && OWN_RIG[breed] ? rig.bakeOn(g, bindSpace(rig.gltf)) : undefined;
  return { near: m, far: simplify(m, FAR_TRIS), map: tex, hairMap: tex, hq: true, scale: own ?? (k < 0.92 ? k : 1), baked };
}

/** The Meshy players of these breeds, each file downloaded once and only when someone plays it
 * (a weak phone needn't hold all of them). */
async function loadBreeds(assets: MatchAssets, breeds: readonly Breed[]): Promise<void> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const wanted = [...new Set(breeds)].filter((b) => BREED_URLS[b] && !(b in assets.breeds));
  const files = await Promise.all(wanted.map((b) => loader.loadAsync(BREED_URLS[b]!).catch((): GLTF | null => null)));
  await breathe();
  wanted.forEach((b, i) => { assets.breeds[b] = meshy(files[i], b); });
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
