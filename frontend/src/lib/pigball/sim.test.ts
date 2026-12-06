import { describe, expect, it } from "vitest";

import { Act, BALL_R, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH, Phase, type MatchState } from "./core";
import { createMatch, stepMatch, type Input, type Press } from "./sim";

const play = (seed: number, level = 1, each?: (s: MatchState) => void) => {
  const s = createMatch({ home: "A", away: "B", seed, level }, false);
  let n = 0;
  while (s.phase !== Phase.FullTime && n < 60 * 60 * 5) {
    stepMatch(s, null);
    each?.(s);
    n += 1;
  }
  return s;
};

describe("pigball match", () => {
  it("plays to the final whistle with goals, passes, tackles and saves", () => {
    let goals = 0, passes = 0, tackles = 0, saves = 0, shots = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = play(seed);
      expect(s.phase).toBe(Phase.FullTime);
      for (const t of s.teams) { goals += t.goals; passes += t.passes; tackles += t.tackles; saves += t.saves; shots += t.shots; }
    }
    console.log({ goals, passes, tackles, saves, shots });
    expect(goals).toBeGreaterThan(6);
    expect(passes).toBeGreaterThan(40);
    expect(tackles).toBeGreaterThan(6);
    expect(saves).toBeGreaterThan(3);
  });

  it("keeps the ball inside the boards (or the nets) and never lets it jump", () => {
    let worst = 0;
    play(7, 1, (s) => {
      const b = s.ball;
      expect(Number.isFinite(b.x + b.z + b.y)).toBe(true);
      expect(Math.abs(b.z)).toBeLessThanOrEqual(HALF_W);
      const inNet = Math.abs(b.z) < GOAL_HALF;
      expect(Math.abs(b.x)).toBeLessThanOrEqual(inNet ? HALF_L + NET_DEPTH : HALF_L);
      expect(b.y).toBeGreaterThanOrEqual(BALL_R - 1e-9);
      worst = Math.max(worst, Math.sqrt(b.vx * b.vx + b.vz * b.vz));
    });
    expect(worst).toBeLessThan(32);
  });

  it("never lets two men stand in one another for long", () => {
    let overlaps = 0, ticks = 0;
    play(8, 1, (s) => {
      ticks += 1;
      const ps = s.players;
      for (let a = 0; a < ps.length; a++) for (let c = a + 1; c < ps.length; c++) {
        // A man sliding in goes under, not round.
        if (ps[a].act === Act.Slide || ps[c].act === Act.Slide) continue;
        if (Math.hypot(ps[a].x - ps[c].x, ps[a].z - ps[c].z) < 0.5) overlaps += 1;
      }
    });
    expect(overlaps / ticks).toBeLessThan(0.02);
  });

  it("dribbles by touches: the ball at a man's feet stays near and in front", () => {
    let owned = 0, far = 0, behind = 0;
    play(9, 1, (s) => {
      const b = s.ball;
      if (s.phase !== Phase.Play || b.owner < 0) return;
      const p = s.players[b.owner];
      if (p.act !== Act.None) return;
      owned += 1;
      const dx = b.x - p.x, dz = b.z - p.z;
      if (Math.hypot(dx, dz) > 1.8) far += 1;
      if (dx * p.hx + dz * p.hz < -0.1) behind += 1;
    });
    expect(owned).toBeGreaterThan(500);
    expect(far / owned).toBeLessThan(0.02);
    expect(behind / owned).toBeLessThan(0.1);
  });

  it("is a pure function of the seed", () => {
    const a = play(3), b = play(3);
    expect(a.teams[0].goals).toBe(b.teams[0].goals);
    expect(a.ball.x).toBe(b.ball.x);
  });

  /** A human match in play, the ball at the human's feet. */
  const live = () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    Object.assign(s.ball, { x: me.x + me.hx * 0.4, z: me.z + me.hz * 0.4, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
    return s;
  };
  const press = (p: Press | null): Input => ({ mx: 0, mz: 0, sprint: false, press: p });

  it("lets the human's keeper throw to the man tapped", () => {
    const s = live();
    const k = s.players[0];
    Object.assign(s.ball, { owner: -1, held: 0 });
    Object.assign(k, { act: Act.Hold, actT: 20, actLen: 240 });
    stepMatch(s, press({ k: "throw", to: 2 }));
    expect(k.act).toBe(Act.Kick);
    for (let i = 0; i < 14; i++) stepMatch(s, press(null));
    expect(s.ball.held).toBe(-1);
    expect(s.ball.to).toBe(2);
  });

  it("fires the super strike only when charged", () => {
    const s = live();
    s.power[0] = 0.5;
    stepMatch(s, press({ k: "super" }));
    expect(s.players[s.user].act).not.toBe(Act.Kick);
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    expect(s.players[s.user].act).toBe(Act.Kick);
    let fire = false;
    for (let i = 0; i < 20; i++) { stepMatch(s, press(null)); fire ||= s.ball.fire; }
    expect(fire).toBe(true);
    expect(s.power[0]).toBeLessThan(0.1);
  });

  it("does a trick on the ball and keeps it", () => {
    const s = live();
    const me = s.players[s.user];
    stepMatch(s, press({ k: "feint" }));
    expect(me.act).toBe(Act.Feint);
    for (let i = 0; i < 40 && me.act === Act.Feint; i++) stepMatch(s, press(null));
    expect(Math.hypot(s.ball.x - me.x, s.ball.z - me.z)).toBeLessThan(1.2);
  });

  it("takes the ball off a man who just stands over it by his own goal", () => {
    for (const seed of [5, 11, 17]) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      Object.assign(me, { x: -17.2, z: 0.3, vx: 0, vz: 0, hx: 1, hz: 0 });
      Object.assign(s.ball, { x: -16.7, z: 0.8, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
      let lost = -1;
      for (let i = 0; i < 6 * 60 && lost < 0; i++) {
        stepMatch(s, press(null));
        if (s.ball.owner !== me.i) lost = i;
      }
      expect(lost).toBeGreaterThanOrEqual(0);
    }
  });

  it("never lets a keeper stand over the ball at his feet: picked up in his box, played out of it", () => {
    for (const [x, inside] of [[16.3, true], [10, false]] as const) {
      const s = createMatch({ home: "A", away: "B", seed: 3, level: 1 }, false);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const k = s.players[4];
      Object.assign(k, { x, z: 0, vx: 0, vz: 0, hx: -1, hz: 0 });
      Object.assign(s.ball, { x: x - 0.4, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: 4, held: -1 });
      for (let i = 0; i < 30; i++) stepMatch(s, null);
      if (inside) expect(s.ball.held === 4 || s.ball.last === 4).toBe(true);
      else expect(s.ball.owner).not.toBe(4);
    }
  });
});
