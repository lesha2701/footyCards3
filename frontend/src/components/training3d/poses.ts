/** Clips of «Хрюкбол»'s bake for a few people: one clip each at a time,
 * cross-faded into the next (the same frame blending as pigball/anim.ts,
 * without the match engine behind it). Everything plays in place: the
 * scene moves the people. */
import { BAKE_FPS, type Baked, type Pose } from "@/components/pigball/baked";

type Slot = {
  cur: string; t: number; rate: number; loop: boolean;
  prev: string; prevT: number; prevRate: number; prevLoop: boolean;
  mix: number; fade: number;
};

export type PlayOpts = { loop?: boolean; rate?: number; at?: number; fade?: number };

export class Poser {
  readonly pose: Pose[];
  private readonly s: Slot[];

  constructor(private readonly baked: Baked, n: number) {
    this.pose = Array.from({ length: n }, () => ({ r: [0, 0, 0, 0], w: [1, 0, 0, 0] }));
    this.s = Array.from({ length: n }, () => ({
      cur: "idle", t: 0, rate: 1, loop: true, prev: "idle", prevT: 0, prevRate: 1, prevLoop: true, mix: 1, fade: 0.2,
    }));
  }

  has(name: string) {
    return !!this.baked.rows[name];
  }

  duration(name: string) {
    return (this.baked.rows[name] ?? this.baked.rows.idle).duration;
  }

  /** Current clip and its time (s). */
  current(i: number) {
    return { name: this.s[i].cur, t: this.s[i].t };
  }

  /** Starts `name` (asked again while it plays, it isn't restarted). */
  play(i: number, name: string, { loop = false, rate = 1, at = 0, fade = 0.18 }: PlayOpts = {}) {
    const s = this.s[i];
    const clip = this.has(name) ? name : "idle";
    // The same clip again: a loop only takes the new rate, a one-off plays on.
    if (clip === s.cur && loop === s.loop) {
      s.rate = rate;
      return;
    }
    s.prev = s.cur; s.prevT = s.t; s.prevRate = s.rate; s.prevLoop = s.loop;
    s.cur = clip; s.t = at; s.rate = rate; s.loop = loop;
    s.mix = fade > 0 ? 0 : 1;
    s.fade = Math.max(0.01, fade);
  }

  setRate(i: number, rate: number) {
    this.s[i].rate = rate;
  }

  update(dt: number) {
    this.s.forEach((s, i) => {
      s.t += dt * s.rate;
      s.prevT += dt * s.prevRate;
      s.mix = Math.min(1, s.mix + dt / s.fade);
      this.write(i);
    });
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
    const s = this.s[i];
    const m = s.mix * s.mix * (3 - 2 * s.mix);
    const c = this.row(s.cur, s.t, s.loop);
    const p = this.row(s.prev, s.prevT, s.prevLoop);
    const pose = this.pose[i];
    pose.r[0] = c.a; pose.r[1] = c.b; pose.r[2] = p.a; pose.r[3] = p.b;
    pose.w[0] = (1 - c.w) * m; pose.w[1] = c.w * m; pose.w[2] = (1 - p.w) * (1 - m); pose.w[3] = p.w * (1 - m);
  }
}
