/** «Штрафной» of the 3D training: no swipe. The player aims a crosshair on
 * the goal (left / right / up / down), picks the strike (curl either way,
 * «парашют» over the wall, low under it, a straight drive) and stops a
 * swinging power marker; inside the green zone the ball goes where he aimed
 * at that power, outside it the strike goes off (too hard: high and wide,
 * too soft: low into the wall). The flight, the jumping mannequin wall and
 * the real keeper are the free kick's (lib/freeKick3d/trajectory.ts). */
import {
  BALL_RADIUS,
  GOAL_HALF_WIDTH,
  GOAL_HEIGHT,
  KEEPER_LINE_Z,
  SIM_DT,
  SPIN_DECAY_PER_S,
  accel,
  createSetup,
  mulberry32,
  sampleAt,
  type KickParams,
  type ShotSetup,
  type ShotTrajectory,
  type Vec3,
} from "@/lib/freeKick3d/trajectory";

/** The strike as it flies: its height and pace (`KickHeight`) and, for the
 * ones that take it, the curl's way (_l bends left, _r right):
 * curl_* = over the wall with a curl, drive = over it straight, low /
 * lowcurl_* = along the grass, dip = «парашют», power = «пушка». */
export type KickStyle = "curl_l" | "curl_r" | "drive" | "dip" | "low" | "lowcurl_l" | "lowcurl_r" | "power";
export const KICK_STYLES: KickStyle[] = ["curl_l", "curl_r", "drive", "dip", "low", "lowcurl_l", "lowcurl_r", "power"];
export type KickHeight = "high" | "dip" | "low" | "power";

export const isLow = (s: KickStyle) => s === "low" || s === "lowcurl_l" || s === "lowcurl_r";
export const heightOf = (s: KickStyle): KickHeight => (isLow(s) ? "low" : s === "dip" || s === "power" ? s : "high");
export const isCurled = (s: KickStyle) => s === "curl_l" || s === "curl_r" || s === "lowcurl_l" || s === "lowcurl_r";
/** Only the strikes over and under the wall take a curl: «парашют» is all
 * topspin and «пушка» a knuckleball. */
export const canCurl = (h: KickHeight) => h === "high" || h === "low";

/** The strike for a height and a curl (its way `dir` follows the aim). */
export function styleFor(h: KickHeight, curl: boolean, dir: "l" | "r" = "l"): KickStyle {
  if (h === "high") return curl ? (dir === "l" ? "curl_l" : "curl_r") : "drive";
  if (h === "low") return curl ? (dir === "l" ? "lowcurl_l" : "lowcurl_r") : "low";
  return h;
}
/** The crosshair on the goal plane (z = 0). */
export type Aim = { x: number; y: number };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The power marker swings 0 → 1 → 0 in this many seconds. */
export const POWER_PERIOD = 1.9;

export function powerAt(t: number): number {
  const u = ((t % POWER_PERIOD) + POWER_PERIOD) % POWER_PERIOD / POWER_PERIOD;
  return u < 0.5 ? u * 2 : 2 - u * 2;
}

/** The green zone of the power bar: narrower each attempt; the technique
 * coach (`zonePct`) widens it. */
export function sweetZone(attempt: number, zonePct = 0): { from: number; to: number } {
  const half = [0.13, 0.105, 0.085][Math.min(2, attempt)] * (1 + zonePct / 100);
  const mid = 0.8;
  return { from: mid - half, to: Math.min(1, mid + half) };
}

/** The kicking foot: the player picks it. */
export type Foot = "right" | "left";

/** How each strike is struck with each foot, as in real free kicks (a
 * left foot is the right one mirrored):
 * - a curl bending away from the kicking foot's side — right foot bending
 *   left, left foot bending right — is the inside of the foot («щёчка»,
 *   Beckham / Messi): an angled run-up, the hips open, the body turned
 *   off the line towards the foot's side at the contact;
 * - the other way it is the outside of the foot («трivela», Quaresma /
 *   Modrić): a straighter run-up, the hips closed, a short whip;
 * - «парашют» (Pirlo's «сухой лист»): a short run-up, the laces under the
 *   ball, leaning back — the chip's swing, unhurried;
 * - low (under the jumping wall, Ronaldinho): placed with the inside of
 *   the foot, the knee over the ball, the hips a little open — the
 *   side-foot swing, firm and short;
 * - «пушка» (Juninho, Ronaldo): a straight run-up and the full swing.
 * `yaw`: the body off the line of the shot (rad, + to his left);
 * `runUp`: seconds of the clip shown before the contact. */
export type Technique = {
  clip: "shot_r" | "shot_l" | "power_r" | "power_l" | "chip_r" | "chip_l" | "pass_r" | "pass_l";
  yaw: number;
  rate: number;
  runUp: number;
  /** The inside or the outside of the foot (curls only). */
  part?: "inside" | "outside";
};

/** The right foot's strikes; the left's are them mirrored. */
const RIGHT: Record<KickStyle, Technique> = {
  curl_l: { clip: "shot_r", yaw: -0.45, rate: 0.95, runUp: 0.75, part: "inside" },
  curl_r: { clip: "shot_r", yaw: 0.3, rate: 1.15, runUp: 0.55, part: "outside" },
  drive: { clip: "shot_r", yaw: 0, rate: 1.05, runUp: 0.7 },
  // Low and curled: the side-foot opened right round it, or the outside.
  lowcurl_l: { clip: "pass_r", yaw: -0.5, rate: 1.05, runUp: 0.6, part: "inside" },
  lowcurl_r: { clip: "shot_r", yaw: 0.35, rate: 1.15, runUp: 0.5, part: "outside" },
  dip: { clip: "chip_r", yaw: 0, rate: 0.9, runUp: 0.6 },
  low: { clip: "pass_r", yaw: -0.3, rate: 1.1, runUp: 0.6 },
  power: { clip: "power_r", yaw: 0, rate: 1.05, runUp: 1 },
};
const MIRROR: Record<KickStyle, KickStyle> = {
  curl_l: "curl_r", curl_r: "curl_l", drive: "drive", dip: "dip", low: "low", lowcurl_l: "lowcurl_r", lowcurl_r: "lowcurl_l", power: "power",
};

export function techniqueOf(style: KickStyle, foot: Foot): Technique {
  if (foot === "right") return RIGHT[style];
  const t = RIGHT[MIRROR[style]];
  return { ...t, clip: t.clip.replace(/_r$/, "_l") as Technique["clip"], yaw: -t.yaw };
}

/** Three spots of a free kick: the free kick's own seeded setups. */
export function freeKickAttempts(seed: number): ShotSetup[] {
  const rnd = mulberry32(seed ^ 0x7f4a7c15);
  return [0, 1, 2].map(() => createSetup(Math.floor(rnd() * 2 ** 31)));
}

/** A sensible first aim for a spot: the far top corner, inside the post. */
export function defaultAim(setup: ShotSetup): Aim {
  const far = setup.ball.x > 0.5 ? -1 : setup.ball.x < -0.5 ? 1 : 1;
  return { x: far * (GOAL_HALF_WIDTH - 0.9), y: 1.8 };
}


/** How low a low strike may be aimed (m): it skims under the jumping wall. */
export const LOW_AIM_MAX = 0.5;
const LOW_AIM = 0.3;

/** The aim kept inside what the strike can do: a low one stays at the grass. */
export function clampAim(a: Aim, style?: KickStyle): Aim {
  const top = style && isLow(style) ? LOW_AIM_MAX : GOAL_HEIGHT + 1.2;
  return { x: clamp(a.x, -GOAL_HALF_WIDTH - 1.5, GOAL_HALF_WIDTH + 1.5), y: clamp(a.y, 0.15, top) };
}

/** A curl round the wall into the corner aimed at: aimed left of the ball
 * it bends left (the right foot's inside), right of it — right (the left
 * foot's inside). */
export function curlFor(ballX: number, aim: Aim): "l" | "r" {
  return aim.x < ballX ? "l" : "r";
}

/** The strike with its curl turned towards the aim (no curl: unchanged). */
export function curledTowards(style: KickStyle, ballX: number, aim: Aim): KickStyle {
  return isCurled(style) ? styleFor(heightOf(style), true, curlFor(ballX, aim)) : style;
}

export type FootPart = "inside" | "outside";

/** A curl's way comes from the foot and its part: the inside («щёчка»)
 * bends the ball away from the foot's side — right foot left, left foot
 * right —, the outside («трivela») the other way. Aimed at the far side,
 * the ball leaves outside the post and bends back in. */
export function curledWith(style: KickStyle, foot: Foot, part: FootPart = "inside"): KickStyle {
  const left = (foot === "right") === (part === "inside");
  return isCurled(style) ? styleFor(heightOf(style), true, left ? "l" : "r") : style;
}

/** The aim on switching strikes: «низом» takes it down to the grass, and
 * leaving it brings it back up to where a shot over the wall goes. */
export function aimOnSwitch(from: KickStyle, to: KickStyle, aim: Aim): Aim {
  if (isLow(to) && !isLow(from)) return { x: aim.x, y: LOW_AIM };
  if (isLow(from) && !isLow(to)) return { x: aim.x, y: 1.8 };
  return aim;
}

/** Speed and spin of each strike at a power (0..1). `side` > 0 bends a
 * ball flying to −z to −x (left on the screen behind it). */
function styleOf(style: KickStyle, power: number) {
  switch (style) {
    case "curl_l":
      return { speed: lerp(22, 27, power), side: 48, dip: 10 };
    case "curl_r":
      return { speed: lerp(22, 27, power), side: -48, dip: 10 };
    case "drive":
      return { speed: lerp(24, 29, power), side: 0, dip: 14 };
    case "dip":
      return { speed: lerp(21, 25, power), side: 0, dip: 38 };
    case "lowcurl_l":
      return { speed: lerp(22, 27, power), side: 40, dip: 16 };
    case "lowcurl_r":
      return { speed: lerp(22, 27, power), side: -40, dip: 16 };
    case "low":
      // Driven into the turf with topspin: it skims and skids along it.
      return { speed: lerp(24, 29, power), side: 0, dip: 18 };
    default:
      return { speed: lerp(27, 33, power), side: 0, dip: 3 };
  }
}

/** Free flight (no wall, no keeper) from `ball` to the goal plane: where it
 * crosses it, or null if it never gets there in time. */
export function crossingOf(ball: Vec3, kick: KickParams): { x: number; y: number; t: number } | null {
  let p = { ...ball };
  let v = { ...kick.velocity };
  const spin = { ...kick.spin };
  for (let step = 1; step < 4 / SIM_DT; step++) {
    const a = accel(v, spin);
    v = { x: v.x + a.x * SIM_DT, y: v.y + a.y * SIM_DT, z: v.z + a.z * SIM_DT };
    const prev = p;
    p = { x: p.x + v.x * SIM_DT, y: p.y + v.y * SIM_DT, z: p.z + v.z * SIM_DT };
    const decay = 1 - SPIN_DECAY_PER_S * SIM_DT;
    spin.x *= decay;
    spin.y *= decay;
    spin.z *= decay;
    if (p.y < BALL_RADIUS) {
      p.y = BALL_RADIUS;
      v = v.y < -0.5 ? { x: v.x * 0.9, y: -v.y * 0.5, z: v.z * 0.9 } : { x: v.x, y: 0, z: v.z };
    }
    if (prev.z > 0 && p.z <= 0) {
      const k = prev.z / (prev.z - p.z);
      return { x: prev.x + (p.x - prev.x) * k, y: prev.y + (p.y - prev.y) * k, t: (step - 1 + k) * SIM_DT };
    }
  }
  return null;
}

function kickFrom(yaw: number, pitch: number, speed: number, side: number, dip: number): KickParams {
  // yaw: angle off −z towards +x; pitch: up from the grass.
  const dx = Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * Math.cos(pitch);
  // The ball's "right" on the grass (for the topspin axis).
  const rx = Math.cos(yaw);
  const rz = Math.sin(yaw);
  return {
    velocity: { x: dx * speed, y: dy * speed, z: dz * speed },
    spin: { x: -rx * dip, y: side, z: -rz * dip },
  };
}

/** The strike that sends the ball through `aim` in free flight: the strike's
 * speed and spin, the direction found by a few Newton steps. */
/** A low strike leaves the grass this steep (rad): it never rises above
 * the shins, skims under the jumping wall and skids on. */
const LOW_PITCH = 0.012;

export function solveKick(ball: Vec3, aim: Aim, style: KickStyle, power: number, lift = 0): KickParams {
  const { speed, side, dip } = styleOf(style, power);
  if (isLow(style)) {
    // Only its line is aimed (the height is the grass's): x through the aim.
    const pitch = LOW_PITCH + lift;
    let yaw = Math.atan2(aim.x - ball.x, ball.z);
    for (let it = 0; it < 8; it++) {
      const c = crossingOf(ball, kickFrom(yaw, pitch, speed, side, dip));
      if (!c) break;
      const m = c.x - aim.x;
      if (Math.abs(m) < 0.02) break;
      yaw -= clamp(m / Math.max(1, ball.z), -0.08, 0.08);
    }
    return kickFrom(yaw, pitch, speed, side, dip);
  }
  const dist = Math.hypot(aim.x - ball.x, ball.z);
  let yaw = Math.atan2(aim.x - ball.x, ball.z);
  // A ballistic first guess: the drop over the flight time made up.
  const tf = dist / (speed * 0.9);
  // Topspin pulls it down too (Magnus ≈ 0.006 · ω · v).
  const fall = 9.81 + 0.006 * dip * speed * 0.85;
  let pitch = Math.atan2(aim.y - BALL_RADIUS + 0.5 * fall * tf * tf, dist);
  const miss = (yw: number, pt: number) => {
    const c = crossingOf(ball, kickFrom(yw, pt, speed, side, dip));
    return c ? { x: c.x - aim.x, y: c.y - aim.y } : { x: 0, y: 5 };
  };
  const h = 0.002;
  for (let it = 0; it < 16; it++) {
    const m = miss(yaw, pitch);
    if (Math.abs(m.x) < 0.02 && Math.abs(m.y) < 0.02) break;
    const my = miss(yaw + h, pitch);
    const mp = miss(yaw, pitch + h);
    const a = (my.x - m.x) / h;
    const b = (mp.x - m.x) / h;
    const c = (my.y - m.y) / h;
    const d = (mp.y - m.y) / h;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-6) break;
    yaw -= clamp((d * m.x - b * m.y) / det, -0.08, 0.08);
    pitch -= clamp((-c * m.x + a * m.y) / det, -0.06, 0.06);
    pitch = clamp(pitch, 0.005, 0.6);
  }
  return kickFrom(yaw, pitch, speed, side, dip);
}

/** How the stopped marker spoils the strike: 0 in the zone, else how far
 * outside it (signed: + too hard, − too soft). */
export function timingMiss(power: number, zone: { from: number; to: number }): number {
  if (power > zone.to) return power - zone.to;
  if (power < zone.from) return power - zone.from;
  return 0;
}

/** The strike as played: the aim spoiled by the timing — off the zone's
 * centre it drifts away from the curl, too hard flies high, too soft low. */
export function playedKick(setup: ShotSetup, aim: Aim, style: KickStyle, power: number, zone: { from: number; to: number }): KickParams {
  const off = timingMiss(power, zone);
  const away = style === "curl_l" || style === "lowcurl_l" ? 1 : style === "curl_r" || style === "lowcurl_r" ? -1 : Math.sign(aim.x - setup.ball.x * 0.3) || 1;
  // Inside the zone only its very centre is exact: at its edges the ball
  // drifts up to half a metre — a strike inside the post becomes a gamble.
  const mid = (zone.from + zone.to) / 2;
  const dev = clamp((power - mid) / ((zone.to - zone.from) / 2 || 1), -1, 1);
  const spoilt: Aim =
    off === 0
      ? { x: aim.x + away * Math.abs(dev) * 0.5, y: aim.y + dev * 0.35 }
      : { x: aim.x + away * (0.5 + Math.abs(off) * 9), y: aim.y + 0.35 * Math.sign(off) + off * 7 };
  // A low drive struck too hard gets under the ball and rises into the wall.
  const lift = isLow(style) ? Math.max(0, off) * 1.2 + Math.max(0, dev) * 0.02 : 0;
  return solveKick(setup.ball, spoilt, style, clamp(power, 0, 1), lift);
}

/** A dotted preview of the first part of the path (no wall, no keeper). */
export function previewPath(ball: Vec3, kick: KickParams, share = 0.45, points = 14): Vec3[] {
  const c = crossingOf(ball, kick);
  const until = (c ? c.t : 1) * share;
  const out: Vec3[] = [];
  let p = { ...ball };
  let v = { ...kick.velocity };
  const spin = { ...kick.spin };
  const every = Math.max(1, Math.round(until / SIM_DT / points));
  // The same flight as `crossingOf`: spin fading, bouncing off the grass.
  const decay = 1 - SPIN_DECAY_PER_S * SIM_DT;
  for (let step = 1; step * SIM_DT <= until; step++) {
    const a = accel(v, spin);
    v = { x: v.x + a.x * SIM_DT, y: v.y + a.y * SIM_DT, z: v.z + a.z * SIM_DT };
    p = { x: p.x + v.x * SIM_DT, y: p.y + v.y * SIM_DT, z: p.z + v.z * SIM_DT };
    spin.x *= decay;
    spin.y *= decay;
    spin.z *= decay;
    if (p.y < BALL_RADIUS) {
      p.y = BALL_RADIUS;
      v = v.y < -0.5 ? { x: v.x * 0.9, y: -v.y * 0.5, z: v.z * 0.9 } : { x: v.x, y: 0, z: v.z };
    }
    if (step % every === 0) out.push({ ...p });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The keeper's choreography. The physics (lib/freeKick3d) decides a save by
// his hands; this is how his body shows it, as a real keeper does: he set
// his wall, waits on his toes (`gk_set`), reads the strike, shuffles across
// if there is time and dives late — at full stretch when the ball arrives.
// The dive clips play in place; the scene carries his body sideways.
// ---------------------------------------------------------------------------

export type KeeperMove = "dive_l" | "dive_r" | "block_l" | "block_r" | "catch_high" | "catch_low" | "watch";
export type KeeperPlan = {
  move: KeeperMove;
  /** When the ball reaches him (s after the strike), and where. */
  arriveAt: number;
  ballX: number;
  ballY: number;
  /** A shuffle across first: from `stepAt` to `diveAt`, `stepTo` metres. */
  stepAt: number | null;
  stepTo: number;
  /** How high he leaps (m) to meet a high ball with his hands. */
  lift: number;
  /** When the move starts and where his body ends up (x). */
  diveAt: number;
  fromX: number;
  toX: number;
};

/** Each move's clip, measured frame by frame in the pose lab
 * (`training-lab.html?pose=gk_dive_left&strip=0.1&from=0.5`): every clip
 * opens with ~0.4 s of the keeper standing, so it is started at `from`
 * (the load before the push); `reach` is from there to the contact — full
 * stretch, the block on the grass, the hands up or down (s at rate 1). */
export const KEEPER_CLIPS: Record<Exclude<KeeperMove, "watch">, { clip: string; from: number; reach: number; push: number; rate: number }> = {
  dive_l: { clip: "gk_dive_left", from: 0.5, reach: 0.32, push: 0.1, rate: 1.1 },
  dive_r: { clip: "gk_dive_right", from: 0.5, reach: 0.32, push: 0.1, rate: 1.1 },
  block_l: { clip: "gk_block_l", from: 0.4, reach: 0.3, push: 0.1, rate: 1.2 },
  block_r: { clip: "gk_block_r", from: 0.4, reach: 0.3, push: 0.1, rate: 1.2 },
  catch_high: { clip: "gk_catch_high", from: 0.4, reach: 0.3, push: 0.15, rate: 1.1 },
  catch_low: { clip: "gk_catch_low", from: 0.4, reach: 0.25, push: 0.1, rate: 1.1 },
};
/** `push`: from the clip's `from` to the moment his feet leave the grass
 * (the load and the push-off: the body only shifts its weight till then). */

/** When he leaves the ground (s after the strike): the push-off, shorter
 * on a late, instinctive dive. */
export function keeperLiftoff(plan: KeeperPlan): number {
  if (plan.move === "watch") return plan.diveAt;
  const c = KEEPER_CLIPS[plan.move];
  return plan.diveAt + Math.min(c.push / c.rate, 0.45 * Math.max(0, plan.arriveAt - plan.diveAt));
}
/** From the start of a move to its contact (s). */
export const moveLead = (m: Exclude<KeeperMove, "watch">) => KEEPER_CLIPS[m].reach / KEEPER_CLIPS[m].rate;
/** How far his hips fly in a dive at most (m) and the arm + shoulder
 * beyond them to the hands. */
/** The keeper is drawn this much taller than the outfield model (~1.80 m):
 * a ~1.95 m goalkeeper; his reach below grows with him. */
export const KEEPER_SIZE = 1.08;
const DIVE_FLIGHT = 2.3 * KEEPER_SIZE;
export const DIVE_ARM = 0.85 * KEEPER_SIZE;
/** A block: a lunge to the side, the hands this far out from his hips. */
export const BLOCK_ARM = 0.45 * KEEPER_SIZE;
/** The hands' height at full stretch of a dive and in the high catch (m). */
const DIVE_HANDS = 0.95 * KEEPER_SIZE;
const CATCH_HIGH_HANDS = 2.1 * KEEPER_SIZE;

export function keeperPlan(setup: ShotSetup, traj: ShotTrajectory): KeeperPlan {
  const fromX = setup.keeper.x;
  const reaction = setup.keeper.reaction;
  // A save: the moment and the spot the physics took it with his hands —
  // his gloves must be there. Otherwise the ball at his line.
  const save = traj.events.find((e) => e.type === "save");
  const at = save
    ? sampleAt(traj, save.t)
    : traj.samples.find((s) => s.ball.z <= KEEPER_LINE_Z + 0.25) ?? traj.samples[traj.samples.length - 1];
  const arriveAt = at.t;
  const ballX = at.ball.x;
  const ballY = at.ball.y;
  const base = { arriveAt, ballX, ballY, fromX, stepAt: null, stepTo: 0, lift: 0 };
  const wide = Math.abs(ballX) > GOAL_HALF_WIDTH + 0.9 || ballY > GOAL_HEIGHT + 0.8;
  if (traj.outcome === "wall" || (traj.outcome === "miss" && wide)) {
    return { ...base, move: "watch", diveAt: arriveAt, toX: fromX };
  }
  const d = ballX - fromX;
  if (Math.abs(d) < 0.65) {
    const high = ballY > 1.55;
    return {
      ...base,
      move: high ? "catch_high" : "catch_low",
      diveAt: Math.max(reaction, arriveAt - moveLead(high ? "catch_high" : "catch_low")),
      toX: fromX + d,
      // The high catch's hands are up at ~2.1 m; a ball above, he jumps for.
      lift: high ? clamp(ballY - CATCH_HIGH_HANDS, 0, 0.6) : 0,
    };
  }
  const sign = Math.sign(d);
  // He faces the kicker (+z): his left is +x.
  const move: KeeperMove = sign > 0 ? "dive_l" : "dive_r";
  const diveAt = Math.max(reaction + 0.04, arriveAt - moveLead(move));
  // Time to spare before the dive: a quick shuffle across, a third of it.
  const spare = diveAt - reaction;
  const stepTo = spare > 0.22 && Math.abs(d) > 1.1 ? sign * Math.min(0.5, spare * 1.2) : 0;
  // Saved: the hands are exactly on the ball. Beaten: he flies as far as a
  // dive goes, short of it.
  const want = Math.abs(d) - Math.abs(stepTo) - DIVE_ARM;
  if (want < 0.15) {
    // Too close for a dive: a sharp lunge, the hands down beside him.
    return {
      ...base,
      move: sign > 0 ? "block_l" : "block_r",
      stepAt: stepTo ? reaction : null,
      stepTo,
      diveAt: Math.max(reaction, arriveAt - moveLead(sign > 0 ? "block_l" : "block_r")),
      toX: ballX - sign * BLOCK_ARM,
      lift: 0,
    };
  }
  const flight = save ? want : Math.min(want, DIVE_FLIGHT);
  return {
    ...base,
    move,
    stepAt: stepTo ? reaction : null,
    stepTo,
    diveAt,
    toX: fromX + stepTo + sign * flight,
    // At full stretch the dive's hands are ~DIVE_HANDS up; higher, he lifts.
    lift: clamp(ballY - DIVE_HANDS, 0, 1.1),
  };
}

/** How high his body is at a time after the strike: the leap peaks when
 * the ball meets his hands, then he comes down. */
export function keeperBodyY(plan: KeeperPlan, t: number): number {
  const off = keeperLiftoff(plan);
  if (plan.lift <= 0 || t <= off) return 0;
  const up = Math.max(0.05, plan.arriveAt - off);
  const k = (t - off) / up;
  if (k <= 1) return plan.lift * (1 - (1 - k) ** 2);
  // Falling under gravity once past the peak.
  const fall = t - plan.arriveAt;
  return Math.max(0, plan.lift - 0.5 * 9.81 * fall * fall);
}

/** His body x at a time after the strike. */
export function keeperBodyX(plan: KeeperPlan, t: number): number {
  const ease = (k: number) => {
    const u = clamp(k, 0, 1);
    return u * u * (3 - 2 * u);
  };
  if (plan.move === "watch") return plan.fromX;
  const stepped = plan.fromX + (plan.stepAt === null ? 0 : plan.stepTo * ease((t - plan.stepAt) / Math.max(0.05, plan.diveAt - plan.stepAt)));
  if (t <= plan.diveAt) return stepped;
  const start = plan.fromX + plan.stepTo;
  const span = plan.toX - start;
  // The load: only his weight shifts (a tenth of the way) till his feet
  // leave the grass; then the flight, nearly even, at full stretch exactly
  // when the ball gets there; then sliding on a little along the grass.
  const off = keeperLiftoff(plan);
  const LOAD = 0.1;
  if (t <= off) return start + span * LOAD * ease((t - plan.diveAt) / Math.max(0.02, off - plan.diveAt));
  const k = Math.min(1, (t - off) / Math.max(0.05, plan.arriveAt - off));
  const glide = Math.min(0.25, Math.max(0, t - plan.arriveAt) * 0.8) * Math.sign(span);
  return start + span * (LOAD + (1 - LOAD) * (1 - (1 - k) ** 1.5)) + glide;
}
