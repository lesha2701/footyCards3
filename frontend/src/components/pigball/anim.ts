/** What each player's body does on screen: one clip of the bake at a time,
 * cross-faded into the next. Running is a loop played at the pace he really
 * goes (a stride of the clip covers the ground he covers, so his feet don't
 * slide); a kick's clip is started so its contact frame plays on the tick the
 * engine strikes the ball; nothing here moves him: the engine does. */
import type { Moves, Strike } from "@/components/oneOnOne/moves";
import { Act, BREED_NINJA, BREED_HIPPO, BREED_BEAR, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_PENALDO, BREED_SHARK, BREED_WOLF, Gait, HZ, Kick, Phase, touchAt, type MatchEvent, type MatchState, type Player } from "@/lib/pigball/core";
import { BAT_DOWN, ROUND_HIT, batter, punchHit } from "@/lib/pigball/extras";

import { BAKE_FPS, CLIP_CONTACT, CLIP_SPAN, type Baked, type Pose } from "./baked";

/** Natural pace (m/s) of the loops. */
export type Paces = { run: number; sprint: number; back: number; walk: number };

/** Cross-fade (s) between clips. */
const FADE = 0.18;
const QUICK = 0.08;
/** Pace (m/s) where the walk turns into the run, the run into the sprint. */
const WALK_TOP = 1.9;
/** The carrying loops by the engine's gait (`Gait`): walking it, running, sprinting. */
const CARRY_CLIP = ["", "dribble_walk", "dribble_run", "carry_sprint"];
const SPRINT_FROM = 6.1;
/** Contact times (s) of clips the moves don't time. */
const CONTACT: Record<string, number> = { gk_throw: 1.53, gk_roll: 1.13, gk_dropkick: 2.1, chip_r: 0.62, pass_r: 0.6, shot_r: 0.6, power_r: 0.7, header: 0.75, scissor: 0.85,
  // The fist (the elbow) furthest out in front (pigball-moves.glb, measured on the bake).
  hook_punch: 1.1, elbow_punching: 1.27, punching: 0.42, roundhouse_kick: 1.09,
  // The bat swept round level at hip height, from his side (pigball-bat.glb).
  baseball_hit: 1.2 };
/** The bat's swing plays this much faster. */
const BAT_RATE = 1.0;
/** «Хрюкбол»'s punches, by turns. */
const PUNCHES = ["hook_punch", "punching", "elbow_punching"];
/** The overhead kick plays this much faster: he is up again as the engine lets him up. */
const SCISSOR_RATE = 1.5;
const TRICKS = ["roulette_r", "stepover_l", "roulette_l", "stepover_r", "dragback"];
/** The real slide (match-moves' slide_tackle_*: feet first on his hip): planted for it at
 * SLIDE_IN s, running again by SLIDE_OUT s — that stretch fitted to the act. */
const SLIDE_IN = 0.2;
const SLIDE_OUT = 1.6;
const CHEERS = ["celebrate", "cheer_arms", "cheer_leap", "cheer_knees", "celebrate_2", "celebrate_3", "celebrate_4"];
/** The scorer's own celebration, by who he is: Пеналду's leap («сиу»), the paratrooper's salute... */
const SIGNATURE: Record<number, string> = {
  [BREED_PENALDO]: "cheer_leap", [BREED_PARA]: "gk_directing", [BREED_WOLF]: "cheer_knees",
  [BREED_BLONDE]: "cheer_arms", [BREED_GIRL]: "cheer_arms", [BREED_SHARK]: "cheer_knees", [BREED_BEE]: "cheer_leap", [BREED_BEAR]: "cheer_arms", [BREED_NINJA]: "cheer_knees", [BREED_HIPPO]: "cheer_arms",
};
/** Turning on the spot faster than this (rad/s), he steps round. */
const PIVOT = 2.2;
const STANDING = new Set(["idle", "offensive_idle", "gk_set", "gk_idle"]);
/** Down on the grass after an overhead kick or a diving header: that clip plays on. */
const LYING = new Set(["scissor", "gk_dive_left", "gk_dive_right"]);

export class Anim {
  readonly pose: Pose[];
  private readonly cur: string[];
  private readonly t: Float32Array;
  private readonly rate: Float32Array;
  private readonly loop: Uint8Array;
  private readonly prev: string[];
  private readonly prevT: Float32Array;
  private readonly prevRate: Float32Array;
  private readonly prevLoop: Uint8Array;
  /** Weight of the current clip, rising to 1 over the fade. */
  private readonly mix: Float32Array;
  private readonly fade: Float32Array;
  private readonly lastAct: Int8Array;
  /** Speed and velocity smoothed over ~0.15 s: the clip follows the run, not each tick's nudge. */
  private readonly sv: Float32Array;
  private readonly svx: Float32Array;
  private readonly svz: Float32Array;
  /** Seconds the current loop has played: a loop is kept a moment before another is chosen. */
  private readonly held: Float32Array;
  /** Seconds a one-off (a chest trap) still has before the legs take over again. */
  private readonly busy: Float32Array;
  /** His facing last tick and how fast it turns (rad/s, + towards his right), smoothed: standing,
   * a quick turn is stepped round, not spun on the spot. */
  private readonly fx: Float32Array;
  private readonly fz: Float32Array;
  private readonly spin: Float32Array;
  /** His turns with the ball so far (mod 2): a gentle one is a turn or an adjusting touch by turns. */
  private readonly turns: Uint8Array;
  /** Where the ball was last tick while nobody held it: a keeper's catch is told by it. */
  private readonly ball = [0, 0, 0];

  constructor(private readonly baked: Baked, private readonly moves: Moves, private readonly paces: Paces, n: number) {
    this.pose = Array.from({ length: n }, () => ({ r: [0, 0, 0, 0], w: [1, 0, 0, 0] }));
    this.cur = Array(n).fill("idle");
    this.prev = Array(n).fill("idle");
    // Each at his own place in the standing loop from the first frame.
    this.t = Float32Array.from({ length: n }, (_, i) => i * 0.53);
    this.rate = new Float32Array(n).fill(1);
    this.loop = new Uint8Array(n).fill(1);
    this.prevT = new Float32Array(n);
    this.prevRate = new Float32Array(n).fill(1);
    this.prevLoop = new Uint8Array(n).fill(1);
    this.mix = new Float32Array(n).fill(1);
    this.fade = new Float32Array(n).fill(FADE);
    this.lastAct = new Int8Array(n).fill(-1);
    this.sv = new Float32Array(n);
    this.svx = new Float32Array(n);
    this.svz = new Float32Array(n);
    this.held = new Float32Array(n);
    this.busy = new Float32Array(n);
    this.fx = new Float32Array(n);
    this.fz = new Float32Array(n).fill(1);
    this.spin = new Float32Array(n);
    this.turns = new Uint8Array(n);
  }

  private has = (name: string) => !!this.baked.rows[name];
  private or = (name: string, other: string) => (this.has(name) ? name : other);

  clipOf(i: number) { return this.cur[i]; }

  /** A dropping ball taken on his chest. */
  chest(i: number) {
    if (!this.has("chest_trap")) return;
    this.enter(i, "chest_trap", false, 1.3, 0.25, QUICK);
    this.busy[i] = 0.45;
  }

  /** A pass let run across him: a sway of the body over it (a step-over the ball's way). */
  sway(i: number, side: number) {
    const name = side < 0 ? "stepover_l" : "stepover_r";
    if (!this.has(name)) return;
    this.enter(i, name, false, 1.7, 0.1, QUICK);
    this.busy[i] = 0.32;
  }

  /** A touch of the engine's dribble (EA FC / PES): a turn with the ball by the foot that made it
   * (the inside of the far foot round a sharp corner, the foot it's on round a gentle one), the
   * sole dragging it back, a knock-on to get going at a sprint. Straight touches are the carry
   * loop's own. */
  touch(i: number, p: Player, e: Extract<MatchEvent, { t: "touch" }>) {
    if (p.act !== Act.None || p.gk) return;
    const left = e.foot === 1;
    let name = "", rate = 1.25;
    if (e.drag) { name = left ? "dturn_b_l" : "dturn_b_r"; rate = 1.6; }
    else if (e.turn) {
      const side = e.turn > 0 ? "r" : "l", foot = left ? "l" : "r";
      // A sharp one: the long turn; a gentle one, by turns (his own count) a turn or an adjusting touch.
      const alt = (this.turns[i] = (this.turns[i] + 1) % 2) === 1;
      if (side !== foot) name = e.sharp || alt ? `dturn_${side}_${foot}` : `adjust_far_${side}`;
      else name = alt ? `dturn_${side}_${foot}` : `adjust_close_${side}`;
    } else if (e.knock && this.busy[i] <= 0) { name = left ? "dspeed_l" : "dspeed_r"; rate = 1; }
    if (!name || !this.has(name)) return;
    // From just before its contact, so his foot meets the ball now, not in a fifth of a second.
    const t0 = Math.max(0, this.contact(name) - 0.06 * rate);
    this.enter(i, name, false, rate, t0, QUICK);
    this.busy[i] = Math.min(e.drag ? 0.5 : 0.42, (this.duration(name) - t0) / rate - FADE);
  }

  /** Starts a clip: the old one fades out under it. `phase`: keep the loop's place (0..1). */
  private enter(i: number, name: string, loop: boolean, rate: number, t0: number, fade: number) {
    this.prev[i] = this.cur[i]; this.prevT[i] = this.t[i]; this.prevRate[i] = this.rate[i]; this.prevLoop[i] = this.loop[i];
    this.cur[i] = name; this.t[i] = t0; this.rate[i] = rate; this.loop[i] = loop ? 1 : 0;
    this.mix[i] = 0; this.fade[i] = fade;
    this.held[i] = 0;
  }

  private contact(name: string): number {
    return CLIP_CONTACT[name] ?? this.moves.strikes[name as Strike]?.contact ?? CONTACT[name] ?? 0.5;
  }

  /** Advances player i by dt seconds of match time. */
  update(i: number, p: Player, s: MatchState, dt: number) {
    const act = p.act;
    const k = dt > 0 ? 1 - Math.exp(-dt / 0.15) : 1;
    this.svx[i] += (p.vx - this.svx[i]) * k;
    this.svz[i] += (p.vz - this.svz[i]) * k;
    this.sv[i] = Math.sqrt(this.svx[i] * this.svx[i] + this.svz[i] * this.svz[i]);
    this.held[i] += dt;
    if (this.busy[i] > 0) this.busy[i] -= dt;
    if (dt > 0) {
      const turn = this.fx[i] * p.hz - this.fz[i] * p.hx;
      this.spin[i] += (turn / dt - this.spin[i]) * k;
    }
    this.fx[i] = p.hx; this.fz[i] = p.hz;
    if (s.ball.held < 0 && i === 0) { this.ball[0] = s.ball.x; this.ball[1] = s.ball.y; this.ball[2] = s.ball.z; }
    if (act !== this.lastAct[i]) {
      this.lastAct[i] = act;
      this.oneOff(i, p, s);
    }
    // Down with it at the end of a held dive: up with it in his arms.
    if (act === Act.Hold && (this.cur[i] === "gk_dive_hold_l" || this.cur[i] === "gk_dive_hold_r") && this.t[i] >= this.duration(this.cur[i]) - FADE) {
      const up = this.cur[i] === "gk_dive_hold_l" ? "gk_up_ball_l" : "gk_up_ball_r";
      if (this.has(up)) this.enter(i, up, false, 1.3, 0, FADE);
    }
    // Their keeper, beaten: head down, hands on hips, while they celebrate (up first, after a dive).
    const beaten = s.phase === Phase.Goal && p.gk && s.scored >= 0 && p.team !== s.scored && s.phaseT > 25
      && (act === Act.None || (act === Act.Stagger && p.actT >= p.actLen - 1)) && this.has("dejected");
    if (beaten) { if (this.cur[i] !== "dejected") this.enter(i, "dejected", true, 1, 0, 0.35); }
    else if (this.busy[i] > 0 && act === Act.None) { /* the one-off plays on */ }
    else if (act === Act.None || (act === Act.Hold && (this.loop[i] === 1 || this.t[i] >= this.duration(this.cur[i]) - FADE)) || (act === Act.Stagger && p.actLen <= 30) || (!this.loop[i] && this.t[i] >= this.duration(this.cur[i]) - FADE && act !== Act.Dive && act !== Act.Slide && !(act === Act.Stagger && LYING.has(this.cur[i])))) this.locomotion(i, p, s);
    this.t[i] += dt * this.rate[i];
    this.prevT[i] += dt * this.prevRate[i];
    this.mix[i] = Math.min(1, this.mix[i] + dt / this.fade[i]);
    this.write(i);
  }

  private duration(name: string) { return (this.baked.rows[name] ?? this.baked.rows.idle).duration; }

  private oneOff(i: number, p: Player, s: MatchState) {
    switch (p.act) {
      case Act.Kick: {
        const k = p.kick;
        let name = "pass_r";
        const kind = k?.kind;
        if (p.gk && s.ball.held === p.i) {
          // Kicked long out of his hands, thrown, or rolled out.
          name = kind === Kick.Lob ? this.or("gk_punt", this.or("gk_dropkick", "gk_throw")) : (k?.h ?? 0) > 0 ? this.or("gk_throw", "pass_r") : this.or("gk_roll", "pass_r");
        } else if (kind === Kick.Header && k?.fish) {
          // «Рыбкой»: flat out at it.
          const name = (p.i + s.tick) % 2 ? "gk_dive_left" : "gk_dive_right";
          this.enter(i, name, false, 1.3, CLIP_SPAN[name]?.[0] ?? 0.1, QUICK);
          return;
        } else if (kind === Kick.Header) name = this.or("header", "pass_r");
        else if (kind === Kick.Bicycle) name = this.or("scissor", "power_r");
        else if (kind === Kick.Volley) name = this.or("volley_r", this.or("power_r", "shot_r"));
        else if (kind === Kick.Shot) name = k!.sup || k!.speed > 22 ? this.or("power_r", "shot_r") : this.or("shot_r", "pass_r");
        else if (kind === Kick.Lob || kind === Kick.Clear || kind === Kick.Cross) name = this.or("chip_r", "pass_r");
        // Off his heel, behind him.
        if (k?.heel) name = this.or("dragback", "pass_r");
        // Its contact frame on the tick the ball goes.
        const rate = name === "scissor" ? SCISSOR_RATE : 1;
        const wind = (p.actLen / HZ) * rate;
        const c = this.contact(name);
        this.enter(i, name, false, rate, Math.max(0, c - wind), QUICK);
        return;
      }
      case Act.Tackle: this.enter(i, this.or("tackle_r", "kick"), false, 1.1, 0.1, QUICK); return;
      case Act.Dive: {
        const left = p.diveSide * (p.hx > 0 ? 1 : -1) < 0;
        const name = left ? "gk_dive_left" : "gk_dive_right";
        this.enter(i, name, false, 1.15, CLIP_SPAN[name]?.[0] ?? 0.15, QUICK);
        return;
      }
      case Act.Hold: {
        // Held in a dive: the same dive with the ball gathered into his arms, from where it is,
        // down on the grass with it (then up with it, below); a dive over: just up with it.
        if (this.cur[i] === "gk_dive_left" || this.cur[i] === "gk_dive_right") {
          const left = this.cur[i] === "gk_dive_left";
          const hold = left ? "gk_dive_hold_l" : "gk_dive_hold_r";
          if (this.has(hold) && this.t[i] < this.duration(hold) * 0.7) {
            this.enter(i, hold, false, 1.15, Math.min(this.t[i], this.duration(hold) * 0.6), QUICK);
            return;
          }
          const name = left ? "gk_up_ball_l" : "gk_up_ball_r";
          if (this.has(name)) {
            this.enter(i, name, false, Math.max(1, Math.min(2.4, this.duration(name) / (p.actLen / HZ))), 0, QUICK);
            return;
          }
        }
        // Taken where it came: scooped up low, over his head high, to one side, or on his chest.
        const dx = this.ball[0] - p.x, dz = this.ball[2] - p.z, y = this.ball[1];
        const side = p.hx * dz - p.hz * dx;
        let name = "gk_catch", t0 = 0.35;
        if (y < 0.55) { name = "gk_catch_low"; t0 = 0.25; }
        else if (y > 1.55) { name = "gk_catch_high"; t0 = 0.3; }
        else if (Math.abs(side) > 0.45) { name = side > 0 ? "gk_catch_r" : "gk_catch_l"; t0 = 0.25; }
        if (name === "gk_catch_low" && side > 0.25 && this.has("gk_catch_low_r")) name = "gk_catch_low_r";
        if (!this.has(name)) { name = this.or("gk_catch_low", "gk_idle"); t0 = 0.4; }
        this.enter(i, name, false, 1.25, t0, QUICK);
        return;
      }
      case Act.Slide: {
        const name = this.or(i % 2 ? "slide_tackle_l" : "slide_tackle_r", "tackle_r");
        // From the plant to on his feet, fitted to the act so he runs on as it ends.
        const real = name !== "tackle_r";
        const span = CLIP_SPAN[name];
        const from = span ? span[0] : real ? SLIDE_IN : 0.1;
        const to = span ? span[1] : real ? SLIDE_OUT : this.duration(name);
        this.enter(i, name, false, Math.max(0.7, (to - from) / (p.actLen / HZ)), from, QUICK);
        return;
      }
      // Down only when a slide took his legs; a lost ball or a missed poke just slows him (run on).
      // After an overhead kick he is already on the grass: that clip plays on.
      case Act.Stagger:
        // A keeper down after a dive that turned it away: up off the grass the side he went.
        if (p.gk && (this.cur[i] === "gk_dive_left" || this.cur[i] === "gk_dive_right")) {
          const name = this.cur[i] === "gk_dive_left" ? "gk_getup_l" : "gk_getup_r";
          if (this.has(name)) { this.enter(i, name, false, Math.max(0.9, Math.min(2.2, this.duration(name) / (p.actLen / HZ))), 0, QUICK); return; }
        }
        if (LYING.has(this.cur[i])) return;
        if (p.actLen > 30) {
          // Played to fit his time on the grass: up again as he runs on.
          const name = this.or("trip", "idle");
          this.enter(i, name, false, Math.max(1.1, (this.duration(name) - 0.1) / (p.actLen / HZ)), 0.1, QUICK);
        }
        return;
      case Act.Feint: {
        // «Радуга»: the ball flicked up from behind over his head.
        if (p.feintSide === 0) { const name = this.or("chip_r", "pass_r"); this.enter(i, name, false, 1.2, 0.05, QUICK); return; }
        let name = TRICKS[(p.i + s.tick) % TRICKS.length];
        if (p.feintSide < 0 && name.endsWith("_l")) name = name.replace("_l", "_r");
        else if (p.feintSide > 0 && name.endsWith("_r")) name = name.replace("_r", "_l");
        name = this.or(name, "roulette_r");
        this.enter(i, name, false, this.duration(name) / (p.actLen / HZ), 0, QUICK);
        return;
      }
      case Act.Celebrate: {
        const own = p.i === s.ball.last ? SIGNATURE[p.breed] : undefined;
        this.enter(i, this.or(own ?? CHEERS[p.i % CHEERS.length], "celebrate"), false, 1, 0, 0.25);
        return;
      }
      // The punch (a fist or an elbow, by turns), fitted to the swing; a lunge till the real clip is in.
      case Act.Punch: {
        // The fist out on the tick the engine lands it.
        // A batter swings his bat (the full swing, faster: the engine's punch is short).
        const bat = batter(s, p);
        const name = bat ? this.or("baseball_hit", "tackle_r") : this.or(PUNCHES[(p.i + s.tick) % PUNCHES.length], "tackle_r");
        const rate = bat ? BAT_RATE : 1.3;
        this.enter(i, name, false, rate, Math.max(0, this.contact(name) - (punchHit(s, p) / HZ) * rate), QUICK);
        return;
      }
      case Act.Roundhouse: {
        const name = this.or("roundhouse_kick", "power_r");
        const rate = 1.3;
        this.enter(i, name, false, rate, Math.max(0, this.contact(name) - (ROUND_HIT / HZ) * rate), QUICK);
        return;
      }
      case Act.Knocked: {
        // Under the fridge: squashed out of sight, then up and reeling — the dizzy clip all along.
        // Pulled in on the chain, then stunned: the same.
        if (s.fridge?.on === p.i || s.chain?.on === p.i) {
          const dizzy = this.or("dizzy_idle", "receive_punch_to_the_face");
          this.enter(i, dizzy, false, Math.max(0.5, this.duration(dizzy) / (p.actLen / HZ)), 0, QUICK);
          return;
        }
        // Batted across the legs: they go from under him and he falls flat (then gets up).
        if (p.actLen === BAT_DOWN && this.has("hit_on_legs")) {
          this.enter(i, "hit_on_legs", false, this.duration("hit_on_legs") / (p.actLen / HZ), 0, QUICK);
          return;
        }
        const name = this.or("stumble_backwards", "trip");
        this.enter(i, name, false, Math.max(0.9, (this.duration(name) - 0.2) / (p.actLen / HZ)), 0.2, QUICK);
        return;
      }
      // Punched: his head snaps back and he reels (the stars are drawn over him).
      case Act.Dazed: {
        const name = this.or("receive_punch_to_the_face", this.or("dejected", "idle"));
        this.enter(i, name, false, Math.max(1, this.duration(name) / (p.actLen / HZ)), 0, QUICK);
        return;
      }
      case Act.Slip: {
        const name = this.or("slipping", "trip");
        this.enter(i, name, false, Math.max(0.8, (this.duration(name) - 0.2) / (p.actLen / HZ)), 0.2, QUICK);
        return;
      }
      default:
    }
  }

  private locomotion(i: number, p: Player, s: MatchState) {
    const v = this.sv[i], vx = this.svx[i], vz = this.svz[i];
    const cur = this.cur[i];
    // Standing still until he really goes, going until he really stops.
    const still = this.loop[i] === 1 && (cur === "idle" || cur === "gk_set" || cur === "gk_idle" || cur === "offensive_idle") ? v < 0.7 : v < 0.3;
    let name: string, pace = 1, rate = 1;
    if (p.act === Act.Hold) name = v > 1.2 && this.has("gk_run_ball") ? "gk_run_ball" : this.or("gk_hold", "gk_idle");
    else if (still && Math.abs(this.spin[i]) > PIVOT && !p.gk && this.has("jockey_r")) {
      // Turning where he stands: small side-steps round, as fast as he turns.
      name = this.spin[i] > 0 ? "jockey_r" : "jockey_l";
      rate = Math.max(0.7, Math.min(1.5, Math.abs(this.spin[i]) * 0.3));
    } else if (still) name = p.gk ? this.or("gk_set", "gk_idle") : s.ball.owner === p.i ? "idle" : this.or("offensive_idle", "idle");
    else {
      const along = (vx * p.hx + vz * p.hz) / v;
      const across = (p.hx * vz - p.hz * vx) / v;
      if (p.gk && Math.abs(across) > 0.6 && v < 4) { name = this.or(across > 0 ? "gk_sidestep_r" : "gk_sidestep_l", "walk"); pace = 2.2; }
      else if (along < -0.5) { name = this.or("back_run", "run_back"); pace = this.paces.back; }
      // A side-step only at a walk (jockeying the man on the ball); faster, he turns and runs.
      else if (Math.abs(across) > 0.75 && v < 2.4) { name = this.or(across > 0 ? "jockey_r" : "jockey_l", "jog_strafe_r"); pace = 2.0; }
      else if (v < WALK_TOP) { name = this.or("walk", "run"); pace = this.paces.walk; }
      else if (v > SPRINT_FROM) { name = this.or("sprint", "run"); pace = this.paces.sprint; }
      else { name = "run"; pace = this.paces.run; }
      rate = Math.max(0.5, Math.min(1.6, v / pace));
    }
    // On the ball, running it: the carrying loop at the engine's own place in his stride, so his
    // foot swings through the ball on the very tick the engine touches it on.
    // The foot he has it on: his left's own loop where there is one.
    const base = s.ball.owner === p.i && p.act === Act.None && !p.gk ? CARRY_CLIP[p.gait] : "";
    const carry = base && p.foot === 1 && this.has(base + "_l") ? base + "_l" : base;
    if (carry && this.has(carry)) {
      // Its contact frame on the engine's touch: the loop shifted by the difference.
      const r = this.baked.rows[carry], d = r.duration;
      const shift = r.contact !== undefined ? r.contact / d - touchAt(p.gait, false) : 0;
      const at = ((((p.cyc + shift) % 1) + 1) % 1) * d;
      // In space the engine lets a footfall go by (`skip`): that stride, the plain run.
      const plain = p.gait === Gait.Sprint ? (this.has("carry_free") ? "carry_free" : "run") : "jog_free";
      const free = p.gait >= Gait.Run && p.skip > 0 ? (carry.endsWith("_l") ? plain + "_l" : plain) : carry;
      const drawn = this.has(free) ? free : carry;
      if (drawn !== cur) this.enter(i, drawn, true, 0, at, FADE);
      this.t[i] = at; this.rate[i] = 0;
      return;
    }
    // A loop just started is kept a moment (a fade's worth): no flicker between two clips.
    if (name !== cur && this.loop[i] === 1 && this.held[i] < 0.3 && this.lastAct[i] === Act.None) { this.rate[i] = rate; return; }
    if (name !== cur) {
      // From one loop to another in step: the new one at the old one's place in its cycle.
      const fromLoop = this.loop[i] === 1;
      // A standing loop at his own place in it: not the whole side breathing as one.
      const ph = STANDING.has(name) ? (i * 0.381966) % 1 : fromLoop ? (this.t[i] / this.duration(this.cur[i])) % 1 : 0;
      this.enter(i, name, true, rate, ph * this.duration(name), fromLoop ? FADE : 0.22);
    } else this.rate[i] = rate;
  }

  private row(name: string, t: number, loop: boolean) {
    const r = this.baked.rows[name] ?? this.baked.rows.idle;
    if (loop) {
      const u = ((t % r.duration) + r.duration) % r.duration;
      const f = (u / r.duration) * (r.count - 1);
      const n = Math.floor(f);
      return { a: r.first + n, b: r.first + Math.min(n + 1, r.count - 1), w: f - n };
    }
    const f = Math.max(0, Math.min(t * BAKE_FPS, r.count - 1.001));
    const n = Math.floor(f);
    return { a: r.first + n, b: r.first + n + 1, w: f - n };
  }

  private write(i: number) {
    const m = this.mix[i] * this.mix[i] * (3 - 2 * this.mix[i]);
    const c = this.row(this.cur[i], this.t[i], this.loop[i] === 1);
    const pz = this.row(this.prev[i], this.prevT[i], this.prevLoop[i] === 1);
    const pose = this.pose[i];
    pose.r[0] = c.a; pose.r[1] = c.b; pose.r[2] = pz.a; pose.r[3] = pz.b;
    pose.w[0] = (1 - c.w) * m; pose.w[1] = c.w * m; pose.w[2] = (1 - pz.w) * (1 - m); pose.w[3] = pz.w * (1 - m);
  }
}
