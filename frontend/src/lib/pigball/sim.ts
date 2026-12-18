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
  Act, BALL_R, BOX_D, BREED_BEAR, BREED_NINJA, BREED_HIPPO, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_MAN, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, BOX_HALF, Gait, STRIDE, GOAL_H, GOAL_HALF, GOLDEN_SECONDS, GRAVITY, HALF_L, HALF_W, HZ, How, Kick, MATCH_SECONDS, PLAYERS, Phase, GROUND_ROLL, SIDE, TICK,
  clamp, dirOf, dist, goalLine, len, onIce, rightOnly, rnd, rndN, rollSpeed, rollTime, segDist, stepBall, touchAt,
  type Ball, type MatchState, type PlannedKick, type Player, type Setup,
} from "./core";
import { ICE_GRIP, newTraps, stepTraps } from "./traps";
import { ROUND_HIT, punchHit, startFart, superFart, fartHangs, stepGas, aiMischief, dropFridge, stepFridge, stepChain, throwChain, CHAIN_RANGE, newCritters, punchHits, roundhouseHits, startPunch, startRoundhouse, stepCritters, stepTomatoes, throwTomato } from "./extras";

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
  | { k: "boot" }
  /** «Пук»: a gas cloud left behind him (a few a match). */
  | { k: "fart" };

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
/** Running with it, the stick right out (m/s): a jog with the ball, as it's done in a real match
 * — clearly slower than sprinting with it (`DRIBBLE_SPRINT`), the ball knocked on further. */
const DRIBBLE = 4.5;
const DRIBBLE_SPRINT = 6.5;
const STAGGER_PACE = 1.2;
const GK_PACE = 4.6;
/** How fast he changes pace (m/s²) speeding up and slowing down. */
const ACCEL = 17;
const DECEL = 20;
/** Per tick, how far his facing turns to the way he runs. */
const TURN = 0.28;
/** Footwork on the ball. The ball is a ball: it rolls and slows on the sand by itself, and his foot
 * only ever pushes it — nothing pulls it back to him, nothing carries it along a line. The pushing
 * foot is this far ahead of his centre and this far to its side, and plays it within this of it.
 * Under `WALK_CARRY` m/s he walks it (a soft push every step, both feet); at a run he dribbles it,
 * short quick steps, his right foot once a stride; over `SPRINT_FROM` he runs with it, both feet. */
const FOOT_LEAD = 0.42;
const FOOT_SIDE = 0.11;
const FOOT_REACH = 0.45;
const WALK_CARRY = 2.4;
const SPRINT_FROM = 6.1;
/** How far beyond his foot at the next footfall a push sends it (m), walking it / running /
 * sprinting: it reaches his foot still rolling, just ahead, and the foot plays it on. As in
 * EA FC / PES: walking it, the ball never leaves his foot; at a run a short touch; sprinting, a
 * longer one out in front (pace for control — a defender can nip in between touches). */
const PUSH_LEAD = [0, 0, 0.05, 0.55];
/** A cut keeps this share of his pace, at the gentlest cut (`CUT_COS`) and right round
 * (`DRAG_COS`): the sharper the turn with the ball, the more it checks him (EA FC's agility). */
const CUT_KEEP = 0.75;
const CUT_KEEP_SHARP = 0.45;
/** A cut sharper than this (cos, ~85°) is played with the inside of the far foot. */
const SHARP_COS = 0.1;
/** The stick turned with the ball this near his foot (m, a stride's reach): he plays it the new way
 * at once, as in EA FC — not run on after it first. */
const CUT_REACH = 0.75;
/** A dribbling touch that hands the ball to his other foot. */
const FOOT_SWAP = 0.12;
/** Sprinting with it, under this pace (m/s) a touch is still a knock-on to get going. */
const KNOCK_BELOW = 6.6;
/** Room (m) round him and ahead in which he runs it with a touch every other stride. */
const OPEN_R = 4;
/** An opponent this near the line of a pass (m) shuts it, all the more the nearer. */
const LANE_SHUT = 1.1;
/** A pass to one of theirs is cut out only by a man at the ball this much sooner (s) than him. */
const INTERCEPT_EDGE = 0.3;
/** «Пас и открывайся»: the human's run on after his ground pass — ticks, metres on. */
const GO_TICKS = 80;
const GO_ON = 6;
/** A dive's ball slower than this (m/s) is held, not turned away; he lies with it, then gets up. */
const DIVE_HOLD = 14;
/** Combos: a shot within this many ticks of a trick's end / of taking a team-mate's pass; the super's charge it earns. */
const COMBO_FEINT = 45;
const COMBO_ONETOUCH = 24;
const COMBO_POWER = 0.2;
/** A dive that's beaten: across his goal this slowly (m/s), against 5.2 for one that gets there. */
const DIVE_SHORT = 2;
const DIVE_HOLD_TICKS = 110;
/** Harder than DIVE_HOLD, up to this, a dive holds it with a chance falling from DIVE_HOLD_CHANCE. */
const DIVE_HOLD_MAX = 26;
const DIVE_HOLD_CHANCE = 0.6;
/** Down after a dive that turned it away: this long getting up (ticks). */
const GK_GETUP = 36;
/** The keeper's punt out of his hands, a tap to «Выбить» held full: how far (m). */
const PUNT_MIN = 12;
const PUNT_MAX = 30;
/** Ticks from «Выбить» to his foot on the ball: the drop onto the foot. */
const PUNT_WIND = 30;
/** In space, the touch out this much (m) further: the ball rolls on a little ahead of him. */
const OPEN_LEAD = 0.2;
/** A cut: the ball still going one way, he another (cos under this) with it at his foot — he plants
 * and plays it the new way at once (his run checked a little). */
const CUT_COS = 0.5;
/** The stick right round (cos under this) with it at his foot: a drag-back under his sole. */
const DRAG_COS = -0.5;
/** A ground pass arrives at least this quick (m/s), and leaves at least this quick: firm, to the
 * feet, never a ball that dies on its way (EA FC / PES: a short pass is still a crisp one). */
const PASS_END = 11.5;
const PASS_MIN = 13.5;
/** The computer's passes: a touch softer (its men come to meet them, the game's balance was tuned so). */
const AI_PASS_END = 8.5;
const AI_PASS_MIN = 10.5;
/** A directional first touch: the ball turned this quick (m/s) the new way, just ahead of his boot
 * (he stays on it); let run across him with a sway, a little quicker. He's moving off that way himself. */
const TOUCH_OFF = 3.2;
/** A first touch: he kills a ball up to this pace (relative to his own); a harder one comes off him. */
const CONTROL_MAX = 17;
/** The human's man on a loose ball: this much harder (m/s) still taken in. */
const HUMAN_CONTROL = 8;
/** A ball run onto rolls on at this share of his carrying pace (it stays in front of him). */
const TAKE_PACE = 1;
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
/** A first-time pass: the ball stopped on his foot, played on this quickly (ticks). */
const WIND_ONE = 4;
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
      act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, carry: 0, foot: 0, skip: 0, go: 0, goX: 0, goZ: 0,
      gait: 0, cyc: 0, cycPrev: 0, wantX: 0, wantZ: 0, wantV: 0,
      tackleCool: 0, diveSide: 0, diveGood: false, slid: false, feintSide: 0, queue: 0, queuePass: false, queueX: 0, queueZ: 0, queuePower: 0, scissor: 0, feintAt: -1, gotAt: -1,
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
    lastMx: [0, 0], lastMz: [0, 0], lockX: [0, 0], lockZ: [0, 0], lockT: [0, 0], recvX: [0, 0], recvZ: [0, 0],
    critters: [], tomatoes: [], fists: [0, 0], ammo: [0, 0], snowballs: [0, 0], boots: [0, 0], farts: [0, 0], gas: [], bats: [false, false],
    ice: [], roll: GROUND_ROLL[setup.ground ?? "sand"], wave: -1, waveT: -1, fridge: null, chain: null,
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
  // Nothing in flight or hanging about carries over the goal into the restart.
  s.tomatoes = []; s.gas = [];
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
    Object.assign(p, { x, z, vx: 0, vz: 0, hx: d, hz: 0, act: Act.None, actT: 0, actLen: 0, kick: null, touchCool: 0, carry: 0, skip: 0, go: 0, tackleCool: 0, think: 10, sprint: false, queue: 0 });
  }
  if (s.user >= 0) setUser(s, team === 0 ? 3 : 2);
  if (s.user1 >= 0) setUser(s, SIDE + (team === 1 ? 3 : 2));
  s.ev.push({ t: "kickoff" });
}

/** The man a human plays on `team` (−1: none). */
export const userOf = (s: MatchState, team: number) => (team === 0 ? s.user : s.user1);

/** After a switch the old thumb steers nobody for at most this long (~0.35 s). */
const LOCK_TICKS = 21;

function setUser(s: MatchState, i: number) {
  const p = s.players[i], was = userOf(s, p.team);
  if (was >= 0) s.players[was].human = false;
  if (was !== i) {
    const t = p.team;
    s.lockX[t] = s.lastMx[t]; s.lockZ[t] = s.lastMz[t]; s.lockT[t] = s.tick + LOCK_TICKS;
    s.recvX[t] = 0; s.recvZ[t] = 0;
  }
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
    if (p.go > 0) p.go -= 1;
    if (p.carry > 0) p.carry = s.ball.owner === p.i ? p.carry - 1 : 0;
    if (p.tackleCool > 0) p.tackleCool -= 1;
  }
  // The human's man with the stick let go (and no button): he plays by himself like the rest —
  // goes for the ball, presses its man — until the stick moves again.
  // And a pass (a cross, a lob) on its way to him: he goes to meet it by himself, whatever the
  // stick says — steered, he ran past the ball or stopped short of it.
  // The thumb still down from before a switch steers nobody until it lifts or turns (or a moment
  // passes, unless a pass is on its way to him); a fresh stick during the pass picks his first touch.
  const idleOf = (team: 0 | 1) => {
    const inp = inputs[team], u = userOf(s, team);
    if (!inp || u < 0) return false;
    // (A first-time strike pressed for it: he's the human's to play, not on his own.)
    const receiving = b.to === u && b.owner < 0 && b.held < 0 && !inp.press && s.players[u].queue === 0;
    const sl = len(inp.mx, inp.mz);
    if (s.lockX[team] !== 0 || s.lockZ[team] !== 0) {
      const lk = len(s.lockX[team], s.lockZ[team]) || 1;
      if (sl < 0.2 || (inp.mx * s.lockX[team] + inp.mz * s.lockZ[team]) / (sl * lk) < 0.8 || (s.tick >= s.lockT[team] && !receiving)) {
        s.lockX[team] = 0; s.lockZ[team] = 0;
      }
    }
    const locked = s.lockX[team] !== 0 || s.lockZ[team] !== 0;
    if (receiving && !locked && sl > 0.3) { s.recvX[team] = inp.mx / sl; s.recvZ[team] = inp.mz / sl; }
    else if (!receiving) { s.recvX[team] = 0; s.recvZ[team] = 0; }
    return receiving || (locked && b.owner !== u && !inp.press)
      || (sl < 0.2 && !inp.press && !inp.chase && b.owner !== u && s.players[u].queue === 0);
  };
  const idles: [boolean, boolean] = [idleOf(0), idleOf(1)];
  for (const team of [0, 1] as const) {
    const inp = inputs[team];
    s.lastMx[team] = inp ? inp.mx : 0; s.lastMz[team] = inp ? inp.mz : 0;
  }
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
  jostle(s);
  stepTraps(s);
  stepFridge(s);
  stepChain(s);
  stepCritters(s);
  stepTomatoes(s);
  stepGas(s);
  playBall(s);
  for (const p of s.players) stride(p);
  if (b.held < 0 && b.owner >= 0) { footwork(s); keepClose(s); }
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
  // Or one scored while the hippo's big cloud still hangs about: his.
  const farted = !fridged && !chained && fartHangs(s, team);
  const sb = b.fire ? undefined : fridged ? BREED_BEAR : chained ? BREED_NINJA : farted ? BREED_HIPPO : undefined;
  s.ev.push({ t: "goal", team, p, golden: s.golden, kind: b.kind, sup: b.fire || fridged || chained || farted, how: b.how, ...(sb !== undefined ? { sb } : {}) });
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
  // His own ball out of reach of his feet: wherever he means to take it, he gets to it first (a
  // footballer turns with the ball at his foot, not away from it).
  const ball = s.ball;
  if (ball.owner === p.i) { p.wantX = top > 0.5 ? wx / top : 0; p.wantZ = top > 0.5 ? wz / top : 0; p.wantV = top; }
  if (ball.owner === p.i && p.act === Act.None && top > 0.5 && ball.y < 0.45) {
    const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
    const ux = v > 0.5 ? p.vx / v : p.hx, uz = v > 0.5 ? p.vz / v : p.hz;
    const bx = ball.x + ball.vx * 0.12 - (p.x + ux * FOOT_LEAD), bz = ball.z + ball.vz * 0.12 - (p.z + uz * FOOT_LEAD);
    const bl = Math.sqrt(bx * bx + bz * bz);
    if (bl > 0.5 && (bx * wx + bz * wz) / (bl * top) < 0.9) { wx = (bx / bl) * top; wz = (bz / bl) * top; }
  }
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
    // (The human's man takes a bouncing ball on the way up too — on his thigh or chest.)
    else if (b.y <= TRAP_Y && b.vy <= (p.human ? 3 : 0.5) && !p.gk) d = Math.max(0, dist(p.x, p.z, b.x, b.z) - 0.2);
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
    touched(s, p);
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
  // A pass meant for him is a pass he's ready for: only a really heavy one comes off him.
  // The human's man going for a loose ball (off the post, a block, a clearance) means to have it:
  // he cushions it like a pass meant for him — and only the excess over that risks it coming off.
  const most = b.to === p.i ? CONTROL_MAX + 7 : p.human ? CONTROL_MAX + HUMAN_CONTROL : CONTROL_MAX;
  if (rel > most && rnd(s) < Math.min(0.75, (rel - most) / 6)) {
    // Too hard: it comes off him.
    const k = 0.35 + rnd(s) * 0.2;
    b.vx = -b.vx * k + rndN(s) * 2; b.vz = -b.vz * k + rndN(s) * 2;
    if (b.vy < 1) b.vy = 1 + rnd(s) * 1.5;
    touched(s, p);
    p.touchCool = 18;
    s.ev.push({ t: "touch", p: p.i });
    return;
  }
  // A pass to him: the first touch goes into space — the way the human's stick pointed as it came,
  // else the open way (forward if it can be). Along the ball's own run he lets it go across him
  // with a sway of the body and goes with it.
  const t = p.team, mine = userOf(s, t) === p.i && (s.recvX[t] !== 0 || s.recvZ[t] !== 0);
  const open = mine || (b.to === p.i && !p.gk);
  const [ux, uz] = mine ? [s.recvX[t], s.recvZ[t]] : open ? spaceDir(s, p) : wantDir(p);
  if (mine) { s.recvX[t] = 0; s.recvZ[t] = 0; }
  if (open) { p.hx = ux; p.hz = uz; }
  if (b.y > REACH_Y) {
    // On his chest: it drops dead in front of him.
    b.vx = p.vx * 0.9 + ux * 0.5; b.vz = p.vz * 0.9 + uz * 0.5; b.vy = -0.6; b.curl = 0; b.fire = false;
    touched(s, p);
    b.owner = p.i;
    p.touchCool = 14;
    if (b.to >= 0 && s.players[b.to].team === p.team) { s.teams[p.team].passes += 1; charge(s, p.team, POWER_PASS); p.gotAt = s.tick; }
    b.to = -1;
    if (userOf(s, p.team) >= 0 && !p.gk) setUser(s, p.i);
    s.ev.push({ t: "trap", p: p.i, high: true });
    return;
  }
  // Cushioned: the pace taken off, it stays with him. Turned into space: one push, from where it
  // is, the new way to just past his next stride — it rolls there and slows by itself — and he goes
  // off after it.
  const bv = len(b.vx, b.vz) || 1, run = (b.vx * ux + b.vz * uz) / bv;
  b.vy = 0; b.y = BALL_R; b.curl = 0; b.fire = false;
  if (open) {
    const go = Math.max(TOUCH_OFF, (p.vx * ux + p.vz * uz));
    p.vx = ux * go; p.vz = uz * go;
    const t = run > 0.5 ? 0.38 : 0.45;
    pushTo(b, p.x + ux * (go * t + FOOT_LEAD + 0.15), p.z + uz * (go * t + FOOT_LEAD + 0.15), t, s.roll);
    p.carry = mine || p.human ? 24 : 0;
  } else {
    // Run onto (a still ball, a loose one): taken in his stride at the pace he'll carry it — not
    // knocked on at his full running speed, a couple of metres clear of him.
    // (His own knock caught up with keeps its pace: that's his dribble, not a new ball; the AI's
    // men keep their old way.)
    const v = len(p.vx, p.vz);
    if (b.last === p.i || !p.human) { b.vx = p.vx + ux * (v > 1 ? 0.9 : 0.25); b.vz = p.vz + uz * (v > 1 ? 0.9 : 0.25); }
    else {
      const carry = Math.min(v, p.sprint ? DRIBBLE_SPRINT : DRIBBLE);
      const go = carry > 1 ? carry * TAKE_PACE + 0.3 : 0.25;
      b.vx = ux * go; b.vz = uz * go;
    }
  }
  touched(s, p);
  b.owner = p.i;
  p.touchCool = 6;
  if (b.to >= 0 && s.players[b.to].team === p.team) { s.teams[p.team].passes += 1; charge(s, p.team, POWER_PASS); p.gotAt = s.tick; }
  b.to = -1;
  if (userOf(s, p.team) >= 0 && !p.gk) setUser(s, p.i);
  // The sway: to the side the ball goes off (across the ball's run).
  const side = (b.vx * uz - b.vz * ux) / bv > 0 ? -1 : 1;
  s.ev.push(open && run > -0.2 ? { t: "trap", p: p.i, sway: side } : { t: "trap", p: p.i });
}

/** Sixteen ways round, no trigonometry: (cos, sin) of k × 22.5°. */
const ROSE: ReadonlyArray<readonly [number, number]> = (() => {
  const a = 0.9238795, c = 0.7071068, e = 0.3826834;
  const q: [number, number][] = [[1, 0], [a, e], [c, c], [e, a]];
  const out: [number, number][] = [];
  for (let r = 0; r < 4; r++) for (const [x, z] of q) out.push(r === 0 ? [x, z] : r === 1 ? [-z, x] : r === 2 ? [-x, -z] : [z, -x]);
  return out;
})();

/** The open way for a first touch: away from their men, forward when it can be, with the ball's
 * run rather than back against it, inside the boards. */
function spaceDir(s: MatchState, p: Player): [number, number] {
  const b = s.ball, d = dirOf(p.team);
  const bv = len(b.vx, b.vz) || 1, bx = b.vx / bv, bz = b.vz / bv;
  let best: [number, number] = [d, 0], top = -Infinity;
  for (const [ux, uz] of ROSE) {
    const px = p.x + ux * 2.5, pz = p.z + uz * 2.5;
    if (Math.abs(px) > HALF_L - 0.8 || Math.abs(pz) > HALF_W - 0.8) continue;
    let near = 6;
    for (const o of s.players) {
      if (o.team === p.team) continue;
      near = Math.min(near, dist(o.x, o.z, px, pz), dist(o.x, o.z, p.x + ux * 1.2, p.z + uz * 1.2) + 0.4);
    }
    const with_ = ux * bx + uz * bz;
    const v = near + ux * d * 1.3 + with_ * 0.7 - (with_ < -0.5 ? 2 : 0);
    if (v > top) { top = v; best = [ux, uz]; }
  }
  return best;
}

/** Nobody of theirs within `OPEN_R` of him or of where he's going: room to knock it on. */
function clear(s: MatchState, p: Player, ux: number, uz: number): boolean {
  for (const o of s.players) {
    if (o.team === p.team || o.gk) continue;
    if (dist(o.x, o.z, p.x, p.z) < OPEN_R || dist(o.x, o.z, p.x + ux * OPEN_R, p.z + uz * OPEN_R) < OPEN_R) return false;
  }
  return true;
}

/** The gait and the stride cycle: the ground he covers moves his legs on. */
function stride(p: Player) {
  p.cycPrev = p.cyc;
  const v = len(p.vx, p.vz);
  p.gait = v < 0.5 ? Gait.Still
    : v < (p.gait === Gait.Walk ? WALK_CARRY : WALK_CARRY - 0.3) ? Gait.Walk
      : v > (p.gait === Gait.Sprint ? 5.6 : SPRINT_FROM) ? Gait.Sprint : Gait.Run;
  // Standing, his feet together: a stride starts afresh (its first step off is a touch).
  if (p.gait === Gait.Still) { p.cyc = 0; return; }
  p.cyc += (v * TICK) / STRIDE[p.gait];
  if (p.cyc >= 1) p.cyc -= 1;
}

/** How far (m) he goes in `t` s from pace `v` speeding up (ACCEL) to `top` and holding it there. */
function runOut(v: number, top: number, t: number): number {
  if (top <= v) return v * t;
  const ta = (top - v) / ACCEL;
  return t <= ta ? v * t + (ACCEL * t * t) / 2 : v * ta + (ACCEL * ta * ta) / 2 + top * (t - ta);
}

/** Seconds to his next footfall (either foot) at pace `v`. */
function nextFootfall(p: Player, v: number): number {
  const a = touchAt(p.gait, false), b = touchAt(p.gait, true);
  const da = a - p.cyc + (a <= p.cyc + 0.02 ? 1 : 0), db = b - p.cyc + (b <= p.cyc + 0.02 ? 1 : 0);
  return clamp(((rightOnly(p.gait) ? da : Math.min(da, db)) * STRIDE[p.gait]) / v, 0.15, 0.7);
}

/** The cycle passed `t` this tick. */
const crossed = (a: number, b: number, t: number) => (a <= b ? a < t && t <= b : t > a || t <= b);

/** Sends the ball rolling from where it is to (x, z), getting there in `t` s on the sand's own
 * slowing (it arrives with pace still on it, then rolls on a little). */
function pushTo(b: Ball, x: number, z: number, t: number, roll: number) {
  const dx = x - b.x, dz = z - b.z, d = len(dx, dz);
  if (d < 0.02) { b.vx = 0; b.vz = 0; return; }
  const v0 = d / t + (roll * t) / 2;
  b.vx = (dx / d) * v0; b.vz = (dz / d) * v0;
}

/** His feet and the ball he has (on the ground; he's not kicking, tricking, falling). Only at a
 * footfall of his stride — the frame his foot swings through it in the picture — and only with
 * the ball at that foot, does he push it: on, to just past where his next footfall will be, and
 * it rolls there by itself. A ball ahead running faster than him he leaves alone; one he can't get
 * a foot to rolls on (he chases it, or loses it). Turning with it at his foot he plants and plays it
 * the new way at once; standing, he stops it under his sole where it is. */
function footwork(s: MatchState) {
  const b = s.ball, p = s.players[b.owner];
  // Setting off over it, the first step is a touch even just after he's stopped it.
  const setOff = p.cycPrev === 0 && p.cyc > 0;
  if (p.act !== Act.None || b.y > 0.45 || s.phase !== Phase.Play || (p.touchCool > 0 && !setOff)) return;
  // A ball someone else touched last is a new ball: no stride to let go by.
  if (b.last !== p.i) p.skip = 0;
  const v = len(p.vx, p.vz);
  // His run, and the way he means to take it (they differ while he turns).
  const ux = v > 0.5 ? p.vx / v : p.hx, uz = v > 0.5 ? p.vz / v : p.hz;
  const wl = len(p.wantX, p.wantZ), wx = wl > 0.5 ? p.wantX : ux, wz = wl > 0.5 ? p.wantZ : uz;
  const bs = len(b.vx, b.vz);
  // The stick right round with it at his foot: his sole on it, he rolls it back under him and turns
  // with it — no loop round the ball.
  if (p.wantV > 0.5 && wl > 0.5 && ux * wx + uz * wz < DRAG_COS
    && dist(b.x, b.z, p.x + ux * FOOT_LEAD, p.z + uz * FOOT_LEAD) < 0.6) {
    // To where his foot will be once he's off the new way (from a step, speeding up as he goes).
    const t = 0.45, at = runOut(0.8, p.wantV, t) + FOOT_LEAD;
    pushTo(b, p.x + wx * at, p.z + wz * at, t, s.roll);
    p.vx = wx * 0.8; p.vz = wz * 0.8;
    p.touchCool = 16;
    touched(s, p);
    s.ev.push({ t: "touch", p: p.i, drag: true, foot: p.foot });
    return;
  }
  if (p.gait === Gait.Still) {
    if (bs > 0.3 && dist(b.x, b.z, p.x + p.hx * FOOT_LEAD, p.z + p.hz * FOOT_LEAD) < 0.5) {
      b.vx *= 0.15; b.vz *= 0.15;
      p.touchCool = 6;
      touched(s, p);
      s.ev.push({ t: "touch", p: p.i });
    }
    return;
  }
  // Walking or sprinting it, every step, both feet; dribbling it, his right once a stride.
  const both = !rightOnly(p.gait);
  // Setting off from standing over it: the first step is a touch.
  const off = setOff;
  let right = off || crossed(p.cycPrev, p.cyc, touchAt(p.gait, false));
  // In space, the footfall after a touch goes by without one (the ball's rolling on ahead).
  if (right && !off && p.skip > 0) { p.skip -= 1; right = false; }
  const left = both && !off && crossed(p.cycPrev, p.cyc, touchAt(p.gait, true));
  const atFoot = dist(b.x, b.z, p.x + ux * FOOT_LEAD, p.z + uz * FOOT_LEAD);
  // The ball going one way, he wanting another: with it at his foot, he plays it the new way now.
  const cut = atFoot < CUT_REACH && (bs > 0.8 ? (b.vx * wx + b.vz * wz) / bs : ux * wx + uz * wz) < CUT_COS;
  if (!right && !left && !cut) return;
  // The foot that plays it: beside his line, his right or his left — out in front of him, or under
  // him (a ball he's caught up with is played from under his body, the foot reaching back for it).
  const side = left || (!both && p.foot === 1) ? -1 : 1;
  const fx = p.x + ux * FOOT_LEAD - uz * FOOT_SIDE * side, fz = p.z + uz * FOOT_LEAD + ux * FOOT_SIDE * side;
  const ahead = (b.x - p.x) * ux + (b.z - p.z) * uz, across = Math.abs((b.z - p.z) * ux - (b.x - p.x) * uz);
  // A ball he's just run past, still rolling his way (laid off a turn, slower than his run): the
  // foot reaches back for it and plays it on again instead of his stopping to wait for it.
  const passed = (b.vx * ux + b.vz * uz) > 0.8 && v > (b.vx * ux + b.vz * uz) ? -0.6 : -0.25;
  const under = ahead > passed && ahead < FOOT_LEAD && across < 0.35;
  if (!under && dist(b.x, b.z, fx, fz) > (cut ? CUT_REACH : FOOT_REACH)) return;
  if (!cut && ahead > FOOT_LEAD + 0.3 && b.vx * ux + b.vz * uz > v) return;
  // To his foot at his next footfall, the way he's going (a slight steer of the stick goes with
  // it): timed by his own stride, it gets there with his pace — rolling a touch quicker off the
  // foot, a touch slower into the next — so he and it keep together, step after step.
  const turn = (bs > 0.8 ? (b.vx * wx + b.vz * wz) / bs : ux * wx + uz * wz);
  const keep = CUT_KEEP_SHARP + ((CUT_KEEP - CUT_KEEP_SHARP) * clamp(turn - DRAG_COS, 0, CUT_COS - DRAG_COS)) / (CUT_COS - DRAG_COS);
  const go = cut ? v * keep : v;
  // In space, running it (as in any top-flight match): a touch every other stride, the ball out
  // in front rolling with him; with a man near, every stride, close.
  const open = !cut && p.gait >= Gait.Run && clear(s, p, ux, uz);
  const t = cut ? 0.3 : nextFootfall(p, Math.max(v, 1.2)) + (open ? STRIDE[p.gait] / Math.max(v, 1.2) : 0);
  const r = rnd(s);
  const lead = PUSH_LEAD[p.gait] * (cut ? 0.5 : 1) + (open ? OPEN_LEAD : 0) + (r - 0.5) * 0.03;
  // Where his foot will be then: the human's man speeding up to the pace the stick asks on the way.
  const dv = cut || !p.human ? 0 : clamp(p.wantV - go, 0, ACCEL * t);
  const reachAt = (go + dv / 2) * t + FOOT_LEAD + lead;
  const px = wx, pz = wz;
  pushTo(b, p.x + px * reachAt, p.z + pz * reachAt, t, s.roll);
  // The plant: his run checked and swung round with the ball.
  if (cut) { p.vx = p.vx * 0.25 + wx * go * 0.75; p.vz = p.vz * 0.25 + wz * go * 0.75; p.touchCool = 6; }
  // The next footfall goes by without a touch.
  p.skip = open ? 1 : 0;
  // Which foot (EA FC / PES): a sharp turn is played with the inside of the far foot, a gentle one
  // with the foot it's on (inside or outside); the ball then stays on that foot. Running it
  // straight he swaps feet now and then; sprinting, his stronger right knocks it on.
  const toRight = ux * wz - uz * wx > 0;
  const sharp = cut && turn < SHARP_COS;
  if (sharp) p.foot = toRight ? 1 : 0;
  else if (p.gait === Gait.Sprint) p.foot = 0;
  else if (!cut && r < FOOT_SWAP) p.foot = 1 - p.foot;
  touched(s, p);
  s.ev.push(cut ? { t: "touch", p: p.i, foot: p.foot, turn: toRight ? 1 : -1, sharp }
    : { t: "touch", p: p.i, foot: p.foot, knock: p.gait === Gait.Sprint && v < KNOCK_BELOW });
}

/** The human's man on the ball: the touches above play it, but it never gets away from him — run
 * too far ahead by a touch (in space, sprinting) or left behind as he turns or pulls up, it's
 * eased back to where his foot will meet it. Within the slack it rolls free (the touches show). */
const KEEP_AT = [0.42, 0.55, 0.7, 1.0];
const KEEP_SLACK = [0.12, 0.18, 0.28, 0.45];
const KEEP_PULL = 9;
function keepClose(s: MatchState) {
  const b = s.ball, p = s.players[b.owner];
  if (!p.human || p.gk || p.act !== Act.None || b.y > 0.45 || s.phase !== Phase.Play) return;
  const v = len(p.vx, p.vz);
  const wl = len(p.wantX, p.wantZ);
  // The way he's going, or (setting off, turning) the way he wants to.
  const ux = wl > 0.5 ? p.wantX / wl : v > 0.5 ? p.vx / v : p.hx, uz = wl > 0.5 ? p.wantZ / wl : v > 0.5 ? p.vz / v : p.hz;
  const g = p.gait;
  const tx = p.x + ux * KEEP_AT[g], tz = p.z + uz * KEEP_AT[g];
  const ex = b.x - tx, ez = b.z - tz, e = len(ex, ez);
  if (e <= KEEP_SLACK[g]) return;
  // Only the part beyond the slack, back towards the spot, on top of his own pace.
  const k = ((e - KEEP_SLACK[g]) / e) * KEEP_PULL;
  b.vx = p.vx - ex * k; b.vz = p.vz - ez * k;
  b.curl = 0;
}

/** Two of them running for a loose ball side by side: shoulder to shoulder, and now and then one
 * goes flying (the slower, or the lighter-footed by luck) — the ball's left to the other. */
const JOSTLE_R = 0.85;
const JOSTLE_PACE = 3.2;
const JOSTLE_CHANCE = 0.05;
function jostle(s: MatchState) {
  const b = s.ball;
  if (s.phase !== Phase.Play || b.owner >= 0 || b.held >= 0 || b.y > 0.8) return;
  for (const p of s.players) {
    if (p.gk || p.team !== 0 || p.act !== Act.None) continue;
    const vp = len(p.vx, p.vz);
    if (vp < JOSTLE_PACE || dist(p.x, p.z, b.x, b.z) > 3) continue;
    for (const o of s.players) {
      if (o.gk || o.team === p.team || o.act !== Act.None) continue;
      const vo = len(o.vx, o.vz);
      if (vo < JOSTLE_PACE || dist(o.x, o.z, b.x, b.z) > 3 || dist(p.x, p.z, o.x, o.z) > JOSTLE_R) continue;
      // Both going the ball's way, not one into the other's back.
      if ((p.vx * o.vx + p.vz * o.vz) / (vp * vo) < 0.3) continue;
      if (rnd(s) > JOSTLE_CHANCE) continue;
      const pFalls = rnd(s) < 0.5 + (vo - vp) * 0.15;
      const down = pFalls ? p : o, up = pFalls ? o : p;
      const sx = down.x - up.x, sz = down.z - up.z, sl = len(sx, sz) || 1;
      down.vx = down.vx * 0.4 + (sx / sl) * 4; down.vz = down.vz * 0.4 + (sz / sl) * 4;
      down.act = Act.Knocked; down.actT = 0; down.actLen = BARGE_DOWN; down.kick = null;
      s.ev.push({ t: "barge", p: up.i, on: down.i, loose: true });
      return;
    }
  }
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
  // The keeper has it in his hands: nothing to strike (a header wound up as he claimed it).
  if (b.held >= 0 && !held) return;
  if (isAir(k.kind)) {
    // Met in the air: at his head, his hip, over him — or it has got past him.
    const [lo, hi] = k.fish ? [FISH_LO, FISH_HI] : k.kind === Kick.Header ? [HEAD_LO, HEAD_HI] : k.kind === Kick.Volley ? [VOLLEY_LO, VOLLEY_HI] : [BIKE_LO, BIKE_HI];
    if (dist(p.x, p.z, b.x, b.z) > AIR_REACH + 0.3 || b.y < lo - 0.4 || b.y > hi + 0.4) return;
  } else if (!held && (toBall(p, b) > REACH + 0.2 || b.y > REACH_Y + 0.3)) return;
  if (k.sup) s.power[p.team] = 0;
  if (held) {
    b.held = -1; b.x = p.x + p.hx * 0.6; b.z = p.z + p.hz * 0.6;
    // Thrown from the hand, or rolled out.
    b.y = k.kind === Kick.Lob || (k.kind === Kick.Throw && (k.h ?? 0) > 0) ? 1.5 : BALL_R;
  }
  const dx = k.tx - b.x, dz = k.tz - b.z, d = len(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  let speed = k.speed, vy = k.vy;
  const toGoal = Math.abs(k.tx) > HALF_L;
  if (k.kind === Kick.Pass) speed = p.human ? clamp(rollSpeed(d, PASS_END, s.roll), PASS_MIN, 21) : clamp(rollSpeed(d, AI_PASS_END, s.roll), AI_PASS_MIN, 19);
  else if (k.kind === Kick.Throw && !(k.h ?? 0)) speed = clamp(rollSpeed(d, 4.5, s.roll), 6, 19);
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
  // Combos: struck at goal straight out of a trick, or first time off a team-mate's pass — harder,
  // and the super charges (a reward for playing it pretty, not only for hitting it).
  if (toGoal && !k.sup && (k.kind === Kick.Shot || k.kind === Kick.Volley || k.kind === Kick.Header)) {
    const combo = p.feintAt >= 0 && s.tick <= p.feintAt + COMBO_FEINT ? "feint"
      : p.gotAt >= 0 && s.tick <= p.gotAt + COMBO_ONETOUCH ? "onetouch" : null;
    if (combo) {
      speed *= combo === "feint" ? 1.15 : 1.1;
      if (Math.abs(vy) > 0) vy *= 0.97;
      charge(s, p.team, COMBO_POWER);
      s.ev.push({ t: "combo", p: p.i, k: combo });
    }
    p.feintAt = -1; p.gotAt = -1;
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
  const v0 = p.human ? Math.max(PASS_MIN, rollSpeed(d0, PASS_END, s.roll)) : Math.max(AI_PASS_MIN, rollSpeed(d0, AI_PASS_END, s.roll));
  const t = lob ? clamp(0.55 + d0 * 0.04, 0.7, 1.6) + 0.3 : Math.min(1.2, rollTime(v0, d0, s.roll));
  // Into his stride when he's going forward (he holds his line, takes it on the move); a man
  // drifting back gets it to his feet — never a ball played back behind him.
  const fwd = (m.vx * dirOf(m.team)) > 0.5;
  const lead = fwd ? 0.6 : 0.1;
  let tx = m.x + m.vx * t * lead, tz = m.z + m.vz * t * lead;
  // His marker on the line in front of him: the ball to his free side, he steps off to take it.
  if (!lob && d0 > 2) {
    const ux = (m.x - b.x) / d0, uz = (m.z - b.z) / d0;
    for (const o of s.players) {
      if (o.team === p.team || o.gk || dist(o.x, o.z, m.x, m.z) > 2.2) continue;
      const oa = (o.x - b.x) * ux + (o.z - b.z) * uz;
      const off = (o.x - b.x) * -uz + (o.z - b.z) * ux;
      if (oa < 1 || oa > d0 + 0.3 || Math.abs(off) > LANE_SHUT + 0.3) continue;
      const side = off > 0 ? -1 : 1, step = LANE_SHUT + 0.4 - Math.abs(off);
      tx += -uz * side * step; tz += ux * side * step;
      break;
    }
  }
  tx = clamp(tx, -HALF_L + 0.8, HALF_L - 0.8); tz = clamp(tz, -HALF_W + 0.8, HALF_W - 0.8);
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
  // The power goes when it's struck (`strike`): a wind-up cut short keeps it.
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
      // A dive that's beaten goes short (late, the wrong foot): his body doesn't get there either.
      const go = p.actT < 18 ? (p.diveGood ? 5.2 : DIVE_SHORT) : 0;
      p.vx = 0; p.vz = p.diveSide * go;
      p.z += p.vz * TICK;
      p.z = clamp(p.z, -GOAL_HALF - 1, GOAL_HALF + 1);
      // His body itself is in the way, whatever the dive: a ball into it never goes through him.
      const body = b.held < 0 && b.owner < 0 && !(b.last === p.i && b.since < 20)
        && Math.abs(b.x - p.x) < 0.55 && Math.abs(b.z - p.z) < 0.5 && b.y < 1.8;
      if ((p.diveGood || body) && b.held < 0 && b.owner < 0) {
        // His body along the dive: the ball near it is turned away — or, not struck too hard,
        // held, and he gets up with it.
        const near = body || (Math.abs(b.x - p.x) < 0.7 && Math.abs(b.z - p.z) < 1.1 && b.y < 1.7);
        // Held: always one not struck hard, now and then a real shot too (less the harder it is).
        const bv = len(b.vx, b.vz);
        const holds = bv < DIVE_HOLD || (bv < DIVE_HOLD_MAX && rnd(s) < DIVE_HOLD_CHANCE * (DIVE_HOLD_MAX - bv) / (DIVE_HOLD_MAX - DIVE_HOLD));
        if (near && p.diveGood && holds && !b.fire && inBox(p.team, b.x, b.z)) {
          catchBall(s, p);
          p.actLen = DIVE_HOLD_TICKS;
          return;
        }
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
      if (p.actT >= p.actLen) {
        // Down on the grass: a moment getting up (the asset's get-up), not on his feet at once.
        p.act = Act.Stagger; p.actT = 0; p.actLen = GK_GETUP; p.vx = 0; p.vz = 0; p.think = 10;
      }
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
    case Act.Punch: {
      // A step in with the swing.
      const hit = punchHit(s, p);
      moveBody(s, p, p.actT < hit ? p.hx * 2.5 : 0, p.actT < hit ? p.hz * 2.5 : 0, false);
      if (p.actT === hit) punchHits(s, p);
      if (p.actT >= p.actLen) { p.act = Act.None; p.think = 6; }
      return;
    }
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
  p.feintAt = s.tick + FEINT_LEN;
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
          const chance = clamp(0.92 - (Math.abs(off) / 2.6) * 0.68 - Math.max(0, v - 16) * 0.025 + (s.skill[k.team] - 0.6) * 0.5 - (b.fire ? 0.35 : 0)
            // A shot from far off: he's seen it all the way, he's set.
            + Math.min(b.since / HZ, 0.6) * 0.9, 0.06, 0.92);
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
function distribute(s: MatchState, k: Player, to?: Player, long = false, power = -1) {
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
  if (long || far > 15) {
    plan = passTo(s, k, m, true);
    // The human's punt: as far up the pitch as he held «Выбить» (towards his man).
    if (power >= 0) {
      const ux = (plan.tx - k.x) / (far || 1), uz = (plan.tz - k.z) / (far || 1), ul = len(ux, uz) || 1;
      const reach = PUNT_MIN + (PUNT_MAX - PUNT_MIN) * clamp(power, 0, 1);
      plan.tx = clamp(k.x + (ux / ul) * reach, -HALF_L + 0.8, HALF_L - 0.8);
      plan.tz = clamp(k.z + (uz / ul) * reach, -HALF_W + 0.8, HALF_W - 0.8);
    }
  }
  else if (far > 6) {
    const t = flight(Kick.Throw, far);
    plan = { kind: Kick.Throw, tx: m.x + m.vx * t * 0.7, tz: m.z + m.vz * t * 0.7, speed: 0, vy: 0, to: m.i, h: 1.0 };
  } else { plan = passTo(s, k, m, false); plan.kind = Kick.Throw; }
  // Kicked out of his hands he drops it onto his foot first: the wind-up takes longer.
  k.act = Act.Kick; k.actT = 0; k.actLen = plan.kind === Kick.Lob ? PUNT_WIND : 12; k.kick = plan;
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
  if (press.k === "shot" || press.k === "super") { distribute(s, k, s.players[userOf(s, k.team)], true, press.k === "shot" ? press.power : 1); return true; }
  return false;
}

// --- AI -------------------------------------------------------------------------------------------

/** How long (s) he needs to get to the ball (where it'll be by then). */
function arrival(s: MatchState, p: Player): number {
  const b = s.ball;
  const pace = p.gk ? GK_PACE : RUN;
  let t = 0;
  for (let k = 0; k < 8; k++) {
    const [x, z] = ballAfter(b, t, s.roll);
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
function ballAfter(b: Ball, t: number, roll: number): [number, number] {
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
  const tt = Math.min(t, vg / roll);
  const d = vg * tt - (roll * tt * tt) / 2;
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
  // A ground pass on its way to one of theirs: only a man who'd clearly get there first goes for
  // it (he reads it late); the rest keep to their men and close him down as it arrives — a pass
  // to a marked man's feet still gets to him (EA FC).
  if (b.to >= 0 && best >= 0 && !s.players[best].human && b.y < REACH_Y && len(b.vx, b.vz) > 6) {
    const r = s.players[b.to];
    if (r.team !== team && top > arrival(s, r) - INTERCEPT_EDGE) return -1;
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
    // A hippo with the super, close to the man on the ball: «Пук» — he chokes and loses it.
    if (o && p.breed === BREED_HIPPO && s.power[p.team] >= 1 && dist(o.x, o.z, p.x, p.z) < 2.2 && rnd(s) < 0.08 && superFart(s, p)) return;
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
    // A ground pass to the human's man: he holds his line and lets it come (on the move, with its run), unless
    // one of theirs would get there first — then he comes for it.
    if (b.to === p.i && userOf(s, p.team) === p.i && b.y <= REACH_Y + 0.1 && receiveSpot(s, p)) return;
    // A loose ball (or a pass to them): to where it'll be.
    const t = arrival(s, p);
    // A loose ball they'll get to first, near enough: slid away from them.
    if (p.tackleCool === 0 && slideLine(s, p) && bestArrival(s, p.team === 0 ? 1 : 0) < t - 0.1 && rnd(s) < 0.025) { startSlide(s, p); return; }
    const [x, z] = ballAfter(b, t, s.roll);
    runTo(s, p, x - p.hx * FOOT, z - p.hz * FOOT, RUN);
    return;
  }
  shape(s, p);
}

/** Waiting for a pass on the ball's line (EA FC / PES: the receiver doesn't run at the ball): just
 * across onto its path, a step with its run. False: an opponent would cut it out first. */
function receiveSpot(s: MatchState, p: Player): boolean {
  const b = s.ball;
  const bv = len(b.vx, b.vz);
  // A first-time strike pressed: he attacks the ball instead.
  if (bv < 2 || p.queue > 0) return false;
  const ux = b.vx / bv, uz = b.vz / bv;
  const along = (p.x - b.x) * ux + (p.z - b.z) * uz;
  if (along < 0.5) return false;
  // When the ball gets to him, and who of theirs could be on its line before.
  const q = bv * bv - 2 * s.roll * along;
  const tMe = q > 0 ? (bv - Math.sqrt(q)) / s.roll : 9;
  for (const o of s.players) {
    if (o.team === p.team || o.gk) continue;
    const oa = (o.x - b.x) * ux + (o.z - b.z) * uz;
    if (oa < 0 || oa > along + 0.5) continue;
    const off = Math.abs((o.x - b.x) * uz - (o.z - b.z) * ux);
    const qo = bv * bv - 2 * s.roll * oa;
    const tBall = qo > 0 ? (bv - Math.sqrt(qo)) / s.roll : 9;
    // They need a moment to read it (EA FC: the defender reacts, he doesn't know the pass).
    if (Math.max(0, off - REACH - BODY_R) / RUN + 0.25 < tBall) return false;
  }
  // His foot on the line, with the ball's run a touch (he's moving as it arrives).
  const lx = b.x + ux * along, lz = b.z + uz * along;
  const step = tMe < 0.5 ? 0 : 0.6;
  runTo(s, p, clamp(lx + ux * step, -HALF_L + 0.5, HALF_L - 0.5), clamp(lz + uz * step, -HALF_W + 0.5, HALF_W - 0.5), JOG);
  return true;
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
  } else if (attack && p.go > 0 && !(holder && holder.i === p.i)) {
    runTo(s, p, p.goX, p.goZ, RUN);
    return;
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
  // A hippo on the ball with the super, hemmed in: «Пук» — those about him choke, and on he goes.
  if (ready && p.breed === BREED_HIPPO && s.power[p.team] >= 1 && press < 1.8) superFart(s, p);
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
      // The way the stick pointed when he pressed it, if he's let go since (a first-time wall pass).
      const kept = sl <= 0.3 && (p.queueX !== 0 || p.queueZ !== 0);
      const m = aimedMate(s, p, kept ? p.queueX : aimX, kept ? p.queueZ : aimZ);
      if (m) {
        oneTouch(s, p);
        const far = dist(p.x, p.z, m.x, m.z) > 16;
        startKick(s, p, passTo(s, p, m, far));
        p.actLen = Math.min(p.actLen, WIND_ONE);
        if (!far) giveAndGo(s, p, m);
        return true;
      }
      return false;
    }
    oneTouch(s, p);
    startKick(s, p, firstTimeShot(s, p, p.queuePower, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
    p.actLen = Math.min(p.actLen, WIND_ONE + 2);
    return true;
  }
  return false;
}

/** One touch: the pace killed on his foot as it arrives, to be struck at once — the wind-up no
 * longer lets a fast pass roll past him while his leg's still back. */
function oneTouch(s: MatchState, p: Player) {
  const b = s.ball;
  const bx = b.x - p.x, bz = b.z - p.z, bl = len(bx, bz) || 1, at = Math.min(bl, FOOT_LEAD);
  b.x = p.x + (bx / bl) * at; b.z = p.z + (bz / bl) * at;
  b.owner = p.i; b.vx = p.vx; b.vz = p.vz; b.vy = 0; b.y = BALL_R; b.curl = 0; b.fire = false;
  touched(s, p);
  if (b.to >= 0 && s.players[b.to].team === p.team) { s.teams[p.team].passes += 1; charge(s, p.team, POWER_PASS); p.gotAt = s.tick; }
  b.to = -1;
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
  // Just turned it the new way with his first touch, the stick let go: he carries on with it a stride.
  if (onIt && !press && sl < 0.2 && p.carry > 0) {
    moveBody(s, p, p.hx * DRIBBLE, p.hz * DRIBBLE, false);
    return;
  }
  // His ball knocked into space and the stick let go: he goes on after it.
  if (onIt && !press && sl < 0.2 && toBall(p, b) > 0.35) {
    runTo(s, p, b.x + b.vx * 0.25, b.z + b.vz * 0.25, input.sprint ? DRIBBLE_SPRINT : DRIBBLE);
    return;
  }
  if (press?.k === "tomato") { throwTomato(s, p); return; }
  // «Пук» on the run, ball or no ball: he carries on as he was.
  if (press?.k === "fart") startFart(s, p);
  if (press?.k === "snowball") { throwTomato(s, p, true); return; }
  if (press?.k === "boot") { if (!onIt) startRoundhouse(s, p); return; }
  // A strike pressed for a ball still on its way (in the air, or rolling to him): it waits a
  // moment for the ball and goes first time — a volley, a one-touch shot or pass.
  const coming = b.owner < 0 && b.held < 0 && (b.to === p.i || b.lastTeam === p.team || toBall(p, b) < 4);
  if (press && (press.k === "shot" || press.k === "pass" || press.k === "super") && !onIt && coming
    && (b.y > REACH_Y || b.vy > 1.5 || toBall(p, b) >= REACH + 0.35)) {
    p.queue = 36; p.queuePass = press.k === "pass"; p.queuePower = press.k === "shot" ? press.power : 0.6;
    p.queueX = sl > 0.3 ? aimX : 0; p.queueZ = sl > 0.3 ? aimZ : 0;
  }
  if (p.queue > 0 && queued(s, p, aimX, aimZ, sl, uz)) return;
  // Waiting to hit it first time with the stick let go: he goes to meet it (as he would receiving).
  if (p.queue > 0 && sl < 0.2 && b.owner < 0 && b.held < 0) {
    const [x, z] = ballAfter(b, arrival(s, p), s.roll);
    runTo(s, p, x, z, RUN);
    return;
  }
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
    // The hippo's «Пук»: with the ball or without, anywhere.
    if (press.k === "super" && p.breed === BREED_HIPPO && s.power[p.team] >= 1) { superFart(s, p); return; }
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
        if (m) {
          const far = dist(p.x, p.z, m.x, m.z) > 16;
          startKick(s, p, passTo(s, p, m, far));
          if (!far) giveAndGo(s, p, m);
          return;
        }
      } else {
        startKick(s, p, firstTimeShot(s, p, press.power, sl > 0.3 && Math.abs(uz) > 0.3 ? (uz > 0 ? 1 : -1) : 0));
        return;
      }
    }
  }
  // Running at a loose ball: onto its line, so he meets it instead of running past.
  let mx = ux, mz = uz;
  if (!onIt && b.owner < 0 && b.held < 0 && sl > 0.2 && toBall(p, b) < 4) {
    const [bx, bz] = ballAfter(b, arrival(s, p), s.roll);
    const dx = bx - p.x, dz = bz - p.z, dl = len(dx, dz);
    if (dl > 0.05 && (dx * ux + dz * uz) / dl > 0.55) { mx = dx / dl; mz = dz / dl; }
  }
  moveBody(s, p, mx * top * Math.min(1, sl), mz * top * Math.min(1, sl), false);
}

/** «Пас и открывайся»: after his ground pass he runs on past his man towards their goal, to the
 * side away from the nearest of theirs — the wall pass back to him is on (a one-two). */
function giveAndGo(s: MatchState, p: Player, m: Player) {
  const d = dirOf(p.team);
  const x = p.x + d * GO_ON;
  let z = p.z + (m.z - p.z) * 0.15;
  for (const o of s.players) {
    if (o.team === p.team || o.gk) continue;
    const dd = dist(o.x, o.z, x, z);
    if (dd < 2.6 && dd > 0.01) z += ((z - o.z) / dd) * (2.6 - dd);
  }
  p.go = GO_TICKS;
  p.goX = clamp(x, -HALF_L + 2, HALF_L - 2);
  p.goZ = clamp(z, -HALF_W + 1, HALF_W - 1);
}

/** The team-mate a pass this way would go to. */
export function aimedMate(s: MatchState, p: Player, ux: number, uz: number): Player | null {
  let best: Player | null = null, top = -Infinity;
  for (const m of s.players) {
    if (m.team !== p.team || m.i === p.i || m.gk) continue;
    const dx = m.x - p.x, dz = m.z - p.z, d = len(dx, dz) || 1;
    const cos = (dx * ux + dz * uz) / d;
    // A man with one of theirs on the line to him (or right on him) is a pass to them: the free
    // one about the same way goes first (EA FC's pass assist).
    let shut = 0;
    for (const o of s.players) {
      if (o.team === p.team) continue;
      const oa = ((o.x - p.x) * dx + (o.z - p.z) * dz) / d;
      if (oa < 0.8 || oa > d + 0.4) continue;
      const off = Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / d;
      if (off < LANE_SHUT) shut = Math.max(shut, 1 - off / LANE_SHUT);
    }
    const v = cos * 3 - d * 0.06 - (cos > 0.5 ? shut * 1.6 : 0);
    if (v > top) { top = v; best = m; }
  }
  return best;
}

