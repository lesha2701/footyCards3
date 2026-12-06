/** «Аркада 4 на 4», tick by tick: who moves how, who gets to the ball, the
 * slide tackles that stun, the super strike and the clock. The ball never goes
 * out (the boards give it back), there's no offside and no foul is given: the
 * only restart is the kick-off. `createMatch` and `stepMatch` are the whole
 * interface: the scene reads the state, feeds it one quantized `Input` per
 * tick (16 directions, a gear, a button), and draws what happened. */
import {
  Act, BALL_R, CLOCK_RATE, FLY_H, FLY_LAND, FLY_PACE, FLY_STOP, FLY_THROW, FLY_UP, GOAL_H, GOAL_HALF, GOLDEN_SECONDS, HALF_L, HALF_W, HZ, Kick, Phase, SIDE, TICK, WALK_DRIBBLE, Gait, STRIDE, touchAt,
  ballAt, clamp, dirOf, dist, dist2, freshState, predAt, predict, rnd, rndN, speedOf, stepBall, touchFoot,
  FROM_SLIDE, TRICK_OF_SLOT, Trait, Trick, type Feint, type MatchState, type Player, type SceneKick, type SceneOutcome, type SetKind, type Setup,
} from "./core";
import {
  POWER_PASS, POWER_TACKLE, SLIDE_DRIVE, SLIDE_GETUP_KEEP, SLIDE_STEER, charge, feintBites, fell, inBox, laneMargin, planCross, planLob, planPass, planShot, planThrough, releaseKick, rollPace, sprintOf, slideAim, startFeint, startKick, startSlide, startSuper, startTackle, windupOf,
} from "./actions";
import { FORMATIONS, STILL_REACH, setPieceSpot, standing, takeSetPiece, thinkCarrier, thinkPlayer, thinkTackle, thinkTeam } from "./brain";
import { keeperSpot, releaseHands, stepKeeper } from "./keeper";

/** What the human does this tick, quantized so a server can replay it: the
 * stick as one of 16 directions (k × 22.5° from +x towards +z; −1: let go)
 * and a gear (1 walk, 2 run, 3 sprint), and the button let go, if any. */
export type Input = {
  dir: number;
  gear: number;
  press: Press | null;
};

/** The 16 directions, unit (x, z). Literals: no Math.cos in the engine. */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0], [0.9238795325112867, 0.3826834323650898], [0.7071067811865476, 0.7071067811865476], [0.3826834323650898, 0.9238795325112867],
  [0, 1], [-0.3826834323650898, 0.9238795325112867], [-0.7071067811865476, 0.7071067811865476], [-0.9238795325112867, 0.3826834323650898],
  [-1, 0], [-0.9238795325112867, -0.3826834323650898], [-0.7071067811865476, -0.7071067811865476], [-0.3826834323650898, -0.9238795325112867],
  [0, -1], [0.3826834323650898, -0.9238795325112867], [0.7071067811865476, -0.7071067811865476], [0.9238795325112867, -0.3826834323650898],
];

/** The engine's own reading of the input: the stick as a vector. */
type Pad = { mx: number; mz: number; gear: number; sprint: boolean; press: Press | null };

function padOf(inp: Input): Pad {
  const d = inp.dir >= 0 && inp.dir < 16 && inp.gear > 0 ? DIRS[inp.dir | 0] : null;
  const gear = d ? clamp(inp.gear | 0, 1, 3) : 0;
  return { mx: d ? d[0] : 0, mz: d ? d[1] : 0, gear, sprint: gear === 3, press: inp.press };
}

export type Press =
  | { k: "pass" | "through" | "lob"; power: number }
  | { k: "shot"; power: number; curl: number; chip: boolean }
  | { k: "feint" | "tackle" | "slide" | "switch" | "super" }
  /** A touch on a team-mate: the best ball to him, or, without it, him. */
  | { k: "to"; i: number }
  /** What the swipe scene's kick did; null: the scene failed. */
  | { k: "scene"; outcome: SceneOutcome | null };

export const NO_INPUT: Input = { dir: -1, gear: 0, press: null };
const NO_PAD: Pad = { mx: 0, mz: 0, gear: 0, sprint: false, press: null };

const BRAKE = 15;
/** How much quicker off the mark an AI side gets per point of skill over 1. */
const GRIP_PER_SKILL = 9;
/** The human's man: up to pace in about a tenth of a second, and stopped as quick. */
const USER_ACCEL = 52;
const USER_BRAKE = 64;
/** The brains' men: as sharp as the human's, a touch softer. */
const DRIVE_ACCEL = 36;
const DRIVE_BRAKE = 48;
/** A turn of more than about 70 degrees at pace starts from this (m/s). */
const PLANT = 1.6;
/** His paces (m/s) at a walk and a run; the sprint is `sprintOf`. */
const WALK = 2.6;
/** Walking the ball: the close-control take at its own pace and a half. */
const WALK_BALL = 1.8;
const RUN = 5.2;
/** How far in front of him the ball sits when he runs with it (m). */
/** A slide's reach: a circle this wide (m) round his leading foot. */
const SLIDE_HIT = 0.82;
/** Stunned by a slide (ticks), and the man who slid and missed stays down this long. */
const STUN = 56;
const WHIFF_GETUP = 56;
const BODY = 0.78;
/** How far a footballer's foot gets to a low ball (m). */
const REACH = 0.85;
const GOAL_PAUSE = 170;
/** Ticks before a restart can be taken. */
const SET_MIN = 50;
/** Metres a stride cycle of the run clips, and a step of the walking dribble. */
/** What a stride of the carrier's pace takes off a tackle's chance, per m/s. */
const TACKLE_RUNNING = 0.05;
/** A tackle's chance before who makes it and who is on the ball: low enough that
 * pressing the button again and again is not a way to win the ball. */
const TACKLE_BASE = 0.17;
/** On top of the tackle's chance against a man standing still on the ball. */
const STILL_GIFT = 0.4;
/** A sharper AI side protects the ball: off a tackle's chance per point of skill over 1. */
const KEEP_IT = 1.1;
/** A tackle: from how far he goes in (m), how hard, and the tick it arrives on. */
const TACKLE_FROM = 2.6;
const LUNGE = 6.8;
const TACKLE_AT = 9;
/** How long «Отбор» pressed from too far off stays good (ticks). */
const TACKLE_WAIT = 60;
/** How far in front of him (m) the ball is when his foot gets to it. */
const FOOT_LEAD = 0.46;
/** How much a touch's roll slows down: 0.5 leaves the foot at one and a half
 * times the mean speed and comes to it at half. */
const ROLL_DIES = 0.5;
/** Further than this from his foot when it's time to touch it, the ball is gone (m). */
const LOST_REACH = 1.4;
/** How near his own line a keeper on the ball will go (m from halfway). */
const KEEPER_LINE = HALF_L - 3;
/** How long a press for the ball on its way holds (ticks). */
const FIRST_TIME = 60;
const USER_WAIT = 240;
/** A full tank: ten seconds of sprint, twelve of walking to fill it. */
const STAMINA_DRAIN = 1 / 600;
const STAMINA_BACK = 1 / 720;

export const SLOTS = [FORMATIONS.diamond, FORMATIONS.diamond] as const;

/** What he is in the side, by his place in it. */
function traitOf(role: Player["role"]): Trait {
  if (role === "W") return Trait.Dribbler;
  if (role === "ST") return Trait.Poacher;
  return Trait.None;
}

/** How sharp the AI side is at each level, and what that does to its ratings. */
const LEVEL_SKILL = [0.6, 1.25, 1.5];
const LEVEL_RATING = [-0.1, 0.05, 0.12];

export function createMatch(setup: Setup, userTeam: 0 | 1 | null = 0): MatchState {
  const players: Player[] = [];
  const mk = (team: 0 | 1, slot: number): Player => {
    const f = SLOTS[team][slot];
    const level = userTeam !== null && team !== userTeam ? LEVEL_RATING[setup.level ?? 1] : 0;
    const rating = (team === 0 ? setup.homeRating : setup.awayRating) + level;
    const seed = Math.imul(setup.seed ^ (team * 97 + slot * 13 + 5), 2654435761) >>> 0;
    const vary = (k: number) => clamp(rating + ((((seed >>> k) & 255) / 255) * 2 - 1) * 0.1, 0.4, 0.99);
    const fwd = f.role === "ST" || f.role === "W";
    const backs = f.role === "CB" || f.role === "FB" || f.role === "DM";
    return {
      i: team * SIDE + slot, team, slot, role: f.role, num: [1, 4, 7, 9][slot],
      pace: vary(0) + (f.role === "W" ? 0.08 : f.role === "CB" ? -0.08 : 0),
      shot: vary(8) + (fwd ? 0.08 : backs ? -0.15 : 0),
      pass: vary(16) + (f.role === "CM" || f.role === "DM" ? 0.08 : f.role === "CB" ? -0.08 : 0),
      dribble: vary(24) + (f.role === "W" ? 0.1 : backs ? -0.12 : 0),
      defend: vary(4) + (backs ? 0.1 : fwd ? -0.2 : 0),
      save: f.role === "GK" ? vary(12) : 0,
      trait: traitOf(f.role), tag: false,
      x: f.ax * dirOf(team), z: f.z, vx: 0, vz: 0, hx: dirOf(team), hz: 0,
      tx: 0, tz: 0, want: 0, faceBall: false,
      act: Act.None, actT: 0, actLen: 0, side: 1, sub: 0, air: 0, plan: null, cool: 0,
      beat: 0, beatX: 0, beatZ: 0, off: false, stamina: 1, runUp: 0, dash: 0, touch: 0, touchLen: 1, touchX: 0, touchZ: 0,
      touchU: 0, tux: 0, tuz: 0, pux: 0, puz: 0, touchGait: 0, gait: 0, cyc: 0, cycPrev: 0,
      runT: 0, runX: 0, runZ: 0, duty: 0, mark: -1, react: -1, late: 0, boost: 0, saves: false, hands: 0, power: 0,
      trick: setup.tricks?.[team]?.[slot] ?? TRICK_OF_SLOT[slot] ?? Trick.Cannon,
    };
  };
  for (const team of [0, 1] as const) for (let n = 0; n < SIDE; n++) players.push(mk(team, n));
  const s = freshState(setup, players);
  s.user = userTeam === null ? -1 : players.find((p) => p.team === userTeam && p.role === "ST")!.i;
  for (const team of [0, 1] as const) {
    if (team === userTeam) continue;
    s.skill[team] = LEVEL_SKILL[setup.level ?? 1];
  }
  restart(s, "kickoff", rnd(s) < 0.5 ? 0 : 1, 0, 0);
  lineUp(s);
  return s;
}

/** Everybody on his spot for a kick-off, at once: nobody walks back to it. */
function lineUp(s: MatchState) {
  for (const p of s.players) {
    const sp = setPieceSpot(s, p, SLOTS[p.team][p.slot], s.set!);
    if (p.role === "GK") { const g = keeperSpot(p, s); p.x = g.x; p.z = g.z; } else { p.x = sp.x; p.z = sp.z; }
    p.tx = p.x; p.tz = p.z; p.vx = 0; p.vz = 0; p.want = 0;
    p.act = Act.None; p.dash = 0;
    const d = dirOf(p.team);
    p.hx = d; p.hz = 0;
  }
  const t = s.players[s.set!.taker];
  t.x = t.team === 0 ? -0.5 : 0.5; t.z = 0;
  ballAt(s.ball, 0, BALL_R, 0);
}

export const userTeam = (s: MatchState): 0 | 1 | null => (s.user >= 0 ? s.players[s.user].team : null);

// --- restarts ---------------------------------------------------------------------------------------

function pickTaker(s: MatchState, _kind: SetKind, team: 0 | 1): Player {
  const field = s.players.filter((p) => p.team === team && p.role !== "GK");
  return field.find((p) => p.role === "ST") ?? field[0];
}

function restart(s: MatchState, kind: SetKind, team: 0 | 1, x: number, z: number) {
  const b = s.ball;
  s.phase = kind === "kickoff" ? Phase.Kickoff : Phase.Dead;
  s.phaseT = 0;
  const taker = pickTaker(s, kind, team);
  s.set = { kind, team, x, z, taker: taker.i, t: 0, ready: false, scene: -1, routine: -1 };
  b.owner = -1; b.to = -1; b.kick = Kick.None; b.inNet = false;
  s.chaser = [-1, -1];
  for (const p of s.players) {
    p.off = false; p.plan = null; p.beat = 0; p.air = 0;
    if (p.act !== Act.Down && p.act !== Act.Getup) p.act = Act.None;
    p.duty = 0; p.mark = -1; p.react = -1;
  }
  s.ev.push({ t: "out", set: kind, team });
  const ut = userTeam(s);
  if (ut === team) s.user = taker.i;
}

function givePossession(s: MatchState, p: Player) {
  s.poss = p.team;
}

function toUser(s: MatchState, p: Player) {
  if (s.user >= 0 && s.players[s.user].team === p.team && s.user !== p.i && p.role !== "GK") {
    s.user = p.i;
    s.ev.push({ t: "switch", p: p.i });
  }
}

function scored(s: MatchState, team: 0 | 1) {
  const b = s.ball;
  const t = s.teams[team];
  t.goals += 1;
  const by = b.last >= 0 ? s.players[b.last] : null;
  const own = by !== null && by.team !== team;
  const p = own || !by ? -1 : by.i;
  const long = dist(b.fromX, b.fromZ, dirOf(team) * HALF_L, 0) > 14;
  const assist = s.prevTouch >= 0 && s.prevTouch !== p && s.players[s.prevTouch].team === team ? s.prevTouch : -1;
  s.lastGoal = { tick: s.tick, team, p, kind: b.kick, long };
  s.ev.push({ t: "goal", team, p, kind: b.kick, long, assist });
  s.phase = Phase.Goal;
  s.phaseT = 0;
  s.set = null;
  for (const q of s.players) {
    q.plan = null; q.beat = 0;
    if (q.act === Act.Hold || q.act === Act.Kick) q.act = Act.None;
  }
}

// --- the human ---------------------------------------------------------------------------------------

function bestMate(s: MatchState, p: Player, ux: number, uz: number, wantFwd: boolean, air = false): Player | null {
  const dir = dirOf(p.team);
  const stick = ux !== 0 || uz !== 0;
  let best: Player | null = null, top = -1e9;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i) continue;
    const dx = m.x - p.x, dz = m.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    if (d < 2.5 || d > 30) continue;
    const along = stick ? (dx / d) * ux + (dz / d) * uz : (dx / d) * p.hx + (dz / d) * p.hz;
    let open = 1e9;
    for (const o of s.players) if (o.team !== p.team) open = Math.min(open, dist(o.x, o.z, m.x, m.z));
    // The stick says the direction; in that direction, whoever is really on.
    // Over the top the lane doesn't matter, and the far flank is as near as the next man.
    const lane = air ? 0 : clamp(laneMargin(s, p, m.x, m.z, rollPace(d, 7)), -4, 1);
    // The stick's sector (±60°) first: outside it only if nobody is in it.
    const v = (stick && along < 0.5 ? -20 : 0) + along * 6 - d * (air ? 0.02 : 0.1) + Math.min(open, 6) * 0.35 + lane * 1.8 + (wantFwd ? (dx * dir) * 0.06 : 0) + (wantFwd && m.dash > 0 ? 2.5 : 0) - (m.role === "GK" ? (along > 0.75 ? 0.5 : 5) : 0);
    if (v > top) { top = v; best = m; }
  }
  return best;
}

/** The best ball to a man he picked by hand: in behind him if he's off and
 * running on to it, along the ground if it's on, over them if it isn't. */
function bestBall(s: MatchState, p: Player, m: Player) {
  const d = dist(p.x, p.z, m.x, m.z);
  const dir = dirOf(p.team);
  const running = m.vx * m.vx + m.vz * m.vz > 25 && m.vx * dir > 2 && (m.x - p.x) * dir > 2;
  if (running) {
    const t = planThrough(s, p, m, 0.5);
    if (laneMargin(s, p, t.tx, t.tz, t.speed) > -0.5) return t;
  }
  const power = clamp(d / 24, 0.2, 0.9);
  const plan = planPass(s, p, m, power);
  if (d < 24 && laneMargin(s, p, plan.tx, plan.tz, plan.speed) > -0.3) return plan;
  return planLob(s, p, m.x + m.vx * 1.5, m.z + m.vz * 1.5, m.i, 0.5);
}

function userPress(s: MatchState, p: Player, inp: Pad) {
  const press = inp.press;
  if (!press) return;
  const b = s.ball;
  const has = b.owner === p.i;
  const free = p.act === Act.None || p.act === Act.Trap;
  const l = Math.sqrt(inp.mx * inp.mx + inp.mz * inp.mz);
  const ux = l > 0.2 ? inp.mx / l : 0, uz = l > 0.2 ? inp.mz / l : 0;
  const dir = dirOf(p.team);

  if (press.k === "switch") {
    if (p.act === Act.Hold) return;
    switchUser(s);
    s.switchT = s.tick + 45;
    return;
  }
  if (press.k === "super") {
    if (has && free && p.power >= 1 && p.role !== "GK") {
      // The stick across picks the corner; straight at goal, the far one.
      startSuper(s, p, Math.abs(uz) > 0.25 ? uz : p.z >= 0 ? -0.7 : 0.7);
    }
    return;
  }
  const taking = !!s.set && s.set.taker === p.i && s.set.ready && (s.phase === Phase.Dead || s.phase === Phase.Kickoff);
  if (press.k === "to") {
    const m = s.players[press.i];
    if (m.team !== p.team || m.i === p.i) return;
    if (p.act === Act.Hold) {
      const d = dist(p.x, p.z, m.x, m.z);
      releaseHands(s, p, m, d, d > 42);
    } else if (taking && s.set!.kind === "throw") {
      const d = dist(p.x, p.z, m.x, m.z);
      startKick(s, p, { kind: Kick.Throw, tx: m.x, ty: 0.9, tz: m.z, speed: clamp(d * 0.5 + 5, 8, 15), curl: 0, to: m.i, err: 0.1, ground: false });
    } else if (taking || (has && free)) startKick(s, p, bestBall(s, p, m));
    else if (!has && !s.set && m.role !== "GK") {
      toMan(s, m.i);
      s.switchT = s.tick + 45;
    }
    return;
  }
  if (taking) {
    userSetPiece(s, p, inp, ux, uz);
    return;
  }
  if (p.act === Act.Hold) {
    const long = press.k === "shot" || press.k === "lob";
    if (long || press.k === "pass" || press.k === "through") {
      const m = bestMate(s, p, ux, uz, long);
      if (m) releaseHands(s, p, m, dist(p.x, p.z, m.x, m.z), long);
    }
    return;
  }
  if (!has) {
    // The ball on its way: whatever he asks for is played first time.
    if (b.owner < 0 && (press.k === "pass" || press.k === "through" || press.k === "lob" || press.k === "shot")) {
      const shot = press.k === "shot";
      s.want = { k: press.k, power: press.power, curl: shot ? press.curl : 0, chip: shot && press.chip };
      s.wantX = ux; s.wantZ = uz; s.wantT = s.tick + FIRST_TIME;
      if (shot) s.wantShot = FIRST_TIME;
      return;
    }
    if (press.k === "tackle" && free && p.cool === 0) {
      if (dist(p.x, p.z, b.x, b.z) < TACKLE_FROM) startTackle(s, p);
      else s.tackleT = s.tick + TACKLE_WAIT;
    } else if (press.k === "slide" && free && p.cool === 0) startSlide(s, p);
    return;
  }
  if (!free) return;
  switch (press.k) {
    case "pass": {
      const m = bestMate(s, p, ux, uz, false);
      if (m) startKick(s, p, planPass(s, p, m, press.power));
      return;
    }
    case "through": {
      const m = bestMate(s, p, ux, uz, true);
      if (m) startKick(s, p, planThrough(s, p, m, press.power));
      return;
    }
    case "lob": {
      const wide = Math.abs(p.z) > 6 && p.x * dir > 4;
      if (wide) {
        const near = uz !== 0 ? uz : -Math.sign(p.z);
        const tz = clamp(p.z * 0.1 + near * (1 + press.power * 3), -5, 5);
        const tx = dir * (HALF_L - 3 - press.power * 4);
        let to = -1, top = 1e9;
        for (const m of s.players) {
          if (m.team === p.team && m.role !== "GK" && m.i !== p.i) {
            const d = dist(m.x, m.z, tx, tz);
            if (d < top) { top = d; to = m.i; }
          }
        }
        startKick(s, p, planCross(s, p, tx, tz, to, press.power));
        return;
      }
      const m = bestMate(s, p, ux, uz, true, true);
      if (m) startKick(s, p, planLob(s, p, m.x + m.vx * 1.5, m.z + m.vz * 1.5, m.i, press.power));
      return;
    }
    case "shot": {
      // At the back it's a clearance to the man the stick says, not a shot at the far goal.
      if (p.role === "GK") {
        const m = bestMate(s, p, ux, uz, true, true);
        if (m) startKick(s, p, { ...planLob(s, p, m.x, m.z, m.i, 0.8), kind: Kick.GkPunt, speed: clamp(dist(p.x, p.z, m.x, m.z) * 0.5, 11, 18) });
        return;
      }
      // The stick across picks the corner; straight at goal, the far one.
      const aim = Math.abs(uz) > 0.25 ? clamp(uz * 1.05, -1, 1) : (p.z >= 0 ? -0.55 : 0.55);
      startKick(s, p, planShot(s, p, aim, press.power, press.curl, press.chip));
      return;
    }
    case "feint": {
      // Along the stick: on = over the ball, back = pulled back, across = rolled.
      const along = ux * p.hx + uz * p.hz;
      const across = p.hx * uz - p.hz * ux;
      let kind: Feint = 0, side = across >= 0 ? 1 : -1;
      if (l > 0.2 && along < -0.5) kind = 1;
      else if (l > 0.2 && Math.abs(across) > 0.6) kind = 2;
      else if (l > 0.2 && along > 0.5) { kind = 3; side = rnd(s) < 0.5 ? 1 : -1; }
      startFeint(s, p, kind, side);
      return;
    }
    default:
  }
}

function userSetPiece(s: MatchState, p: Player, inp: Pad, ux: number, uz: number) {
  const set = s.set!;
  const press = inp.press!;
  const dir = dirOf(p.team);
  if (!("power" in press)) return;
  const power = press.power;
  if (set.kind === "corner" || (set.kind === "free" && press.k === "lob")) {
    // Near post, the spot or the far post by the stick; the power picks how deep.
    const gx = dir * HALF_L;
    const across = uz * Math.sign(-(set.z || 1));
    const tz = clamp(Math.sign(set.z) * (4 - (across + 1) * 4.4), -10, 10);
    const tx = gx - dir * (4 + power * 8);
    let to = -1, top = 1e9;
    for (const m of s.players) {
      if (m.team === p.team && m.role !== "GK" && m.i !== p.i) {
        const d = dist(m.x, m.z, tx, tz);
        if (d < top) { top = d; to = m.i; }
      }
    }
    startKick(s, p, planCross(s, p, tx, tz, to, power, set.kind === "corner" ? Kick.Corner : Kick.Cross));
    return;
  }
  if (press.k === "shot" && (set.kind === "free" || set.kind === "penalty")) {
    const aim = uz !== 0 ? clamp(uz * 1.05, -1, 1) : (p.z >= 0 ? -0.6 : 0.6);
    startKick(s, p, planShot(s, p, aim, power, press.curl, press.chip));
    return;
  }
  if (set.kind === "throw") {
    const m = bestMate(s, p, ux, uz, false);
    if (m) {
      const d = dist(p.x, p.z, m.x, m.z);
      startKick(s, p, { kind: Kick.Throw, tx: m.x, ty: 0.9, tz: m.z, speed: clamp(d * 0.5 + 5, 8, 15), curl: 0, to: m.i, err: 0.1, ground: false });
    }
    return;
  }
  const m = bestMate(s, p, ux, uz, press.k !== "pass");
  if (m) startKick(s, p, press.k === "through" ? planThrough(s, p, m, power) : press.k === "lob" || press.k === "shot" ? planLob(s, p, m.x, m.z, m.i, power) : planPass(s, p, m, power));
}

function switchUser(s: MatchState) {
  const u = s.players[s.user];
  const b = s.ball;
  let best = -1, top = 1e9;
  for (const m of s.players) {
    if (m.team !== u.team || m.role === "GK" || m.i === s.user || m.act === Act.Down) continue;
    const d = dist(m.x, m.z, b.x, b.z) + (m.duty ? -3 : 0);
    if (d < top) { top = d; best = m.i; }
  }
  if (best >= 0) {
    s.user = best;
    s.ev.push({ t: "switch", p: best });
  }
}

/** The game changes his man: the thumb that was down isn't steering this one. */
function toMan(s: MatchState, i: number) {
  s.user = i;
  s.ev.push({ t: "switch", p: i });
  s.locked = s.stickX !== 0 || s.stickZ !== 0;
  s.lockX = s.stickX; s.lockZ = s.stickZ;
}

/** Is the stick steering? Off it, or locked, the man plays by himself. */
function readStick(s: MatchState, inp: Pad) {
  const l = Math.sqrt(inp.mx * inp.mx + inp.mz * inp.mz);
  if (s.locked) {
    const lk = Math.sqrt(s.lockX * s.lockX + s.lockZ * s.lockZ) || 1;
    if (l === 0 || (inp.mx * s.lockX + inp.mz * s.lockZ) / (l * lk) < 0.8) s.locked = false;
  }
  s.stickX = inp.mx; s.stickZ = inp.mz;
}

/** The ball is on its way to the human's man (who is not the keeper). */
function receiver(s: MatchState): Player | null {
  const b = s.ball;
  if (s.user < 0 || b.owner >= 0 || b.to < 0 || s.phase !== Phase.Play) return null;
  const r = s.players[b.to];
  return r.team === s.players[s.user].team && r.act !== Act.Down ? r : null;
}

function userAutoSwitch(s: MatchState) {
  if (s.user < 0) return;
  const u = s.players[s.user];
  const b = s.ball;
  if (b.owner === s.user) return;
  // The ball on its way to a team-mate: he takes over the receiver.
  const r = receiver(s);
  if (r) {
    if (r.i !== s.user) toMan(s, r.i);
    return;
  }
  // A team-mate has it, the keeper too: nothing to switch to but him.
  if (b.owner >= 0 && s.players[b.owner].team === u.team) {
    s.user = b.owner;
    return;
  }
  if (u.role === "GK") {
    switchUser(s);
    return;
  }
  // Theirs or loose: always the man nearest to where the ball is going.
  if (u.act !== Act.None || s.tick < s.switchT || s.tick % 4 !== 0) return;
  const bx = b.x + b.vx * 0.3, bz = b.z + b.vz * 0.3;
  const dir = dirOf(u.team);
  const reach = (m: Player) => dist(m.x, m.z, bx, bz) + ((m.x - bx) * dir < 0 ? -1.5 : 0);
  const here = reach(u);
  let best = -1, top = here - 2.2;
  for (const m of s.players) {
    if (m.team !== u.team || m.role === "GK" || m.act !== Act.None || m.i === s.user) continue;
    const d = reach(m);
    if (d < top) { top = d; best = m.i; }
  }
  if (best >= 0) {
    toMan(s, best);
    s.switchT = s.tick + 24;
  }
}

/** Where he meets the ball: the first point on its path he gets to in time. */
function meetPoint(s: MatchState, p: Player) {
  let q = predAt(s, 0);
  const top = sprintOf(p);
  for (let k = 0; k < 240; k += 6) {
    const c = predAt(s, k);
    if (c.y > 1.9) continue;
    q = c;
    if (dist(p.x, p.z, c.x, c.z) / top <= k * TICK + 0.05) break;
  }
  return q;
}

/** The pass assist: a ball rolling to the human's man bends on to him and
 * never dies short of him, as long as it has not gone past him. */
function assistPass(s: MatchState) {
  const r = receiver(s);
  if (!r) return;
  const b = s.ball;
  if (s.tick % 6 === 0) predict(s);
  const rolling = b.kick === Kick.Pass || b.kick === Kick.Through || b.kick === Kick.GkRoll;
  if (!rolling || b.y > BALL_R + 0.01) return;
  const dx = r.x + r.vx * 0.25 - b.x, dz = r.z + r.vz * 0.25 - b.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const v = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
  if (d < 0.4) return;
  if (v > 0.5 && dx * b.vx + dz * b.vz < 0) {
    if (d > 2) b.to = -1;
    return;
  }
  const through = b.kick === Kick.Through;
  const k = through ? (d < 8 ? 0.05 : 0) : d < 15 ? 0.08 : 0.035;
  const pace = Math.max(v, through ? 3.5 : 5.5);
  const nx = b.vx + ((dx / d) * pace - b.vx) * k, nz = b.vz + ((dz / d) * pace - b.vz) * k;
  const l = Math.sqrt(nx * nx + nz * nz) || 1;
  b.vx = (nx / l) * pace; b.vz = (nz / l) * pace;
}

// --- bodies -------------------------------------------------------------------------------------------

function faceTo(p: Player, ux: number, uz: number, k: number) {
  const x = p.hx + (ux - p.hx) * k, z = p.hz + (uz - p.hz) * k;
  const l = Math.sqrt(x * x + z * z);
  if (l > 1e-4) { p.hx = x / l; p.hz = z / l; }
}

/** Heads for (tx, tz) at `want`, on arcade legs like the human's man. */
function steer(s: MatchState, p: Player, tx: number, tz: number, want: number) {
  let dx = tx - p.x, dz = tz - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d <= 0.15) { drive(p, 0, 0, 0, DRIVE_ACCEL, DRIVE_BRAKE); return; }
  const arrive = d < 2 ? Math.max(1.2, want * (d / 2)) : want;
  dx /= d; dz /= d;
  drive(p, dx, dz, arrive, Math.min(USER_ACCEL, DRIVE_ACCEL * gripOf(s, p)), DRIVE_BRAKE);
}

/** Runs along (ux, uz) at `v`, the arcade way: the pace is a number that
 * climbs and falls fast, the line is the one he's told at once. No momentum
 * carries him sideways while he turns, so his body never slides across the
 * grass: he goes where he faces. A sharp turn at pace plants him first. */
function drive(p: Player, ux: number, uz: number, v: number, accel: number, brake: number) {
  const cur = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  if (v <= 0) {
    const sp = Math.max(0, cur - brake * TICK);
    if (cur > 1e-6) { p.vx *= sp / cur; p.vz *= sp / cur; }
    return;
  }
  let sp = cur;
  if (cur > 1e-6 && (p.vx * ux + p.vz * uz) / cur < 0.35) sp = Math.min(sp, PLANT);
  sp = sp < v ? Math.min(v, sp + accel * TICK) : Math.max(v, sp - brake * TICK);
  p.vx = ux * sp; p.vz = uz * sp;
}

/** A sharper AI side is quicker off the mark: ×1 at the human side's own level,
 * up to about three times on «Сложный» (never past the human's man's `USER_ACCEL`). */
function gripOf(s: MatchState, p: Player) {
  const k = s.skill[p.team] - 1;
  return k > 0 ? 1 + k * GRIP_PER_SKILL : 1;
}

function moveToward(p: Player, vx: number, vz: number, accel: number, brake = BRAKE) {
  const ax = vx - p.vx, az = vz - p.vz;
  const a = Math.sqrt(ax * ax + az * az);
  const speedUp = vx * vx + vz * vz > p.vx * p.vx + p.vz * p.vz;
  const lim = (speedUp ? accel : brake) * TICK;
  if (a <= lim) { p.vx = vx; p.vz = vz; } else { p.vx += (ax / a) * lim; p.vz += (az / a) * lim; }
}

function stepKick(s: MatchState, p: Player) {
  const plan = p.plan;
  p.actT += 1;
  // Turns to where it goes, slowing into it.
  if (plan) {
    const dx = plan.tx - p.x, dz = plan.tz - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    faceTo(p, dx / d, dz / d, 0.3);
    // Planted for it: the standing foot doesn't skid past the ball.
    p.vx *= 0.7; p.vz *= 0.7;
    if (p.actT >= windupOf(p)) releaseKick(s, p);
  } else {
    p.vx *= 0.96; p.vz *= 0.96;
    if (p.i === s.user && p.actT >= windupOf(p) + 7) p.actT = p.actLen;
  }
  if (p.actT >= p.actLen) { p.act = Act.None; p.plan = null; }
}

/** «Жало»: up with the ball in the arms, on at the goal, and from the air it is
 * thrown at the corner; nobody on the ground can get at it meanwhile. */
function stepFly(s: MatchState, p: Player) {
  p.actT += 1;
  const t = p.actT;
  const plan = p.plan;
  if (t <= FLY_THROW && plan) {
    const dir = dirOf(p.team);
    const dx = plan.tx - p.x, dz = plan.tz - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    // Near the goal line it stops and hovers for the throw.
    const pace = (dir * HALF_L - p.x) * dir > FLY_STOP ? FLY_PACE : 0;
    moveToward(p, (dx / d) * pace, (dz / d) * pace, 30);
    faceTo(p, dx / d, dz / d, 0.3);
    p.air = FLY_H * Math.min(1, t / FLY_UP);
    if (s.ball.owner !== p.i) { p.plan = null; p.actT = FLY_THROW; }
    else if (t === FLY_THROW) releaseKick(s, p);
    return;
  }
  // Coming down where it was thrown from.
  p.plan = null;
  p.vx *= 0.9; p.vz *= 0.9;
  p.air = FLY_H * clamp(1 - (t - FLY_THROW) / FLY_LAND, 0, 1);
  if (t >= p.actLen) { p.act = Act.None; p.air = 0; }
}

function stepTackle(s: MatchState, p: Player) {
  p.actT += 1;
  const b = s.ball;
  const c = b.owner >= 0 ? s.players[b.owner] : null;
  if (p.actT < TACKLE_AT) {
    // The lunge: his weight goes in at the ball, where it is about to be.
    const dx = b.x + b.vx * 0.12 - p.x, dz = b.z + b.vz * 0.12 - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    const pace = Math.max(LUNGE, Math.sqrt(p.vx * p.vx + p.vz * p.vz));
    moveToward(p, (dx / d) * pace, (dz / d) * pace, 46);
    faceTo(p, dx / d, dz / d, 0.3);
    return;
  }
  if (p.actT === TACKLE_AT && c && c.team !== p.team && c.act !== Act.Fly) {
    const d = dist(p.x, p.z, b.x, b.z);
    if (d < (standing(s, c) ? STILL_REACH + 0.1 : 1.55)) {
      // A ball out of his stride is there to be won; one at a man on the move isn't, so much.
      const exposed = clamp(speedOf(b) / 8, 0, 1) * 0.12;
      const going = Math.sqrt(c.vx * c.vx + c.vz * c.vz);
      // A man standing on the ball is asking for it to be taken.
      const still = standing(s, c) ? STILL_GIFT : 0;
      const chance = TACKLE_BASE + p.defend * 0.46 - c.dribble * 0.28 + exposed - Math.min(going, 8) * TACKLE_RUNNING + still - Math.max(0, s.skill[c.team] - 1) * KEEP_IT;
      const behind = c.hx * p.hx + c.hz * p.hz > 0.5;
      if (behind && rnd(s) < 0.22) {
        foul(s, p, c);
      } else if (rnd(s) < chance) {
        // Won: he comes away with it, or it squirts loose his way. The man who
        // lost it is knocked off his line, or off his feet if he was at a pace.
        c.cool = 34;
        const l0 = dist(p.x, p.z, c.x, c.z) || 1;
        const shoveX = (c.x - p.x) / l0, shoveZ = (c.z - p.z) / l0;
        c.beat = 26; c.beatX = (c.vx * 0.5 + shoveX * 2.6) / 2.4; c.beatZ = (c.vz * 0.5 + shoveZ * 2.6) / 2.4;
        b.owner = -1; b.last = p.i; b.kick = Kick.Tackle; b.kicker = p.i; b.to = -1; b.since = 14;
        s.teams[p.team].tackles += 1;
        charge(s, p.team, POWER_TACKLE);
        s.ev.push({ t: "tackle", p: p.i, won: true });
        if (going > 4 && rnd(s) < 0.3) fell(s, c, false);
        p.act = Act.None;
        if (rnd(s) < 0.6) take(s, p);
        else {
          const l = dist(p.x, p.z, c.x, c.z) || 1;
          const tx = (p.x - c.x) / l, tz = (p.z - c.z) / l, off = rndN(s) * 0.9, v = 3 + rnd(s) * 3.5;
          b.vx = (tx - tz * off) * v; b.vz = (tz + tx * off) * v;
          predict(s);
        }
      } else {
        p.cool = standing(s, c) ? 18 : 54;
        s.ev.push({ t: "tackle", p: p.i, won: false });
      }
    } else p.cool = 40;
    if (p.act !== Act.Tackle) return;
  }
  // Missed: his weight was going, and it takes him past.
  p.vx *= 0.975; p.vz *= 0.975;
  if (p.actT >= p.actLen) {
    p.act = Act.None;
    if (p.cool < 20) p.cool = 20;
    p.beat = 12; p.beatX = p.vx / 2.4; p.beatZ = p.vz / 2.4;
  }
}

/** His pace getting up from it (m/s). How far off the line of his leading leg a
 * slide still touches something, the leg's length once it is out, and the ticks in
 * which it can touch anything. */
const SLIDE_RISE = 1.4;
const SLIDE_LEG = 1.1;
const SLIDE_LIVE = 30;
/** After the touch (`p.sub`): it has gone to a team-mate, or it stayed with him. */
const SLIDE_BALL_GONE = 1, SLIDE_BALL_KEPT = 2;
/** `Player.sub` of a man knocked down by a slide: he sees stars. */
export const STUNNED = 5;

/** A team-mate a man on the ground can knock it to: in front of him or square,
 * near, nobody on him. */
function slideOutlet(s: MatchState, p: Player): Player | null {
  const b = s.ball;
  let best: Player | null = null, top = 16;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.role === "GK" || m.act === Act.Down || m.act === Act.Slide) continue;
    const dx = m.x - b.x, dz = m.z - b.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 4 || d >= top || (dx * p.hx + dz * p.hz) / d < -0.25) continue;
    let near = 1e9;
    for (const o of s.players) if (o.team !== m.team) near = Math.min(near, dist2(o.x, o.z, m.x, m.z));
    if (near < 9) continue;
    top = d; best = m;
  }
  return best;
}

/** He got the ball. The man who had it runs on past it, off his feet if the slide
 * took him too; the ball goes to a team-mate or stays with the slider. */
function slideWins(s: MatchState, p: Player, c: Player | null) {
  const b = s.ball;
  if (c) {
    b.owner = -1;
    c.cool = 50;
    c.beat = 44; c.beatX = (c.vx * 0.7) / 2.4; c.beatZ = (c.vz * 0.7) / 2.4;
    if (dist(p.x, p.z, c.x, c.z) < 1.5 && rnd(s) < 0.45) fell(s, c, false);
    s.teams[p.team].tackles += 1;
    charge(s, p.team, POWER_TACKLE);
    s.ev.push({ t: "tackle", p: p.i, won: true });
  }
  b.last = p.i; b.kick = Kick.Tackle; b.kicker = p.i; b.to = -1; b.since = 0; b.vy = 0;
  const m = slideOutlet(s, p);
  if (m && rnd(s) < 0.45 + p.defend * 0.35) {
    const dx = m.x + m.vx * 0.3 - b.x, dz = m.z + m.vz * 0.3 - b.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    const v = rollPace(d, 3), off = rndN(s) * 0.1;
    b.vx = ((dx - dz * off) / d) * v; b.vz = ((dz + dx * off) / d) * v;
    b.to = m.i;
    p.sub = SLIDE_BALL_GONE;
  } else {
    // Hooked in front of him: it rolls on as he stops, and he gets up on to it.
    const v = clamp(Math.sqrt(p.vx * p.vx + p.vz * p.vz) * 0.5, 2.6, 3.8), off = rndN(s) * 0.15;
    b.vx = (p.hx - p.hz * off) * v; b.vz = (p.hz + p.hx * off) * v;
    p.sub = SLIDE_BALL_KEPT;
  }
  predict(s);
  s.ev.push({ t: "kick", p: p.i, kind: Kick.Tackle, speed: 5 });
}

/** Where his leading foot is in the slide. */
function slideFoot(p: Player) {
  const out = Math.min(SLIDE_LEG, 0.5 + p.actT * 0.08);
  return { x: p.x + p.hx * out, z: p.z + p.hz * out };
}

/** Caught by a slide: down and seeing stars, the ball runs loose ahead of the slider. */
function stun(s: MatchState, p: Player, c: Player) {
  const b = s.ball;
  fell(s, c, true);
  c.actLen = STUN; c.sub = STUNNED; c.cool = STUN;
  c.vx = p.vx * 0.35; c.vz = p.vz * 0.35;
  b.owner = -1; b.last = p.i; b.kick = Kick.Tackle; b.kicker = p.i; b.to = -1; b.since = 0; b.vy = 0.6;
  const v = 3.6 + rnd(s) * 1.4, off = rndN(s) * 0.25;
  b.vx = (p.hx - p.hz * off) * v; b.vz = (p.hz + p.hx * off) * v;
  s.teams[p.team].tackles += 1;
  charge(s, p.team, POWER_TACKLE);
  s.ev.push({ t: "stun", p: c.i, by: p.i });
  s.ev.push({ t: "tackle", p: p.i, won: true });
  p.sub = SLIDE_BALL_KEPT;
  predict(s);
}

function stepSlide(s: MatchState, p: Player) {
  p.actT += 1;
  const b = s.ball;
  if (p.actT <= SLIDE_STEER && p.sub === 0) {
    // Still going down: he can lean it on to the ball, not change his mind.
    const pace = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
    const aim = slideAim(s, p, pace);
    if (aim) {
      const x = p.hx + (aim.x - p.hx) * 0.3, z = p.hz + (aim.z - p.hz) * 0.3;
      const l = Math.sqrt(x * x + z * z) || 1;
      p.hx = x / l; p.hz = z / l;
      p.vx = p.hx * pace; p.vz = p.hz * pace;
    }
  }
  if (p.actT > SLIDE_DRIVE) { p.vx *= 0.92; p.vz *= 0.92; }
  if (p.actT < SLIDE_LIVE && p.sub === 0 && p.plan === null) {
    // A round zone about his leading foot: whatever is in it is hit.
    const f = slideFoot(p);
    const c = b.owner >= 0 ? s.players[b.owner] : null;
    const theirs = c !== null && c.team !== p.team && !(c.role === "GK" && c.act !== Act.None) && c.act !== Act.Fly;
    if (theirs && (dist2(f.x, f.z, c.x, c.z) < SLIDE_HIT * SLIDE_HIT || dist2(f.x, f.z, b.x, b.z) < SLIDE_HIT * SLIDE_HIT)) stun(s, p, c);
    else if (b.owner < 0 && b.since > 6 && b.y < 0.6 && dist2(f.x, f.z, b.x, b.z) < SLIDE_HIT * SLIDE_HIT * 0.7) slideWins(s, p, null);
  }
  if (p.act === Act.Slide && p.actT >= p.actLen) {
    // The slide's own clip goes on into him getting up. Got nothing: he pays for it.
    const kept = p.sub === SLIDE_BALL_KEPT || p.sub === SLIDE_BALL_GONE;
    if (!kept) s.ev.push({ t: "whiff", p: p.i });
    p.act = Act.Getup; p.actT = 0; p.actLen = kept ? SLIDE_GETUP_KEEP : WHIFF_GETUP; p.sub = FROM_SLIDE; p.cool = kept ? 10 : 40;
  }
}

/** Through the back of him: on the beach nobody blows for it. He goes down,
 * the ball runs loose, and play goes on. */
function foul(s: MatchState, p: Player, c: Player) {
  s.teams[p.team].fouls += 1;
  s.ev.push({ t: "foul", p: p.i, on: c.i });
  fell(s, c, true);
  const b = s.ball;
  b.owner = -1; b.last = p.i; b.kick = Kick.Tackle; b.kicker = p.i; b.to = -1; b.since = 6;
  b.vx = p.hx * 3 + rndN(s); b.vz = p.hz * 3 + rndN(s); b.vy = 0;
  predict(s);
}

function stepFeint(s: MatchState, p: Player) {
  p.actT += 1;
  const t = p.actT;
  const right = { x: -p.hz * p.side, z: p.hx * p.side };
  if (p.sub === 0) {
    // Over the ball: hips one way, then away the other.
    const away = t > 16 ? 5.5 : 0;
    moveToward(p, p.hx * 3.5 - right.x * away, p.hz * 3.5 - right.z * away, 20);
  } else if (p.sub === 1) {
    // Drag back: stops, turns round.
    if (t < 14) moveToward(p, 0, 0, 22);
    else {
      if (t === 14) { p.hx = -p.hx; p.hz = -p.hz; }
      moveToward(p, p.hx * 5.5, p.hz * 5.5, 16);
    }
  } else if (p.sub === 2) {
    moveToward(p, right.x * 5.5 + p.hx * 2, right.z * 5.5 + p.hz * 2, 20);
  } else {
    // The roulette: round the defender.
    moveToward(p, p.hx * 3 + right.x * 3.5, p.hz * 3 + right.z * 3.5, 16);
  }
  if (t === 16) feintBites(s, p);
  if (t >= p.actLen || s.ball.owner !== p.i) p.act = Act.None;
}

function stepAct(s: MatchState, p: Player) {
  switch (p.act) {
    case Act.Kick: stepKick(s, p); break;
    case Act.Fly: stepFly(s, p); break;
    case Act.Tackle: stepTackle(s, p); break;
    case Act.Slide: stepSlide(s, p); break;
    case Act.Feint: stepFeint(s, p); break;
    case Act.Trap:
      p.actT += 1;
      p.vx *= 0.95; p.vz *= 0.95;
      // The human's man never stands waiting for the end of a clip.
      if (p.actT >= (p.i === s.user ? Math.min(p.actLen, 7) : p.actLen)) p.act = Act.None;
      break;
    case Act.Down:
      p.actT += 1;
      p.vx *= 0.88; p.vz *= 0.88;
      if (p.actT >= p.actLen) { p.act = Act.Getup; p.actT = 0; p.actLen = 38; }
      break;
    case Act.Getup:
      p.actT += 1;
      // Up out of a slide he is still going forward; off the floor he isn't.
      p.vx = p.sub === FROM_SLIDE ? p.hx * SLIDE_RISE : 0; p.vz = p.sub === FROM_SLIDE ? p.hz * SLIDE_RISE : 0;
      if (p.actT >= p.actLen) p.act = Act.None;
      break;
    case Act.Header:
    case Act.Volley:
      p.actT += 1;
      p.vx *= 0.94; p.vz *= 0.94;
      p.air = p.act === Act.Header ? 0.45 * clamp(1 - Math.abs(p.actT - 12) / 14, 0, 1) : 0;
      if (p.actT >= p.actLen) { p.act = Act.None; p.air = 0; }
      break;
    case Act.GkThrow:
    case Act.GkKick: {
      p.actT += 1;
      const contact = p.act === Act.GkKick ? 22 : 16;
      if (p.actT === contact && p.plan) {
        s.ball.y = p.act === Act.GkKick ? 0.5 : 1.3;
        s.ball.owner = p.i;
        releaseKick(s, p);
      }
      if (p.actT >= p.actLen) p.act = Act.None;
      break;
    }
    case Act.Celebrate:
    case Act.Dejected:
      p.actT += 1;
      break;
    default:
  }
}

/** The gait and the stride cycle: the ground he covers moves his legs on. */
function stride(p: Player, v: number, has: boolean) {
  const g = v < 0.5 ? Gait.Still
    : has && v < (p.gait === Gait.Walk ? WALK_DRIBBLE : WALK_DRIBBLE - 0.3) ? Gait.Walk
      : v > (p.gait === Gait.Sprint ? 5.6 : 6.1) ? Gait.Sprint : Gait.Run;
  p.gait = g;
  if (g === Gait.Still) return;
  p.cyc += (v * TICK) / STRIDE[g];
  if (p.cyc >= 1) p.cyc -= 1;
}

function stepPlayers(s: MatchState, inp: Pad) {
  const b = s.ball;
  const userP = s.user;
  const meets = receiver(s);
  const live = (inp.mx !== 0 || inp.mz !== 0) && !s.locked;
  for (const p of s.players) {
    if (p.cool > 0) p.cool -= 1;
    if (p.i === userP && s.tick <= s.tackleT && p.act === Act.None && p.cool === 0 && b.owner >= 0 && s.players[b.owner].team !== p.team && dist(p.x, p.z, b.x, b.z) < TACKLE_FROM) {
      startTackle(s, p);
      s.tackleT = 0;
    }
    if (p.role === "GK") stepKeeper(s, p);
    if (p.act !== Act.None && p.role === "GK" && (p.act === Act.Dive || p.act === Act.Catch || p.act === Act.Hold)) {
      p.x += p.act === Act.Dive ? 0 : p.vx * TICK;
      p.z += p.act === Act.Dive ? 0 : p.vz * TICK;
      continue;
    }
    if (p.act !== Act.None) stepAct(s, p);
    const free = p.act === Act.None;
    if (free) {
      if (p.beat > 0) {
        // Off balance: carried the wrong way for a moment.
        p.beat -= 1;
        moveToward(p, p.beatX * 2.4, p.beatZ * 2.4, 20);
      } else if (p === meets && !live) {
        // Until the thumb says otherwise he goes to the ball by himself.
        const q = meetPoint(s, p);
        steer(s, p, q.x, q.z, sprintOf(p));
      } else if (p.i === userP && !(s.set && s.set.taker === p.i) && (live || b.owner === p.i)) {
        const has = b.owner === p.i;
        const l = Math.sqrt(inp.mx * inp.mx + inp.mz * inp.mz);
        let ux = inp.mx / (l || 1), uz = inp.mz / (l || 1);
        // Steering roughly at a loose ball means steering at the ball.
        if (!has && b.owner < 0 && b.y < 1.3) {
          const dx = b.x + b.vx * 0.15 - p.x, dz = b.z + b.vz * 0.15 - p.z;
          const d = Math.sqrt(dx * dx + dz * dz) || 1;
          if (d < 6 && (ux * dx + uz * dz) / d > 0.1) {
            const nx = ux + (dx / d - ux) * 0.8, nz = uz + (dz / d - uz) * 0.8;
            const n = Math.sqrt(nx * nx + nz * nz) || 1;
            ux = nx / n; uz = nz / n;
          }
        }
        // The thumb is still down from the back pass: no walking it into his own net.
        if (has && p.role === "GK" && ux * dirOf(p.team) < 0 && (p.x + p.vx * 0.6) * dirOf(p.team) < -KEEPER_LINE) ux = 0;
        // Three gears, and no weight to speak of: arcade legs.
        const v = l === 0 ? 0 : inp.gear === 3 ? sprintOf(p) * (has ? 0.94 : 1) : inp.gear === 1 ? (has ? WALK_BALL : WALK) : has ? RUN * 0.93 : RUN;
        drive(p, ux, uz, v, USER_ACCEL, USER_BRAKE);
        if (l > 0) faceTo(p, ux, uz, 0.6);
      } else steer(s, p, p.tx, p.tz, p.want);
    }
    p.x += p.vx * TICK;
    p.z += p.vz * TICK;
    // Facing.
    const v2 = p.vx * p.vx + p.vz * p.vz;
    p.stamina = clamp(p.stamina + (v2 > 33 ? -STAMINA_DRAIN : v2 < 18 ? STAMINA_BACK : STAMINA_BACK * 0.3), 0, 1);
    p.cycPrev = p.cyc;
    if (p.act === Act.None) {
      // Only backing off slowly does he look one way and go another; running,
      // he faces where he runs, in a few ticks.
      if (p.faceBall && p.i !== userP && v2 < 10) {
        const dx = b.x - p.x, dz = b.z - p.z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        faceTo(p, dx / d, dz / d, 0.2);
      } else if (v2 > 0.4) {
        const v = Math.sqrt(v2);
        faceTo(p, p.vx / v, p.vz / v, 0.5);
      }
      stride(p, Math.sqrt(v2), b.owner === p.i);
    } else {
      p.gait = Gait.Still;
      if (p.act === Act.Slide && v2 > 1) {
        const v = Math.sqrt(v2);
        faceTo(p, p.vx / v, p.vz / v, 0.3);
      }
    }
  }
  // Keep apart.
  const ps = s.players;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    for (let j = i + 1; j < ps.length; j++) {
      const c = ps[j];
      const dx = a.x - c.x, dz = a.z - c.z;
      if (dx > BODY || dx < -BODY || dz > BODY || dz < -BODY) continue;
      const q = dx * dx + dz * dz;
      if (q >= BODY * BODY || q < 1e-6) continue;
      if (a.act === Act.Down || c.act === Act.Down || a.act === Act.Slide || c.act === Act.Slide || a.act === Act.Dive || c.act === Act.Dive || a.act === Act.Fly || c.act === Act.Fly) continue;
      const d = Math.sqrt(q);
      const push = BODY - d;
      const ux = dx / d, uz = dz / d;
      // A man with the ball runs into a body and pays for it: he gives way
      // and loses his pace, the defender holds his ground.
      const rival = a.team !== c.team;
      const aHas = rival && b.owner === a.i, cHas = rival && b.owner === c.i;
      // A keeper with it in his hands is a wall: nobody bundles him over his line.
      const aWall = a.role === "GK" && inHands(a), cWall = c.role === "GK" && inHands(c);
      const ka = aWall ? 0 : cWall ? 1 : aHas ? 0.85 : cHas ? 0.15 : 0.5;
      a.x += ux * push * ka; a.z += uz * push * ka;
      c.x -= ux * push * (1 - ka); c.z -= uz * push * (1 - ka);
      if (aHas) { a.vx *= 0.93; a.vz *= 0.93; }
      if (cHas) { c.vx *= 0.93; c.vz *= 0.93; }
    }
  }
  // The boards: nobody goes through them.
  for (const p of ps) {
    p.x = clamp(p.x, -HALF_L + 0.3, HALF_L - 0.3);
    p.z = clamp(p.z, -HALF_W + 0.35, HALF_W - 0.35);
    // The ball in his hands stays out in front of his line.
    if (p.role === "GK" && inHands(p)) {
      const line = -dirOf(p.team) * HALF_L;
      if ((p.x - line) * dirOf(p.team) < 0.7) p.x = line + dirOf(p.team) * 0.7;
    }
  }
}

const frac = (x: number) => x - Math.floor(x);
/** The cycle passed `t` this tick. */
const crossed = (a: number, b: number, t: number) => (a <= b ? a < t && t <= b : t > a || t <= b);

const inHands = (p: Player) => p.act === Act.Hold || p.act === Act.Catch || p.act === Act.GkThrow || p.act === Act.GkKick;

// --- the ball at his feet -----------------------------------------------------------------------------

function stepCarried(s: MatchState) {
  const b = s.ball;
  const p = s.players[b.owner];
  if (p.act === Act.Hold || p.act === Act.Catch || p.act === Act.GkThrow || p.act === Act.GkKick) {
    const up = p.act === Act.GkKick ? 0.9 : 1.05;
    b.x = p.x + p.hx * 0.32; b.z = p.z + p.hz * 0.32; b.y = up;
    b.vx = 0; b.vy = 0; b.vz = 0;
    return;
  }
  if (p.act === Act.Fly) {
    // In the arms, under the wings (the picture draws a man `air` × 1.4 up).
    const nx = p.x + p.hx * 0.5, nz = p.z + p.hz * 0.5;
    b.vx = (nx - b.x) / TICK; b.vz = (nz - b.z) / TICK; b.vy = 0;
    b.x = nx; b.z = nz; b.y = BALL_R + p.air * 1.4 + 0.45 * Math.min(1, p.air / FLY_H);
    return;
  }
  if (s.phase === Phase.Dead || s.phase === Phase.Kickoff) return;
  const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  const ux = v > 0.5 ? p.vx / v : p.hx, uz = v > 0.5 ? p.vz / v : p.hz;
  let nx: number, nz: number;
  if (p.act === Act.None && p.gait !== Gait.Still) {
    // Touch and roll. A touch sends it rolling on its own, in a straight line
    // and slowing, to where his foot lands on the stride's next contact; till
    // then nothing pulls it about. He turns: it rolls on as it was going until
    // his foot is at it again, and the next touch takes it the new way.
    const t1 = touchAt(p, false), t2 = touchAt(p, true);
    const d1 = frac(t1 - p.cyc), d2 = frac(t2 - p.cyc);
    const dphi = Math.min(d1, d2);
    const left = Math.min(0.7, (dphi * STRIDE[p.gait]) / Math.max(v, 1.5));
    const contact = crossed(p.cycPrev, p.cyc, t1) || (t2 !== t1 && crossed(p.cycPrev, p.cyc, t2));
    const fx = p.x + ux * FOOT_LEAD, fz = p.z + uz * FOOT_LEAD;
    const reach = dist(b.x, b.z, fx, fz);
    const turned = (ux * p.pux + uz * p.puz < 0.87 || p.gait !== p.touchGait) && p.touchLen - p.touch > 6 && reach < 1.1;
    if (reach > LOST_REACH && (contact || p.touch <= 0)) {
      // He turned away from it and it rolled out of his reach: it's loose.
      const w = Math.min(1, (p.touchLen - p.touch) / p.touchLen);
      const pace = (p.touchU / (p.touchLen * TICK)) * (1 + ROLL_DIES - 2 * ROLL_DIES * w);
      b.owner = -1; b.last = p.i; b.kick = Kick.None; b.since = 0;
      b.vx = p.tux * pace; b.vz = p.tuz * pace; b.vy = 0;
      p.cool = Math.max(p.cool, 10);
      predict(s);
      return;
    }
    if (contact || p.touch <= 0 || turned) {
      const off = touchFoot(p) * (p.gait === Gait.Walk ? 0.08 : 0.13);
      // Where the foot will be: the stride's own length on, whatever his pace
      // this tick (starting off, he'd tread on a ball sent by his first step).
      const ahead = dphi * STRIDE[p.gait] + FOOT_LEAD;
      const ex = p.x + ux * ahead - uz * off, ez = p.z + uz * ahead + ux * off;
      const dx = ex - b.x, dz = ez - b.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      p.touchX = b.x; p.touchZ = b.z;
      p.touchU = d; p.tux = d > 1e-4 ? dx / d : ux; p.tuz = d > 1e-4 ? dz / d : uz;
      p.pux = ux; p.puz = uz; p.touchGait = p.gait;
      p.touchLen = Math.max(2, Math.floor(left * HZ + 0.5)); p.touch = p.touchLen;
    }
    p.touch -= 1;
    const w = Math.min(1, (p.touchLen - p.touch) / p.touchLen);
    // Off the foot at one and a half times its mean pace, half of it left at the end.
    const along = p.touchU * (w * (1 + ROLL_DIES) - ROLL_DIES * w * w);
    nx = p.touchX + p.tux * along; nz = p.touchZ + p.tuz * along;
  } else if (p.act === Act.None || p.act === Act.Trap) {
    // Standing on it, or killing it: it comes to rest in front of his foot.
    const fx = p.x + p.hx * FOOT_LEAD, fz = p.z + p.hz * FOOT_LEAD;
    nx = b.x + (fx - b.x) * 0.3; nz = b.z + (fz - b.z) * 0.3;
    p.touchX = nx; p.touchZ = nz;
    // The first stride off it is a touch.
    p.touch = 0; p.touchLen = 1;
  } else if (p.act === Act.Kick || p.act === Act.Feint) {
    const lead = p.act === Act.Kick ? 0.55 : p.sub === 1 ? 0.3 : 0.42;
    const k = p.act === Act.Feint ? 0.28 : 0.5;
    nx = b.x + (p.x + ux * lead - b.x) * k; nz = b.z + (p.z + uz * lead - b.z) * k;
    p.touchX = nx; p.touchZ = nz; p.touch = 0; p.touchLen = 1;
  } else {
    nx = b.x; nz = b.z;
  }
  // The boards: he can't take it through them.
  nx = clamp(nx, -HALF_L + BALL_R + 0.05, HALF_L - BALL_R - 0.05); nz = clamp(nz, -HALF_W + BALL_R + 0.05, HALF_W - BALL_R - 0.05);
  b.vx = (nx - b.x) / TICK; b.vz = (nz - b.z) / TICK; b.vy = 0;
  // Brought down off the chest or the thigh, not teleported to his feet.
  b.x = nx; b.z = nz; b.y = b.y > BALL_R + 0.02 ? BALL_R + (b.y - BALL_R) * 0.8 : BALL_R;
  b.roll += Math.sqrt(b.vx * b.vx + b.vz * b.vz) * TICK / BALL_R;
  s.teams[p.team].possTicks += 1;
}

// --- contacts -----------------------------------------------------------------------------------------

function take(s: MatchState, p: Player) {
  const b = s.ball;
  const was = b.last;
  const speed = speedOf(b);
  // A pass reached its man: the passer's super strike gets nearer.
  if (b.last >= 0 && b.last !== p.i && s.players[b.last].team === p.team && s.players[b.last].role !== "GK" && (b.kick === Kick.Pass || b.kick === Kick.Through || b.kick === Kick.Lob)) charge(s, p.team, POWER_PASS);
  if (b.last >= 0 && s.players[b.last].team === p.team && (b.kick === Kick.Pass || b.kick === Kick.Through || b.kick === Kick.Lob || b.kick === Kick.Cross || b.kick === Kick.GkRoll || b.kick === Kick.GkPunt || b.kick === Kick.Throw || b.kick === Kick.Corner)) {
    s.teams[p.team].passesOk += 1;
  }
  if (was >= 0 && was !== p.i) s.prevTouch = was;
  if (s.poss !== p.team) s.lostAt[s.poss] = s.tick;
  b.owner = p.i; b.last = p.i; b.kick = Kick.None; b.to = -1; b.since = 0;
  b.vy = 0;
  // His first touch: it rolls from here to his next contact.
  p.touch = 0; p.touchLen = 1; p.touchX = b.x; p.touchZ = b.z;
  givePossession(s, p);
  toUser(s, p);
  for (const m of s.players) m.off = false;
  // Nobody stops to control it in front of an open goal: the shot comes at once.
  const finish = p.i !== s.user && inBox(p.x, p.z, dirOf(p.team));
  if (speed > 5 && p.act === Act.None && !finish) {
    p.act = Act.Trap; p.actT = 0; p.actLen = speed > 11 ? 20 : 14;
    p.side = p.hx * (b.z - p.z) - p.hz * (b.x - p.x) > 0 ? 1 : -1;
  }
  const w = s.want;
  s.want = null;
  if (w && p.i === s.user && s.tick <= s.wantT) {
    const press: Press = w.k === "shot" ? { k: "shot", power: w.power, curl: w.curl, chip: w.chip } : { k: w.k, power: w.power };
    userPress(s, p, { mx: s.wantX, mz: s.wantZ, gear: 0, sprint: false, press });
  }
}

/** The team-mate worth a header: near enough, up the pitch, with some room. */
function headedTo(s: MatchState, p: Player): Player | null {
  const dir = dirOf(p.team);
  let best: Player | null = null, top = 0;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.role === "GK" || m.act === Act.Down) continue;
    const d = dist(p.x, p.z, m.x, m.z);
    if (d < 3 || d > 12) continue;
    let open = 1e9;
    for (const o of s.players) if (o.team !== p.team) open = Math.min(open, dist(o.x, o.z, m.x, m.z));
    if (open < 3) continue;
    const v = Math.min(open, 8) + (m.x - p.x) * dir * 0.2 + 2;
    if (v > top) { top = v; best = m; }
  }
  return best;
}

/** Struck first time: on goal or away, whoever it is. */
function headOrVolley(s: MatchState, p: Player, foot: boolean) {
  const b = s.ball;
  const dir = dirOf(p.team);
  const x = p.x * dir;
  const human = p.i === s.user;
  const asked = human && s.wantShot > 0;
  b.last = p.i; b.kicker = p.i; b.since = 0; b.to = -1;
  b.owner = -1;
  p.act = foot ? Act.Volley : Act.Header; p.actT = 0; p.actLen = 26;
  p.cool = 14;
  b.fromX = b.x; b.fromZ = b.z;
  const want = human && s.tick <= s.wantT ? s.want : null;
  s.want = null;
  const elsewhere = want !== null && want.k !== "shot";
  const near = !elsewhere && (x > HALF_L - 11 || (asked && x > HALF_L - 18)) && Math.abs(p.z) < 9;
  const gx = dir * HALF_L;
  if (near) {
    const k = s.players.find((q) => q.team !== p.team && q.role === "GK");
    const aim = k ? (k.z > 0 ? -1 : 1) : 1;
    const tz = aim * (1.4 + rnd(s) * 1) + rndN(s) * (asked ? 0.9 : 1.6) * (1.2 - p.shot);
    const ty = foot ? 0.5 : 0.4 + rnd(s) * 1.7;
    const d = dist(b.x, b.z, gx, tz) || 1;
    const pace = (foot ? 20 : 12.5) + rnd(s) * 6 + (asked ? 3 : 0);
    const t = d / pace;
    b.vx = ((gx - b.x) / d) * pace; b.vz = ((tz - b.z) / d) * pace;
    b.vy = (ty - b.y) / t + 4.9 * t;
    b.kick = Kick.Shot;
    s.teams[p.team].shots += 1;
    if (Math.abs(tz) < GOAL_HALF) s.teams[p.team].onTarget += 1;
  } else {
    // Nodded on to a team-mate if one is there, else away from danger.
    const to = elsewhere ? bestMate(s, p, s.wantX, s.wantZ, want.k !== "pass") : x > -HALF_L + 8 ? headedTo(s, p) : null;
    if (to) {
      const d = dist(b.x, b.z, to.x, to.z) || 1;
      const pace = clamp(d / 0.95, 7, 15);
      const off = rndN(s) * 0.12;
      const ux = (to.x - b.x) / d, uz = (to.z - b.z) / d;
      b.vx = (ux - uz * off) * pace; b.vz = (uz + ux * off) * pace; b.vy = 3.6;
      b.to = to.i;
    } else {
      const pace = foot ? 12 : 8 + rnd(s) * 4;
      let ux = dir, uz = rndN(s);
      if (x < -8) uz += p.z > 0 ? 0.6 : -0.6;
      const l = Math.sqrt(ux * ux + uz * uz);
      ux /= l; uz /= l;
      b.vx = ux * pace; b.vz = uz * pace; b.vy = 1.5 + rnd(s) * 3;
    }
    b.kick = Kick.Header;
  }
  b.sx = 0; b.sy = 0; b.sz = 0;
  for (const m of s.players) m.off = false;
  predict(s);
  s.ev.push({ t: "kick", p: p.i, kind: foot ? Kick.Shot : Kick.Header, speed: speedOf(b) });
}

/** Blocks, interceptions and touches on the free ball. */
function contacts(s: MatchState) {
  const b = s.ball;
  if (b.inNet) return;
  const fast = speedOf(b);
  if (b.kick === Kick.Super && fast > 14 && b.y < 2) {
    // The super strike goes through people: whoever is in its way goes over.
    const by = b.last >= 0 ? s.players[b.last].team : -1;
    for (const p of s.players) {
      if (p.team === by || p.role === "GK" || p.act === Act.Down) continue;
      if (dist2(p.x, p.z, b.x, b.z) > 0.7) continue;
      fell(s, p, true);
      p.vx = b.vx * 0.12; p.vz = b.vz * 0.12;
      b.vx *= 0.88; b.vz *= 0.88;
      s.ev.push({ t: "blown", p: p.i });
      predict(s);
    }
    return;
  }
  const keeperBall = b.last >= 0 && s.players[b.last].role === "GK" && b.since < 26 && b.y > 0.5 && (b.kick === Kick.GkPunt || b.kick === Kick.Lob);
  let best: Player | null = null, top = 1e9;
  const passedBy = b.last >= 0 ? s.players[b.last].team : -1;
  for (const p of s.players) {
    // A keeper plays a team-mate's ball like anyone else, off the foot.
    if (p.role === "GK" && !(passedBy === p.team && b.last !== p.i && b.kick !== Kick.Header && b.kick !== Kick.Save)) continue;
    if (p.act === Act.Down || p.act === Act.Getup || p.act === Act.Slide) continue;
    if (p.i === b.last && b.since < 14) continue;
    if (p.cool > 0 && p.act === Act.Tackle) continue;
    // He just lost it: it isn't his to pick straight back up.
    if (p.beat > 0 && b.kick === Kick.Tackle) continue;
    // Out of the keeper's hands it goes over a man standing in front of him.
    if (keeperBall && p.team !== s.players[b.last].team) continue;
    const dx = b.x - p.x, dz = b.z - p.z;
    const q = dx * dx + dz * dz;
    if (q > 2.6) continue;
    const r = q + (p.i === b.to ? -0.6 : 0);
    if (r < top) { top = r; best = p; }
  }
  if (!best) return;
  const p = best;
  const d = Math.sqrt(top < 0 ? 0 : top);
  if (b.y < 0.75) {
    if (d > REACH + (p.i === b.to || p.i === s.user ? 0.55 : 0.25)) return;
    const mine = b.last >= 0 && s.players[b.last].team === p.team;
    // Closed down as he hit it: it comes off the man's shin and drops loose, it
    // doesn't arrive at his feet.
    if (!mine && b.since < 8 && fast > 4 && p.act !== Act.Tackle && p.act !== Act.Slide) {
      if (rnd(s) < 0.5) { p.cool = 10; return; } // It's past him before he gets a foot to it.
      b.vx = b.vx * 0.3 + rndN(s) * 2.5; b.vz = b.vz * 0.3 + rndN(s) * 2.5; b.vy = 0.5 + rnd(s) * 2;
      b.last = p.i; b.since = 2; b.kicker = p.i; b.to = -1; b.kick = Kick.Tackle;
      p.cool = 14;
      predict(s);
      s.ev.push({ t: "kick", p: p.i, kind: Kick.Tackle, speed: 5 });
      return;
    }
    if (fast > 13 && !mine) {
      // A hard ball at an opponent: it comes off him more often than he stops it.
      const stop = clamp(0.62 + p.defend * 0.25 - (fast - 13) * 0.045, 0.1, 0.9);
      if (b.kick === Kick.Shot || rnd(s) > stop) {
        const ux = rndN(s), uz = rndN(s);
        b.vx = b.vx * -0.25 + ux * 4; b.vz = b.vz * -0.25 + uz * 5; b.vy = 1 + rnd(s) * 3.5;
        b.last = p.i; b.since = 0; b.kicker = p.i; b.to = -1;
        if (b.kick !== Kick.Shot) b.kick = Kick.Tackle;
        predict(s);
        s.ev.push({ t: "kick", p: p.i, kind: Kick.Tackle, speed: 6 });
        p.cool = 12;
        return;
      }
    }
    // A low cross in the box is a first-time chance.
    const dir = dirOf(p.team);
    const box = inBox(p.x, p.z, dir) && Math.abs(p.z) < 8 && (b.kick === Kick.Cross || b.kick === Kick.Corner || b.kick === Kick.Save) && mine === (b.kick !== Kick.Save);
    if (box && b.y > 0.3) {
      headOrVolley(s, p, true);
      return;
    }
    if (p.act === Act.Kick) return;
    // A poor first touch off a hot pass.
    if (fast > 12 && !(mine && p.i === s.user) && rnd(s) > 0.55 + p.dribble * 0.4) {
      b.vx = b.vx * 0.3 + rndN(s) * 3; b.vz = b.vz * 0.3 + rndN(s) * 3; b.vy = 1;
      b.last = p.i; b.since = 2; b.kick = Kick.None;
      p.cool = 16;
      predict(s);
      return;
    }
    take(s, p);
    return;
  }
  if (b.y < 2.75 && d < 1.3) {
    if (b.since < 6) return;
    // Nobody on him: he brings it down, chest or thigh, however it comes.
    let alone = true;
    for (const o of s.players) {
      if (o.team !== p.team && o.role !== "GK" && dist(o.x, o.z, b.x, b.z) < (p.i === b.to ? 1.3 : 1.8)) alone = false;
    }
    const ours = b.last >= 0 && s.players[b.last].team === p.team;
    const crossed = b.kick === Kick.Cross || b.kick === Kick.Corner;
    const chance = crossed && inBox(p.x, p.z, dirOf(p.team)) && Math.abs(p.z) < 8;
    if (alone && !(chance && ours) && (p.act === Act.None || p.act === Act.Trap)) {
      if (b.y < 2.1 && fast < 25) {
        take(s, p);
        return;
      }
      // It is coming down to him: he waits for it rather than heading it at nobody.
      if (b.vy < 0) return;
    }
    if (d > 1.05) return;
    // The nearest of each side jumps: the better one gets there first.
    let rival: Player | null = null, rv = 1.5;
    for (const o of s.players) {
      if (o.team === p.team || o.role === "GK") continue;
      const e = dist(o.x, o.z, b.x, b.z);
      if (e < rv) { rv = e; rival = o; }
    }
    let win = p;
    // The man it was hit to knows it's coming: he has the better of the jump.
    const edge = rival && rival.i === b.to ? 0.17 : p.i === b.to ? -0.17 : 0;
    if (rival && rnd(s) < 0.45 + edge + (rival.defend - p.defend) * 0.5) win = rival;
    const high = b.y > 1.35;
    headOrVolley(s, win, !high);
  }
}

// --- rules ------------------------------------------------------------------------------------------

function laws(s: MatchState) {
  const b = s.ball;
  if (s.phase !== Phase.Play || b.owner >= 0) return;
  const inMouth = Math.abs(b.z) < GOAL_HALF - BALL_R && b.y < GOAL_H - BALL_R;
  if (Math.abs(b.x) > HALF_L + BALL_R) {
    if (inMouth || b.inNet) {
      if (!b.inNet) {
        b.inNet = true;
        s.ev.push({ t: "net" });
        scored(s, b.x > 0 ? 0 : 1);
      }
      return;
    }
    // Not through the mouth: the boards had it (core `walls`); this is only a net under them.
    ballAt(b, Math.sign(b.x) * (HALF_L - 0.5), BALL_R, clamp(b.z, -HALF_W + 0.5, HALF_W - 0.5));
    b.vx = 0; b.vz = 0;
    predict(s);
    return;
  }
  if (Math.abs(b.z) > HALF_W + 0.5) {
    b.z = Math.sign(b.z) * (HALF_W - 0.5); b.vz = 0;
    predict(s);
  }
}

function runRestart(s: MatchState, inp: Pad) {
  const set = s.set!;
  const b = s.ball;
  set.t += 1;
  const t = s.players[set.taker];
  const spot = set.kind === "kickoff" ? { x: t.team === 0 ? -0.5 : 0.5, z: 0 } : { x: set.x, z: set.z };
  const dx = spot.x - t.x, dz = spot.z - t.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  // The ball is back on its spot.
  if (set.t === 45 || (set.t < 45 && d < 2)) ballAt(b, set.x, BALL_R, set.z);
  if (set.kind === "throw" && set.ready) b.y = 2.05;
  if (!set.ready) {
    t.tx = spot.x; t.tz = spot.z; t.want = d > 6 ? 6.5 : 4.2;
    if (d < 0.5 && set.t > SET_MIN * 0.6) {
      set.ready = true;
      t.vx = 0; t.vz = 0;
      const gx = dirOf(t.team) * HALF_L;
      const l = dist(t.x, t.z, gx, 0) || 1;
      t.hx = (gx - t.x) / l; t.hz = -t.z / l;
      if (set.kind === "throw") { t.hx = 0; t.hz = -Math.sign(set.z); }
      b.owner = t.i;
      ballAt(b, set.x + t.hx * 0.45, set.kind === "throw" ? 2.05 : BALL_R, set.z + t.hz * 0.45);
      b.owner = t.i;
      s.ev.push({ t: "whistle", n: 1 });

    }
    return;
  }
  t.want = 0;
  // The swipe scene has it: the match waits for the outcome, and has no clock
  // of its own on it. No outcome (the scene failed): it is played right here.
  if (set.scene >= 0) {
    if (inp.press?.k !== "scene") return;
    set.scene = -1;
    set.t = SET_MIN;
    return;
  }
  const human = s.user === t.i;
  if (human) {
    if (inp.mx !== 0 || inp.mz !== 0) s.idle = 0;
    if (set.t > SET_MIN + USER_WAIT) goSet(s, t);
    else if (inp.press) {
      const was = t.act;
      userPress(s, t, inp);
      if (t.act !== was) startPlay(s);
    }
    return;
  }
  if (set.t > SET_MIN + 30) goSet(s, t);
}

/** The beach has no swipe scenes. */
export function sceneOf(_s: MatchState): SceneKick | null {
  return null;
}

function goSet(s: MatchState, t: Player) {
  takeSetPiece(s, t, s.set!);
  startPlay(s);
}

function startPlay(s: MatchState) {
  s.phase = Phase.Play;
  s.phaseT = 0;
  s.set = null;
  s.poss = s.players[s.ball.owner >= 0 ? s.ball.owner : 0].team;
}

/** Who a pass goes to with the stick as it is now (for the mark on the pitch). */
export function passTarget(s: MatchState, mx: number, mz: number): number {
  if (s.user < 0) return -1;
  const p = s.players[s.user];
  if (s.ball.owner !== p.i && !(s.set && s.set.taker === p.i && s.set.ready)) return -1;
  const l = Math.sqrt(mx * mx + mz * mz);
  const m = bestMate(s, p, l > 0.2 ? mx / l : 0, l > 0.2 ? mz / l : 0, false);
  return m ? m.i : -1;
}

// --- the tick ---------------------------------------------------------------------------------------

export function stepMatch(s: MatchState, input: Input) {
  const inp = padOf(input);
  s.tick += 1;
  s.phaseT += 1;
  s.ev.length = 0;
  if (s.phase === Phase.FullTime) {
    stepPlayers(s, NO_PAD);
    return;
  }
  if (s.wantShot > 0) s.wantShot -= 1;
  s.idle = inp.mx !== 0 || inp.mz !== 0 || inp.press ? 0 : s.idle + 1;
  s.contain = false;
  readStick(s, inp);

  if (s.phase === Phase.Play) s.clock += CLOCK_RATE;

  if (s.phase === Phase.Goal) {
    celebrate(s);
    stepPlayers(s, NO_PAD);
    stepBall(s);
    if (s.phaseT >= GOAL_PAUSE) {
      const g = s.lastGoal!;
      if (s.golden || s.clock >= s.length) {
        fullTime(s);
        return;
      }
      resetAfterGoal(s);
      restart(s, "kickoff", g.team === 0 ? 1 : 0, 0, 0);
      lineUp(s);
    }
    return;
  }

  // Brains.
  if (s.tick % 6 === 0) { thinkTeam(s, 0, SLOTS[0]); thinkTeam(s, 1, SLOTS[1]); }
  for (const p of s.players) {
    const slot = SLOTS[p.team][p.slot];
    if (p.role === "GK") { thinkPlayer(s, p, slot); continue; }
    // The man on the ball re-reads it every few ticks, the rest a few times a second.
    // A sharper side sees things sooner.
    const sharp = s.skill[p.team];
    const every = sharp < 1 ? 17 : sharp > 1 ? 9 : 12;
    if (((s.tick + p.i * 3) % every === 0 || (p.duty === 1 && s.tick % 3 === 0)) && p.act === Act.None) thinkPlayer(s, p, slot);
  }

  if (s.phase === Phase.Dead || s.phase === Phase.Kickoff) {
    runRestart(s, inp);
  } else {
    const b = s.ball;
    if (b.owner >= 0 && b.owner !== s.user && (s.tick + b.owner) % 6 === 0) {
      const c = s.players[b.owner];
      if (c.act === Act.None && c.role !== "GK" && b.since > 8) thinkCarrier(s, c);
      else if (c.act === Act.None && c.role === "GK") thinkCarrier(s, c);
    }
    if (b.owner >= 0) {
      b.since += 1;
    }
    for (const p of s.players) {
      if (p.act === Act.None && p.role !== "GK") thinkTackle(s, p);
    }
    userAutoSwitch(s);
    if (s.user >= 0 && inp.press) userPress(s, s.players[s.user], inp);
  }

  stepPlayers(s, inp);

  if (s.ball.owner >= 0) stepCarried(s);
  else if (s.phase === Phase.Play) {
    stepBall(s);
    assistPass(s);
  }
  if (s.phase === Phase.Play && s.ball.owner < 0) contacts(s);
  laws(s);

  if (s.phase !== Phase.Play) return;
  const level = s.teams[0].goals === s.teams[1].goals;
  if (!s.golden && s.clock >= s.length) {
    if (!level) fullTime(s);
    else {
      // Level: the next goal wins it.
      s.golden = true;
      s.ev.push({ t: "golden" });
    }
  } else if (s.golden && s.clock >= s.length + GOLDEN_SECONDS) fullTime(s);
}

function fullTime(s: MatchState) {
  s.phase = Phase.FullTime;
  s.phaseT = 0;
  s.ev.push({ t: "whistle", n: 3 });
  const a = s.teams[0].goals, c = s.teams[1].goals;
  for (const p of s.players) {
    p.plan = null;
    p.want = 0; p.tx = p.x; p.tz = p.z;
    if (a === c) p.act = Act.None;
    else p.act = (p.team === 0) === (a > c) ? Act.Celebrate : Act.Dejected;
    p.actT = 0;
  }
}

function celebrate(s: MatchState) {
  const g = s.lastGoal!;
  for (const p of s.players) {
    if (p.team === g.team) {
      if (p.i === g.p) {
        if (s.phaseT === 1) {
          const out = Math.sign(p.z || 1);
          p.tx = dirOf(p.team) * (HALF_L - 6);
          p.tz = out * (HALF_W - 4);
        }
        p.want = 6.5;
        if (dist(p.x, p.z, p.tx, p.tz) < 2 && p.act !== Act.Celebrate) { p.act = Act.Celebrate; p.actT = 0; }
      } else if (p.role !== "GK") {
        if (g.p >= 0) { const c = s.players[g.p]; p.tx = c.x; p.tz = c.z; }
        p.want = dist(p.x, p.z, p.tx, p.tz) > 3 ? 5.5 : 0;
      }
    } else if (p.act === Act.None) {
      p.want = 0;
      if (s.phaseT === 30 && p.role !== "GK" && dist(p.x, p.z, s.ball.x, s.ball.z) < 30) { p.act = Act.Dejected; p.actT = 0; }
    }
  }
}

function resetAfterGoal(s: MatchState) {
  const b = s.ball;
  ballAt(b, 0, BALL_R, 0);
  b.inNet = false; b.owner = -1; b.last = -1;
  for (const p of s.players) {
    if (p.act === Act.Celebrate || p.act === Act.Dejected) p.act = Act.None;
    p.air = 0;
  }
}

/** The clock counts down; in the golden goal it counts what's left of it. */
export const clockText = (s: MatchState) => {
  const left = Math.max(0, s.golden ? s.length + GOLDEN_SECONDS - s.clock : s.length - s.clock);
  const whole = Math.ceil(left - 1e-9);
  const m = Math.floor(whole / 60);
  const sec = whole - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};
