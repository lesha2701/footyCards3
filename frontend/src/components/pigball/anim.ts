/** What each player's body does on screen: one clip of the bake at a time,
 * cross-faded into the next. Running is a loop played at the pace he really
 * goes (a stride of the clip covers the ground he covers, so his feet don't
 * slide); a kick's clip is started so its contact frame plays on the tick the
 * engine strikes the ball; nothing here moves him: the engine does. */
import type { Moves, Strike } from "@/components/oneOnOne/moves";
import { Act, BREED_NINJA, BREED_BEAR, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_PENALDO, BREED_SHARK, BREED_WOLF, HZ, Kick, type MatchState, type Player } from "@/lib/pigball/core";
import { PUNCH_HIT, ROUND_HIT } from "@/lib/pigball/extras";

import { BAKE_FPS, type Baked, type Pose } from "./baked";

/** Natural pace (m/s) of the loops. */
export type Paces = { run: number; sprint: number; back: number; walk: number };

/** Cross-fade (s) between clips. */
const FADE = 0.18;
const QUICK = 0.08;
/** Pace (m/s) where the walk turns into the run, the run into the sprint. */
const WALK_TOP = 1.9;
const SPRINT_FROM = 6.1;
/** Contact times (s) of clips the moves don't time. */
const CONTACT: Record<string, number> = { gk_throw: 1.53, gk_roll: 1.13, gk_dropkick: 2.1, chip_r: 0.62, pass_r: 0.6, shot_r: 0.6, power_r: 0.7, header: 0.75, scissor: 0.85,
  // The fist (the elbow) furthest out in front (pigball-moves.glb, measured on the bake).
  hook_punch: 1.1, elbow_punching: 1.27, punching: 0.42, roundhouse_kick: 1.09 };
/** «Хрюкбол»'s punches, by turns. */
const PUNCHES = ["hook_punch", "punching", "elbow_punching"];
/** The overhead kick plays this much faster: he is up again as the engine lets him up. */
const SCISSOR_RATE = 1.5;
const TRICKS = ["roulette_r", "stepover_l", "roulette_l", "stepover_r", "dragback"];
/** The real slide (match-moves' slide_tackle_*: feet first on his hip): planted for it at
 * SLIDE_IN s, running again by SLIDE_OUT s — that stretch fitted to the act. */
const SLIDE_IN = 0.2;
const SLIDE_OUT = 1.6;
const CHEERS = ["celebrate", "cheer_arms", "cheer_leap", "cheer_knees"];
/** The scorer's own celebration, by who he is: Пеналду's leap («сиу»), the paratrooper's salute... */
const SIGNATURE: Record<number, string> = {
  [BREED_PENALDO]: "cheer_leap", [BREED_PARA]: "gk_directing", [BREED_WOLF]: "cheer_knees",
  [BREED_BLONDE]: "cheer_arms", [BREED_GIRL]: "cheer_arms", [BREED_SHARK]: "cheer_knees", [BREED_BEE]: "cheer_leap", [BREED_BEAR]: "cheer_arms", [BREED_NINJA]: "cheer_knees",
};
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

  constructor(private readonly baked: Baked, private readonly moves: Moves, private readonly paces: Paces, n: number) {
    this.pose = Array.from({ length: n }, () => ({ r: [0, 0, 0, 0], w: [1, 0, 0, 0] }));
    this.cur = Array(n).fill("idle");
    this.prev = Array(n).fill("idle");
    this.t = new Float32Array(n);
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

  /** Starts a clip: the old one fades out under it. `phase`: keep the loop's place (0..1). */
  private enter(i: number, name: string, loop: boolean, rate: number, t0: number, fade: number) {
    this.prev[i] = this.cur[i]; this.prevT[i] = this.t[i]; this.prevRate[i] = this.rate[i]; this.prevLoop[i] = this.loop[i];
    this.cur[i] = name; this.t[i] = t0; this.rate[i] = rate; this.loop[i] = loop ? 1 : 0;
    this.mix[i] = 0; this.fade[i] = fade;
    this.held[i] = 0;
  }

  private contact(name: string): number {
    return this.moves.strikes[name as Strike]?.contact ?? CONTACT[name] ?? 0.5;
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
    if (act !== this.lastAct[i]) {
      this.lastAct[i] = act;
      this.oneOff(i, p, s);
    }
    if (this.busy[i] > 0 && act === Act.None) { /* the one-off plays on */ }
    else if (act === Act.None || act === Act.Hold || (act === Act.Stagger && p.actLen <= 30) || (!this.loop[i] && this.t[i] >= this.duration(this.cur[i]) - FADE && act !== Act.Dive && act !== Act.Slide && !(act === Act.Stagger && LYING.has(this.cur[i])))) this.locomotion(i, p, s);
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
          name = kind === Kick.Lob ? this.or("gk_dropkick", "gk_throw") : (k?.h ?? 0) > 0 ? this.or("gk_throw", "pass_r") : this.or("gk_roll", "pass_r");
        } else if (kind === Kick.Header && k?.fish) {
          // «Рыбкой»: flat out at it.
          const name = (p.i + s.tick) % 2 ? "gk_dive_left" : "gk_dive_right";
          this.enter(i, name, false, 1.3, 0.1, QUICK);
          return;
        } else if (kind === Kick.Header) name = this.or("header", "pass_r");
        else if (kind === Kick.Bicycle) name = this.or("scissor", "power_r");
        else if (kind === Kick.Volley) name = this.or("power_r", "shot_r");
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
        this.enter(i, left ? "gk_dive_left" : "gk_dive_right", false, 1.15, 0.15, QUICK);
        return;
      }
      case Act.Hold: this.enter(i, this.or("gk_catch_low", "gk_idle"), false, 1.3, 0.4, QUICK); return;
      case Act.Slide: {
        const name = this.or(i % 2 ? "slide_tackle_l" : "slide_tackle_r", "tackle_r");
        // From the plant to on his feet, fitted to the act so he runs on as it ends.
        const real = name !== "tackle_r";
        const from = real ? SLIDE_IN : 0.1;
        const to = real ? SLIDE_OUT : this.duration(name);
        this.enter(i, name, false, Math.max(0.7, (to - from) / (p.actLen / HZ)), from, QUICK);
        return;
      }
      // Down only when a slide took his legs; a lost ball or a missed poke just slows him (run on).
      // After an overhead kick he is already on the grass: that clip plays on.
      case Act.Stagger:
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
        const name = this.or(PUNCHES[(p.i + s.tick) % PUNCHES.length], "tackle_r");
        const rate = 1.3;
        this.enter(i, name, false, rate, Math.max(0, this.contact(name) - (PUNCH_HIT / HZ) * rate), QUICK);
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
    if (p.act === Act.Hold) name = "gk_idle";
    else if (still) name = p.gk ? this.or("gk_set", "gk_idle") : s.ball.owner === p.i ? "idle" : this.or("offensive_idle", "idle");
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
    // A loop just started is kept a moment (a fade's worth): no flicker between two clips.
    if (name !== cur && this.loop[i] === 1 && this.held[i] < 0.3 && this.lastAct[i] === Act.None) { this.rate[i] = rate; return; }
    if (name !== cur) {
      // From one loop to another in step: the new one at the old one's place in its cycle.
      const fromLoop = this.loop[i] === 1;
      const ph = fromLoop ? (this.t[i] / this.duration(this.cur[i])) % 1 : 0;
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
