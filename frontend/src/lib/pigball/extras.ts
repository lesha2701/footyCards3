/**
 * «Хрюкбол»'s mischief, on the same pure 60 Hz rules as the match (+ − × ÷ and Math.sqrt,
 * its own generator):
 * - the chicken wanders the pitch and runs from whoever comes near; run it over and your
 *   side's super charges (feathers fly, it's back a little later from the boards);
 * - the crab scuttles sideways; step on it and its claw trips you — the ball stays behind;
 * - a punch (an elbow, a fist) at the man in front: stars round his head, he stands a moment
 *   and the ball is loose; a few a match;
 * - tomatoes thrown at a man: hit, he slips and goes down, the ball runs on; a few a match;
 * - in the snow, snowballs besides: more of them, quicker, he only reels a moment — the ball
 *   comes off his foot all the same.
 * The server pays a flat fee per match, so none of it may be worth coins.
 */
import { Act, BATTERS, GRAVITY, HALF_L, HALF_W, HZ, TICK, clamp, dirOf, dist, len, rnd, type MatchState, type Player } from "./core";

/** «Пук»: each side's a match; a cloud hangs this long (ticks), grows from `GAS_R0` to `GAS_R1` (m),
 * and a man of theirs who walks into it chokes this long (once a cloud). */
const FARTS = 3;
export const GAS_LEN = 210;
export const GAS_R0 = 0.7, GAS_R1 = 2.1;
/** The hippo's super («Пук»): a cloud this many times wider, puffed out at once round him. */
export const GAS_BIG = 1.9;
const CHOKE_LEN = 55;
/** Each side's punches and tomatoes a match. */
export const FISTS = 2;
export const TOMATOES = 3;
export const SNOWBALLS = 5;
/** The chicken run over: this much of the super. */
const CHICKEN_POWER = 0.34;
const CHICKEN_PACE = 1.3;
const CHICKEN_FLEE = 4.6;
const CHICKEN_AWAY = 6 * HZ;
const CRAB_PACE = 1.1;
const CRAB_COOL = 3 * HZ;
const PINCH_LEN = 45;

const PUNCH_LEN = 18;
export const PUNCH_HIT = 8;
const PUNCH_REACH = 1.25;
/** A punch is swung at a man this near (m). */
export const PUNCH_FROM = 1.7;
const DAZED_LEN = 60;
/** The bat reaches further than a fist, and the man hit lies this long. */
const BAT_REACH = 1.6;
export const BAT_DOWN = 140;
/** The bat's swing: longer than a fist (the wind-up is seen), the hit this tick into it. */
const BAT_LEN = 30;
export const BAT_HIT = 16;
/** The tick of his swing the blow lands on. */
export const punchHit = (s: MatchState, p: Player) => (batter(s, p) ? BAT_HIT : PUNCH_HIT);
/** He swings a bat: a batter, or his side has bats. */
export const batter = (s: MatchState, p: Player) => BATTERS.includes(p.breed) || !!s.bats?.[p.team];

/** The roundhouse: longer and further than a punch, and the man goes down. */
const ROUND_LEN = 34;
export const ROUND_HIT = 16;
const ROUND_REACH = 1.7;
const KNOCK_LEN = 120;
/** The boars' own kicks a match (ours are bought). */
const AI_BOOTS = 1;

const TOMATO_PACE = 13;
const TOMATO_RANGE = 15;
const SLIP_LEN = 100;
const SNOW_PACE = 16;
const SNOW_RANGE = 17;
/** Hit by a snowball: he reels this long. */
const REEL_LEN = 45;

export const newCritters = (s: MatchState, kicks = 0, snow = false) => {
  s.critters = [
    { kind: 0, x: -4 + rnd(s) * 8, z: HALF_W - 2, vx: 0, vz: 0, t: 0, away: 0, cool: 0 },
    { kind: 1, x: -6 + rnd(s) * 12, z: -HALF_W + 2.5, vx: CRAB_PACE, vz: 0, t: 120, away: 0, cool: 0 },
  ];
  s.tomatoes = [];
  s.fists = [FISTS, FISTS];
  s.ammo = [TOMATOES, TOMATOES];
  s.snowballs = snow ? [SNOWBALLS, SNOWBALLS] : [0, 0];
  s.boots = [Math.max(0, Math.floor(kicks)), AI_BOOTS];
  s.farts = [FARTS, FARTS];
  s.gas = [];
};

/** Down, dazed or tripped: the ball comes off his foot and runs on a little. */
function loseBall(s: MatchState, p: Player) {
  const b = s.ball;
  // The keeper hit with it in his hands: it spills out of them, a little up and on.
  if (b.held === p.i) {
    // Upfield, whichever way he faces (never back into his own net), and inside the line.
    const d = dirOf(p.team);
    b.held = -1; b.owner = -1; b.to = -1;
    b.y = Math.max(b.y, 0.9);
    b.x = clamp(b.x, -HALF_L + 0.6, HALF_L - 0.6);
    b.vx = d * 2.2; b.vz = p.hz * 1.2; b.vy = 2;
    return;
  }
  if (b.owner !== p.i) return;
  b.owner = -1;
  b.vx = p.vx * 0.6 + p.hx * 1.5; b.vz = p.vz * 0.6 + p.hz * 1.5;
}

function down(s: MatchState, p: Player, act: Act, ticks: number) {
  loseBall(s, p);
  p.act = act; p.actT = 0; p.actLen = ticks; p.kick = null; p.queue = 0;
}

/** Can he be knocked over now (not already down; the keeper with it in his hands too — he spills it). */
const standing = (_s: MatchState, p: Player) =>
  p.act !== Act.Dazed && p.act !== Act.Slip && p.act !== Act.Knocked && p.act !== Act.Stagger && p.act !== Act.Dive && p.act !== Act.Celebrate;

// --- the chicken and the crab -------------------------------------------------------------------------

export function stepCritters(s: MatchState) {
  for (const c of s.critters) {
    if (c.away > 0) {
      c.away -= 1;
      if (c.away === 0) {
        // Back in from a side board.
        c.x = -HALF_L * 0.6 + rnd(s) * HALF_L * 1.2;
        c.z = rnd(s) < 0.5 ? HALF_W - 0.3 : -HALF_W + 0.3;
        c.vx = 0; c.vz = c.z > 0 ? -CHICKEN_PACE : CHICKEN_PACE; c.t = 60;
      }
      continue;
    }
    if (c.cool > 0) c.cool -= 1;
    if (c.kind === 0) chicken(s, c); else crab(s, c);
    c.x = clamp(c.x + c.vx * TICK, -HALF_L + 1.2, HALF_L - 1.2);
    c.z = clamp(c.z + c.vz * TICK, -HALF_W + 0.3, HALF_W - 0.3);
  }
}

function chicken(s: MatchState, c: MatchState["critters"][number]) {
  // Whoever is nearest: it runs from him; near enough at a run and it's run over.
  let near: Player | null = null, nd = 99;
  for (const p of s.players) {
    if (p.gk) continue;
    const d = dist(p.x, p.z, c.x, c.z);
    if (d < nd) { nd = d; near = p; }
  }
  if (near && nd < 0.6 && len(near.vx, near.vz) > 2.2 && standing(s, near)) {
    s.power[near.team] = Math.min(1, s.power[near.team] + CHICKEN_POWER);
    s.ev.push({ t: "chicken", p: near.i, x: c.x, z: c.z });
    c.away = CHICKEN_AWAY;
    return;
  }
  if (near && nd < 3) {
    const ax = c.x - near.x, az = c.z - near.z, al = len(ax, az) || 1;
    // Zig-zags as it flees.
    const zig = ((s.tick >> 3) & 1) === 0 ? 0.5 : -0.5;
    const ux = ax / al - (az / al) * zig, uz = az / al + (ax / al) * zig, ul = len(ux, uz) || 1;
    c.vx = (ux / ul) * CHICKEN_FLEE; c.vz = (uz / ul) * CHICKEN_FLEE;
    // Cornered at a board: along it.
    if (Math.abs(c.z) > HALF_W - 0.6 && c.vz * c.z > 0) c.vz = 0;
    return;
  }
  c.t -= 1;
  if (c.t <= 0) {
    // Pecks about: a stop now and then, a few steps somewhere.
    const stop = rnd(s) < 0.35;
    const a = rnd(s) * 2 - 1, b2 = rnd(s) * 2 - 1, l = len(a, b2) || 1;
    c.vx = stop ? 0 : (a / l) * CHICKEN_PACE; c.vz = stop ? 0 : (b2 / l) * CHICKEN_PACE;
    c.t = 40 + Math.floor(rnd(s) * 60);
  }
}

function crab(s: MatchState, c: MatchState["critters"][number]) {
  c.t -= 1;
  if (c.t <= 0 || Math.abs(c.x) > HALF_L - 1.5) {
    c.vx = (c.x > 0 ? -1 : 1) * CRAB_PACE * (rnd(s) < 0.8 ? 1 : -1);
    c.vz = (rnd(s) - 0.5) * 0.4;
    c.t = 90 + Math.floor(rnd(s) * 120);
  }
  if (c.cool > 0) return;
  for (const p of s.players) {
    if (p.gk || !standing(s, p) || dist(p.x, p.z, c.x, c.z) > 0.45) continue;
    down(s, p, Act.Stagger, PINCH_LEN);
    s.ev.push({ t: "pinch", p: p.i });
    c.cool = CRAB_COOL;
    return;
  }
}

// --- the punch --------------------------------------------------------------------------------------------

/** The opponent nearest in front of him within `range`. */
function manInFront(s: MatchState, p: Player, range: number): Player | null {
  let best: Player | null = null, top = range;
  for (const o of s.players) {
    if (o.team === p.team || !standing(s, o)) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = len(dx, dz);
    if (d > top) continue;
    if (d > 0.4 && (dx * p.hx + dz * p.hz) / d < 0.2) continue;
    top = d; best = o;
  }
  return best;
}

/** Swings if he has a punch left. */
export function startPunch(s: MatchState, p: Player): boolean {
  if (s.fists[p.team] <= 0 || p.act !== Act.None) return false;
  // Turned to the nearest man near enough, whichever way he faced.
  let at: Player | null = null, top = PUNCH_FROM;
  for (const o of s.players) {
    if (o.team === p.team || !standing(s, o)) continue;
    const d = dist(o.x, o.z, p.x, p.z);
    if (d < top) { top = d; at = o; }
  }
  if (at) {
    const dx = at.x - p.x, dz = at.z - p.z, d = len(dx, dz) || 1;
    p.hx = dx / d; p.hz = dz / d;
  }
  s.fists[p.team] -= 1;
  p.act = Act.Punch; p.actT = 0; p.actLen = batter(s, p) ? BAT_LEN : PUNCH_LEN; p.kick = null;
  return true;
}

export function punchHits(s: MatchState, p: Player) {
  const bat = batter(s, p);
  const o = manInFront(s, p, bat ? BAT_REACH : PUNCH_REACH);
  if (!o) return;
  // The bat: across his legs, he goes down (shorter than the boot's knock-down).
  if (bat) down(s, o, Act.Knocked, BAT_DOWN);
  else down(s, o, Act.Dazed, DAZED_LEN);
  s.ev.push({ t: "punch", p: p.i, on: o.i, ...(bat ? { bat: true } : {}) });
}

/** «Удар с ноги»: turned to the nearest man within reach, a spin and the boot. */
export function startRoundhouse(s: MatchState, p: Player): boolean {
  if (s.boots[p.team] <= 0 || p.act !== Act.None) return false;
  let at: Player | null = null, top = ROUND_REACH + 0.6;
  for (const o of s.players) {
    if (o.team === p.team || !standing(s, o)) continue;
    const d = dist(o.x, o.z, p.x, p.z);
    if (d < top) { top = d; at = o; }
  }
  if (at) {
    const dx = at.x - p.x, dz = at.z - p.z, d = len(dx, dz) || 1;
    p.hx = dx / d; p.hz = dz / d;
  }
  s.boots[p.team] -= 1;
  p.act = Act.Roundhouse; p.actT = 0; p.actLen = ROUND_LEN; p.kick = null;
  return true;
}

export function roundhouseHits(s: MatchState, p: Player) {
  const o = manInFront(s, p, ROUND_REACH);
  if (!o) return;
  // Knocked back, away from the boot.
  o.vx = p.hx * 3; o.vz = p.hz * 3;
  down(s, o, Act.Knocked, KNOCK_LEN);
  s.ev.push({ t: "punch", p: p.i, on: o.i, boot: true });
}

// --- «пук» ---------------------------------------------------------------------------------------------

/** Lets one off: a cloud where he is, a little behind him (it's for whoever's on his heels). */
export function startFart(s: MatchState, p: Player): boolean {
  if ((s.farts?.[p.team] ?? 0) <= 0) return false;
  s.farts[p.team] -= 1;
  s.gas.push({ x: p.x - p.hx * 0.5, z: p.z - p.hz * 0.5, t: 0, team: p.team, by: p.i, hit: 0 });
  s.ev.push({ t: "fart", p: p.i });
  return true;
}

/** The clouds grow and thin out; a man of theirs inside one chokes (stars, the ball runs on) — once a cloud. */
export function stepGas(s: MatchState) {
  if (!s.gas?.length) return;
  const keep = [];
  for (const g of s.gas) {
    g.t += 1;
    if (g.t > GAS_LEN) continue;
    keep.push(g);
    const r = gasRadius(g.t, g.big);
    for (const o of s.players) {
      if (o.team === g.team || (g.hit & (1 << o.i)) || !standing(s, o)) continue;
      if (dist(o.x, o.z, g.x, g.z) > r) continue;
      g.hit |= 1 << o.i;
      down(s, o, Act.Dazed, CHOKE_LEN);
      s.ev.push({ t: "gassed", on: o.i });
    }
  }
  s.gas = keep;
}

/** A cloud's size at `t` ticks: quick to puff out, then slowly wider. */
export const gasRadius = (t: number, big = false) => (big ? GAS_BIG : 1) * (GAS_R0 + (GAS_R1 - GAS_R0) * Math.min(1, t / (big ? 12 : 50)));

/** The hippo's super: a big cloud right where he stands (not behind him: it's for everyone about
 * him). Theirs in it choke — the man on the ball loses it — and walk into it after, as into any. */
export function superFart(s: MatchState, p: Player): boolean {
  if (s.power[p.team] < 1) return false;
  s.power[p.team] = 0;
  s.gas.push({ x: p.x, z: p.z, t: 0, team: p.team, by: p.i, hit: 0, big: true });
  s.ev.push({ t: "super", p: p.i, breed: p.breed }, { t: "fart", p: p.i, big: true });
  return true;
}

/** A goal now counts as the hippo's super: his side's big cloud still hangs about. */
export const fartHangs = (s: MatchState, team: number) => (s.gas ?? []).some((g) => g.big && g.team === team);

// --- tomatoes ----------------------------------------------------------------------------------------------

/** The man a tomato would go for: theirs on the ball, else the nearest of theirs he faces. */
function tomatoTarget(s: MatchState, p: Player, range: number): Player | null {
  const b = s.ball;
  const o = b.owner >= 0 ? s.players[b.owner] : null;
  if (o && o.team !== p.team && standing(s, o) && dist(o.x, o.z, p.x, p.z) < range) return o;
  return manInFront(s, p, range);
}

/** A tomato, or (`snow`) a snowball, at theirs on the ball. */
export function throwTomato(s: MatchState, p: Player, snow = false): boolean {
  const left = snow ? s.snowballs : s.ammo;
  if (left[p.team] <= 0) return false;
  const pace = snow ? SNOW_PACE : TOMATO_PACE;
  const o = tomatoTarget(s, p, snow ? SNOW_RANGE : TOMATO_RANGE);
  if (!o) return false;
  const d0 = dist(o.x, o.z, p.x, p.z);
  const t = d0 / pace;
  // Led to where he'll be, a touch short of perfect.
  const tx = o.x + o.vx * t * 0.85, tz = o.z + o.vz * t * 0.85;
  const dx = tx - p.x, dz = tz - p.z, d = len(dx, dz) || 1;
  const ft = d / pace;
  const y0 = 1.7, y1 = 1.1;
  s.tomatoes.push({
    x: p.x, y: y0, z: p.z,
    vx: (dx / d) * pace, vz: (dz / d) * pace,
    vy: (y1 - y0 + (GRAVITY * ft * ft) / 2) / ft,
    team: p.team, by: p.i, snow,
  });
  left[p.team] -= 1;
  s.ev.push({ t: "tomato", p: p.i, snow });
  return true;
}

export function stepTomatoes(s: MatchState) {
  const keep = [];
  for (const m of s.tomatoes) {
    m.vy -= GRAVITY * TICK;
    m.x += m.vx * TICK; m.y += m.vy * TICK; m.z += m.vz * TICK;
    let hit: Player | null = null;
    if (m.y < 2) {
      for (const p of s.players) {
        if (p.team === m.team || !standing(s, p)) continue;
        if (dist(p.x, p.z, m.x, m.z) < 0.5) { hit = p; break; }
      }
    }
    if (hit) {
      if (m.snow) down(s, hit, Act.Stagger, REEL_LEN); else down(s, hit, Act.Slip, SLIP_LEN);
      s.ev.push({ t: "splat", x: m.x, y: m.y, z: m.z, on: hit.i, snow: m.snow });
      continue;
    }
    if (m.y <= 0.05 || Math.abs(m.x) > HALF_L + 1 || Math.abs(m.z) > HALF_W) {
      s.ev.push({ t: "splat", x: clamp(m.x, -HALF_L, HALF_L), y: 0, z: clamp(m.z, -HALF_W, HALF_W), on: -1, snow: m.snow });
      continue;
    }
    keep.push(m);
  }
  s.tomatoes = keep;
}

// --- the AI's mischief ---------------------------------------------------------------------------------------

/** The computer's side (or ours, playing by itself) now and then: a punch at the man on the
 * ball close by, a tomato at him from further off. A few a match, by its sharpness. */
export function aiMischief(s: MatchState, p: Player): boolean {
  const b = s.ball;
  if (p.gk || p.act !== Act.None || b.owner < 0) return false;
  const o = s.players[b.owner];
  if (o.team === p.team || !standing(s, o)) return false;
  const d = dist(o.x, o.z, p.x, p.z);
  const sharp = s.skill[p.team];
  if (d < PUNCH_REACH && s.fists[p.team] > 0 && rnd(s) < 0.004 + sharp * 0.004) return startPunch(s, p);
  if (d < ROUND_REACH && s.boots[p.team] > 0 && rnd(s) < 0.002 + sharp * 0.002) return startRoundhouse(s, p);
  if (d > 5 && d < 11 && s.ammo[p.team] > 0 && rnd(s) < 0.0015 + sharp * 0.0015) return throwTomato(s, p);
  if (d > 4 && d < 13 && s.snowballs[p.team] > 0 && rnd(s) < 0.002 + sharp * 0.002) return throwTomato(s, p, true);
  return false;
}

// --- «Холодильник» (the polar bear's super) -----------------------------------------------------------------

/** From the sky to the keeper's head (ticks), then he's under it this long: an empty goal. */
export const FRIDGE_FALL = 20;
export const FRIDGE_DOWN = 2 * HZ;

/** The bear's super, in their half: a fridge falls on their keeper (no strike — finish it yourself or square it). */
export function dropFridge(s: MatchState, p: Player): boolean {
  const k = s.players.find((q) => q.gk && q.team !== p.team);
  if (!k || s.fridge || p.x * dirOf(p.team) <= 0) return false;
  s.power[p.team] = 0;
  s.fridge = { on: k.i, team: p.team, t: 0 };
  s.ev.push({ t: "super", p: p.i, breed: p.breed }, { t: "fridge", p: p.i, on: k.i });
  return true;
}

/** It lands: the keeper goes down under it (the ball out of his hands); off again when he's up. */
export function stepFridge(s: MatchState) {
  const f = s.fridge;
  if (!f) return;
  f.t += 1;
  const k = s.players[f.on];
  if (f.t === FRIDGE_FALL) {
    if (s.ball.held === k.i) { s.ball.held = -1; s.ball.vx = 0; s.ball.vz = 0; s.ball.vy = 1; }
    k.vx = 0; k.vz = 0;
    down(s, k, Act.Knocked, FRIDGE_DOWN);
    s.ev.push({ t: "fridge", p: -1, on: k.i, land: true });
  }
  if (f.t >= FRIDGE_FALL + FRIDGE_DOWN) s.fridge = null;
}

// --- «Цепь» (the ninja's super) -------------------------------------------------------------------------------

/** The chain flies (ticks), pulls him in, then he stands stunned: the goal empty (or the ball loose). */
export const CHAIN_FLY = 12;
export const CHAIN_PULL = 24;
export const CHAIN_STUN = HZ;
/** How far it reaches for the man on the ball. */
export const CHAIN_RANGE = 15;
/** Where the pulled man ends up: this far in front of the ninja. */
const CHAIN_STOP = 1.4;

/** The ninja's super. On the ball (or at his feet), in their half: at their keeper — out of his goal.
 * Without it: at the man on the ball within reach — to him, the ball along. */
export function throwChain(s: MatchState, p: Player): boolean {
  const b = s.ball;
  if (s.chain || s.power[p.team] < 1) return false;
  let on: Player | undefined;
  const mine = b.owner === p.i || (b.owner < 0 && b.held < 0 && dist(b.x, b.z, p.x, p.z) < 1.2);
  if (mine) {
    if (p.x * dirOf(p.team) <= 0) return false;
    on = s.players.find((q) => q.gk && q.team !== p.team);
  } else {
    const o = b.owner >= 0 ? s.players[b.owner] : null;
    if (!o || o.team === p.team || dist(o.x, o.z, p.x, p.z) > CHAIN_RANGE) return false;
    on = o;
  }
  if (!on || !standing(s, on)) return false;
  s.power[p.team] = 0;
  s.chain = { p: p.i, on: on.i, team: p.team, gk: mine, ball: false, t: 0 };
  s.ev.push({ t: "super", p: p.i, breed: p.breed }, { t: "chain", p: p.i, on: on.i, gk: mine });
  return true;
}

/** It catches him (down, the ball off his foot), pulls him to the ninja (the ball along), then lets go:
 * he stands stunned a second. */
export function stepChain(s: MatchState) {
  const c = s.chain;
  if (!c) return;
  c.t += 1;
  const k = s.players[c.on], p = s.players[c.p], b = s.ball;
  if (c.t === CHAIN_FLY) {
    c.ball = b.owner === k.i;
    if (b.held === k.i) { b.held = -1; b.vx = 0; b.vz = 0; b.vy = 1; }
    down(s, k, Act.Knocked, CHAIN_PULL + CHAIN_STUN);
    if (c.ball) { b.owner = -1; b.vx = 0; b.vz = 0; }
    s.ev.push({ t: "chain", p: c.p, on: k.i, gk: c.gk, hook: true });
  }
  if (c.t > CHAIN_FLY && c.t <= CHAIN_FLY + CHAIN_PULL) {
    const dx = k.x - p.x, dz = k.z - p.z, d = Math.max(0.001, len(dx, dz));
    const left = CHAIN_FLY + CHAIN_PULL - c.t + 1;
    // The rest of the way over the ticks left: quick, and he stops in front of the ninja.
    const step = Math.max(0, d - CHAIN_STOP) / left;
    k.x = clamp(k.x - (dx / d) * step, -HALF_L, HALF_L); k.z = clamp(k.z - (dz / d) * step, -HALF_W, HALF_W);
    k.vx = 0; k.vz = 0;
    // The ball he had comes along at his feet till someone takes it.
    if (c.ball && b.owner < 0 && b.held < 0 && dist(b.x, b.z, k.x, k.z) < 2) {
      b.x = k.x - (dx / d) * 0.45; b.z = k.z - (dz / d) * 0.45; b.vx = 0; b.vz = 0;
    } else c.ball = false;
  }
  if (c.t >= CHAIN_FLY + CHAIN_PULL + CHAIN_STUN) s.chain = null;
}
