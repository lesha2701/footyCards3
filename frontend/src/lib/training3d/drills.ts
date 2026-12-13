/** «Мой игрок»: the 3D training drills — pure rules, no rendering. World as
 * in the free kick (lib/freeKick3d/trajectory.ts): metres, y up, the goal
 * line z = 0, the big goal centred on x = 0, shots fly towards −z. Each
 * drill is three attempts, each a bit harder; the scene
 * (components/training3d) draws them and the hit count goes to the server
 * like the 2D game's (the reward is small, capped and once a day). */
import {
  BALL_RADIUS,
  GOAL_HALF_WIDTH,
  GOAL_HEIGHT,
  KEEPER_MAX_REACH,
  mulberry32,
  simulateShot,
  type KickParams,
  type ShotSetup,
  type ShotTrajectory,
  type Vec3,
} from "@/lib/freeKick3d/trajectory";

export type Drill3D = "shot" | "dribble" | "pass" | "tackle" | "save" | "freekick" | "goalkick";
export const ATTEMPTS = 3;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** An empty goal: the keeper stands far off the pitch and reaches nothing. */
export function emptyGoalSetup(ball: { x: number; z: number }): ShotSetup {
  return {
    seed: 1,
    edge: 0,
    ball: { x: ball.x, y: BALL_RADIUS, z: ball.z },
    wall: [],
    wallJumpAt: 99,
    minSpeed: 12,
    liftScale: 1.15,
    aimScale: 1.2,
    chipLoft: 0,
    keeper: { x: 60, reaction: 99, speed: 0, guess: null, readsDrop: false, reach: 0 },
  };
}

// ---------------------------------------------------------------------------
// «Удар по мишеням»: a ring in the empty goal, one per attempt.
// ---------------------------------------------------------------------------

export type Ring = { x: number; y: number; r: number };
export type ShotAttempt = { ball: { x: number; z: number }; ring: Ring };

const CORNERS: [number, number][] = [
  [-2.75, 1.75], [2.75, 1.75], [-2.8, 0.55], [2.8, 0.55], [0, 1.95],
];

/** Three spots and rings; each ring smaller (the technique coach widens
 * them by `zonePct` %). */
export function shotAttempts(seed: number, zonePct = 0): ShotAttempt[] {
  const rnd = mulberry32(seed);
  const order = [...CORNERS].sort(() => rnd() - 0.5);
  const widen = 1 + zonePct / 100;
  return [0.85, 0.72, 0.6].map((r, i) => ({
    ball: { x: [0, -5, 5][i] * lerp(0.5, 1, rnd()), z: lerp(16, 19, rnd()) },
    ring: { x: order[i][0], y: order[i][1], r: r * widen },
  }));
}

/** In the goal and through the ring (where it crossed the line). */
export function ringHit(traj: ShotTrajectory, ring: Ring): boolean {
  if (traj.outcome !== "goal") return false;
  const p = traj.end.position;
  return Math.hypot(p.x - ring.x, p.y - ring.y) <= ring.r + BALL_RADIUS * 0.5;
}

// ---------------------------------------------------------------------------
// «Слалом с мячом»: he runs with the ball where the finger leads him (a
// floating stick), through gates of cones in order and against the clock,
// then finishes: a shot at a ring, a cross from the wing into a circle, or a
// through pass between two mannequins — one attempt of each, mixed.
// ---------------------------------------------------------------------------

/** A gate of two cones across his way (he runs towards −z). */
export type Gate = { x: number; z: number; half: number };
/** What he does after the gates: a shot at a ring in the goal, a cross from
 * the wing into a circle in the box, or a pass along the grass through the
 * gap between two mannequins into the runner's zone. */
export type Finish = "shot" | "cross" | "through" | "beat" | "keeper";
/** The cross lands in this circle. */
export type Spot = { x: number; z: number; r: number };
/** Two mannequins either side of the gap (x ± MANNEQUIN_SPREAD); behind it,
 * `zoneZ` up the pitch, the runner's zone `zoneHalf` each way. */
export type Gap = { x: number; z: number; half: number; zoneZ: number; zoneHalf: number };
/** A mannequin on a sled sliding across his way (x = cx + amp·sin(ω t + φ))
 * at `z`: the ball or he within `reach` of it is tackled. */
export type Defender = { cx: number; z: number; amp: number; period: number; phase: number };
export type DribbleAttempt = {
  finish: Finish;
  /** «Обыграй защитников»: the sleds across the lane (empty otherwise). */
  defenders: Defender[];
  /** The cross: the team-mate who runs into the box (from → to) once the
   * gates are behind the winger. */
  mate: { x: number; z: number; to: { x: number; z: number } } | null;
  startX: number;
  startZ: number;
  /** Bring the ball over this line after the last gate. */
  finishZ: number;
  gates: Gate[];
  seconds: number;
  ring: Ring | null;
  target: Spot | null;
  gap: Gap | null;
};

export const DRIBBLE_START_Z = 35;
/** How far ahead of his body the ball runs (m). */
export const BALL_LEAD = 0.75;
/** The fastest he dribbles (m/s), and how quickly he gets there. */
export const DRIBBLE_MAX = 6.2;
export const DRIBBLE_ACCEL = 14;
/** The field he may run in (|x|, m). */
export const DRIBBLE_LANE = 23;
/** The mannequins of the through pass stand this far from the gap's middle. */
export const MANNEQUIN_SPREAD = 1.15;
/** The wing the crosses come from (x, m). */
export const WING_X = 20;
/** The stick: no move under this drag, full speed at that (viewport heights). */
const STICK_DEAD = 0.015;
const STICK_FULL = 0.11;

const FINISHES: Finish[] = ["shot", "cross", "through", "beat", "keeper"];

/** The dribbling drills, one situation each (three attempts of it). */
export const DRIBBLE_DRILLS = {
  dribble: "shot",
  dribble_beat: "beat",
  dribble_keeper: "keeper",
  dribble_cross: "cross",
  dribble_through: "through",
} as const satisfies Record<string, Finish>;
export type DribbleDrill = keyof typeof DRIBBLE_DRILLS;
/** Any drill a page may ask for: the scene's own, or a dribbling one. */
export type TrainingDrill = Drill3D | DribbleDrill;
export const isDribbleDrill = (d: string): d is DribbleDrill => d in DRIBBLE_DRILLS;
/** A sled tackles the ball (or him) this close (m). */
export const DEFENDER_REACH = 0.62;

export function defenderX(d: Defender, t: number): number {
  return d.cx + d.amp * Math.sin((Math.max(0, t) * 2 * Math.PI) / d.period + d.phase);
}

/** Whether a sled has the ball at time t. */
export function tackledBy(ds: Defender[], t: number, p: { x: number; z: number }): boolean {
  return ds.some((d) => Math.hypot(p.x - defenderX(d, t), p.z - d.z) < DEFENDER_REACH);
}

/** «Выход 1 на 1»: the keeper on his line, cutting the angle to the ball,
 * quick but beatable in the corners. */
export function oneOnOneSetup(ball: { x: number; z: number }, attempt: number): ShotSetup {
  const base = emptyGoalSetup(ball);
  return {
    ...base,
    keeper: {
      x: keeperCover(ball),
      reaction: [0.26, 0.23, 0.2][attempt] ?? 0.2,
      speed: [4.4, 4.8, 5.2][attempt] ?? 5.2,
      guess: null,
      readsDrop: true,
      reach: KEEPER_MAX_REACH,
    },
  };
}

/** Where the keeper stands to cover a ball at `b` (on the line between it
 * and the goal's middle). */
export function keeperCover(b: { x: number; z: number }): number {
  return clamp(b.x * 0.22, -1.6, 1.6);
}

function zigzag(rnd: () => number, x0: number, count: number, from: number, to: number, swing: number, half: number): Gate[] {
  const gates: Gate[] = [];
  let side = rnd() < 0.5 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const z = lerp(from, to, count === 1 ? 0 : i / (count - 1));
    gates.push({ x: x0 + side * swing * (0.75 + rnd() * 0.25), z, half });
    side = -side;
  }
  return gates;
}

/** Three attempts, one of each finish in a seeded order, each a bit harder
 * (narrower gates, less time); the technique coach widens gates and targets
 * and gives time by `zonePct` %. */
export function dribbleAttempts(seed: number, zonePct = 0, only?: Finish): DribbleAttempt[] {
  const rnd = mulberry32(seed ^ 0x2c1b3c6d);
  const widen = 1 + zonePct / 100;
  // One situation three times, each harder (`only`); else three different
  // situations of the five, a seeded draw.
  const order = only ? [only, only, only] : [...FINISHES].sort(() => rnd() - 0.5).slice(0, 3);
  return order.map((finish, i): DribbleAttempt => {
    const half = [1.15, 1.0, 0.9][i] * widen;
    const count = 3;
    const time = [0, -0.7, -1.4][i];
    if (finish === "cross") {
      const finishZ = 12.5;
      return {
        finish, startX: WING_X, startZ: DRIBBLE_START_Z, finishZ,
        gates: zigzag(rnd, WING_X, count, DRIBBLE_START_Z - 4.5, finishZ + 3, 1.6 + i * 0.3, half),
        seconds: (11.5 + time) * widen,
        ring: null,
        // Where the mate's run ends: the near post, the far post or the
        // penalty spot. `target` is it too (the winger's aim with no stick).
        ...(() => {
          const run = [{ x: 3, z: 6.5 }, { x: -3.2, z: 7.5 }, { x: 0.6, z: 11 }][Math.floor(rnd() * 3)];
          return {
            target: { ...run, r: 1 },
            mate: { x: lerp(-3, 1, rnd()), z: 20, to: run },
          };
        })(),
        gap: null,
        defenders: [],
      };
    }
    if (finish === "through") {
      // Through the middle from the centre circle, then a long ball in
      // behind: between the mannequins at the edge of the arc into the zone
      // at the box — about 18–20 m.
      const startZ = 46;
      const finishZ = 31;
      const gapZ = 21;
      const gx = lerp(-1.5, 1.5, rnd());
      return {
        finish, startX: 0, startZ, finishZ,
        gates: zigzag(rnd, 0, count - 1, startZ - 4.5, finishZ + 3, 2.2 + i * 0.4, half),
        seconds: (10.5 + time) * widen,
        ring: null,
        target: null,
        gap: { x: gx, z: gapZ, half: [0.62, 0.55, 0.5][i] * widen, zoneZ: 11, zoneHalf: 2 * widen },
        defenders: [],
        mate: null,
      };
    }
    if (finish === "beat") {
      // Sleds across the lane, each its own pace: time the run past them.
      const n = [2, 3, 3][i];
      const defenders = Array.from({ length: n }, (_, k) => ({
        cx: lerp(-1, 1, rnd()),
        z: DRIBBLE_START_Z - 6 - k * 5.5,
        amp: lerp(2.4, 3.4, rnd()),
        period: lerp(2.4, 3.4, rnd()) / (1 + i * 0.12),
        phase: rnd() * Math.PI * 2,
      }));
      const corner = CORNERS[Math.floor(rnd() * CORNERS.length)];
      return {
        finish, startX: 0, startZ: DRIBBLE_START_Z, finishZ: 16,
        gates: [],
        seconds: (12 + time) * widen,
        ring: { x: corner[0], y: corner[1], r: [0.95, 0.85, 0.75][i] * widen },
        target: null,
        gap: null,
        defenders,
        mate: null,
      };
    }
    if (finish === "keeper") {
      // A short slalom, then in on goal and past the keeper.
      return {
        finish, startX: lerp(-3, 3, rnd()), startZ: DRIBBLE_START_Z, finishZ: 13,
        gates: zigzag(rnd, 0, 2, DRIBBLE_START_Z - 5, 22, 2 + i * 0.4, half),
        seconds: (10 + time) * widen,
        ring: null,
        target: null,
        gap: null,
        defenders: [],
        mate: null,
      };
    }
    const corner = CORNERS[Math.floor(rnd() * CORNERS.length)];
    return {
      finish, startX: 0, startZ: DRIBBLE_START_Z, finishZ: 17,
      gates: zigzag(rnd, 0, count, DRIBBLE_START_Z - 4.5, 19.5, 2.2 + i * 0.5, half),
      seconds: (11 + time) * widen,
      ring: { x: corner[0], y: corner[1], r: [0.85, 0.75, 0.68][i] * widen },
      target: null,
      gap: null,
      defenders: [],
      mate: null,
    };
  });
}

/** A cross: the swipe as a pass (direction, pace) lofted — the pace sets
 * how far it flies. `land` is where it comes down. */
/** A ball in the air from `from` to `land`; `bend` (m) bows it sideways on
 * the way (+ to the left of `dir`), back on the line where it lands. */
export type Cross = { dir: { x: number; z: number }; dist: number; flight: number; peak: number; land: { x: number; z: number }; bend?: number };

export function crossFrom(from: { x: number; z: number }, dir: { x: number; z: number }, speed: number): Cross {
  const k = (speed - PASS_MIN_SPEED) / (PASS_MAX_SPEED - PASS_MIN_SPEED);
  const dist = lerp(8, 30, clamp(k, 0, 1));
  // Whipped in, as a winger crosses on the run: low (2–3.5 m) and quick,
  // bending in towards the goal — no lob.
  const left = { x: -dir.z, z: dir.x };
  return {
    dir, dist,
    flight: 0.3 + dist / 26,
    peak: 0.9 + dist * 0.085,
    bend: (left.z < 0 ? 1 : -1) * dist * 0.06,
    land: { x: from.x + dir.x * dist, z: from.z + dir.z * dist },
  };
}

/** The cross in the air, t s after the strike (then it bounces and rolls). */
export function crossAt(from: { x: number; z: number }, c: Cross, t: number): { x: number; y: number; z: number } {
  const u = t / c.flight;
  if (u <= 1) {
    const d = c.dist * u;
    const side = (c.bend ?? 0) * 4 * u * (1 - u);
    return {
      x: from.x + c.dir.x * d - c.dir.z * side,
      y: BALL_RADIUS + 4 * c.peak * u * (1 - u),
      z: from.z + c.dir.z * d + c.dir.x * side,
    };
  }
  const after = t - c.flight;
  const roll = 4 * (1 - Math.exp(-after * 1.4)) / 1.4;
  const hop = Math.max(0, 0.5 * Math.sin(Math.min(Math.PI, after * 5))) * Math.exp(-after * 3);
  return { x: c.land.x + c.dir.x * roll, y: BALL_RADIUS + hop, z: c.land.z + c.dir.z * roll };
}

/** How fast the mate adjusts his run to a cross in the air (m/s), and how
 * high he reaches it: a header up to HEAD_REACH, a volley under VOLLEY_TOP. */
export const MATE_ADJUST = 4.8;
export const HEAD_REACH = 2.35;
export const VOLLEY_TOP = 1.1;

/** Where and when the mate meets the cross: the first point of its flight
 * low enough to reach that he can run to in time (from `mate` at the
 * strike), inside the box. Null: it never comes to him. */
export function crossMeets(from: { x: number; z: number }, c: Cross, mate: { x: number; z: number }): { t: number; x: number; y: number; z: number; header: boolean } | null {
  for (let t = 0.3; t <= c.flight + 0.6; t += 0.02) {
    const p = crossAt(from, c, t);
    if (p.y > HEAD_REACH) continue;
    if (Math.abs(p.x) > 9 || p.z > 16.5 || p.z < 1) continue;
    const need = Math.hypot(p.x - mate.x, p.z - mate.z) - 0.6;
    if (need <= MATE_ADJUST * t) return { t, x: p.x, y: p.y, z: p.z, header: p.y > VOLLEY_TOP };
  }
  return null;
}

export function crossHits(c: Cross, target: Spot): boolean {
  return Math.hypot(c.land.x - target.x, c.land.z - target.z) <= target.r;
}

export type Through = "ok" | "blocked" | "wide" | "short";

/** A pass along the grass from `from`: through the gap and on into the zone? */
export function throughPass(from: { x: number; z: number }, dir: { x: number; z: number }, speed: number, gap: Gap): Through {
  if (dir.z >= -0.05) return "wide";
  const reach = (speed * speed) / (2 * PASS_DECEL);
  const toGap = (from.z - gap.z) / -dir.z;
  if (reach < toGap) return "short";
  const xg = from.x + dir.x * toGap;
  if (Math.abs(xg - gap.x) > gap.half - BALL_RADIUS) {
    const nearMan = Math.min(Math.abs(xg - (gap.x - MANNEQUIN_SPREAD)), Math.abs(xg - (gap.x + MANNEQUIN_SPREAD)));
    return nearMan < 0.45 ? "blocked" : "wide";
  }
  const toZone = (from.z - gap.zoneZ) / -dir.z;
  if (reach < toZone) return "short";
  const xz = from.x + dir.x * toZone;
  return Math.abs(xz - gap.x) <= gap.zoneHalf ? "ok" : "wide";
}

/** The finger's drag from where it went down (viewport heights, dy < 0 =
 * up the screen = towards the goal) as the speed he wants (m/s, world). The
 * camera is behind him looking −z: screen right is +x. */
export function stickToVelocity(dx: number, dy: number): { vx: number; vz: number } {
  const len = Math.hypot(dx, dy);
  if (len < STICK_DEAD) return { vx: 0, vz: 0 };
  const k = Math.min(1, (len - STICK_DEAD) / (STICK_FULL - STICK_DEAD)) * DRIBBLE_MAX;
  return { vx: (dx / len) * k, vz: (dy / len) * k };
}

/** Where a slalom's shot crosses the goal line, as in «Атака 1 на 1»: the
 * stick's lean left / right puts it across (its direction only, not how far
 * it is pushed), the shot button held longer lifts it (past ~0.83 — over the
 * bar); no stick — the spot the situation is about (`fallbackX`). */
export const DRIBBLE_AIM_POST = 3.2;
export function dribbleShotAim(stick: { dx: number; dy: number } | null, power: number, fallbackX: number): { x: number; y: number } {
  const len = stick ? Math.hypot(stick.dx, stick.dy) : 0;
  const x = stick && len > STICK_DEAD ? clamp((stick.dx / len) * 1.4, -1, 1) * DRIBBLE_AIM_POST : fallbackX;
  const p = clamp(power, 0, 1);
  return { x, y: 0.2 + 2.9 * p ** 1.4 };
}

/** The ball going from `a` to `b` over the gate's line: through it, past it
 * outside the cones, or not over the line (null). */
export function gateCrossing(a: { x: number; z: number }, b: { x: number; z: number }, gate: Gate): "through" | "missed" | null {
  if (!(a.z > gate.z && b.z <= gate.z)) return null;
  const k = (a.z - gate.z) / (a.z - b.z);
  const x = a.x + (b.x - a.x) * k;
  return Math.abs(x - gate.x) <= gate.half ? "through" : "missed";
}

// ---------------------------------------------------------------------------
// «Пас в мини-ворота»: three small goals, one lit per attempt; a ground pass.
// ---------------------------------------------------------------------------

export type MiniGoal = { x: number; z: number; half: number };
export type PassAttempt = { from: { x: number; z: number }; goals: MiniGoal[]; lit: number };

export const PASS_FROM = { x: 0, z: 22 };
/** The roll: it slows by this much each second (m/s²). */
export const PASS_DECEL = 2.2;
export const PASS_MIN_SPEED = 7;
export const PASS_MAX_SPEED = 21;

export function passAttempts(seed: number, zonePct = 0): PassAttempt[] {
  const rnd = mulberry32(seed ^ 0x51ed270b);
  const widen = 1 + zonePct / 100;
  // Left, middle, right — further and narrower each attempt (12–17 m).
  const base: MiniGoal[] = [
    { x: -5.2, z: 9.5, half: 0.95 },
    { x: 0.3, z: 7, half: 0.85 },
    { x: 5.3, z: 10, half: 0.95 },
  ];
  const order = [0, 1, 2].sort(() => rnd() - 0.5);
  return [0, 1, 2].map((i) => {
    const far = [0, 1.2, 2.4][i];
    const goals = base.map((g) => {
      const dx = g.x - PASS_FROM.x;
      const dz = g.z - PASS_FROM.z;
      const len = Math.hypot(dx, dz);
      return {
        x: g.x + (dx / len) * far + lerp(-0.6, 0.6, rnd()),
        z: g.z + (dz / len) * far,
        half: g.half * [1, 0.9, 0.8][i] * widen,
      };
    });
    return { from: PASS_FROM, goals, lit: order[i] };
  });
}

/** A ground pass: direction (unit, xz) and speed (m/s) → where it is at t. */
export function passAt(from: { x: number; z: number }, dir: { x: number; z: number }, speed: number, t: number) {
  const stop = speed / PASS_DECEL;
  const k = Math.min(t, stop);
  const d = speed * k - 0.5 * PASS_DECEL * k * k;
  return { x: from.x + dir.x * d, z: from.z + dir.z * d, moving: t < stop, travelled: d };
}

/** Where a finger may put the pass's target on the grass. */
export function clampPassAim(p: { x: number; z: number }): { x: number; z: number } {
  return { x: clamp(p.x, -11, 11), z: clamp(p.z, 1, 19) };
}

/** The pass as played (the goal kick's way): aimed at a spot on the grass,
 * struck when the swinging power marker is in the green zone. In the zone's
 * middle it rolls straight through the spot (a metre on, into the goal);
 * towards the zone's edges a little short / long and a touch off line,
 * outside it well short (too soft) or long and off line (too hard). */
export function passPlayed(
  from: { x: number; z: number },
  aim: { x: number; z: number },
  power: number,
  zone: { from: number; to: number },
): { dir: { x: number; z: number }; speed: number } {
  const dx = aim.x - from.x;
  const dz = aim.z - from.z;
  const dist = Math.hypot(dx, dz) || 1;
  const off = power > zone.to ? power - zone.to : power < zone.from ? power - zone.from : 0;
  const mid = (zone.from + zone.to) / 2;
  const dev = clamp((power - mid) / ((zone.to - zone.from) / 2 || 1), -1, 1);
  // Off line: to a right-footer's right (screen right, +x as he faces −z).
  const angle = off === 0 ? Math.abs(dev) * 0.03 : 0.06 + Math.abs(off) * 0.7;
  const reach = off === 0 ? dist + 1.2 + dev * 0.9 : off < 0 ? dist * Math.max(0.35, 0.8 + off * 2) : dist + 3 + off * 25;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const ux = dx / dist;
  const uz = dz / dist;
  const dir = { x: ux * c - uz * s, z: uz * c + ux * s };
  const speed = clamp(Math.sqrt(2 * PASS_DECEL * reach), 1, PASS_MAX_SPEED);
  return { dir, speed };
}

/** Which mini goal (index) the pass rolls into, or −1. The mouth faces the
 * passer: a segment across the line from him, `half` each way. */
export function passGoal(from: { x: number; z: number }, dir: { x: number; z: number }, speed: number, goals: MiniGoal[]): number {
  const reach = (speed * speed) / (2 * PASS_DECEL);
  for (let i = 0; i < goals.length; i++) {
    const g = goals[i];
    const gx = g.x - from.x;
    const gz = g.z - from.z;
    const dist = Math.hypot(gx, gz);
    // Distance along the pass to the goal's mouth and the miss sideways there.
    const along = gx * dir.x + gz * dir.z;
    if (along <= 0) continue;
    const side = Math.abs(gx * dir.z - gz * dir.x);
    if (side <= g.half - BALL_RADIUS && reach >= dist) return i;
  }
  return -1;
}

/** Swipe on screen → the pass. The camera looks along −z from behind him,
 * so screen right is +x; a longer, quicker flick is a harder pass. */
export function swipeToPass(dx: number, dy: number, durationMs: number): { dir: { x: number; z: number }; speed: number } | null {
  const up = -dy;
  const len = Math.hypot(dx, up);
  if (len < 0.06 || up <= 0) return null;
  // Perspective: a sideways flick on screen is a wider angle on the grass.
  const ax = dx * 1.35;
  const n = Math.hypot(ax, up);
  const pace = len / Math.max(0.06, durationMs / 1000);
  const speed = clamp(PASS_MIN_SPEED + pace * 4.5, PASS_MIN_SPEED, PASS_MAX_SPEED);
  return { dir: { x: ax / n, z: -up / n }, speed };
}

// ---------------------------------------------------------------------------
// «Отбор мяча»: a runner comes at him weaving; tackle on the side of the ball
// while he's in the ring.
// ---------------------------------------------------------------------------

export type TackleAttempt = {
  speed: number;
  /** Weave: amplitude (m), angular speed, phase. */
  amp: number;
  w: number;
  phase: number;
  /** He switches the ball to the other foot at this time (s), or never. */
  switchAt: number | null;
};

export const DEFENDER_Z = 9;
export const ATTACKER_START_Z = 26;
/** Ball-to-defender distances (m) when a tackle wins it. */
export const TACKLE_NEAR = 0.7;
export const TACKLE_FAR = 2.7;

export function tackleAttempts(seed: number, zonePct = 0): TackleAttempt[] {
  const rnd = mulberry32(seed ^ 0x6a09e667);
  const widen = zonePct / 100;
  return [
    { speed: 5.2, amp: 1.2, sw: false },
    { speed: 5.9, amp: 1.5, sw: true },
    { speed: 6.6, amp: 1.7, sw: true },
  ].map(({ speed, amp, sw }) => ({
    speed: speed * (1 - widen * 0.25),
    amp,
    w: lerp(1.6, 2.4, rnd()),
    phase: rnd() * Math.PI * 2,
    switchAt: sw ? lerp(1.4, 2.2, rnd()) : null,
  }));
}

/** The runner and his ball at time t: the ball on one side of him until
 * the switch, then on the other. */
export function attackerAt(a: TackleAttempt, t: number) {
  const z = ATTACKER_START_Z - a.speed * t;
  const x = a.amp * Math.sin(a.w * t + a.phase);
  const foot = a.switchAt !== null && t >= a.switchAt ? 1 : -1;
  const ballSide = 0.32 * foot;
  return { x, z, ball: { x: x + ballSide, z: z - 0.75 } };
}

/** When the ball is in the tackling ring: the attempt's window (s). */
export function tackleWindow(a: TackleAttempt): { from: number; to: number } {
  return {
    from: (ATTACKER_START_Z - 0.75 - DEFENDER_Z - TACKLE_FAR) / a.speed,
    to: (ATTACKER_START_Z - 0.75 - DEFENDER_Z - TACKLE_NEAR) / a.speed,
  };
}

/** A tackle at time t towards `side` (world x sign) wins the ball when it's
 * in the ring and on that side of him (a ball straight at him: either). */
export function tackleWins(a: TackleAttempt, t: number, side: number): boolean {
  const { from, to } = tackleWindow(a);
  if (t < from || t > to) return false;
  const bx = attackerAt(a, t).ball.x;
  return Math.abs(bx) < 0.35 || Math.sign(bx) === Math.sign(side);
}

// ---------------------------------------------------------------------------
// «Реакция вратаря»: a coach strikes from the edge of the box; dive to it.
// ---------------------------------------------------------------------------

export type SaveAttempt = { ball: { x: number; z: number }; target: { x: number; y: number }; flight: number };

export function saveAttempts(seed: number): SaveAttempt[] {
  const rnd = mulberry32(seed ^ 0x3c6ef372);
  // The flight time: a touch longer than a real penalty so a phone can react.
  return [1.05, 0.95, 0.85].map((flight) => {
    const side = rnd() < 0.5 ? -1 : 1;
    const high = rnd() < 0.5;
    return {
      ball: { x: lerp(-3, 3, rnd()), z: lerp(15, 17, rnd()) },
      target: { x: side * lerp(1.6, 3.1, rnd()), y: high ? lerp(1.5, 2.1, rnd()) : lerp(0.3, 0.8, rnd()) },
      flight,
    };
  });
}

/** The coach's strike: straight at the target in `flight` seconds (gravity
 * only in the aim; drag in the flight makes it a touch slower). */
export function saveKick(a: SaveAttempt): { setup: ShotSetup; kick: KickParams } {
  const setup = emptyGoalSetup(a.ball);
  const T = a.flight;
  const velocity: Vec3 = {
    x: (a.target.x - a.ball.x) / T,
    y: (a.target.y - BALL_RADIUS + 0.5 * 9.81 * T * T) / T,
    z: -a.ball.z / T,
  };
  return { setup, kick: { velocity: { x: velocity.x * 1.04, y: velocity.y * 1.02, z: velocity.z * 1.04 }, spin: { x: 0, y: 0, z: 0 } } };
}

export const saveTrajectory = (a: SaveAttempt) => {
  const { setup, kick } = saveKick(a);
  return simulateShot(setup, kick);
};

/** Where the dive goes: one of six zones of the goal, read from the swipe's
 * direction only (its length doesn't matter). The camera is behind the coach
 * looking at the goal (−z), so screen right is +x. Sideways or down = the low
 * corner (a keeper goes down to the grass), clearly up = the top one; a
 * mostly vertical swipe stays in the middle. */
export const DIVE_SIDE_X = 2.35;
export const DIVE_LOW_Y = 0.45;
export const DIVE_HIGH_Y = 1.75;
export function diveFromSwipe(dx: number, dy: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy) || 1;
  const high = -dy / len > 0.38;
  const side = Math.abs(dx) / len < 0.35 ? 0 : Math.sign(dx);
  return {
    x: clamp(side * DIVE_SIDE_X, -GOAL_HALF_WIDTH + 0.3, GOAL_HALF_WIDTH - 0.3),
    y: clamp(high ? DIVE_HIGH_Y : DIVE_LOW_Y, 0.25, GOAL_HEIGHT - 0.1),
  };
}

/** Saved: he went in time (enough before the ball got there) and his hands
 * reach where it crossed. */
export const DIVE_REACH = 1.25;
export const DIVE_LEAD = 0.12;
export function saveMade(traj: ShotTrajectory, dive: { x: number; y: number }, at: number, zonePct = 0): boolean {
  if (at > traj.end.t - DIVE_LEAD) return false;
  const p = traj.end.position;
  if (traj.outcome !== "goal") return true; // wide or over: nothing to save
  return Math.hypot(p.x - dive.x, (p.y - dive.y) * 1.2) <= DIVE_REACH * (1 + zonePct / 100);
}
