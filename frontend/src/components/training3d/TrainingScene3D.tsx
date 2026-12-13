/** «Мой игрок»: the daily training in 3D on the club's training ground
 * (TrainingGround) with «Хрюкбол»'s footballer — the Meshy model on the
 * footballer's rig, drawn by its baked clips (runs with the ball, slides,
 * keeper saves) — and the free kick's goal and ball. The rules are
 * lib/training3d/drills.ts; this file is the state machine of three
 * attempts and the presentation. Input comes from the page through `input`. */
import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";

import { GoalFrame, Lights } from "@/components/freeKick3d/FreeKickScene3D";
import type { Quality } from "@/components/freeKick3d/Stadium";
import { ballGeometry } from "@/components/freeKick3d/textures";
import type { Strike } from "@/components/oneOnOne/moves";
import { loadMatchAssets, type MatchAssets } from "@/components/pigball/assets";
import type { Squad } from "@/components/pigball/squad";
import { aftermathAt, simulateAftermath, type Aftermath } from "@/lib/freeKick3d/aftermath";
import { netImpact } from "@/lib/freeKick3d/fx";
import { playFreeKickSfx } from "@/lib/freeKick3d/sfx";
import {
  BALL_RADIUS,
  sampleAt,
  simulateShot,
  KEEPER_LINE_Z,
  type ShotSetup,
  type ShotTrajectory,
  type SwipeInput,
} from "@/lib/freeKick3d/trajectory";
import { ballSkin } from "@/lib/gameGear";
import {
  ATTEMPTS,
  BALL_LEAD,
  DEFENDER_Z,
  TACKLE_FAR,
  TACKLE_NEAR,
  attackerAt,
  diveFromSwipe,
  dribbleAttempts,
  defenderX,
  emptyGoalSetup,
  keeperCover,
  oneOnOneSetup,
  PASS_MAX_SPEED,
  PASS_DECEL,
  PASS_MIN_SPEED,
  crossMeets,
  tackledBy,
  type Defender,
  DRIBBLE_ACCEL,
  DRIBBLE_LANE,
  crossAt,
  crossFrom,
  crossHits,
  gateCrossing,
  MANNEQUIN_SPREAD,
  throughPass,
  type Cross,
  type DribbleAttempt,
  type Through,
  stickToVelocity,
  dribbleShotAim,
  clampPassAim,
  type Gate,
  passAt,
  passAttempts,
  passGoal,
  ringHit,
  saveAttempts,
  saveMade,
  saveTrajectory,
  shotAttempts,
  passPlayed,
  tackleAttempts,
  tackleWindow,
  tackleWins,
  type Drill3D,
  type Finish,
} from "@/lib/training3d/drills";
import {
  defaultAim,
  freeKickAttempts,
  playedKick,
  previewPath,
  solveKick,
  sweetZone,
  crossingOf,
  curledWith,
  isLow,
  KEEPER_CLIPS,
  KEEPER_SIZE,
  techniqueOf,
  keeperBodyX,
  keeperBodyY,
  keeperPlan,
  type KeeperPlan,
  type Aim,
  type Foot,
  type FootPart,
  type KickStyle,
} from "@/lib/training3d/freeKick";

import { ME, OTHER, trainingSquad } from "./kit";
import { goalKickAttempts, goalKickFlight, goalKickLanding, landsInZone } from "@/lib/training3d/goalKick";

import { Mannequin } from "./Mannequin";
import { Poser } from "./poses";
import TrainingGround from "./TrainingGround";

/** A finished gesture: screen deltas in viewport heights (dy < 0 = up),
 * the free kick's swipe when it is one, and when the finger went down. */
export type Gesture = { dx: number; dy: number; durationMs: number; shot: SwipeInput | null; startedAt: number };
/** stick: the finger's drag from where it went down (viewport heights), null when it's up. */
export type Input3D = {
  stick: { dx: number; dy: number } | null;
  swipe: Gesture | null;
  /** The free kick: the crosshair, the strike and, once he strikes, the power. */
  fk?: { aim: Aim; style: KickStyle; foot: Foot; part: FootPart; fire: number | null };
  /** The slalom's buttons: a strike, a cross or a pass, with the power the
   * button was held for (0..1), fired where the stick points. */
  act?: { kind: Act; power: number } | null;
  /** The goal kick: the landing spot dragged and, once he kicks, the power. */
  gk?: { aim: { x: number; z: number }; fire: number | null };
  /** The mini-goal pass: the spot on the grass and, once he passes, the power. */
  pass?: { aim: { x: number; z: number }; fire: number | null };
  /** A slalom button held down (its power so far): the shot's ring on the goal. */
  charge?: { kind: Act; power: number } | null;
  /** The mini-goal pass: the finger on the screen (−1…1 both ways, y up),
   * put on the grass under it by the scene. */
  passPointer?: { x: number; y: number } | null;
};
export type Act = "shot" | "cross" | "pass";
/** What the page tells the player to do now. */
export type Prompt = "aim" | "drive" | "cross" | "through" | "freekick" | "goalkick" | "pass" | "tackle" | "save" | "watch";

type Props = {
  drill: Drill3D;
  /** The dribbling drill's one situation (all of its attempts). */
  situation?: Finish;
  seed: number;
  zonePct: number;
  input: MutableRefObject<Input3D>;
  ball?: string | null;
  onReady: () => void;
  onProgress?: (share: number) => void;
  /** The slalom's seconds left (null: no clock). */
  onClock?: (left: number | null) => void;
  onPrompt: (p: Prompt) => void;
  onResult: (hit: boolean, text: string) => void;
  /** A slalom gate passed outside the cones: the run goes on, less XP. */
  onGateMiss?: () => void;
  onFinish: () => void;
};

const LIME = "#c6e63a";
/** How long a result stays on before the next attempt (s). */
const RESULT_HOLD = 1.9;

export default function TrainingScene3D(props: Props) {
  const [quality, setQuality] = useState<Quality>("high");
  const [assets, setAssets] = useState<MatchAssets | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const progress = useRef(props.onProgress);
  progress.current = props.onProgress;
  useEffect(() => {
    let alive = true;
    loadMatchAssets((share) => progress.current?.(share))
      .then((a) => alive && setAssets(a))
      .catch((e: Error) => alive && setFailed(e));
    return () => {
      alive = false;
    };
  }, []);
  // A failed download goes to the page's error boundary.
  if (failed) throw failed;
  return (
    <Canvas
      // Phones are 3× screens: up to 2× is crisp without the cost of 3×.
      dpr={quality === "high" ? [1, 2] : 1}
      shadows={quality === "high"}
      gl={{ antialias: true, powerPreference: "high-performance", stencil: false }}
      camera={{ fov: 58, near: 0.1, far: 500, position: [0, 3, 30] }}
      style={{ touchAction: "none" }}
    >
      <PerformanceMonitor onDecline={() => setQuality("low")} />
      <fog attach="fog" args={["#d5e4ee", 120, 330]} />
      <Lights quality={quality} time="day" shadowSize={2048} />
      <Environment resolution={64} frames={1}>
        <Lightformer intensity={2.2} color="#cfe3ff" position={[0, 30, 0]} rotation-x={Math.PI / 2} scale={[80, 80, 1]} />
        <Lightformer intensity={3} color="#fff1d6" position={[-30, 34, 18]} scale={[20, 20, 1]} />
        <Lightformer intensity={1.2} position={[25, 10, 10]} rotation-y={-Math.PI / 2} scale={[30, 4, 1]} />
        <Lightformer intensity={0.8} color="#3f8a3a" position={[0, -5, 0]} rotation-x={Math.PI / 2} scale={[60, 60, 1]} />
      </Environment>
      <TrainingGround quality={quality} fullPitch={props.drill === "goalkick"} />
      {assets && <Drill {...props} assets={assets} quality={quality} />}
    </Canvas>
  );
}

// ---------------------------------------------------------------------------

type Phase = "intro" | "aim" | "run" | "kick" | "fly" | "done";
type Spot = { x: number; z: number; yaw: number };

/** One attempt's state (mutable, read by every frame). */
type St = {
  i: number;
  t: number;
  phase: Phase;
  since: number; // performance.now() when the current phase began
  hit: boolean | null;
  doneAt: number;
  finished: boolean;
  // shots (shot / the end of the dribble)
  traj: ShotTrajectory | null;
  after: Aftermath | null;
  launchAt: number;
  // dribble
  z: number;
  x: number;
  vx: number;
  vz: number;
  /** The slalom's finishes: the cross, the through pass (from where). */
  cross: Cross | null;
  through: { dir: { x: number; z: number }; speed: number; res: Through } | null;
  from: { x: number; z: number };
  /** The slalom: the gates (or the sleds) behind him, and what he played. */
  unlocked: boolean;
  act: Act | null;
  /** The shot's setup (the one-on-one keeper's). */
  shotSetup: ShotSetup | null;
  /** The cross's mate: where he was at the cross and where he meets it. */
  mateFrom: { x: number; z: number } | null;
  meet: { t: number; x: number; y: number; z: number; header: boolean } | null;
  /** Where his finish goes into the net. */
  finishTo: { x: number; y: number } | null;
  mateClip: string;
  /** Crossing / passing on the run: his velocity carried through the strike. */
  runOn: { vx: number; vz: number } | null;
  /** The ball at his foot when he pressed, then where he meets it. */
  strikeFrom: { x: number; z: number } | null;
  strikeAt: { x: number; z: number } | null;
  /** The free kick keeper: his plan once the ball is struck and what he
   * plays now. */
  keeper: KeeperPlan | null;
  /** His body off the grass (a leap for a high ball). */
  otherY: number;
  keeperClip: string;
  /** The camera's heading on the grass (unit): swipes are read in its frame. */
  camF: { x: number; z: number };
  gate: number;
  /** Gates he went past outside the cones (he runs on; each costs XP). */
  missed: number[];
  shown: number;
  lostAt: number | null;
  bounce: { x: number; z: number; vx: number; vz: number } | null;
  // pass
  pass: { dir: { x: number; z: number }; speed: number; goal: number; dist: number } | null;
  // tackle
  tackleAt: number | null;
  side: number;
  won: boolean | null;
  // save
  dive: { x: number; y: number } | null;
  diveAt: number | null;
  saved: boolean | null;
  // presentation
  ball: THREE.Vector3;
  prevBall: THREE.Vector3;
  me: Spot;
  other: Spot;
};

const fresh = (): St => ({
  i: 0, t: 0, phase: "intro", since: 0, hit: null, doneAt: 0, finished: false,
  traj: null, after: null, launchAt: 0,
  z: 0, x: 0, vx: 0, vz: 0, keeper: null, otherY: 0, keeperClip: "", cross: null, through: null, from: { x: 0, z: 0 }, unlocked: false, act: null, shotSetup: null, mateFrom: null, meet: null, finishTo: null, mateClip: "", runOn: null, strikeFrom: null, strikeAt: null, camF: { x: 0, z: -1 }, gate: 0, missed: [], shown: -1, lostAt: null, bounce: null,
  pass: null, tackleAt: null, side: 1, won: null, dive: null, diveAt: null, saved: null,
  ball: new THREE.Vector3(0, BALL_RADIUS, 20), prevBall: new THREE.Vector3(0, BALL_RADIUS, 20),
  me: { x: 0, z: 20, yaw: Math.PI }, other: { x: 0, z: 60, yaw: Math.PI },
});

/** Where each finish is aimed from the line (to face him that way). */
function finishAim(a: DribbleAttempt, b: { x: number; z: number }) {
  if (a.finish === "cross" && a.target) return a.target;
  if (a.finish === "through" && a.gap) return { x: a.gap.x, z: a.gap.zoneZ };
  return { x: b.x * 0.2, z: 0 };
}

/** Where a player stands so his striking toe meets the ball at the
 * contact, facing `yaw` (the model faces +z at yaw 0). */
function strikeSpot(toe: { x: number; z: number }, ball: { x: number; z: number }, yaw: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: ball.x - (toe.x * c + toe.z * s), z: ball.z - (-toe.x * s + toe.z * c) };
}
const yawTo = (dx: number, dz: number) => Math.atan2(dx, dz);
/** Dev: `?slow=0.2` plays the drill in slow motion (the lab's frame-by-frame look). */
const SLOW = (() => {
  const v = Number(new URLSearchParams(window.location.search).get("slow"));
  return v > 0 && v <= 1 ? v : 1;
})();
/** Dev: `?bot` drives the slalom by itself (the lab's live demo). */
const BOT = new URLSearchParams(window.location.search).has("bot");

/** The demo's driver: the speed it wants and, past the gates, the button. */
function botDrive(a: DribbleAttempt, s: { t: number; gate: number; ball: THREE.Vector3; unlocked: boolean }): { vx: number; vz: number; act: { kind: Act; power: number } | null } {
  const b = s.ball;
  const g = a.gates[s.gate];
  let tx = g ? g.x : a.finish === "cross" ? a.startX : b.x * 0.6;
  // Square to the gate first, then through its middle.
  if (g && b.z - g.z > 2.5 && Math.abs(g.x - b.x) > 0.4) tx = g.x;
  const tz = g ? (b.z - g.z > 2.5 ? g.z + 1.2 : g.z - 1.5) : a.finishZ - 1;
  // A sled ahead: wait off its rail until it has slid past the line.
  for (const d of a.defenders) {
    const ahead = b.z - d.z;
    if (ahead > 0 && ahead < 2.6) {
      const dx = defenderX(d, s.t) - b.x;
      const dxSoon = defenderX(d, s.t + 0.45) - b.x;
      if (Math.abs(dx) < 1.4 || Math.abs(dxSoon) < 1.4) return { vx: 0, vz: ahead < 1.4 ? 1.5 : 0, act: null };
    }
    if (ahead > 0 && ahead < 6) tx = b.x;
  }
  const dx = tx - b.x;
  const dz = tz - b.z;
  const n = Math.hypot(dx, dz) || 1;
  const v = a.defenders.length ? 4.6 : 5.6;
  if (!s.unlocked || b.z > a.finishZ + 1) return { vx: (dx / n) * v, vz: (dz / n) * v, act: null };
  const kind: Act = a.finish === "cross" ? "cross" : a.finish === "through" ? "pass" : "shot";
  let power = 0.5;
  if (a.ring) power = Math.pow(Math.max(0.05, (a.ring.y - 0.2) / 2.9), 1 / 1.4);
  if (a.finish === "cross" && a.target) power = (Math.hypot(a.target.x - b.x, a.target.z - b.z) - 6) / 18;
  if (a.finish === "through" && a.gap) {
    const need = Math.sqrt(2 * PASS_DECEL * (b.z - a.gap.zoneZ + 1.2));
    power = (need - PASS_MIN_SPEED) / (PASS_MAX_SPEED - PASS_MIN_SPEED);
  }
  return { vx: 0, vz: 0, act: { kind, power } };
}

/** The free kick keeper faces the ball's spot (he faces +z at yaw 0). */
const keeperFacing = (ball: { x: number; z: number }, x: number) =>
  Math.max(-0.6, Math.min(0.6, Math.atan2(ball.x - x, ball.z - KEEPER_LINE_Z)));
const smooth = (k: number) => {
  const u = Math.min(1, Math.max(0, k));
  return u * u * (3 - 2 * u);
};

function Drill({
  drill, situation, seed, zonePct, input, ball: ballCode, onReady, onPrompt, onResult, onGateMiss, onFinish, onClock, quality, assets,
}: Props & { quality: Quality; assets: MatchAssets }) {
  const moves = assets.moves;
  const pace = assets.paces.run;
  const squad = useMemo<Squad>(() => trainingSquad(assets), [assets]);
  useEffect(() => () => squad.dispose(), [squad]);
  // The free kick's keeper: a tall one, his own squad drawn bigger.
  const keeperSquad = useMemo<Squad | null>(() => (drill === "freekick" || drill === "dribble" ? trainingSquad(assets, KEEPER_SIZE) : null), [assets, drill]);
  useEffect(() => () => keeperSquad?.dispose(), [keeperSquad]);
  const poser = useMemo(() => new Poser(assets.baked, 2), [assets]);
  const withOther = drill === "tackle" || drill === "save" || drill === "freekick";

  const plans = useMemo(
    () => ({
      shot: shotAttempts(seed, zonePct),
      dribble: dribbleAttempts(seed, zonePct, situation),
      pass: passAttempts(seed, zonePct),
      tackle: tackleAttempts(seed, zonePct),
      save: saveAttempts(seed),
      freekick: freeKickAttempts(seed),
      goalkick: goalKickAttempts(seed, zonePct),
    }),
    [seed, zonePct, situation],
  );
  const saveTrajs = useMemo(() => plans.save.map(saveTrajectory), [plans]);

  const st = useRef<St>(fresh());
  const goal = useRef<{ ripple: { x: number; y: number; at: number } | null }>({ ripple: null });
  const clock = useRef(0);
  const reactAt = useRef<{ at: number; hit: boolean } | null>(null);
  // The first frame can come before the effect that sets up attempt 0.
  const started = useRef(false);
  const [attempt, setAttempt] = useState(0);
  // «Удар по мишеням»: the empty goal of the attempt (the crosshair's preview).
  const shotSetup = useMemo(() => emptyGoalSetup(plans.shot[attempt]?.ball ?? { x: 0, z: 17 }), [plans, attempt]);
  // The target's flash: the verdict of the attempt.
  const [flash, setFlash] = useState<{ hit: boolean | null }>({ hit: null });
  const cb = useRef({ onPrompt, onResult, onGateMiss, onFinish, onClock });
  cb.current = { onPrompt, onResult, onGateMiss, onFinish, onClock };

  const enter = (phase: Phase, prompt?: Prompt) => {
    const s = st.current;
    s.phase = phase;
    s.since = performance.now();
    if (prompt) cb.current.onPrompt(prompt);
  };

  const finishAttempt = (hit: boolean, text: string) => {
    const s = st.current;
    if (s.hit !== null) return;
    s.hit = hit;
    s.doneAt = s.t;
    s.phase = "done";
    setFlash({ hit });
    cb.current.onPrompt("watch");
    cb.current.onResult(hit, text);
  };

  /** His reaction a moment after the verdict. */
  const react = (hit: boolean, delay = 0.5) => {
    reactAt.current = { at: st.current.t + delay, hit };
  };

  const placeForStrike = (b: { x: number; z: number }, yaw: number, strike: Strike) => {
    const spot = strikeSpot(moves.strikes[strike].toe, b, yaw);
    st.current.me = { x: spot.x, z: spot.z, yaw };
  };

  /** Sets up attempt i. */
  const begin = (i: number) => {
    const s = st.current;
    const keep = { ball: s.ball, prevBall: s.prevBall };
    Object.assign(s, fresh(), keep, { i });
    input.current.swipe = null;
    input.current.act = null;
    goal.current.ripple = null;
    reactAt.current = null;
    setAttempt(i);
    setFlash({ hit: null });
    if (drill !== "dribble") cb.current.onClock?.(null);
    if (drill === "shot") {
      const a = plans.shot[i];
      s.ball.set(a.ball.x, BALL_RADIUS, a.ball.z);
      placeForStrike(a.ball, yawTo(-a.ball.x, -a.ball.z), "shot_r");
      poser.play(ME, "idle", { loop: true });
      // The crosshair starts in the middle of the goal: he moves it onto the ring.
      input.current.fk = { aim: { x: 0, y: 1.2 }, style: "drive", foot: "right", part: "inside", fire: null };
      enter("aim", "aim");
    } else if (drill === "dribble") {
      const a = plans.dribble[i];
      s.x = a.startX;
      s.z = a.startZ;
      s.me = { x: a.startX, z: a.startZ, yaw: Math.PI };
      s.ball.set(a.startX, BALL_RADIUS, a.startZ - 0.45);
      poser.play(ME, "idle", { loop: true });
      if (a.finish === "keeper") {
        s.other = { x: 0, z: KEEPER_LINE_Z, yaw: 0 };
        keeperPlays("gk_idle", { loop: true });
      }
      if (a.mate) {
        s.other = { x: a.mate.x, z: a.mate.z, yaw: yawTo(a.startX - a.mate.x, a.startZ - a.mate.z) };
        poser.play(OTHER, "idle", { loop: true });
      }
      s.t = -0.6;
      cb.current.onClock?.(a.seconds);
      enter("intro", "drive");
    } else if (drill === "pass") {
      const a = plans.pass[i];
      s.ball.set(a.from.x, BALL_RADIUS, a.from.z);
      placeForStrike(a.from, Math.PI, "pass_r");
      poser.play(ME, "idle", { loop: true });
      // The target starts straight ahead, between the goals.
      input.current.pass = { aim: { x: a.from.x, z: 12 }, fire: null };
      input.current.passPointer = null;
      enter("aim", "pass");
    } else if (drill === "tackle") {
      s.me = { x: 0, z: DEFENDER_Z, yaw: 0 };
      poser.play(ME, "jockey_r", { loop: true, rate: 0.7 });
      poser.play(OTHER, "run", { loop: true, rate: plans.tackle[i].speed / pace });
      s.t = -1;
      enter("intro", "tackle");
    } else if (drill === "goalkick") {
      const a = plans.goalkick[i];
      s.ball.set(a.ball.x, BALL_RADIUS, a.ball.z);
      s.from = { ...a.ball };
      input.current.gk = { aim: { x: a.zone.x, z: a.zone.z }, fire: null };
      placeForStrike(a.ball, yawTo(a.zone.x - a.ball.x, a.zone.z - a.ball.z), "power_r");
      poser.play(ME, "idle", { loop: true });
      // The mate in his zone, calling for it.
      s.other = { x: a.zone.x, z: a.zone.z, yaw: yawTo(a.ball.x - a.zone.x, a.ball.z - a.zone.z) };
      poser.play(OTHER, "idle", { loop: true });
      s.mateClip = "idle";
      enter("aim", "goalkick");
    } else if (drill === "freekick") {
      const setup = plans.freekick[i];
      const b = setup.ball;
      s.ball.set(b.x, BALL_RADIUS, b.z);
      s.from = { x: b.x, z: b.z };
      poser.play(ME, "idle", { loop: true });
      // Square to the ball, not to the pitch.
      s.other = { x: setup.keeper.x, z: KEEPER_LINE_Z, yaw: keeperFacing(setup.ball, setup.keeper.x) };
      // He sets his wall first, then waits on his toes.
      poser.play(OTHER, "gk_directing", { fade: 0.1 });
      s.keeperClip = "gk_directing";
      const aim0 = defaultAim(setup);
      // The strike and foot he picked carry over to the next spot.
      const prev = input.current.fk;
      const style0 = curledWith(prev?.style ?? "curl_l", prev?.foot ?? "right", prev?.part ?? "inside");
      input.current.fk = { aim: isLow(style0) ? { x: aim0.x, y: 0.3 } : aim0, style: style0, foot: prev?.foot ?? "right", part: prev?.part ?? "inside", fire: null };
      const tq = techniqueOf(input.current.fk.style, input.current.fk.foot);
      placeForStrike(b, yawTo(-b.x, -b.z) + tq.yaw, tq.clip);
      enter("aim", "freekick");
    } else {
      const a = plans.save[i];
      s.ball.set(a.ball.x, BALL_RADIUS, a.ball.z);
      s.me = { x: 0, z: 0.35, yaw: 0 };
      poser.play(ME, "gk_idle", { loop: true });
      const yaw = yawTo(-a.ball.x, -a.ball.z);
      const spot = strikeSpot(moves.strikes.shot_r.toe, a.ball, yaw);
      s.other = { x: spot.x, z: spot.z, yaw };
      poser.play(OTHER, "idle", { loop: true });
      s.t = -0.5;
      enter("aim", "save");
    }
    s.prevBall.copy(s.ball);
  };

  useEffect(() => {
    begin(0);
    started.current = true;
    onReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drill, squad]);

  /** A swipe made since the phase began (stale ones are dropped). */
  const take = (): Gesture | null => {
    const g = input.current.swipe;
    input.current.swipe = null;
    if (!g || g.startedAt < st.current.since) return null;
    return g;
  };

  /** The ball of a strike in flight (and after it), ft s after the contact. */
  const flightBall = (ft: number) => {
    const s = st.current;
    if (!s.traj || !s.after) return;
    const p = ft <= s.traj.end.t ? sampleAt(s.traj, ft).ball : aftermathAt(s.after, ft);
    s.ball.set(p.x, p.y, p.z);
  };

  const ripple = (traj: ShotTrajectory) => {
    const hit = netImpact(traj);
    if (traj.outcome === "goal" && hit) {
      goal.current.ripple = { ...hit, at: clock.current + 0.08 };
      playFreeKickSfx("net");
    }
  };

  /** The strike's flight to its verdict (shot and the dribble's finish). */
  const stepStrike = (judge: (traj: ShotTrajectory) => [boolean, string]) => {
    const s = st.current;
    if (s.phase === "kick" && s.t >= s.launchAt) {
      enter("fly");
      playFreeKickSfx("kick");
    }
    const ft = s.t - s.launchAt;
    if (ft >= 0) flightBall(ft);
    if (s.phase === "fly" && s.traj && ft >= s.traj.end.t) {
      ripple(s.traj);
      const [hit, text] = judge(s.traj);
      finishAttempt(hit, text);
      react(hit);
    }
  };

  /** The slalom failed: he pulls up, the ball rolls on. */
  const lose = (text: string) => {
    const s = st.current;
    s.lostAt = s.t;
    s.bounce = { x: s.ball.x, z: s.ball.z, vx: s.vx * 1.1, vz: s.vz * 1.1 };
    finishAttempt(false, text);
  };

  const matePlays = (name: string, opts: { loop?: boolean; rate?: number; fade?: number; at?: number } = {}) => {
    const s = st.current;
    if (s.mateClip === name) return;
    s.mateClip = name;
    poser.play(OTHER, name, opts);
  };

  /** The mate's run to his spot in the box, then on his toes there. */
  const stepMateRun = (to: { x: number; z: number }, dt: number) => {
    const s = st.current;
    const dx = to.x - s.other.x;
    const dz = to.z - s.other.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15) {
      const step = Math.min(d, 5.8 * dt);
      s.other = { x: s.other.x + (dx / d) * step, z: s.other.z + (dz / d) * step, yaw: yawTo(dx, dz) };
      matePlays("run", { loop: true, rate: 5.8 / pace, fade: 0.2 });
    } else {
      s.other = { ...s.other, yaw: yawTo(s.ball.x - s.other.x, s.ball.z - s.other.z) };
      matePlays("idle", { loop: true, fade: 0.3 });
    }
  };

  /** The cross to the mate: he reads it and attacks the ball — a header or
   * a volley into the far side of the net — or it goes past him. */
  const stepMateFinish = (a: DribbleAttempt, ft: number) => {
    const s = st.current;
    const c = s.cross!;
    const m = s.meet;
    const from = s.mateFrom!;
    if (!m) {
      const p = crossAt(s.from, c, ft);
      s.ball.set(p.x, p.y, p.z);
      // He chases it a little, then gives up.
      if (ft < c.flight) stepMateRun({ x: p.x, z: p.z }, 1 / 60);
      if (s.phase === "fly" && ft >= c.flight + 0.4) {
        finishAttempt(false, a.finish === "cross" ? "Мимо партнёра" : "Тут нужен удар");
        matePlays("dejected", { fade: 0.3 });
        react(false, 0.2);
      }
      return;
    }
    if (ft < m.t) {
      const p = crossAt(s.from, c, ft);
      s.ball.set(p.x, p.y, p.z);
      // To the meeting point by the contact, facing the ball.
      const k = Math.min(1, ft / m.t);
      const x = from.x + (m.x - from.x) * k;
      const z = from.z + (m.z - from.z) * k;
      s.other = { x, z, yaw: yawTo(p.x - x, p.z - z) };
      const lead = m.header ? moves.headerAt / 1.1 : moves.strikes.shot_r.contact / 1.2;
      if (ft >= m.t - lead) {
        if (m.header) matePlays("header", { rate: 1.1, fade: 0.08, at: Math.max(0, moves.headerAt - (m.t - ft) * 1.1) });
        else matePlays("shot_r", { rate: 1.2, fade: 0.08, at: Math.max(0, moves.strikes.shot_r.contact - (m.t - ft) * 1.2) });
      } else matePlays("run", { loop: true, rate: 1.1, fade: 0.2 });
      return;
    }
    // Off his head (or boot) into the net.
    const to = s.finishTo!;
    const u = Math.min(1, (ft - m.t) / 0.5);
    const z = m.z * (1 - u);
    s.ball.set(m.x + (to.x - m.x) * u, m.y + (to.y - m.y) * u + Math.sin(u * Math.PI) * 0.25, z);
    if (s.phase === "fly" && u >= 1) {
      goal.current.ripple = { x: to.x, y: to.y, at: clock.current };
      playFreeKickSfx("net");
      const ok = a.finish === "cross";
      finishAttempt(ok, ok ? (m.header ? "Навес — гол головой!" : "Навес — гол с лёта!") : "Тут нужен удар");
      matePlays("cheer_arms", { fade: 0.3 });
      react(ok, 0.2);
    }
  };

  /** A button pressed past the gates: the strike, cross or pass on the run,
   * where the stick points (or straight on), as hard as it was held. */
  /** With no stick: the corner the keeper leaves open, the ring, the middle. */
  const shotFallbackX = (a: DribbleAttempt) =>
    a.finish === "keeper" ? -(Math.sign(st.current.other.x) || 1) * 2.6 : a.ring ? a.ring.x : 0;

  const fire = (a: DribbleAttempt, kind: Act, power: number) => {
    const s = st.current;
    const stick = input.current.stick ? stickToVelocity(input.current.stick.dx, input.current.stick.dy) : null;
    const sl = stick ? Math.hypot(stick.vx, stick.vz) : 0;
    const b = { x: s.ball.x, z: s.ball.z };
    // No stick held: towards what the situation is about (the goal, the
    // circle, the gap).
    const to =
      a.finish === "keeper"
        ? { x: -(Math.sign(s.other.x) || 1) * 2.6, z: 0 } // the corner he leaves open
        : a.ring && kind === "shot"
          ? { x: a.ring.x, z: 0 }
          : finishAim(a, b);
    const tl = Math.hypot(to.x - b.x, to.z - b.z) || 1;
    const dir = sl > 0.1 ? { x: stick!.vx / sl, z: stick!.vz / sl } : { x: (to.x - b.x) / tl, z: (to.z - b.z) / tl };
    s.from = b;
    s.vx = 0;
    s.vz = 0;
    s.act = kind;
    cb.current.onClock?.(null);
    const p = Math.max(0, Math.min(1, power));
    if (kind === "shot") {
      // As in «1 на 1»: the stick's lean across, the hold how high — the
      // ring shown on the goal while the button was down.
      const aim = dribbleShotAim(input.current.stick, p, shotFallbackX(a));
      const setup = a.finish === "keeper" ? oneOnOneSetup(b, s.i) : emptyGoalSetup(b);
      s.shotSetup = setup;
      const kick = solveKick({ x: b.x, y: BALL_RADIUS, z: b.z }, aim, "drive", p);
      s.traj = simulateShot(setup, kick);
      s.after = simulateAftermath(setup, s.traj);
      if (a.finish === "keeper") s.keeper = keeperPlan(setup, s.traj);
      placeForStrike(b, yawTo(aim.x - b.x, -b.z), "shot_r");
      poser.play(ME, "shot_r", { fade: 0.1 });
      s.launchAt = s.t + moves.strikes.shot_r.contact;
    } else {
      // In his stride, as in a match: he doesn't stop — the swing blends out
      // of the run, the ball is struck where his feet carry it, and he runs
      // on after it.
      const speed = PASS_MIN_SPEED + (PASS_MAX_SPEED - PASS_MIN_SPEED) * p;
      const move = kind === "cross" ? "shot_r" : "pass_r";
      const v = { vx: s.vx, vz: s.vz };
      const T = moves.strikes[move].contact;
      const at = { x: b.x + v.vx * T * 0.85, z: b.z + v.vz * T * 0.85 };
      s.runOn = v;
      s.strikeFrom = b;
      s.strikeAt = at;
      s.from = at;
      // He opens his body to where it goes, never past square to his run.
      s.me = { ...s.me, yaw: yawTo(dir.x * 0.6 + (v.vx / (Math.hypot(v.vx, v.vz) || 1)) * 0.4, dir.z * 0.6 + (v.vz / (Math.hypot(v.vx, v.vz) || 1)) * 0.4) };
      poser.play(ME, move, { fade: 0.18, rate: 1.15 });
      s.launchAt = s.t + T / 1.15;
      if (kind === "cross") {
        s.cross = crossFrom(at, dir, speed);
        if (a.mate) {
          s.mateFrom = { x: s.other.x, z: s.other.z };
          s.meet = crossMeets(at, s.cross, s.mateFrom);
          // He puts it in the corner away from where he meets it.
          if (s.meet) s.finishTo = { x: (s.meet.x > 0 ? -1 : 1) * 2.4, y: s.meet.header ? 0.7 : 1.1 };
        }
      }
      else s.through = { dir, speed, res: a.gap ? throughPass(at, dir, speed, a.gap) : "wide" };
    }
    if (kind === "shot") {
      s.vx = 0;
      s.vz = 0;
    }
    enter("kick");
    cb.current.onPrompt("watch");
  };

  const stepDribble = (dt: number) => {
    const s = st.current;
    const a = plans.dribble[s.i];
    if (s.phase === "intro" && s.t >= 0) enter("run");
    if (s.phase === "intro" || s.phase === "run" || (s.phase === "done" && s.lostAt !== null)) {
      const lost = s.lostAt !== null;
      // The stick: the speed he wants; he gets there at his acceleration.
      const stick = s.phase === "run" ? input.current.stick : null;
      const bot = BOT && s.phase === "run" ? botDrive(a, s) : null;
      const want = bot ?? (stick ? stickToVelocity(stick.dx, stick.dy) : { vx: 0, vz: 0 });
      if (bot?.act && s.unlocked) input.current.act = bot.act;
      const ddx = want.vx - s.vx;
      const ddz = want.vz - s.vz;
      const dv = Math.hypot(ddx, ddz);
      const step = DRIBBLE_ACCEL * (lost ? 0.6 : 1) * dt;
      const k = dv > step ? step / dv : 1;
      s.vx += ddx * k;
      s.vz += ddz * k;
      s.x = Math.max(-DRIBBLE_LANE, Math.min(DRIBBLE_LANE, s.x + s.vx * dt));
      // Up to a few metres past the shooting line, never on to the goal.
      s.z = Math.max(a.finishZ - 3, Math.min(a.startZ + 3, s.z + s.vz * dt));
      const speed = Math.hypot(s.vx, s.vz);
      let yaw = s.me.yaw;
      if (speed > 0.3) {
        const to = yawTo(s.vx, s.vz);
        const d = Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw));
        yaw += d * Math.min(1, dt * 12);
      }
      s.me = { x: s.x, z: s.z, yaw };
      // Standing, walking or running with it, at the clip's own pace.
      if (speed < 0.35) {
        if (lost) poser.play(ME, "dejected", { fade: 0.3 });
        else poser.play(ME, "idle", { loop: true, fade: 0.25 });
      }
      else if (speed < 2.3) poser.play(ME, "walk", { loop: true, rate: speed / assets.paces.walk, fade: 0.25 });
      else poser.play(ME, "run", { loop: true, rate: speed / pace, fade: 0.25 });
      if (lost) {
        const b = s.bounce!;
        const decay = Math.exp(-(s.t - s.lostAt!) * 1.2);
        b.x += b.vx * dt * decay;
        b.z += b.vz * dt * decay;
        s.ball.set(b.x, BALL_RADIUS, b.z);
        return;
      }
      // The ball: pushed ahead on each touch, rolling back to his feet between.
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const cyc = poser.current(ME);
      const u = cyc.name === "run" || cyc.name === "walk" ? ((cyc.t / poser.duration(cyc.name)) * 2) % 1 : 0;
      const lead = speed > 0.35 ? BALL_LEAD - 0.15 + 0.4 * (1 - u) * Math.min(1, speed / 3) : 0.45;
      s.ball.set(s.x + fx * lead, BALL_RADIUS, s.z + fz * lead);
      if (s.phase !== "run") return;

      // The gates, in order.
      const g = a.gates[s.gate];
      if (g) {
        const c = gateCrossing({ x: s.prevBall.x, z: s.prevBall.z }, { x: s.ball.x, z: s.ball.z }, g);
        if (c === "through") {
          s.gate += 1;
        } else if (c === "missed") {
          // Past it outside the cones: it goes red, he runs on, it costs XP.
          s.missed = [...s.missed, s.gate];
          s.gate += 1;
          cb.current.onGateMiss?.();
        }
      }
      // The sleds: one that reaches the ball or him takes it.
      if (tackledBy(a.defenders, s.t, s.ball) || tackledBy(a.defenders, s.t, s.me)) {
        lose("Отбор!");
        return;
      }
      // The one-on-one keeper shuffles across to cover the angle.
      if (a.finish === "keeper") {
        const want = keeperCover(s.ball);
        const dx = want - s.other.x;
        s.other = { x: s.other.x + Math.sign(dx) * Math.min(Math.abs(dx), 3 * dt), z: KEEPER_LINE_Z, yaw: keeperFacing(s.ball, s.other.x) };
        keeperPlays(Math.abs(dx) > 0.15 ? (dx > 0 ? "gk_sidestep_l" : "gk_sidestep_r") : s.ball.z < 22 ? "gk_set" : "gk_idle", { loop: true, rate: 1.4, fade: 0.2 });
      }
      // The mate makes his run into the box once the gates are behind.
      if (a.mate && s.unlocked) stepMateRun(a.mate.to, dt);
      // The clock.
      const left = Math.max(0, a.seconds - s.t);
      const shown = Math.ceil(left * 10) / 10;
      if (shown !== s.shown) {
        s.shown = shown;
        cb.current.onClock?.(shown);
      }
      if (left <= 0) {
        lose("Время вышло");
        return;
      }
      // Past the gates and the sleds: the buttons are his.
      const lastSled = a.defenders.reduce((m, d) => Math.min(m, d.z), Infinity);
      if (!s.unlocked && s.gate >= a.gates.length && s.ball.z < lastSled - 0.8) {
        s.unlocked = true;
        cb.current.onPrompt(a.finish === "cross" ? "cross" : a.finish === "through" ? "through" : "aim");
      }
      const act = input.current.act;
      input.current.act = null;
      if (act && s.unlocked) fire(a, act.kind, act.power);
      return;
    }
    if (s.act === "shot") {
      if (a.finish === "keeper") stepKeeper(s.t - s.launchAt, s.from);
      stepStrike((traj) => {
        if (a.finish === "cross") return [false, "Тут нужен навес"];
        if (a.finish === "through") return [false, "Тут нужен пас"];
        if (a.finish === "keeper") {
          return traj.outcome === "goal" ? [true, "Гол!"] : traj.outcome === "save" ? [false, "Сейв вратаря"] : [false, "Мимо ворот"];
        }
        const hit = !!a.ring && ringHit(traj, a.ring);
        return [hit, hit ? "В мишень!" : traj.outcome === "goal" ? "Мимо мишени" : "Мимо ворот"];
      });
      return;
    }
    // On the run: his feet carry him (and the ball, till the contact) on;
    // after it he eases off.
    if (s.runOn && (s.phase === "kick" || s.phase === "fly" || s.phase === "done")) {
      const before = s.t < s.launchAt;
      const k = before ? 0.85 : Math.exp(-Math.max(0, s.t - s.launchAt) * 2.2);
      s.me = { ...s.me, x: s.me.x + s.runOn.vx * k * dt, z: s.me.z + s.runOn.vz * k * dt };
      if (before && s.strikeFrom && s.strikeAt) {
        const T = s.launchAt - (s.t - dt);
        const u = T > 0 ? Math.min(1, dt / T) : 1;
        s.ball.set(s.ball.x + (s.strikeAt.x - s.ball.x) * u, BALL_RADIUS, s.ball.z + (s.strikeAt.z - s.ball.z) * u);
      }
      const ran = s.t - s.launchAt;
      // Once the swing is through, back into his run (and the cheer later).
      if (ran > 0.45 && s.strikeFrom) {
        s.strikeFrom = null;
        poser.play(ME, "run", { loop: true, rate: 0.7, fade: 0.35 });
      }
      // Stopped: stand (unless the cheer has started already).
      else if (!s.strikeFrom && k < 0.2 && !reactAt.current) {
        s.runOn = null;
        poser.play(ME, "idle", { loop: true, fade: 0.3 });
      }
    }
    if (s.phase === "kick" && s.t >= s.launchAt) {
      enter("fly");
      playFreeKickSfx("kick");
    }
    const ft = s.t - s.launchAt;
    if (ft < 0) return;
    if (s.cross && a.mate) {
      stepMateFinish(a, ft);
      return;
    }
    if (s.cross) {
      const p = crossAt(s.from, s.cross, ft);
      s.ball.set(p.x, p.y, p.z);
      if (s.phase === "fly" && ft >= s.cross.flight) {
        const hit = a.finish === "cross" && crossHits(s.cross, a.target!);
        finishAttempt(hit, a.finish !== "cross" ? (a.finish === "through" ? "Тут нужен пас" : "Тут нужен удар") : hit ? "Точный навес!" : "Мимо цели");
        react(hit, 0.3);
      }
      return;
    }
    const tp = s.through;
    if (!tp) return;
    if (!a.gap) {
      // A pass where a strike or a cross was wanted: it just rolls away.
      const at = passAt(s.from, tp.dir, tp.speed, ft);
      s.ball.set(s.from.x + tp.dir.x * at.travelled, BALL_RADIUS, s.from.z + tp.dir.z * at.travelled);
      if (s.phase === "fly" && (!at.moving || ft > 2)) {
        finishAttempt(false, a.finish === "cross" ? "Тут нужен навес" : "Тут нужен удар");
        react(false, 0.1);
      }
      return;
    }
    const gap = a.gap;
    const toGap = (s.from.z - gap.z) / -tp.dir.z;
    const at = passAt(s.from, tp.dir, tp.speed, ft);
    let d = at.travelled;
    if (tp.res === "blocked" && d > toGap - 0.3) {
      // Off the mannequin and back towards him.
      d = toGap - 0.3 - Math.min(2.5, (d - toGap + 0.3) * 0.5);
    }
    s.ball.set(s.from.x + tp.dir.x * d, BALL_RADIUS, s.from.z + tp.dir.z * d);
    if (s.phase !== "fly") return;
    const toZone = (s.from.z - gap.zoneZ) / -tp.dir.z;
    if (tp.res === "ok" && at.travelled >= toZone) {
      finishAttempt(true, "Пас на ход!");
      react(true, 0.2);
    } else if (tp.res === "blocked" && at.travelled >= toGap) {
      finishAttempt(false, "В манекена");
      react(false, 0.3);
    } else if (tp.res !== "ok" && tp.res !== "blocked" && (!at.moving || at.travelled > 30)) {
      finishAttempt(false, tp.res === "short" ? "Не докатился" : "Мимо зоны");
      react(false, 0.1);
    }
  };

  const stepPass = () => {
    const s = st.current;
    const a = plans.pass[s.i];
    if (s.phase === "aim") {
      input.current.swipe = null;
      const aim = input.current.pass;
      if (aim) placeForStrike(a.from, yawTo(aim.aim.x - a.from.x, aim.aim.z - a.from.z), "pass_r");
      const p = aim && aim.fire !== null ? passPlayed(a.from, aim.aim, aim.fire, sweetZone(s.i, zonePct)) : null;
      if (aim) aim.fire = null;
      if (p) {
        const goalIdx = passGoal(a.from, p.dir, p.speed, a.goals);
        const dist = goalIdx >= 0 ? Math.hypot(a.goals[goalIdx].x - a.from.x, a.goals[goalIdx].z - a.from.z) + 0.6 : Infinity;
        s.pass = { ...p, goal: goalIdx, dist };
        placeForStrike(a.from, yawTo(p.dir.x, p.dir.z), "pass_r");
        poser.play(ME, "pass_r", { fade: 0.1 });
        s.launchAt = s.t + moves.strikes.pass_r.contact;
        enter("kick");
        cb.current.onPrompt("watch");
      }
      return;
    }
    if (!s.pass) return;
    if (s.phase === "kick" && s.t >= s.launchAt) {
      enter("fly");
      playFreeKickSfx("kick");
    }
    const ft = s.t - s.launchAt;
    if (ft < 0) return;
    const at = passAt(a.from, s.pass.dir, s.pass.speed, ft);
    const d = Math.min(at.travelled, s.pass.dist);
    s.ball.set(a.from.x + s.pass.dir.x * d, BALL_RADIUS, a.from.z + s.pass.dir.z * d);
    if (s.phase === "fly") {
      if (s.pass.goal >= 0 && at.travelled >= s.pass.dist - 0.6) {
        const hit = s.pass.goal === a.lit;
        if (hit) playFreeKickSfx("net");
        finishAttempt(hit, hit ? "Точно в ворота!" : "Не те ворота");
        react(hit, 0.2);
      } else if (!at.moving || at.travelled > 30) {
        finishAttempt(false, s.pass.goal < 0 ? "Мимо" : "Не докатился");
        react(false, 0.1);
      }
    }
  };

  const stepTackle = () => {
    const s = st.current;
    const a = plans.tackle[s.i];
    const t = Math.max(0, s.t);
    if (s.phase === "intro" && s.t >= 0) enter("run");
    const won = s.won === true && s.tackleAt !== null;
    const at = attackerAt(a, won ? s.tackleAt! : t);
    // The runner switches the ball to the other foot with a stepover.
    const run = poser.current(OTHER);
    if (!won && a.switchAt !== null && s.t >= a.switchAt && run.name === "run" && s.t < a.switchAt + 0.1) {
      poser.play(OTHER, "stepover_l", { fade: 0.1, rate: 1.4 });
    } else if (!won && run.name.startsWith("stepover") && run.t > 0.55) {
      poser.play(OTHER, "run", { loop: true, rate: a.speed / pace, fade: 0.2 });
    }
    if (won) {
      const since = s.t - s.tackleAt!;
      if (run.name !== "trip") poser.play(OTHER, "trip", { fade: 0.1 });
      s.other = { x: at.x, z: at.z - Math.min(1.4, since * 3), yaw: Math.PI };
      const k = 1 - Math.exp(-since * 2.5);
      s.ball.set(at.ball.x + s.side * 4.5 * k, BALL_RADIUS, at.ball.z - 1.2 * k);
    } else {
      const vx = a.amp * a.w * Math.cos(a.w * t + a.phase);
      s.other = { x: at.x, z: at.z, yaw: yawTo(vx, -a.speed) };
      s.ball.set(at.ball.x, BALL_RADIUS, at.ball.z);
    }
    if (s.tackleAt !== null) {
      // The slide carries him sideways and forwards.
      const k = smooth((s.t - s.tackleAt) / 0.45);
      s.me = { x: s.side * 1.3 * k, z: DEFENDER_Z + 1.1 * k, yaw: s.side * 0.5 * k };
    } else {
      // Jockeying: he shuffles with the runner.
      s.me = { x: s.me.x + (at.ball.x * 0.35 - s.me.x) * 0.05, z: DEFENDER_Z, yaw: 0 };
    }
    if (s.phase === "run" && s.tackleAt === null) {
      const g = take();
      if (g) {
        // The camera is behind the runner looking −z: screen right is +x.
        s.side = g.dx > 0 ? 1 : -1;
        s.tackleAt = s.t;
        s.won = tackleWins(a, s.t, s.side);
        // He faces +z: his left is +x.
        poser.play(ME, s.side > 0 ? "slide_tackle_l" : "slide_tackle_r", { fade: 0.08 });
        const w = tackleWindow(a);
        if (s.won) finishAttempt(true, "Отбор!");
        else finishAttempt(false, s.t < w.from ? "Рано!" : s.t > w.to ? "Поздно" : "Не та сторона");
      } else if (at.ball.z < DEFENDER_Z - 0.8) {
        finishAttempt(false, "Обыграл");
      }
    }
  };

  const keeperPlays = (name: string, opts: { loop?: boolean; rate?: number; fade?: number; at?: number } = {}) => {
    const s = st.current;
    if (s.keeperClip === name) return;
    s.keeperClip = name;
    poser.play(OTHER, name, opts);
  };

  /** The keeper before the strike: the wall set, then on his toes. */
  const keeperWaits = () => {
    const s = st.current;
    if (s.keeperClip === "gk_directing" && poser.current(OTHER).t >= Math.min(1.6, poser.duration("gk_directing") - 0.2)) {
      keeperPlays("gk_set", { loop: true, fade: 0.35 });
    }
  };

  /** The keeper after the strike (ft s into the flight; < 0 on the run-up). */
  const stepKeeper = (ft: number, ball: { x: number; z: number } = plans.freekick[st.current.i].ball) => {
    const s = st.current;
    const plan = s.keeper;
    if (!plan) return;
    if (ft < 0) {
      // As the kicker strides in he drops into his set position.
      keeperPlays("gk_set", { loop: true, fade: 0.2 });
      return;
    }
    const kx = keeperBodyX(plan, ft);
    s.other = { x: kx, z: KEEPER_LINE_Z, yaw: keeperFacing(ball, kx) };
    s.otherY = keeperBodyY(plan, ft);
    if (plan.move === "watch") {
      // Into the wall or well wide: he straightens and watches it go.
      if (ft > plan.arriveAt * 0.6) keeperPlays("gk_idle", { loop: true, fade: 0.4 });
      return;
    }
    if (plan.stepAt !== null && ft >= plan.stepAt && ft < plan.diveAt) {
      keeperPlays(plan.stepTo > 0 ? "gk_sidestep_l" : "gk_sidestep_r", { loop: true, rate: 1.6, fade: 0.08 });
    }
    if (ft >= plan.diveAt) {
      // Each clip from its push-off, so the contact lands on the ball.
      const c = KEEPER_CLIPS[plan.move];
      keeperPlays(c.clip, { rate: c.rate, at: c.from, fade: 0.06 });
    }
    // Beaten standing up (a catch that wasn't): he turns to see it in.
    const beaten = s.traj?.outcome === "goal" && (plan.move === "catch_high" || plan.move === "catch_low");
    if (beaten && ft > plan.arriveAt + 0.45) keeperPlays("gk_miss", { fade: 0.25 });
  };

  /** The goal kick: aimed (the kicker squares up to the spot), struck on
   * the marker, up and long; the mate runs to where it comes down. */
  const stepGoalKick = (dt: number) => {
    const s = st.current;
    const a = plans.goalkick[s.i];
    const gk = input.current.gk;
    if (s.phase === "aim") {
      input.current.swipe = null;
      if (!gk) return;
      placeForStrike(a.ball, yawTo(gk.aim.x - a.ball.x, gk.aim.z - a.ball.z), "power_r");
      if (gk.fire !== null) {
        const land = goalKickLanding(a.ball, gk.aim, gk.fire, sweetZone(s.i, zonePct));
        s.cross = goalKickFlight(a.ball, land);
        poser.play(ME, "power_r", { fade: 0.1 });
        s.launchAt = s.t + moves.strikes.power_r.contact;
        enter("kick");
        cb.current.onPrompt("watch");
      }
      return;
    }
    if (s.phase === "kick" && s.t >= s.launchAt) {
      enter("fly");
      playFreeKickSfx("kick");
    }
    const ft = s.t - s.launchAt;
    if (ft < 0 || !s.cross) return;
    const p = crossAt(s.from, s.cross, ft);
    s.ball.set(p.x, p.y, p.z);
    // The mate reads it and goes to meet it.
    if (ft < s.cross.flight) stepMateRun(s.cross.land, dt);
    if (s.phase === "fly" && ft >= s.cross.flight) {
      const hit = landsInZone(s.cross.land, a.zone);
      finishAttempt(hit, hit ? "Точно в зону!" : "Мимо зоны");
      matePlays(hit ? "cheer_arms" : "dejected", { fade: 0.3 });
      react(hit, 0.3);
    }
  };

  const stepFreeKick = () => {
    const s = st.current;
    const setup = plans.freekick[s.i];
    const fk = input.current.fk;
    if (s.phase === "aim") {
      input.current.swipe = null;
      keeperWaits();
      // A curl bends towards the corner aimed at: its foot follows the aim.
      if (fk) fk.style = curledWith(fk.style, fk.foot, fk.part);
      // He steps to the spot of the strike picked: a curl with either foot
      // needs its own angle and side of the ball.
      const tq = techniqueOf(fk?.style ?? "curl_l", fk?.foot ?? "right");
      const b = setup.ball;
      placeForStrike(b, yawTo(-b.x, -b.z) + tq.yaw, tq.clip);
      if (fk && fk.fire !== null) {
        const kick = playedKick(setup, fk.aim, fk.style, fk.fire, sweetZone(s.i, zonePct));
        fk.fire = null;
        const traj = simulateShot(setup, kick);
        s.traj = traj;
        s.keeper = keeperPlan(setup, traj);
        s.after = simulateAftermath(setup, traj);
        const contact = moves.strikes[tq.clip].contact;
        const at = Math.max(0, contact - tq.runUp);
        poser.play(ME, tq.clip, { fade: 0.12, rate: tq.rate, at });
        s.launchAt = s.t + (contact - at) / tq.rate;
        enter("kick");
        cb.current.onPrompt("watch");
      }
      return;
    }
    if (s.phase === "kick" && s.t >= s.launchAt) {
      enter("fly");
      playFreeKickSfx("kick");
    }
    const ft = s.t - s.launchAt;
    stepKeeper(ft);
    if (ft < 0 || !s.traj) return;
    flightBall(ft);
    if (s.phase === "fly" && ft >= s.traj.end.t) {
      ripple(s.traj);
      const o = s.traj.outcome;
      const post = s.traj.events.some((e) => e.type === "post");
      finishAttempt(o === "goal", o === "goal" ? "Гол!" : o === "wall" ? "В стенку" : o === "save" ? "Сейв вратаря" : post ? "Штанга!" : "Мимо");
      react(o === "goal", 0.5);
    }
  };

  const stepSave = () => {
    const s = st.current;
    const traj = saveTrajs[s.i];
    const kickAt = 1.0;
    const contact = moves.strikes.shot_r.contact;
    if (s.t >= kickAt - contact && poser.current(OTHER).name === "idle") poser.play(OTHER, "shot_r", { fade: 0.08 });
    // The dive: any swipe from a moment before the strike.
    if (s.dive === null && (s.phase === "aim" || s.phase === "fly") && s.t >= kickAt - 0.35) {
      const g = take();
      if (g) {
        s.dive = diveFromSwipe(g.dx, g.dy);
        s.diveAt = s.t;
        const d = s.dive;
        // He faces +z: his left is +x.
        // Low to the side: down to the grass (the block); high: the full dive.
        if (Math.abs(d.x) > 1.1 && d.y < 1) poser.play(ME, d.x > 0 ? "gk_block_l" : "gk_block_r", { fade: 0.06, rate: 1.3 });
        else if (Math.abs(d.x) > 1.1) poser.play(ME, d.x > 0 ? "gk_dive_left" : "gk_dive_right", { fade: 0.06, rate: 1.25 });
        else poser.play(ME, d.y > 1.35 ? "gk_catch_high" : "gk_catch_low", { fade: 0.08, rate: 1.3 });
      }
    } else if (s.phase === "aim" && s.t < kickAt - 0.35) {
      input.current.swipe = null;
    }
    // A dive carries him across the goal.
    if (s.dive && s.diveAt !== null && Math.abs(s.dive.x) > 1.1) {
      const k = smooth((s.t - s.diveAt - 0.12) / 0.5);
      s.me = { x: (s.dive.x - Math.sign(s.dive.x) * 0.9) * k, z: 0.35, yaw: 0 };
    }
    const ft = s.t - kickAt;
    if (ft < 0) return;
    if (s.phase === "aim") {
      // Not enter(): a swipe already under way still counts as the dive.
      s.phase = "fly";
      playFreeKickSfx("kick");
    }
    if (ft <= traj.end.t) {
      const p = sampleAt(traj, ft).ball;
      s.ball.set(p.x, p.y, p.z);
      return;
    }
    if (s.saved === null) {
      s.saved = s.dive !== null && saveMade(traj, s.dive, (s.diveAt ?? 99) - kickAt, zonePct);
      if (!s.saved) ripple(traj);
      finishAttempt(s.saved, s.saved ? "Сейв!" : "Пропустил");
      react(s.saved, 0.6);
    }
    const after = ft - traj.end.t;
    const e = traj.end.position;
    const v = traj.end.velocity;
    if (s.saved) {
      // Parried out: up and back into the field, then onto the grass.
      s.ball.set(e.x - v.x * 0.15 * after, Math.max(BALL_RADIUS, e.y + 3 * after - 4.9 * after * after), Math.max(0.3, e.z) + 5 * after);
    } else {
      s.ball.set(e.x + v.x * Math.min(after, 0.1), Math.max(BALL_RADIUS, e.y - 4.9 * after * after), Math.max(-1.7, e.z + v.z * after));
    }
  };

  useFrame((state, delta) => {
    if (!started.current) return;
    const dt = Math.min(0.05, delta) * SLOW;
    const s = st.current;
    clock.current = state.clock.getElapsedTime();
    s.t += dt;
    s.prevBall.copy(s.ball);

    if (s.phase === "done" && s.t - s.doneAt > RESULT_HOLD && !s.finished) {
      if (s.i + 1 < ATTEMPTS) begin(s.i + 1);
      else {
        s.finished = true;
        cb.current.onFinish();
      }
    }
    const r = reactAt.current;
    if (r && s.t >= r.at) {
      reactAt.current = null;
      if (drill !== "tackle" && drill !== "save") poser.play(ME, r.hit ? "cheer_arms" : "dejected", { fade: 0.3 });
      else if (drill === "save" && r.hit) poser.play(OTHER, "dejected", { fade: 0.3 });
    }

    if (drill === "shot") {
      const a = plans.shot[s.i];
      if (s.phase === "aim") {
        // Aimed like the free kick: the crosshair, then the power marker.
        input.current.swipe = null;
        const fk = input.current.fk;
        if (fk && fk.fire !== null) {
          const setup = emptyGoalSetup(a.ball);
          const traj = simulateShot(setup, playedKick(setup, fk.aim, fk.style, fk.fire, sweetZone(s.i, zonePct)));
          fk.fire = null;
          s.traj = traj;
          s.after = simulateAftermath(setup, traj);
          placeForStrike(a.ball, yawTo(-a.ball.x, -a.ball.z), "shot_r");
          poser.play(ME, "shot_r", { fade: 0.1 });
          s.launchAt = s.t + moves.strikes.shot_r.contact;
          enter("kick");
          cb.current.onPrompt("watch");
        }
      } else if (s.phase !== "intro") {
        stepStrike((traj) => {
          const hit = ringHit(traj, a.ring);
          return [hit, hit ? "В мишень!" : traj.outcome === "goal" ? "Мимо мишени" : "Мимо ворот"];
        });
      }
    } else if (drill === "dribble") stepDribble(dt);
    else if (drill === "pass") stepPass();
    else if (drill === "tackle") stepTackle();
    else if (drill === "freekick") stepFreeKick();
    else if (drill === "goalkick") stepGoalKick(dt);
    else stepSave();

    poser.update(dt);
    squad.set(ME, s.me.x, 0, s.me.z, s.me.yaw, poser.pose[ME], true);
    const da = drill === "dribble" ? plans.dribble[st.current.i] : null;
    const keeperOut = da?.finish === "keeper";
    if (da?.mate || drill === "goalkick") squad.set(OTHER, s.other.x, 0, s.other.z, s.other.yaw, poser.pose[OTHER], true);
    else if (withOther || keeperOut) (keeperSquad ?? squad).set(OTHER, s.other.x, s.otherY, s.other.z, s.other.yaw, poser.pose[OTHER], true);
    squad.commit();
    keeperSquad?.commit();
  });

  const dribble = plans.dribble[attempt];
  return (
    <>
      <GoalFrame stage={goal} />
      <primitive object={squad.group} />
      {keeperSquad && <primitive object={keeperSquad.group} />}
      <Ball st={st} skin={ballCode} quality={quality} />
      <TurfBurst st={st} />
      {drill === "shot" && (
        <>
          <TargetRing ring={plans.shot[attempt].ring} hit={flash.hit} />
          <AimMarker input={input} st={st} setup={shotSetup} zone={sweetZone(attempt, zonePct)} />
        </>
      )}
      {drill === "dribble" && (
        <>
          {dribble.gates.map((g, i) => (
            <SlalomGate key={`${attempt}-${i}`} st={st} gate={g} index={i} />
          ))}
          <ShotLine z={dribble.finishZ} x={dribble.startX} st={st} gates={dribble.gates.length} />
          {dribble.defenders.map((d, i) => (
            <Sled key={`${attempt}-s${i}`} d={d} st={st} />
          ))}
          {dribble.ring && <TargetRing ring={dribble.ring} hit={flash.hit} />}
          {dribble.finish !== "cross" && dribble.finish !== "through" && (
            <ShotChargeMark input={input} st={st} fallbackX={() => shotFallbackX(dribble)} />
          )}
          {dribble.target && !dribble.mate && <CrossSpot spot={dribble.target} hit={flash.hit} />}
          {dribble.gap && <ThroughGap gap={dribble.gap} hit={flash.hit} />}
        </>
      )}
      {drill === "goalkick" && (
        <>
          <CrossSpot spot={plans.goalkick[attempt].zone} hit={flash.hit} />
          <GoalKickAim input={input} st={st} from={plans.goalkick[attempt].ball} />
        </>
      )}
      {drill === "freekick" && (
        <>
          <MannequinWall st={st} setup={plans.freekick[attempt]} />
          <AimMarker input={input} st={st} setup={plans.freekick[attempt]} zone={sweetZone(attempt, zonePct)} />
        </>
      )}
      {drill === "pass" && (
        <>
          <MiniGoals goals={plans.pass[attempt].goals} lit={plans.pass[attempt].lit} hit={flash.hit} />
          <PassAim input={input} st={st} from={plans.pass[attempt].from} />
        </>
      )}
      {drill === "tackle" && <TackleRing st={st} attempt={plans.tackle[attempt]} />}
      <CameraRig st={st} drill={drill} plans={plans} input={input} />
    </>
  );
}

// ---------------------------------------------------------------------------

function Ball({ st, skin: code, quality }: { st: MutableRefObject<St>; skin?: string | null; quality: Quality }) {
  const mesh = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const skin = ballSkin(code);
  const geometry = useMemo(() => ballGeometry(skin.light, skin.dark), [skin]);
  const tmp = useMemo(() => ({ axis: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const { ball, prevBall } = st.current;
    m.position.copy(ball);
    const dx = ball.x - prevBall.x;
    const dz = ball.z - prevBall.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4 && d < 3) {
      tmp.axis.set(dz / d, 0, -dx / d);
      tmp.q.setFromAxisAngle(tmp.axis, d / BALL_RADIUS);
      m.quaternion.premultiply(tmp.q);
    }
    if (shadow.current) {
      shadow.current.position.set(ball.x, 0.012, ball.z);
      shadow.current.scale.setScalar(Math.max(0.3, 1 - ball.y / 4));
    }
  });
  return (
    <>
      <mesh ref={mesh} geometry={geometry} castShadow={quality === "high"}>
        <meshStandardMaterial vertexColors roughness={0.45} metalness={0} envMapIntensity={0.8} />
      </mesh>
      <mesh ref={shadow} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[BALL_RADIUS * 1.15, 16]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </>
  );
}

/** A defender on a sled: a red mannequin on a low base, gliding across the
 * lane on its rail (the rail drawn on the grass). */
function Sled({ d, st }: { d: Defender; st: MutableRefObject<St> }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (g.current) g.current.position.x = defenderX(d, st.current.t);
  });
  return (
    <>
      <mesh position={[d.cx, 0.012, d.z]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[d.amp * 2 + 0.8, 0.09]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <group ref={g} position={[d.cx, 0, d.z]}>
        <mesh position={[0, 0.06, 0]} castShadow>
          <boxGeometry args={[0.9, 0.12, 0.6]} />
          <meshStandardMaterial color="#2a2f36" roughness={0.6} />
        </mesh>
        <Mannequin x={0} z={0} color="#ef4444" />
      </group>
    </>
  );
}

/** A soft round dot (white centre fading out) for the particles. */
function dotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BITS = 36;

/** Turf kicked up by a strike: when the ball leaves the grass fast, a
 * puff of grass bits and dust flies out of the spot and falls. */
function TurfBurst({ st }: { st: MutableRefObject<St> }) {
  const tex = useMemo(() => dotTexture(), []);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BITS * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(BITS * 3), 3));
    return g;
  }, []);
  useEffect(() => () => {
    tex.dispose();
    geo.dispose();
  }, [tex, geo]);
  const bits = useRef<{ p: THREE.Vector3; v: THREE.Vector3; c: THREE.Color }[]>([]);
  const age = useRef(9);
  const lastStep = useRef(0);
  const mat = useRef<THREE.PointsMaterial>(null);
  useFrame((_, dt) => {
    const { ball, prevBall } = st.current;
    const step = Math.hypot(ball.x - prevBall.x, ball.y - prevBall.y, ball.z - prevBall.z);
    const speed = dt > 0 ? step / dt : 0;
    // Struck: still a moment ago, now flying, off the grass.
    if (speed > 12 && step < 3 && lastStep.current < 0.02 && prevBall.y < 0.3) {
      age.current = 0;
      const dir = new THREE.Vector3(ball.x - prevBall.x, 0, ball.z - prevBall.z).normalize();
      bits.current = Array.from({ length: BITS }, (_, i) => {
        const a = Math.random() * Math.PI * 2;
        const out = 0.6 + Math.random() * 1.6;
        const v = new THREE.Vector3(Math.cos(a) * out, 1.2 + Math.random() * 2.4, Math.sin(a) * out).addScaledVector(dir, 1.5 + Math.random() * 2);
        const dust = i % 3 === 0;
        return {
          p: new THREE.Vector3(prevBall.x, 0.05, prevBall.z),
          v,
          c: new THREE.Color(dust ? "#cdbf9a" : i % 2 ? "#5f9a3a" : "#7fbf4a"),
        };
      });
    }
    lastStep.current = step;
    age.current += dt;
    const live = age.current < 1.1;
    if (mat.current) mat.current.visible = live;
    if (!live) return;
    const fade = 1 - age.current / 1.1;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const col = geo.getAttribute("color") as THREE.BufferAttribute;
    bits.current.forEach((b, i) => {
      b.v.y -= 9.81 * dt;
      b.v.multiplyScalar(1 - 1.5 * dt);
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < 0.02) {
        b.p.y = 0.02;
        b.v.set(0, 0, 0);
      }
      pos.setXYZ(i, b.p.x, b.p.y, b.p.z);
      col.setXYZ(i, b.c.r, b.c.g, b.c.b);
    });
    pos.needsUpdate = true;
    col.needsUpdate = true;
    if (mat.current) mat.current.opacity = fade;
  });
  return (
    <points geometry={geo} frustumCulled={false}>
      <pointsMaterial ref={mat} map={tex} size={0.11} vertexColors transparent depthWrite={false} visible={false} />
    </points>
  );
}

/** The target on the goal plane: a glowing ring with a pale disc. */
function TargetRing({ ring, hit }: { ring: { x: number; y: number; r: number }; hit: boolean | null }) {
  const group = useRef<THREE.Group>(null);
  const want = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    const pulse = hit === true ? 1.25 : 1 + Math.sin(state.clock.getElapsedTime() * 5) * 0.04;
    g.scale.lerp(want.set(pulse, pulse, 1), 0.2);
  });
  const color = hit === true ? "#ffffff" : hit === false ? "#f87171" : LIME;
  return (
    <group ref={group} position={[ring.x, ring.y, -0.02]}>
      <mesh>
        <torusGeometry args={[ring.r, 0.05, 10, 48]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh>
        <circleGeometry args={[ring.r * 0.97, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.18} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh>
        <circleGeometry args={[0.07, 16]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** A gate of two training cones with a line between them: the next one
 * glows lime with a bouncing marker, a passed one goes pale, a missed one red. */
function SlalomGate({ st, gate, index }: { st: MutableRefObject<St>; gate: Gate; index: number }) {
  const line = useRef<THREE.MeshBasicMaterial>(null);
  const marker = useRef<THREE.Group>(null);
  useFrame((state) => {
    const s = st.current;
    const next = s.gate === index;
    const passed = s.gate > index;
    const missed = s.missed.includes(index);
    if (line.current) {
      line.current.color.set(missed ? "#f87171" : passed ? "#ffffff" : next ? LIME : "#ffffff");
      line.current.opacity = missed ? 0.8 : passed ? 0.18 : next ? 0.85 : 0.3;
    }
    if (marker.current) {
      marker.current.visible = next;
      marker.current.position.y = 1.2 + Math.abs(Math.sin(state.clock.getElapsedTime() * 3.2)) * 0.35;
    }
  });
  return (
    <group position={[gate.x, 0, gate.z]}>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * gate.half, 0, 0]}>
          <mesh position={[0, 0.21, 0]} castShadow>
            <coneGeometry args={[0.15, 0.42, 20]} />
            <meshStandardMaterial color="#f97316" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.25, 0]}>
            <cylinderGeometry args={[0.068, 0.086, 0.07, 20, 1, true]} />
            <meshStandardMaterial color="#ffffff" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.015, 0]} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[0.1, 0.22, 20]} />
            <meshBasicMaterial color="#c2410c" />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.013, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[gate.half * 2 - 0.3, 0.14]} />
        <meshBasicMaterial ref={line} color={LIME} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={marker}>
        <mesh rotation-x={Math.PI}>
          <coneGeometry args={[0.26, 0.48, 4]} />
          <meshBasicMaterial color={LIME} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/** The line to bring the ball over after the last gate: lights up then. */
function ShotLine({ z, x, st, gates }: { z: number; x: number; st: MutableRefObject<St>; gates: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    if (!mat.current) return;
    const open = st.current.gate >= gates;
    mat.current.opacity = open ? 0.75 : 0.15;
  });
  return (
    <mesh position={[x, 0.012, z]} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[12, 0.12]} />
      <meshBasicMaterial ref={mat} color={LIME} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** The cross's target: a glowing circle in the box with a marker over it. */
function CrossSpot({ spot, hit }: { spot: { x: number; z: number; r: number }; hit: boolean | null }) {
  const ring = useRef<THREE.Group>(null);
  useFrame((state) => {
    const g = ring.current;
    if (!g) return;
    const k = hit === true ? 1.15 : 1 + Math.sin(state.clock.getElapsedTime() * 4) * 0.04;
    g.scale.set(k, k, k);
  });
  const color = hit === true ? "#ffffff" : hit === false ? "#f87171" : LIME;
  return (
    <group position={[spot.x, 0.014, spot.z]}>
      <group ref={ring}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[spot.r - 0.12, spot.r, 64]} />
          <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2}>
          <circleGeometry args={[spot.r - 0.12, 48]} />
          <meshBasicMaterial color={color} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      </group>
      <Arrow y={2.2} />
    </group>
  );
}

/** The goal kick's aim: the flight's arc from the ball and a ring where it
 * comes down (as aimed, with the marker in the zone's middle). */
function GoalKickAim({ input, st, from }: { input: MutableRefObject<Input3D>; st: MutableRefObject<St>; from: { x: number; z: number } }) {
  const tube = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Group>(null);
  const group = useRef<THREE.Group>(null);
  const last = useRef("");
  useFrame((state) => {
    const gk = input.current.gk;
    const show = st.current.phase === "aim" && !!gk;
    if (group.current) group.current.visible = show;
    if (!gk || !show) return;
    if (ring.current) {
      ring.current.position.set(gk.aim.x, 0.03, gk.aim.z);
      const k = 1 + Math.sin(state.clock.getElapsedTime() * 5) * 0.08;
      ring.current.scale.set(k, k, k);
    }
    const key = `${gk.aim.x.toFixed(2)}:${gk.aim.z.toFixed(2)}`;
    if (key === last.current || !tube.current) return;
    last.current = key;
    const c = goalKickFlight(from, gk.aim);
    const pts = Array.from({ length: 33 }, (_, i) => {
      const p = crossAt(from, c, (c.flight * i) / 32);
      return new THREE.Vector3(p.x, p.y, p.z);
    });
    tube.current.geometry.dispose();
    tube.current.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.09, 8, false);
  });
  return (
    <group ref={group}>
      <mesh ref={tube}>
        <bufferGeometry />
        <meshBasicMaterial color={LIME} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={ring}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.55, 0.8, 40]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/** The slalom's shot while «Удар» is held (as in «Атака 1 на 1»): a ring on
 * the goal where it will cross — across by the stick, up with the hold. */
function ShotChargeMark({ input, st, fallbackX }: { input: MutableRefObject<Input3D>; st: MutableRefObject<St>; fallbackX: () => number }) {
  const mark = useRef<THREE.Group>(null);
  const fade = useRef(0);
  useFrame((_, delta) => {
    const g = mark.current;
    if (!g) return;
    const c = input.current.charge;
    const on = !!c && c.kind === "shot" && st.current.phase === "run";
    fade.current = THREE.MathUtils.damp(fade.current, on ? 1 : 0, 14, delta);
    g.visible = fade.current > 0.02;
    for (const m of g.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = fade.current;
    if (!on) return;
    const aim = dribbleShotAim(input.current.stick ?? null, c!.power, fallbackX());
    // Over the bar: it sits on the bar and goes red.
    const over = aim.y > 2.44;
    const y = Math.min(2.5, aim.y);
    g.position.set(THREE.MathUtils.damp(g.position.x, aim.x, 18, delta), THREE.MathUtils.damp(g.position.y, y, 18, delta), 0.05);
    ((g.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(over ? "#f87171" : LIME);
  });
  return (
    <group ref={mark} visible={false} renderOrder={5}>
      <mesh renderOrder={5}>
        <ringGeometry args={[0.3, 0.52, 40]} />
        <meshBasicMaterial color="#0b1830" transparent opacity={0} depthTest={false} toneMapped={false} />
      </mesh>
      <mesh renderOrder={6}>
        <ringGeometry args={[0.34, 0.47, 40]} />
        <meshBasicMaterial color={LIME} transparent opacity={0} depthTest={false} toneMapped={false} />
      </mesh>
      <mesh renderOrder={6}>
        <circleGeometry args={[0.09, 20]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0} depthTest={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** The mini-goal pass's aim: a line along the grass from the ball to the
 * spot the finger holds, a ring there. */
function PassAim({ input, st, from }: { input: MutableRefObject<Input3D>; st: MutableRefObject<St>; from: { x: number; z: number } }) {
  const group = useRef<THREE.Group>(null);
  const line = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Group>(null);
  const tmp = useMemo(() => ({ ray: new THREE.Raycaster(), ndc: new THREE.Vector2(), ground: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3() }), []);
  useFrame((state) => {
    const p = input.current.pass;
    const show = st.current.phase === "aim" && !!p;
    // The target is the grass right under the finger.
    const f = input.current.passPointer;
    if (p && show && f && p.fire === null) {
      tmp.ndc.set(f.x, f.y);
      tmp.ray.setFromCamera(tmp.ndc, state.camera);
      if (tmp.ray.ray.intersectPlane(tmp.ground, tmp.hit)) p.aim = clampPassAim({ x: tmp.hit.x, z: tmp.hit.z });
    }
    if (group.current) group.current.visible = show;
    if (!p || !show) return;
    const dx = p.aim.x - from.x;
    const dz = p.aim.z - from.z;
    const len = Math.hypot(dx, dz) || 1;
    if (line.current) {
      // The strip lies along z; the group turns it to the target.
      line.current.position.set(from.x + dx / 2, 0.02, from.z + dz / 2);
      line.current.rotation.set(0, Math.atan2(dx, dz), 0);
      line.current.scale.set(1, 1, len);
    }
    if (ring.current) {
      ring.current.position.set(p.aim.x, 0.03, p.aim.z);
      const k = 1 + Math.sin(state.clock.getElapsedTime() * 5) * 0.08;
      ring.current.scale.set(k, k, k);
    }
  });
  return (
    <group ref={group}>
      <group ref={line}>
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.16, 1]} />
          <meshBasicMaterial color={LIME} transparent opacity={0.8} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <group ref={ring}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.35, 0.52, 40]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/** The through pass: two mannequins with the gap between them and, up the
 * pitch behind it, the runner's zone. */
function ThroughGap({ gap, hit }: { gap: { x: number; z: number; half: number; zoneZ: number; zoneHalf: number }; hit: boolean | null }) {
  const color = hit === true ? "#ffffff" : hit === false ? "#f87171" : LIME;
  return (
    <>
      <Mannequin x={gap.x - MANNEQUIN_SPREAD} z={gap.z} />
      <Mannequin x={gap.x + MANNEQUIN_SPREAD} z={gap.z} />
      <mesh position={[gap.x, 0.013, gap.z]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[gap.half * 2, 0.1]} />
        <meshBasicMaterial color={LIME} transparent opacity={0.8} depthWrite={false} toneMapped={false} />
      </mesh>
      <group position={[gap.x, 0.014, gap.zoneZ]}>
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[gap.zoneHalf * 2, 3]} />
          <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <Arrow y={1.6} />
      </group>
    </>
  );
}

/** The wall: mannequins on the free kick's spots, jumping with its jump. */
function MannequinWall({ st, setup }: { st: MutableRefObject<St>; setup: ShotSetup }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = st.current;
    const g = group.current;
    if (!g) return;
    const ft = s.t - s.launchAt;
    g.position.y = s.traj && s.phase !== "aim" && ft >= 0 ? sampleAt(s.traj, Math.min(ft, s.traj.end.t)).wallLift : 0;
  });
  const yaw = Math.atan2(setup.ball.x, setup.ball.z);
  return (
    <group ref={group}>
      {setup.wall.map((w, i) => (
        <Mannequin key={i} x={w.x} z={w.z} rotY={yaw} />
      ))}
    </group>
  );
}

/** The aim: a glowing curved arrow along the strike's whole path from the
 * ball to the target on the goal (its bend shows the curl, its rise the
 * loft), its head on the target. Rebuilt only when the aim or the
 * strike changes. */
function AimMarker({ input, st, setup, zone }: { input: MutableRefObject<Input3D>; st: MutableRefObject<St>; setup: ShotSetup; zone: { from: number; to: number } }) {
  const arrow = useRef<THREE.Group>(null);
  const body = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);
  const target = useRef<THREE.Group>(null);
  const pulse = useRef<THREE.Mesh>(null);
  const last = useRef("");
  /** Where the solved strike really crosses the goal line. */
  const end = useRef<{ x: number; y: number } | null>(null);
  const tex = useMemo(() => {
    // Solid from the ball, brightening towards the head.
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 4;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 128, 0);
    grad.addColorStop(0, "rgba(255,255,255,0.75)");
    grad.addColorStop(1, "rgba(255,255,255,1)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 4);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame((state, dt) => {
    const fk = input.current.fk;
    const show = st.current.phase === "aim" && !!fk;
    if (arrow.current) arrow.current.visible = show;
    if (target.current) target.current.visible = show;
    if (!fk || !show) return;
    const tm = state.clock.getElapsedTime();
    if (target.current) {
      // Flat on the goal plane where the ball crosses it, facing the kicker.
      const at = end.current ?? fk.aim;
      target.current.position.set(at.x, at.y, 0.05);
      target.current.lookAt(setup.ball.x, at.y, setup.ball.z);
    }
    if (pulse.current) {
      const k = (tm * 0.9) % 1;
      pulse.current.scale.setScalar(1 + k * 0.9);
      (pulse.current.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    }
    if (body.current) (body.current.material as THREE.MeshBasicMaterial).opacity = 0.8 + Math.sin(tm * 5) * 0.12;
    void dt;
    const key = `${fk.aim.x.toFixed(2)}:${fk.aim.y.toFixed(2)}:${fk.style}:${fk.foot}`;
    if (key === last.current) return;
    last.current = key;
    const kick = solveKick(setup.ball, fk.aim, fk.style, (zone.from + zone.to) / 2);
    // The whole flight, ball to the goal line, as the ball will fly it: the
    // bend shows the curl, a low drive skims the grass, and the head and the
    // target sit where it really crosses the line.
    const cross = crossingOf(setup.ball, kick);
    end.current = cross ? { x: cross.x, y: cross.y } : null;
    const pts = [new THREE.Vector3(setup.ball.x, setup.ball.y, setup.ball.z)]
      .concat(previewPath(setup.ball, kick, 0.97, 36).map((p) => new THREE.Vector3(p.x, p.y, p.z)))
      .concat(cross ? [new THREE.Vector3(cross.x, cross.y, 0)] : []);
    if (pts.length < 3) return;
    const curve = new THREE.CatmullRomCurve3(pts);
    const len = curve.getLength();
    // The shaft stops short of the end, where the head sits.
    const shaftPts = curve.getSpacedPoints(80).filter((_, i, all) => i / (all.length - 1) <= 1 - 0.55 / len);
    const shaft = new THREE.CatmullRomCurve3(shaftPts);
    const swap = (m: THREE.Mesh | null, g: THREE.BufferGeometry) => {
      if (!m) return g.dispose();
      m.geometry.dispose();
      m.geometry = g;
    };
    swap(body.current, new THREE.TubeGeometry(shaft, 96, 0.05, 10, false));
    swap(glow.current, new THREE.TubeGeometry(shaft, 96, 0.12, 10, false));
    if (head.current) {
      const end = curve.getPointAt(1);
      const dir = curve.getTangentAt(1).normalize();
      head.current.position.copy(end).addScaledVector(dir, -0.22);
      head.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    }
  });
  return (
    <>
      <group ref={arrow}>
        <mesh ref={glow} renderOrder={2}>
          <bufferGeometry />
          <meshBasicMaterial color={LIME} map={tex} transparent opacity={0.22} depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
        </mesh>
        <mesh ref={body} renderOrder={3}>
          <bufferGeometry />
          <meshBasicMaterial color={LIME} map={tex} transparent opacity={0.85} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh ref={head} renderOrder={3}>
          <coneGeometry args={[0.17, 0.45, 20]} />
          <meshBasicMaterial color={LIME} toneMapped={false} />
        </mesh>
      </group>
      <group ref={target}>
        <mesh renderOrder={4}>
          <ringGeometry args={[0.27, 0.33, 48]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthTest={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh renderOrder={4}>
          <ringGeometry args={[0.1, 0.15, 36]} />
          <meshBasicMaterial color={LIME} transparent opacity={0.95} depthTest={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh renderOrder={4}>
          <circleGeometry args={[0.04, 16]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={pulse} renderOrder={4}>
          <ringGeometry args={[0.3, 0.34, 48]} />
          <meshBasicMaterial color={LIME} transparent opacity={0.5} depthTest={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </>
  );
}

/** A small training goal, its mouth facing the passer. */
function MiniGoal({ x, z, half, lit, hit }: { x: number; z: number; half: number; lit: boolean; hit: boolean | null }) {
  const yaw = Math.atan2(0 - x, 22 - z);
  const h = 0.9;
  const depth = 0.8;
  const frame = lit ? (hit === true ? "#ffffff" : LIME) : "#e5e7eb";
  const post = (px: number) => (
    <mesh position={[px, h / 2, 0]} castShadow>
      <cylinderGeometry args={[0.04, 0.04, h, 8]} />
      <meshStandardMaterial color={frame} emissive={lit ? LIME : "#000"} emissiveIntensity={lit ? 0.45 : 0} roughness={0.4} />
    </mesh>
  );
  return (
    <group position={[x, 0, z]} rotation-y={yaw}>
      {post(-half)}
      {post(half)}
      <mesh position={[0, h, 0]} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.04, 0.04, half * 2 + 0.08, 8]} />
        <meshStandardMaterial color={frame} emissive={lit ? LIME : "#000"} emissiveIntensity={lit ? 0.45 : 0} roughness={0.4} />
      </mesh>
      <mesh position={[0, h / 2, -depth]}>
        <planeGeometry args={[half * 2, h]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, h, -depth / 2]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[half * 2, depth]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * half, h / 2, -depth / 2]} rotation-y={Math.PI / 2}>
          <planeGeometry args={[depth, h]} />
          <meshStandardMaterial color="#ffffff" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      {lit && (
        <>
          <mesh position={[0, 0.012, 0.7]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[half * 2, 1.4]} />
            <meshBasicMaterial color={LIME} transparent opacity={0.45} depthWrite={false} />
          </mesh>
          <Arrow y={h + 0.9} />
        </>
      )}
    </group>
  );
}

/** A bouncing marker over the goal to pass into. */
function Arrow({ y }: { y: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const t = state.clock.getElapsedTime();
    g.position.y = y + Math.abs(Math.sin(t * 3.2)) * 0.45;
    g.rotation.y = t * 1.5;
  });
  return (
    <group ref={ref}>
      <mesh rotation-x={Math.PI}>
        <coneGeometry args={[0.38, 0.7, 4]} />
        <meshBasicMaterial color={LIME} toneMapped={false} />
      </mesh>
    </group>
  );
}

function MiniGoals({ goals, lit, hit }: { goals: { x: number; z: number; half: number }[]; lit: number; hit: boolean | null }) {
  return (
    <>
      {goals.map((g, i) => (
        <MiniGoal key={i} {...g} lit={i === lit} hit={i === lit ? hit : null} />
      ))}
    </>
  );
}

/** The ring before the defender: lights up while the ball is in reach. */
function TackleRing({ st, attempt }: { st: MutableRefObject<St>; attempt: ReturnType<typeof tackleAttempts>[number] }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = st.current;
    const w = tackleWindow(attempt);
    const live = s.phase === "run" && s.t >= w.from && s.t <= w.to && s.tackleAt === null;
    if (mat.current) {
      mat.current.opacity = THREE.MathUtils.lerp(mat.current.opacity, live ? 0.75 : 0.22, 0.25);
      mat.current.color.set(live ? LIME : "#ffffff");
    }
    if (group.current) group.current.position.set(s.me.x, 0.015, DEFENDER_Z);
  });
  return (
    <group ref={group}>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[TACKLE_FAR - 0.08, TACKLE_FAR, 64, 1, -Math.PI / 2 - 1.1, 2.2]} />
        <meshBasicMaterial ref={mat} color="#ffffff" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[TACKLE_NEAR - 0.04, TACKLE_NEAR, 32, 1, -Math.PI / 2 - 1.1, 2.2]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.25} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Each drill's camera, eased. Portrait phones get a wider lens. */
function CameraRig({
  st, drill, plans, input,
}: {
  st: MutableRefObject<St>;
  input: MutableRefObject<Input3D>;
  drill: Drill3D;
  plans: {
    shot: ReturnType<typeof shotAttempts>;
    dribble: ReturnType<typeof dribbleAttempts>;
    pass: ReturnType<typeof passAttempts>;
    save: ReturnType<typeof saveAttempts>;
    freekick: ShotSetup[];
    goalkick: ReturnType<typeof goalKickAttempts>;
  };
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const aspect = useThree((s) => s.size.width / s.size.height);
  const tmp = useMemo(() => ({ want: new THREE.Vector3(), look: new THREE.Vector3(), lookNow: new THREE.Vector3(0, 1, 0), first: true }), []);
  const size = useThree((s) => s.size);
  useEffect(() => {
    camera.fov = aspect < 0.8 ? 66 : 50;
    // The free kick's controls cover the bottom of the screen: the picture
    // is lifted so the ball, the wall and the whole flight sit above them.
    if (drill === "freekick") camera.setViewOffset(size.width, size.height, 0, size.height * 0.04, size.width, size.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }, [camera, aspect, drill, size.width, size.height]);
  useFrame(() => {
    const s = st.current;
    const { want, look } = tmp;
    const behindShot = (b: { x: number; z: number }) => {
      const len = Math.hypot(b.x, b.z);
      want.set(b.x + (b.x / len) * 6.2, 2.3, b.z + (b.z / len) * 6.2);
      look.set(b.x * 0.15, 1.1, 0);
    };
    if (drill === "shot") behindShot(plans.shot[s.i].ball);
    else if (drill === "goalkick") {
      // Behind and above the keeper, the whole kick up the pitch in view.
      const b = plans.goalkick[s.i].ball;
      const to = input.current.gk?.aim ?? plans.goalkick[s.i].zone;
      const dx = to.x - b.x;
      const dz = to.z - b.z;
      const n = Math.hypot(dx, dz) || 1;
      // Behind the keeper and up: him low in the frame, the zone up the
      // middle, the arc between.
      // Halfway between the zone and the far goal (105 m): both in the frame.
      const gx = -b.x;
      const gz = 105 - b.z;
      const gn = Math.hypot(gx, gz);
      const hx = dx / n + gx / gn;
      const hz = dz / n + gz / gn;
      const hn = Math.hypot(hx, hz) || 1;
      const ux = hx / hn;
      const uz = hz / hn;
      want.set(b.x - ux * 9 + (b.x > 0 ? 1.5 : -1.5), 7, b.z - uz * 9);
      look.set(b.x + ux * 14, 0, b.z + uz * 14);
    }
    else if (drill === "freekick") {
      const b = plans.freekick[s.i].ball;
      const len = Math.hypot(b.x, b.z);
      const bx = b.x / len, bz = b.z / len;
      // Behind the ball and the kicker together (his foot picks his side
      // of the ball), high enough to see the goal over the wall.
      const mx = (b.x + s.me.x) / 2;
      const mz = (b.z + s.me.z) / 2;
      want.set(mx + bx * 5.2, 3.2, mz + bz * 5.2);
      // Between the ball and the goal: the ball, the wall and the goal
      // all in frame from any spot.
      look.set(b.x * 0.5, 0.9, b.z * 0.3);
    }
    else if (drill === "dribble") {
      const a = plans.dribble[s.i];
      if (s.phase === "intro" || s.phase === "run" || s.lostAt !== null) {
        // High behind him, the next gates ahead in view.
        // On the wing: from outside him, the box and the mate's run in view.
        if (a.mate) {
          // On the wing: on him — behind and a bit outside, the cones he
          // weaves through ahead, the box opening up inside as he nears it.
          const side = s.x >= 0 ? 1 : -1;
          want.set(s.x + side * 3, 6, s.z + 8);
          look.set(s.x - side * 1.5, 0.2, s.z - 7);
        } else if (s.unlocked && s.lostAt === null) {
          // Past the gates, the shot on: the goal in frame — the ring the
          // held «Удар» puts on it must be seen.
          want.set(s.x * 0.75, 4.4, s.z + 7.5);
          look.set(s.x * 0.35, 1.0, s.z * 0.3);
        } else {
          want.set(s.x * 0.85, 5.2, s.z + 8);
          look.set(s.x * 0.85, 0.2, s.z - 6.5);
        }
      } else if (s.act === "shot" || (!a.target && !a.gap)) behindShot({ x: s.from.x || 0.01, z: s.from.z });
      else {
        // Behind the ball, looking at what he aims for.
        const to = a.target ?? { x: a.gap!.x, z: a.gap!.zoneZ };
        const dx = to.x - s.from.x;
        const dz = to.z - s.from.z;
        const n = Math.hypot(dx, dz);
        want.set(s.from.x - (dx / n) * 6.5, 4.4, s.from.z - (dz / n) * 6.5);
        look.set(s.from.x + dx * 0.6, 0.3, s.from.z + dz * 0.6);
      }
    } else if (drill === "pass") {
      // A narrow phone: further back and higher, the side goals in frame.
      const narrow = Math.max(0, Math.min(1, (1 - aspect) / 0.55));
      want.set(-1, 8.5 + narrow * 4, 33 + narrow * 7);
      look.set(0, 0, 10);
    } else if (drill === "tackle") {
      // Behind the runner, the defender facing us with the goal behind him.
      const z = Math.max(s.other.z, DEFENDER_Z + 4);
      want.set(s.other.x * 0.3, 3.3, z + 6.5);
      look.set(0, 0.6, DEFENDER_Z - 3);
    } else {
      // Over the coach's shoulder: him, the ball and the whole goal.
      const b = plans.save[s.i].ball;
      const len = Math.hypot(b.x, b.z);
      const ux = b.x / len;
      const uz = b.z / len;
      want.set(b.x + ux * 7 + uz * 1.1, 2.7, b.z + uz * 7 - ux * 1.1);
      look.set(b.x * 0.4, 1.0, b.z * 0.35);
    }
    if (tmp.first) {
      camera.position.copy(want);
      tmp.lookNow.copy(look);
      tmp.first = false;
    } else {
      camera.position.lerp(want, 0.08);
      tmp.lookNow.lerp(look, 0.1);
    }
    // The heading the swipes are read in.
    const fx = tmp.lookNow.x - camera.position.x;
    const fz = tmp.lookNow.z - camera.position.z;
    const fn = Math.hypot(fx, fz) || 1;
    s.camF = { x: fx / fn, z: fz / fn };
    camera.lookAt(tmp.lookNow);
  });
  return null;
}
