/**
 * «Аркада 4 на 4» (arcade): the state of a short arcade match, a keeper and
 * three a side on a small grass pitch walled in by boards (the ball never goes
 * out), no offside, no fouls, one super strike per side charged by play.
 * Grown from «Хрюкбол» (lib/pigball), which grew from «Ферги Тайм».
 *
 * The whole simulation (this folder, three.js-free) is a pure function of
 * `setup + quantized input per tick`: the scene steps it at a fixed 60 Hz and
 * only ever reads it, so a server can replay a match by running this same code
 * in V8. For that the engine uses + − × ÷ and Math.sqrt only (their results
 * are the same everywhere; Math.sin and friends are not) and its own seeded
 * generator; engine.test.ts checks both.
 *
 * World: metres, the centre spot at the origin, x along the pitch, z across
 * it, y up. Team 0 attacks +x, team 1 attacks −x.
 */

export const HZ = 60;
export const TICK = 1 / HZ;
export const HALF_L = 18;
export const HALF_W = 11;
export const GOAL_HALF = 2.6;
export const GOAL_H = 2.1;
export const NET_DEPTH = 1.4;
/** The keeper's area: his hands only work in here. */
export const BOX_D = 6.5;
export const BOX_HALF = 7.5;
export const SIX_D = 3;
export const SIX_HALF = 4;
export const PEN_SPOT = 8;
export const BALL_R = 0.11;
const POST_R = 0.06;

/** Two and a half minutes on the clock; level at the end, a golden goal for at most this long more. */
export const MATCH_SECONDS = 60;
export const GOLDEN_SECONDS = 30;
/** Clock seconds per tick. */
export const CLOCK_RATE = 1 / HZ;
/** Men per side: the keeper and three. */
export const SIDE = 4;
export const PLAYERS = SIDE * 2;

const GRAVITY = 9.81;
const DRAG_K = 0.0135;
const MAGNUS_K = 0.006;
const SPIN_DECAY = 0.08;
/** Grass: a landing ball bounces on, losing some of its pace. */
const RESTITUTION = 0.55;
const BOUNCE_FRICTION = 0.78;
/** The boards give it back with this much of its pace. */
const WALL_BOUNCE = 0.7;
/** A rolling ball slows by this (m/s²) on grass; pass planning relies on it.
 * Constant, so a pass can be planned exactly: see `rollPace`. */
export const ROLL_DECEL = 3.6;

export type Role = "GK" | "CB" | "FB" | "DM" | "CM" | "W" | "ST";

export const enum Act {
  None, Kick, Trap, Tackle, Slide, Down, Getup, Header, Volley, Feint,
  Throw, Dive, Catch, Hold, GkThrow, GkKick, Celebrate, Dejected, Stumble,
  /** «Жало»: up and away with the ball in the arms, thrown at the goal on the wing. */
  Fly,
}

export const enum Kick { None, Pass, Through, Lob, Cross, Shot, Clear, Throw, Save, Tackle, Header, Corner, GkRoll, GkPunt, Super }

export const enum Feint { Stepover, Dragback, BallRoll, Roulette }

export const enum Phase { Kickoff, Play, Dead, Goal, FullTime }

export type SetKind = "kickoff" | "throw" | "corner" | "goalkick" | "free" | "penalty";

/** What a kick will be, decided at the windup, released at the contact. */
export type KickPlan = {
  kind: Kick;
  /** Where to (y: at what height it should get there). */
  tx: number; ty: number; tz: number;
  speed: number;
  /** Side spin, rad/s (+ bends it to the left of its flight). */
  curl: number;
  /** Who it's for (-1: nobody, a shot). */
  to: number;
  /** Scatter (m per 10 m), set by who strikes it and how. */
  err: number;
  /** A ground ball (false: it flies). */
  ground: boolean;
};

export type Player = {
  i: number;
  team: 0 | 1;
  slot: number;
  role: Role;
  num: number;
  /** Abilities, 0-1. */
  pace: number; shot: number; pass: number; dribble: number; defend: number; save: number;
  trait: Trait;
  /** Told to stay with their best man wherever he goes. */
  tag: boolean;
  x: number; z: number; vx: number; vz: number;
  /** Facing, unit. */
  hx: number; hz: number;
  /** Where the brain wants him and how fast (m/s). */
  tx: number; tz: number; want: number;
  /** Looks at the ball instead of where he runs (a defender backing off). */
  faceBall: boolean;
  act: Act; actT: number; actLen: number;
  /** The foot (1 right, −1 left), or the side of a dive / feint. */
  side: number;
  /** Feint type; save type. */
  sub: number;
  /** Height of the jump (m; presentation reads it too). */
  air: number;
  plan: KickPlan | null;
  /** Ticks until he may tackle or take the ball again. */
  cool: number;
  /** Beaten by a feint: this many ticks off balance, this way. */
  beat: number; beatX: number; beatZ: number;
  /** Past the second-last defender when the pass was played. */
  off: boolean;
  /** Legs, 0-1: a sprint spends them, walking gives them back. */
  stamina: number;
  /** His pace going into a feint (m/s): it only sells at a walk. */
  runUp: number;
  /** Ticks left of the ball's roll to his next touch in the dribble. */
  touch: number;
  /** The length of that roll, ticks. */
  touchLen: number;
  /** Where the last touch left the ball from. */
  touchX: number;
  touchZ: number;
  /** The roll that touch gave it: how far it goes (m) and along which line,
   * and which way he himself was going then. */
  touchU: number; tux: number; tuz: number; pux: number; puz: number;
  /** The gait he was in at that touch: a new gait plans a new roll. */
  touchGait: number;
  /** His stride: the gait (`Gait`) and how far into its cycle he is (0..1),
   * this tick and the last. The legs on screen are this number, not a guess
   * from his speed, so a foot that lands stays where it landed. */
  gait: number; cyc: number; cycPrev: number;
  /** Ticks left of a run in behind, offside if the pass comes late. */
  dash: number;
  /** Attacking runs. */
  runT: number; runX: number; runZ: number;
  /** Set by the team's brain: 1 presses the ball, 2 covers; 0 holds shape. */
  duty: number;
  /** Who he marks, -1 nobody. */
  mark: number;
  /** Keeper: reaction left, whether he'll get to the shot. */
  react: number; saves: boolean; hands: number;
  /** Keeper: how many ticks of his reaction were cut so he goes in time. */
  late: number;
  /** The super strike's charge, 0..1: full, the next shot is the super one. */
  power: number;
  /** His super strike (`Setup.tricks`, else `TRICK_OF_SLOT`). */
  trick: Trick;
  /** Ticks left of the rubber duck's legs. */
  boost: number;
};

export type Ball = {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Spin, rad/s. */
  sx: number; sy: number; sz: number;
  owner: number;
  /** Last touch (player), and which kick is under way. */
  last: number; kick: Kick; kicker: number;
  /** The player the ball is for (-1 nobody). */
  to: number;
  /** Ticks since the last kick. */
  since: number;
  inNet: boolean;
  /** Where it was struck from. */
  fromX: number; fromZ: number;
  /** For the rendering. */
  roll: number;
  /** A super strike's trick (`Trick`), its clock and where it is going. */
  trick: Trick; trickT: number; trickV: number; aimX: number; aimZ: number;
  /** The corkscrew's turning push (m/s across and up). */
  trickA: number; trickB: number;
};

/** The super strikes the engine knows. The prototype gives every man the
 * zigzag («Молния») unless `Setup.tricks` picks his; later a card's talent will. */
export const enum Trick { None, Cannon, Zigzag, Meteor, Hop, Spiral, Boomerang, Fly }
export const TRICK_OF_SLOT: readonly Trick[] = [Trick.None, Trick.Zigzag, Trick.Zigzag, Trick.Zigzag];
export const TRICK_NAME: Record<Trick, string> = {
  [Trick.None]: "", [Trick.Cannon]: "Пушка", [Trick.Zigzag]: "Молния", [Trick.Meteor]: "Метеор",
  [Trick.Hop]: "Попрыгун", [Trick.Spiral]: "Штопор", [Trick.Boomerang]: "Бумеранг", [Trick.Fly]: "Жало",
};
/** «Жало»: the flight with the ball (ticks up, ticks in the air before the throw,
 * ticks coming down), its pace (m/s), height (`Player.air`) and how near the goal
 * line it stops and hovers (m). */
export const FLY_UP = 12;
export const FLY_THROW = 42;
export const FLY_LAND = 16;
export const FLY_PACE = 8.5;
export const FLY_H = 1.1;
export const FLY_STOP = 4;
/** «Попрыгун»: low hops at the goal, re-aimed at every landing (m/s on, m/s up). */
export const HOP_PACE = 17;
export const HOP_UP = 3.4;
/** «Штопор»: on at this pace, the push across and up turning round the line by
 * this much a tick (cos, sin of 0.4 rad: literals, no Math.cos in the engine). */
export const SPIRAL_PACE = 24;
export const SPIRAL_PUSH = 9;
const SPIRAL_C = 0.9210609940028851, SPIRAL_S = 0.3894183423086505;
/** «Бумеранг»: out wide at this pace across, steered back on to the aim. */
export const BOOMERANG_OUT = 9;
/** The zigzag swings this hard (m/s across), every this many ticks. */
const ZIG = 7;
const ZIG_EVERY = 8;
/** The meteor comes down at this pace. */
const METEOR_PACE = 30;

/** What a super strike's trick does to the ball, once a tick. */
function stepTrick(s: MatchState) {
  const b = s.ball;
  if (b.trick === Trick.None) return;
  if (b.kick !== Kick.Super || b.owner >= 0 || b.inNet) {
    b.trick = Trick.None;
    return;
  }
  b.trickT += 1;
  if (b.trick === Trick.Zigzag) {
    if (b.trickT % ZIG_EVERY === 0) {
      const k = (b.trickT / ZIG_EVERY) % 2 === 1 ? 1 : -1;
      // The first swing is half: it weaves about its line, not off it.
      const w = b.trickT === ZIG_EVERY ? ZIG / 2 : ZIG;
      b.vz = b.trickV + k * w;
      predict(s);
    }
  } else if (b.trick === Trick.Meteor) {
    // Up, and at the top it turns and comes down on the goal like a stone.
    if (b.trickV === 0 && b.vy <= 0) {
      const dx = b.aimX - b.x, dy = 0.5 - b.y, dz = b.aimZ - b.z;
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      b.vx = (dx / l) * METEOR_PACE; b.vy = (dy / l) * METEOR_PACE; b.vz = (dz / l) * METEOR_PACE;
      b.sx = 0; b.sy = 0; b.sz = 0;
      b.trickV = 1;
      s.ev.push({ t: "meteor" });
      predict(s);
    }
  } else if (b.trick === Trick.Hop) {
    // Coming down: up again, at the goal once more.
    if (b.trickT > 3 && b.y < 0.3 && b.vy <= 0) {
      const dx = b.aimX - b.x, dz = b.aimZ - b.z;
      const l = Math.sqrt(dx * dx + dz * dz) || 1;
      b.vx = (dx / l) * HOP_PACE; b.vz = (dz / l) * HOP_PACE; b.vy = HOP_UP;
      s.ev.push({ t: "hop" });
      predict(s);
    }
  } else if (b.trick === Trick.Spiral) {
    // The push turns round the line; across it rides on the line's own pace,
    // up it holds the ball against its weight for the tick.
    if (Math.abs(b.z) > HALF_W - 0.6 || Math.abs(b.x) > HALF_L - 0.3) {
      b.trick = Trick.None;
      return;
    }
    const a = b.trickA * SPIRAL_C - b.trickB * SPIRAL_S, c = b.trickA * SPIRAL_S + b.trickB * SPIRAL_C;
    b.trickA = a; b.trickB = c;
    b.vz = b.trickV + a;
    b.vy = c + GRAVITY * TICK * 0.5;
    if (b.trickT % PRED_STEP === 0) predict(s);
  } else if (b.trick === Trick.Boomerang) {
    // Steered back so as to be on the aim when it gets to the goal.
    const t = (b.aimX - b.x) / (b.vx || 1);
    if (t > 0.08) {
      const acc = (2 * (b.aimZ - b.z - b.vz * t)) / (t * t);
      b.vz += clamp(acc, -60, 60) * TICK;
      if (b.trickT % PRED_STEP === 0) predict(s);
    }
  }
}

export type SetPiece = {
  kind: SetKind; team: 0 | 1; x: number; z: number; taker: number; t: number;
  /** The taker stands at the ball. */
  ready: boolean;
  /** This kick is played in the swipe scene: its seed (see `SceneKick`). */
  scene: number;
  /** The routine they have agreed on, 0..3 (-1: not yet). */
  routine: number;
};

/** A penalty or a close free kick with the human in it is played out in the
 * set-piece scene; only its outcome comes back to the match. */
export type SceneKick = {
  /** "keep": their penalty, the human in goal. */
  kind: "penalty" | "free" | "keep";
  seed: number;
  /** How good the man on the ball is, as a card (55..95). */
  rating: number;
  /** Metres from the goal line and along it, the free kick's spot. */
  distance: number;
  offset: number;
};
export type SceneOutcome = "goal" | "save" | "miss" | "wall";

export type Team = { name: string; rating: number; goals: number; shots: number; onTarget: number; passes: number; passesOk: number; corners: number; fouls: number; possTicks: number; tackles: number; supers: number };

export type MatchEvent =
  | { t: "kick"; p: number; kind: Kick; speed: number }
  | { t: "post" } | { t: "bar" } | { t: "net" } | { t: "bounce" }
  | { t: "goal"; team: 0 | 1; p: number; kind: Kick; long: boolean; assist: number }
  | { t: "save"; p: number; held: boolean } | { t: "miss"; p: number; near: boolean }
  | { t: "whistle"; n: number } | { t: "out"; set: SetKind; team: 0 | 1 }
  | { t: "tackle"; p: number; won: boolean } | { t: "foul"; p: number; on: number }
  | { t: "offside"; p: number } | { t: "feint"; p: number; beat: number }
  | { t: "plan"; team: 0 | 1; kind: "style" | "siege" | "protect"; style?: Style }
  | { t: "switch"; p: number } | { t: "halfchance" } | { t: "added"; seconds: number }
  /** Everybody was moved at once: the picture cuts. */
  | { t: "cut" }
  /** Off the boards; a super strike goes; someone's super is charged; the keeper is blown into his net. */
  | { t: "wall"; speed: number } | { t: "super"; p: number; trick: Trick } | { t: "meteor" } | { t: "charged"; team: 0 | 1 } | { t: "stun"; p: number; by: number } | { t: "whiff"; p: number } | { t: "blown"; p: number }
  | { t: "golden" }
  /** «Попрыгун» bounces up again. */
  | { t: "hop" }
  /** «Жало» takes off with the ball. */
  | { t: "fly"; p: number };

export type Setup = {
  seed: number; home: string; away: string; homeRating: number; awayRating: number;
  /** How good the AI side is: 0 easy, 1 normal, 2 hard. */
  level?: 0 | 1 | 2;
  /** Each side's super strikes by slot (else `TRICK_OF_SLOT`). */
  tricks?: readonly [readonly Trick[], readonly Trick[]];
  /** The match's length on the clock (s), `MATCH_SECONDS` if not given. */
  seconds?: number;
};

/** How a side means to play tonight. */
export const enum Style { Balanced, Press, Block, Counter }
/** What he is in the side, beyond his position. */
export const enum Trait { None, Playmaker, Dribbler, Target, Poacher }

export type Gameplan = {
  style: Style;
  /** The back line's shift up the pitch (m), how far up one man goes to the ball,
   * and from where they hunt it in numbers. */
  line: number; press: number; hunt: number;
  /** 0..1, what the score and the clock ask for: everything forward, or shut up shop. */
  siege: number; protect: number;
  /** Bits: what has been announced. */
  said: number;
};

/** What a side has noticed about the other one's habits. Fades with time. */
export type Scout = {
  /** The feints of each kind seen: the next of a kind sells less. */
  feints: number[];
  /** Balls in behind tried. */
  through: number;
  /** Which way the attacks come (z). */
  flank: number;
  /** What each of their men, by slot, has done to them. */
  threat: number[];
};

export type MatchState = {
  /** The match's length on the clock (s), from the setup. */
  length: number;
  tick: number;
  rng: number;
  phase: Phase;
  phaseT: number;
  /** Seconds of the clock since kick-off. */
  clock: number;
  /** Level at full time: the next goal wins. */
  golden: boolean;
  players: Player[];
  ball: Ball;
  /** Each side's super strike charge, 0..1: full, the next shot may be the super one. */
  energy: [number, number];
  teams: [Team, Team];
  set: SetPiece | null;
  /** Who plays for the human (-1: nobody, all AI). */
  user: number;
  plans: [Gameplan, Gameplan];
  /** What each side has learnt of the other. */
  scout: [Scout, Scout];
  /** How sharp each side is: 1 is the normal game. */
  skill: [number, number];
  /** The team in possession (the last one to control the ball). */
  poss: 0 | 1;
  /** Who's on the ball's trail, per team. */
  chaser: [number, number];
  /** Where the ball will be: x, y, z every PRED_STEP ticks from `predFrom`. */
  pred: Float64Array;
  predN: number;
  predFrom: number;
  /** Tick of the last goal, who scored it. */
  lastGoal: { tick: number; team: 0 | 1; p: number; kind: Kick; long: boolean; scene?: boolean } | null;
  /** Assist candidate: the last team-mate who touched it. */
  prevTouch: number;
  /** Ticks the user's press is remembered for an aerial chance. */
  wantShot: number;
  /** «Отбор» pressed too far off: until this tick he goes in once he is close enough. */
  tackleT: number;
  /** The human's press with the ball on its way: played first time when he gets to it. */
  want: { k: "pass" | "through" | "lob" | "shot"; power: number; curl: number; chip: boolean } | null;
  wantX: number;
  wantZ: number;
  wantT: number;
  /** User's stick idle for this many ticks. */
  idle: number;
  /** The human calls a second man to the ball. */
  contain: boolean;
  /** No automatic change of the human's man before this tick. */
  switchT: number;
  /** The thumb that was already down when the game changed his man: it was
   * steering somebody else. It counts again once it moves or lifts. */
  locked: boolean; lockX: number; lockZ: number;
  /** The stick last tick. */
  stickX: number; stickZ: number;
  /** When each team last lost the ball: the counter-press runs from here. */
  lostAt: [number, number];
  /** When each side last spent its super strike: it rests a while before charging again. */
  spentAt: [number, number];
  ev: MatchEvent[];
};

export const PRED_STEP = 4;
export const PRED_MAX = 60;

// --- generator ---------------------------------------------------------------------------------

export function rnd(s: MatchState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** About normal: −1..1, peaked at 0. */
export const rndN = (s: MatchState) => rnd(s) + rnd(s) - 1;

// --- small math ----------------------------------------------------------------------------------

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const dist = (ax: number, az: number, bx: number, bz: number) => {
  const dx = ax - bx, dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
};
export const dist2 = (ax: number, az: number, bx: number, bz: number) => {
  const dx = ax - bx, dz = az - bz;
  return dx * dx + dz * dz;
};
/** Squared distance from a point to the segment a-b. */
export function segDist2(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l = dx * dx + dz * dz || 1;
  const u = clamp(((px - ax) * dx + (pz - az) * dz) / l, 0, 1);
  const ex = ax + dx * u - px, ez = az + dz * u - pz;
  return ex * ex + ez * ez;
}

export const dirOf = (team: 0 | 1) => (team === 0 ? 1 : -1);

/** `Player.sub` of a Getup that comes out of a slide. */
export const FROM_SLIDE = 9;
/** Under this pace (m/s) a man walks the ball; above it he runs with it. */
export const WALK_DRIBBLE = 2.4;
/** The stride he is in: standing, walking the ball (the close-control take),
 * running, sprinting. */
export const Gait = { Still: 0, Walk: 1, Run: 2, Sprint: 3 } as const;
/** How far one cycle of each gait's clip carries him (m): the clip's own pace
 * times its length (dribble_jog 1.13 m/s × 0.967 s, run 4.04 × 0.733,
 * sprint 5.17 × 0.567). He advances his cycle by the ground he covers over
 * this, so faster only ever means quicker feet, never skating ones. */
export const STRIDE = [1, 1.09, 2.96, 2.93];
/** Where in a cycle the foot meets the ball (0..1): walking it, both feet in
 * turn; running, once a cycle with his own foot. */
export const touchAt = (p: Player, second: boolean) =>
  p.gait === Gait.Walk ? (second ? 0.72 : 0.19) : touchFoot(p) > 0 ? 0.74 : 0.25;
/** Which foot he plays it with: 1 right, −1 left. One man in four is left-footed. */
export const touchFoot = (p: Player) => (p.i % 4 === 3 ? -1 : 1);
export const speedOf = (b: Ball) => Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);

// --- the ball in flight --------------------------------------------------------------------------

function stepFlight(b: Pick<Ball, "x" | "y" | "z" | "vx" | "vy" | "vz" | "sx" | "sy" | "sz">, dt: number) {
  const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  const ax = -DRAG_K * speed * b.vx + MAGNUS_K * (b.sy * b.vz - b.sz * b.vy);
  const ay = -GRAVITY - DRAG_K * speed * b.vy + MAGNUS_K * (b.sz * b.vx - b.sx * b.vz);
  const az = -DRAG_K * speed * b.vz + MAGNUS_K * (b.sx * b.vy - b.sy * b.vx);
  b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  const decay = 1 - SPIN_DECAY * dt;
  b.sx *= decay; b.sy *= decay; b.sz *= decay;
}

function stepRoll(b: Pick<Ball, "x" | "y" | "z" | "vx" | "vy" | "vz">, dt: number) {
  const v = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
  if (v < 0.03) {
    b.vx = 0; b.vz = 0;
    return;
  }
  const lost = ROLL_DECEL * dt;
  const k = lost >= v ? 0 : (v - lost) / v;
  b.vx *= k; b.vz *= k;
  b.x += b.vx * dt; b.z += b.vz * dt;
  b.y = BALL_R; b.vy = 0;
}

function grounded(b: Ball | PredBall): boolean {
  return b.y <= BALL_R + 0.002 && Math.abs(b.vy) < 0.7;
}

type PredBall = { x: number; y: number; z: number; vx: number; vy: number; vz: number; sx: number; sy: number; sz: number };

function bounce(b: PredBall): boolean {
  if (b.y >= BALL_R || b.vy >= 0) return false;
  b.y = BALL_R;
  const hard = -b.vy > 0.7;
  b.vy = hard ? -b.vy * RESTITUTION : 0;
  b.vx *= BOUNCE_FRICTION; b.vz *= BOUNCE_FRICTION;
  b.sx *= 0.6; b.sy *= 0.6; b.sz *= 0.6;
  return hard;
}

const scratch: PredBall = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0 };

/** Where the ball will be for the next few seconds (no one touching it). */
export function predict(s: MatchState) {
  const b = s.ball, p = scratch;
  p.x = b.x; p.y = b.y; p.z = b.z; p.vx = b.vx; p.vy = b.vy; p.vz = b.vz; p.sx = b.sx; p.sy = b.sy; p.sz = b.sz;
  s.predFrom = s.tick;
  const dt = TICK / 2;
  let n = 0;
  for (; n < PRED_MAX; n++) {
    for (let k = 0; k < PRED_STEP * 2; k++) {
      if (grounded(p)) stepRoll(p, dt);
      else {
        stepFlight(p, dt);
        bounce(p);
      }
      walls(p, false);
    }
    s.pred[n * 3] = p.x; s.pred[n * 3 + 1] = p.y; s.pred[n * 3 + 2] = p.z;
  }
  s.predN = n;
}

/** The ball in `ticks` from now, along the prediction. */
export function predAt(s: MatchState, ticks: number): { x: number; y: number; z: number } {
  const at = clamp(Math.floor((ticks + s.tick - s.predFrom) / PRED_STEP), 0, s.predN - 1);
  return { x: s.pred[at * 3], y: s.pred[at * 3 + 1], z: s.pred[at * 3 + 2] };
}

// --- the frame -----------------------------------------------------------------------------------

function hitPost(b: Ball, gx: number, pz: number): boolean {
  const rr = POST_R + BALL_R;
  if (b.y > GOAL_H + rr) return false;
  const nx = b.x - gx, nz = b.z - pz;
  const d2 = nx * nx + nz * nz;
  if (d2 >= rr * rr) return false;
  const d = Math.sqrt(d2) || 1;
  const ux = nx / d, uz = nz / d;
  const vn = b.vx * ux + b.vz * uz;
  if (vn >= 0) return false;
  b.vx -= 1.65 * vn * ux; b.vz -= 1.65 * vn * uz;
  b.x = gx + ux * rr; b.z = pz + uz * rr;
  return true;
}

function hitBar(b: Ball, gx: number): boolean {
  if (Math.abs(b.z) > GOAL_HALF) return false;
  const rr = POST_R + BALL_R;
  const nx = b.x - gx, ny = b.y - GOAL_H;
  const d2 = nx * nx + ny * ny;
  if (d2 >= rr * rr) return false;
  const d = Math.sqrt(d2) || 1;
  const ux = nx / d, uy = ny / d;
  const vn = b.vx * ux + b.vy * uy;
  if (vn >= 0) return false;
  b.vx -= 1.65 * vn * ux; b.vy -= 1.65 * vn * uy;
  b.x = gx + ux * rr; b.y = GOAL_H + uy * rr;
  return true;
}

/** Inside the goal the net takes the pace out of it. */
function netStep(b: Ball) {
  const back = Math.abs(b.x) - HALF_L;
  if (back > NET_DEPTH - BALL_R) {
    b.x = (b.x > 0 ? 1 : -1) * (HALF_L + NET_DEPTH - BALL_R);
    b.vx *= -0.12; b.vy *= 0.35; b.vz *= 0.35;
  }
  if (Math.abs(b.z) > GOAL_HALF - BALL_R) {
    b.z = (b.z > 0 ? 1 : -1) * (GOAL_HALF - BALL_R);
    b.vz *= -0.2;
  }
  if (b.y > GOAL_H - BALL_R) {
    b.y = GOAL_H - BALL_R;
    b.vy *= -0.2;
  }
  b.vx *= 0.97; b.vz *= 0.97;
}

/** The boards all round, and a net over them: nothing leaves the pitch but
 * through the goal's mouth. Returns the pace it hit them with (0: it didn't). */
function walls(b: PredBall, inNet: boolean): number {
  if (inNet) return 0;
  let hit = 0;
  const wz = HALF_W - BALL_R;
  if (b.z > wz || b.z < -wz) {
    if (b.vz * b.z > 0) { hit = Math.abs(b.vz); b.vz *= -WALL_BOUNCE; b.vx *= 0.85; }
    b.z = b.z > 0 ? wz : -wz;
  }
  const wx = HALF_L - BALL_R;
  if (b.x > wx || b.x < -wx) {
    const mouth = Math.abs(b.z) < GOAL_HALF - BALL_R && b.y < GOAL_H - BALL_R;
    // Past the line in the mouth it's a goal (laws), or the post had it.
    if (!mouth && Math.abs(b.x) < HALF_L + 0.3) {
      if (b.vx * b.x > 0) { hit = Math.max(hit, Math.abs(b.vx)); b.vx *= -WALL_BOUNCE; b.vz *= 0.85; }
      b.x = b.x > 0 ? wx : -wx;
    }
  }
  // The roof net: a ball skied comes back down.
  if (b.y > 9 && b.vy > 0) b.vy *= -0.3;
  return hit;
}

/** A tick of the free ball. Returns nothing: events go on `s.ev`. */
export function stepBall(s: MatchState) {
  const b = s.ball;
  b.since += 1;
  stepTrick(s);
  // The table runs out after a few seconds; a long roll outlives it.
  if (s.tick - s.predFrom >= PRED_STEP * PRED_MAX * 0.6) predict(s);
  const dt = TICK / 2;
  for (let n = 0; n < 2; n++) {
    if (grounded(b)) stepRoll(b, dt);
    else {
      stepFlight(b, dt);
      if (bounce(b) && -b.vy > 1.4) s.ev.push({ t: "bounce" });
    }
    if (b.inNet) {
      netStep(b);
      continue;
    }
    const hit = walls(b, false);
    if (hit > 3) {
      s.ev.push({ t: "wall", speed: hit });
      predict(s);
    }
    const near = Math.abs(Math.abs(b.x) - HALF_L) < 0.6;
    if (near && Math.abs(b.z) < GOAL_HALF + 0.4 && b.y < GOAL_H + 0.4) {
      const gx = b.x > 0 ? HALF_L : -HALF_L;
      if (hitPost(b, gx, -GOAL_HALF) || hitPost(b, gx, GOAL_HALF)) {
        s.ev.push({ t: "post" });
        predict(s);
      } else if (hitBar(b, gx)) {
        s.ev.push({ t: "bar" });
        predict(s);
      }
    }
  }
  // The spin of the rolling ball, for the eye.
  b.roll += Math.sqrt(b.vx * b.vx + b.vz * b.vz) * TICK / BALL_R;
}

export function ballAt(b: Ball, x: number, y: number, z: number) {
  b.x = x; b.y = y; b.z = z;
  b.vx = 0; b.vy = 0; b.vz = 0;
  b.sx = 0; b.sy = 0; b.sz = 0;
}

// --- kicks ---------------------------------------------------------------------------------------

/** Sets the ball off: a ground ball at `speed` along the line, or in the air
 * so as to reach (tx, ty, tz) at about that pace. */
export function launch(s: MatchState, plan: KickPlan) {
  const b = s.ball;
  const dx = plan.tx - b.x, dz = plan.tz - b.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  const ux = dx / d, uz = dz / d;
  if (plan.ground) {
    b.vx = ux * plan.speed; b.vz = uz * plan.speed;
    b.vy = 0; b.y = BALL_R;
    b.sx = 0; b.sy = plan.curl * 0.2; b.sz = 0;
    return;
  }
  // Drag eats the pace: the flight takes a bit longer than speed says.
  const flat = Math.max(4, plan.speed);
  const slow = 1 + DRAG_K * flat * (d / flat) * 0.5;
  const t = (d / flat) * slow;
  b.vx = ux * flat; b.vz = uz * flat;
  b.vy = (plan.ty - b.y) / t + 0.5 * GRAVITY * t;
  // Back spin on what's hit under, side spin as asked. The curl bends the
  // flight by about Magnus·spin·speed·t²/2 sideways: aim off by half of it.
  const bend = 0.5 * MAGNUS_K * plan.curl * flat * t * t;
  const cz = bend * 0.9;
  b.vz += (ux * cz) / t;
  b.vx -= (uz * cz) / t;
  b.sx = 0; b.sy = plan.curl; b.sz = 0;
}

export function freshState(setup: Setup, players: Player[]): MatchState {
  const plan = (): Gameplan => ({ style: Style.Balanced, line: 0, press: 20, hunt: 16, siege: 0, protect: 0, said: 0 });
  const scout = (): Scout => ({ feints: [0, 0, 0, 0], through: 0, flank: 0, threat: new Array(SIDE).fill(0) });
  const team = (name: string, rating: number): Team => ({ name, rating, goals: 0, shots: 0, onTarget: 0, passes: 0, passesOk: 0, corners: 0, fouls: 0, possTicks: 0, tackles: 0, supers: 0 });
  return {
    length: setup.seconds ?? MATCH_SECONDS, tick: 0, rng: setup.seed | 0, phase: Phase.Kickoff, phaseT: 0, clock: 0, golden: false,
    players,
    ball: { x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, owner: -1, last: -1, kick: Kick.None, kicker: -1, to: -1, since: 0, inNet: false, fromX: 0, fromZ: 0, roll: 0, trick: Trick.None, trickT: 0, trickV: 0, aimX: 0, aimZ: 0, trickA: 0, trickB: 0 },
    energy: [0, 0],
    teams: [team(setup.home, setup.homeRating), team(setup.away, setup.awayRating)],
    set: null, user: -1, poss: 0, chaser: [-1, -1],
    plans: [plan(), plan()], scout: [scout(), scout()], skill: [1, 1],
    pred: new Float64Array(PRED_MAX * 3), predN: 0, predFrom: 0,
    lastGoal: null, prevTouch: -1, wantShot: 0, tackleT: 0, want: null, wantX: 0, wantZ: 0, wantT: 0, idle: 0, contain: false, switchT: 0, locked: false, lockX: 0, lockZ: 0, stickX: 0, stickZ: 0, lostAt: [-9999, -9999], spentAt: [-9999, -9999], ev: [],
  };
}
