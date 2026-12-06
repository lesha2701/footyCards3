/** The heads of a 4-a-side: the keeper and three. Without the ball one goes at
 * it, one covers between it and the goal, the third picks up the most
 * dangerous man; with it the back man stays behind the ball and the other two
 * find a hole. The man on the ball weighs a shot (a super one when it's
 * charged) against every pass and against carrying it on. */
import {
  TICK, Act, GOAL_HALF, HALF_L, HALF_W, Phase, Trait,
  clamp, dirOf, dist, dist2, predAt, rnd, rndN, segDist2,
  type Feint, type MatchState, type Player, type SetPiece,
} from "./core";
import {
  laneMargin, nearestOpp, planPass, planShot, planSuper, planThrough, rollPace, rollTime, sprintOf, startFeint, startKick, startSlide, startTackle,
} from "./actions";
import { keeperSpot, thinkKeeper } from "./keeper";

/** A slot of the shape: x is up the pitch (own goal −18), z across, for the
 * ball on the centre spot. */
export type Slot = { ax: number; z: number; role: Player["role"] };

export const FORMATIONS: Record<"diamond", Slot[]> = {
  diamond: [
    { ax: -17, z: 0, role: "GK" },
    { ax: -9, z: 0, role: "CB" },
    { ax: -1, z: -5.5, role: "W" },
    { ax: 6, z: 4, role: "ST" },
  ],
};

const JOG = 3.8;
const RUN = 5.2;
/** A carrier under this pace (m/s) for a while after his touch is standing on it. */
const STILL = 2.2;
const STILL_AFTER = 50;
/** How far off (m) a man on his feet goes in: the lunge covers the rest. */
const LUNGE_FROM = 2.3;
export const standing = (s: MatchState, c: Player) => s.ball.since > STILL_AFTER && c.vx * c.vx + c.vz * c.vz < STILL * STILL;
/** How far a foot gets round a man standing on the ball (m). */
export const STILL_REACH = 2.1;
/** Time for him to get to a point (s). */
const reachTime = (p: Player, x: number, z: number) => dist(p.x, p.z, x, z) / sprintOf(p) + 0.12;
const inside = (x: number, z: number) => ({ x: clamp(x, -HALF_L + 1.2, HALF_L - 1.2), z: clamp(z, -HALF_W + 1, HALF_W - 1) });

// --- the team --------------------------------------------------------------------------------------

export function thinkTeam(s: MatchState, team: 0 | 1, _slots: readonly Slot[]) {
  const b = s.ball;
  const men = s.players.filter((p) => p.team === team);
  for (const m of men) { m.duty = 0; m.mark = -1; }
  const outfield = men.filter((m) => m.role !== "GK" && m.act !== Act.Down && m.act !== Act.Getup && m.act !== Act.Slide);

  if (b.owner < 0) {
    // First to the ball's path.
    let bestT = 1e9, best = -1;
    for (const m of outfield) {
      let t = 1e9;
      for (let k = 4; k < 150; k += 6) {
        const q = predAt(s, k);
        const when = k * TICK;
        if (q.y > 2.4) continue;
        if (reachTime(m, q.x, q.z) <= when + 0.1) { t = when; break; }
      }
      if (t === 1e9) t = 3 + reachTime(m, b.x, b.z);
      if (t < bestT) { bestT = t; best = m.i; }
    }
    if (b.to >= 0 && s.players[b.to].team === team && s.players[b.to].act !== Act.Down && s.players[b.to].role !== "GK") best = b.to;
    s.chaser[team] = best;
    if (best >= 0) s.players[best].duty = 1;
    // A second man is never far off a loose ball in a game this small.
    const second = outfield.filter((m) => m.i !== best).sort((p, q) => dist2(p.x, p.z, b.x, b.z) - dist2(q.x, q.z, b.x, b.z))[0];
    if (second && dist(second.x, second.z, b.x, b.z) < 7) second.duty = 2;
    return;
  }
  s.chaser[team] = -1;
  const carrier = s.players[b.owner];
  if (carrier.team === team) return;

  const dir = dirOf(team);
  // Goal-side men stop him; a man the ball has gone past chases from behind.
  const cost = (p: Player) => dist(p.x, p.z, b.x, b.z) + ((p.x - b.x) * dir < 1 ? 0 : 4);
  const byDist = [...outfield].sort((p, q) => cost(p) - cost(q));
  if (byDist[0]) byDist[0].duty = 1;
  if (byDist[1]) byDist[1].duty = 2;
  // The human called a second man: the nearest who isn't him goes at the ball.
  if (s.contain && s.user >= 0 && s.players[s.user].team === team) {
    const helper = byDist.find((m) => m.i !== s.user);
    if (helper) helper.duty = 1;
  }
  // The last picks up the freest of the others: the one nearest our goal.
  const free = outfield.filter((m) => m.duty === 0);
  const theirs = s.players.filter((o) => o.team !== team && o.role !== "GK" && o.i !== b.owner);
  theirs.sort((p, q) => p.x * dir - q.x * dir);
  free.forEach((m, k) => { if (theirs[k]) m.mark = theirs[k].i; });
}

/** Where his shape puts him for the ball where it is. */
function shapeSpot(s: MatchState, p: Player, slot: Slot) {
  const dir = dirOf(p.team);
  const b = s.ball;
  const ax = clamp(slot.ax + b.x * dir * 0.55, -14, 13);
  return inside(ax * dir, slot.z * 0.8 + b.z * 0.45);
}

/** Where he meets the ball: the first point on its path he gets to in time. */
function meet(s: MatchState, p: Player) {
  let q = predAt(s, 0);
  const top = sprintOf(p);
  for (let k = 0; k < 200; k += 5) {
    const c = predAt(s, k);
    if (c.y > 1.9) continue;
    q = c;
    if (dist(p.x, p.z, c.x, c.z) / top <= k * TICK + 0.05) break;
  }
  return q;
}

/** A hole to get the ball in: near enough the carrier, away from them, up the pitch. */
function openSpot(s: MatchState, p: Player, c: Player) {
  const dir = dirOf(p.team);
  let best = { x: p.x, z: p.z }, top = -1e9;
  for (let k = 0; k < 10; k++) {
    const r = 6 + (k % 3) * 2.5;
    // A cheap circle: the brain may not call trig (the replay is + − × ÷ √).
    const cx = [1, 0.81, 0.31, -0.31, -0.81, -1, -0.81, -0.31, 0.31, 0.81][k], cz = [0, 0.59, 0.95, 0.95, 0.59, 0, -0.59, -0.95, -0.95, -0.59][k];
    const q = inside(c.x + cx * r, c.z + cz * r);
    let open = 1e9;
    for (const o of s.players) if (o.team !== p.team) open = Math.min(open, dist(o.x, o.z, q.x, q.z));
    let crowd = 0;
    for (const m of s.players) if (m.team === p.team && m.i !== p.i && m.i !== c.i && dist(m.tx, m.tz, q.x, q.z) < 4) crowd += 1;
    const v = Math.min(open, 6) + (q.x - c.x) * dir * 0.18 + (p.role === "ST" ? q.x * dir * 0.12 : 0) - crowd * 4 - dist(p.x, p.z, q.x, q.z) * 0.08
      + clamp(laneMargin(s, c, q.x, q.z, rollPace(r, 6)), -2, 1) * 1.2;
    if (v > top) { top = v; best = q; }
  }
  return best;
}

export function thinkOffBall(s: MatchState, p: Player, slot: Slot) {
  const b = s.ball;
  const dir = dirOf(p.team);
  const ownX = -dir * HALF_L;
  p.faceBall = false;
  if (b.owner < 0) {
    if (p.duty === 1) {
      const q = meet(s, p);
      p.tx = q.x; p.tz = q.z; p.want = sprintOf(p);
      return;
    }
    if (p.duty === 2) {
      // Behind the man going for it, for what comes off him.
      const q = inside(b.x - dir * 4, b.z * 0.7);
      p.tx = q.x; p.tz = q.z; p.want = RUN;
      p.faceBall = true;
      return;
    }
    const h = shapeSpot(s, p, slot);
    p.tx = h.x; p.tz = h.z; p.want = dist(p.x, p.z, h.x, h.z) > 4 ? RUN : JOG;
    p.faceBall = true;
    return;
  }
  const c = s.players[b.owner];
  if (c.team === p.team) {
    // Ours. The back man stays behind it; the others find a hole.
    if (p.role === "CB") {
      const q = inside(clamp(b.x * dir - 7, -13, 5) * dir, b.z * 0.35);
      p.tx = q.x; p.tz = q.z; p.want = dist(p.x, p.z, q.x, q.z) > 3 ? RUN : JOG;
      p.faceBall = true;
      return;
    }
    if (s.tick % 18 === p.i % 18 || dist(p.x, p.z, p.tx, p.tz) < 1 || p.want === 0) {
      const q = openSpot(s, p, c);
      p.tx = q.x; p.tz = q.z;
    }
    p.want = dist(p.x, p.z, p.tx, p.tz) > 3 ? sprintOf(p) * 0.9 : JOG;
    return;
  }
  // Theirs.
  if (p.duty === 1) {
    // At him, from the goal side.
    const d = dist(ownX, 0, c.x, c.z) || 1;
    const q = { x: c.x + ((ownX - c.x) / d) * 0.9 + c.vx * 0.2, z: c.z + (-c.z / d) * 0.9 + c.vz * 0.2 };
    p.tx = q.x; p.tz = q.z; p.want = dist(p.x, p.z, q.x, q.z) > 3 ? sprintOf(p) : RUN;
    p.faceBall = true;
    return;
  }
  if (p.duty === 2) {
    // Between the ball and the goal, a few metres off.
    const k = clamp(5 / (dist(c.x, c.z, ownX, 0) || 1), 0.2, 0.7);
    const q = inside(c.x + (ownX - c.x) * k, c.z * (1 - k));
    p.tx = q.x; p.tz = q.z; p.want = RUN;
    p.faceBall = true;
    return;
  }
  if (p.mark >= 0) {
    const m = s.players[p.mark];
    const d = dist(m.x, m.z, ownX, 0) || 1;
    const q = inside(m.x + ((ownX - m.x) / d) * 1.6, m.z - (m.z / d) * 1.6);
    p.tx = q.x; p.tz = q.z; p.want = dist(p.x, p.z, q.x, q.z) > 2 ? RUN : JOG;
    p.faceBall = true;
    return;
  }
  const h = shapeSpot(s, p, slot);
  p.tx = h.x; p.tz = h.z; p.want = RUN;
  p.faceBall = true;
}

/** Near enough to go to ground for it (m). */
const SLIDE_FROM = 3.8;

/** Defenders on their feet go in when they can, at their own judgement. */
export function thinkTackle(s: MatchState, p: Player) {
  const b = s.ball;
  if (b.owner < 0 || p.cool > 0 || p.act !== Act.None || p.i === s.user) return;
  const c = s.players[b.owner];
  if (c.team === p.team || c.act === Act.Hold) return;
  const d = dist(p.x, p.z, b.x, b.z);
  const still = standing(s, c);
  const u = 1 - c.touch / c.touchLen;
  const off = u > 0.15 && u < 0.8;
  const sharp = s.skill[p.team];
  const rate = (still ? 0.12 + p.defend * 0.1 : off ? 0.022 + p.defend * 0.045 : 0.006) * sharp * sharp;
  if (d < (still ? STILL_REACH : LUNGE_FROM) && rnd(s) < rate) startTackle(s, p);
  // No rules on the beach: from behind too, if he's quick enough to get there.
  else if (d < SLIDE_FROM && d > 1.4 && !still && p.vx * p.vx + p.vz * p.vz > 12 && rnd(s) < (0.007 + p.defend * 0.007) * sharp) startSlide(s, p);
}

// --- on the ball --------------------------------------------------------------------------------------

/** How good a shot is from here (an xG, more or less), and where to aim. */
export function shotValue(s: MatchState, p: Player): { xg: number; aim: number } {
  const dir = dirOf(p.team);
  const gx = dir * HALF_L;
  const a = HALF_L - p.x * dir;
  const d = dist(p.x, p.z, gx, 0);
  if (d > 22 || a < 0.4) return { xg: 0, aim: 0 };
  const seen = (2 * GOAL_HALF * a) / (d * d);
  let xg = clamp(seen * Math.sqrt(seen) * 0.7, 0.002, 0.6) * (0.5 + p.shot * 0.7);
  const k = s.players.find((q) => q.team !== p.team && q.role === "GK");
  let aim = k ? (k.z >= p.z * 0.1 ? -0.8 : 0.8) : 0.8;
  if (k && Math.abs(k.z) < 0.3) aim = p.z >= 0 ? -0.8 : 0.8;
  const tz = aim * GOAL_HALF;
  for (const o of s.players) {
    if (o.team === p.team || o.role === "GK") continue;
    const q = segDist2(p.x, p.z, gx, tz, o.x, o.z);
    if (q < 0.8) xg *= 0.45;
    else if (q < 2) xg *= 0.8;
  }
  if (nearestOpp(s, p).d < 1.4) xg *= 0.75;
  if (k && dist(k.x, k.z, gx, 0) > 4) xg *= 1.6;
  return { xg, aim };
}

type Option = { v: number; go: () => void };

const NOISE = 0.25;
/** Nobody on him: this long (ticks) with it before he lays it off. */
const COMPOSED = 30;
const KEEP_GOING = 0.35;

/** What the ball is worth at a spot to the side going `dir`. */
const threat = (x: number, z: number, dir: number) => 10 / (1 + dist2(x, z, dir * HALF_L, 0) / 60) + (x * dir + HALF_L) * 0.08;
const exposure = (x: number, z: number, dir: number) => threat(x, z, -dir) * 0.7 + 0.6;
const worth = (ok: number, x: number, z: number, dir: number) => ok * threat(x, z, dir) - (1 - ok) * exposure(x, z, dir);

export function thinkCarrier(s: MatchState, p: Player) {
  const b = s.ball;
  const dir = dirOf(p.team);
  const ax = p.x * dir;
  const pressed = nearestOpp(s, p);
  const near = pressed.d;
  const gx = dir * HALF_L;
  const noise = NOISE * (2 - s.skill[p.team]);
  const range = dist(p.x, p.z, gx, 0);
  const shot = shotValue(s, p);

  // The super strike: charged, in range, a look at the goal.
  if (p.power >= 1 && p.role !== "GK" && range < 14 && Math.abs(p.z) < 8 && ax > 3 && rnd(s) < 0.5) {
    startKick(s, p, planSuper(s, p, shot.aim || (p.z >= 0 ? -0.7 : 0.7)));
    return;
  }

  // Shooting: close in he takes what's on; from further he has to fancy it.
  const fancy = range < 10 || (range < 17 && rnd(s) < 0.08 + p.shot * 0.08);
  const lim = (range < 10 ? 0.05 : 0.03 + (1 - p.shot) * 0.04) * (p.trait === Trait.Poacher ? 0.7 : 1);
  if (p.role !== "GK" && fancy && shot.xg > lim + rnd(s) * (near < 3 ? 0.03 : 0.07)) {
    const power = clamp(0.5 + range * 0.03 + rnd(s) * 0.15, 0.45, 0.97);
    const curl = range > 10 && rnd(s) < 0.35 ? (p.z * dir > 0 ? 0.7 : -0.7) : 0;
    startKick(s, p, planShot(s, p, shot.aim + rndN(s) * 0.15, power, curl, false));
    return;
  }

  // One man on him, in front: he takes him on.
  const o = pressed.o;
  if (o && near < 3 && p.role !== "GK" && (o.x - p.x) * p.hx + (o.z - p.z) * p.hz > 0.4 && rnd(s) < (0.06 + p.dribble * 0.1) * (p.trait === Trait.Dribbler ? 2 : 1)) {
    const r = rnd(s);
    const kind = (r < 0.45 ? 0 : r < 0.75 ? 2 : r < 0.9 ? 3 : 1) as Feint;
    startFeint(s, p, kind, (o.x - p.x) * p.hz - (o.z - p.z) * p.hx > 0 ? 1 : -1);
    return;
  }

  const options: Option[] = [];
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.act === Act.Down) continue;
    const d0 = dist(p.x, p.z, m.x, m.z);
    if (d0 < 3 || d0 > 26) continue;
    if (m.role === "GK" && (near > 2.5 || ax > -6)) continue;
    const pace = clamp(rollPace(d0, 7), 8, 22);
    const t = rollTime(pace, d0);
    const mx = m.x + m.vx * t * 0.8, mz = m.z + m.vz * t * 0.8;
    const margin = laneMargin(s, p, mx, mz, pace);
    let open = 1e9;
    for (const q of s.players) if (q.team !== p.team) open = Math.min(open, dist(q.x, q.z, mx, mz));
    const gain = (mx - p.x) * dir;
    const ok = clamp(0.62 + clamp(margin, -3, 1.2) * 0.24 + (Math.min(open, 5) - 2.5) * 0.06, 0.04, 0.96);
    let v = worth(ok, mx, mz, dir) + Math.min(open, 6) * 0.06 + rnd(s) * noise;
    if (near > 3.5 && gain < 2) v -= 0.4;
    v += clamp(gain, -8, 12) * 0.04;
    // Not through the man coming at him.
    if (o && near < 4.5 && ((o.x - p.x) * (mx - p.x) + (o.z - p.z) * (mz - p.z)) / ((near || 1) * (dist(p.x, p.z, mx, mz) || 1)) > 0.75) v -= 2;
    if (margin > 0) options.push({ v, go: () => startKick(s, p, planPass(s, p, m, clamp(d0 / 22 + 0.1, 0.25, 1))) });
    // Into the space for a man running on.
    if (m.role !== "GK" && (m.x - p.x) * dir > 1.5 && m.vx * dir > 2) {
      const ball = planThrough(s, p, m, 0.35);
      const mine = reachTime(m, ball.tx, ball.tz);
      let them = 1e9;
      for (const q of s.players) if (q.team !== p.team) them = Math.min(them, reachTime(q, ball.tx, ball.tz));
      const lm = laneMargin(s, p, ball.tx, ball.tz, ball.speed);
      if (mine < them + 0.5 && lm > -0.8) {
        const in_ = clamp(0.5 + (them - mine) * 0.3 + lm * 0.1, 0.1, 0.85);
        options.push({ v: worth(in_, ball.tx, ball.tz, dir) + 0.8 + rnd(s) * noise, go: () => startKick(s, p, ball) });
      }
    }
  }

  // Carrying it: the best of eight ways.
  const held = near > 5 ? 0.97 : near > 3 ? 0.9 : near > 2 ? 0.78 : 0.6;
  let carryV = -1e9, ux = dir, uz = 0;
  for (let w = 0; w < 8; w++) {
    const cx = w === 0 || w === 1 || w === 7 ? 0.8 : w === 3 || w === 4 || w === 5 ? -0.8 : 0;
    const cz = w >= 1 && w <= 3 ? 0.8 : w >= 5 ? -0.8 : 0;
    const qx = p.x + cx * 4.5, qz = p.z + cz * 4.5;
    if (Math.abs(qz) > HALF_W - 1 || Math.abs(qx) > HALF_L - 1) continue;
    let room = 1e9, blocked = 0;
    for (const q of s.players) {
      if (q.team === p.team) continue;
      room = Math.min(room, dist2(q.x, q.z, qx, qz));
      if (q.role !== "GK" && segDist2(p.x, p.z, qx, qz, q.x, q.z) < 2) blocked += 1;
    }
    const safe = clamp(held - blocked * 0.22 + (Math.min(Math.sqrt(room), 6) - 3) * 0.015, 0.15, 0.97);
    const v = worth(safe, qx, qz, dir) + (cx * p.hx + cz * p.hz) * KEEP_GOING;
    if (v > carryV) { carryV = v; ux = cx; uz = cz; }
  }
  const room = near > 5 ? 0.6 : near > 3 ? 0.3 : 0;
  const settle = b.since < 40 && near > 2.5 ? 0.6 : 0;
  const carry = carryV + room + settle + p.dribble * 0.2 - (p.role === "GK" ? 2 : 0) + (p.trait === Trait.Dribbler ? 0.2 : 0);

  let bestV = carry, go: (() => void) | null = null;
  for (const q of options) if (q.v > bestV) { bestV = q.v; go = q.go; }
  const closing = o ? ((p.x - o.x) * o.vx + (p.z - o.z) * o.vz) / (near || 1) : 0;
  // A sharper side sees the man coming sooner and lets it go before he gets there.
  const release = 2.2 + Math.max(0, s.skill[p.team] - 1) * 5;
  if (go && (b.since >= COMPOSED || near - Math.max(closing, 0) * 0.45 < release || p.role === "GK")) {
    go();
    return;
  }

  p.tx = p.x + ux * 5; p.tz = p.z + uz * 5;
  p.want = near < 2.5 ? RUN : sprintOf(p) - (p.dribble < 0.75 ? 1.3 : 0.6);
  const inFront = o && (o.x - p.x) * p.hx + (o.z - p.z) * p.hz > 0.4;
  if (near < 2.6 && inFront && p.dribble > 0.6 && rnd(s) < 0.1 + p.dribble * 0.1) {
    const r = rnd(s);
    const kind = (r < 0.45 ? 0 : r < 0.75 ? 2 : r < 0.9 ? 3 : 1) as Feint;
    startFeint(s, p, kind, rnd(s) < 0.5 ? 1 : -1);
  }
}

// --- kick-offs (the only restart on the beach) -------------------------------------------------------------

/** A man stands this far from the centre at a kick-off. */
const CIRCLE_CLEAR = 3.5;

export function setPieceSpot(_s: MatchState, p: Player, slot: Slot, set: SetPiece): { x: number; z: number } {
  const dir = dirOf(p.team);
  const attacking = set.team === p.team;
  let x = Math.min(slot.ax * 0.8 - 2, -1), z = slot.z;
  if (attacking && slot.role === "W") { x = -1.2; z = -4; }
  const r = dist(0, 0, x, z) || 1;
  if (r < CIRCLE_CLEAR) { x *= CIRCLE_CLEAR / r; z *= CIRCLE_CLEAR / r; }
  return { x: x * dir, z };
}

/** What the AI taker does: rolls it to the nearest. */
export function takeSetPiece(s: MatchState, p: Player, _set: SetPiece) {
  const mates = s.players.filter((m) => m.team === p.team && m.i !== p.i && m.role !== "GK");
  let best = mates[0], top = 1e9;
  for (const m of mates) {
    const d = dist(p.x, p.z, m.x, m.z) + rnd(s) * 2;
    if (d < top) { top = d; best = m; }
  }
  startKick(s, p, planPass(s, p, best, 0.35));
}

export function thinkPlayer(s: MatchState, p: Player, slot: Slot) {
  if (p.role === "GK") {
    if (s.phase === Phase.Kickoff) {
      const sp = keeperSpot(p, s);
      p.tx = sp.x; p.tz = sp.z; p.want = 4;
      p.faceBall = true;
      return;
    }
    thinkKeeper(s, p);
    return;
  }
  if (s.phase === Phase.Dead || s.phase === Phase.Kickoff) {
    const set = s.set;
    if (!set || set.taker === p.i) return;
    const sp = setPieceSpot(s, p, slot, set);
    p.tx = sp.x; p.tz = sp.z;
    const d = dist(p.x, p.z, sp.x, sp.z);
    p.want = d > 5 ? RUN : d > 1 ? JOG : 0;
    p.faceBall = d < 3;
    return;
  }
  thinkOffBall(s, p, slot);
}
