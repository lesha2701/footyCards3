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

  it("keeps the human's ball at his foot through sharp turns", () => {
    const s = live();
    const me = s.players[s.user];
    // Clear the way: the others far off.
    for (const p of s.players) if (p.i !== me.i && !p.gk) Object.assign(p, { x: p.team === 0 ? -14 : 14, z: p.i % 2 ? 7 : -7 });
    Object.assign(me, { x: -6, z: 0 });
    Object.assign(s.ball, { x: -5.6, z: 0 });
    const legs: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]];
    let far = 0;
    for (const [mx, mz] of legs) {
      for (let i = 0; i < 40; i++) {
        stepMatch(s, { mx, mz, sprint: true, press: null });
        far = Math.max(far, Math.hypot(s.ball.x - me.x, s.ball.z - me.z));
      }
    }
    expect(s.ball.owner).toBe(me.i);
    expect(far).toBeLessThan(0.95);
  });

  it("«Прессинг» runs our man at the ball's man and wins it", () => {
    let won = 0;
    for (const seed of [2, 5, 8, 11, 14]) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const o = s.players.find((p) => p.team === 1 && !p.gk)!;
      Object.assign(o, { x: 3, z: 2, vx: 0, vz: 0 });
      Object.assign(s.ball, { x: 2.6, z: 2, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: o.i, held: -1 });
      for (let i = 0; i < 5 * 60; i++) {
        stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null, chase: true });
        const b = s.ball;
        if (b.lastTeam === 0 || (b.owner >= 0 && s.players[b.owner].team === 0)) { won += 1; break; }
      }
    }
    expect(won).toBeGreaterThanOrEqual(3);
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

describe("pigball AI on the ball", () => {
  it("never stands swaying over a ball a stride away with nobody near (a whole match stood still)", () => {
    const s = createMatch({ home: "A", away: "B", seed: 4, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    // Our men stand (the human touches nothing), the boar has it a stride in front, facing his own goal.
    const o = s.players[6];
    Object.assign(o, { x: 10, z: -3.6, vx: 0, vz: 0, hx: 1, hz: 0 });
    Object.assign(s.ball, { x: 11.5, z: -3.4, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: 6, held: -1 });
    let path = 0, px = s.ball.x, pz = s.ball.z;
    for (let i = 0; i < 6 * 60; i++) {
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null });
      path += Math.hypot(s.ball.x - px, s.ball.z - pz); px = s.ball.x; pz = s.ball.z;
    }
    expect(path).toBeGreaterThan(10);
  });
});

describe("pigball human let go", () => {
  it("runs our man at the ball by himself while the stick is let go", () => {
    const s = createMatch({ home: "A", away: "B", seed: 6, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    Object.assign(me, { x: -4, z: 3, vx: 0, vz: 0 });
    const o = s.players[6];
    Object.assign(o, { x: 4, z: -2, vx: 0, vz: 0 });
    Object.assign(s.ball, { x: 3.6, z: -2, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: 6, held: -1 });
    const far = () => Math.hypot(s.ball.x - s.players[s.user].x, s.ball.z - s.players[s.user].z);
    const d0 = far();
    let closest = d0;
    for (let i = 0; i < 90; i++) { stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null }); closest = Math.min(closest, far()); }
    expect(closest).toBeLessThan(d0 - 4);
  });
});

describe("pigball passes to the human", () => {
  for (const loft of [false, true]) {
    it(`the man a ${loft ? "lofted " : ""}pass is for goes to meet it, whatever the stick says`, () => {
      let got = 0;
      const seeds = [1, 3, 5, 7, 9, 11];
      for (const seed of seeds) {
        const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
        while (s.phase !== Phase.Play) stepMatch(s, null);
        const me = s.players[s.user];
        // The boars far off: the pass is the only thing going on.
        for (const p of s.players) if (p.team === 1 && !p.gk) Object.assign(p, { x: 12, z: p.i - 6 });
        Object.assign(me, { x: -6, z: 0, vx: 0, vz: 0, hx: 1, hz: 0 });
        Object.assign(s.ball, { x: -5.6, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
        const mate = s.players[2];
        Object.assign(mate, { x: 2, z: 5, vx: 0, vz: 0 });
        stepMatch(s, { mx: 0.85, mz: 0.6, sprint: false, press: { k: "pass", loft } });
        for (let i = 0; i < 4 * 60; i++) {
          // The stick pushed the wrong way all along.
          stepMatch(s, { mx: -1, mz: -0.3, sprint: true, press: null });
          if (s.ball.owner === mate.i) { got += 1; break; }
        }
      }
      expect(got).toBeGreaterThanOrEqual(seeds.length - 1);
    });
  }
});
