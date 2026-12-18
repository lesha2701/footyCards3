/**
 * «Хрюкбол»: a 4-a-side football match (a keeper and three a side) on a small
 * pitch walled in by boards, so the ball never goes out. Written from scratch
 * the way the classic arcade football games do it: the ball is a real physical
 * object that only ever moves because somebody kicked it (a dribble is a run of
 * small touches, the ball rolls ahead, slows on the grass and he catches it up),
 * the players are discs that run with limited acceleration, and the drawing
 * only reads this state.
 *
 * The simulation (this folder, three.js-free) is a pure function of the setup
 * and the input of each tick, stepped at a fixed 60 Hz; it uses + − × ÷ and
 * Math.sqrt only and its own seeded generator, so it runs the same everywhere.
 *
 * World: metres, the centre spot at the origin, x along the pitch, z across it,
 * y up. Team 0 attacks +x, team 1 attacks −x.
 */

export const HZ = 60;
/** His strides: standing, walking the ball (both feet), running and sprinting with it (his right foot). */
export const Gait = { Still: 0, Walk: 1, Run: 2, Sprint: 3 } as const;
/** Metres one cycle of each gait's loop carries him. The AA Soccer pack's dribble (0.667 s, its
 * planted foot going back at ~2 m/s: 1.33 m a cycle) walks it and runs it — at a run quicker
 * feet, 2.2 m a cycle; the AA run (2.45 m a cycle, 0.567 s) sprints with it. */
export const STRIDE = [1, 1.33, 2.45, 2.45];
/** Where in the cycle each foot meets the ball — right (first), left (second): the carrying loops'
 * contact frames, measured when they're baked (the dribble 0.600 / 0.667 s, the run 0.535 /
 * 0.567 s). At every pace his right only, once a stride (`rightOnly`); the second foot is kept
 * for the gaits that may come back to both. */
export const touchAt = (gait: number, second: boolean) =>
  gait >= Gait.Run ? (second ? 0.444 : 0.944) : second ? 0.4 : 0.9;
/** The gaits he plays it with his right foot alone. */
export const rightOnly = (gait: number) => gait !== Gait.Still;
export const TICK = 1 / HZ;
export const HALF_L = 18;
export const HALF_W = 11;
export const GOAL_HALF = 2.6;
export const GOAL_H = 2.1;
/** Who a man is: a pig (super «Таран»), a footballer («Сухой лист»), a wolf cub («Зигзаг»),
 * a shark («Торпеда»), a bee («Жало»), a beach girl («Банан»), Пеналду («Ножницы»). */
export const BREED_PIG = 0;
export const BREED_MAN = 1;
export const BREED_WOLF = 2;
export const BREED_SHARK = 3;
export const BREED_BEE = 4;
export const BREED_GIRL = 5;
export const BREED_PENALDO = 6;
export const BREED_BLONDE = 7;
export const BREED_PARA = 8;
/** A polar bear: his super is no strike — «Холодильник» drops on their keeper (`dropFridge`). */
export const BREED_BEAR = 9;
/** A ninja: his super is no strike — «Цепь» pulls their keeper out of goal (on the ball) or the man
 * on it to him (without it); see `throwChain`. */
export const BREED_NINJA = 10;
/** A hippo: his super is no strike — «Пук», a big cloud about him: theirs in it choke and lose the ball (`superFart`). */
export const BREED_HIPPO = 11;
/** Who swings a bat instead of a fist: the man hit goes down. Nobody yet — the batter is a character of his own to come. */
export const BATTERS: readonly number[] = [];
export const NET_DEPTH = 1.4;
/** The keeper's area. */
export const BOX_D = 6.5;
export const BOX_HALF = 7.5;
export const BALL_R = 0.11;
export const POST_R = 0.07;

/** The match's length on the clock (s); level at the end: a golden goal, for at most this long. */
export const MATCH_SECONDS = 60;
export const GOLDEN_SECONDS = 30;

/** Men per side: the keeper and three. */
export const SIDE = 4;
export const PLAYERS = SIDE * 2;

export const GRAVITY = 9.81;
/** A rolling ball slows by this (m/s²) on the sand. Constant through a match, so a pass can be
 * planned exactly; each pitch has its own (`Setup.ground`, `MatchState.roll`). */
export const ROLL_DECEL = 3.2;
/** The rolling friction of each ground (m/s²): sand holds the ball, a stadium's grass lets it run,
 * packed snow is in between (its ice patches still let it slide on — `ICE_ROLL`). */
export const GROUND_ROLL = { sand: ROLL_DECEL, grass: 1.9, snow: 2.7 } as const;
export type Ground = keyof typeof GROUND_ROLL;
/** A landing ball keeps this much of its fall, and of its pace along the ground. */
const RESTITUTION = 0.5;
const BOUNCE_KEEP = 0.82;
/** The boards give it back with this much of its pace. */
const BOARD_BOUNCE = 0.6;
/** The air: a slight drag on a flying ball (per tick). */
const AIR_KEEP = 0.9985;

export const enum Act {
  /** Running about, on the ball or not. */
  None,
  /** Winding up a kick; the ball goes on `actLen`. */
  Kick,
  /** A standing tackle: a lunge at the ball. */
  Tackle,
  /** Knocked off balance: slow for a moment. */
  Stagger,
  /** The keeper diving across his goal. */
  Dive,
  /** The keeper with the ball in his hands. */
  Hold,
  /** After a goal. */
  Celebrate,
  /** A trick on the ball (a roulette or a step-over): he goes round his man with it. */
  Feint,
  /** A sliding tackle: feet first along the grass at the ball, then up again. */
  Slide,
  /** A swing of the fist (or the elbow) at the man in front. */
  Punch,
  /** Punched: stars round his head, he stands a moment. */
  Dazed,
  /** Hit by a tomato: slips, down on the grass, up again. */
  Slip,
  /** «Удар с ноги»: a roundhouse kick at the man in front (bought for Stars). */
  Roundhouse,
  /** Kicked: knocked down backwards, up again. */
  Knocked,
}

/** Pass, Lob, Shot, Clear, Throw (the keeper's), Cross (into the box, to a head),
 * and three struck in the air: Header, Volley (side-on, at knee height), Bicycle (over his head). */
export const enum Kick { Pass, Lob, Shot, Clear, Throw, Cross, Header, Volley, Bicycle }

export const enum Phase { Kickoff, Play, Goal, FullTime }

/** How the last kick was struck, beyond its kind (`Ball.how`): a plain one, a diving header
 * («рыбкой»), a back-heel («пяткой»), or flicked up over the man in front («радуга»). */
export const enum How { Plain, Fish, Heel, Rainbow }

export type Player = {
  i: number;
  team: 0 | 1;
  /** 0 the keeper, 1 the back, 2 and 3 the forwards (left, right as he attacks). */
  slot: number;
  /** Who he is (`BREED_*`): his super strike goes by it. */
  breed: number;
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
  /** Ticks he carries on the way of his first touch by himself (the stick let go). */
  carry: number;
  /** The foot he plays the ball with, dribbling (0 his right, 1 his left): a turn with it
   * hands it to the foot that made the turn, and now and then he swaps on the run. */
  foot: number;
  /** «Пас и открывайся»: ticks left of his run on after a pass, to (`goX`, `goZ`) — the one-two. */
  go: number;
  goX: number;
  goZ: number;
  /** Footfalls to let go by without a touch (in space the ball's knocked on a stride ahead). */
  skip: number;
  /** His stride (`Gait`) and how far into its cycle (0..1): the ground he covers moves it on, and the
   * picture plays the run loop at this place — so his foot swings through the ball on the tick it's pushed. */
  gait: number; cyc: number; cycPrev: number;
  /** The way he means to take the ball he has (unit; 0, 0: nowhere — he stands over it). */
  wantX: number; wantZ: number;
  /** And the pace he means to take it at (m/s). */
  wantV: number;
  /** Ticks before he may go into a tackle again. */
  tackleCool: number;
  /** The way he set off in a dive (+1 / −1 along z). */
  diveSide: number;
  /** Will the dive reach it (rolled as he sets off). */
  diveGood: boolean;
  /** The slide has already met the ball or the man. */
  slid: boolean;
  /** The way a trick takes him (+1 / −1: to his left / right). */
  feintSide: number;
  /** The human pressed to strike a ball still in the air: ticks the press waits for it; a pass (not a shot). */
  queue: number;
  queuePass: boolean;
  /** The stick's way when the queued pass was pressed (0, 0: none) — kept if he lets go of it. */
  queueX: number;
  queueZ: number;
  /** A shot pressed early: its power when it goes. */
  queuePower: number;
  /** «Ножницы»: the ball flicked up, he waits under it this many ticks more to strike it over his head. */
  scissor: number;
  /** Combos: the tick his last trick ends, the tick a team-mate's pass reached him (−1: none). */
  feintAt: number;
  gotAt: number;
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
  /** A super strike: a fireball that bends. */
  sup?: boolean;
  /** An air strike: where he meets the ball. */
  cx?: number;
  cz?: number;
  /** A cross or a keeper's throw: the height it arrives at (m). */
  h?: number;
  /** A header met low, at full stretch («рыбкой»). */
  fish?: boolean;
  /** A pass behind him, off his heel: he doesn't turn for it. */
  heel?: boolean;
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
  /** Bend (m/s², across its way: + to its left) that wears off; a fireball of a super strike. */
  curl: number;
  fire: boolean;
  /** A fireball's extra fall (m/s²): «Сухой лист» dips under the bar. */
  dip: number;
  /** A fireball's bend flips every this many ticks: the cub's zigzag (0: it doesn't). */
  zig: number;
  /** «Торпеда»: skims the ground till this tick after the kick, then leaps at `hopV` (0: it doesn't). */
  hop: number;
  hopV: number;
  /** «Жало»: at this tick after the kick it darts across at `dartV` (0: it doesn't). */
  dart: number;
  dartV: number;
  /** How the last kick was struck (`How`). */
  how: number;
};

export type TeamStats = { name: string; goals: number; shots: number; onTarget: number; passes: number; tackles: number; saves: number; possTicks: number };

export type MatchEvent =
  | { t: "kick"; p: number; kind: Kick; speed: number; how?: number }
  | { t: "touch"; p: number; drag?: boolean; foot?: number; turn?: number; sharp?: boolean; knock?: boolean }
  | { t: "trap"; p: number; high?: boolean; sway?: number }
  | { t: "tackle"; p: number; on: number; won: boolean }
  | { t: "save"; p: number; caught: boolean }
  | { t: "post"; x: number; z: number }
  | { t: "board"; x: number; z: number; speed: number }
  | { t: "net"; end: 1 | -1; y: number; z: number; speed: number }
  /** `kind` / `sup` / `how`: the last kick into the net (an overhead kick, a super strike, a diving header...). */
  /** `sb`: the breed the super goes to when it isn't the scorer's (into the goal the fridge emptied). */
  | { t: "goal"; team: 0 | 1; p: number; golden: boolean; kind: Kick; sup: boolean; how: number; sb?: number }
  /** A strike after a trick (`feint`) or first time off a team-mate's pass (`onetouch`): harder, and it charges the super. */
  | { t: "combo"; p: number; k: "feint" | "onetouch" }
  /** A tackle shrugged off: the man on the ball (`p`) shoulders the tackler (`on`) away. */
  | { t: "barge"; p: number; on: number; loose?: boolean }
  | { t: "whistle"; n: number }
  | { t: "kickoff" }
  | { t: "super"; p: number; breed: number }
  /** «Холодильник»: dropped by `p` (it falls now), lands on their keeper `on` (`land`: this tick it hits him). */
  | { t: "fridge"; p: number; on: number; land?: boolean }
  /** «Цепь»: thrown by `p` at `on` (`gk`: their keeper); `hook`: this tick it catches him. */
  | { t: "chain"; p: number; on: number; gk: boolean; hook?: boolean }
  | { t: "feint"; p: number; beat: number; rainbow?: boolean }
  /** Run over the chicken: his side's super charges. */
  | { t: "chicken"; p: number; x: number; z: number }
  /** The crab's claw: he trips. */
  | { t: "pinch"; p: number }
  | { t: "punch"; p: number; on: number; boot?: boolean; bat?: boolean }
  | { t: "tomato"; p: number; snow?: boolean }
  /** «Пук» let off, and a man caught in a cloud (he chokes). */
  | { t: "fart"; p: number; big?: boolean }
  | { t: "gassed"; on: number }
  /** A tomato (a snowball) lands: on a man (`on`), or on the grass (−1). */
  | { t: "splat"; x: number; y: number; z: number; on: number; snow?: boolean }
  /** A wave runs in from the sea (the beach). */
  | { t: "wave" }
  | { t: "end" };

/** `away`: ticks off the pitch (0: on it); `t`: ticks to its next turn; `cool`: the crab's claw resting. */
export type Critter = { kind: 0 | 1; x: number; z: number; vx: number; vz: number; t: number; away: number; cool: number };
/** «Пук»: a green cloud left where he was; `t` ticks old, `hit` the men it has already got (bits by index). */
/** `big`: the hippo's super, wider (`GAS_BIG`). */
export type Gas = { x: number; z: number; t: number; team: 0 | 1; by: number; hit: number; big?: boolean };

export type Tomato = { x: number; y: number; z: number; vx: number; vy: number; vz: number; team: 0 | 1; by: number;
  /** A snowball (the snow arena), not a tomato. */
  snow?: boolean };

export type Setup = {
  home: string;
  away: string;
  seed: number;
  /** 0 easy, 1 normal, 2 hard: how sharp the boars are. */
  level: number;
  /** Wins in a row: the boars get a touch sharper. */
  anger?: number;
  /** Our «Удар с ноги» for this match (bought for Stars, taken by the server at the kick-off). */
  kicks?: number;
  /** A match with a friend (`createMatch` with `versus`): team 1 is a human too, both sides alike. */
  versus?: boolean;
  /** With a friend: each side's own bought «Удар с ноги» (both phones get the same pair). */
  boots?: [number, number];
  /** Who each man is (`BREED_*`, by index; missing: a pig). */
  breeds?: number[];
  /** Played in the snow: snowballs besides the tomatoes, and ice on the pitch. */
  snow?: boolean;
  /** Played on the beach: waves now and then (`traps.ts`). */
  beach?: boolean;
  /** The pitch underfoot (missing: sand). */
  ground?: Ground;
};

export type MatchState = {
  tick: number;
  /** Seconds played. */
  clock: number;
  phase: Phase;
  phaseT: number;
  /** In the golden goal. */
  golden: boolean;
  kickoffTeam: 0 | 1;
  /** The side that scored last (−1: nobody yet). */
  scored: -1 | 0 | 1;
  players: Player[];
  ball: Ball;
  teams: [TeamStats, TeamStats];
  /** The man the human plays (always on team 0), or −1 when nobody plays. */
  user: number;
  /** A match with a friend: the man the second human plays on team 1 (−1: the computer's side). */
  user1: number;
  /** How sharp each side's AI is, 0..1. */
  skill: [number, number];
  /** Each side's super strike, charging 0..1 (full: ready). */
  power: [number, number];
  /** Each human's stick last tick (side 0, side 1). */
  lastMx: [number, number]; lastMz: [number, number];
  /** The thumb that was down when the game changed his man steers nobody (EA FC's move
   * assistance) until it lifts, turns, or `lockT` passes (with no pass on its way to him). */
  lockX: [number, number]; lockZ: [number, number]; lockT: [number, number];
  /** A pass on its way to the human's man: where his stick points, for the first touch (0, 0: none). */
  recvX: [number, number]; recvZ: [number, number];
  /** The chicken (kind 0) and the crab (kind 1) about the pitch. */
  critters: Critter[];
  /** Tomatoes in flight. */
  tomatoes: Tomato[];
  /** Punches and tomatoes each side has left this match. */
  fists: [number, number];
  ammo: [number, number];
  /** Snowballs each side has left (the snow arena only; elsewhere 0). */
  snowballs: [number, number];
  /** «Удар с ноги» each side has left (ours: the ones bought, taken for this match). */
  boots: [number, number];
  /** «Пук» each side has left, and the clouds hanging about. */
  farts: [number, number];
  gas: Gas[];
  /** A side that swings bats instead of fists (the batter's side; the dev stand's `?bat`). */
  bats: [boolean, boolean];
  /** Ice patches (the snow): x, z, radius, ... */
  ice: number[];
  /** The ball's rolling friction on this pitch (m/s², `GROUND_ROLL`). */
  roll: number;
  /** The beach: ticks to the next wave (−1: no waves here), and how far into the one running (−1: none). */
  wave: number;
  waveT: number;
  /** «Холодильник» on a keeper: `on` the keeper, `team` the side that dropped it, `t` ticks since (null: none). */
  fridge: { on: number; team: number; t: number } | null;
  /** «Цепь» on its way or pulling: `p` the ninja, `on` whom it caught, `gk` their keeper, `ball` the ball
   * dragged along with him, `t` ticks since (null: none). */
  chain: { p: number; on: number; team: number; gk: boolean; ball: boolean; t: number } | null;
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

/** On an ice patch (the snow). */
export function onIce(s: MatchState, x: number, z: number): boolean {
  const a = s.ice;
  for (let k = 0; k < a.length; k += 3) {
    const dx = a[k] - x, dz = a[k + 1] - z;
    if (dx * dx + dz * dz < a[k + 2] * a[k + 2]) return true;
  }
  return false;
}
/** On the roof of a net: the pace it keeps each tick, and the sag that rolls it back to the pitch (m/s²). */
const ROOF_KEEP = 0.97;
const ROOF_TILT = 4;
/** The ball's rolling friction kept on the ice. */
const ICE_ROLL = 0.3;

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
export const rollSpeed = (d: number, end: number, roll = ROLL_DECEL) => Math.sqrt(end * end + 2 * roll * Math.max(0, d));
/** How long (s) a ground ball from speed `v` takes to cover `d` metres (Infinity if it stops first). */
export function rollTime(v: number, d: number, roll = ROLL_DECEL): number {
  const q = v * v - 2 * roll * d;
  if (q < 0) return Infinity;
  return (v - Math.sqrt(q)) / roll;
}

/** One tick of the free ball: flight, bounce, roll, the boards, the posts and the
 * nets. A goal is the caller's to see (the ball past the line in the mouth). */
export function stepBall(s: MatchState) {
  const b = s.ball;
  b.since += 1;
  if (b.fire && b.hop > 0 && b.since >= b.hop) { b.vy = b.hopV; b.hop = 0; }
  if (b.fire && b.dart > 0 && b.since >= b.dart) { b.vz = b.dartV; b.dart = 0; }
  const flying = b.y > BALL_R + 0.005 || b.vy > 0;
  if (flying) {
    b.vy -= (GRAVITY + (b.fire ? b.dip : 0)) * TICK;
    b.vx *= AIR_KEEP; b.vz *= AIR_KEEP;
  } else {
    // Rolling: friction, to a stop.
    b.y = BALL_R; b.vy = 0;
    const v = len(b.vx, b.vz), dec = s.roll * TICK * (s.ice.length && onIce(s, b.x, b.z) ? ICE_ROLL : 1);
    if (v <= dec) { b.vx = 0; b.vz = 0; }
    else { const k = (v - dec) / v; b.vx *= k; b.vz *= k; }
  }
  // The bend: across its way, wearing off.
  if (b.curl !== 0) {
    const v = len(b.vx, b.vz);
    if (v > 2) { const ax = (-b.vz / v) * b.curl * TICK, az = (b.vx / v) * b.curl * TICK; b.vx += ax; b.vz += az; }
    // The zigzag: the bend flips (the first after half a beat, so it weaves round its line).
    if (b.fire && b.zig > 0) { if ((b.since + (b.zig >> 1)) % b.zig === 0) b.curl = -b.curl; }
    else {
      b.curl *= 0.985;
      if (Math.abs(b.curl) < 0.2) b.curl = 0;
    }
  }
  if (b.fire && len(b.vx, b.vz) < 9) b.fire = false;
  const ox = b.x;
  b.x += b.vx * TICK;
  b.y += b.vy * TICK;
  b.z += b.vz * TICK;
  if (b.y < BALL_R) {
    b.y = BALL_R;
    if (b.vy < -1.4) {
      b.vy = -b.vy * RESTITUTION;
      b.vx *= BOUNCE_KEEP; b.vz *= BOUNCE_KEEP;
    } else b.vy = 0;
  }
  // Side boards.
  const zMax = HALF_W - BALL_R;
  if (b.z > zMax || b.z < -zMax) {
    const sp = Math.abs(b.vz);
    b.z = b.z > 0 ? zMax - (b.z - zMax) : -zMax + (-zMax - b.z);
    b.vz = -b.vz * BOARD_BOUNCE;
    if (sp > 1.5) s.ev.push({ t: "board", x: b.x, z: b.z, speed: sp });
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
  // The ends: into the goal mouth, off the bar, or off the boards beside the goal.
  for (const end of [1, -1] as const) {
    const line = end * HALF_L;
    const edge = line - end * BALL_R;
    const crossed = end > 0 ? ox <= edge && b.x > edge : ox >= edge && b.x < edge;
    // Over the bar: on, above the goal (onto the roof of its net).
    const over = Math.abs(b.z) < GOAL_HALF + POST_R && b.y >= GOAL_H + BALL_R + POST_R;
    if (crossed && !over && !(Math.abs(b.z) < GOAL_HALF - BALL_R && b.y < GOAL_H - BALL_R)) {
      // Not into the mouth: the bar, or the boards beside and above the goal.
      const bar = Math.abs(b.z) < GOAL_HALF + POST_R && b.y < GOAL_H + BALL_R + POST_R;
      const sp = Math.abs(b.vx);
      b.x = edge;
      b.vx = -b.vx * (bar ? 0.55 : BOARD_BOUNCE);
      if (bar) { b.vy = Math.abs(b.vy) * 0.6 + 0.8; s.ev.push({ t: "post", x: b.x, z: b.z }); }
      else if (sp > 1.5) s.ev.push({ t: "board", x: b.x, z: b.z, speed: sp });
    }
    const inside = end > 0 ? b.x > line : b.x < line;
    if (!inside) continue;
    if (b.y > GOAL_H) {
      // Above the goal: the tops of its side nets, the stand's net behind, and the roof it drops
      // on — the roof sags towards the pitch, so a ball on it rolls back off over the bar.
      if (Math.abs(b.z) > GOAL_HALF) { b.z = (b.z > 0 ? 1 : -1) * GOAL_HALF; b.vz = -b.vz * 0.3; }
      const backX = line + end * NET_DEPTH;
      if (end > 0 ? b.x > backX : b.x < backX) { b.x = backX; b.vx = -b.vx * 0.3; }
      const top = GOAL_H + BALL_R + 0.02;
      if (b.y < top) {
        const sp = -b.vy;
        b.y = top;
        b.vy = sp > 1.5 ? sp * 0.25 : 0;
        b.vx = b.vx * ROOF_KEEP - end * ROOF_TILT * TICK; b.vz *= ROOF_KEEP;
        if (sp > 2) s.ev.push({ t: "net", end, y: GOAL_H, z: b.z, speed: sp });
      }
      continue;
    }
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

export const clockText = (s: MatchState) => {
  const left = Math.max(0, s.golden ? MATCH_SECONDS + GOLDEN_SECONDS - s.clock : MATCH_SECONDS - s.clock);
  const whole = Math.ceil(left - 1e-9);
  const m = Math.floor(whole / 60);
  const sec = whole - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec}`;
};
