/**
 * «Beach Soccer»: five a side (a keeper and four) on sand, three periods, lines
 * instead of boards — a ball over the touchline is a kick-in, over the goal line a
 * corner or the keeper's throw; a foul is a free kick with no wall (in the box: a
 * penalty); level after extra time — a penalty shoot-out. The sand is the game:
 * a ball on the ground hardly rolls and hardly bounces, so it is played in the air —
 * lifted, juggled, struck on the volley, with scissors and over the head.
 *
 * Grown from «Хрюкбол» (lib/pigball): the same pure 60 Hz simulation, a function of
 * the setup and the input of each tick; + − × ÷ and Math.sqrt only and its own
 * seeded generator, so a server can replay it in V8.
 *
 * World: metres, the centre spot at the origin, x along the pitch, z across it,
 * y up. Team 0 attacks +x, team 1 attacks −x.
 */

export const HZ = 60;
export const TICK = 1 / HZ;
export const HALF_L = 18;
export const HALF_W = 12;
export const GOAL_HALF = 2.75;
export const GOAL_H = 2.2;
export const NET_DEPTH = 1.5;
/** The penalty area: the whole width, this deep (the keeper's hands work in it). */
export const BOX_D = 9;
export const BOX_HALF = HALF_W;
/** The penalty spot: the middle of the area's line. */
export const PEN_SPOT = 9;
export const BALL_R = 0.11;
export const POST_R = 0.07;

/** One period: a match of 90 seconds, no halves, the clock shows the real time. */
export const PERIODS = 1;
/** The game runs a touch slower than real time (the frame loop feeds it PACE of each second);
 * the clock still shows real seconds: 76.5 s of play are 90 s on the screen. */
export const PACE = 0.85;
export const PERIOD_SECONDS = 90 * PACE;
export const PERIOD_MINUTES = 1.5;
/** Level at the whistle: extra time with a golden goal (30 seconds), then penalties. */
export const EXTRA_SECONDS = 30 * PACE;
export const EXTRA_MINUTES = 0.5;
/** The shoot-out: this many each, then sudden death. */
export const SHOOTOUT_KICKS = 3;

/** Men per side: the keeper and four. */
export const SIDE = 5;
export const PLAYERS = SIDE * 2;

export const GRAVITY = 9.81;
/** Sand: a rolling ball slows by this (m/s²) — six times grass's in «Хрюкбол». Constant, so a pass can be planned exactly. */
export const ROLL_DECEL = 11;
/** A landing ball keeps this much of its fall (the sand swallows it), and of its pace along the ground. */
const RESTITUTION = 0.28;
const BOUNCE_KEEP = 0.45;
/** Below this falling pace it doesn't bounce at all, it sits in the sand. */
const BOUNCE_MIN = 2;
/** The air: a slight drag on a flying ball (per tick). */
const AIR_KEEP = 0.9985;
/** The sand isn't flat: a landing ball comes off a lump this far off its line (up to, either way, as a
 * share of its pace across), and keeps between these shares of its bounce. */
const BUMP_TURN = 0.45;
const BOUNCE_LO = 0.55;
const BOUNCE_HI = 1.5;
/** A free ball rolling faster than this may hit a lump (the chance a tick per m/s), hop up off it
 * (up to this m/s) and go off its line (up to this share of its pace across). */
const LUMP_FROM = 1;
const LUMP_CHANCE = 0.0075;
const LUMP_HOP = 2.1;
const LUMP_TURN = 0.5;
/** Each lump also eats this share of its pace. */
const LUMP_KEEP = 0.82;

/** Turns the ball's ground velocity by up to `k` of its pace across, keeping its pace. */
function swerve(s: MatchState, b: Ball, k: number) {
  const v = len(b.vx, b.vz);
  if (v < 1e-6) return;
  const a = rndN(s) * k;
  const nx = b.vx - a * b.vz, nz = b.vz + a * b.vx, nl = len(nx, nz);
  b.vx = (nx / nl) * v; b.vz = (nz / nl) * v;
}

export const enum Act {
  /** Running about, on the ball or not. */
  None,
  /** Winding up a kick; the ball goes on `actLen`. */
  Kick,
  /** A standing tackle: a lunge at the ball. */
  Tackle,
  /** Knocked off balance (or down on the sand): slow for a moment. */
  Stagger,
  /** The keeper diving across his goal. */
  Dive,
  /** The keeper with the ball in his hands. */
  Hold,
  /** After a goal. */
  Celebrate,
  /** A trick on the ball (round the man, or «радуга» over him). */
  Feint,
  /** A sliding tackle: feet first along the sand. */
  Slide,
  /** The ball flicked up off the sand with his foot (to strike it in the air). */
  Lift,
}

/** Pass, Lob, Shot, Clear, Throw (the keeper's), Cross (into the box, to a head),
 * and three struck in the air: Header, Volley (side-on, at knee height), Bicycle (over his head). */
/** The tricks on the ball: a spin away from the man at his side, a stepover past the open sand, a drag-back
 * away from the one in his face, the rainbow over the one in his path. */
export const enum Trick { Roulette, Stepover, Dragback, Rainbow }

export const enum Kick { Pass, Lob, Shot, Clear, Throw, Cross, Header, Volley, Bicycle }

export const enum Phase {
  Kickoff, Play, Goal, FullTime,
  /** A set piece being set: the ball placed, the taker on it, the rest standing off. */
  Set,
  /** Between the periods. */
  Break,
  /** The penalty shoot-out (each kick a `Set` of its own inside it: `MatchState.shootout`). */
  Shootout,
}

/** How the last kick was struck, beyond its kind (`Ball.how`). */
export const enum How { Plain, Fish, Heel, Rainbow, Scissors, Free, Penalty }

export type SetKind = "kickin" | "corner" | "free" | "penalty";

export type SetPiece = {
  kind: SetKind;
  team: 0 | 1;
  /** Where the ball is placed. */
  x: number;
  z: number;
  /** Who takes it (he may not run with it: the first touch is a kick). */
  taker: number;
  /** A free kick near enough to shoot (or a penalty): the taker aims at goal. */
  direct: boolean;
};

export type Player = {
  i: number;
  team: 0 | 1;
  /** 0 the keeper, 1 the back («фиксо»), 2 and 4 the wingers, 3 the pivot up front. */
  slot: number;
  gk: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Where he faces (a unit vector). */
  hx: number;
  hz: number;
  act: Act;
  actT: number;
  actLen: number;
  /** The kick he's winding up. */
  kick: PlannedKick | null;
  /** Ticks before he may touch the ball again (after a touch of his own). */
  touchCool: number;
  /** Ticks before he may go into a tackle again. */
  tackleCool: number;
  /** The way he set off in a dive (+1 / −1 along z). */
  diveSide: number;
  /** Will the dive reach it (rolled as he sets off). */
  diveGood: boolean;
  /** A dive the human picked (a swipe at a penalty / direct free kick against us): it goes to `diveTo` (z). */
  aimedDive: boolean;
  diveTo: number;
  /** Our keeper's guess for the coming kick (the human's swipe): where across (z) and how high (y). */
  guess: boolean;
  guessZ: number;
  guessY: number;
  /** The slide has already met the ball or the man. */
  slid: boolean;
  /** The way a trick takes him (+1 / −1: to his left / right; 0 «радуга»). */
  feintSide: number;
  /** Which trick (`Trick`), picked by where the man in his way stands. */
  trick: Trick;
  /** The human pressed to strike a ball still in the air: ticks the press waits for it; a pass (not a shot). */
  queue: number;
  queuePass: boolean;
  /** A shot pressed early: its power when it goes. */
  queuePower: number;
  /** The AI lifted the ball for himself: ticks he waits under it to strike it in the air. */
  under: number;
  /** ... and strikes it over his head (his back to the goal), not on the volley. */
  overhead: boolean;
  /** Touches in the air in a row (a juggle). */
  juggles: number;
  /** The AI's next decision on the ball, in ticks. */
  think: number;
  /** The human tells him where to run: none of the AI's legs. */
  human: boolean;
  /** Sprinting (only the human chooses to). */
  sprint: boolean;
};

export type PlannedKick = {
  kind: Kick;
  /** Where to (a point on the ground, or in the goal mouth for a shot). */
  tx: number;
  tz: number;
  /** Ground speed at release (m/s) and the upward speed. */
  speed: number;
  vy: number;
  /** For a pass: the team-mate it's for. */
  to: number;
  /** An air strike: where he meets the ball. */
  cx?: number;
  cz?: number;
  /** A cross or a keeper's throw: the height it arrives at (m). */
  h?: number;
  /** A header met low, at full stretch («рыбкой»). */
  fish?: boolean;
  /** A volley met high and side-on: a scissor kick, both feet off the sand. */
  scissors?: boolean;
  /** A pass behind him, off his heel: he doesn't turn for it. */
  heel?: boolean;
  /** A set piece's kick (`How.Free` / `How.Penalty`). */
  how?: How;
};

export type Ball = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** The man in control of it (it is at his feet), or −1. */
  owner: number;
  /** Who touched it last, and his team. */
  last: number;
  lastTeam: number;
  /** Ticks since it was last kicked or touched. */
  since: number;
  /** In a keeper's hands: his index, or −1. */
  held: number;
  /** A pass on its way: who it's meant for, or −1. */
  to: number;
  /** What the last kick was. */
  kind: Kick;
  /** How the last kick was struck (`How`). */
  how: number;
  /** It went out of play this tick: over the touchline (1), over a goal line beside the goal (2). */
  out: number;
};

export type TeamStats = { name: string; goals: number; shots: number; onTarget: number; passes: number; tackles: number; saves: number; possTicks: number; fouls: number; juggles: number };

export type MatchEvent =
  | { t: "kick"; p: number; kind: Kick; speed: number; how?: number }
  | { t: "touch"; p: number }
  | { t: "trap"; p: number; high?: boolean }
  | { t: "lift"; p: number; juggle: number }
  | { t: "tackle"; p: number; on: number; won: boolean }
  | { t: "save"; p: number; caught: boolean }
  | { t: "post"; x: number; z: number }
  | { t: "lump"; x: number; z: number }
  | { t: "net"; end: 1 | -1; y: number; z: number; speed: number }
  | { t: "goal"; team: 0 | 1; p: number; golden: boolean; kind: Kick; how: number }
  | { t: "barge"; p: number; on: number }
  | { t: "feint"; p: number; beat: number; rainbow?: boolean; trick: Trick }
  /** The whistle: 1 a kick-off / set piece, 2 the end of a period, 3 full time. */
  | { t: "whistle"; n: number }
  | { t: "kickoff"; period: number }
  /** A foul by `p` on `on`: a free kick (a penalty) to `on`'s side. */
  | { t: "foul"; p: number; on: number; penalty: boolean }
  | { t: "set"; kind: SetKind; team: 0 | 1 }
  /** A period is over (`period`: the one just played). */
  | { t: "break"; period: number }
  | { t: "extra" }
  /** A shoot-out kick decided. */
  | { t: "pen"; team: 0 | 1; scored: boolean }
  | { t: "end" };

export type Setup = {
  home: string;
  away: string;
  seed: number;
  /** 0 easy, 1 normal, 2 hard: how sharp the other side is. */
  level: number;
  /** Both sides' sharpness, when set (a national team's rating in «Пляжный ЧМ»): over `level`. */
  skill?: [number, number];
};

export type Shootout = {
  /** Each side's kicks so far: true scored. */
  kicks: [boolean[], boolean[]];
  /** The side to kick next. */
  next: 0 | 1;
  /** The kick under way: ticks since it was struck (−1: not yet). */
  t: number;
  /** Decided: ticks of the pause left before the next kick (−1: still on). */
  wait: number;
  /** The side that won it (−1: not decided). */
  winner: -1 | 0 | 1;
};

export type MatchState = {
  tick: number;
  /** Seconds played in this period. */
  clock: number;
  /** 1..3, 4 extra time. */
  period: number;
  phase: Phase;
  phaseT: number;
  /** In extra time (a golden goal). */
  golden: boolean;
  kickoffTeam: 0 | 1;
  /** The side that scored last (−1: nobody yet). */
  scored: -1 | 0 | 1;
  players: Player[];
  ball: Ball;
  teams: [TeamStats, TeamStats];
  /** The man the human plays (always on team 0), or −1 when nobody plays. */
  user: number;
  /** How sharp each side's AI is, 0..1. */
  skill: [number, number];
  /** The set piece being taken (from `Phase.Set` till its kick), or null. */
  set: SetPiece | null;
  /** The shoot-out, once it starts. */
  shootout: Shootout | null;
  rng: number;
  /** This tick's events. */
  ev: MatchEvent[];
};

// --- generator ---------------------------------------------------------------------------------

export function rnd(s: MatchState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Roughly normal, −1..1. */
export const rndN = (s: MatchState) => rnd(s) + rnd(s) - 1;

// --- small math ----------------------------------------------------------------------------------

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const dist = (ax: number, az: number, bx: number, bz: number) => {
  const dx = ax - bx, dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
};
export const dirOf = (team: 0 | 1) => (team === 0 ? 1 : -1);
export const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
/** Distance from (px, pz) to the segment a–b. */
export function segDist(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const ex = bx - ax, ez = bz - az;
  const l2 = ex * ex + ez * ez || 1;
  const t = clamp(((px - ax) * ex + (pz - az) * ez) / l2, 0, 1);
  return dist(ax + ex * t, az + ez * t, px, pz);
}

// --- the ball ------------------------------------------------------------------------------------

export const onGround = (b: Ball) => b.y <= BALL_R + 0.01 && Math.abs(b.vy) < 0.5;

/** The start speed a ground ball needs to cover `d` metres and still go `end` m/s there. */
export const rollSpeed = (d: number, end: number) => Math.sqrt(end * end + 2 * ROLL_DECEL * Math.max(0, d));
/** How long (s) a ground ball from speed `v` takes to cover `d` metres (Infinity if it stops first). */
export function rollTime(v: number, d: number): number {
  const q = v * v - 2 * ROLL_DECEL * d;
  if (q < 0) return Infinity;
  return (v - Math.sqrt(q)) / ROLL_DECEL;
}

/** One tick of the free ball: flight, a dead bounce, a short roll on the sand, the posts and
 * the nets. Out of play (`b.out`) and a goal are the caller's to see. */
export function stepBall(s: MatchState) {
  const b = s.ball;
  b.since += 1;
  b.out = 0;
  const flying = b.y > BALL_R + 0.005 || b.vy > 0;
  if (flying) {
    b.vy -= GRAVITY * TICK;
    b.vx *= AIR_KEEP; b.vz *= AIR_KEEP;
  } else {
    // Rolling: the sand stops it soon.
    b.y = BALL_R; b.vy = 0;
    const v = len(b.vx, b.vz), dec = ROLL_DECEL * TICK;
    if (v <= dec) { b.vx = 0; b.vz = 0; }
    else { const k = (v - dec) / v; b.vx *= k; b.vz *= k; }
    // A lump in the sand: a loose ball hops and goes off its line.
    if (b.owner < 0 && v > LUMP_FROM && rnd(s) < LUMP_CHANCE * v) {
      b.vy = LUMP_HOP * (0.35 + rnd(s) * 0.65);
      b.vx *= LUMP_KEEP; b.vz *= LUMP_KEEP;
      swerve(s, b, LUMP_TURN);
      s.ev.push({ t: "lump", x: b.x, z: b.z });
    }
  }
  const ox = b.x;
  b.x += b.vx * TICK;
  b.y += b.vy * TICK;
  b.z += b.vz * TICK;
  if (b.y < BALL_R) {
    b.y = BALL_R;
    if (b.vy < -BOUNCE_MIN) {
      // The sand swallows most of it, and a lump sends it off where it likes.
      b.vy = -b.vy * RESTITUTION * (BOUNCE_LO + rnd(s) * (BOUNCE_HI - BOUNCE_LO));
      b.vx *= BOUNCE_KEEP; b.vz *= BOUNCE_KEEP;
      swerve(s, b, BUMP_TURN);
    } else b.vy = 0;
  }
  // The posts: round, the ball comes off them as off a pillar.
  for (const px of [HALF_L, -HALF_L]) {
    for (const pz of [GOAL_HALF, -GOAL_HALF]) {
      if (b.y > GOAL_H + POST_R) continue;
      const dx = b.x - px, dz = b.z - pz, d = len(dx, dz), r = BALL_R + POST_R;
      if (d >= r || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d;
      b.x = px + nx * r; b.z = pz + nz * r;
      const vn = b.vx * nx + b.vz * nz;
      if (vn < 0) {
        b.vx -= 1.7 * vn * nx; b.vz -= 1.7 * vn * nz;
        if (-vn > 2) s.ev.push({ t: "post", x: b.x, z: b.z });
      }
    }
  }
  // Over the touchline: out (the whole ball over the line).
  if (b.z > HALF_W + BALL_R || b.z < -HALF_W - BALL_R) { b.out = 1; return; }
  for (const end of [1, -1] as const) {
    const line = end * HALF_L;
    const edge = line + end * BALL_R;
    const crossed = end > 0 ? ox <= edge && b.x > edge : ox >= edge && b.x < edge;
    if (crossed && !(Math.abs(b.z) < GOAL_HALF && b.y < GOAL_H)) {
      // Off the bar back into play; else over the goal line beside or above the goal: out.
      const bar = Math.abs(b.z) < GOAL_HALF + POST_R && b.y < GOAL_H + BALL_R + POST_R;
      if (bar) {
        b.x = line - end * BALL_R;
        b.vx = -b.vx * 0.55; b.vy = Math.abs(b.vy) * 0.6 + 0.8;
        s.ev.push({ t: "post", x: b.x, z: b.z });
      } else { b.out = 2; return; }
    }
    const inside = end > 0 ? b.x > line : b.x < line;
    if (!inside) continue;
    // In the net: its sides, roof and back hold it.
    if (Math.abs(b.z) > GOAL_HALF - BALL_R) { b.z = (b.z > 0 ? 1 : -1) * (GOAL_HALF - BALL_R); b.vz = -b.vz * 0.3; }
    if (b.y > GOAL_H - BALL_R) { b.y = GOAL_H - BALL_R; b.vy = -Math.abs(b.vy) * 0.3; }
    const back = line + end * (NET_DEPTH - BALL_R);
    if (end > 0 ? b.x > back : b.x < back) {
      const sp = Math.abs(b.vx);
      b.x = back;
      b.vx = -b.vx * 0.15; b.vz *= 0.4; b.vy *= 0.4;
      if (sp > 2) s.ev.push({ t: "net", end, y: b.y, z: b.z, speed: sp });
    }
  }
}

/** Has the ball crossed a goal line into the net? +1: in the +x goal (team 0 scored), −1, or 0. */
export function goalLine(b: Ball): 1 | -1 | 0 {
  if (Math.abs(b.z) >= GOAL_HALF || b.y >= GOAL_H) return 0;
  if (b.x > HALF_L + BALL_R) return 1;
  if (b.x < -HALF_L - BALL_R) return -1;
  return 0;
}

/** Seconds of play in the period under way (extra time is shorter). */
export const periodLength = (s: MatchState) => (s.golden ? EXTRA_SECONDS : PERIOD_SECONDS);

/** The clock as shown: the period's 12 minutes (extra time's 3) counting down. */
export const clockText = (s: MatchState) => {
  const shown = (s.golden ? EXTRA_MINUTES : PERIOD_MINUTES) * 60;
  const left = Math.max(0, shown * (1 - s.clock / periodLength(s)));
  const whole = Math.ceil(left - 1e-9);
  const m = Math.floor(whole / 60);
  const sec = whole - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};

/** «1-й период», «Овертайм», «Пенальти». */
export const periodText = (s: MatchState) =>
  s.phase === Phase.Shootout || s.shootout ? "Пенальти" : s.golden ? "Овертайм" : "Основное время";
