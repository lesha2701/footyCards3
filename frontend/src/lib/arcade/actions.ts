/** What a footballer does with the ball: the kicks (planned at the windup,
 * released at the contact), tackles and feints. The brain and the human call
 * the same functions, so both play by the same physics and the same odds. */
import {
  Act, BALL_R, BOOMERANG_OUT, BOX_D, FLY_LAND, FLY_THROW, BOX_HALF, GOAL_H, GOAL_HALF, HALF_L, HALF_W, HOP_PACE, HOP_UP, Kick, ROLL_DECEL, SPIRAL_PACE, SPIRAL_PUSH, TICK, TRICK_OF_SLOT, Trait, Trick,
  clamp, dirOf, dist, launch, predict, rnd, rndN,
  type Feint, type KickPlan, type MatchState, type Player,
} from "./core";

/** His top speed (m/s): tired legs lose up to a sixth of it. */
export const sprintOf = (p: Player) => (6.3 + p.pace * 1.2) * (0.84 + 0.16 * Math.min(1, p.stamina / 0.35)) * (p.boost > 0 ? 1.28 : 1);

/** Windups: ticks from the decision to the foot meeting the ball. */
const WINDUP: Partial<Record<Kick, number>> = {
  [Kick.Pass]: 9, [Kick.Through]: 10, [Kick.Lob]: 13, [Kick.Cross]: 14, [Kick.Shot]: 13, [Kick.Clear]: 11, [Kick.Throw]: 28, [Kick.Corner]: 24, [Kick.Super]: 20,
};
/** The super strike's pace (m/s): nobody stops that with his shin. */
export const SUPER_PACE = 30;
/** How long the rest of the kick's move takes. */
const FOLLOW = 14;
export const GOAL_X = HALF_L;
/** Opponents closer than this (m) hurry him. */
const PRESSURE = 3.2;

export function nearestOpp(s: MatchState, p: Player): { o: Player | null; d: number } {
  let o: Player | null = null;
  let d = 1e9;
  for (const q of s.players) {
    if (q.team === p.team || q.role === "GK") continue;
    const e = dist(p.x, p.z, q.x, q.z);
    if (e < d) { d = e; o = q; }
  }
  return { o, d };
}

const pressureOn = (s: MatchState, p: Player) => clamp(1 - nearestOpp(s, p).d / PRESSURE, 0, 1);

/** Starts the kick: the windup runs in `stepKick`. */
export function startKick(s: MatchState, p: Player, plan: KickPlan) {
  plan.err *= 2 - s.skill[p.team] * (p.trait === Trait.Playmaker ? 1.15 : 1);
  // The other side takes note of what hurts.
  const seen = s.scout[p.team === 0 ? 1 : 0];
  if (plan.kind === Kick.Through) seen.through += 1;
  if (plan.kind === Kick.Shot || plan.kind === Kick.Super) seen.threat[p.slot] += 1.5;
  p.plan = plan;
  p.act = Act.Kick;
  p.actT = 0;
  p.actLen = (WINDUP[plan.kind] ?? 10) + FOLLOW;
  // Strikes with the foot on the side of the ball's way, mostly the right.
  const ux = plan.tx - p.x, uz = plan.tz - p.z;
  const cross = p.hx * uz - p.hz * ux;
  p.side = plan.kind === Kick.Throw ? 1 : cross < -2 ? -1 : cross > 6 && rnd(s) < 0.2 ? -1 : 1;
  const b = s.ball;
  if (plan.to >= 0) b.to = plan.to;
}

/** The super strike, whatever his trick: «Жало» takes off with the ball first
 * (`stepFly`), the others strike at once. */
export function startSuper(s: MatchState, p: Player, aim: number) {
  const plan = planSuper(s, p, aim);
  if ((p.trick || TRICK_OF_SLOT[p.slot]) !== Trick.Fly) {
    startKick(s, p, plan);
    return;
  }
  s.scout[p.team === 0 ? 1 : 0].threat[p.slot] += 1.5;
  p.plan = plan;
  p.act = Act.Fly;
  p.actT = 0;
  p.actLen = FLY_THROW + FLY_LAND;
  p.cool = 0;
  s.ev.push({ t: "fly", p: p.i });
}

export const windupOf = (p: Player) => (p.plan ? (WINDUP[p.plan.kind] ?? 10) : 10);

/** Everyone past the second-last defender when the ball is played. */
export function offsideLine(s: MatchState, team: 0 | 1): number {
  const dir = dirOf(team);
  let a = -1e9, b = -1e9;
  for (const q of s.players) {
    if (q.team === team) continue;
    const v = q.x * dir;
    if (v > a) { b = a; a = v; } else if (v > b) b = v;
  }
  return Math.max(b, 0);
}

function clearOffside(s: MatchState) {
  for (const m of s.players) m.off = false;
}

/** The foot meets the ball. */
export function releaseKick(s: MatchState, p: Player) {
  const plan = p.plan;
  const b = s.ball;
  if (!plan) return;
  p.plan = null;
  if (b.owner !== p.i && !(b.owner < 0 && dist(p.x, p.z, b.x, b.z) < 1.6)) return;
  const d = dist(b.x, b.z, plan.tx, plan.tz);
  const shot = plan.kind === Kick.Shot || plan.kind === Kick.Super;
  // The human's passes are helped on their way, and so kept tidier at the foot.
  const spread = ((shot ? plan.err * 2.8 : plan.err) * (!shot && p.i === s.user ? 0.5 : 1) * d) / 10;
  const ex = spread * rndN(s), ez = spread * rndN(s);
  const t = shot
    ? { ...plan, tz: plan.tz + ez, ty: Math.max(0.12, plan.ty + spread * 0.5 * rndN(s)) }
    : { ...plan, tx: plan.tx + ex, tz: plan.tz + ez };
  b.owner = -1; b.last = p.i; b.kick = plan.kind; b.kicker = p.i; b.since = 0;
  b.fromX = b.x; b.fromZ = b.z;
  if (b.y < BALL_R) b.y = BALL_R;
  launch(s, t);
  b.to = plan.to;
  // A cross hit into a man closing it down comes off him, usually behind.
  if (plan.kind === Kick.Cross) {
    const q = nearestOpp(s, p);
    if (q.o && q.d < 2.8 && rnd(s) < 0.42) {
      const dir = dirOf(p.team);
      b.last = q.o.i; b.kicker = q.o.i; b.kick = Kick.Tackle; b.to = -1; b.since = 0;
      b.vx = dir * (7 + rnd(s) * 6); b.vz = Math.sign(p.z || 1) * (rnd(s) * 3 - 1); b.vy = 2 + rnd(s) * 3.5;
      b.sx = 0; b.sy = 0; b.sz = 0;
    }
  }
  const passing = plan.kind === Kick.Pass || plan.kind === Kick.Through || plan.kind === Kick.Lob || plan.kind === Kick.Cross || plan.kind === Kick.GkRoll || plan.kind === Kick.GkPunt;
  clearOffside(s);
  // No offside on the beach.
  if (passing) s.teams[p.team].passes += 1;
  if (plan.kind === Kick.Super) {
    spend(s, p.team);
    s.teams[p.team].supers += 1;
    const trick = p.trick || TRICK_OF_SLOT[p.slot] || Trick.Cannon;
    b.trick = trick; b.trickT = 0; b.aimX = t.tx; b.aimZ = t.tz;
    if (trick === Trick.Cannon) {
      // Straight and flat: whoever is in its way goes over.
      b.vy = Math.min(b.vy, 0.6);
      b.sx = 0; b.sy = 0; b.sz = 0;
    } else if (trick === Trick.Zigzag) {
      b.sx = 0; b.sy = 0; b.sz = 0;
      b.vy = Math.min(b.vy, 0.8);
      b.trickV = b.vz;
    } else if (trick === Trick.Hop) {
      // Low and bouncy: it hops at the goal, the keeper never knows where it lands.
      const l = Math.sqrt(b.vx * b.vx + b.vz * b.vz) || 1;
      b.vx = (b.vx / l) * HOP_PACE; b.vz = (b.vz / l) * HOP_PACE; b.vy = HOP_UP;
      b.sx = 0; b.sy = 0; b.sz = 0;
    } else if (trick === Trick.Spiral) {
      // Along its line, corkscrewing round it.
      const l = Math.sqrt(b.vx * b.vx + b.vz * b.vz) || 1;
      b.vx = (b.vx / l) * SPIRAL_PACE; b.vz = (b.vz / l) * SPIRAL_PACE;
      // From the bottom of the turn: across first, then up and over.
      b.trickV = b.vz; b.trickA = SPIRAL_PUSH; b.trickB = 0; b.vz += SPIRAL_PUSH; b.vy = 0.8;
      b.sx = 0; b.sy = 0; b.sz = 0;
    } else if (trick === Trick.Fly) {
      // Thrown down from the air at the corner: no spin, straight in.
      b.sx = 0; b.sy = 0; b.sz = 0;
    } else if (trick === Trick.Boomerang) {
      // Out wide first (inwards from near a board), then back on to the goal.
      const out = Math.abs(p.z) > 6 ? (p.z > 0 ? -1 : 1) : p.z >= 0 ? 1 : -1;
      b.vz += out * BOOMERANG_OUT;
      b.sx = 0; b.sy = 0; b.sz = 0;
    } else {
      // Up it goes, slowly on its way: the meteor comes down at the top.
      b.vx *= 0.3; b.vz *= 0.3; b.vy = 10;
      b.sx = 0; b.sy = 0; b.sz = 0;
      b.trickV = 0;
    }
    s.ev.push({ t: "super", p: p.i, trick });
  }
  if (shot) {
    const tm = s.teams[p.team];
    tm.shots += 1;
    if (Math.abs(t.tz) < GOAL_HALF && t.ty < GOAL_H) {
      tm.onTarget += 1;
      if (plan.kind === Kick.Shot) charge(s, p.team, POWER_SHOT);
    }
  }
  predict(s);
  s.ev.push({ t: "kick", p: p.i, kind: plan.kind, speed: plan.speed });
  p.cool = 16;
}

// --- the super strike's charge ------------------------------------------------------------------

/** What fills a side's charge: a pass that reaches its man, a tackle won, a shot on target.
 * About two or three super strikes a match for a side that plays well. */
export const POWER_PASS = 0.05;
export const POWER_TACKLE = 0.08;
export const POWER_SHOT = 0.1;
/** After a super strike nothing charges for this long (ticks). */
export const SUPER_REST = 900;

/** Adds to a side's charge; full, everybody is told. Each man carries a copy
 * (`Player.power`) for the brain and the screen. */
export function charge(s: MatchState, team: 0 | 1, k: number) {
  const was = s.energy[team];
  if (was >= 1 || s.tick - s.spentAt[team] < SUPER_REST) return;
  const now = Math.min(1, was + k);
  s.energy[team] = now;
  for (const m of s.players) if (m.team === team) m.power = m.role === "GK" ? 0 : now;
  if (now >= 1) s.ev.push({ t: "charged", team });
}

function spend(s: MatchState, team: 0 | 1) {
  s.energy[team] = 0;
  s.spentAt[team] = s.tick;
  for (const m of s.players) if (m.team === team) m.power = 0;
}

// --- plans ----------------------------------------------------------------------------------------

/** The pace that gets a ball rolling `d` metres to arrive at `end` m/s. */
export const rollPace = (d: number, end: number) => Math.sqrt(end * end + 2 * ROLL_DECEL * d);

/** How long a ball takes to roll d from pace v. */
export const rollTime = (v: number, d: number) => {
  const q = v * v - 2 * ROLL_DECEL * d;
  return q <= 0 ? v / ROLL_DECEL : (v - Math.sqrt(q)) / ROLL_DECEL;
};

/** How safely a ball rolls from him to (x, z): above 0 it gets there first. */
export function laneMargin(s: MatchState, p: Player, x: number, z: number, pace: number): number {
  const d = dist(p.x, p.z, x, z) || 1;
  let worst = 9;
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const dx = x - p.x, dz = z - p.z;
    const u = clamp(((o.x - p.x) * dx + (o.z - p.z) * dz) / (d * d), 0.05, 1);
    const along = d * u;
    const time = rollTime(pace, along);
    const off = dist(p.x + dx * u, p.z + dz * u, o.x, o.z);
    // He has to read it first, and he comes from a stand.
    const m = off - 0.9 - Math.max(0, time - 0.25) * sprintOf(o) * 0.74;
    if (m < worst) worst = m;
  }
  return worst;
}

export function planPass(s: MatchState, p: Player, m: Player, power: number): KickPlan {
  const d0 = dist(p.x, p.z, m.x, m.z);
  const pace = clamp(rollPace(d0, 6.5 + power * 8), 9, 26);
  const t = rollTime(pace, d0);
  // Into his feet where he'll be.
  const tx = clamp(m.x + m.vx * t * 0.8, -HALF_L + 1, HALF_L - 1);
  const tz = clamp(m.z + m.vz * t * 0.8, -HALF_W + 1, HALF_W - 1);
  const d = dist(p.x, p.z, tx, tz);
  return {
    kind: Kick.Pass, tx, ty: 0, tz, speed: clamp(rollPace(d, 6.5 + power * 8), 9, 26), curl: 0, to: m.i, ground: true,
    err: 0.08 + (1 - p.pass) * 0.32 + pressureOn(s, p) * 0.14 + (d > 16 ? 0.06 : 0),
  };
}

/** Into the space ahead of the runner. */
export function planThrough(s: MatchState, p: Player, m: Player, power: number): KickPlan {
  const dir = dirOf(p.team);
  const lead = 3 + power * 4;
  const vl = Math.sqrt(m.vx * m.vx + m.vz * m.vz);
  const ux = vl > 1 ? m.vx / vl : dir, uz = vl > 1 ? m.vz / vl : 0;
  const fwdx = Math.max(ux * dir, 0.35) * dir;
  const tx = clamp(m.x + fwdx * lead, -HALF_L + 1.5, HALF_L - 1.5);
  const tz = clamp(m.z + uz * lead * 0.7, -HALF_W + 1, HALF_W - 1);
  const d = dist(p.x, p.z, tx, tz);
  return {
    kind: Kick.Through, tx, ty: 0, tz, speed: clamp(rollPace(d, 4), 9, 24), curl: 0, to: m.i, ground: true,
    err: 0.1 + (1 - p.pass) * 0.32 + pressureOn(s, p) * 0.16,
  };
}

/** A high ball: to a man, or a spot. */
export function planLob(s: MatchState, p: Player, tx: number, tz: number, to: number, power: number): KickPlan {
  const d = dist(p.x, p.z, tx, tz);
  return {
    kind: Kick.Lob, tx, ty: 0.9, tz, speed: clamp(d * (0.44 - power * 0.1) + 5, 9, 22), curl: 0, to, ground: false,
    err: 0.12 + (1 - p.pass) * 0.32 + pressureOn(s, p) * 0.16,
  };
}

/** Into the box from wide: swings towards the goal off the far foot. */
export function planCross(s: MatchState, p: Player, tx: number, tz: number, to: number, power: number, kind: Kick = Kick.Cross): KickPlan {
  const d = dist(p.x, p.z, tx, tz);
  const swing = (p.z > 0 ? 1 : -1) * dirOf(p.team) * 16;
  return {
    kind, tx, ty: 1.9, tz, speed: clamp(d * 0.5 + 8 + power * 4, 13, 24), curl: swing, to, ground: false,
    err: 0.14 + (1 - p.pass) * 0.3 + pressureOn(s, p) * 0.2,
  };
}

/** `aim` −1..1 across the goal, `power` 0..1, `curl` −1..1, `chip`. */
export function planShot(s: MatchState, p: Player, aim: number, power: number, curl: number, chip: boolean): KickPlan {
  const dir = dirOf(p.team);
  const gx = dir * GOAL_X;
  const tz = aim * (GOAL_HALF - 0.32);
  const d = dist(p.x, p.z, gx, tz);
  const ux = (gx - p.x) / (d || 1), uz = (tz - p.z) / (d || 1);
  const facing = clamp(p.hx * ux + p.hz * uz, -1, 1);
  const hurry = pressureOn(s, p);
  let err = 0.09 + (1 - p.shot) * 0.34 + hurry * 0.16 + clamp(0.5 - facing, 0, 1.5) * 0.1 + power * power * 0.09;
  if (Math.abs(curl) > 0.2) err *= 0.9;
  // The AI aims at corners a thumb can't: it pays for that in accuracy.
  if (p.i !== s.user) err *= 1.55;
  if (chip) {
    return {
      kind: Kick.Shot, tx: gx, ty: 1.5, tz, speed: clamp(d * 0.6, 7, 14), curl: 0, to: -1, err: err * 1.3, ground: false,
    };
  }
  const speed = 13.5 + power * (10 + p.shot * 6);
  // Low when placed, rising when struck; a full-power one can go over.
  const ty = clamp(0.25 + power * power * 1.55 + d * 0.012, 0.2, 2.3);
  return {
    kind: Kick.Shot, tx: gx + dir * 0.4, ty, tz, speed, curl: curl * 34, to: -1, err, ground: false,
  };
}

/** The super strike: flat, at a corner, at a pace no keeper reads. */
export function planSuper(s: MatchState, p: Player, aim: number): KickPlan {
  const dir = dirOf(p.team);
  const gx = dir * GOAL_X;
  const tz = clamp(aim, -1, 1) * (GOAL_HALF - 0.45);
  return { kind: Kick.Super, tx: gx + dir * 0.4, ty: 0.75, tz, speed: SUPER_PACE, curl: 0, to: -1, err: 0.025, ground: false };
}

export function planClear(s: MatchState, p: Player): KickPlan {
  const dir = dirOf(p.team);
  const side = p.z === 0 ? (rnd(s) < 0.5 ? 1 : -1) : Math.sign(p.z);
  const tx = clamp(p.x + dir * (12 + rnd(s) * 10), -HALF_L + 2, HALF_L - 2);
  const tz = clamp(p.z + side * (3 + rnd(s) * 6), -HALF_W + 2, HALF_W - 2);
  return { kind: Kick.Clear, tx, ty: 0.5, tz, speed: 18, curl: 0, to: -1, err: 0.2, ground: false };
}

// --- tackles --------------------------------------------------------------------------------------

/** The foot nearer the ball. */
const footFor = (s: MatchState, p: Player) => (p.hx * (s.ball.z - p.z) - p.hz * (s.ball.x - p.x) > 0 ? -1 : 1);

/** The lunge: `stepTackle` carries him at the ball, he doesn't stop to poke at it. */
export function startTackle(s: MatchState, p: Player) {
  p.act = Act.Tackle; p.actT = 0; p.actLen = 30;
  p.side = footFor(s, p);
}

/** Ticks on the ground, and getting up from it (quicker with the ball to go to). */
export const SLIDE_LEN = 38;
export const SLIDE_GETUP = 24;
export const SLIDE_GETUP_KEEP = 16;
/** Ticks he drives at full pace before the grass starts to stop him, and the
 * ones he can still lean the slide on to the ball. */
export const SLIDE_DRIVE = 12;
export const SLIDE_STEER = 8;
const SLIDE_PACE = 8.6;
/** He goes for where the ball will be, this near. */
const SLIDE_SEES = 8;

/** Where he has to go to meet the ball (a unit vector), or null if it's too far. */
export function slideAim(s: MatchState, p: Player, pace: number): { x: number; z: number } | null {
  const b = s.ball;
  const c = b.owner >= 0 ? s.players[b.owner] : null;
  const vx = c ? c.vx : b.vx, vz = c ? c.vz : b.vz;
  let t = dist(p.x, p.z, b.x, b.z) / pace;
  let tx = 0, tz = 0, d = 0;
  // Twice: where it will be by the time he has got to where it will be.
  for (let i = 0; i < 2; i++) {
    tx = b.x + vx * t - p.x; tz = b.z + vz * t - p.z;
    d = Math.sqrt(tx * tx + tz * tz);
    t = Math.min(d / pace, 0.7);
  }
  return d > 0.3 && d < SLIDE_SEES ? { x: tx / d, z: tz / d } : null;
}

export function startSlide(s: MatchState, p: Player) {
  p.act = Act.Slide; p.actT = 0; p.actLen = SLIDE_LEN; p.sub = 0;
  const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  // He throws himself in: faster than he ran, but a run-up is worth more than none.
  const pace = clamp(v + 3, 6.5, Math.max(SLIDE_PACE, v));
  const aim = slideAim(s, p, pace);
  const ux = aim ? aim.x : v > 1 ? p.vx / v : p.hx, uz = aim ? aim.z : v > 1 ? p.vz / v : p.hz;
  p.vx = ux * pace; p.vz = uz * pace; p.hx = ux; p.hz = uz;
  p.side = footFor(s, p);
}

/** Knocks him down: he loses the ball. */
export function fell(s: MatchState, p: Player, hard: boolean) {
  p.act = Act.Down; p.actT = 0; p.actLen = hard ? 60 : 40; p.sub = 0;
  p.plan = null;
  if (s.ball.owner === p.i) s.ball.owner = -1;
}

// --- feints ---------------------------------------------------------------------------------------

/** Ticks a feint takes. Its second half is the burst away. */
const FEINT_LEN = 42;

export function startFeint(s: MatchState, p: Player, kind: Feint, side: number) {
  p.act = Act.Feint; p.actT = 0; p.actLen = FEINT_LEN;
  p.sub = kind; p.side = side;
  p.cool = 0;
  s.scout[p.team === 0 ? 1 : 0].feints[kind] += 1;
  p.runUp = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
}

/** At the feint's middle: who bites. */
export function feintBites(s: MatchState, p: Player) {
  // Sold the wrong way: a step-over goes against `side`, a roll with it.
  const way = p.sub === 2 ? -p.side : p.side;
  const right = { x: -p.hz * way, z: p.hx * way };
  for (const q of s.players) {
    if (q.team === p.team || q.role === "GK" || q.beat > 0) continue;
    const d = dist(p.x, p.z, q.x, q.z);
    if (d > 3.6) continue;
    // The first one sells. The same again, they've seen it: they stay on their feet.
    const seen = Math.min(0.5, Math.max(0, s.scout[q.team].feints[p.sub] - 1) * 0.11);
    const chance = 0.42 + p.dribble * 0.5 - q.defend * 0.32 - (d - 1.5) * 0.08 - Math.max(0, p.runUp - 5.6) * 0.14 - seen - (s.skill[q.team] - 1) * 0.4;
    if (rnd(s) < chance) {
      s.scout[q.team].threat[p.slot] += 1;
      q.beat = 34;
      q.beatX = right.x; q.beatZ = right.z;
      s.ev.push({ t: "feint", p: p.i, beat: q.i });
    }
  }
}

export const inBox = (x: number, z: number, dir: number) => x * dir > HALF_L - BOX_D && Math.abs(z) < BOX_HALF;

export const tickTime = (seconds: number) => Math.round(seconds / TICK);
