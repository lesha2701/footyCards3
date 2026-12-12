/**
 * «Beach Soccer»'s match: the players, how they move and play the ball, the
 * keepers, the set pieces, the shoot-out and the AI. See core.ts for the world
 * and the ball. Grown from «Хрюкбол»'s (lib/pigball/sim.ts).
 *
 * How the ball is played (nothing glued):
 * - a man may play the ball when it is within REACH of the spot just in front
 *   of him and low enough;
 * - the first man to get to a loose or passed ball takes it with a first touch;
 * - on the ball he dribbles by touches (the sand keeps them short);
 * - he may flick it up off the sand («Подброс») and keep it up (a juggle), then
 *   strike it in the air: on the volley, with scissors, or over his head;
 * - a kick is wound up for a few ticks and struck from wherever the ball really is then;
 * - a defender takes it off him with a tackle or a slide; from behind, or the man
 *   and not the ball, it's a foul: a free kick with no wall, in the box a penalty.
 */
import {
  Act, BALL_R, BOX_D, BOX_HALF, GOAL_H, GOAL_HALF, GRAVITY, HALF_L, HALF_W, HZ, How, Kick, PERIODS, PEN_SPOT, PLAYERS, Phase, ROLL_DECEL, SHOOTOUT_KICKS, SIDE, TICK, Trick,
  clamp, dirOf, dist, goalLine, len, periodLength, rnd, rndN, rollSpeed, rollTime, segDist, stepBall,
  type Ball, type MatchState, type PlannedKick, type Player, type SetKind, type Setup,
} from "./core";

/** The human's buttons. */
export type Press =
  /** A pass to the man the stick points at; lofted: a cross (to a head in the box) or a lob. */
  | { k: "pass"; loft?: boolean }
  | { k: "shot"; power: number }
  | { k: "tackle" }
  | { k: "switch" }
  /** A trick on the ball (round the man in front, or over him). */
  | { k: "feint" }
  /** The ball flicked up off the sand (on it), or kept up (a juggle, a dropping ball of his). */
  | { k: "lift" }
  /** Our keeper, ball in hands: throw it to this man (tapped on screen). */
  | { k: "throw"; to: number }
  /** A penalty / direct free kick of ours, swiped: where it crosses the goal line (z across, y up) and how hard. */
  | { k: "aim"; z: number; y: number; power: number }
  /** Our keeper's guess at a penalty / direct free kick against us (a swipe): where across and how high. */
  | { k: "dive"; z: number; y: number };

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
const REACH = 0.42;
const REACH_LOOSE = 0.5;
const REACH_Y = 0.6;
/** A keeper's hands reach this far, this high. */
const HANDS = 0.95;
const HANDS_Y = 2.0;
/** Paces (m/s): on sand, slower than on grass — the game is calmer. */
const JOG = 3.9;
const RUN = 5.0;
const SPRINT = 6.0;
const DRIBBLE = 4.2;
const DRIBBLE_SPRINT = 5.0;
const STAGGER_PACE = 1.1;
const GK_PACE = 4.0;
/** How fast he changes pace (m/s²): the sand gives under his feet. */
const ACCEL = 11;
const DECEL = 18;
const TURN = 0.28;
/** The dribble's touches. */
const TOUCH_AT = 0.3;
const TOUCH_PUSH = 0.7;
const TOUCH_COOL = 8;
/** The human's own close control. */
const CLOSE_AT = 0.38;
const CLOSE_PULL = 0.35;
/** A first touch: he kills a ball up to this pace (relative to his own); a harder one comes off him. */
const CONTROL_MAX = 17;
/** Wind-ups (ticks). */
const WIND_PASS = 8;
const WIND_SHOT = 11;
const WIND_LOB = 10;
/** A tackle. */
const TACKLE_LEN = 18;
const TACKLE_HIT = 8;
const TACKLE_FROM = 1.5;
const STAGGER_TICKS = 20;
/** A slide. */
const SLIDE_FROM = 1.6;
const SLIDE_TO = 3.2;
const SLIDE_PACE = 6.0;
const SLIDE_GLIDE = 26;
const SLIDE_LEN = 56;
const SLIDE_REACH = 0.75;
const SLIDE_DOWN = 34;
/** A keeper with the ball in his hands lets go of it after this long. */
const HOLD_TICKS = 55;
const HOLD_HUMAN = 150;
/** In the air: the heights a header, a volley, a bicycle meet it at; how far from his middle. */
const HEAD_LO = 1.25;
const HEAD_HI = 2.35;
const VOLLEY_LO = 0.45;
const VOLLEY_HI = 1.25;
const BIKE_LO = 1.05;
const BIKE_HI = 2.0;
const AIR_REACH = 0.7;
/** A volley met this high is struck side-on, a scissor kick. */
const SCISSORS_Y = 1.05;
const WIND_HEAD = 12;
const WIND_VOLLEY = 12;
const WIND_BIKE = 22;
const WIND_CROSS = 11;
/** A bicycle leaves him on the sand this long after the contact. */
const BIKE_DOWN = 44;
/** A dropping ball up to this high he takes on his chest (or thigh). */
const TRAP_Y = 1.45;
/** Below this (and above his feet) he takes it on the foot and keeps it up instead. */
const CHEST_Y = 1.1;
/** A trick. */
const FEINT_LEN = 34;
const FEINT_PACE = 3.6;
const FEINT_AT = 12;
const FEINT_BEAT = 22;
const RAINBOW_AT = 8;
const RAINBOW_VY = 6;
const RAINBOW_V = 4.4;
/** «Подброс»: the flick's length and its tick, the ball's rise and how much of his run it keeps. */
const LIFT_LEN = 14;
export const LIFT_AT = 6;
const LIFT_VY = 5.6;
/** A juggle: the ball kept up off his foot (knee); reachable at these heights, dropping. */
const JUGGLE_VY = 4.4;
const JUGGLE_LO = 0.25;
const JUGGLE_HI = 1.3;
const JUGGLE_LEN = 10;
/** The AI under the ball it lifted: waits this long at most. */
const UNDER_WAIT = 80;
/** A back-heel. */
const HEEL_BEHIND = -0.5;
const HEEL_RANGE = 9;
const WIND_HEEL = 6;
/** A diving header. */
const FISH_LO = 0.45;
const FISH_HI = 0.95;
const FISH_DOWN = 36;
const FISH_FROM = 1.1;
/** The shoulder off a failed tackle. */
const BARGE_CHANCE = 0.55;
const BARGE_DOWN = 40;
const BARGE_PACE = 1.9;
/** A foul: a tackle from behind is one this often; a slide that takes the man and not the ball, this often. */
const FOUL_BEHIND = 0.4;
const FOUL_SLIDE = 0.7;
/** A free kick within this of the goal is shot at it. */
const DIRECT_FROM = 17;
/** Pauses (ticks): the kick-off, a goal, a set piece being set, between the periods; the human
 * taker has this long to take it before the computer does. */
const KICKOFF_WAIT = 75;
const GOAL_PAUSE = 190;
const SET_WAIT = 50;
/** A kick at our goal waits this long (ticks) for the human's guess where to dive. */
const GUESS_WAIT = 300;
const BREAK_PAUSE = 160;
const SET_TIMEOUT = 480;
/** Opponents stand this far off the ball at a kick-in or a corner. */
const SET_DIST = 4;
/** The shoot-out: a kick is over this long after it's struck at most; the pause after it. */
const PEN_LIVE = 110;
const PEN_PAUSE = 80;

// --- the match ------------------------------------------------------------------------------------

export function createMatch(setup: Setup, human: boolean): MatchState {
  const players: Player[] = [];
  for (let i = 0; i < PLAYERS; i++) {
    const team = (i < SIDE ? 0 : 1) as 0 | 1, slot = i % SIDE;
    players.push({
      i, team, slot, gk: slot === 0, x: 0, z: 0, vx: 0, vz: 0, hx: dirOf(team), hz: 0,
      act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, tackleCool: 0, diveSide: 0, diveGood: false, aimedDive: false, diveTo: 0, guess: false, guessZ: 0, guessY: 0, slid: false, feintSide: 0, trick: Trick.Stepover,
      queue: 0, queuePass: false, queuePower: 0, under: 0, overhead: false, juggles: 0, think: 0, human: false, sprint: false,
    });
  }
  const level = clamp(setup.level, 0, 2);
  const s: MatchState = {
    tick: 0, clock: 0, period: 1, phase: Phase.Kickoff, phaseT: 0, golden: false, kickoffTeam: 0, scored: -1,
    players,
    ball: { x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, last: -1, lastTeam: -1, since: 0, held: -1, to: -1, kind: Kick.Pass, how: 0, out: 0 },
    teams: [
      { name: setup.home, goals: 0, shots: 0, onTarget: 0, passes: 0, tackles: 0, saves: 0, possTicks: 0, fouls: 0, juggles: 0 },
      { name: setup.away, goals: 0, shots: 0, onTarget: 0, passes: 0, tackles: 0, saves: 0, possTicks: 0, fouls: 0, juggles: 0 },
    ],
    user: human ? 3 : -1,
    skill: setup.skill ? [clamp(setup.skill[0], 0.3, 0.95), clamp(setup.skill[1], 0.3, 0.95)] : [0.72, [0.48, 0.64, 0.8][level]],
    set: null, shootout: null,
    rng: setup.seed | 0,
    ev: [],
  };
  kickoff(s, 0);
  return s;
}

/** Where each slot stands at the kick-off, attacking +x (the back, the wingers, the pivot). */
const KICKOFF_AT: readonly [number, number][] = [[-HALF_L + 0.8, 0], [-10, 0], [-5, -6.5], [-3.6, 0], [-5, 6.5]];

/** Everyone to his own half, the ball on the spot, `team` to kick off. */
function kickoff(s: MatchState, team: 0 | 1) {
  s.kickoffTeam = team;
  s.phase = Phase.Kickoff;
  s.phaseT = 0;
  s.set = null;
  const b = s.ball;
  Object.assign(b, { x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, last: -1, lastTeam: -1, since: 0, held: -1, to: -1, how: 0, out: 0 });
  for (const p of s.players) {
    const d = dirOf(p.team);
    const at = KICKOFF_AT[p.slot];
    let x = at[0] * d, z = at[1] * d;
    if (p.team === team && p.slot === 3) { x = -0.45 * d; z = 0; }
    else if (p.team === team && p.slot === 2) { x = -2.2 * d; z = -3 * d; }
    reset(p, x, z);
  }
  if (s.user >= 0) setUser(s, team === 0 ? 3 : 2);
  s.ev.push({ t: "kickoff", period: s.period });
}

function reset(p: Player, x: number, z: number) {
  const d = dirOf(p.team);
  Object.assign(p, { x, z, vx: 0, vz: 0, hx: d, hz: 0, act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, tackleCool: 0, think: 10, sprint: false, queue: 0, under: 0, juggles: 0 });
}

function setUser(s: MatchState, i: number) {
  const p = s.players[i];
  if (p.team !== 0) return;
  if (s.user >= 0) s.players[s.user].human = false;
  s.user = i;
  p.human = true;
}

/** One tick of the match. */
export function stepMatch(s: MatchState, input: Input | null) {
  s.ev = [];
  s.tick += 1;
  s.phaseT += 1;
  const b = s.ball;
  if (input?.press?.k === "dive") {
    const k = guessingKeeper(s);
    if (k && !k.guess) {
      k.guess = true; k.guessZ = clamp(input.press.z, -GOAL_HALF - 0.5, GOAL_HALF + 0.5); k.guessY = clamp(input.press.y, 0, GOAL_H + 0.3);
    }
    input = { ...input, press: null };
  }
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
      idle(s);
      stepBall(s);
      return;
    case Phase.Break:
      if (s.phaseT >= BREAK_PAUSE) {
        // Level after the third: extra time, a golden goal.
        if (s.period >= PERIODS) s.golden = true;
        s.period += 1;
        s.clock = 0;
        if (s.golden) s.ev.push({ t: "extra" });
        kickoff(s, (s.period % 2 === 0 ? 1 : 0) as 0 | 1);
        return;
      }
      idle(s);
      // The whistle went with the ball in the air: it drops where it is once over a line.
      if (b.held < 0 && b.owner < 0 && b.out === 0) stepBall(s);
      return;
    case Phase.Set:
      if (s.phaseT === 1) s.ev.push({ t: "whistle", n: 1 });
      if (s.phaseT < SET_WAIT || awaitingGuess(s)) { standSet(s); return; }
      s.phase = Phase.Play;
      s.phaseT = 0;
      break;
    case Phase.Shootout:
      shootoutStep(s, input);
      return;
    case Phase.FullTime:
      idle(s);
      if (b.held < 0) stepBall(s);
      return;
  }
  // Play.
  s.clock += TICK;
  if (s.clock >= periodLength(s)) {
    if (s.golden) { startShootout(s); return; }
    const level = s.teams[0].goals === s.teams[1].goals;
    if (s.period < PERIODS || level) {
      s.phase = Phase.Break; s.phaseT = 0; s.set = null;
      b.owner = -1; b.to = -1;
      for (const p of s.players) { p.act = Act.None; p.kick = null; p.queue = 0; p.under = 0; }
      s.ev.push({ t: "whistle", n: 2 }, { t: "break", period: s.period });
      return;
    }
    fullTime(s);
    return;
  }

  // Our keeper with it in his hands: the human's tap (or a button) says where it goes.
  let inp = input;
  if (inp?.press && b.held >= 0 && s.players[b.held].team === 0 && s.user >= 0 && keeperPress(s, s.players[b.held], inp)) inp = { ...inp, press: null };
  if (s.user >= 0 && inp) humanSwitch(s, inp, s.players[s.user]);
  if (s.user >= 0) s.players[s.user].human = inp !== null;
  for (const p of s.players) {
    if (p.touchCool > 0) p.touchCool -= 1;
    if (p.tackleCool > 0) p.tackleCool -= 1;
  }
  const set = s.set;
  const u = s.user;
  const receiving = inp !== null && u >= 0 && b.to === u && b.owner < 0 && b.held < 0 && !inp.press;
  const takes = set !== null && set.taker === u;
  const idleUser = inp !== null && u >= 0 && !takes && (receiving || (len(inp.mx, inp.mz) < 0.2 && !inp.press && !inp.chase && b.owner !== u && s.players[u].queue === 0 && s.players[u].under === 0));
  const chasers: [number, number] = [chaserOf(s, 0, idleUser), chaserOf(s, 1)];
  for (const p of s.players) {
    if (p.act !== Act.None) { stepAct(s, p); continue; }
    // A free kick or a penalty: nobody moves but the taker and their keeper till it's taken.
    if (set && set.direct && p.i !== set.taker && !(p.gk && p.team !== set.team)) { moveBody(s, p, 0, 0, false); faceBall(s, p); continue; }
    // The human taker left it too long: the computer takes it for him.
    const late = set !== null && set.taker === p.i && s.phaseT > SET_TIMEOUT;
    if (p.human && inp && !late && p.queue > 0 && idleUser && queued(s, p, inp.mx || p.hx, inp.mz || p.hz)) continue;
    if (p.human && inp && !late && !idleUser) human(s, p, inp);
    else if (p.gk) keeper(s, p);
    else outfield(s, p, chasers[p.team] === p.i);
  }
  collide(s);
  if (set) keepOff(s, set);
  playBall(s);
  if (b.owner >= 0 && b.held < 0) closeControl(s, s.players[b.owner]);
  if (b.held >= 0) {
    const k = s.players[b.held];
    b.x = k.x + k.hx * 0.3; b.y = 1.05; b.z = k.z + k.hz * 0.3; b.vx = 0; b.vy = 0; b.vz = 0;
  } else stepBall(s);
  if (b.owner >= 0) s.teams[s.players[b.owner].team].possTicks += 1;
  else if (b.held >= 0) s.teams[s.players[b.held].team].possTicks += 1;
  const g = goalLine(b);
  if (g !== 0) { scoreGoal(s, g > 0 ? 0 : 1); return; }
  if (b.out) outOfPlay(s);
}

function fullTime(s: MatchState) {
  s.phase = Phase.FullTime;
  s.phaseT = 0;
  s.set = null;
  s.ev.push({ t: "whistle", n: 3 }, { t: "end" });
}

/** Nobody plays: everyone stops where he is. */
function idle(s: MatchState) {
  for (const p of s.players) {
    if (p.act === Act.Celebrate || p.act === Act.Stagger || p.act === Act.Dive) { p.actT += 1; if (p.actT >= p.actLen && p.act !== Act.Celebrate) p.act = Act.None; }
    moveBody(s, p, 0, 0, false);
  }
  collide(s);
}

function scoreGoal(s: MatchState, team: 0 | 1) {
  const b = s.ball;
  s.teams[team].goals += 1;
  s.scored = team;
  const p = b.lastTeam === team ? b.last : -1;
  s.ev.push({ t: "goal", team, p, golden: s.golden, kind: b.kind, how: b.how });
  s.phase = Phase.Goal;
  s.phaseT = 0;
  s.set = null;
  b.owner = -1; b.held = -1; b.to = -1;
  for (const q of s.players) {
    q.act = q.team === team && !q.gk ? Act.Celebrate : Act.None;
    q.actT = 0; q.actLen = GOAL_PAUSE; q.kick = null; q.queue = 0; q.under = 0;
  }
}

/** Before the kick-off: everyone stands, facing up the pitch. */
function settle(s: MatchState) {
  for (const p of s.players) { p.vx = 0; p.vz = 0; p.hx = dirOf(p.team); p.hz = 0; }
}

function faceBall(s: MatchState, p: Player) {
  const bx = s.ball.x - p.x, bz = s.ball.z - p.z, bl = len(bx, bz);
  if (bl > 0.5) face(p, bx / bl, bz / bl, 0.1);
}

// --- set pieces -------------------------------------------------------------------------------------

/** The ball went out: a kick-in to the other side, a corner, or their keeper's ball. */
function outOfPlay(s: MatchState) {
  const b = s.ball;
  const last = b.lastTeam < 0 ? 0 : (b.lastTeam as 0 | 1);
  if (b.out === 1) {
    const side = b.z > 0 ? 1 : -1;
    startSet(s, "kickin", (1 - last) as 0 | 1, clamp(b.x, -HALF_L + 0.6, HALF_L - 0.6), side * HALF_W);
    return;
  }
  // Over a goal line: the end's own side put it there — a corner; else their keeper throws it out.
  const end = b.x > 0 ? 1 : -1;
  const defending = (end > 0 ? 1 : 0) as 0 | 1;
  if (last === defending) {
    startSet(s, "corner", (1 - defending) as 0 | 1, end * HALF_L, (b.z > 0 ? 1 : -1) * HALF_W);
    return;
  }
  const k = s.players.find((q) => q.gk && q.team === defending)!;
  b.out = 0;
  b.vx = 0; b.vy = 0; b.vz = 0;
  k.x = end * (HALF_L - 1); k.z = 0;
  catchBall(s, k, true);
  s.ev.push({ t: "whistle", n: 1 });
}

/** A set piece: the ball on its spot, the taker on it, the rest where the rules put them. */
function startSet(s: MatchState, kind: SetKind, team: 0 | 1, x: number, z: number, taker = -1) {
  const b = s.ball, d = dirOf(team), gx = d * HALF_L;
  const direct = kind === "penalty" || (kind === "free" && dist(x, z, gx, 0) < DIRECT_FROM);
  if (taker < 0) {
    let top = Infinity;
    for (const p of s.players) {
      if (p.team !== team || p.gk) continue;
      const t = dist(p.x, p.z, x, z);
      if (t < top) { top = t; taker = p.i; }
    }
  }
  const tk = s.players[taker];
  // Facing where it goes: at goal, or into the pitch and forward.
  let fx = gx - x, fz = -z;
  if (kind === "kickin") { fx = d * 5; fz = -Math.sign(z) * 6; }
  if (kind === "corner") { fx = gx - d * 5 - x; fz = -z; }
  const fl = len(fx, fz) || 1;
  fx /= fl; fz /= fl;
  s.set = { kind, team, x, z, taker, direct };
  for (const p of s.players) p.guess = false;
  Object.assign(b, { x, y: BALL_R, z, vx: 0, vy: 0, vz: 0, owner: taker, held: -1, to: -1, out: 0, since: 0, last: taker, lastTeam: team });
  for (const p of s.players) { p.act = Act.None; p.kick = null; p.queue = 0; p.under = 0; p.juggles = 0; p.vx = 0; p.vz = 0; }
  tk.x = x - fx * CLOSE_AT; tk.z = z - fz * CLOSE_AT; tk.hx = fx; tk.hz = fz;
  if (direct) {
    // No wall: everyone but the taker and their keeper behind the ball, out of the way.
    for (const p of s.players) {
      if (p.i === taker) continue;
      if (p.gk && p.team !== team) { p.x = -dirOf(p.team) * (HALF_L - 0.6); p.z = 0; continue; }
      if (p.gk) continue;
      const behind = (p.x - x) * d;
      if (behind > -2.5) p.x = clamp(x - d * (3 + p.slot * 0.9 + (p.team === team ? 0 : 1.5)), -HALF_L + 1, HALF_L - 1);
      if (Math.abs(p.z - z) < 2) p.z = clamp(z + (p.slot % 2 ? 2.5 : -2.5) + (p.team ? 0.6 : -0.6), -HALF_W + 0.6, HALF_W - 0.6);
    }
  }
  keepOff(s, s.set);
  if (team === 0 && s.user >= 0) setUser(s, taker);
  s.phase = Phase.Set;
  s.phaseT = 0;
  s.ev.push({ t: "set", kind, team });
}

/** While the set is set: still, facing the ball (the taker the way he'll kick). */
function standSet(s: MatchState) {
  for (const p of s.players) {
    p.vx = 0; p.vz = 0;
    if (s.set && p.i !== s.set.taker) faceBall(s, p);
  }
}

/** The other side stands off the ball till it's taken. */
function keepOff(s: MatchState, set: { team: 0 | 1; x: number; z: number; taker: number }) {
  for (const p of s.players) {
    if (p.team === set.team || p.gk) continue;
    const dx = p.x - set.x, dz = p.z - set.z, d = len(dx, dz);
    if (d >= SET_DIST) continue;
    const ux = d > 0.01 ? dx / d : -dirOf(set.team), uz = d > 0.01 ? dz / d : 0;
    p.x = clamp(set.x + ux * SET_DIST, -HALF_L + 0.4, HALF_L - 0.4);
    p.z = clamp(set.z + uz * SET_DIST, -HALF_W + 0.4, HALF_W - 0.4);
  }
}

/** A foul by `by` on `on`: a free kick from the spot to `on`'s side, in `by`'s box a penalty. */
function foul(s: MatchState, by: Player, on: Player) {
  s.teams[by.team].fouls += 1;
  const penalty = inBox(by.team, on.x, on.z);
  s.ev.push({ t: "foul", p: by.i, on: on.i, penalty });
  if (penalty) { startSet(s, "penalty", on.team, dirOf(on.team) * (HALF_L - PEN_SPOT), 0, on.i); return; }
  startSet(s, "free", on.team, clamp(on.x, -HALF_L + 1, HALF_L - 1), clamp(on.z, -HALF_W + 0.8, HALF_W - 0.8), on.i);
}

/** Our keeper, when a penalty / direct free kick of theirs is about to be taken at him and the human guesses. */
export function guessingKeeper(s: MatchState): Player | null {
  const set = s.set;
  if (!set || !set.direct || set.team !== 1 || s.user < 0 || s.ball.owner !== set.taker) return null;
  return s.players.find((q) => q.gk && q.team === 0) ?? null;
}

/** The stand's keys: a penalty or a direct free kick for `team` at once (never called by the game). */
export function callSet(s: MatchState, kind: "free" | "penalty", team: 0 | 1) {
  if (s.phase !== Phase.Play) return;
  const d = dirOf(team);
  startSet(s, kind, team, d * (HALF_L - (kind === "penalty" ? PEN_SPOT : 11)), kind === "penalty" ? 0 : 2.5);
}

/** The set's whistle has gone: its kick can be taken now. */
export const setReady = (s: MatchState) => s.phaseT >= SET_WAIT;

/** Their taker waits a while for the human's guess (then shoots anyway, the keeper on his own). */
function awaitingGuess(s: MatchState): boolean {
  const k = guessingKeeper(s);
  return !!k && !k.guess && s.phaseT < SET_WAIT + GUESS_WAIT;
}

/** The set's kick is taken (struck, or lifted): play is open again. */
function setTaken(s: MatchState, p: Player) {
  if (s.set && s.set.taker === p.i) s.set = null;
}

// --- the shoot-out --------------------------------------------------------------------------------

/** The order the outfield men take their kicks in: the pivot, the wingers, the back. */
const PEN_ORDER = [3, 2, 4, 1];

function startShootout(s: MatchState) {
  s.phase = Phase.Shootout;
  s.phaseT = 0;
  s.shootout = { kicks: [[], []], next: 0, t: -1, wait: -1, winner: -1 };
  s.ev.push({ t: "whistle", n: 2 });
  nextPen(s);
}

function nextPen(s: MatchState) {
  const so = s.shootout!, team = so.next, d = dirOf(team);
  const slot = PEN_ORDER[so.kicks[team].length % PEN_ORDER.length];
  const taker = team * SIDE + slot;
  // The rest in the middle, out of it.
  for (const p of s.players) {
    reset(p, (p.team ? 1.2 : -1.2) * (1 + (p.slot % 3)), -HALF_W + 2.5 + p.slot * 0.9 + (p.team ? 0.4 : 0));
    p.hx = 0; p.hz = 1;
  }
  const k = s.players.find((q) => q.gk && q.team !== team)!;
  k.x = d * (HALF_L - 0.6); k.z = 0; k.hx = -d; k.hz = 0;
  so.t = -1; so.wait = -1;
  const x = d * (HALF_L - PEN_SPOT);
  s.set = { kind: "penalty", team, x, z: 0, taker, direct: true };
  for (const p of s.players) p.guess = false;
  const tk = s.players[taker];
  tk.x = x - d * CLOSE_AT; tk.z = 0; tk.hx = d; tk.hz = 0;
  Object.assign(s.ball, { x, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0, owner: taker, held: -1, to: -1, out: 0, since: 0, last: taker, lastTeam: team, how: How.Penalty });
  if (team === 0 && s.user >= 0) setUser(s, taker);
  s.phaseT = 0;
  s.ev.push({ t: "set", kind: "penalty", team });
}

function shootoutStep(s: MatchState, input: Input | null) {
  const so = s.shootout!, b = s.ball;
  if (so.winner >= 0) { idle(s); if (b.held < 0) stepBall(s); return; }
  if (so.wait >= 0) {
    idle(s);
    if (b.held < 0) stepBall(s);
    if (--so.wait <= 0) nextPen(s);
    return;
  }
  if (s.phaseT === 1) s.ev.push({ t: "whistle", n: 1 });
  if (s.phaseT < SET_WAIT || awaitingGuess(s)) { standSet(s); return; }
  const team = so.next;
  const taker = s.players[s.set ? s.set.taker : b.last];
  for (const p of s.players) {
    if (p.act !== Act.None) { stepAct(s, p); continue; }
    if (p === taker && s.set) {
      if (p.human && input && s.phaseT < SET_WAIT + SET_TIMEOUT) human(s, p, input);
      else onBall(s, p);
    } else if (p.gk && p.team !== team) keeper(s, p);
    else moveBody(s, p, 0, 0, false);
  }
  playBall(s);
  if (b.held >= 0) { const k = s.players[b.held]; b.x = k.x + k.hx * 0.3; b.y = 1.05; b.z = k.z + k.hz * 0.3; }
  else stepBall(s);
  if (s.set) return;
  so.t += 1;
  const g = goalLine(b);
  const towards = b.vx * dirOf(team);
  const missed = b.out > 0 || b.held >= 0 || so.t > PEN_LIVE || (so.t > 12 && towards < 0.5) || (so.t > 12 && len(b.vx, b.vz) < 0.3);
  if (g === 0 && !missed) return;
  const scored = g !== 0;
  so.kicks[team].push(scored);
  s.ev.push({ t: "pen", team, scored });
  if (scored) s.ev.push({ t: "net", end: dirOf(team) as 1 | -1, y: b.y, z: b.z, speed: Math.abs(b.vx) });
  b.owner = -1; b.to = -1;
  so.next = (1 - team) as 0 | 1;
  so.wait = PEN_PAUSE;
  const w = penWinner(so.kicks);
  if (w >= 0) { so.winner = w; fullTime(s); }
}

/** Who has won the shoot-out (−1: not decided yet). */
export function penWinner(kicks: [boolean[], boolean[]]): -1 | 0 | 1 {
  const n = SHOOTOUT_KICKS, a = kicks[0], c = kicks[1];
  const ga = a.filter(Boolean).length, gc = c.filter(Boolean).length;
  if (a.length <= n && c.length <= n) {
    if (ga > gc + (n - c.length)) return 0;
    if (gc > ga + (n - a.length)) return 1;
    if (a.length < n || c.length < n) return -1;
  }
  if (a.length === c.length && ga !== gc) return ga > gc ? 0 : 1;
  return -1;
}

// --- bodies ---------------------------------------------------------------------------------------

/** Runs him towards velocity (wx, wz) as fast as his legs change pace. */
function moveBody(s: MatchState, p: Player, wx: number, wz: number, mayBack: boolean) {
  let top = Math.sqrt(wx * wx + wz * wz);
  const most = p.act === Act.Stagger ? (p.actLen > 30 ? STAGGER_PACE : 3) : SPRINT + 0.5;
  if (top > most) { wx *= most / top; wz *= most / top; top = most; }
  const dx = wx - p.vx, dz = wz - p.vz, d = Math.sqrt(dx * dx + dz * dz);
  const along = p.vx * wx + p.vz * wz;
  const rate = (along > 0 && top * top > p.vx * p.vx + p.vz * p.vz ? ACCEL : DECEL) * TICK;
  if (d <= rate) { p.vx = wx; p.vz = wz; } else { p.vx += (dx / d) * rate; p.vz += (dz / d) * rate; }
  p.x += p.vx * TICK;
  p.z += p.vz * TICK;
  // He may run a little past the lines (to take a kick-in, to chase it), not far.
  const lx = HALF_L + 1, lz = HALF_W + 1;
  if (p.x > lx) { p.x = lx; if (p.vx > 0) p.vx = 0; }
  if (p.x < -lx) { p.x = -lx; if (p.vx < 0) p.vx = 0; }
  if (p.z > lz) { p.z = lz; if (p.vz > 0) p.vz = 0; }
  if (p.z < -lz) { p.z = -lz; if (p.vz < 0) p.vz = 0; }
  // Not into the nets.
  if (Math.abs(p.z) < GOAL_HALF + 0.3 && Math.abs(p.x) > HALF_L - 0.1) p.x = Math.sign(p.x) * (HALF_L - 0.1);
  const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
  const b = s.ball, bx = b.x - p.x, bz = b.z - p.z, bl = Math.sqrt(bx * bx + bz * bz);
  if (v < 1.1) {
    if (bl > 0.5) face(p, bx / bl, bz / bl, 0.1);
    return;
  }
  const ux = p.vx / v, uz = p.vz / v;
  if (mayBack && bl > 0.5 && bl < 16 && v < 4.4) {
    const away = (ux * bx + uz * bz) / bl;
    const facing = (p.hx * bx + p.hz * bz) / bl > 0.6;
    if (away < (facing ? -0.25 : -0.55)) { face(p, bx / bl, bz / bl, 0.12); return; }
  }
  face(p, ux, uz, TURN);
}

function face(p: Player, ux: number, uz: number, k: number) {
  if (p.hx * ux + p.hz * uz < -0.5) {
    const left = -p.hz * ux + p.hx * uz > 0;
    ux = left ? -p.hz : p.hz; uz = left ? p.hx : -p.hx;
  }
  const x = p.hx + (ux - p.hx) * k, z = p.hz + (uz - p.hz) * k, l = Math.sqrt(x * x + z * z);
  if (l > 1e-4) { p.hx = x / l; p.hz = z / l; }
}

/** Two men never stand in one another. */
function collide(s: MatchState) {
  const ps = s.players, min = BODY_R * 2;
  for (let a = 0; a < ps.length; a++) {
    for (let c = a + 1; c < ps.length; c++) {
      const p = ps[a], q = ps[c];
      const dx = q.x - p.x, dz = q.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      if ((p.act === Act.Slide && p.actT < SLIDE_GLIDE) || (q.act === Act.Slide && q.actT < SLIDE_GLIDE)) continue;
      const d = Math.sqrt(d2) || 0.01, ux = d2 > 0 ? dx / d : 1, uz = d2 > 0 ? dz / d : 0;
      const push = ((min - d) / 2) * (d < min * 0.75 ? 0.6 : 0.3);
      const wp = p.act === Act.Dive || s.ball.owner === p.i ? 0.3 : 1, wq = q.act === Act.Dive || s.ball.owner === q.i ? 0.3 : 1;
      const kp = wp / (wp + wq), kq = wq / (wp + wq);
      p.x -= ux * push * 2 * kp; p.z -= uz * push * 2 * kp;
      q.x += ux * push * 2 * kq; q.z += uz * push * 2 * kq;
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

function playBall(s: MatchState) {
  const b = s.ball;
  if (b.held >= 0) return;
  // A set piece not yet taken: the ball is the taker's alone.
  if (s.set) return;
  if (b.owner >= 0) {
    const o = s.players[b.owner];
    if (toBall(o, b) > 1.6 || b.y > TRAP_Y + 0.15 || o.act === Act.Stagger) b.owner = -1;
  }
  for (const k of s.players) {
    if (!k.gk || k.act === Act.Stagger || k.act === Act.Hold || k.act === Act.Kick) continue;
    if (b.last === k.i && b.since < 30) continue;
    if (!inBox(k.team, b.x, b.z)) continue;
    // Out at the edge of his area, he comes for it with his feet, not his hands: the hands only near his goal.
    if (Math.abs(b.x - -dirOf(k.team) * HALF_L) > 5.5) continue;
    if (b.owner >= 0 && s.players[b.owner].team !== k.team && b.since < 25) continue;
    if (b.owner >= 0 && s.players[b.owner].team === k.team) continue;
    if (dist(k.x, k.z, b.x, b.z) < HANDS && b.y < HANDS_Y && k.act !== Act.Dive) {
      const v = len(b.vx, b.vz);
      if (v < 20 || rnd(s) < 0.55) { catchBall(s, k); return; }
      // Too hard to hold: beaten away.
      b.vx = -b.vx * 0.3 + rndN(s) * 2; b.vz = b.vz * 0.4 + rndN(s) * 4; b.vy = 2.5 + rnd(s) * 2;
      touched(s, k);
      s.teams[k.team].saves += 1;
      s.ev.push({ t: "save", p: k.i, caught: false });
      return;
    }
  }
  // His ball run a stride ahead (out of his reach, still his): checked back before anyone else's turn.
  if (b.owner >= 0) {
    const o = s.players[b.owner];
    if (!o.human && o.act === Act.None && o.touchCool === 0 && b.y < REACH_Y && toBall(o, b) > REACH) dribble(s, o);
  }
  let best = -1, bestD = Infinity;
  for (const p of s.players) {
    if (p.act === Act.Stagger || p.act === Act.Dive || p.act === Act.Celebrate || p.touchCool > 0) continue;
    if (p.act === Act.Kick || p.act === Act.Tackle || p.act === Act.Slide || p.act === Act.Feint || p.act === Act.Lift) continue;
    // The man under his own lifted ball doesn't kill it: he means to strike it.
    if ((p.under > 0 || p.queue > 0) && b.last === p.i && b.y > BALL_R + 0.05) continue;
    let d: number;
    if (b.y <= REACH_Y) d = toBall(p, b);
    else if (b.y <= TRAP_Y && b.vy <= 0.5 && !p.gk) d = Math.max(0, dist(p.x, p.z, b.x, b.z) - 0.2);
    else continue;
    if (d > (b.owner < 0 ? REACH_LOOSE : REACH)) continue;
    if (b.owner === p.i && b.y > 0.35) continue;
    const key = b.owner === p.i ? d - 1 : d;
    if (key < bestD) { bestD = key; best = p.i; }
  }
  if (best < 0) return;
  const p = s.players[best];
  if (b.owner === p.i) {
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

function wantDir(p: Player): [number, number] {
  const v = len(p.vx, p.vz);
  return v > 0.6 ? [p.vx / v, p.vz / v] : [p.hx, p.hz];
}

function firstTouch(s: MatchState, p: Player) {
  const b = s.ball;
  const rx = b.vx - p.vx, rz = b.vz - p.vz, rel = len(rx, rz);
  p.juggles = 0;
  if (rel > CONTROL_MAX && rnd(s) < 0.75) {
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
  if (b.y > REACH_Y && b.y < CHEST_Y && !p.gk) {
    // Below the chest: taken on the foot (the thigh) and kept up — the ball goes up off him, ready
    // for a juggle, a volley or a scissor kick.
    b.vx = p.vx * 0.85 + ux * 0.3; b.vz = p.vz * 0.85 + uz * 0.3; b.vy = JUGGLE_VY * 0.9;
    b.owner = -1; b.kind = Kick.Pass; b.how = How.Plain;
    touched(s, p);
    p.juggles = 1;
    s.teams[p.team].juggles += 1;
    if (b.to >= 0 && s.players[b.to].team === p.team) s.teams[p.team].passes += 1;
    b.to = -1;
    p.act = Act.Lift; p.actT = LIFT_AT; p.actLen = LIFT_AT + JUGGLE_LEN;
    if (!p.human) { p.under = UNDER_WAIT; p.overhead = false; }
    if (s.user >= 0 && p.team === 0 && !p.gk) setUser(s, p.i);
    s.ev.push({ t: "lift", p: p.i, juggle: 1 });
    return;
  }
  if (b.y > REACH_Y) {
    b.vx = p.vx * 0.9 + ux * 0.5; b.vz = p.vz * 0.9 + uz * 0.5; b.vy = -0.6;
    touched(s, p);
    b.owner = p.i;
    p.touchCool = 14;
    if (b.to >= 0 && s.players[b.to].team === p.team) s.teams[p.team].passes += 1;
    b.to = -1;
    if (s.user >= 0 && p.team === 0 && !p.gk) setUser(s, p.i);
    s.ev.push({ t: "trap", p: p.i, high: true });
    return;
  }
  b.vx = p.vx + ux * (v > 1 ? 0.5 : 0.15);
  b.vz = p.vz + uz * (v > 1 ? 0.5 : 0.15);
  b.vy = 0; b.y = BALL_R;
  touched(s, p);
  b.owner = p.i;
  p.touchCool = 6;
  if (b.to >= 0 && s.players[b.to].team === p.team) s.teams[p.team].passes += 1;
  b.to = -1;
  if (s.user >= 0 && p.team === 0 && !p.gk) setUser(s, p.i);
  s.ev.push({ t: "trap", p: p.i });
}

/** The human's ball at his feet: on the move, touch by touch (it rolls a little ahead of him and
 * the sand slows it till the next touch — never glued); standing, held under his foot. */
function closeControl(s: MatchState, p: Player) {
  const b = s.ball;
  if (!p.human || p.act !== Act.None || b.y > 0.45) return;
  const v = len(p.vx, p.vz);
  if (v < 0.9) {
    const tx = p.x + p.hx * CLOSE_AT, tz = p.z + p.hz * CLOSE_AT;
    const k = CLOSE_PULL * HZ * 0.5;
    b.vx = p.vx + (tx - b.x) * k;
    b.vz = p.vz + (tz - b.z) * k;
    if (b.vy > 0) b.vy = 0;
    return;
  }
  footTouch(s, p, p.vx / v, p.vz / v, v);
}

/** The ball at a running man's feet, touch by touch: rolling just in front of his foot on his line,
 * it's left alone; run ahead of him, it's checked back (a soft touch, he catches it up); behind, beside
 * or slowing at his foot, it's knocked on — never more than a stride ahead, never glued. */
function footTouch(s: MatchState, p: Player, ux: number, uz: number, v: number) {
  const b = s.ball;
  if (p.touchCool > 0) return;
  const rx = b.x - p.x, rz = b.z - p.z;
  const along = rx * ux + rz * uz, across = -rx * uz + rz * ux;
  const rolling = b.vx * ux + b.vz * uz;
  if (along > FOOT + 0.02 && along < FOOT + TOUCH_AT && Math.abs(across) < 0.16 && rolling > v * 0.7) return;
  let push: number, cool: number;
  if (along >= FOOT + TOUCH_AT) { push = v * 0.6; cool = 4; }
  else { push = v + TOUCH_PUSH + Math.max(0, FOOT + 0.12 - along) * 3; cool = TOUCH_COOL; }
  b.vx = ux * push + uz * across * 3;
  b.vz = uz * push - ux * across * 3;
  b.vy = 0; b.y = BALL_R;
  p.touchCool = cool;
  touched(s, p);
  s.ev.push({ t: "touch", p: p.i });
}

function dribble(s: MatchState, p: Player) {
  const b = s.ball;
  const [ux, uz] = wantDir(p);
  const v = len(p.vx, p.vz);
  if (v < 0.9) {
    if (len(b.vx - p.vx, b.vz - p.vz) > 0.5) {
      b.vx = p.vx * 0.5; b.vz = p.vz * 0.5;
      p.touchCool = 8;
      touched(s, p);
    }
    return;
  }
  footTouch(s, p, ux, uz, v);
}

function touched(s: MatchState, p: Player) {
  const b = s.ball;
  b.last = p.i; b.lastTeam = p.team; b.since = 0;
}

function catchBall(s: MatchState, k: Player, quiet = false) {
  const b = s.ball;
  touched(s, k);
  b.held = k.i; b.owner = -1; b.to = -1;
  k.act = Act.Hold; k.actT = 0; k.actLen = k.team === 0 && s.user >= 0 ? HOLD_HUMAN : HOLD_TICKS; k.vx = 0; k.vz = 0;
  if (!quiet) s.ev.push({ t: "save", p: k.i, caught: true });
}

// --- the lift and the juggle ----------------------------------------------------------------------

/** «Подброс»: the ball at his feet flicked up off the sand (on `LIFT_AT`). */
function startLift(s: MatchState, p: Player) {
  p.act = Act.Lift; p.actT = 0; p.actLen = LIFT_LEN; p.kick = null;
}

/** A dropping ball of his, kept up: off his foot again, at once. */
function canJuggle(s: MatchState, p: Player): boolean {
  const b = s.ball;
  return b.owner < 0 && b.held < 0 && b.last === p.i && b.vy <= 0 && b.y >= JUGGLE_LO && b.y <= JUGGLE_HI && dist(p.x, p.z, b.x, b.z) < AIR_REACH + 0.25;
}

function juggle(s: MatchState, p: Player) {
  const b = s.ball;
  b.vx = p.vx * 0.85 + p.hx * 0.3; b.vz = p.vz * 0.85 + p.hz * 0.3; b.vy = JUGGLE_VY;
  touched(s, p);
  p.juggles += 1;
  s.teams[p.team].juggles += 1;
  p.act = Act.Lift; p.actT = LIFT_AT; p.actLen = LIFT_AT + JUGGLE_LEN;
  s.ev.push({ t: "lift", p: p.i, juggle: p.juggles });
}

function flick(s: MatchState, p: Player) {
  const b = s.ball;
  if (b.held >= 0 || (b.owner !== p.i && toBall(p, b) > REACH + 0.25) || b.y > REACH_Y) return;
  b.owner = -1; b.to = -1;
  b.vx = p.vx * 0.85 + p.hx * 0.5; b.vz = p.vz * 0.85 + p.hz * 0.5; b.vy = LIFT_VY;
  b.y = Math.max(b.y, BALL_R + 0.03);
  touched(s, p);
  b.kind = Kick.Pass; b.how = How.Plain;
  p.juggles = 1;
  s.teams[p.team].juggles += 1;
  setTaken(s, p);
  s.ev.push({ t: "lift", p: p.i, juggle: 1 });
}

// --- kicks ----------------------------------------------------------------------------------------

function startKick(s: MatchState, p: Player, kick: PlannedKick) {
  p.act = Act.Kick; p.actT = 0;
  p.actLen = kick.kind === Kick.Shot ? WIND_SHOT : kick.kind === Kick.Lob || kick.kind === Kick.Clear ? WIND_LOB : kick.kind === Kick.Cross ? WIND_CROSS : WIND_PASS;
  if (kick.kind === Kick.Pass && !p.gk && s.ball.held !== p.i && len(p.vx, p.vz) > 2) {
    const dx = kick.tx - p.x, dz = kick.tz - p.z, d = len(dx, dz) || 1;
    if ((dx * p.hx + dz * p.hz) / d < HEEL_BEHIND && d < HEEL_RANGE) { kick = { ...kick, heel: true }; p.actLen = WIND_HEEL; }
  }
  p.kick = kick;
}

const isAir = (k: Kick) => k === Kick.Header || k === Kick.Volley || k === Kick.Bicycle;

function flight(kind: Kick, d: number): number {
  return kind === Kick.Cross ? clamp(0.8 + d * 0.03, 0.95, 1.45) : clamp(0.45 + d * 0.045, 0.55, 1.2);
}
const dragFix = (t: number) => 1 / (1 - (1 - 0.9985) * t * HZ * 0.5);

/** The strike: from wherever the ball is now, to the plan's target. */
function strike(s: MatchState, p: Player) {
  const b = s.ball, k = p.kick!;
  const held = b.held === p.i;
  if (isAir(k.kind)) {
    const [lo, hi] = k.fish ? [FISH_LO, FISH_HI] : k.kind === Kick.Header ? [HEAD_LO, HEAD_HI] : k.kind === Kick.Volley ? [VOLLEY_LO, VOLLEY_HI] : [BIKE_LO, BIKE_HI];
    if (dist(p.x, p.z, b.x, b.z) > AIR_REACH + 0.2 || b.y < lo - 0.4 || b.y > hi + 0.4) return;
    // Met on the body: the forehead, the instep out to his right side, the boot over his head.
    const rx = -p.hz, rz = p.hx;
    const [fwd, side] = k.kind === Kick.Header ? [0.2, 0] : k.kind === Kick.Volley ? (k.scissors ? [0.15, 0.42] : [0.35, 0.18]) : [0.22, 0];
    b.x = p.x + p.hx * fwd + rx * side; b.z = p.z + p.hz * fwd + rz * side;
  } else if (!held && (toBall(p, b) > REACH + 0.2 || b.y > REACH_Y + 0.3)) return;
  else if (!held) {
    // On his instep: just in front of him, a touch to the right foot's side.
    b.x = p.x + p.hx * FOOT - p.hz * 0.1; b.z = p.z + p.hz * FOOT + p.hx * 0.1;
  }
  if (held) {
    b.held = -1; b.x = p.x + p.hx * 0.6; b.z = p.z + p.hz * 0.6;
    b.y = k.kind === Kick.Lob || (k.kind === Kick.Throw && (k.h ?? 0) > 0) ? 1.5 : BALL_R;
  }
  const scissors = k.kind === Kick.Volley && !!k.scissors;
  const dx = k.tx - b.x, dz = k.tz - b.z, d = len(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  let speed = k.speed, vy = k.vy;
  const toGoal = Math.abs(k.tx) > HALF_L;
  if ((k.kind === Kick.Pass || k.kind === Kick.Throw) && !(k.h ?? 0)) speed = clamp(rollSpeed(d, 4), 6, 20);
  else if (k.kind === Kick.Cross || k.kind === Kick.Throw) {
    const t = flight(k.kind, d);
    speed = (d / t) * dragFix(t);
    vy = ((k.h ?? 1.6) - b.y + (GRAVITY * t * t) / 2) / t;
  } else if (k.kind === Kick.Lob || k.kind === Kick.Clear) {
    // Flies nearly all the way: the sand won't roll it on.
    const t = clamp(0.55 + d * 0.04, 0.7, 1.6);
    speed = (d * 0.95) / t;
    vy = (GRAVITY * t) / 2 + (BALL_R - b.y) / t;
  } else if (toGoal) {
    const t = d / speed;
    vy = (k.vy - b.y + (GRAVITY * t * t) / 2) / t;
  } else {
    const t = clamp(0.4 + d * 0.04, 0.5, 1.2);
    speed = (d * 0.9) / t;
    vy = (BALL_R - b.y + (GRAVITY * t * t) / 2) / t;
  }
  b.vx = ux * speed; b.vz = uz * speed; b.vy = vy;
  if (vy > 0) b.y = Math.max(b.y, BALL_R + 0.01);
  b.owner = -1; b.to = k.to; b.kind = k.kind;
  b.how = k.how ?? (k.fish ? How.Fish : k.heel ? How.Heel : scissors ? How.Scissors : How.Plain);
  touched(s, p);
  p.touchCool = 16;
  p.juggles = 0;
  setTaken(s, p);
  if (toGoal) {
    s.teams[p.team].shots += 1;
    if (Math.abs(k.tz) < GOAL_HALF && k.vy < GOAL_H) s.teams[p.team].onTarget += 1;
  }
  s.ev.push({ t: "kick", p: p.i, kind: k.kind, speed, how: b.how });
}

/** A pass to a team-mate: on the ground only short (the sand stops it), else lobbed. */
function passTo(s: MatchState, p: Player, m: Player, lob: boolean): PlannedKick {
  const b = s.ball;
  const d0 = dist(b.x, b.z, m.x, m.z);
  const v0 = rollSpeed(d0, 4);
  const t = lob ? clamp(0.55 + d0 * 0.04, 0.7, 1.6) + 0.15 : Math.min(1.2, rollTime(v0, d0));
  const lead = m.human ? 0.25 : 0.35;
  const tx = clamp(m.x + m.vx * t * lead, -HALF_L + 0.8, HALF_L - 0.8), tz = clamp(m.z + m.vz * t * lead, -HALF_W + 0.8, HALF_W - 0.8);
  return { kind: lob ? Kick.Lob : Kick.Pass, tx, tz, speed: 0, vy: 0, to: m.i };
}

/** The pass the sand wants: a lob unless he's close and the lane is clear. */
function sandPass(s: MatchState, p: Player, m: Player): PlannedKick {
  const b = s.ball, d = dist(p.x, p.z, m.x, m.z);
  let lane = 9;
  for (const o of s.players) if (o.team !== p.team) lane = Math.min(lane, segDist(b.x, b.z, m.x, m.z, o.x, o.z));
  return passTo(s, p, m, d > 8 || (lane < 1.1 && d > 4));
}

function crossTo(s: MatchState, p: Player, m: Player, head: boolean): PlannedKick {
  const b = s.ball;
  const t = flight(Kick.Cross, dist(b.x, b.z, m.x, m.z));
  const tx = clamp(m.x + m.vx * t * 0.8, -HALF_L + 1, HALF_L - 1), tz = clamp(m.z + m.vz * t * 0.8, -HALF_W + 1, HALF_W - 1);
  return { kind: Kick.Cross, tx, tz, speed: 0, vy: 0, to: m.i, h: head ? 1.65 : 0.85 };
}

// --- in the air -------------------------------------------------------------------------------------

type AirPlan = { kind: Kick; k: number; x: number; z: number; y: number; fish?: boolean };

/** The first moment he can meet the ball in the air, and how; `bike`: may he go over his head;
 * `own`: a ball he lifted himself (no header: he meant to strike it with his foot). */
function airPlan(s: MatchState, p: Player, bike: boolean, own = false): AirPlan | null {
  const b = s.ball;
  if (b.held >= 0 || b.owner >= 0 || p.gk) return null;
  if (b.y < VOLLEY_LO - 0.1 && b.vy <= 0) return null;
  const towards = dirOf(p.team);
  const backToGoal = p.hx * towards < 0.6;
  let x = b.x, y = b.y, z = b.z, vy = b.vy;
  for (let k = 1; k <= 50; k++) {
    x += b.vx * TICK; z += b.vz * TICK; vy -= GRAVITY * TICK; y += vy * TICK;
    if (y < BALL_R) return null;
    // His own lifted ball: met on its way down.
    if (own && vy > 0) continue;
    const reach = AIR_REACH + RUN * 0.6 * (k * TICK);
    if (dist(p.x, p.z, x, z) > reach) continue;
    let kind: Kick | -1 = -1;
    if (bike && backToGoal && y >= BIKE_LO && y <= BIKE_HI) kind = Kick.Bicycle;
    else if (!own && y >= HEAD_LO && y <= HEAD_HI) kind = Kick.Header;
    else if (y >= VOLLEY_LO && y <= VOLLEY_HI) kind = Kick.Volley;
    if (kind === -1) continue;
    const facing = p.hx * towards > 0.5;
    if (!own && kind === Kick.Volley && facing && y >= FISH_LO && y <= FISH_HI && k >= 5 && inBox((1 - p.team) as 0 | 1, x, z) && dist(p.x, p.z, x, z) > FISH_FROM) {
      return { kind: Kick.Header, k, x, z, y, fish: true };
    }
    return { kind, k, x, z, y };
  }
  return null;
}

const airWind = (k: Kick) => (k === Kick.Bicycle ? WIND_BIKE : k === Kick.Header ? WIND_HEAD : WIND_VOLLEY);
const airReady = (a: AirPlan) => a.k <= airWind(a.kind) && a.k >= 3;

function startAir(s: MatchState, p: Player, a: AirPlan, kick: PlannedKick) {
  p.act = Act.Kick; p.actT = 0; p.actLen = a.k;
  // A scissor kick only for a ball met high and coming across him (a cross), not a plain volley.
  const b = s.ball, bv = len(b.vx, b.vz);
  const across = bv > 1 ? Math.abs(b.vx * p.hz - b.vz * p.hx) / bv : 0;
  const scissors = a.kind === Kick.Volley && a.y > SCISSORS_Y && across > 0.6;
  p.kick = { ...kick, kind: a.kind, cx: a.x, cz: a.z, fish: a.fish, scissors };
}

/** Where an air strike goes: at goal near it, away from his own, else on to a team-mate.
 * Struck in the air it flies harder than anything off the sand. */
function airKick(s: MatchState, p: Player, a: AirPlan, err: number, wantPass: boolean, aim?: [number, number]): PlannedKick {
  const d = dirOf(p.team), gx = d * HALF_L;
  const toGoal = dist(a.x, a.z, gx, 0), toOwn = dist(a.x, a.z, -gx, 0);
  if (!wantPass && toGoal < 17) {
    const k = s.players.find((q) => q.gk && q.team !== p.team)!;
    const side = aim && Math.abs(aim[1]) > 0.3 && p.human ? (aim[1] > 0 ? 1 : -1) : k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    if (a.kind === Kick.Header) return shotAt(s, p, side * (GOAL_HALF - 0.5), 13 + s.skill[p.team] * 4, 0.25 + rnd(s) * 0.6, err);
    // The computer's air strikes are no surer than the human's: a bit slower, a bit wilder.
    const wild = p.human ? 0 : 0.03;
    if (a.kind === Kick.Volley) return shotAt(s, p, side * (GOAL_HALF - 0.55), (p.human ? 22 : 19) + rnd(s) * 4, 0.4 + rnd(s) * 1.2, err + 0.02 + wild);
    return shotAt(s, p, side * (GOAL_HALF - 0.6), (p.human ? 23 : 20) + rnd(s) * 4, 0.5 + rnd(s) * 1.2, err + 0.03 + wild);
  }
  // Under pressure near his own goal: up the pitch, or (as on the beach) safe into touch.
  if (!wantPass && toOwn < 13) return { kind: Kick.Clear, tx: -gx + d * 18, tz: (a.z > 0 ? 1 : -1) * (rnd(s) < 0.4 ? HALF_W + 4 : 4 + rnd(s) * 4), speed: 0, vy: 0, to: -1 };
  const m = aimedMate(s, p, aim ? aim[0] : d, aim ? aim[1] : 0);
  if (m) return { kind: Kick.Pass, tx: m.x + m.vx * 0.5, tz: m.z + m.vz * 0.5, speed: 0, vy: 0, to: m.i };
  return { kind: Kick.Clear, tx: gx - d * 6, tz: rndN(s) * 5, speed: 0, vy: 0, to: -1 };
}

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
      const k = p.kick!;
      if (isAir(k.kind)) {
        const fx = k.tx - p.x, fz = k.tz - p.z, fl = len(fx, fz) || 1;
        const back = k.kind === Kick.Bicycle ? -1 : 1;
        const ox = (k.cx ?? b.x) - (fx / fl) * 0.18 * back, oz = (k.cz ?? b.z) - (fz / fl) * 0.18 * back;
        const w = p.actT < p.actLen ? 14 : 0;
        const wx = clamp((ox - p.x) * w, -SPRINT, SPRINT), wz = clamp((oz - p.z) * w, -SPRINT, SPRINT);
        moveBody(s, p, wx, wz, false);
        // A scissor kick side-on to where it goes (the leg swings across); a bicycle back to it.
        if (k.scissors) face(p, -fz / fl * (p.hx * -fz + p.hz * fx >= 0 ? 1 : -1), fx / fl * (p.hx * -fz + p.hz * fx >= 0 ? 1 : -1), 0.3);
        else face(p, (fx / fl) * back, (fz / fl) * back, 0.3);
        if (p.actT >= p.actLen) {
          strike(s, p);
          p.kick = null; p.think = 12;
          if (k.kind === Kick.Bicycle) { p.act = Act.Stagger; p.actT = 0; p.actLen = BIKE_DOWN; }
          else if (k.fish) { p.act = Act.Stagger; p.actT = 0; p.actLen = FISH_DOWN; }
          else p.act = Act.None;
        }
        return;
      }
      if (b.held !== p.i && !(s.set && s.set.taker === p.i)) {
        const tx = b.x - p.hx * (FOOT + 0.12), tz = b.z - p.hz * (FOOT + 0.12);
        moveBody(s, p, b.vx + (tx - p.x) * 8, b.vz + (tz - p.z) * 8, false);
      } else moveBody(s, p, 0, 0, false);
      const fx = k.tx - p.x, fz = k.tz - p.z, fl = len(fx, fz);
      if (fl > 0.1 && !k.heel) face(p, fx / fl, fz / fl, 0.35);
      if (p.actT >= p.actLen) { strike(s, p); p.act = Act.None; p.kick = null; p.think = 12; }
      return;
    }
    case Act.Lift:
      moveBody(s, p, p.vx * 0.9, p.vz * 0.9, false);
      if (p.actT === LIFT_AT) flick(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 2; }
      return;
    case Act.Tackle: {
      const lunge = p.actT < TACKLE_HIT + 2;
      const bx = b.x - p.x, bz = b.z - p.z, bl = len(bx, bz) || 1;
      moveBody(s, p, lunge ? (bx / bl) * 5.5 : 0, lunge ? (bz / bl) * 5.5 : 0, false);
      if (lunge) face(p, bx / bl, bz / bl, 0.4);
      if (p.actT === TACKLE_HIT) tackleHits(s, p);
      if (p.act === Act.Tackle && p.actT >= p.actLen) { p.act = Act.None; p.think = 6; }
      return;
    }
    case Act.Stagger:
      if (p.actLen > 30) moveBody(s, p, p.vx * 0.5, p.vz * 0.5, false);
      else moveBody(s, p, p.vx * 0.9, p.vz * 0.9, false);
      if (p.actT >= p.actLen) p.act = Act.None;
      return;
    case Act.Dive: {
      const go = p.actT < 18 ? 5 : 0;
      p.vx = 0; p.vz = p.diveSide * go;
      if (p.aimedDive) p.vz = p.actT < 18 ? clamp((p.diveTo - p.z) / TICK, -7, 7) : 0;
      p.z += p.vz * TICK;
      p.z = clamp(p.z, -GOAL_HALF - 1, GOAL_HALF + 1);
      if (p.diveGood && b.held < 0 && b.owner < 0) {
        const near = Math.abs(b.x - p.x) < (p.aimedDive ? 0.9 : 0.7) && Math.abs(b.z - p.z) < (p.aimedDive ? 1.4 : 1.1) && b.y < (p.aimedDive ? 2.5 : 1.8);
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
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 10; p.aimedDive = false; }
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
      if (p.trick === Trick.Rainbow) {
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
      const sd = p.feintSide;
      // Where he goes and where the ball is held, by the trick and its beat (FEINT_AT is the moment
      // the man is sold it).
      const px = -p.hz * sd, pz = p.hx * sd;
      let ux: number, uz: number, pace: number, hold = 0.4;
      if (p.trick === Trick.Stepover) {
        // The leg over the ball one way, a dip of the shoulder, then away the other — sharp.
        if (p.actT < FEINT_AT) { ux = p.hx * 0.8 - px * 0.6; uz = p.hz * 0.8 - pz * 0.6; pace = FEINT_PACE * 0.45; hold = 0.3; }
        else { ux = p.hx * 0.55 + px * 0.84; uz = p.hz * 0.55 + pz * 0.84; pace = FEINT_PACE * 1.25; }
      } else if (p.trick === Trick.Dragback) {
        // The sole rolls it back under him, he turns on it and goes off behind his shoulder.
        if (p.actT < FEINT_AT) { ux = -p.hx; uz = -p.hz; pace = FEINT_PACE * 0.4; hold = 0.15; }
        else { ux = -p.hx * 0.35 + px * 0.94; uz = -p.hz * 0.35 + pz * 0.94; pace = FEINT_PACE * 1.1; }
      } else {
        // The roulette: his back to the man, the ball turned round with him, out on the far side.
        ux = p.hx * 0.45 + px * 0.89; uz = p.hz * 0.45 + pz * 0.89;
        pace = FEINT_PACE * (p.actT < FEINT_LEN - 8 ? 1 : 0.6);
        hold = 0.32;
      }
      const ul = len(ux, uz) || 1;
      ux /= ul; uz /= ul;
      p.vx = ux * pace; p.vz = uz * pace;
      p.x = clamp(p.x + p.vx * TICK, -HALF_L + BODY_R, HALF_L - BODY_R);
      p.z = clamp(p.z + p.vz * TICK, -HALF_W + BODY_R, HALF_W - BODY_R);
      if (b.owner === p.i && b.held < 0) {
        const fx = p.x + ux * hold, fz = p.z + uz * hold;
        b.vx = p.vx + (fx - b.x) * 8; b.vz = p.vz + (fz - b.z) * 8; b.vy = 0; b.y = BALL_R;
      }
      if (p.actT === FEINT_AT) feintBeats(s, p);
      if (p.actT >= p.actLen) {
        p.act = Act.None; p.think = 3;
        // He comes out of it running the way the trick took him.
        if (p.trick === Trick.Dragback) { p.hx = ux; p.hz = uz; }
        else { const l = len(ux + p.hx, uz + p.hz) || 1; p.hx = (ux + p.hx) / l; p.hz = (uz + p.hz) / l; }
      }
      return;
    }
    case Act.Slide: {
      const k = p.actT < SLIDE_GLIDE ? 1 - p.actT / (SLIDE_GLIDE + 6) : 0;
      p.vx = p.hx * SLIDE_PACE * k; p.vz = p.hz * SLIDE_PACE * k;
      p.x = clamp(p.x + p.vx * TICK, -HALF_L - 1, HALF_L + 1);
      p.z = clamp(p.z + p.vz * TICK, -HALF_W - 1, HALF_W + 1);
      if (!p.slid && p.actT >= 3 && p.actT <= SLIDE_GLIDE) slideHits(s, p);
      if (p.act === Act.Slide && p.actT >= p.actLen) { p.act = Act.None; p.think = 4; }
      return;
    }
  }
}

/** The trick that fits: the rainbow over a man square in his path up the pitch, the drag-back from one in
 * his face (or deep in his own half), the roulette away from one at his side, else the stepover. */
function startFeint(s: MatchState, p: Player, side: number) {
  p.act = Act.Feint; p.actT = 0; p.actLen = FEINT_LEN; p.feintSide = side; p.tackleCool = 80;
  let near: Player | null = null, nd = 99, ahead = 0;
  for (const o of s.players) {
    if (o.team === p.team || o.gk) continue;
    const ox = o.x - p.x, oz = o.z - p.z, od = len(ox, oz);
    if (od < nd) { nd = od; near = o; ahead = od > 1e-6 ? (ox * p.hx + oz * p.hz) / od : 1; }
  }
  const own = p.x * dirOf(p.team) < -2;
  p.trick = Trick.Stepover;
  if (!near || nd > 3) return;
  // Away from him, whatever side was asked for, when he is at the side.
  const awayFrom = p.hx * (near.z - p.z) - p.hz * (near.x - p.x) > 0 ? -1 : 1;
  if (!own && ahead > 0.85 && nd > 0.7 && nd < 2.2) { p.trick = Trick.Rainbow; p.feintSide = 0; }
  else if (ahead > 0.5 && (nd < 1.2 || own)) { p.trick = Trick.Dragback; p.feintSide = side || awayFrom; }
  else if (ahead > -0.3 && ahead <= 0.5) { p.trick = Trick.Roulette; p.feintSide = awayFrom; }
}

function feintBeats(s: MatchState, p: Player, rainbow = false) {
  let beat = 0;
  for (const o of s.players) {
    if (o.team === p.team || o.gk || o.act !== Act.None) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = len(dx, dz);
    if (d > 2.6) continue;
    const chance = clamp(0.6 + (s.skill[p.team] - s.skill[o.team]) * 0.6 + (rainbow ? 0.15 : 0), 0.25, 0.9);
    if (rnd(s) < chance) { o.act = Act.Stagger; o.actT = 0; o.actLen = FEINT_BEAT; beat += 1; }
  }
  s.ev.push(rainbow ? { t: "feint", p: p.i, beat, rainbow, trick: p.trick } : { t: "feint", p: p.i, beat, trick: p.trick });
}

function startSlide(s: MatchState, p: Player) {
  const b = s.ball, t = 0.22;
  const x = b.x + b.vx * t, z = b.z + b.vz * t;
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz) || 1;
  p.hx = dx / d; p.hz = dz / d;
  p.act = Act.Slide; p.actT = 0; p.actLen = SLIDE_LEN; p.tackleCool = 90; p.slid = false;
}

/** From behind him: the man on it facing away from the tackler. */
const fromBehind = (p: Player, o: Player) => {
  const dx = p.x - o.x, dz = p.z - o.z, d = len(dx, dz) || 1;
  return (dx * o.hx + dz * o.hz) / d < -0.3;
};

function slideHits(s: MatchState, p: Player) {
  const b = s.ball;
  if (b.held >= 0) return;
  const o = b.owner >= 0 ? s.players[b.owner] : null;
  if (o && o.team === p.team) return;
  const fx = p.x + p.hx * 0.55, fz = p.z + p.hz * 0.55;
  const onBall = dist(fx, fz, b.x, b.z) < SLIDE_REACH && b.y < 0.5;
  const onMan = o !== null && o.act !== Act.Stagger && dist(fx, fz, o.x, o.z) < 0.7;
  if (!onBall && !onMan) return;
  p.slid = true;
  // The man, not the ball (or him from behind): a foul.
  if (o && onMan && (onBall ? fromBehind(p, o) && rnd(s) < FOUL_BEHIND : rnd(s) < FOUL_SLIDE)) {
    o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null;
    foul(s, p, o);
    return;
  }
  if (onBall) {
    const k = 4 + rnd(s) * 3;
    b.vx = p.hx * k + rndN(s) * 2; b.vz = p.hz * k + rndN(s) * 2; b.vy = rnd(s) < 0.4 ? 1.5 + rnd(s) * 1.5 : 0;
    b.y = Math.max(b.y, BALL_R);
    touched(s, p);
  }
  b.owner = -1; b.to = -1;
  if (o && onMan && (!onBall || rnd(s) < 0.4)) { o.act = Act.Stagger; o.actT = 0; o.actLen = SLIDE_DOWN; o.kick = null; }
  else if (o && onMan) { o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null; }
  s.teams[p.team].tackles += 1;
  s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: true });
}

function slideLine(s: MatchState, p: Player): boolean {
  const b = s.ball;
  if (b.held >= 0 || b.y > 0.4) return false;
  const x = b.x + b.vx * 0.22, z = b.z + b.vz * 0.22;
  const d = dist(p.x, p.z, x, z);
  if (d < SLIDE_FROM || d > SLIDE_TO) return false;
  const ux = (x - p.x) / d, uz = (z - p.z) / d;
  return b.vx * ux + b.vz * uz < 3.5;
}

function startTackle(s: MatchState, p: Player) {
  p.act = Act.Tackle; p.actT = 0; p.actLen = TACKLE_LEN; p.tackleCool = 50;
}

function tackleHits(s: MatchState, p: Player) {
  const b = s.ball;
  if (b.held >= 0 || toBall(p, b) > REACH + 0.45 || b.y > 0.7) return;
  const o = b.owner >= 0 ? s.players[b.owner] : null;
  if (o && o.team === p.team) return;
  if (o && fromBehind(p, o) && rnd(s) < FOUL_BEHIND) {
    o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null;
    foul(s, p, o);
    return;
  }
  const still = o !== null && len(o.vx, o.vz) < 1.2;
  const won = !o || rnd(s) < 0.45 + (s.skill[p.team] - s.skill[o.team]) * 0.4 + (o.touchCool > 0 ? -0.1 : 0.15) + (still ? 0.25 : 0);
  if (won) {
    const k = 3 + rnd(s) * 2.5;
    b.vx = p.hx * k + rndN(s) * 1.5; b.vz = p.hz * k + rndN(s) * 1.5; b.vy = 0;
    b.owner = -1; b.to = -1;
    touched(s, p);
    if (o) { o.act = Act.Stagger; o.actT = 0; o.actLen = STAGGER_TICKS; o.kick = null; }
    s.teams[p.team].tackles += 1;
    s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: true });
  } else if (o && len(o.vx, o.vz) > BARGE_PACE && rnd(s) < BARGE_CHANCE * Math.min(1, len(o.vx, o.vz) / 5)) {
    const l = len(o.vx, o.vz) || 1;
    const side = (p.x - o.x) * -o.vz / l + (p.z - o.z) * o.vx / l > 0 ? 1 : -1;
    p.vx = (o.vx / l) * 2 + (-o.vz / l) * side * 3; p.vz = (o.vz / l) * 2 + (o.vx / l) * side * 3;
    p.act = Act.Stagger; p.actT = 0; p.actLen = BARGE_DOWN; p.kick = null;
    s.ev.push({ t: "barge", p: o.i, on: p.i });
  } else {
    p.act = Act.Stagger; p.actT = 0; p.actLen = STAGGER_TICKS;
    s.ev.push({ t: "tackle", p: p.i, on: o ? o.i : -1, won: false });
  }
}

// --- keepers --------------------------------------------------------------------------------------

function keeper(s: MatchState, k: Player) {
  const b = s.ball, d = dirOf(k.team), line = -d * HALF_L;
  if (b.owner === k.i) {
    if (inBox(k.team, b.x, b.z) && Math.abs(b.x - line) < 5.5 && b.y < HANDS_Y) { catchBall(s, k, true); return; }
    if (toBall(k, b) < REACH + 0.1) {
      let m: Player | null = null;
      for (const q of s.players) if (q.team === k.team && !q.gk && (!m || openness(s, q) > openness(s, m))) m = q;
      startKick(s, k, m ? passTo(s, k, m, dist(k.x, k.z, m.x, m.z) > 8) : { kind: Kick.Clear, tx: d * 6, tz: rndN(s) * 5, speed: 0, vy: 0, to: -1 });
      return;
    }
    runTo(s, k, b.x - k.hx * FOOT, b.z - k.hz * FOOT, GK_PACE);
    return;
  }
  if (b.owner < 0 && b.held < 0 && b.vx * -d > 3) {
    const t = (k.x - b.x) / b.vx;
    if (t > 0 && t < 0.75) {
      const zc = b.z + b.vz * t, yc = b.y + b.vy * t - (GRAVITY * t * t) / 2;
      if (Math.abs(zc) < GOAL_HALF + 0.5 && yc < GOAL_H + 0.4) {
        const off = zc - k.z;
        if (k.guess) {
          // The human's guess: he goes there whatever comes; right (near enough, high enough) — mostly saved.
          k.guess = false;
          const right = zc * k.guessZ >= 0 && Math.abs(zc - k.guessZ) < 1.3 && Math.abs(yc - k.guessY) < 1.4;
          k.act = Act.Dive; k.actT = 0; k.actLen = 46; k.aimedDive = true; k.diveTo = k.guessZ;
          k.diveSide = k.guessZ > k.z + 0.3 ? 1 : k.guessZ < k.z - 0.3 ? -1 : 0;
          k.diveGood = right && rnd(s) < 0.85;
          return;
        }
        if (Math.abs(off) > 0.7 && Math.abs(off) < 0.7 + 4.2 * t + 0.6 && t < 0.5) {
          const v = len(b.vx, b.vz);
          // Placement beats him, not pace: a ball into the corner is the hard one, a thunderbolt
          // near him is mostly kept out. Struck in the air it's a touch harder to read.
          const air = b.kind === Kick.Volley || b.kind === Kick.Bicycle ? 0.04 : 0;
          const reach = Math.abs(off) / 3.2;
          // From far out he sees it coming: a long shot needs the corner.
          const shotLen = b.since * TICK * v + v * t;
          const long = clamp((shotLen - 9) * 0.03, 0, 0.18);
          const chance = clamp(0.85 - reach * reach * 0.6 - Math.max(0, v - 18) * 0.025 - air + long + (s.skill[k.team] - 0.6) * 0.5, 0.06, 0.95);
          k.act = Act.Dive; k.actT = 0; k.actLen = 46; k.diveSide = off > 0 ? 1 : -1; k.diveGood = rnd(s) < chance;
          return;
        }
        moveBody(s, k, 0, clamp(off * 10, -GK_PACE, GK_PACE), true);
        return;
      }
    }
  }
  // A penalty or a free kick at him: on his line, in the middle.
  if (s.set && s.set.direct && s.set.team !== k.team) { runTo(s, k, line + d * 0.6, clamp(s.set.z * 0.15, -1, 1), GK_PACE, true); return; }
  if (b.owner < 0 && b.held < 0 && inBox(k.team, b.x, b.z) && Math.abs(b.x - line) < 6 && len(b.vx, b.vz) < 9 && b.y < 1.4) {
    const mine = arrival(s, k), theirs = bestArrival(s, k.team === 0 ? 1 : 0);
    if (mine < theirs + 0.15) { runTo(s, k, b.x, b.z, GK_PACE + 0.6); return; }
  }
  const far = dist(b.x, b.z, line, 0);
  const depth = clamp(0.6 + (14 - Math.min(far, 14)) * 0.1, 0.6, 1.9);
  const tz = clamp((b.z * depth) / Math.max(far, 1) * 1.4, -GOAL_HALF + 0.35, GOAL_HALF - 0.35);
  runTo(s, k, line + d * depth, tz, GK_PACE, true);
}

/** The keeper lets go of it: thrown (a beach keeper throws far), rolled out short. */
function distribute(s: MatchState, k: Player, to?: Player, long = false) {
  let best = to;
  if (!best) {
    let top = -Infinity;
    for (const m of s.players) {
      if (m.team !== k.team || m.gk) continue;
      const v = openness(s, m) * 1.2 - dist(k.x, k.z, m.x, m.z) * 0.05 + (m.human ? 0.4 : 0) + (m.x - k.x) * dirOf(k.team) * 0.05;
      if (v > top) { top = v; best = m; }
    }
  }
  const m = best!;
  const far = dist(k.x, k.z, m.x, m.z);
  let plan: PlannedKick;
  if (long || far > 18) plan = passTo(s, k, m, true);
  else if (far > 5) {
    const t = flight(Kick.Throw, far);
    plan = { kind: Kick.Throw, tx: m.x + m.vx * t * 0.7, tz: m.z + m.vz * t * 0.7, speed: 0, vy: 0, to: m.i, h: 1.0 };
  } else { plan = passTo(s, k, m, false); plan.kind = Kick.Throw; }
  k.act = Act.Kick; k.actT = 0; k.actLen = 12; k.kick = plan;
  const fx = m.x - k.x, fz = m.z - k.z, fl = len(fx, fz) || 1;
  k.hx = fx / fl; k.hz = fz / fl;
}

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
    const me = s.players[s.user];
    const m = sl > 0.3 ? aimedMate(s, k, input.mx / sl, input.mz / sl) : me;
    if (m) distribute(s, k, m);
    return true;
  }
  if (press.k === "shot") { distribute(s, k, s.players[s.user], true); return true; }
  return false;
}

// --- AI -------------------------------------------------------------------------------------------

function arrival(s: MatchState, p: Player): number {
  const b = s.ball;
  const pace = p.gk ? GK_PACE : RUN;
  let t = 0;
  for (let k = 0; k < 8; k++) {
    const [x, z] = ballAfter(b, t);
    t = Math.max(0, dist(p.x, p.z, x, z) - REACH) / pace;
  }
  return t + (p.act === Act.Stagger ? 0.4 : 0);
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
    const h = Math.max(0, b.y - BALL_R);
    const land = (b.vy + Math.sqrt(b.vy * b.vy + 2 * GRAVITY * h)) / GRAVITY;
    if (t <= land) return [clamp(b.x + b.vx * t, -HALF_L, HALF_L), clamp(b.z + b.vz * t, -HALF_W, HALF_W)];
    x += b.vx * land; z += b.vz * land; t -= land; vg = v * 0.6;
  }
  const tt = Math.min(t, vg / ROLL_DECEL);
  const d = vg * tt - (ROLL_DECEL * tt * tt) / 2;
  return [clamp(x + (b.vx / v) * d, -HALF_L, HALF_L), clamp(z + (b.vz / v) * d, -HALF_W, HALF_W)];
}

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
  return best >= 0 && s.players[best].human && !idle ? -1 : best;
}

function runTo(s: MatchState, p: Player, x: number, z: number, pace: number, mayBack = false) {
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  const want = Math.min(pace, Math.max(0, d - 0.2) * 2.5);
  moveBody(s, p, d > 0 ? (dx / d) * want : 0, d > 0 ? (dz / d) * want : 0, mayBack);
}

function openness(s: MatchState, m: Player): number {
  let near = 8;
  for (const o of s.players) if (o.team !== m.team) near = Math.min(near, dist(o.x, o.z, m.x, m.z));
  return near;
}

/** The AI under the ball it lifted: waits for it to drop into reach, keeps it up now and then,
 * strikes it on the volley (facing the goal) or over its head (its back to it). False: it's
 * over (somebody took it), he plays on as ever. */
function underStep(s: MatchState, p: Player): boolean {
  const b = s.ball;
  p.under -= 1;
  if (b.owner >= 0 || b.held >= 0 || (b.y <= BALL_R + 0.02 && b.vy <= 0) || b.last !== p.i) { p.under = 0; return false; }
  const d = dirOf(p.team);
  face(p, p.overhead ? -d : d, 0, 0.3);
  const ux = b.x + (p.overhead ? d * 0.15 : -d * 0.3) - p.x, uz = b.z - p.z;
  moveBody(s, p, clamp(ux * 8, -RUN, RUN), clamp(uz * 8, -RUN, RUN), false);
  if (b.vy >= 0) return true;
  if (!p.overhead && p.juggles < 3 && canJuggle(s, p) && b.y < 0.8 && rnd(s) < 0.12) { juggle(s, p); return true; }
  const a = airPlan(s, p, p.overhead, true);
  if (a && airReady(a)) {
    startAir(s, p, a, airKick(s, p, a, 0.06 - s.skill[p.team] * 0.04, false));
    p.under = 0;
  }
  return true;
}

function outfield(s: MatchState, p: Player, chaser: boolean) {
  const b = s.ball;
  if (p.under > 0 && underStep(s, p)) return;
  if (b.owner === p.i) { onBall(s, p); return; }
  if (b.held >= 0) { shape(s, p); return; }
  const ours = b.owner >= 0 && s.players[b.owner].team === p.team;
  if ((chaser || b.to === p.i) && b.owner < 0 && b.held < 0 && (b.y > REACH_Y || b.vy > 1.5)) {
    const toGoal = dist(p.x, p.z, dirOf(p.team) * HALF_L, 0);
    const a = airPlan(s, p, toGoal < 14 && (s.tick >> 4) % 2 === 0);
    if (a) {
      if (airReady(a)) {
        const mid = dist(a.x, a.z, -dirOf(p.team) * HALF_L, 0) > 13 && dist(a.x, a.z, dirOf(p.team) * HALF_L, 0) > 16;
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
    if (o && s.set) { shape(s, p); return; }
    if (o) {
      const g = -dirOf(p.team) * HALF_L;
      const gx = g - o.x, gz = -o.z, gl = len(gx, gz) || 1;
      const shielded = dist(p.x, p.z, o.x, o.z) < dist(p.x, p.z, b.x, b.z) && segDist(p.x, p.z, b.x, b.z, o.x, o.z) < BODY_R * 1.8;
      const close = toBall(p, b) < TACKLE_FROM && !shielded;
      const still = len(o.vx, o.vz) < 1.2;
      if (p.tackleCool === 0) {
        if (close && rnd(s) < (still ? 0.04 : 0.007 + s.skill[p.team] * 0.01) && !(fromBehind(p, o) && inBox(p.team, p.x, p.z))) { startTackle(s, p); return; }
        // Not in his own box: a slide there gives away a penalty.
        if (!close && !still && !inBox(p.team, p.x, p.z) && slideLine(s, p) && rnd(s) < 0.005 + s.skill[p.team] * 0.006) { startSlide(s, p); return; }
      }
      if (shielded || (still && dist(p.x, p.z, o.x, o.z) < 3)) {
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
    const t = arrival(s, p);
    if (p.tackleCool === 0 && slideLine(s, p) && bestArrival(s, p.team === 0 ? 1 : 0) < t - 0.1 && rnd(s) < 0.02) { startSlide(s, p); return; }
    const [x, z] = ballAfter(b, t);
    runTo(s, p, x - p.hx * FOOT, z - p.hz * FOOT, RUN);
    return;
  }
  shape(s, p);
}

/** Where he stands off the ball: the back («фиксо») holds, the wingers wide, the pivot up front. */
function shape(s: MatchState, p: Player) {
  const b = s.ball, d = dirOf(p.team), gx = d * HALF_L;
  const holder = b.held >= 0 ? s.players[b.held] : b.owner >= 0 ? s.players[b.owner] : null;
  const attack = holder ? holder.team === p.team : b.lastTeam === p.team;
  const bx = b.x, bz = b.z, bs = bz > 0 ? 1 : -1;
  const flank = (p.slot === 2 ? -1 : 1) * d;
  let x: number, z: number;
  if (attack && holder && holder.gk && holder.team === p.team) {
    const own = -gx;
    if (p.slot === 1) { x = own + d * 6.5; z = -8; }
    else if (p.slot === 2) { x = own + d * 9.5; z = 8 * -d; }
    else if (p.slot === 4) { x = own + d * 12; z = 8 * d; }
    else { x = 0; z = 0; }
    for (const o of s.players) {
      if (o.team === p.team || o.gk) continue;
      const dd = dist(o.x, o.z, x, z);
      if (dd < 2.4 && dd > 0.01) { x += ((x - o.x) / dd) * (2.4 - dd) * 0.6; z += ((z - o.z) / dd) * (2.4 - dd) * 0.6; }
    }
  } else if (attack) {
    const wide = Math.abs(bz) > 5 && (gx - bx) * d < 13;
    if (p.slot === 1) {
      x = bx - d * 7.5;
      x = d > 0 ? Math.min(x, 3) : Math.max(x, -3);
      z = bz * 0.3;
    } else if (p.slot === 3) {
      if (wide) { x = gx - d * 3.2; z = bs * 0.8; }
      else { x = d > 0 ? Math.min(bx + 6, gx - 3.5) : Math.max(bx - 6, gx + 3.5); z = -bs * 1.5; }
    } else if (wide) {
      // Out wide in the last third: the winger on the ball's side supports, the other attacks the far post.
      const near = flank === bs;
      if (near) { x = bx - d * 2.5; z = bz - bs * 3; }
      else { x = gx - d * 5; z = -bs * 2.5; }
    } else {
      x = bx + d * 1.5;
      z = flank * 7.5;
    }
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
      const mx = own - mark.x, mz = -mark.z, ml = len(mx, mz) || 1;
      x = mark.x + (mx / ml) * 1.3; z = mark.z + (mz / ml) * 1.3;
    } else if (p.slot === 1) {
      x = own + (bx - own) * 0.35; z = bz * 0.4;
    } else {
      x = own + (bx - own) * 0.6; z = bz * 0.5 + (p.slot === 3 ? 0 : flank * 2.5);
    }
  }
  x = clamp(x, -HALF_L + 1.5, HALF_L - 1.5);
  z = clamp(z, -HALF_W + 1, HALF_W - 1);
  const far = dist(p.x, p.z, x, z);
  runTo(s, p, x, z, far > 3 ? RUN : JOG, !attack);
}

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

/** The AI taking a set piece: at goal when it's direct, else to the best man (into the box from a corner). */
function takeSet(s: MatchState, p: Player) {
  const set = s.set!, d = dirOf(p.team), gx = d * HALF_L;
  if (set.direct) {
    // Straight at goal: a free kick and a penalty are struck off the sand, never flicked up first.
    const k = s.players.find((q) => q.gk && q.team !== p.team)!;
    const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
    const plan = shotAt(s, p, side * (GOAL_HALF - 0.5 - rnd(s) * 0.6), 19 + rnd(s) * 5, 0.3 + rnd(s) * 1.4, 0.05 - s.skill[p.team] * 0.03);
    plan.how = set.kind === "penalty" ? How.Penalty : How.Free;
    startKick(s, p, plan);
    return;
  }
  let best: Player | null = null, top = -Infinity;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.gk) continue;
    const v = (m.x - p.x) * d * 0.15 + Math.min(openness(s, m), 5) * 0.6 - dist(p.x, p.z, m.x, m.z) * 0.05 - (dist(m.x, m.z, gx, 0) < 9 ? -1 : 0);
    if (v > top) { top = v; best = m; }
  }
  if (!best) { startKick(s, p, { kind: Kick.Clear, tx: d * 6, tz: rndN(s) * 5, speed: 0, vy: 0, to: -1 }); return; }
  if (set.kind === "corner" || dist(best.x, best.z, gx, 0) < 10) startKick(s, p, crossTo(s, p, best, rnd(s) < 0.6));
  else startKick(s, p, sandPass(s, p, best));
}

function onBall(s: MatchState, p: Player) {
  const b = s.ball, d = dirOf(p.team), skill = s.skill[p.team];
  if (s.set && s.set.taker === p.i) {
    p.vx = 0; p.vz = 0;
    if (s.phaseT > 20 + (p.i * 7) % 25 || s.phase === Phase.Shootout) takeSet(s, p);
    return;
  }
  const gx = d * HALF_L, toGoal = dist(p.x, p.z, gx, 0);
  let press = 9;
  for (const o of s.players) if (o.team !== p.team) press = Math.min(press, dist(o.x, o.z, p.x, p.z));
  p.think -= 1;
  const ready = p.think <= 0 && toBall(p, b) < REACH + 0.1 && b.y < REACH_Y;
  if (ready) {
    p.think = 4 + Math.floor((1 - skill) * 8);
    // In front of goal with a yard of room: up off the sand, to strike it in the air.
    if (toGoal < 17 && toGoal > 4.5 && press > 1.1 && (p.x - gx) * -d > 1 && rnd(s) < 0.55) {
      startLift(s, p);
      p.under = UNDER_WAIT;
      // His back to the goal, or near the posts with men about: over his head.
      p.overhead = p.hx * d < 0.3 || rnd(s) < 0.3;
      return;
    }
    const angle = Math.abs(p.z) / Math.max(1, Math.abs(gx - p.x));
    if (toGoal < 15 && angle < 1.4 && (p.x - gx) * -d > 0.5) {
      const want = toGoal < 7 ? 0.95 : toGoal < 10 ? 0.5 : toGoal < 13 ? 0.22 : 0.1;
      if (rnd(s) < want + (press < 1.6 ? 0.25 : 0)) {
        const k = s.players.find((q) => q.gk && q.team !== p.team)!;
        const side = k.z > 0.2 ? -1 : k.z < -0.2 ? 1 : rnd(s) < 0.5 ? -1 : 1;
        const err = 0.07 - skill * 0.05 + (press < 1.5 ? 0.02 : 0);
        // Off the sand: lower pace, it pops up off the bumps.
        startKick(s, p, shotAt(s, p, side * (GOAL_HALF - 0.55), 16 + rnd(s) * 6, 0.35 + rnd(s) * 1.1, err));
        return;
      }
    }
    if (Math.abs(p.z) > 3.5 && (gx - p.x) * d < 15) {
      let m: Player | null = null;
      for (const q of s.players) {
        if (q.team !== p.team || q.gk || q.i === p.i) continue;
        if (dist(q.x, q.z, gx, 0) < 10 && Math.abs(q.z) < 4.5 && (!m || openness(s, q) > openness(s, m))) m = q;
      }
      if (m && rnd(s) < 0.9) { startKick(s, p, crossTo(s, p, m, rnd(s) < 0.5)); return; }
    }
    let best: Player | null = null, top = -Infinity;
    for (const m of s.players) {
      if (m.team !== p.team || m.i === p.i || m.gk) continue;
      const md = dist(p.x, p.z, m.x, m.z);
      if (md < 3 || md > 24) continue;
      const v = (m.x - p.x) * d * 0.22 + Math.min(openness(s, m), 5) * 0.55 - md * 0.03 + (m.human ? 0.3 : 0);
      if (v > top) { top = v; best = m; }
    }
    const pressed = press < 2.2;
    const stuck = pressed && len(p.vx, p.vz) < 1.5;
    if (best && (pressed ? top > (stuck ? -3 : -0.5) : top > 1.9 && rnd(s) < 0.5)) {
      startKick(s, p, sandPass(s, p, best));
      return;
    }
    if (stuck && p.tackleCool === 0 && rnd(s) < 0.6) {
      let near: Player | null = null;
      for (const o of s.players) if (o.team !== p.team && (!near || dist(o.x, o.z, p.x, p.z) < dist(near.x, near.z, p.x, p.z))) near = o;
      if (near) { startFeint(s, p, p.hx * (near.z - p.z) - p.hz * (near.x - p.x) > 0 ? -1 : 1); return; }
    }
    if (stuck || (pressed && (p.x - -d * HALF_L) * d < 7)) {
      startKick(s, p, { kind: Kick.Clear, tx: d * 7, tz: rndN(s) * 6, speed: 0, vy: 0, to: -1 });
      return;
    }
  }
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
  let tx = gx - d * 2, tz = clamp(p.z * 0.6, -3, 3);
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const ox = o.x - p.x, oz = o.z - p.z, od = len(ox, oz);
    const ahead = (ox * (tx - p.x) + oz * (tz - p.z)) / (od * (dist(p.x, p.z, tx, tz) || 1) || 1);
    if (od < 3.5 && ahead > 0.3) {
      const sideways = -ox * (tz - p.z) + oz * (tx - p.x) > 0 ? -1 : 1;
      tx = p.x + (tx - p.x) * 0.4 - oz * sideways * 1.2;
      tz = p.z + (tz - p.z) * 0.4 + ox * sideways * 1.2;
    }
  }
  const ex = tx - p.x, ez = tz - p.z, el = len(ex, ez) || 1;
  if (el < 3) { tx = p.x + (ex / el) * 3; tz = p.z + (ez / el) * 3; }
  const pace = press > 3 ? DRIBBLE : DRIBBLE - 0.8;
  const bx = b.x - p.x, bz = b.z - p.z, bl = len(bx, bz) || 1;
  const off = (bx * p.hx + bz * p.hz) / bl;
  // Off his foot: straight onto it, briskly (no easing in), so the ball is never left a stride ahead.
  if (bl > FOOT + TOUCH_AT || (off < 0.3 && bl > 0.45)) {
    const want = Math.min(pace, 1.6 + bl * 3);
    moveBody(s, p, (bx / bl) * want, (bz / bl) * want, false);
    return;
  }
  runTo(s, p, clamp(tx, -HALF_L + 1, HALF_L - 1), clamp(tz, -HALF_W + 1, HALF_W - 1), pace);
}

// --- the human ------------------------------------------------------------------------------------

function humanSwitch(s: MatchState, input: Input, me: Player) {
  const b = s.ball;
  if (s.set) return;
  const ours = (b.owner >= 0 && s.players[b.owner].team === 0) || (b.held >= 0 && s.players[b.held].team === 0);
  if (input.press?.k === "switch") {
    let best = -1, top = Infinity;
    for (const p of s.players) {
      if (p.team !== 0 || p.gk || p.i === me.i) continue;
      const d = dist(p.x, p.z, b.x, b.z);
      if (d < top) { top = d; best = p.i; }
    }
    if (best >= 0) setUser(s, best);
    return;
  }
  if (b.to >= 0 && s.players[b.to].team === 0 && !s.players[b.to].gk && b.to !== me.i) { setUser(s, b.to); return; }
  // Under his own lifted ball: he stays the man.
  if (b.last === me.i && b.owner < 0 && b.y > BALL_R + 0.05) return;
  if (!ours && b.owner !== me.i && s.tick % 12 === 0 && me.act === Act.None) {
    let best = me.i, top = Infinity;
    for (const p of s.players) {
      if (p.team !== 0 || p.gk) continue;
      const t = arrival(s, p) + (p.i === me.i ? -0.25 : 0);
      if (t < top) { top = t; best = p.i; }
    }
    if (best !== me.i) setUser(s, best);
  }
}

/** A press waiting for the ball: struck as soon as it's there (in the air, or at his feet). */
function queued(s: MatchState, p: Player, aimX: number, aimZ: number, sl = 0, uz = 0): boolean {
  const b = s.ball;
  p.queue -= 1;
  if (b.owner >= 0 || b.held >= 0) { p.queue = 0; return false; }
  const toGoal = dist(p.x, p.z, dirOf(p.team) * HALF_L, 0);
  const own = b.last === p.i && p.juggles > 0;
  const a = airPlan(s, p, !p.queuePass && toGoal < 15, own);
  if (a && airReady(a)) { p.queue = 0; startAir(s, p, a, airKick(s, p, a, 0.04, p.queuePass, [aimX, aimZ])); return true; }
  if (toBall(p, b) < REACH + 0.35 && b.y < REACH_Y + 0.2 && !own) {
    p.queue = 0;
    if (p.queuePass) {
      const m = aimedMate(s, p, aimX, aimZ);
      if (m) { startKick(s, p, sandPass(s, p, m)); return true; }
      return false;
    }
    startKick(s, p, firstTimeShot(s, p, p.queuePower, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
    return true;
  }
  return false;
}

/** A shot at goal off the sand: aimed across with the stick (±1), else the corner the keeper isn't in. */
/** Where the human's free kick or penalty goes across the goal mouth: the stick up / down the screen
 * aims at a post, let go in the middle; untouched — the far side from the keeper. */
export function setAim(s: MatchState, mz: number, sl: number): number {
  const set = s.set;
  if (!set) return 0;
  if (sl > 0.2) return clamp(mz * 1.3, -1, 1) * (GOAL_HALF - 0.4);
  const k = s.players.find((q) => q.gk && q.team !== set.team)!;
  return (k.z > 0 ? -1 : 1) * (GOAL_HALF - 0.6);
}

function firstTimeShot(s: MatchState, p: Player, power: number, aimSide: number): PlannedKick {
  const k = s.players.find((q) => q.gk && q.team !== p.team)!;
  const aim = aimSide || (k.z > 0 ? -1 : 1);
  const pw = clamp(power, 0, 1);
  return shotAt(s, p, aim * (GOAL_HALF - 0.6), 16 + pw * 8, 0.3 + pw * 1.3, 0.03 + pw * pw * 0.05);
}

export function attacking(s: MatchState, team: 0 | 1): boolean {
  const b = s.ball;
  if (s.phase === Phase.Kickoff) return s.kickoffTeam === team;
  if (s.set) return s.set.team === team;
  if (b.held >= 0) return s.players[b.held].team === team;
  if (b.owner >= 0) return s.players[b.owner].team === team;
  if (b.to >= 0) return s.players[b.to].team === team;
  return b.lastTeam === team && b.since < 90 && bestArrival(s, team) <= bestArrival(s, team === 0 ? 1 : 0);
}

function human(s: MatchState, p: Player, input: Input) {
  const b = s.ball;
  const sl = len(input.mx, input.mz);
  const ux = sl > 0.05 ? input.mx / Math.max(1, sl) : 0, uz = sl > 0.05 ? input.mz / Math.max(1, sl) : 0;
  const onIt = b.owner === p.i;
  const press = input.press;
  const aimX = sl > 0.2 ? ux : p.hx, aimZ = sl > 0.2 ? uz : p.hz;
  // Taking a set piece: he stands at the ball, the stick aims, the buttons kick.
  if (s.set && s.set.taker === p.i) {
    moveBody(s, p, 0, 0, false);
    if (!s.set.direct && sl > 0.3) face(p, ux, uz, 0.15);
    if (!press) return;
    if (press.k === "lift" && !s.set.direct) { startLift(s, p); return; }
    if (s.set.direct && press.k === "aim") {
      // Swiped: where it crosses the line and how hard; too hard is less sure.
      const pw = clamp(press.power, 0, 1);
      const plan = shotAt(s, p, clamp(press.z, -GOAL_HALF - 2, GOAL_HALF + 2), 16 + pw * 10, clamp(press.y, 0.12, 4), 0.006 + pw * pw * 0.022);
      plan.how = s.set.kind === "penalty" ? How.Penalty : How.Free;
      startKick(s, p, plan);
      return;
    }
    if (s.set.direct && press.k === "shot") {
      const pw = clamp(press.power, 0, 1);
      const plan = shotAt(s, p, setAim(s, input.mz, sl), 17 + pw * 8, 0.35 + pw * 1.4, 0.015 + pw * pw * 0.03);
      plan.how = s.set.kind === "penalty" ? How.Penalty : How.Free;
      startKick(s, p, plan);
      return;
    }
    if (press.k === "pass" || press.k === "shot") {
      const m = aimedMate(s, p, aimX, aimZ);
      if (!m) return;
      const inBoxNow = dist(m.x, m.z, dirOf(p.team) * HALF_L, 0) < 10;
      startKick(s, p, press.k === "shot" || s.set.kind === "corner" ? (inBoxNow ? crossTo(s, p, m, true) : passTo(s, p, m, true)) : sandPass(s, p, m));
    }
    return;
  }
  p.sprint = input.sprint;
  const top = onIt ? (input.sprint ? DRIBBLE_SPRINT : DRIBBLE) : input.sprint ? SPRINT : RUN;
  // «Подброс»: on the ball — up off the sand; a dropping ball of his — kept up.
  if (press?.k === "lift") {
    if (onIt && toBall(p, b) < REACH + 0.2) { startLift(s, p); return; }
    if (canJuggle(s, p)) { juggle(s, p); return; }
  }
  // A strike pressed for a ball still on its way: it waits a moment for it and goes first time.
  const coming = b.owner < 0 && b.held < 0 && (b.to === p.i || b.lastTeam === p.team || toBall(p, b) < 4);
  if (press && (press.k === "shot" || press.k === "pass") && !onIt && coming
    && (b.y > REACH_Y || b.vy > 1.5 || toBall(p, b) >= REACH + 0.35)) {
    p.queue = 40; p.queuePass = press.k === "pass"; p.queuePower = press.k === "shot" ? press.power : 0.6;
  }
  if (p.queue > 0 && queued(s, p, aimX, aimZ, sl, uz)) return;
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
    if (press.k === "tackle" && !onIt && p.tackleCool === 0) {
      if (toBall(p, b) < TACKLE_FROM) { startTackle(s, p); return; }
      if (toBall(p, b) < SLIDE_TO + 0.4 && b.held < 0) { startSlide(s, p); return; }
    }
    if ((press.k === "pass" || press.k === "shot") && (onIt || near)) {
      if (press.k === "pass") {
        const m = aimedMate(s, p, aimX, aimZ);
        if (m && press.loft) {
          const inBoxNow = dist(m.x, m.z, dirOf(p.team) * HALF_L, 0) < 10;
          startKick(s, p, inBoxNow ? crossTo(s, p, m, true) : passTo(s, p, m, true));
          return;
        }
        if (m) { startKick(s, p, sandPass(s, p, m)); return; }
      } else {
        startKick(s, p, firstTimeShot(s, p, press.power, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
        return;
      }
    }
  }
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
