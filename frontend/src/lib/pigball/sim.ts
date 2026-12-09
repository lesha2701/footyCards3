/**
 * «Хрюкбол»'s match: the players, how they move and play the ball, the keepers
 * and the AI. See core.ts for the world and the ball.
 *
 * How the ball is played (the classic arcade way, nothing glued):
 * - a man may play the ball when it is within REACH of the spot just in front
 *   of him and low enough;
 * - the first man to get to a loose or passed ball takes it with a first touch
 *   that takes the pace off it (a ball too hard to control comes off him);
 * - on the ball he dribbles by touches: when it has rolled back to his feet he
 *   knocks it on ahead of his run, it rolls and slows on the grass, he catches
 *   it up and touches it again;
 * - a kick is wound up for a few ticks and struck from wherever the ball really
 *   is then; a ball that got away from him is missed;
 * - a defender takes it off him with a tackle, or picks off a heavy touch.
 */
import {
  Act, BALL_R, BOX_D, BREED_BEAR, BREED_NINJA, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_MAN, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, BOX_HALF, GOAL_H, GOAL_HALF, GOLDEN_SECONDS, GRAVITY, HALF_L, HALF_W, HZ, How, Kick, MATCH_SECONDS, PLAYERS, Phase, ROLL_DECEL, SIDE, TICK,
  clamp, dirOf, dist, goalLine, len, onIce, rnd, rndN, rollSpeed, rollTime, segDist, stepBall,
  type Ball, type MatchState, type PlannedKick, type Player, type Setup,
} from "./core";
import { ICE_GRIP, newTraps, stepTraps } from "./traps";
import { PUNCH_HIT, ROUND_HIT, aiMischief, dropFridge, stepFridge, stepChain, throwChain, CHAIN_RANGE, newCritters, punchHits, roundhouseHits, startPunch, startRoundhouse, stepCritters, stepTomatoes, throwTomato } from "./extras";

/** The human's buttons. */
export type Press =
  /** A pass to the man the stick points at; lofted: a cross (to a head in the box) or a lob. */
  | { k: "pass"; loft?: boolean }
  | { k: "shot"; power: number }
  | { k: "tackle" }
  | { k: "switch" }
  /** A trick on the ball (round the man in front). */
  | { k: "feint" }
  /** The charged super strike. */
  | { k: "super" }
  /** Our keeper, ball in hands: throw it to this man (tapped on screen). */
  | { k: "throw"; to: number }
  /** A punch at the man in front (a few a match). */
  | { k: "punch" }
  /** A tomato at theirs on the ball (a few a match). */
  | { k: "tomato" }
  /** A snowball at him (the snow arena). */
  | { k: "snowball" }
  /** «Удар с ноги» (bought for Stars). */
  | { k: "boot" };

/** The human's input for one tick: the stick in world axes (x along the pitch, z across), the sprint and a button. */
export type Input = { mx: number; mz: number; sprint: boolean; press: Press | null;
  /** «Прессинг» held: our man runs at the ball (its man) by himself and pokes at it when close. */
  chase?: boolean };

// --- tuning ----------------------------------------------------------------------------------------

/** A man is a disc this big (m): two never overlap. */
const BODY_R = 0.36;
/** The spot he plays the ball from: this far in front of his centre. */
const FOOT = 0.32;
/** The ball within this of that spot (and this low) is his to play. */
const REACH = 0.5;
/** A loose ball (nobody's): taken a little further out, so a man doesn't run past it. */
const REACH_LOOSE = 0.72;
const REACH_Y = 0.6;
/** A keeper's hands reach this far, this high. */
const HANDS = 0.95;
const HANDS_Y = 2.0;
/** Paces (m/s). */
const JOG = 4.7;
const RUN = 6.1;
const SPRINT = 7.3;
const DRIBBLE = 5.5;
const DRIBBLE_SPRINT = 6.5;
const STAGGER_PACE = 1.2;
const GK_PACE = 4.6;
/** How fast he changes pace (m/s²) speeding up and slowing down. */
const ACCEL = 17;
const DECEL = 20;
/** Per tick, how far his facing turns to the way he runs. */
const TURN = 0.28;
/** The dribble: the ball is touched on when it's back within this of his feet
 * (along his run), knocked on this much faster than he runs (+ this per m/s). */
const TOUCH_AT = 0.42;
const TOUCH_PUSH = 0.9;
const TOUCH_PUSH_V = 0.12;
const TOUCH_COOL = 10;
/** The human's own dribble is close control: the ball kept this far in front of his centre,
 * pulled back to that spot this much a tick (it turns with him, it never runs off). */
const CLOSE_AT = 0.55;
const CLOSE_PULL = 0.35;
/** A first touch: he kills a ball up to this pace (relative to his own); a harder one comes off him. */
const CONTROL_MAX = 17;
/** Wind-ups (ticks) of each kick. */
const WIND_PASS = 8;
const WIND_SHOT = 11;
const WIND_LOB = 10;
/** A tackle: its length, the tick it meets the ball, its reach; how long the loser is off balance. */
const TACKLE_LEN = 18;
const TACKLE_HIT = 8;
const TACKLE_FROM = 1.5;
const STAGGER_TICKS = 20;
/** A slide: it goes in from this far, this fast, slides this long, is back up after this long;
 * it meets the ball within this of his boots; a man slid into is down this long. */
const SLIDE_FROM = 1.6;
const SLIDE_TO = 3.4;
const SLIDE_PACE = 7.6;
const SLIDE_GLIDE = 28;
const SLIDE_LEN = 56;
const SLIDE_REACH = 0.75;
const SLIDE_DOWN = 34;
/** A keeper with the ball in his hands lets go of it after this long (the human's keeper waits
 * longer for a tap on the man to throw to). */
const HOLD_TICKS = 55;
const HOLD_HUMAN = 150;
/** In the air: the heights a header, a volley, a bicycle meet it at; how far from his middle. */
const HEAD_LO = 1.25;
const HEAD_HI = 2.35;
const VOLLEY_LO = 0.45;
const VOLLEY_HI = 1.25;
const BIKE_LO = 1.05;
const BIKE_HI = 2.0;
const AIR_REACH = 0.8;
/** Ticks from the start of each air strike (and a cross) to the contact: its clip's own lead. */
const WIND_HEAD = 12;
const WIND_VOLLEY = 12;
const WIND_BIKE = 22;
const WIND_CROSS = 11;
/** A bicycle leaves him on the grass this long after the contact. */
const BIKE_DOWN = 44;
/** A dropping ball up to this high he takes on his chest (or thigh). */
const TRAP_Y = 1.45;
/** A trick: its length, his pace round the man; the tick it beats him, and for how long. */
const FEINT_LEN = 34;
const FEINT_PACE = 3.8;
const FEINT_AT = 12;
const FEINT_BEAT = 22;
/** The tick of a «радуга» the ball goes up on. */
const RAINBOW_AT = 8;
/** The super strike: its charge (a pass, a tackle won, a second), its pace and bend. */
const POWER_PASS = 0.1;
const POWER_TACKLE = 0.15;
const POWER_TIME = 0.02;
const SUPER_PACE = 30;
/** «Таран» (a pig's super): this much harder, this low. */
const RAM_PACE = 37;
/** «Сухой лист» (a footballer's): its extra fall, m/s². */
const LEAF_DIP = 28;
/** «Зигзаг» (a cub's): the bend and its beat in ticks. */
const ZIG_CURL = 55;
const ZIG_BEAT = 10;
/** «Торпеда» (a shark's): leaps after this share of the way. */
const HOP_AT = 0.6;
/** «Жало» (a bee's): darts across after this share of the way. */
const DART_AT = 0.62;
/** «Банан» (a beach girl's): its bend, m/s². */
const BANANA_CURL = 30;
/** «Молния» (the blonde's): the fastest of all, under the bar. */
const BOLT_PACE = 40;
/** «Десант» (the paratrooper's): a slow ball sent sky-high, its extra fall as it drops in. */
const PARA_PACE = 0.45;
const PARA_DIP = 40;
/** «Ножницы» (Пеналду's): the flick up, and how long he waits under it. */
const FLICK_VY = 7;
const SCISSOR_WAIT = 80;
/** ... struck over his head at this height. */
const SCISSOR_Y = 1.6;
/** A back-heel: to a man this far behind his line (cos of the angle), this near; its wind-up. */
const HEEL_BEHIND = -0.5;
const HEEL_RANGE = 9;
const WIND_HEEL = 6;
/** A diving header: met between these heights, flat out at the end of a run. */
const FISH_LO = 0.45;
const FISH_HI = 0.95;
/** Down on the grass after a diving header. */
const FISH_DOWN = 36;
/** ... when the ball comes down this far from him: he has to throw himself at it. */
const FISH_FROM = 1.1;
/** «Радуга»: the ball flicked up over the man in front — its rise and its pace. */
const RAINBOW_VY = 6;
const RAINBOW_V = 4.4;
/** A tackle that fails on a man running with the ball: he shoulders the tackler off this often at
 * full pace (5 m/s and more; slower, less). */
const BARGE_CHANCE = 0.55;
const BARGE_DOWN = 40;
/** ... when he runs at least this fast. */
const BARGE_PACE = 1.9;
/** The kick-off waits this long; a goal is celebrated this long. */
const KICKOFF_WAIT = 75;
const GOAL_PAUSE = 190;

// --- the match ------------------------------------------------------------------------------------

export function createMatch(setup: Setup, human: boolean): MatchState {
  const players: Player[] = [];
  for (let i = 0; i < PLAYERS; i++) {
    const team = (i < SIDE ? 0 : 1) as 0 | 1, slot = i % SIDE;
    players.push({
      i, team, slot, gk: slot === 0, breed: setup.breeds?.[i] ?? BREED_PIG, x: 0, z: 0, vx: 0, vz: 0, hx: dirOf(team), hz: 0,
      act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, tackleCool: 0, diveSide: 0, diveGood: false, slid: false, feintSide: 0, queue: 0, queuePass: false, queuePower: 0, scissor: 0,
      think: 0, human: false, sprint: false,
    });
  }
  const level = clamp(setup.level, 0, 2);
  const s: MatchState = {
    tick: 0, clock: 0, phase: Phase.Kickoff, phaseT: 0, golden: false, kickoffTeam: 0, scored: -1,
    players,
    ball: { x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, last: -1, lastTeam: -1, since: 0, held: -1, to: -1, kind: Kick.Pass, curl: 0, fire: false, dip: 0, zig: 0, hop: 0, hopV: 0, dart: 0, dartV: 0, how: 0 },
    teams: [
      { name: setup.home, goals: 0, shots: 0, onTarget: 0, passes: 0, tackles: 0, saves: 0, possTicks: 0 },
      { name: setup.away, goals: 0, shots: 0, onTarget: 0, passes: 0, tackles: 0, saves: 0, possTicks: 0 },
    ],
    user: human ? 3 : -1,
    user1: setup.versus ? SIDE + 2 : -1,
    // A friend's match: the computer helps both sides alike.
    skill: [0.72, setup.versus ? 0.72 : clamp([0.48, 0.64, 0.8][level] + (setup.anger ?? 0) * 0.025, 0, 0.95)],
    power: [0, 0],
    critters: [], tomatoes: [], fists: [0, 0], ammo: [0, 0], snowballs: [0, 0], boots: [0, 0],
    ice: [], wave: -1, waveT: -1, fridge: null, chain: null,
    rng: setup.seed | 0,
    ev: [],
  };
  newCritters(s, setup.versus ? 0 : setup.kicks ?? 0, !!setup.snow);
  if (setup.versus) s.boots = [0, 1].map((t) => Math.max(0, Math.floor(setup.boots?.[t] ?? 0))) as [number, number];
  newTraps(s, !!setup.snow, !!setup.beach);
  kickoff(s, 0);
  return s;
}

/** Everyone to his own half, the ball on the spot, `team` to kick off. */
function kickoff(s: MatchState, team: 0 | 1) {
  s.kickoffTeam = team;
  s.phase = Phase.Kickoff;
  s.phaseT = 0;
  const b = s.ball;
  Object.assign(b, { x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, last: -1, lastTeam: -1, since: 0, held: -1, to: -1, curl: 0, fire: false, how: 0 });
  for (const p of s.players) {
    const d = dirOf(p.team);
    const at = [[-HALF_L + 0.8, 0], [-9, 0], [-3.5, -5], [-3.5, 5]][p.slot];
    let x = at[0] * d, z = at[1] * d;
    if (p.team === team && p.slot === 3) { x = -0.45 * d; z = 0; }
    else if (p.team === team && p.slot === 2) { x = -2.2 * d; z = -3 * d; }
    else if (p.team !== team && !p.gk && Math.abs(x) < 3.6) x = -3.6 * d;
    Object.assign(p, { x, z, vx: 0, vz: 0, hx: d, hz: 0, act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, tackleCool: 0, think: 10, sprint: false, queue: 0 });
  }
  if (s.user >= 0) setUser(s, team === 0 ? 3 : 2);
  if (s.user1 >= 0) setUser(s, SIDE + (team === 1 ? 3 : 2));
  s.ev.push({ t: "kickoff" });
}

/** The man a human plays on `team` (−1: none). */
export const userOf = (s: MatchState, team: number) => (team === 0 ? s.user : s.user1);

function setUser(s: MatchState, i: number) {
  const p = s.players[i], was = userOf(s, p.team);
  if (was >= 0) s.players[was].human = false;
  if (p.team === 0) s.user = i; else s.user1 = i;
  p.human = true;
}

/** One tick of the match. `input1`: the second human's (team 1) in a friend's match. */
export function stepMatch(s: MatchState, input: Input | null, input1: Input | null = null) {
  s.ev = [];
  s.tick += 1;
  s.phaseT += 1;
  const b = s.ball;
  switch (s.phase) {
    case Phase.Kickoff:
      if (s.phaseT === 1) s.ev.push({ t: "whistle", n: 1 });
      if (s.phaseT < KICKOFF_WAIT) { settle(s); return; }
      s.phase = Phase.Play;
      s.phaseT = 0;
      break;
    case Phase.Goal:
      if (s.phaseT >= GOAL_PAUSE) {
        if (s.golden) { fullTime(s); return; }
        kickoff(s, s.scored === 0 ? 1 : 0);
        return;
      }
      for (const p of s.players) moveBody(s, p, 0, 0, false);
      collide(s);
      stepBall(s);
      return;
    case Phase.FullTime:
      for (const p of s.players) moveBody(s, p, 0, 0, false);
      collide(s);
      if (b.held < 0) stepBall(s);
      return;
  }
  // Play.
  s.clock += TICK;
  if (s.clock >= MATCH_SECONDS && !s.golden) {
    if (s.teams[0].goals === s.teams[1].goals) { s.golden = true; s.ev.push({ t: "whistle", n: 2 }); }
    else { fullTime(s); return; }
  }
  if (s.golden && s.clock >= MATCH_SECONDS + GOLDEN_SECONDS) { fullTime(s); return; }

  s.power[0] = Math.min(1, s.power[0] + POWER_TIME * TICK);
  s.power[1] = Math.min(1, s.power[1] + POWER_TIME * TICK);
  const inputs: [Input | null, Input | null] = [input, input1];
  for (const team of [0, 1] as const) {
    let inp = inputs[team];
    if (userOf(s, team) < 0) continue;
    // Our keeper with it in his hands: the human's tap (or a button) says where it goes.
    if (inp?.press && b.held >= 0 && s.players[b.held].team === team && keeperPress(s, s.players[b.held], inp)) inp = inputs[team] = { ...inp, press: null };
    if (inp) humanSwitch(s, inp, s.players[userOf(s, team)]);
    // No input this tick (the computer plays our side): the human's man is the AI's like the rest.
    s.players[userOf(s, team)].human = inp !== null;
  }
  for (const p of s.players) {
    if (p.touchCool > 0) p.touchCool -= 1;
    if (p.tackleCool > 0) p.tackleCool -= 1;
  }
  // The human's man with the stick let go (and no button): he plays by himself like the rest —
  // goes for the ball, presses its man — until the stick moves again.
  // And a pass (a cross, a lob) on its way to him: he goes to meet it by himself, whatever the
  // stick says — steered, he ran past the ball or stopped short of it.
  const idleOf = (team: 0 | 1) => {
    const inp = inputs[team], u = userOf(s, team);
    if (!inp || u < 0) return false;
    const receiving = b.to === u && b.owner < 0 && b.held < 0 && !inp.press;
    return receiving || (len(inp.mx, inp.mz) < 0.2 && !inp.press && !inp.chase && b.owner !== u && s.players[u].queue === 0);
  };
  const idles: [boolean, boolean] = [idleOf(0), idleOf(1)];
  const chasers: [number, number] = [chaserOf(s, 0, idles[0]), chaserOf(s, 1, idles[1])];
  for (const p of s.players) {
    if (p.act !== Act.None) { stepAct(s, p); continue; }
    const inp = inputs[p.team], idle = idles[p.team];
    if (p.human && inp && p.queue > 0 && idle && queued(s, p, inp.mx || p.hx, inp.mz || p.hz)) continue;
    if (p.human && inp && !idle) human(s, p, inp);
    else if (p.gk) keeper(s, p);
    else outfield(s, p, chasers[p.team] === p.i);
  }
  collide(s);
  stepTraps(s);
  stepFridge(s);
  stepChain(s);
  stepCritters(s);
  stepTomatoes(s);
  playBall(s);
  if (b.owner >= 0 && b.held < 0) closeControl(s, s.players[b.owner]);
  if (b.held >= 0) {
    const k = s.players[b.held];
    b.x = k.x + k.hx * 0.3; b.y = 1.05; b.z = k.z + k.hz * 0.3; b.vx = 0; b.vy = 0; b.vz = 0;
  } else stepBall(s);
  if (b.owner >= 0) s.teams[s.players[b.owner].team].possTicks += 1;
  else if (b.held >= 0) s.teams[s.players[b.held].team].possTicks += 1;
  const g = goalLine(b);
  if (g !== 0) scoreGoal(s, g > 0 ? 0 : 1);
}

function fullTime(s: MatchState) {
  s.phase = Phase.FullTime;
  s.phaseT = 0;
  s.ev.push({ t: "whistle", n: 3 }, { t: "end" });
}

function scoreGoal(s: MatchState, team: 0 | 1) {
  const b = s.ball;
  s.teams[team].goals += 1;
  s.scored = team;
  const p = b.lastTeam === team ? b.last : -1;
  // Into the goal a fridge emptied: the bear's super, whoever put it in.
  // Or one a chain pulled the keeper out of: the ninja's.
  const fridged = s.fridge !== null && s.fridge.team === team;
  const chained = s.chain !== null && s.chain.gk && s.chain.team === team;
  const sb = b.fire ? undefined : fridged ? BREED_BEAR : chained ? BREED_NINJA : undefined;
  s.ev.push({ t: "goal", team, p, golden: s.golden, kind: b.kind, sup: b.fire || fridged || chained, how: b.how, ...(sb !== undefined ? { sb } : {}) });
  s.fridge = null;
  s.chain = null;
  s.phase = Phase.Goal;
  s.phaseT = 0;
  b.owner = -1; b.held = -1; b.to = -1;
  for (const q of s.players) {
    q.act = q.team === team && !q.gk ? Act.Celebrate : Act.None;
    q.actT = 0; q.actLen = GOAL_PAUSE; q.kick = null;
  }
}

/** Before the kick-off: everyone stands, facing up the pitch. */
function settle(s: MatchState) {
  for (const p of s.players) { p.vx = 0; p.vz = 0; p.hx = dirOf(p.team); p.hz = 0; }
}

// --- bodies ---------------------------------------------------------------------------------------

/** Runs him towards velocity (wx, wz) as fast as his legs change pace. */
function moveBody(s: MatchState, p: Player, wx: number, wz: number, mayBack: boolean) {
  let top = Math.sqrt(wx * wx + wz * wz);
  const most = p.act === Act.Stagger ? (p.actLen > 30 ? STAGGER_PACE : 3.2) : SPRINT + 0.5;
  if (top > most) { wx *= most / top; wz *= most / top; top = most; }
  const dx = wx - p.vx, dz = wz - p.vz, d = Math.sqrt(dx * dx + dz * dz);
  // Speeding up along his way, or turning / braking.
  const along = p.vx * wx + p.vz * wz;
  // On the ice he hardly grips: slow to speed up, slow to stop — he slides on.
  const grip = s.ice.length && onIce(s, p.x, p.z) ? ICE_GRIP : 1;
  const rate = (along > 0 && top * top > p.vx * p.vx + p.vz * p.vz ? ACCEL : DECEL) * TICK * grip;
  if (d <= rate) { p.vx = wx; p.vz = wz; } else { p.vx += (dx / d) * rate; p.vz += (dz / d) * rate; }
  p.x += p.vx * TICK;
  p.z += p.vz * TICK;
  // Inside the boards (a keeper may stand on his line).
  const lx = HALF_L - BODY_R, lz = HALF_W - BODY_R;
  if (p.x > lx) { p.x = lx; if (p.vx > 0) p.vx = 0; }
  if (p.x < -lx) { p.x = -lx; if (p.vx < 0) p.vx = 0; }
  if (p.z > lz) { p.z = lz; if (p.vz > 0) p.vz = 0; }
  if (p.z < -lz) { p.z = -lz; if (p.vz < 0) p.vz = 0; }
  const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  // Where he looks, as a footballer does: nearly still, at the ball; running towards it or
  // across, the way he runs (he turns and runs, no crabbing sideways); dropping back from it
  // (`mayBack`: a defender giving ground), still at it — a back-pedal — unless it's a long way.
  const b = s.ball, bx = b.x - p.x, bz = b.z - p.z, bl = Math.sqrt(bx * bx + bz * bz);
  if (v < 1.1) {
    if (bl > 0.5) face(p, bx / bl, bz / bl, 0.1);
    return;
  }
  const ux = p.vx / v, uz = p.vz / v;
  if (mayBack && bl > 0.5 && bl < 16 && v < 4.6) {
    const away = (ux * bx + uz * bz) / bl;
    // Hysteresis: once back-pedalling he keeps at it a little longer.
    const facing = (p.hx * bx + p.hz * bz) / bl > 0.6;
    if (away < (facing ? -0.25 : -0.55)) { face(p, bx / bl, bz / bl, 0.12); return; }
  }
  face(p, ux, uz, TURN);
}

function face(p: Player, ux: number, uz: number, k: number) {
  // Right round: through his side, not through nothing.
  if (p.hx * ux + p.hz * uz < -0.5) {
    const left = -p.hz * ux + p.hx * uz > 0;
    ux = left ? -p.hz : p.hz; uz = left ? p.hx : -p.hx;
  }
  const x = p.hx + (ux - p.hx) * k, z = p.hz + (uz - p.hz) * k, l = Math.sqrt(x * x + z * z);
  if (l > 1e-4) { p.hx = x / l; p.hz = z / l; }
}

/** Two men never stand in one another: each is pushed out half the overlap. */
function collide(s: MatchState) {
  const ps = s.players, min = BODY_R * 2;
  for (let a = 0; a < ps.length; a++) {
    for (let c = a + 1; c < ps.length; c++) {
      const p = ps[a], q = ps[c];
      const dx = q.x - p.x, dz = q.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      // A man sliding in goes under, not round (his slide decides what he hits).
      if ((p.act === Act.Slide && p.actT < SLIDE_GLIDE) || (q.act === Act.Slide && q.actT < SLIDE_GLIDE)) continue;
      const d = Math.sqrt(d2) || 0.01, ux = d2 > 0 ? dx / d : 1, uz = d2 > 0 ? dz / d : 0;
      // Eased apart over a few ticks, not shoved in one: no shudder when they lean on each other.
      const push = ((min - d) / 2) * (d < min * 0.75 ? 0.6 : 0.3);
      // The keeper diving and the man on the ball give way less.
      const wp = p.act === Act.Dive || s.ball.owner === p.i ? 0.3 : 1, wq = q.act === Act.Dive || s.ball.owner === q.i ? 0.3 : 1;
      const kp = wp / (wp + wq), kq = wq / (wp + wq);
      p.x -= ux * push * 2 * kp; p.z -= uz * push * 2 * kp;
      q.x += ux * push * 2 * kq; q.z += uz * push * 2 * kq;
      // No running on into each other.
      const rel = (q.vx - p.vx) * ux + (q.vz - p.vz) * uz;
      if (rel < 0) {
        p.vx += ux * rel * kp; p.vz += uz * rel * kp;
        q.vx -= ux * rel * kq; q.vz -= uz * rel * kq;
      }
    }
  }
}

const footX = (p: Player) => p.x + p.hx * FOOT;
const footZ = (p: Player) => p.z + p.hz * FOOT;
const toBall = (p: Player, b: Ball) => dist(footX(p), footZ(p), b.x, b.z);

// --- the ball and the feet ------------------------------------------------------------------------

/** Who has it: first touches, the dribble's touches, the keeper's hands. */
function playBall(s: MatchState) {
  const b = s.ball;
  if (b.held >= 0) return;
  // The man in control loses it when it gets away from him.
  if (b.owner >= 0) {
    const o = s.players[b.owner];
    if (toBall(o, b) > 1.6 || b.y > TRAP_Y + 0.15 || o.act === Act.Stagger) b.owner = -1;
  }
  // A keeper's hands, in his box.
  for (const k of s.players) {
    // Down on the grass (kicked, slipped, under a fridge): no hands up.
    if (!k.gk || k.act === Act.Stagger || k.act === Act.Hold || k.act === Act.Kick || k.act === Act.Knocked || k.act === Act.Slip || k.act === Act.Dazed) continue;
    if (b.last === k.i && b.since < 30) continue;
    if (!inBox(k.team, b.x, b.z)) continue;
    if (b.owner >= 0 && s.players[b.owner].team !== k.team && b.since < 25) continue;
    if (b.owner >= 0 && s.players[b.owner].team === k.team) continue;
    if (dist(k.x, k.z, b.x, b.z) < HANDS && b.y < HANDS_Y && k.act !== Act.Dive) {
      const v = len(b.vx, b.vz);
      // A fireball can't be held: it's beaten away.
      if (b.fire) {
        b.vx = -b.vx * 0.3 + rndN(s) * 2; b.vz = b.vz * 0.4 + rndN(s) * 4; b.vy = 2.5 + rnd(s) * 2; b.fire = false; b.curl = 0;
        touched(s, k);
        s.teams[k.team].saves += 1;
        s.ev.push({ t: "save", p: k.i, caught: false });
        return;
      }
      if (v < 19 || rnd(s) < 0.6) { catchBall(s, k); return; }
    }
  }
  // Everyone within reach, nearest first; the man on it first of all.
  let best = -1, bestD = Infinity;
  for (const p of s.players) {
    if (p.act === Act.Stagger || p.act === Act.Dive || p.act === Act.Celebrate || p.touchCool > 0) continue;
    if (p.act === Act.Kick || p.act === Act.Tackle || p.act === Act.Slide || p.act === Act.Feint || p.act === Act.Punch || p.act === Act.Dazed || p.act === Act.Slip || p.act === Act.Roundhouse || p.act === Act.Knocked) continue;
    // Up to his knee at his feet; a dropping ball up to his chest, at his body.
    let d: number;
    if (b.y <= REACH_Y) d = toBall(p, b);
    else if (b.y <= TRAP_Y && b.vy <= 0.5 && !p.gk) d = Math.max(0, dist(p.x, p.z, b.x, b.z) - 0.2);
    else continue;
    if (d > (b.owner < 0 ? REACH_LOOSE : REACH)) continue;
    // His own ball is touched on only once it's down.
    if (b.owner === p.i && b.y > 0.35) continue;
    const key = b.owner === p.i ? d - 1 : d;
    if (key < bestD) { bestD = key; best = p.i; }
  }
  if (best < 0) return;
  const p = s.players[best];
  if (b.owner === p.i) {
    // An opponent's boot at it too while he just stands over it: it's a contest, now and then lost.
    if (len(p.vx, p.vz) < 1.2) {
      for (const o of s.players) {
        if (o.team === p.team || o.gk || o.act !== Act.None || o.touchCool > 0) continue;
        if (toBall(o, b) < REACH && rnd(s) < 0.05) {
          b.owner = -1;
          p.act = Act.Stagger; p.actT = 0; p.actLen = STAGGER_TICKS; p.kick = null;
          firstTouch(s, o);
          s.teams[o.team].tackles += 1;
          s.ev.push({ t: "tackle", p: o.i, on: p.i, won: true });
          return;
        }
      }
    }
    if (p.human) touched(s, p);
    else dribble(s, p);
  } else firstTouch(s, p);
}

export const inBox = (team: 0 | 1, x: number, z: number) => {
  const line = -dirOf(team) * HALF_L;
  return Math.abs(x - line) < BOX_D && Math.abs(z) < BOX_HALF;
};

/** The way he wants to go: his run, or where he faces. */
function wantDir(p: Player): [number, number] {
  const v = len(p.vx, p.vz);
  return v > 0.6 ? [p.vx / v, p.vz / v] : [p.hx, p.hz];
}

/** Taking a ball that isn't his yet: the pace comes off it, it drops in front of him. */
function firstTouch(s: MatchState, p: Player) {
  const b = s.ball;
  const rx = b.vx - p.vx, rz = b.vz - p.vz, rel = len(rx, rz);
  if (rel > CONTROL_MAX && rnd(s) < 0.75) {
    // Too hard: it comes off him.
    const k = 0.35 + rnd(s) * 0.2;
    b.vx = -b.vx * k + rndN(s) * 2; b.vz = -b.vz * k + rndN(s) * 2;
    if (b.vy < 1) b.vy = 1 + rnd(s) * 1.5;
    touched(s, p);
    p.touchCool = 18;
    s.ev.push({ t: "touch", p: p.i });
    return;
  }
  const [ux, uz] = wantDir(p);
  const v = len(p.vx, p.vz);
  if (b.y > REACH_Y) {
    // On his chest: it drops dead in front of him.
    b.vx = p.vx * 0.9 + ux * 0.5; b.vz = p.vz * 0.9 + uz * 0.5; b.vy = -0.6; b.curl = 0; b.fire = false;
    touched(s, p);
    b.owner = p.i;
    p.touchCool = 14;
    if (b.to >= 0 && s.players[b.to].team === p.team) { s.teams[p.team].passes += 1; charge(s, p.team, POWER_PASS); }
    b.to = -1;
    if (userOf(s, p.team) >= 0 && !p.gk) setUser(s, p.i);
    s.ev.push({ t: "trap", p: p.i, high: true });
    return;
  }
  // Cushioned: it goes on with him, a little ahead.
  b.vx = p.vx + ux * (v > 1 ? 0.9 : 0.25);
  b.vz = p.vz + uz * (v > 1 ? 0.9 : 0.25);
  b.vy = 0; b.y = BALL_R; b.curl = 0; b.fire = false;
  touched(s, p);
  b.owner = p.i;
  p.touchCool = 6;
  if (b.to >= 0 && s.players[b.to].team === p.team) { s.teams[p.team].passes += 1; charge(s, p.team, POWER_PASS); }
  b.to = -1;
  if (userOf(s, p.team) >= 0 && !p.gk) setUser(s, p.i);
  s.ev.push({ t: "trap", p: p.i });
}

/** The human on the ball: it stays at his foot, in front of him the way he faces. */
function closeControl(s: MatchState, p: Player) {
  const b = s.ball;
  if (!p.human || p.act !== Act.None || b.y > 0.45) return;
  const tx = p.x + p.hx * CLOSE_AT, tz = p.z + p.hz * CLOSE_AT;
  const k = CLOSE_PULL * HZ;
  b.vx = p.vx + (tx - b.x) * k;
  b.vz = p.vz + (tz - b.z) * k;
  if (b.vy > 0) b.vy = 0;
  b.curl = 0; b.fire = false;
}

/** On the ball: knocked on ahead when it's back at his feet. */
function dribble(s: MatchState, p: Player) {
  const b = s.ball;
  const [ux, uz] = wantDir(p);
  const v = len(p.vx, p.vz);
  const rx = b.x - p.x, rz = b.z - p.z;
  const along = rx * ux + rz * uz;
  if (v < 0.9) {
    // Standing over it: he keeps it still at his feet.
    if (len(b.vx - p.vx, b.vz - p.vz) > 0.5) {
      b.vx = p.vx * 0.5; b.vz = p.vz * 0.5;
      p.touchCool = 8;
      touched(s, p);
    }
    return;
  }
  if (along > FOOT + TOUCH_AT && len(b.vx, b.vz) > v * 0.8) return;
  // The touch: on along his way, and back on to the line of his run.
  const push = v + TOUCH_PUSH + v * TOUCH_PUSH_V;
  const side = -rx * uz + rz * ux;
  b.vx = ux * push + uz * side * 2.5;
  b.vz = uz * push - ux * side * 2.5;
  b.vy = 0; b.y = BALL_R;
  p.touchCool = TOUCH_COOL;
  touched(s, p);
  s.ev.push({ t: "touch", p: p.i });
}

function charge(s: MatchState, team: 0 | 1, k: number) {
  s.power[team] = Math.min(1, s.power[team] + k);
}

function touched(s: MatchState, p: Player) {
  const b = s.ball;
  b.last = p.i; b.lastTeam = p.team; b.since = 0;
}

function catchBall(s: MatchState, k: Player, quiet = false) {
  const b = s.ball;
  touched(s, k);
  b.held = k.i; b.owner = -1; b.to = -1;
  k.act = Act.Hold; k.actT = 0; k.actLen = userOf(s, k.team) >= 0 ? HOLD_HUMAN : HOLD_TICKS; k.vx = 0; k.vz = 0;
  if (!quiet) s.ev.push({ t: "save", p: k.i, caught: true });
}

// --- kicks ----------------------------------------------------------------------------------------

function startKick(s: MatchState, p: Player, kick: PlannedKick) {
  p.act = Act.Kick; p.actT = 0;
  p.actLen = kick.kind === Kick.Shot ? WIND_SHOT : kick.kind === Kick.Lob || kick.kind === Kick.Clear ? WIND_LOB : kick.kind === Kick.Cross ? WIND_CROSS : WIND_PASS;
  // A short pass to a man behind him, on the run: off his heel, without turning.
  if (kick.kind === Kick.Pass && !p.gk && s.ball.held !== p.i && len(p.vx, p.vz) > 2) {
    const dx = kick.tx - p.x, dz = kick.tz - p.z, d = len(dx, dz) || 1;
    if ((dx * p.hx + dz * p.hz) / d < HEEL_BEHIND && d < HEEL_RANGE) { kick = { ...kick, heel: true }; p.actLen = WIND_HEEL; }
  }
  p.kick = kick;
}

const AIR_KINDS = new Set<Kick>([Kick.Header, Kick.Volley, Kick.Bicycle]);
const isAir = (k: Kick) => AIR_KINDS.has(k);

/** Flight time (s) and ground pace for a ball that is to arrive at (d m away) at height h. */
function flight(kind: Kick, d: number): number {
  return kind === Kick.Cross ? clamp(0.8 + d * 0.03, 0.95, 1.45) : clamp(0.45 + d * 0.045, 0.55, 1.2);
}
/** The air takes a little off it on the way: this much more pace makes up for it. */
const dragFix = (t: number) => 1 / (1 - (1 - 0.9985) * t * HZ * 0.5);

/** The strike: from wherever the ball is now, to the plan's target. */
function strike(s: MatchState, p: Player) {
  const b = s.ball, k = p.kick!;
  const held = b.held === p.i;
  if (isAir(k.kind)) {
    // Met in the air: at his head, his hip, over him — or it has got past him.
    const [lo, hi] = k.fish ? [FISH_LO, FISH_HI] : k.kind === Kick.Header ? [HEAD_LO, HEAD_HI] : k.kind === Kick.Volley ? [VOLLEY_LO, VOLLEY_HI] : [BIKE_LO, BIKE_HI];
    if (dist(p.x, p.z, b.x, b.z) > AIR_REACH + 0.3 || b.y < lo - 0.4 || b.y > hi + 0.4) return;
  } else if (!held && (toBall(p, b) > REACH + 0.2 || b.y > REACH_Y + 0.3)) return;
  if (held) {
    b.held = -1; b.x = p.x + p.hx * 0.6; b.z = p.z + p.hz * 0.6;
    // Thrown from the hand, or rolled out.
    b.y = k.kind === Kick.Lob || (k.kind === Kick.Throw && (k.h ?? 0) > 0) ? 1.5 : BALL_R;
  }
  const dx = k.tx - b.x, dz = k.tz - b.z, d = len(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  let speed = k.speed, vy = k.vy;
  const toGoal = Math.abs(k.tx) > HALF_L;
  if ((k.kind === Kick.Pass || k.kind === Kick.Throw) && !(k.h ?? 0)) speed = clamp(rollSpeed(d, 4.5), 6, 19);
  else if (k.kind === Kick.Cross || k.kind === Kick.Throw) {
    // Arrives at his head (or chest) as he gets there.
    const t = flight(k.kind, d);
    speed = (d / t) * dragFix(t);
    vy = ((k.h ?? 1.6) - b.y + (GRAVITY * t * t) / 2) / t;
  } else if (k.kind === Kick.Lob || k.kind === Kick.Clear) {
    // Flies about 85% of the way, rolls the rest.
    const t = clamp(0.55 + d * 0.04, 0.7, 1.6);
    speed = (d * 0.85) / t;
    vy = (GRAVITY * t) / 2 + (BALL_R - b.y) / t;
  } else if (toGoal) {
    // At goal (a shot, or one struck in the air): over the line at the planned height.
    const t = d / speed;
    vy = (k.vy - b.y + (GRAVITY * t * t) / 2) / t;
  } else {
    // A header or a volley on to a team-mate (or away): dropping at him.
    const t = clamp(0.4 + d * 0.04, 0.5, 1.2);
    speed = (d * 0.9) / t;
    vy = (BALL_R - b.y + (GRAVITY * t * t) / 2) / t;
  }
  b.vx = ux * speed; b.vz = uz * speed; b.vy = vy;
  b.curl = 0; b.fire = false; b.dip = 0; b.zig = 0; b.hop = 0; b.dart = 0;
  if (k.sup && p.breed === BREED_MAN) {
    // «Сухой лист»: up over the bar's line, then a dip into the goal.
    const t = d / speed;
    b.vy = (k.vy - b.y + ((GRAVITY + LEAF_DIP) * t * t) / 2) / t;
    b.dip = LEAF_DIP; b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_PARA) {
    // «Десант»: up into the sky, then straight down into the goal like a parachutist.
    const t = d / speed;
    b.vy = (k.vy - b.y + ((GRAVITY + PARA_DIP) * t * t) / 2) / t;
    b.dip = PARA_DIP; b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_SHARK) {
    // «Торпеда»: skims the grass most of the way, then leaps at the goal.
    const t = d / speed, rest = t * (1 - HOP_AT);
    b.vy = 0; b.y = BALL_R;
    b.hop = Math.max(2, Math.round(t * HOP_AT * HZ));
    b.hopV = (k.vy - BALL_R + (GRAVITY * rest * rest) / 2) / rest;
    b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_BEE) {
    // «Жало»: at the near post the keeper guards, then a dart across into the far corner.
    const t = d / speed, at = t * DART_AT, rest = t - at;
    const fake = -k.tz * 0.9;
    const v0 = (fake - b.z) / t;
    b.vz = v0; b.vx = Math.sign(ux || 1) * Math.sqrt(Math.max(1, speed * speed - v0 * v0));
    b.dart = Math.max(2, Math.round(at * HZ));
    b.dartV = (k.tz - (b.z + v0 * at)) / rest;
    b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_PENALDO && k.kind !== Kick.Bicycle) {
    // «Ножницы», first touch: the ball flicked straight up over him (a touch back), he'll turn
    // his back to the goal and strike it over his head as it drops (`scissorStep`).
    b.vx = -dirOf(p.team) * 0.5; b.vz = 0; b.vy = FLICK_VY;
    b.y = Math.max(b.y, BALL_R + 0.01);
    p.scissor = SCISSOR_WAIT;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_PENALDO) {
    // ... and the strike: a fireball.
    b.fire = true;
  } else if (k.sup && p.breed === BREED_GIRL) {
    // «Банан»: struck wide of the goal, it bends back into the far corner.
    const t = d / speed, side = k.tz > 0 ? 1 : -1;
    const c = -side * Math.sign(ux || 1) * BANANA_CURL;
    const off = 0.72 * c * t * t * 0.5;
    const ax = k.tx - -uz * off, az = k.tz - ux * off, ad = len(ax - b.x, az - b.z) || 1;
    b.vx = ((ax - b.x) / ad) * speed; b.vz = ((az - b.z) / ad) * speed;
    b.curl = c; b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup && p.breed === BREED_WOLF) {
    // «Зигзаг»: weaving from side to side all the way.
    b.curl = rnd(s) < 0.5 ? ZIG_CURL : -ZIG_CURL; b.zig = ZIG_BEAT; b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  } else if (k.sup) {
    // «Таран» (a pig): low and straight; «Молния» (the blonde): faster still, under the bar.
    b.fire = true;
    s.ev.push({ t: "super", p: p.i, breed: p.breed });
  }
  if (vy > 0) b.y = Math.max(b.y, BALL_R + 0.01);
  b.owner = -1; b.to = k.to; b.kind = k.kind;
  b.how = k.fish ? How.Fish : k.heel ? How.Heel : How.Plain;
  touched(s, p);
  p.touchCool = 16;
  if (toGoal) {
    s.teams[p.team].shots += 1;
    if (Math.abs(k.tz) < GOAL_HALF && k.vy < GOAL_H) s.teams[p.team].onTarget += 1;
  }
  s.ev.push({ t: "kick", p: p.i, kind: k.kind, speed, how: b.how });
}

/** A ground pass to a team-mate, led to where he'll be. */
function passTo(s: MatchState, p: Player, m: Player, lob: boolean): PlannedKick {
  const b = s.ball;
  const d0 = dist(b.x, b.z, m.x, m.z);
  const v0 = rollSpeed(d0, 4.5);
  const t = lob ? clamp(0.55 + d0 * 0.04, 0.7, 1.6) + 0.3 : Math.min(1.2, rollTime(v0, d0));
  // Into his feet: led only a little (he comes to meet it), not into space he may not run into.
  const lead = m.human ? 0.25 : 0.35;
  const tx = clamp(m.x + m.vx * t * lead, -HALF_L + 0.8, HALF_L - 0.8), tz = clamp(m.z + m.vz * t * lead, -HALF_W + 0.8, HALF_W - 0.8);
  return { kind: lob ? Kick.Lob : Kick.Pass, tx, tz, speed: 0, vy: 0, to: m.i };
}

/** A cross from the flank to a man in the box: at his head, or (now and then) his knee. */
function crossTo(s: MatchState, p: Player, m: Player, head: boolean): PlannedKick {
  const b = s.ball;
  const t = flight(Kick.Cross, dist(b.x, b.z, m.x, m.z));
  const tx = clamp(m.x + m.vx * t * 0.8, -HALF_L + 1, HALF_L - 1), tz = clamp(m.z + m.vz * t * 0.8, -HALF_W + 1, HALF_W - 1);
  return { kind: Kick.Cross, tx, tz, speed: 0, vy: 0, to: m.i, h: head ? 1.65 : 0.85 };
}

/** The super strike: the corner the keeper isn't in, a fireball — its flight by who strikes it. */
function superAt(s: MatchState, p: Player): PlannedKick {
  const k = s.players.find((q) => q.gk && q.team !== p.team)!;
  const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
  const ram = p.breed === BREED_PIG, leaf = p.breed === BREED_MAN, bolt = p.breed === BREED_BLONDE, para = p.breed === BREED_PARA;
  // The dip and the bolt: under the bar (high), the ram: knee-high, the rest about the middle.
  const h = ram ? 0.3 + rnd(s) * 0.3 : leaf || bolt ? 1.5 + rnd(s) * 0.4 : 0.5 + rnd(s) * 0.9;
  const pace = ram ? RAM_PACE : bolt ? BOLT_PACE : leaf ? SUPER_PACE * 0.75 : para ? SUPER_PACE * PARA_PACE : SUPER_PACE;
  const plan = shotAt(s, p, side * (GOAL_HALF - (p.breed === BREED_WOLF ? 0.9 : 0.5)), pace, h, 0.01);
  plan.sup = true;
  s.power[p.team] = 0;
  return plan;
}

// --- in the air -------------------------------------------------------------------------------------

type AirPlan = { kind: Kick; k: number; x: number; z: number; y: number; fish?: boolean };

/** The first moment he can meet the ball in the air, and how (head, volley, over his head);
 * `bike`: may he go over his head. Null: it won't come within his reach in the air. */
function airPlan(s: MatchState, p: Player, bike: boolean): AirPlan | null {
  const b = s.ball;
  if (b.held >= 0 || b.owner >= 0 || p.gk) return null;
  if (b.y < VOLLEY_LO - 0.1 && b.vy <= 0) return null;
  const towards = dirOf(p.team);
  // Side-on or his back to goal: a scissor / over his head.
  const backToGoal = p.hx * towards < 0.6;
  let x = b.x, y = b.y, z = b.z, vy = b.vy;
  for (let k = 1; k <= 40; k++) {
    x += b.vx * TICK; z += b.vz * TICK; vy -= GRAVITY * TICK; y += vy * TICK;
    if (y < BALL_R) return null;
    const reach = AIR_REACH + RUN * 0.6 * (k * TICK);
    if (dist(p.x, p.z, x, z) > reach) continue;
    let kind: Kick | -1 = -1;
    if (bike && backToGoal && y >= BIKE_LO && y <= BIKE_HI) kind = Kick.Bicycle;
    else if (y >= HEAD_LO && y <= HEAD_HI) kind = Kick.Header;
    else if (y >= VOLLEY_LO && y <= VOLLEY_HI) kind = Kick.Volley;
    if (kind === -1) continue;
    // A low ball across the box he has to run on to, facing the goal: he throws himself at it head first.
    const facing = p.hx * towards > 0.5;
    if (kind === Kick.Volley && facing && y >= FISH_LO && y <= FISH_HI && k >= 5 && inBox((1 - p.team) as 0 | 1, x, z) && dist(p.x, p.z, x, z) > FISH_FROM) {
      return { kind: Kick.Header, k, x, z, y, fish: true };
    }
    return { kind, k, x, z, y };
  }
  return null;
}

const airWind = (k: Kick) => (k === Kick.Bicycle ? WIND_BIKE : k === Kick.Header ? WIND_HEAD : WIND_VOLLEY);
/** The plan's moment has come: the strike starts now. */
const airReady = (a: AirPlan) => a.k <= airWind(a.kind) && a.k >= 3;

/** Goes up for it: the strike's wind-up ends on the contact. */
function startAir(s: MatchState, p: Player, a: AirPlan, kick: PlannedKick) {
  p.act = Act.Kick; p.actT = 0; p.actLen = a.k;
  p.kick = { ...kick, kind: a.kind, cx: a.x, cz: a.z, fish: a.fish };
}

/** Where an air strike goes: at goal near it, away from his own, else on to a team-mate. */
function airKick(s: MatchState, p: Player, a: AirPlan, err: number, wantPass: boolean, aim?: [number, number]): PlannedKick {
  const d = dirOf(p.team), gx = d * HALF_L;
  const toGoal = dist(a.x, a.z, gx, 0), toOwn = dist(a.x, a.z, -gx, 0);
  if (!wantPass && toGoal < 15) {
    const k = s.players.find((q) => q.gk && q.team !== p.team)!;
    const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    if (a.kind === Kick.Header) return shotAt(s, p, side * (GOAL_HALF - 0.5), 13 + s.skill[p.team] * 4, 0.25 + rnd(s) * 0.6, err);
    if (a.kind === Kick.Volley) return shotAt(s, p, side * (GOAL_HALF - 0.55), 21 + rnd(s) * 4, 0.4 + rnd(s) * 1.2, err + 0.02);
    return shotAt(s, p, side * (GOAL_HALF - 0.6), 19 + rnd(s) * 3, 0.5 + rnd(s) * 1.2, err + 0.03);
  }
  if (!wantPass && toOwn < 13) return { kind: Kick.Clear, tx: -gx + d * 18, tz: (a.z > 0 ? 1 : -1) * (4 + rnd(s) * 4), speed: 0, vy: 0, to: -1 };
  const m = aimedMate(s, p, aim ? aim[0] : d, aim ? aim[1] : 0);
  if (m) return { kind: Kick.Pass, tx: m.x + m.vx * 0.5, tz: m.z + m.vz * 0.5, speed: 0, vy: 0, to: m.i };
  return { kind: Kick.Clear, tx: gx - d * 6, tz: rndN(s) * 5, speed: 0, vy: 0, to: -1 };
}

/** A shot at (the end team attacks), aimed at z, struck at `speed`, at about height `h` over the line. */
function shotAt(s: MatchState, p: Player, z: number, speed: number, h: number, err: number): PlannedKick {
  const d = dirOf(p.team);
  const gx = d * (HALF_L + 0.5);
  const far = dist(p.x, p.z, gx, z);
  return { kind: Kick.Shot, tx: gx, tz: z + rndN(s) * err * far, speed, vy: clamp(h + rndN(s) * err * far * 0.6, 0.15, 3), to: -1 };
}

// --- acts -----------------------------------------------------------------------------------------

function stepAct(s: MatchState, p: Player) {
  p.actT += 1;
  const b = s.ball;
  switch (p.act) {
    case Act.Kick: {
      // Steps in to the ball, facing where it's going.
      const k = p.kick!;
      if (isAir(k.kind)) {
        // Under the ball for the contact: facing the target (over his head: his back to it).
        const fx = k.tx - p.x, fz = k.tz - p.z, fl = len(fx, fz) || 1;
        const back = k.kind === Kick.Bicycle ? -1 : 1;
        const ox = (k.cx ?? b.x) - (fx / fl) * 0.18 * back, oz = (k.cz ?? b.z) - (fz / fl) * 0.18 * back;
        const w = p.actT < p.actLen ? 10 : 0;
        const wx = clamp((ox - p.x) * w, -RUN, RUN), wz = clamp((oz - p.z) * w, -RUN, RUN);
        moveBody(s, p, wx, wz, false);
        face(p, (fx / fl) * back, (fz / fl) * back, 0.3);
        if (p.actT >= p.actLen) {
          strike(s, p);
          p.kick = null; p.think = 12;
          if (k.kind === Kick.Bicycle) { p.act = Act.Stagger; p.actT = 0; p.actLen = BIKE_DOWN; }
          else if (k.fish) { p.act = Act.Stagger; p.actT = 0; p.actLen = FISH_DOWN; }
          else p.act = Act.None;
        }
        return;
      }
      if (b.held !== p.i) {
        const tx = b.x - p.hx * (FOOT + 0.12), tz = b.z - p.hz * (FOOT + 0.12);
        moveBody(s, p, b.vx + (tx - p.x) * 8, b.vz + (tz - p.z) * 8, false);
      } else moveBody(s, p, 0, 0, false);
      const fx = k.tx - p.x, fz = k.tz - p.z, fl = len(fx, fz);
      if (fl > 0.1 && !k.heel) face(p, fx / fl, fz / fl, 0.35);
      if (p.actT >= p.actLen) { strike(s, p); p.act = Act.None; p.kick = null; p.think = 12; }
      return;
    }
    case Act.Tackle: {
      const lunge = p.actT < TACKLE_HIT + 2;
      const bx = b.x - p.x, bz = b.z - p.z, bl = len(bx, bz) || 1;
      moveBody(s, p, lunge ? (bx / bl) * 6 : 0, lunge ? (bz / bl) * 6 : 0, false);
      if (lunge) face(p, bx / bl, bz / bl, 0.4);
      if (p.actT === TACKLE_HIT) tackleHits(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 6; }
      return;
    }
    case Act.Stagger:
      // Down (slid into): stops where he falls; checked (lost it, missed a poke): runs on, slower.
      if (p.actLen > 30) moveBody(s, p, p.vx * 0.5, p.vz * 0.5, false);
      else moveBody(s, p, p.vx * 0.9, p.vz * 0.9, false);
      if (p.actT >= p.actLen) p.act = Act.None;
      return;
    case Act.Dive: {
      const go = p.actT < 18 ? 5.2 : 0;
      p.vx = 0; p.vz = p.diveSide * go;
      p.z += p.vz * TICK;
      p.z = clamp(p.z, -GOAL_HALF - 1, GOAL_HALF + 1);
      if (p.diveGood && b.held < 0 && b.owner < 0) {
        // His body along the dive: the ball near it is turned away.
        const near = Math.abs(b.x - p.x) < 0.7 && Math.abs(b.z - p.z) < 1.1 && b.y < 1.7;
        if (near) {
          const d = dirOf(p.team);
          b.vx = d * (Math.abs(b.vx) * 0.25 + 2); b.vz = p.diveSide * (2 + rnd(s) * 3); b.vy = 2 + rnd(s) * 2;
          b.y = Math.max(b.y, BALL_R + 0.02);
          touched(s, p);
          p.diveGood = false;
          s.teams[p.team].saves += 1;
          s.ev.push({ t: "save", p: p.i, caught: false });
        }
      }
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 10; }
      return;
    }
    case Act.Hold:
      moveBody(s, p, 0, 0, false);
      if (p.actT >= p.actLen) distribute(s, p);
      return;
    case Act.Celebrate:
      moveBody(s, p, 0, 0, false);
      return;
    case Act.Feint: {
      if (p.feintSide === 0) {
        // «Радуга»: the ball up over the man from behind his heel, and on after it.
        const pace = FEINT_PACE * (p.actT < 6 ? 0.6 : 1.15);
        p.vx = p.hx * pace; p.vz = p.hz * pace;
        p.x = clamp(p.x + p.vx * TICK, -HALF_L + BODY_R, HALF_L - BODY_R);
        p.z = clamp(p.z + p.vz * TICK, -HALF_W + BODY_R, HALF_W - BODY_R);
        if (p.actT === RAINBOW_AT && b.owner === p.i && b.held < 0) {
          b.vx = p.hx * RAINBOW_V; b.vz = p.hz * RAINBOW_V; b.vy = RAINBOW_VY;
          b.y = Math.max(b.y, BALL_R + 0.02); b.owner = -1; b.to = -1; b.how = How.Rainbow;
          touched(s, p);
          p.touchCool = 30;
          feintBeats(s, p, true);
        }
        if (p.actT >= p.actLen) { p.act = Act.None; p.think = 3; }
        return;
      }
      // Round the man: off to the side and on, the ball rolled along with his foot.
      const sd = p.feintSide;
      const ux = p.hx * 0.45 - p.hz * sd * 0.89, uz = p.hz * 0.45 + p.hx * sd * 0.89;
      const pace = FEINT_PACE * (p.actT < FEINT_LEN - 8 ? 1 : 0.6);
      p.vx = ux * pace; p.vz = uz * pace;
      p.x = clamp(p.x + p.vx * TICK, -HALF_L + BODY_R, HALF_L - BODY_R);
      p.z = clamp(p.z + p.vz * TICK, -HALF_W + BODY_R, HALF_W - BODY_R);
      if (b.owner === p.i && b.held < 0) {
        const fx = p.x + ux * 0.4, fz = p.z + uz * 0.4;
        b.vx = p.vx + (fx - b.x) * 8; b.vz = p.vz + (fz - b.z) * 8; b.vy = 0; b.y = BALL_R;
      }
      if (p.actT === FEINT_AT) feintBeats(s, p);
      if (p.actT >= p.actLen) {
        p.act = Act.None; p.think = 3;
        const l = len(ux + p.hx, uz + p.hz) || 1;
        p.hx = (ux + p.hx) / l; p.hz = (uz + p.hz) / l;
      }
      return;
    }
    case Act.Punch:
      // A step in with the swing.
      moveBody(s, p, p.actT < PUNCH_HIT ? p.hx * 2.5 : 0, p.actT < PUNCH_HIT ? p.hz * 2.5 : 0, false);
      if (p.actT === PUNCH_HIT) punchHits(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 6; }
      return;
    case Act.Roundhouse:
      moveBody(s, p, 0, 0, false);
      if (p.actT === ROUND_HIT) roundhouseHits(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 6; }
      return;
    case Act.Knocked:
      // Thrown back a little, then down.
      moveBody(s, p, p.actT < 20 ? p.vx * 0.85 : 0, p.actT < 20 ? p.vz * 0.85 : 0, true);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 4; }
      return;
    case Act.Dazed:
      moveBody(s, p, 0, 0, false);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 4; }
      return;
    case Act.Slip:
      // Slides on a little where he went down.
      moveBody(s, p, p.vx * 0.7, p.vz * 0.7, false);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 4; }
      return;
    case Act.Slide: {
      // Feet first along his line, slowing on the grass; then on the ground, then up.
      const k = p.actT < SLIDE_GLIDE ? 1 - p.actT / (SLIDE_GLIDE + 6) : 0;
      p.vx = p.hx * SLIDE_PACE * k; p.vz = p.hz * SLIDE_PACE * k;
      p.x = clamp(p.x + p.vx * TICK, -HALF_L + BODY_R, HALF_L - BODY_R);
      p.z = clamp(p.z + p.vz * TICK, -HALF_W + BODY_R, HALF_W - BODY_R);
      if (!p.slid && p.actT >= 3 && p.actT <= SLIDE_GLIDE) slideHits(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 4; }
      return;
    }
  }
}

/** A trick on the ball: to his left (+1) or right (−1); a man square in front, close, and not
 * in his own half: «радуга» over him (side 0). */
function startFeint(s: MatchState, p: Player, side: number) {
  p.act = Act.Feint; p.actT = 0; p.actLen = FEINT_LEN; p.feintSide = side; p.tackleCool = 80;
  if ((p.x * dirOf(p.team)) < -2) return;
  for (const o of s.players) {
    if (o.team === p.team || o.gk) continue;
    const ox = o.x - p.x, oz = o.z - p.z, od = len(ox, oz);
    if (od > 0.7 && od < 2.2 && (ox * p.hx + oz * p.hz) / od > 0.85) { p.feintSide = 0; return; }
  }
}

/** The men close in front of him are sold it (or not): the ones sold are wrong-footed. */
function feintBeats(s: MatchState, p: Player, rainbow = false) {
  let beat = 0;
  for (const o of s.players) {
    if (o.team === p.team || o.gk || o.act !== Act.None) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = len(dx, dz);
    if (d > 2.6) continue;
    const chance = clamp(0.6 + (s.skill[p.team] - s.skill[o.team]) * 0.6 + (rainbow ? 0.15 : 0), 0.25, 0.9);
    if (rnd(s) < chance) { o.act = Act.Stagger; o.actT = 0; o.actLen = FEINT_BEAT; beat += 1; }
  }
  s.ev.push(rainbow ? { t: "feint", p: p.i, beat, rainbow } : { t: "feint", p: p.i, beat });
}

/** Goes to ground at where the ball will be in a moment. */
function startSlide(s: MatchState, p: Player) {
  const b = s.ball, t = 0.22;
  const x = b.x + b.vx * t, z = b.z + b.vz * t;
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz) || 1;
  p.hx = dx / d; p.hz = dz / d;
  p.act = Act.Slide; p.actT = 0; p.actLen = SLIDE_LEN; p.tackleCool = 90; p.slid = false;
}

/** The slide meets the ball (knocked on) or the man on it (down he goes, the ball runs loose). */
function slideHits(s: MatchState, p: Player) {
  const b = s.ball;
  if (b.held >= 0) return;
  const o = b.owner >= 0 ? s.players[b.owner] : null;
  if (o && o.team === p.team) return;
  // His boots: out ahead of him along the slide.
  const fx = p.x + p.hx * 0.55, fz = p.z + p.hz * 0.55;
  const onBall = dist(fx, fz, b.x, b.z) < SLIDE_REACH && b.y < 0.5;
  const onMan = o !== null && o.act !== Act.Stagger && dist(fx, fz, o.x, o.z) < 0.7;
  if (!onBall && !onMan) return;
  p.slid = true;
  if (onBall) {
    const k = 4 + rnd(s) * 3.5;
    b.vx = p.hx * k + rndN(s) * 2; b.vz = p.hz * k + rndN(s) * 2; b.vy = rnd(s) < 0.3 ? 1.5 + rnd(s) * 1.5 : 0;
    b.y = Math.max(b.y, BALL_R);
    touched(s, p);
  }
  b.owner = -1; b.to = -1;
  // Down when the slide took his legs and not the ball; a clean one (ball first) only now and then.
  if (o && onMan && (!onBall || rnd(s) < 0.4)) { o.act = Act.Stagger; o.actT = 0; o.actLen = SLIDE_DOWN; o.kick = null; }
  else if (o && onMan) { o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null; }
  s.teams[p.team].tackles += 1;
  charge(s, p.team, POWER_TACKLE);
  s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: true });
}

/** Whether a slide at the ball from here would come in on it, not chase it. */
function slideLine(s: MatchState, p: Player): boolean {
  const b = s.ball;
  if (b.held >= 0 || b.y > 0.4) return false;
  const x = b.x + b.vx * 0.22, z = b.z + b.vz * 0.22;
  const d = dist(p.x, p.z, x, z);
  if (d < SLIDE_FROM || d > SLIDE_TO) return false;
  // The ball not running away from him faster than he slides.
  const ux = (x - p.x) / d, uz = (z - p.z) / d;
  return b.vx * ux + b.vz * uz < 3.5;
}

function startTackle(s: MatchState, p: Player) {
  p.act = Act.Tackle; p.actT = 0; p.actLen = TACKLE_LEN; p.tackleCool = 50;
}

function tackleHits(s: MatchState, p: Player) {
  const b = s.ball;
  // The lunge's boot reaches a little past his standing reach.
  if (b.held >= 0 || toBall(p, b) > REACH + 0.45 || b.y > 0.7) return;
  const o = b.owner >= 0 ? s.players[b.owner] : null;
  if (o && o.team === p.team) return;
  // A man standing over it is the easiest to take it off.
  const still = o !== null && len(o.vx, o.vz) < 1.2;
  const won = !o || rnd(s) < 0.45 + (s.skill[p.team] - s.skill[o.team]) * 0.4 + (o.touchCool > 0 ? -0.1 : 0.15) + (still ? 0.25 : 0);
  if (won) {
    // Poked away, on the way he went in.
    const k = 3 + rnd(s) * 2.5;
    b.vx = p.hx * k + rndN(s) * 1.5; b.vz = p.hz * k + rndN(s) * 1.5; b.vy = 0;
    b.owner = -1; b.to = -1;
    touched(s, p);
    if (o) { o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null; }
    s.teams[p.team].tackles += 1;
    charge(s, p.team, POWER_TACKLE);
    s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: true });
  } else if (o && len(o.vx, o.vz) > BARGE_PACE && rnd(s) < BARGE_CHANCE * Math.min(1, len(o.vx, o.vz) / 5)) {
    // At full tilt he doesn't go down: a shoulder into the tackler, who is thrown back; the ball stays.
    const l = len(o.vx, o.vz) || 1;
    const side = (p.x - o.x) * -o.vz / l + (p.z - o.z) * o.vx / l > 0 ? 1 : -1;
    p.vx = (o.vx / l) * 2 + (-o.vz / l) * side * 3; p.vz = (o.vz / l) * 2 + (o.vx / l) * side * 3;
    p.act = Act.Knocked; p.actT = 0; p.actLen = BARGE_DOWN; p.kick = null;
    s.ev.push({ t: "barge", p: o.i, on: p.i });
  } else {
    p.act = Act.Stagger; p.actT = 0; p.actLen = STAGGER_TICKS;
    s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: false });
  }
}

// --- keepers --------------------------------------------------------------------------------------

function keeper(s: MatchState, k: Player) {
  const b = s.ball, d = dirOf(k.team), line = -d * HALF_L;
  // The ball at his own feet: in his box he picks it up; out of it he plays it on at once.
  if (b.owner === k.i) {
    if (inBox(k.team, b.x, b.z) && b.y < HANDS_Y) { catchBall(s, k, true); return; }
    if (toBall(k, b) < REACH + 0.1) {
      let m: Player | null = null;
      for (const q of s.players) if (q.team === k.team && !q.gk && (!m || openness(s, q) > openness(s, m))) m = q;
      startKick(s, k, m ? passTo(s, k, m, dist(k.x, k.z, m.x, m.z) > 14) : { kind: Kick.Clear, tx: d * 6, tz: rndN(s) * 5, speed: 0, vy: 0, to: -1 });
      return;
    }
    runTo(s, k, b.x - k.hx * FOOT, b.z - k.hz * FOOT, GK_PACE);
    return;
  }
  // A shot coming: where it crosses his line, and when.
  if (b.owner < 0 && b.held < 0 && b.vx * -d > 3) {
    const t = (k.x - b.x) / b.vx;
    if (t > 0 && t < 0.75) {
      const zc = b.z + b.vz * t, yc = b.y + b.vy * t - (GRAVITY * t * t) / 2;
      if (Math.abs(zc) < GOAL_HALF + 0.5 && yc < GOAL_H + 0.4) {
        const off = zc - k.z;
        if (Math.abs(off) > 0.7 && Math.abs(off) < 0.7 + 4.2 * t + 0.6 && t < 0.5) {
          const v = len(b.vx, b.vz);
          const chance = clamp(0.92 - (Math.abs(off) / 3.2) * 0.55 - Math.max(0, v - 16) * 0.025 + (s.skill[k.team] - 0.6) * 0.5 - (b.fire ? 0.35 : 0), 0.06, 0.92);
          k.act = Act.Dive; k.actT = 0; k.actLen = 46; k.diveSide = off > 0 ? 1 : -1; k.diveGood = rnd(s) < chance;
          return;
        }
        // Within reach standing: step across to it.
        moveBody(s, k, 0, clamp(off * 10, -GK_PACE, GK_PACE), true);
        return;
      }
    }
  }
  // A loose ball in his box that he gets to first: he comes for it.
  if (b.owner < 0 && b.held < 0 && inBox(k.team, b.x, b.z) && len(b.vx, b.vz) < 9) {
    const mine = arrival(s, k), theirs = bestArrival(s, k.team === 0 ? 1 : 0);
    if (mine < theirs + 0.15) { runTo(s, k, b.x, b.z, GK_PACE + 0.6); return; }
  }
  // Else on the line between the ball and the middle of his goal, off his line as the ball comes closer.
  const far = dist(b.x, b.z, line, 0);
  const depth = clamp(0.6 + (14 - Math.min(far, 14)) * 0.1, 0.6, 1.9);
  const tz = clamp((b.z * depth) / Math.max(far, 1) * 1.4, -GOAL_HALF + 0.35, GOAL_HALF - 0.35);
  runTo(s, k, line + d * depth, tz, GK_PACE, true);
}

/** The keeper lets go of it to `to` (else the freest man): rolled out short, thrown to his chest
 * further (to be trapped or struck first time), kicked long beyond that. */
function distribute(s: MatchState, k: Player, to?: Player, long = false) {
  let best = to;
  if (!best) {
    let top = -Infinity;
    for (const m of s.players) {
      if (m.team !== k.team || m.gk) continue;
      const v = openness(s, m) * 1.2 - dist(k.x, k.z, m.x, m.z) * 0.08 + (m.human ? 0.4 : 0);
      if (v > top) { top = v; best = m; }
    }
  }
  const m = best!;
  const far = dist(k.x, k.z, m.x, m.z);
  let plan: PlannedKick;
  if (long || far > 15) plan = passTo(s, k, m, true);
  else if (far > 6) {
    const t = flight(Kick.Throw, far);
    plan = { kind: Kick.Throw, tx: m.x + m.vx * t * 0.7, tz: m.z + m.vz * t * 0.7, speed: 0, vy: 0, to: m.i, h: 1.0 };
  } else { plan = passTo(s, k, m, false); plan.kind = Kick.Throw; }
  k.act = Act.Kick; k.actT = 0; k.actLen = 12; k.kick = plan;
  const fx = m.x - k.x, fz = m.z - k.z, fl = len(fx, fz) || 1;
  k.hx = fx / fl; k.hz = fz / fl;
}

/** The human's say over our keeper's ball: a tapped man, «Пас» (the man the stick points at),
 * «Удар» (kicked long to the human's man). */
function keeperPress(s: MatchState, k: Player, input: Input): boolean {
  if (k.act !== Act.Hold || k.actT < 8) return false;
  const press = input.press!;
  if (press.k === "throw") {
    const m = s.players[press.to];
    if (!m || m.team !== k.team || m.gk) return false;
    distribute(s, k, m);
    return true;
  }
  if (press.k === "pass") {
    const sl = len(input.mx, input.mz);
    const me = s.players[userOf(s, k.team)];
    const m = sl > 0.3 ? aimedMate(s, k, input.mx / sl, input.mz / sl) : me;
    if (m) distribute(s, k, m);
    return true;
  }
  if (press.k === "shot" || press.k === "super") { distribute(s, k, s.players[userOf(s, k.team)], true); return true; }
  return false;
}

// --- AI -------------------------------------------------------------------------------------------

/** How long (s) he needs to get to the ball (where it'll be by then). */
function arrival(s: MatchState, p: Player): number {
  const b = s.ball;
  const pace = p.gk ? GK_PACE : RUN;
  let t = 0;
  for (let k = 0; k < 8; k++) {
    const [x, z] = ballAfter(b, t);
    t = Math.max(0, dist(p.x, p.z, x, z) - REACH) / pace;
  }
  return t + (p.act === Act.Stagger ? 0.4 : p.act === Act.Dazed || p.act === Act.Slip || p.act === Act.Knocked ? (p.actLen - p.actT) / HZ : 0);
}

function bestArrival(s: MatchState, team: 0 | 1): number {
  let best = Infinity;
  for (const p of s.players) if (p.team === team) best = Math.min(best, arrival(s, p));
  return best;
}

/** Where a rolling (or flying) ball will be on the ground after t seconds, roughly. */
function ballAfter(b: Ball, t: number): [number, number] {
  const v = len(b.vx, b.vz);
  if (v < 0.05) return [b.x, b.z];
  let x = b.x, z = b.z, vg = v;
  if (b.y > BALL_R + 0.02 || b.vy > 0.1) {
    // In the air till it lands; it rolls on (slower) from there.
    const h = Math.max(0, b.y - BALL_R);
    const land = (b.vy + Math.sqrt(b.vy * b.vy + 2 * GRAVITY * h)) / GRAVITY;
    if (t <= land) return [clamp(b.x + b.vx * t, -HALF_L, HALF_L), clamp(b.z + b.vz * t, -HALF_W, HALF_W)];
    x += b.vx * land; z += b.vz * land; t -= land; vg = v * 0.8;
  }
  const tt = Math.min(t, vg / ROLL_DECEL);
  const d = vg * tt - (ROLL_DECEL * tt * tt) / 2;
  return [clamp(x + (b.vx / v) * d, -HALF_L, HALF_L), clamp(z + (b.vz / v) * d, -HALF_W, HALF_W)];
}

/** The man of this team who goes for the ball (when it isn't theirs). */
function chaserOf(s: MatchState, team: 0 | 1, idle = false): number {
  const b = s.ball;
  if (b.held >= 0) return -1;
  if (b.owner >= 0 && s.players[b.owner].team === team) return -1;
  if (b.to >= 0 && s.players[b.to].team === team) return b.to;
  let best = -1, top = Infinity;
  for (const p of s.players) {
    if (p.team !== team || p.gk) continue;
    const t = arrival(s, p);
    if (t < top) { top = t; best = p.i; }
  }
  // The human goes for it himself: no team-mate runs into him.
  return best >= 0 && s.players[best].human && !idle ? -1 : best;
}

/** Runs him to a spot, easing off into a small dead zone (no stop-start on it); `mayBack`: he
 * may back-pedal there facing the ball (a defender giving ground) rather than turn his back. */
function runTo(s: MatchState, p: Player, x: number, z: number, pace: number, mayBack = false) {
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  const want = Math.min(pace, Math.max(0, d - 0.2) * 2.5);
  moveBody(s, p, d > 0 ? (dx / d) * want : 0, d > 0 ? (dz / d) * want : 0, mayBack);
}

/** How free he is: the nearest opponent's distance (capped). */
function openness(s: MatchState, m: Player): number {
  let near = 8;
  for (const o of s.players) if (o.team !== m.team) near = Math.min(near, dist(o.x, o.z, m.x, m.z));
  return near;
}

/** «Ножницы»: under the ball he flicked up, his back to the goal; as it drops into reach, over
 * his head at goal. False: it's over (somebody took it), he plays on as ever. */
function scissorStep(s: MatchState, p: Player): boolean {
  const b = s.ball;
  p.scissor -= 1;
  if (b.owner >= 0 || b.held >= 0 || (b.y <= BALL_R + 0.02 && b.vy <= 0)) { p.scissor = 0; return false; }
  const d = dirOf(p.team);
  face(p, -d, 0, 0.3);
  const ux = b.x + d * 0.15 - p.x, uz = b.z - p.z;
  moveBody(s, p, clamp(ux * 8, -RUN, RUN), clamp(uz * 8, -RUN, RUN), false);
  if (b.vy >= 0) return true;
  // When it drops to the middle of an over-the-head's reach (the header's height comes first,
  // so not `airPlan`): that is the contact.
  let a: AirPlan | null = null;
  let x = b.x, y = b.y, z = b.z, vy = b.vy;
  for (let k = 1; k <= WIND_BIKE && !a; k++) {
    x += b.vx * TICK; z += b.vz * TICK; vy -= GRAVITY * TICK; y += vy * TICK;
    if (y <= SCISSOR_Y) a = { kind: Kick.Bicycle, k, x, z, y };
  }
  if (a && a.k >= 3) {
    const k = s.players.find((q) => q.gk && q.team !== p.team)!;
    const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    const plan = shotAt(s, p, side * (GOAL_HALF - 0.5), SUPER_PACE * 0.9, 0.5 + rnd(s) * 1.0, 0.01);
    plan.sup = true;
    startAir(s, p, a, plan);
    p.scissor = 0;
  }
  return true;
}

function outfield(s: MatchState, p: Player, chaser: boolean) {
  const b = s.ball;
  if (p.scissor > 0 && scissorStep(s, p)) return;
  if (b.owner === p.i) { onBall(s, p); return; }
  if (b.held >= 0) { shape(s, p); return; }
  const ours = b.owner >= 0 && s.players[b.owner].team === p.team;
  // A ball in the air coming his way: up for it (head, volley, over his head) or under it.
  if ((chaser || b.to === p.i) && b.owner < 0 && b.held < 0 && (b.y > REACH_Y || b.vy > 1.5)) {
    const toGoal = dist(p.x, p.z, dirOf(p.team) * HALF_L, 0);
    const a = airPlan(s, p, toGoal < 13 && (s.tick >> 4) % 2 === 0);
    if (a) {
      if (airReady(a)) {
        // In midfield a ball he can take down is taken down (chest, feet), not struck.
        const mid = dist(a.x, a.z, -dirOf(p.team) * HALF_L, 0) > 13 && dist(a.x, a.z, dirOf(p.team) * HALF_L, 0) > 15;
        const take = mid && (a.kind === Kick.Volley || a.y < 1.9);
        if (!take && rnd(s) < 0.85) {
          startAir(s, p, a, airKick(s, p, a, 0.08 - s.skill[p.team] * 0.05, false));
          return;
        }
      }
      runTo(s, p, a.x, a.z, RUN);
      return;
    }
  }
  if (!ours && chaser) {
    const o = b.owner >= 0 ? s.players[b.owner] : null;
    // A ninja with the super: the chain at the man on the ball coming at our goal.
    if (o && p.breed === BREED_NINJA && s.power[p.team] >= 1 && o.x * dirOf(p.team) < 0 && dist(o.x, o.z, p.x, p.z) > 4
      && dist(o.x, o.z, p.x, p.z) < CHAIN_RANGE && rnd(s) < 0.03 && throwChain(s, p)) return;
    if (o && aiMischief(s, p)) return;
    if (o) {
      // Pressing the man on the ball: goal-side of him, then in for it. If he shields it (his body
      // between the presser and the ball), round him to the ball's open side: no ball is safe
      // just because its man stands still over it.
      const g = -dirOf(p.team) * HALF_L;
      const gx = g - o.x, gz = -o.z, gl = len(gx, gz) || 1;
      const shielded = dist(p.x, p.z, o.x, o.z) < dist(p.x, p.z, b.x, b.z) && segDist(p.x, p.z, b.x, b.z, o.x, o.z) < BODY_R * 1.8;
      const close = toBall(p, b) < TACKLE_FROM && !shielded;
      const still = len(o.vx, o.vz) < 1.2;
      if (p.tackleCool === 0) {
        if (close && rnd(s) < (still ? 0.04 : 0.007 + s.skill[p.team] * 0.01)) { startTackle(s, p); return; }
        // From the side or behind, or as he comes on: in with a slide.
        if (!close && !still && slideLine(s, p) && rnd(s) < 0.016 + s.skill[p.team] * 0.02) { startSlide(s, p); return; }
      }
      if (shielded || (still && dist(p.x, p.z, o.x, o.z) < 3)) {
        // The ball's open side: beyond it from its man; while blocked, round his shoulder first.
        const ux = b.x - o.x, uz = b.z - o.z, ul = len(ux, uz) || 1;
        let tx = b.x + (ux / ul) * 0.45, tz = b.z + (uz / ul) * 0.45;
        if (shielded) {
          const side = (p.x - o.x) * -uz / ul + (p.z - o.z) * ux / ul > 0 ? 1 : -1;
          tx = o.x + (-uz / ul) * side * 0.95 + (ux / ul) * 0.3;
          tz = o.z + (ux / ul) * side * 0.95 + (uz / ul) * 0.3;
        }
        runTo(s, p, clamp(tx, -HALF_L + 0.4, HALF_L - 0.4), clamp(tz, -HALF_W + 0.4, HALF_W - 0.4), JOG);
        return;
      }
      runTo(s, p, b.x + (gx / gl) * 0.9, b.z + (gz / gl) * 0.9, close ? JOG : RUN, true);
      return;
    }
    // A loose ball (or a pass to them): to where it'll be.
    const t = arrival(s, p);
    // A loose ball they'll get to first, near enough: slid away from them.
    if (p.tackleCool === 0 && slideLine(s, p) && bestArrival(s, p.team === 0 ? 1 : 0) < t - 0.1 && rnd(s) < 0.025) { startSlide(s, p); return; }
    const [x, z] = ballAfter(b, t);
    runTo(s, p, x - p.hx * FOOT, z - p.hz * FOOT, RUN);
    return;
  }
  shape(s, p);
}

/** Where he stands off the ball — each man's job:
 * - attacking: the back holds behind the play; with the ball out wide in the last third both
 *   forwards attack the box (near post, far post), else the striker runs in behind the
 *   defence on the far side and the other forward offers wide on his flank;
 * - defending: the back holds between the ball and the goal; the forward who isn't pressing
 *   marks the most dangerous free man goal-side of him (or screens in front of the back).
 * Defending, they back-pedal facing the play; attacking, they turn and run. */
function shape(s: MatchState, p: Player) {
  const b = s.ball, d = dirOf(p.team), gx = d * HALF_L;
  const holder = b.held >= 0 ? s.players[b.held] : b.owner >= 0 ? s.players[b.owner] : null;
  const attack = holder ? holder.team === p.team : b.lastTeam === p.team;
  const bx = b.x, bz = b.z, bs = bz > 0 ? 1 : -1;
  let x: number, z: number;
  if (attack && holder && holder.gk && holder.team === p.team) {
    // Our keeper has it: they spread out to take it — the back and one forward wide on either
    // flank at the edge of the box, the striker off up the middle to the centre circle.
    const own = -gx;
    if (p.slot === 1) { x = own + d * 6.5; z = -7; }
    else if (p.slot === 2) { x = own + d * 9.5; z = 7; }
    else { x = 0; z = 0; }
    // Off a man marking him, into the open.
    for (const o of s.players) {
      if (o.team === p.team || o.gk) continue;
      const dd = dist(o.x, o.z, x, z);
      if (dd < 2.4 && dd > 0.01) { x += ((x - o.x) / dd) * (2.4 - dd) * 0.6; z += ((z - o.z) / dd) * (2.4 - dd) * 0.6; }
    }
  } else if (attack) {
    if (p.slot === 1) {
      x = bx - d * 7.5;
      x = d > 0 ? Math.min(x, 4) : Math.max(x, -4);
      z = bz * 0.3;
    } else {
      const wide = Math.abs(bz) > 4.5 && (gx - bx) * d < 12;
      const striker = p.slot === 3;
      if (wide) {
        x = gx - d * (striker ? 3.4 : 5.6);
        z = striker ? bs * 1.0 : -bs * 2.2;
      } else if (striker) {
        x = d > 0 ? Math.min(bx + 6, gx - 3.5) : Math.max(bx - 6, gx + 3.5);
        z = -bs * 2.2;
      } else {
        const flank = d > 0 ? -1 : 1;
        x = bx + d * 2;
        z = flank * 6.5;
      }
    }
    // Into space: off the nearest opponent, and off the man on the ball.
    for (const o of s.players) {
      if (o.team === p.team || o.gk) continue;
      const dd = dist(o.x, o.z, x, z);
      if (dd < 2.4 && dd > 0.01) { x += ((x - o.x) / dd) * (2.4 - dd) * 0.6; z += ((z - o.z) / dd) * (2.4 - dd) * 0.6; }
    }
    if (holder && holder.team === p.team && holder.i !== p.i) {
      const dd = dist(holder.x, holder.z, x, z);
      if (dd < 4 && dd > 0.01) { x += ((x - holder.x) / dd) * (4 - dd); z += ((z - holder.z) / dd) * (4 - dd); }
    }
  } else {
    const own = -gx;
    const mark = markOf(s, p);
    if (mark) {
      // Goal-side of his man, between him and the goal.
      const mx = own - mark.x, mz = -mark.z, ml = len(mx, mz) || 1;
      x = mark.x + (mx / ml) * 1.3; z = mark.z + (mz / ml) * 1.3;
    } else if (p.slot === 1) {
      x = own + (bx - own) * 0.38; z = bz * 0.45;
    } else {
      x = own + (bx - own) * 0.6; z = bz * 0.5 + (p.slot === 2 ? -1.5 : 1.5);
    }
  }
  x = clamp(x, -HALF_L + 1.5, HALF_L - 1.5);
  z = clamp(z, -HALF_W + 1, HALF_W - 1);
  const far = dist(p.x, p.z, x, z);
  runTo(s, p, x, z, far > 3 ? RUN : JOG, !attack);
}

/** The man he marks, defending: the most dangerous opponent without the ball whom no closer
 * team-mate has (the back takes the deepest only near his goal). */
function markOf(s: MatchState, p: Player): Player | null {
  const b = s.ball, own = -dirOf(p.team) * HALF_L;
  const chaser = chaserOf(s, p.team);
  const threats = s.players
    .filter((o) => o.team !== p.team && !o.gk && o.i !== b.owner)
    .sort((a, c) => dist(a.x, a.z, own, 0) - dist(c.x, c.z, own, 0));
  const ours = s.players.filter((m) => m.team === p.team && !m.gk && m.i !== chaser && !m.human).sort((a, c) => a.slot - c.slot);
  const taken = new Set<number>();
  for (const m of ours) {
    let pick: Player | null = null;
    for (const o of threats) {
      if (taken.has(o.i)) continue;
      if (m.slot === 1 && dist(o.x, o.z, own, 0) > 12) break;
      pick = o; break;
    }
    if (pick) taken.add(pick.i);
    if (m.i === p.i) return pick;
  }
  return null;
}

/** The AI on the ball: shoot, pass or run with it. */
function onBall(s: MatchState, p: Player) {
  const b = s.ball, d = dirOf(p.team), skill = s.skill[p.team];
  const gx = d * HALF_L, toGoal = dist(p.x, p.z, gx, 0);
  let press = 9;
  for (const o of s.players) if (o.team !== p.team) press = Math.min(press, dist(o.x, o.z, p.x, p.z));
  p.think -= 1;
  const ready = p.think <= 0 && toBall(p, b) < REACH + 0.1 && b.y < REACH_Y;
  if (ready) {
    p.think = 4 + Math.floor((1 - skill) * 8);
    // A shot: close in, or a sight of goal.
    const angle = Math.abs(p.z) / Math.max(1, Math.abs(gx - p.x));
    if (toGoal < 15.5 && angle < 1.4 && (p.x - gx) * -d > 0.5) {
      const want = toGoal < 7 ? 0.95 : toGoal < 10 ? 0.55 : toGoal < 13 ? 0.28 : 0.12;
      if (rnd(s) < want + (press < 1.6 ? 0.25 : 0)) {
        const k = s.players.find((q) => q.gk && q.team !== p.team)!;
        const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
        const err = 0.07 - skill * 0.05 + (press < 1.5 ? 0.02 : 0);
        if (s.power[p.team] >= 1 && p.breed === BREED_BEAR) { if (dropFridge(s, p)) return; }
        else if (s.power[p.team] >= 1 && p.breed === BREED_NINJA && toGoal > 6) { if (throwChain(s, p)) return; }
        else if (s.power[p.team] >= 1 && toGoal > 6 && rnd(s) < 0.7) { startKick(s, p, superAt(s, p)); return; }
        startKick(s, p, shotAt(s, p, side * (GOAL_HALF - 0.55), 18 + rnd(s) * 6, 0.35 + rnd(s) * 1.1, err));
        return;
      }
    }
    // Out wide near their goal with a man in the box: a cross.
    if (Math.abs(p.z) > 4 && (gx - p.x) * d < 12) {
      let m: Player | null = null;
      for (const q of s.players) {
        if (q.team !== p.team || q.gk || q.i === p.i) continue;
        if (dist(q.x, q.z, gx, 0) < 10 && Math.abs(q.z) < 4 && (!m || openness(s, q) > openness(s, m))) m = q;
      }
      if (m && rnd(s) < 0.8) { startKick(s, p, crossTo(s, p, m, rnd(s) < 0.75)); return; }
    }
    // A pass: the freest man worth giving it to.
    let best: Player | null = null, top = -Infinity, lob = false;
    for (const m of s.players) {
      if (m.team !== p.team || m.i === p.i || m.gk) continue;
      const md = dist(p.x, p.z, m.x, m.z);
      if (md < 3 || md > 22) continue;
      let lane = 9;
      for (const o of s.players) if (o.team !== p.team) lane = Math.min(lane, segDist(b.x, b.z, m.x, m.z, o.x, o.z));
      const blocked = lane < 1.1;
      const v = (m.x - p.x) * d * 0.22 + Math.min(openness(s, m), 5) * 0.55 - (blocked ? 2.5 : 0) - md * 0.03 + (m.human ? 0.3 : 0);
      if (v > top) { top = v; best = m; lob = blocked && md > 7; }
    }
    const pressed = press < 2.2;
    // Hemmed in and stopped: no standing over it — anything that moves it on will do.
    const stuck = pressed && len(p.vx, p.vz) < 1.5;
    if (best && (pressed ? top > (stuck ? -3 : -0.5) : top > 1.9 && rnd(s) < 0.5)) {
      startKick(s, p, passTo(s, p, best, lob));
      return;
    }
    if (stuck && p.tackleCool === 0 && rnd(s) < 0.6) {
      let near: Player | null = null;
      for (const o of s.players) if (o.team !== p.team && (!near || dist(o.x, o.z, p.x, p.z) < dist(near.x, near.z, p.x, p.z))) near = o;
      if (near) { startFeint(s, p, p.hx * (near.z - p.z) - p.hz * (near.x - p.x) > 0 ? -1 : 1); return; }
    }
    if (stuck) {
      startKick(s, p, { kind: Kick.Clear, tx: d * 8, tz: rndN(s) * 6, speed: 0, vy: 0, to: -1 });
      return;
    }
    // Deep in his own half and hounded: away it goes.
    if (pressed && (p.x - -d * HALF_L) * d < 7) {
      startKick(s, p, { kind: Kick.Clear, tx: d * 6, tz: rndN(s) * 6, speed: 0, vy: 0, to: -1 });
      return;
    }
  }
  // A man square in front of him: a trick round him, now and then.
  if (p.tackleCool === 0 && toBall(p, b) < REACH + 0.1) {
    for (const o of s.players) {
      if (o.team === p.team || o.gk || o.act !== Act.None) continue;
      const ox = o.x - p.x, oz = o.z - p.z, od = len(ox, oz);
      if (od < 2.1 && od > 0.6 && (ox * p.hx + oz * p.hz) / od > 0.45 && rnd(s) < 0.02 + skill * 0.03) {
        startFeint(s, p, p.hx * oz - p.hz * ox > 0 ? -1 : 1);
        return;
      }
    }
  }
  // Running with it: at goal, round whoever's in the way.
  let tx = gx - d * 2, tz = clamp(p.z * 0.6, -3, 3);
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const ox = o.x - p.x, oz = o.z - p.z, od = len(ox, oz);
    const ahead = (ox * (tx - p.x) + oz * (tz - p.z)) / (od * (dist(p.x, p.z, tx, tz) || 1) || 1);
    if (od < 3.5 && ahead > 0.3) {
      // Round him: to the side he isn't.
      const sideways = -ox * (tz - p.z) + oz * (tx - p.x) > 0 ? -1 : 1;
      tx = p.x + (tx - p.x) * 0.4 - oz * sideways * 1.2;
      tz = p.z + (tz - p.z) * 0.4 + ox * sideways * 1.2;
    }
  }
  // Always somewhere a few strides off: a target at his feet would stop him over the ball.
  const ex = tx - p.x, ez = tz - p.z, el = len(ex, ez) || 1;
  if (el < 3) { tx = p.x + (ex / el) * 3; tz = p.z + (ez / el) * 3; }
  // Collect it first if it ran off sideways.
  const pace = press > 3 ? DRIBBLE : DRIBBLE - 0.8;
  const bx = b.x - p.x, bz = b.z - p.z, bl = len(bx, bz) || 1;
  const off = (bx * p.hx + bz * p.hz) / bl;
  // Straight at the ball while it's off his feet: aiming by his facing made him turn to it, then to
  // the goal behind him, then back again — and stand there swaying over a ball a stride away.
  if (bl > 0.9 || (off < 0.3 && bl > 0.5)) { runTo(s, p, b.x - (bx / bl) * FOOT, b.z - (bz / bl) * FOOT, pace); return; }
  runTo(s, p, clamp(tx, -HALF_L + 1, HALF_L - 1), clamp(tz, -HALF_W + 1, HALF_W - 1), pace);
}

// --- the human ------------------------------------------------------------------------------------

function humanSwitch(s: MatchState, input: Input, me: Player) {
  const b = s.ball;
  const team = me.team;
  const ours = (b.owner >= 0 && s.players[b.owner].team === team) || (b.held >= 0 && s.players[b.held].team === team);
  const pick = () => {
    let best = me.i, top = Infinity;
    for (const p of s.players) {
      if (p.team !== team || p.gk) continue;
      const t = arrival(s, p) + (p.i === me.i ? -0.25 : 0);
      if (t < top) { top = t; best = p.i; }
    }
    return best;
  };
  if (input.press?.k === "switch") {
    let best = -1, top = Infinity;
    for (const p of s.players) {
      if (p.team !== team || p.gk || p.i === me.i) continue;
      const d = dist(p.x, p.z, b.x, b.z);
      if (d < top) { top = d; best = p.i; }
    }
    if (best >= 0) setUser(s, best);
    return;
  }
  // A pass to one of ours: he takes the man it's for.
  if (b.to >= 0 && s.players[b.to].team === team && !s.players[b.to].gk && b.to !== me.i) { setUser(s, b.to); return; }
  if (!ours && b.owner !== me.i && s.tick % 12 === 0 && me.act === Act.None) {
    const p = pick();
    if (p !== me.i) setUser(s, p);
  }
}

/** A press waiting for the ball: struck as soon as it's there (in the air, or at his feet). */
function queued(s: MatchState, p: Player, aimX: number, aimZ: number, sl = 0, uz = 0): boolean {
  const b = s.ball;
  p.queue -= 1;
  if (b.owner >= 0 || b.held >= 0) { p.queue = 0; return false; }
  const toGoal = dist(p.x, p.z, dirOf(p.team) * HALF_L, 0);
  const a = airPlan(s, p, !p.queuePass && toGoal < 12);
  if (a && airReady(a)) { p.queue = 0; startAir(s, p, a, airKick(s, p, a, 0.04, p.queuePass, [aimX, aimZ])); return true; }
  if (toBall(p, b) < REACH + 0.35 && b.y < REACH_Y + 0.2) {
    p.queue = 0;
    if (p.queuePass) {
      const m = aimedMate(s, p, aimX, aimZ);
      if (m) { startKick(s, p, passTo(s, p, m, dist(p.x, p.z, m.x, m.z) > 16)); return true; }
      return false;
    }
    startKick(s, p, firstTimeShot(s, p, p.queuePower, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
    return true;
  }
  return false;
}

/** A shot at goal: aimed across with the stick (±1), else the corner the keeper isn't in. */
function firstTimeShot(s: MatchState, p: Player, power: number, aimSide: number): PlannedKick {
  const k = s.players.find((q) => q.gk && q.team !== p.team)!;
  const aim = aimSide || (k.z > 0 ? -1 : 1);
  const pw = clamp(power, 0, 1);
  return shotAt(s, p, aim * (GOAL_HALF - 0.6), 17 + pw * 9, 0.3 + pw * 1.3, 0.03 + pw * pw * 0.05);
}

/** Is the ball this side's to play: at one of theirs' feet or hands, or on its way from one of
 * them (a pass, a shot, a cross) and theirs to reach first. The buttons work for attack then. */
export function attacking(s: MatchState, team: 0 | 1): boolean {
  const b = s.ball;
  if (s.phase === Phase.Kickoff) return s.kickoffTeam === team;
  if (b.held >= 0) return s.players[b.held].team === team;
  if (b.owner >= 0) return s.players[b.owner].team === team;
  if (b.to >= 0) return s.players[b.to].team === team;
  return b.lastTeam === team && b.since < 90 && bestArrival(s, team) <= bestArrival(s, team === 0 ? 1 : 0);
}

function human(s: MatchState, p: Player, input: Input) {
  const b = s.ball;
  if (p.scissor > 0 && scissorStep(s, p)) return;
  const sl = len(input.mx, input.mz);
  const ux = sl > 0.05 ? input.mx / Math.max(1, sl) : 0, uz = sl > 0.05 ? input.mz / Math.max(1, sl) : 0;
  const onIt = b.owner === p.i;
  p.sprint = input.sprint;
  const top = onIt ? (input.sprint ? DRIBBLE_SPRINT : DRIBBLE) : input.sprint ? SPRINT : RUN;
  const press = input.press;
  const aimX = sl > 0.2 ? ux : p.hx, aimZ = sl > 0.2 ? uz : p.hz;
  if (press?.k === "punch") { if (!onIt) startPunch(s, p); return; }
  if (press?.k === "tomato") { throwTomato(s, p); return; }
  if (press?.k === "snowball") { throwTomato(s, p, true); return; }
  if (press?.k === "boot") { if (!onIt) startRoundhouse(s, p); return; }
  // A strike pressed for a ball still on its way (in the air, or rolling to him): it waits a
  // moment for the ball and goes first time — a volley, a one-touch shot or pass.
  const coming = b.owner < 0 && b.held < 0 && (b.to === p.i || b.lastTeam === p.team || toBall(p, b) < 4);
  if (press && (press.k === "shot" || press.k === "pass" || press.k === "super") && !onIt && coming
    && (b.y > REACH_Y || b.vy > 1.5 || toBall(p, b) >= REACH + 0.35)) {
    p.queue = 36; p.queuePass = press.k === "pass"; p.queuePower = press.k === "shot" ? press.power : 0.6;
  }
  if (p.queue > 0 && queued(s, p, aimX, aimZ, sl, uz)) return;
  // «Прессинг»: at the ball (or its man) by himself, a poke when he's there.
  const theirs = b.held < 0 && (b.owner < 0 || s.players[b.owner].team !== p.team);
  if (input.chase && !onIt && theirs && !press) {
    if (p.tackleCool === 0 && b.owner >= 0 && toBall(p, b) < TACKLE_FROM - 0.4) { startTackle(s, p); return; }
    const lead = b.owner >= 0 ? 0.15 : 0.3;
    runTo(s, p, b.x + b.vx * lead, b.z + b.vz * lead, input.sprint || toBall(p, b) > 4 ? SPRINT : RUN);
    return;
  }
  if (press) {
    const near = toBall(p, b) < REACH + 0.35 && b.y < REACH_Y + 0.2 && b.held < 0;
    if (press.k === "feint" && onIt && p.tackleCool === 0) {
      // To the side the stick says (across his run), else away from the nearest man.
      let side = 0;
      if (sl > 0.3) side = p.hx * uz - p.hz * ux > 0 ? 1 : -1;
      else {
        let near2 = 99;
        for (const o of s.players) {
          if (o.team === p.team) continue;
          const od = dist(o.x, o.z, p.x, p.z);
          if (od < near2) { near2 = od; side = p.hx * (o.z - p.z) - p.hz * (o.x - p.x) > 0 ? -1 : 1; }
        }
      }
      startFeint(s, p, side || 1);
      return;
    }
    if (press.k === "super" && p.breed === BREED_BEAR && s.power[p.team] >= 1) { dropFridge(s, p); return; }
    // The ninja's chain: on the ball at their keeper, without it at the man on it.
    if (press.k === "super" && p.breed === BREED_NINJA && s.power[p.team] >= 1) { throwChain(s, p); return; }
    if (press.k === "super" && (onIt || near) && s.power[p.team] >= 1) { startKick(s, p, superAt(s, p)); return; }
    if (press.k === "tackle" && !onIt && p.tackleCool === 0) {
      // Close: a poke at it; further (up to a slide away): feet first.
      if (toBall(p, b) < TACKLE_FROM) { startTackle(s, p); return; }
      if (toBall(p, b) < SLIDE_TO + 0.4 && b.held < 0) { startSlide(s, p); return; }
    }
    if ((press.k === "pass" || press.k === "shot") && (onIt || near)) {
      if (press.k === "pass") {
        const m = aimedMate(s, p, aimX, aimZ);
        if (m && press.loft) {
          // Lofted: to a man near their goal a cross at his head, else a lob over the top.
          const inBoxNow = dist(m.x, m.z, dirOf(p.team) * HALF_L, 0) < 11;
          startKick(s, p, inBoxNow ? crossTo(s, p, m, true) : passTo(s, p, m, true));
          return;
        }
        if (m) { startKick(s, p, passTo(s, p, m, dist(p.x, p.z, m.x, m.z) > 16)); return; }
      } else {
        startKick(s, p, firstTimeShot(s, p, press.power, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
        return;
      }
    }
  }
  // Running at a loose ball: onto its line, so he meets it instead of running past.
  let mx = ux, mz = uz;
  if (!onIt && b.owner < 0 && b.held < 0 && sl > 0.2 && toBall(p, b) < 4) {
    const [bx, bz] = ballAfter(b, arrival(s, p));
    const dx = bx - p.x, dz = bz - p.z, dl = len(dx, dz);
    if (dl > 0.05 && (dx * ux + dz * uz) / dl > 0.55) { mx = dx / dl; mz = dz / dl; }
  }
  moveBody(s, p, mx * top * Math.min(1, sl), mz * top * Math.min(1, sl), false);
}

/** The team-mate a pass this way would go to. */
export function aimedMate(s: MatchState, p: Player, ux: number, uz: number): Player | null {
  let best: Player | null = null, top = -Infinity;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.gk) continue;
    const dx = m.x - p.x, dz = m.z - p.z, d = len(dx, dz) || 1;
    const cos = (dx * ux + dz * uz) / d;
    const v = cos * 3 - d * 0.06;
    if (v > top) { top = v; best = m; }
  }
  return best;
}

