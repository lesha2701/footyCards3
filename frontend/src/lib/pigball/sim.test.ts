import { describe, expect, it } from "vitest";

import { Act, BALL_R, GOAL_H, GROUND_ROLL, Kick, BREED_BEAR, BREED_NINJA, BREED_HIPPO, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_MAN, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH, Phase, stepBall, type Ground, type MatchEvent, type MatchState } from "./core";
import { createMatch, stepMatch, type Input, type Press } from "./sim";
import { CHAIN_FLY, CHAIN_PULL, FRIDGE_FALL } from "./extras";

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
    // (Twelve matches: six alone swing too much — 3 to 9 saves.)
    for (let seed = 1; seed <= 12; seed++) {
      const s = play(seed);
      expect(s.phase).toBe(Phase.FullTime);
      for (const t of s.teams) { goals += t.goals; passes += t.passes; tackles += t.tackles; saves += t.saves; shots += t.shots; }
    }
    console.log({ goals, passes, tackles, saves, shots });
    expect(goals).toBeGreaterThan(12);
    expect(passes).toBeGreaterThan(80);
    expect(tackles).toBeGreaterThan(12);
    // (Only the turned-away ones count: most good dives now hold it.)
    expect(saves).toBeGreaterThan(2);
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
    // The quickest ball there is: the pig's «ТАРАН» (37 m/s).
    expect(worst).toBeLessThan(38);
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
    // Over a few matches: one seed alone swings (0–6% far), whatever the dribble.
    let owned = 0, far = 0, behind = 0;
    for (let seed = 1; seed <= 12; seed++) play(seed, 1, (s) => {
      const b = s.ball;
      if (s.phase !== Phase.Play || b.owner < 0) return;
      const p = s.players[b.owner];
      if (p.act !== Act.None) return;
      owned += 1;
      const dx = b.x - p.x, dz = b.z - p.z;
      if (Math.hypot(dx, dz) > 1.8) far += 1;
      if (dx * p.hx + dz * p.hz < -0.1) behind += 1;
    });
    expect(owned).toBeGreaterThan(3000);
    // (In space it's knocked on a stride ahead: now and then a little further.)
    expect(far / owned).toBeLessThan(0.05);
    // (Match to match it swings 2–16%; the mean sits near 10%.)
    expect(behind / owned).toBeLessThan(0.12);
  });

  it("the keeper is beatable: about half of clean shots from 8 m go in, long shots far fewer", () => {
    const rate = (far: number) => {
      let goals = 0, n = 0;
      for (let seed = 1; seed <= 30; seed++) for (const power of [0.3, 0.7, 1]) {
        const s = createMatch({ home: "A", away: "B", seed: seed * 7 + far, level: 1 }, true);
        while (s.phase !== Phase.Play) stepMatch(s, null);
        const me = s.players[s.user], d = me.team === 0 ? 1 : -1, z = ((seed % 5) - 2) * 1.5;
        const away = () => { for (const o of s.players) if (!o.gk && o !== me) Object.assign(o, { x: -d * 15, z: 0 }); };
        Object.assign(me, { x: d * (HALF_L - far), z, vx: d * 3, vz: 0, hx: d, hz: 0 });
        Object.assign(s.ball, { x: me.x + d * 0.45, z, y: BALL_R, vx: d * 3, vy: 0, vz: 0, owner: me.i, held: -1 });
        away();
        const g0 = s.teams[me.team].goals, sv0 = s.teams[1 - me.team].saves;
        stepMatch(s, { mx: d, mz: 0, sprint: false, press: { k: "shot", power } });
        // The shot itself: in, or saved (a rebound tucked in after doesn't count).
        for (let t = 0; t < 200; t++) {
          away(); stepMatch(s, press(null));
          if (s.teams[me.team].goals > g0) { goals += 1; break; }
          if (s.teams[1 - me.team].saves > sv0 || s.ball.held >= 0) break;
        }
        n += 1;
      }
      return goals / n;
    };
    const near = rate(8), long = rate(18);
    expect(near).toBeGreaterThan(0.35);
    expect(near).toBeLessThan(0.7);
    expect(long).toBeLessThan(near);
  });

  it("is a pure function of the seed", () => {
    const a = play(3), b = play(3);
    expect(a.teams[0].goals).toBe(b.teams[0].goals);
    expect(a.ball.x).toBe(b.ball.x);
  });

  /** A human match in play, the ball at the human's feet. */
  const live = (snow = false) => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, snow }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    Object.assign(s.ball, { x: me.x + me.hx * 0.4, z: me.z + me.hz * 0.4, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
    return s;
  };
  const press = (p: Press | null): Input => ({ mx: 0, mz: 0, sprint: false, press: p });
  /** Kept off the boards (a run that ends at them isn't the point here). */
  const clampX = (v: number) => Math.max(-8, Math.min(8, v));

  it("sprinting with it, his touches go further out in front than at a run (EA FC / PES)", () => {
    const lead = (sprint: boolean) => {
      const s = live();
      const me = s.players[s.user];
      let sum = 0, n = 0;
      for (let t = 0; t < 150; t++) {
        // Nobody of theirs at him: the touches themselves, not a tussle for the ball.
        for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: 40, z: 0, vx: 0, vz: 0 });
        stepMatch(s, { mx: me.hx, mz: me.hz, sprint, press: null });
        const b = s.ball;
        if (b.owner !== me.i || me.act !== Act.None || t < 40) continue;
        sum += (b.x - me.x) * me.hx + (b.z - me.z) * me.hz;
        n += 1;
      }
      return n ? sum / n : 0;
    };
    const run = lead(false), sprint = lead(true);
    expect(sprint).toBeGreaterThan(run + 0.1);
    expect(sprint).toBeLessThan(1.8);
  });

  it("the human keeps it at his feet: running, sprinting, turning, pulling up — it neither runs off nor stays behind", () => {
    const s = live();
    const me = s.players[s.user];
    // A course: on, sprint, a right angle, right round, pull up, off again (half a second each).
    const legs: [number, number, boolean][] = [[1, 0, false], [1, 0, true], [0, 1, false], [0.7, -0.7, true], [-1, 0, false], [-1, 0, true], [0, 0, false], [0, -1, false], [1, 0, true], [-1, 0.2, false]];
    let far = 0, lost = 0, n = 0;
    for (const [mx, mz, sprint] of legs) {
      for (let t = 0; t < 40; t++) {
        for (const o of s.players) if (o.team === 1) Object.assign(o, { x: 40, z: 0, vx: 0, vz: 0 });
        Object.assign(me, { x: clampX(me.x), z: Math.max(-5, Math.min(5, me.z)) });
        stepMatch(s, { mx, mz, sprint, press: null });
        if (me.act !== Act.None) continue;
        if (s.ball.owner !== me.i) { lost += 1; continue; }
        far = Math.max(far, Math.hypot(s.ball.x - me.x, s.ball.z - me.z));
        n += 1;
      }
    }
    expect(lost).toBe(0);
    expect(n).toBeGreaterThan(300);
    expect(far).toBeLessThan(1.6);
  });

  it("dribbles with both feet: turns hand the ball to the foot that made them (EA FC / PES)", () => {
    let left = 0, right = 0, turns = 0, sharpInside = 0, sharp = 0;
    for (let seed = 1; seed <= 4; seed++) play(seed, 1, (s) => {
      for (const e of s.ev) {
        if (e.t !== "touch" || e.drag) continue;
        if (e.foot === 1) left += 1; else right += 1;
        if (e.turn) {
          turns += 1;
          // A sharp turn to his right is played with his left foot's inside, and the other way.
          if (e.sharp) { sharp += 1; if ((e.turn > 0) === (e.foot === 1)) sharpInside += 1; }
        }
      }
    });
    expect(turns).toBeGreaterThan(20);
    expect(left).toBeGreaterThan((left + right) * 0.06);
    expect(right).toBeGreaterThan(left);
    expect(sharpInside).toBe(sharp);
  });

  describe("a pass to the human's man (EA FC's receiver assist)", () => {
    /** The human on the ball in midfield, a team-mate 7 m square of him, nobody else near. */
    const square = (seed: number) => {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      const mate = s.players.find((p) => p.team === me.team && p.i !== me.i && !p.gk)!;
      for (const p of s.players) {
        if (p.gk || p === me || p === mate) continue;
        Object.assign(p, { x: p.team === me.team ? -10 : -14, z: (p.i % 4) * 2 - 3, vx: 0, vz: 0 });
      }
      Object.assign(me, { x: 0, z: -3.5, hx: 0, hz: 1, vx: 0, vz: 0 });
      Object.assign(mate, { x: 0, z: 3.5, vx: 0, vz: 0 });
      Object.assign(s.ball, { x: 0, z: -3.1, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1, to: -1 });
      stepMatch(s, { mx: 0, mz: 1, sprint: false, press: { k: "pass" } });
      for (let t = 0; t < 30 && s.ball.to !== mate.i; t++) stepMatch(s, { mx: 0, mz: 1, sprint: false, press: null });
      return { s, mate };
    };

    it("the thumb still down from the pass doesn't run the receiver off the ball", () => {
      for (const seed of [3, 5, 8]) {
        const { s, mate } = square(seed);
        expect(s.ball.to).toBe(mate.i);
        // Still pushed the way of the pass, sprinting: for the receiver that is away from the ball.
        for (let t = 0; t < 120 && s.ball.owner !== mate.i; t++) stepMatch(s, { mx: 0, mz: 1, sprint: true, press: null });
        expect(s.ball.owner).toBe(mate.i);
        expect(s.user).toBe(mate.i);
      }
    });

    it("the stick in the ball's flight picks the first touch: it goes that way", () => {
      for (const seed of [3, 5, 8]) {
        const { s, mate } = square(seed);
        stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null });
        // Towards their goal, square to the ball's run.
        const dir = 1;
        for (let t = 0; t < 120 && s.ball.owner !== mate.i; t++) stepMatch(s, { mx: dir, mz: 0, sprint: false, press: null });
        expect(s.ball.owner).toBe(mate.i);
        expect(mate.hx).toBeGreaterThan(0.9);
        const x0 = s.ball.x;
        for (let t = 0; t < 12; t++) stepMatch(s, { mx: dir, mz: 0, sprint: false, press: null });
        expect(s.ball.x - x0).toBeGreaterThan(0.5);
      }
    });

    it("a short pass is still firm, and he doesn't come back for it: he takes it into space", () => {
      for (const seed of [3, 5, 8]) {
        const { s, mate } = square(seed);
        // 7 m apart: it arrives quick, not a dying ball.
        const z0 = mate.z;
        let arrive = 0, back = 0;
        for (let t = 0; t < 120 && s.ball.owner !== mate.i; t++) {
          arrive = Math.hypot(s.ball.vx, s.ball.vz);
          stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null });
          back = Math.min(back, mate.z - z0);
        }
        expect(s.ball.owner).toBe(mate.i);
        expect(arrive).toBeGreaterThan(10.5);
        // The ball came along +z: he never stepped back towards the passer.
        expect(back).toBeGreaterThan(-0.3);
        // First touch: turned off the new way, and he goes with it — it stays his, at his boot.
        const x0 = mate.x, zb = mate.z;
        for (let t = 0; t < 30; t++) {
          stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null });
          expect(s.ball.owner).toBe(mate.i);
          expect(Math.hypot(s.ball.x - mate.x, s.ball.z - mate.z)).toBeLessThan(1.2);
        }
        expect(Math.hypot(mate.x - x0, mate.z - zb)).toBeGreaterThan(0.5);
      }
    });

    it("after the game changes his man, the old thumb steers nobody for a moment", () => {
      const { s, mate } = square(5);
      stepMatch(s, { mx: 0, mz: 1, sprint: false, press: null });
      // Switched at the pass with the stick down: locked, the receiver goes by himself.
      expect(s.user).toBe(mate.i);
      expect(s.lockX[0] !== 0 || s.lockZ[0] !== 0).toBe(true);
      // Let go: the lock is gone.
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: null });
      expect(s.lockX[0] === 0 && s.lockZ[0] === 0).toBe(true);
    });
  });

  it("lets the human's keeper throw to the man tapped", () => {
    const s = live();
    const k = s.players[0];
    Object.assign(s.ball, { owner: -1, held: 0 });
    Object.assign(k, { act: Act.Hold, actT: 20, actLen: 240 });
    stepMatch(s, press({ k: "throw", to: 2 }));
    expect(k.act).toBe(Act.Kick);
    // Far off, it's punted: the drop onto his foot first.
    for (let i = 0; i < 34; i++) stepMatch(s, press(null));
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

  it("runs over the chicken for a bit of the super", () => {
    const s = live();
    const me = s.players[s.user];
    s.power[0] = 0;
    const c = s.critters[0];
    Object.assign(c, { x: me.x + 2, z: me.z, vx: 0, vz: 0, away: 0 });
    Object.assign(me, { hx: 1, hz: 0 });
    let hit = false;
    for (let i = 0; i < 90 && !hit; i++) {
      // Cornered: it can't get away.
      Object.assign(c, { x: me.x + 0.3, z: me.z });
      stepMatch(s, { mx: 1, mz: 0, sprint: true, press: null });
      hit = s.ev.some((e) => e.t === "chicken");
    }
    expect(hit).toBe(true);
    expect(s.power[0]).toBeGreaterThan(0.3);
    expect(c.away).toBeGreaterThan(0);
  });

  it("punches the man on the ball: he's dazed and it's loose; only a few a match", () => {
    const s = live();
    const me = s.players[s.user];
    const o = s.players[6];
    Object.assign(o, { x: me.x + 0.9, z: me.z, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: o.x + 0.4, z: o.z, owner: o.i, vx: 0, vz: 0 });
    stepMatch(s, press({ k: "punch" }));
    expect(me.act).toBe(Act.Punch);
    let dazed = false;
    for (let i = 0; i < 20; i++) { stepMatch(s, press(null)); dazed ||= o.act === Act.Dazed; }
    expect(dazed).toBe(true);
    expect(s.ball.owner).not.toBe(o.i);
    while (s.fists[0] > 0) { s.fists[0] -= 1; }
    me.act = Act.None;
    stepMatch(s, press({ k: "punch" }));
    expect(me.act).not.toBe(Act.Punch);
  });

  it("«Холодильник»: the bear's super in their half drops a fridge on their keeper — down two seconds, the goal his", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, breeds: Array.from({ length: 8 }, () => BREED_BEAR) }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    const gk = s.players.find((q) => q.gk && q.team === 1)!;
    // In our own half: nothing.
    Object.assign(me, { x: -5, z: 0, act: Act.None });
    Object.assign(s.ball, { x: me.x + 0.3, z: me.z, y: BALL_R, owner: me.i, held: -1, vx: 0, vz: 0 });
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    expect(s.fridge).toBeNull();
    // In theirs: it falls, lands on him, he's down for two seconds.
    Object.assign(me, { x: 8, z: 0 });
    Object.assign(s.ball, { x: me.x + 0.3, z: me.z, owner: me.i });
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    expect(s.fridge?.on).toBe(gk.i);
    expect(s.power[0]).toBe(0);
    for (let i = 0; i < FRIDGE_FALL + 2; i++) stepMatch(s, press(null));
    expect(gk.act).toBe(Act.Knocked);
    // Into the empty goal: the bear's super, whoever scores.
    Object.assign(s.ball, { x: HALF_L - 0.5, z: 0, y: BALL_R, owner: -1, held: -1, vx: 8, vz: 0, vy: 0 });
    let goal: MatchEvent | undefined;
    for (let i = 0; i < 30 && !goal; i++) { stepMatch(s, press(null)); goal = s.ev.find((e) => e.t === "goal"); }
    expect(goal).toMatchObject({ t: "goal", team: 0, sup: true });
  });

  it("«Цепь»: on the ball the ninja pulls their keeper out of goal; without it, the man on the ball to him", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, breeds: Array.from({ length: 8 }, () => BREED_NINJA) }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    const gk = s.players.find((q) => q.gk && q.team === 1)!;
    Object.assign(me, { x: 6, z: 0, act: Act.None });
    Object.assign(s.ball, { x: me.x + 0.3, z: me.z, y: BALL_R, owner: me.i, held: -1, vx: 0, vz: 0 });
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    expect(s.chain).toMatchObject({ on: gk.i, gk: true });
    expect(s.power[0]).toBe(0);
    for (let i = 0; i < CHAIN_FLY + CHAIN_PULL + 2; i++) stepMatch(s, press(null));
    // Out of his goal, by the ninja, stunned.
    expect(gk.act).toBe(Act.Knocked);
    expect(Math.abs(gk.x - HALF_L)).toBeGreaterThan(5);
    Object.assign(s.ball, { x: HALF_L - 0.5, z: 0, y: BALL_R, owner: -1, held: -1, vx: 8, vz: 0, vy: 0 });
    let goal: MatchEvent | undefined;
    for (let i = 0; i < 30 && !goal; i++) { stepMatch(s, press(null)); goal = s.ev.find((e) => e.t === "goal"); }
    expect(goal).toMatchObject({ t: "goal", team: 0, sup: true, sb: BREED_NINJA });
  });

  it("«Цепь» in defence: the man on the ball comes to the ninja, the ball with him, and stands stunned", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, breeds: Array.from({ length: 8 }, () => BREED_NINJA) }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    const o = s.players[6];
    Object.assign(me, { x: -8, z: 0, act: Act.None });
    Object.assign(o, { x: 1, z: 2, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: o.x + 0.3, z: o.z, y: BALL_R, owner: o.i, held: -1, vx: 0, vz: 0 });
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    expect(s.chain).toMatchObject({ on: o.i, gk: false });
    for (let i = 0; i < CHAIN_FLY + CHAIN_PULL; i++) stepMatch(s, press(null));
    expect(o.act).toBe(Act.Knocked);
    expect(Math.hypot(o.x - me.x, o.z - me.z)).toBeLessThan(3);
    expect(Math.hypot(s.ball.x - me.x, s.ball.z - me.z)).toBeLessThan(3.5);
  });

  it("kicks a man down with a bought roundhouse, only as many as bought", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, kicks: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    expect(s.boots).toEqual([1, 1]);
    const me = s.players[s.user];
    const o = s.players[6];
    Object.assign(o, { x: me.x + 1.2, z: me.z, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: o.x + 0.4, z: o.z, y: BALL_R, owner: o.i, held: -1, vx: 0, vz: 0 });
    stepMatch(s, press({ k: "boot" }));
    expect(me.act).toBe(Act.Roundhouse);
    let down = false;
    for (let i = 0; i < 40; i++) { stepMatch(s, press(null)); down ||= o.act === Act.Knocked; }
    expect(down).toBe(true);
    expect(s.boots[0]).toBe(0);
    me.act = Act.None;
    stepMatch(s, press({ k: "boot" }));
    expect(me.act).not.toBe(Act.Roundhouse);
  });

  it("throws a tomato: the man on the ball slips and loses it", () => {
    const s = live();
    const me = s.players[s.user];
    const o = s.players[6];
    Object.assign(o, { x: me.x + 7, z: me.z, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: o.x + 0.4, z: o.z, owner: o.i, vx: 0, vz: 0 });
    const left = s.ammo[0];
    stepMatch(s, press({ k: "tomato" }));
    expect(s.ammo[0]).toBe(left - 1);
    const ox = o.x, oz = o.z;
    let slipped = false;
    for (let i = 0; i < 90 && !slipped; i++) {
      if (o.act !== Act.Slip) Object.assign(o, { x: ox, z: oz, vx: 0, vz: 0 });
      stepMatch(s, press(null));
      slipped = o.act === Act.Slip;
    }
    expect(slipped).toBe(true);
    expect(s.ball.owner).not.toBe(o.i);
  });

  it("throws snowballs only in the snow: the man reels and loses the ball", () => {
    expect(live().snowballs).toEqual([0, 0]);
    const s = live(true);
    expect(s.snowballs).toEqual([5, 5]);
    const me = s.players[s.user];
    const o = s.players[6];
    Object.assign(o, { x: me.x + 7, z: me.z, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: o.x + 0.4, z: o.z, owner: o.i, vx: 0, vz: 0 });
    const tomatoes = s.ammo[0];
    stepMatch(s, press({ k: "snowball" }));
    expect(s.snowballs[0]).toBe(4);
    expect(s.ammo[0]).toBe(tomatoes);
    expect(s.tomatoes[0]?.snow).toBe(true);
    const ox = o.x, oz = o.z;
    let hit = false;
    for (let i = 0; i < 90 && !hit; i++) {
      if (o.act !== Act.Stagger) Object.assign(o, { x: ox, z: oz, vx: 0, vz: 0 });
      stepMatch(s, press(null));
      hit = o.act === Act.Stagger;
    }
    expect(hit).toBe(true);
    expect(s.ball.owner).not.toBe(o.i);
  });

  it("strikes each breed's own super: the ram, the dry leaf, the zigzag, the torpedo, the sting, the banana", () => {
    const fly = (breed: number) => {
      const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, breeds: Array(8).fill(breed) }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      Object.assign(me, { x: 8, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
      for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: -12, vx: 0, vz: 0 });
      Object.assign(s.ball, { x: me.x + 0.4, z: me.z, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
      s.power[0] = 1;
      stepMatch(s, press({ k: "super" }));
      let top = 0, pace = 0, flips = 0, last = 0, ev = -1, skim = 0, turns = 0, side = 0;
      for (let i = 0; i < 60; i++) {
        stepMatch(s, press(null));
        for (const e of s.ev) if (e.t === "super") ev = e.breed;
        if (!s.ball.fire) continue;
        top = Math.max(top, s.ball.y);
        if (top <= BALL_R + 0.01) skim += 1;
        if (side && Math.sign(s.ball.vz) !== side) turns += 1;
        side = Math.sign(s.ball.vz);
        pace = Math.max(pace, Math.hypot(s.ball.vx, s.ball.vz));
        if (last && Math.sign(s.ball.curl) !== last) flips += 1;
        if (s.ball.curl) last = Math.sign(s.ball.curl);
      }
      return { top, pace, flips, ev, skim, turns };
    };
    const ram = fly(BREED_PIG), leaf = fly(BREED_MAN), zig = fly(BREED_WOLF), shark = fly(BREED_SHARK), bee = fly(BREED_BEE), girl = fly(BREED_GIRL);
    expect([ram.ev, leaf.ev, zig.ev, shark.ev, bee.ev]).toEqual([BREED_PIG, BREED_MAN, BREED_WOLF, BREED_SHARK, BREED_BEE]);
    expect(bee.turns).toBeGreaterThan(0);
    expect(girl.ev).toBe(BREED_GIRL);
    expect(girl.flips).toBe(0);
    expect(shark.skim).toBeGreaterThan(3);
    expect(shark.top).toBeGreaterThan(0.5);
    expect(ram.pace).toBeGreaterThan(zig.pace);
    expect(ram.top).toBeLessThan(1.2);
    expect(leaf.top).toBeGreaterThan(ram.top + 0.8);
    expect(zig.flips).toBeGreaterThan(0);
    // «Молния»: the fastest, high; «Десант»: sky-high.
    const bolt = fly(BREED_BLONDE), para = fly(BREED_PARA);
    expect([bolt.ev, para.ev]).toEqual([BREED_BLONDE, BREED_PARA]);
    expect(bolt.pace).toBeGreaterThan(ram.pace);
    expect(bolt.top).toBeGreaterThan(ram.top);
    expect(para.top).toBeGreaterThan(leaf.top + 2);
  });

  it("Пеналду's super: flicks it up and strikes it over his head", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, breeds: Array(8).fill(BREED_PENALDO) }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    Object.assign(me, { x: 8, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: -12, vx: 0, vz: 0 });
    Object.assign(s.ball, { x: me.x + 0.4, z: me.z, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
    s.power[0] = 1;
    stepMatch(s, press({ k: "super" }));
    let top = 0, bike = false, fire = false;
    for (let i = 0; i < 150 && !fire; i++) {
      stepMatch(s, press(null));
      top = Math.max(top, s.ball.y);
      bike ||= me.kick?.kind === Kick.Bicycle;
      fire ||= s.ball.fire && s.ball.kind === Kick.Bicycle;
    }
    expect(top).toBeGreaterThan(2);
    expect(bike).toBe(true);
    expect(fire).toBe(true);
  });

  it("shoots first time when the shot is pressed as a pass comes", () => {
    const s = live();
    const me = s.players[s.user];
    Object.assign(me, { x: 10, z: 0, vx: 0, vz: 0, hx: 1, hz: 0 });
    // Nobody of theirs near to cut it out.
    for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: -12, z: o.z, vx: 0, vz: 0 });
    // A ground pass from a team-mate, on its way to him.
    Object.assign(s.ball, { x: 4, z: 0, y: BALL_R, vx: 9, vy: 0, vz: 0, owner: -1, held: -1, to: me.i, last: 2, lastTeam: 0, since: 3 });
    stepMatch(s, press({ k: "shot", power: 0.6 }));
    let kicked = false;
    for (let i = 0; i < 60 && !kicked; i++) {
      stepMatch(s, press(null));
      kicked = s.ev.some((e) => e.t === "kick" && e.p === me.i);
    }
    expect(kicked).toBe(true);
    expect(s.ball.vx).toBeGreaterThan(12);
  });

  it("a shot straight out of a trick is a combo: harder, and it charges the super", () => {
    const s = live();
    const me = s.players[s.user];
    for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: -15, z: 0 });
    Object.assign(me, { x: 6, z: 0, hx: 1, hz: 0, vx: 0, vz: 0 });
    Object.assign(s.ball, { x: 6.4, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
    s.power[0] = 0;
    stepMatch(s, press({ k: "feint" }));
    for (let i = 0; i < 40 && me.act === Act.Feint; i++) stepMatch(s, press(null));
    let combo: MatchEvent | undefined;
    stepMatch(s, { mx: 1, mz: 0, sprint: false, press: { k: "shot", power: 0.6 } });
    for (let i = 0; i < 40 && !combo; i++) { stepMatch(s, press(null)); combo = s.ev.find((e) => e.t === "combo"); }
    expect(combo).toMatchObject({ t: "combo", p: me.i, k: "feint" });
    expect(s.power[0]).toBeGreaterThan(0.15);
  });

  it("two of them racing for a loose ball side by side: now and then one is shouldered off his feet", () => {
    let barges = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, false);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const a = s.players.find((q) => q.team === 0 && !q.gk)!, b = s.players.find((q) => q.team === 1 && !q.gk)!;
      for (const o of s.players) if (!o.gk && o !== a && o !== b) Object.assign(o, { x: o.team === 0 ? -14 : 14, z: 7 });
      Object.assign(a, { x: 0, z: 0.3, vx: 5, vz: 0, hx: 1, hz: 0 });
      Object.assign(b, { x: 0, z: -0.3, vx: 5, vz: 0, hx: 1, hz: 0 });
      Object.assign(s.ball, { x: 3, z: 0, y: BALL_R, vx: 3, vy: 0, vz: 0, owner: -1, held: -1 });
      for (let i = 0; i < 30; i++) {
        stepMatch(s, null);
        if (s.ev.some((e) => e.t === "barge" && e.loose)) { barges += 1; break; }
      }
    }
    expect(barges).toBeGreaterThan(2);
    expect(barges).toBeLessThan(20);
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
    // Touch and roll, a touch every step: never further than a stride's roll from him.
    expect(far).toBeLessThan(1.25);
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

describe("a match with a friend", () => {
  const script = (t: number, team: number): Input => {
    // A made-up but busy player: runs about, sprints, presses buttons now and then.
    const a = (t * (team ? 0.037 : 0.051)) % (Math.PI * 2);
    const keys: (Press | null)[] = [null, { k: "pass" }, { k: "shot", power: 0.8 }, { k: "tackle" }, { k: "switch" }, { k: "super" }];
    return { mx: Math.cos(a), mz: Math.sin(a), sprint: t % 90 < 40, press: t % 23 === 0 ? keys[(t / 23 + team) % keys.length] : null };
  };
  const play = (seed: number) => {
    const s = createMatch({ home: "A", away: "B", seed, level: 1, versus: true, kicks: 3 }, true);
    for (let t = 0; t < 60 * 70 && s.phase !== Phase.FullTime; t++) stepMatch(s, script(t, 0), script(t, 1));
    return s;
  };

  it("has a human on each side, each with his own bought kicks", () => {
    expect(createMatch({ home: "A", away: "B", seed: 1, level: 2, versus: true, boots: [2, 1] }, true).boots).toEqual([2, 1]);
    const s = createMatch({ home: "A", away: "B", seed: 1, level: 2, versus: true, kicks: 3 }, true);
    expect(s.players[s.user].team).toBe(0);
    expect(s.players[s.user1].team).toBe(1);
    expect(s.players[s.user1].human).toBe(true);
    expect(s.boots).toEqual([0, 0]);
    expect(s.skill[0]).toBe(s.skill[1]);
  });

  it("plays out the same on both phones from the same inputs", () => {
    const a = play(77), b = play(77);
    expect(a.tick).toBeGreaterThan(60 * 60);
    expect(JSON.stringify({ ...a, ev: [] })).toBe(JSON.stringify({ ...b, ev: [] }));
  });

  it("moves team 1's man by the second input", () => {
    const s = createMatch({ home: "A", away: "B", seed: 3, level: 1, versus: true }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null, null);
    const me = s.players[s.user1];
    Object.assign(s.ball, { x: 0, z: 6, owner: -1, held: -1, vx: 0, vz: 0 });
    const z0 = me.z;
    for (let t = 0; t < 40; t++) stepMatch(s, null, { mx: 0, mz: -1, sprint: false, press: null });
    expect(me.z).toBeLessThan(z0 - 1.5);
  });
});

describe("acrobatics and contact", () => {
  it("now and then a back-heel, a «радуга», a shoulder and a diving header — and goals tell how they were scored", () => {
    let heel = 0, rainbow = 0, barge = 0, fish = 0, goals = 0, told = 0;
    for (let seed = 1; seed <= 24; seed++) {
      play(seed, 1, (s) => {
        for (const e of s.ev) {
          if (e.t === "kick" && e.how === 2) heel += 1;
          if (e.t === "kick" && e.how === 1) fish += 1;
          if (e.t === "feint" && e.rainbow) rainbow += 1;
          if (e.t === "barge") barge += 1;
          if (e.t === "goal") { goals += 1; if (typeof e.kind === "number" && typeof e.how === "number" && typeof e.sup === "boolean") told += 1; }
        }
      });
    }
    console.log({ heel, rainbow, barge, fish, goals });
    expect(told).toBe(goals);
    expect(heel).toBeGreaterThan(0);
    expect(rainbow).toBeGreaterThan(0);
    expect(barge).toBeGreaterThan(0);
    expect(fish).toBeGreaterThan(0);
  });
});

describe("the grounds' traps", () => {
  const run = (setup: { snow?: boolean; beach?: boolean }, seed: number) => {
    const s = createMatch({ home: "A", away: "B", seed, level: 1, ...setup }, false);
    let waves = 0, iced = 0;
    while (s.phase !== Phase.FullTime) {
      stepMatch(s, null);
      for (const e of s.ev) if (e.t === "wave") waves += 1;
      for (const p of s.players) {
        for (let k = 0; k < s.ice.length; k += 3) if (Math.hypot(p.x - s.ice[k], p.z - s.ice[k + 1]) < s.ice[k + 2]) iced += 1;
      }
      expect(Math.abs(s.ball.z)).toBeLessThanOrEqual(HALF_W);
    }
    return { s, waves, iced };
  };
  it("lays ice in the snow (men cross it) and sends waves on the beach — the same for the same seed", () => {
    const snow = run({ snow: true }, 5);
    expect(snow.s.ice.length).toBeGreaterThanOrEqual(6);
    expect(snow.iced).toBeGreaterThan(0);
    expect(snow.waves).toBe(0);
    const beach = run({ beach: true }, 5);
    expect(beach.s.ice.length).toBe(0);
    expect(beach.waves).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(run({ beach: true }, 5).s)).toBe(JSON.stringify(beach.s));
    expect(JSON.stringify(run({ snow: true }, 5).s)).toBe(JSON.stringify(snow.s));
  });
});

describe("the pitch underfoot", () => {
  /** How far a ball sent at 8 m/s rolls on this ground, and the man carrying one there. */
  const roll = (ground: Ground) => {
    const s = createMatch({ home: "A", away: "B", seed: 4, level: 1, ground }, true);
    Object.assign(s.ball, { x: -10, z: 0, y: BALL_R, vx: 8, vy: 0, vz: 0, owner: -1, held: -1 });
    for (let n = 0; n < 600; n++) stepBall(s);
    return s.ball.x + 10;
  };

  it("lets the ball run on grass, holds it on sand, snow in between", () => {
    const sand = roll("sand"), grass = roll("grass"), snow = roll("snow");
    expect(sand).toBeCloseTo((8 * 8) / (2 * GROUND_ROLL.sand), 0);
    expect(grass).toBeGreaterThan(sand * 1.5);
    expect(snow).toBeGreaterThan(sand);
    expect(snow).toBeLessThan(grass);
  });

  it("keeps the carried ball with him at his pace on any ground", () => {
    for (const ground of ["sand", "grass"] as Ground[]) {
      const s = createMatch({ home: "A", away: "B", seed: 5, level: 1, ground }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      for (const p of s.players) if (p.i !== me.i && !p.gk) Object.assign(p, { x: p.team === me.team ? -16 : 16, z: p.i % 2 ? 11 : -11 });
      Object.assign(me, { x: -12, z: -3, hx: 1, hz: 0, vx: 0, vz: 0 });
      Object.assign(s.ball, { x: -11.6, z: -3, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
      let lo = 99, hi = 0, far = 0;
      for (let n = 1; n < 120; n++) {
        stepMatch(s, { mx: 1, mz: 0, sprint: false, press: null });
        expect(s.ball.owner).toBe(me.i);
        if (n < 45) continue;
        const v = Math.hypot(s.ball.vx, s.ball.vz);
        lo = Math.min(lo, v); hi = Math.max(hi, v);
        far = Math.max(far, Math.hypot(s.ball.x - me.x, s.ball.z - me.z));
      }
      // In space a touch every other stride (as in any top-flight match): pushed on out in front, it
      // slows between touches round his 4.5 m/s, and is never more than a stride ahead of him.
      expect(lo).toBeGreaterThan(3);
      expect(hi).toBeLessThan(8.5);
      expect(far).toBeLessThan(1.8);
    }
  });
});

describe("the drag-back and the roof of the net", () => {
  it("the stick right round drags it back under his sole and he goes the other way with it", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user];
    for (const p of s.players) if (p.i !== me.i && !p.gk) Object.assign(p, { x: p.team === me.team ? -16 : 16, z: p.i % 2 ? 10 : -10, vx: 0, vz: 0 });
    Object.assign(me, { x: -10, z: 0, hx: 1, hz: 0, vx: 0, vz: 0 });
    Object.assign(s.ball, { x: -9.6, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1 });
    for (let k = 0; k < 50; k++) stepMatch(s, { mx: 1, mz: 0, sprint: false, press: null });
    let drag = false, ahead = 0, far = 0;
    for (let k = 0; k < 60; k++) {
      stepMatch(s, { mx: -1, mz: 0, sprint: false, press: null });
      if (s.ev.some((e) => e.t === "touch" && e.drag)) drag = true;
      if (k >= 30) { ahead += me.x - s.ball.x; far = Math.max(far, Math.hypot(s.ball.x - me.x, s.ball.z - me.z)); }
    }
    expect(drag).toBe(true);
    expect(s.ball.owner).toBe(me.i);
    expect(me.vx).toBeLessThan(-3);
    expect(ahead / 30).toBeGreaterThan(0.2);
    expect(far).toBeLessThan(1);
  });

  it("a ball over the bar lands on the roof of the net and rolls back off it, no goal", () => {
    const s = createMatch({ home: "A", away: "B", seed: 6, level: 1 }, false);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    for (const p of s.players) Object.assign(p, { x: p.team === 0 ? -8 : -4, z: p.i % 2 ? 6 : -6, vx: 0, vz: 0 });
    Object.assign(s.ball, { x: HALF_L - 3, z: 0.5, y: GOAL_H + 1.2, vx: 6, vy: 1.5, vz: 0, owner: -1, held: -1, to: -1 });
    let roof = false, back = false;
    for (let k = 0; k < 240 && !back; k++) {
      stepMatch(s, null);
      expect(s.ev.some((e) => e.t === "goal")).toBe(false);
      if (s.ball.x > HALF_L + 0.2 && s.ball.y > GOAL_H && s.ball.y < GOAL_H + 0.3) roof = true;
      if (roof && s.ball.x < HALF_L && s.ball.y < 0.3) back = true;
    }
    expect(roof).toBe(true);
    expect(back).toBe(true);
  });
});

describe("the human keeper's punt", () => {
  it("goes as far as «Выбить» was held", () => {
    const reach = (power: number) => {
      const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const k = s.players.find((p) => p.gk && p.team === s.players[s.user].team)!;
      Object.assign(s.ball, { owner: -1, held: k.i, to: -1 });
      Object.assign(k, { act: Act.Hold, actT: 20, actLen: 240 });
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: { k: "shot", power } });
      return Math.abs(k.kick!.tx - k.x);
    };
    expect(reach(1)).toBeGreaterThan(reach(0) + 10);
  });
});

describe("a keeper's dive", () => {
  it("holds some real shots in a good dive, turns the rest away and gets up", () => {
    let held = 0, away = 0, down = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const k = s.players.find((p) => p.gk && p.team === 1)!;
      const d = k.x > 0 ? 1 : -1;
      Object.assign(k, { act: Act.Dive, actT: 0, actLen: 46, diveSide: 1, diveGood: true });
      Object.assign(s.ball, { owner: -1, held: -1, last: -1, x: k.x - d * 3, y: 0.6, z: k.z + 0.5, vx: d * 20, vy: 0, vz: 0 });
      let saw = false;
      for (let t = 0; t < 60; t++) {
        stepMatch(s, null);
        if (s.ball.held === k.i) { held += 1; break; }
        if (s.ball.vx * d < 0) saw = true;
        if (saw && k.act === Act.Stagger) { down += 1; break; }
      }
      if (saw) away += 1;
    }
    expect(held).toBeGreaterThan(3);
    expect(away).toBeGreaterThan(3);
    expect(down).toBeGreaterThan(0);
  });

  it("never lets a ball through his body, even a dive that misses its reach", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const k = s.players.find((p) => p.gk && p.team === 1)!;
    const d = k.x > 0 ? 1 : -1;
    Object.assign(k, { act: Act.Dive, actT: 0, actLen: 46, diveSide: 1, diveGood: false });
    Object.assign(s.ball, { owner: -1, held: -1, last: -1, x: k.x - d * 3, y: 0.6, z: k.z + 0.5, vx: d * 16, vy: 0, vz: 0 });
    let back = false;
    for (let t = 0; t < 30; t++) { stepMatch(s, null); if (s.ball.vx * d < 0 || s.ball.held === k.i) back = true; }
    expect(back).toBe(true);
  });
});

describe("the one-two", () => {
  it("a first-time pass back finds the man who gave it, running on (EA FC's give-and-go)", () => {
    let tried = 0, back = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const away = () => { for (const o of s.players) if (o.team === 1 && !o.gk) Object.assign(o, { x: 40, z: 0, vx: 0, vz: 0 }); };
      away();
      const me = s.players[s.user];
      Object.assign(s.ball, { x: me.x + me.hx * 0.4, z: me.z + me.hz * 0.4, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1, last: me.i });
      const m = s.players.find((q) => q.team === 0 && !q.gk && q.i !== me.i)!;
      const d = Math.hypot(m.x - me.x, m.z - me.z);
      stepMatch(s, { mx: (m.x - me.x) / d, mz: (m.z - me.z) / d, sprint: false, press: { k: "pass" } });
      expect(me.go).toBeGreaterThan(0);
      let pressed = false, got = -1;
      for (let t = 0; t < 300 && got < 0; t++) {
        away();
        let press: Input["press"] = null, mx = 0, mz = 0;
        if (!pressed && s.ball.to === m.i && Math.hypot(s.ball.x - m.x, s.ball.z - m.z) < 3) {
          pressed = true; tried += 1;
          const e = Math.hypot(me.x - m.x, me.z - m.z); mx = (me.x - m.x) / e; mz = (me.z - m.z) / e; press = { k: "pass" };
        }
        stepMatch(s, { mx, mz, sprint: false, press });
        if (pressed && s.ball.owner >= 0 && s.ball.owner !== m.i) got = s.ball.owner;
      }
      if (got === me.i) back += 1;
    }
    expect(tried).toBeGreaterThan(14);
    expect(back / tried).toBeGreaterThan(0.8);
  });
});

describe("a loose ball", () => {
  it("the human's man running onto a ball off the post takes it in, not off his shins", () => {
    let kept = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      for (const o of s.players) if (!o.human) Object.assign(o, { x: o.team === 0 ? -14 : 14, vx: 0, vz: 0 });
      const me = s.players[s.user];
      Object.assign(me, { x: 0, z: 0, vx: 6, vz: 0, hx: 1, hz: 0 });
      Object.assign(s.ball, { x: 4, z: 0.1, y: 0.5, vx: -14, vy: 1.2, vz: 0, owner: -1, held: -1, to: -1, last: -1, lastTeam: -1, since: 30 });
      let off = false;
      for (let t = 0; t < 40 && s.ball.owner < 0; t++) {
        for (const o of s.players) if (o.i !== me.i) Object.assign(o, { x: o.team === 0 ? -14 : 14, vx: 0, vz: 0 });
        stepMatch(s, { mx: 1, mz: 0, sprint: true, press: null });
        // Off his shins: a touch with no foot to it (the dribble's touches carry theirs).
        if (s.ev.some((e) => e.t === "touch" && e.p === me.i && e.foot === undefined && !e.drag)) off = true;
      }
      if (s.ball.owner === me.i && !off) kept += 1;
    }
    expect(kept).toBeGreaterThanOrEqual(17);
  });
});

describe("a still ball", () => {
  it("run onto at pace, it's taken in his stride and stays with him", () => {
    for (const sprint of [false, true]) {
      const s = createMatch({ home: "A", away: "B", seed: 3, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      const park = () => { for (const o of s.players) if (o.i !== me.i) Object.assign(o, { x: o.team === 0 ? -14 : 14, vx: 0, vz: 0 }); };
      Object.assign(me, { x: -6, z: 0, vx: 0, vz: 0, hx: 1, hz: 0 });
      Object.assign(s.ball, { x: 0, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: -1, held: -1, to: -1, last: -1, lastTeam: -1, since: 200 });
      let got = -1, far = 0;
      for (let t = 0; t < 100; t++) {
        park();
        stepMatch(s, { mx: 1, mz: 0, sprint, press: null });
        if (got < 0 && s.ball.owner === me.i) got = t;
        if (got >= 0) far = Math.max(far, Math.hypot(s.ball.x - me.x, s.ball.z - me.z));
      }
      expect(got).toBeGreaterThanOrEqual(0);
      expect(s.ball.owner).toBe(me.i);
      expect(far).toBeLessThan(1.6);
    }
  });
});

describe("off the boards", () => {
  it("out of the corner with it, he runs on with the ball and never stops to wait for it", () => {
    for (const [mx, mz] of [[0, -1], [-1, 0], [-0.7, -0.7]]) {
      const s = createMatch({ home: "A", away: "B", seed: 3, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, null);
      const me = s.players[s.user];
      const park = () => { for (const o of s.players) if (o.i !== me.i) Object.assign(o, { x: o.team === 0 ? -14 : -10, z: o.i, vx: 0, vz: 0 }); };
      Object.assign(me, { x: HALF_L - 0.36, z: HALF_W - 0.36, vx: 0, vz: 0, hx: 0.6, hz: 0.8 });
      Object.assign(s.ball, { x: HALF_L - 0.14, z: HALF_W - 0.14, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: me.i, held: -1, to: -1, last: me.i, lastTeam: 0, since: 50 });
      let slowest = 9;
      for (let t = 0; t < 90; t++) {
        park();
        stepMatch(s, { mx, mz, sprint: false, press: null });
        if (t > 20) slowest = Math.min(slowest, Math.hypot(me.vx, me.vz));
      }
      expect(s.ball.owner).toBe(me.i);
      expect(slowest).toBeGreaterThan(3.5);
    }
  });
});

describe("the keeper's hands", () => {
  it("punched with it in his hands, he goes down and the ball spills out", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user], gk = s.players.find((p) => p.team === 1 && p.gk)!;
    Object.assign(gk, { x: 14, z: 0, vx: 0, vz: 0, hx: -1, hz: 0, act: Act.None });
    Object.assign(me, { x: 13, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    Object.assign(s.ball, { x: 14, z: 0, y: 1, vx: 0, vy: 0, vz: 0, owner: -1, held: gk.i, to: -1 });
    s.fists[0] = 3;
    let hit = false;
    for (let t = 0; t < 40; t++) {
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: t === 0 ? { k: "punch" } : null });
      if (s.ev.some((e) => e.t === "punch" && e.on === gk.i)) hit = true;
    }
    expect(hit).toBe(true);
    expect(s.ball.held).not.toBe(gk.i);
  });
});

describe("«пук»", () => {
  it("leaves a cloud behind him; the man of theirs who runs into it chokes, once", () => {
    const s = createMatch({ home: "A", away: "B", seed: 4, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user], o = s.players.find((p) => p.team === 1 && !p.gk)!;
    Object.assign(me, { x: 0, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    Object.assign(o, { x: -1.2, z: 0, vx: 0, vz: 0, act: Act.None });
    const left = s.farts[me.team];
    let gassed = 0;
    for (let t = 0; t < 60; t++) {
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: t === 0 ? { k: "fart" } : null });
      gassed += s.ev.filter((e) => e.t === "gassed" && e.on === o.i).length;
    }
    expect(s.farts[me.team]).toBe(left - 1);
    expect(gassed).toBe(1);
  });
});

describe("бегемот: «Пук»", () => {
  const hippos = () => {
    const s = createMatch({ home: "A", away: "B", seed: 6, level: 1, breeds: Array.from({ length: 8 }, () => BREED_HIPPO) }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    return s;
  };
  it("the super: a big cloud round him, theirs about him choke and the man on the ball loses it", () => {
    const s = hippos();
    const me = s.players[s.user], others = s.players.filter((p) => p.team === 1 && !p.gk);
    const [o, far] = others;
    Object.assign(me, { x: 0, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    // He's on the ball 2.5 m off: out of a little cloud's reach, in the big one's.
    Object.assign(o, { x: 2.5, z: 0, vx: 0, vz: 0, act: Act.None });
    Object.assign(far, { x: -12, z: 5, vx: 0, vz: 0, act: Act.None });
    Object.assign(s.ball, { x: 2.9, z: 0, y: BALL_R, vx: 0, vy: 0, vz: 0, owner: o.i, held: -1, to: -1 });
    s.power[me.team] = 1;
    const ev: MatchEvent[] = [];
    for (let t = 0; t < 30; t++) {
      stepMatch(s, { mx: 0, mz: 0, sprint: false, press: t === 0 ? { k: "super" } : null });
      ev.push(...s.ev);
    }
    expect(s.power[me.team]).toBeLessThan(0.2);
    expect(ev.some((e) => e.t === "super" && e.p === me.i && e.breed === BREED_HIPPO)).toBe(true);
    expect(ev.some((e) => e.t === "gassed" && e.on === o.i)).toBe(true);
    expect(ev.some((e) => e.t === "gassed" && e.on === far.i)).toBe(false);
    expect(s.ball.owner).not.toBe(o.i);
  });
  it("without the super charged nothing happens", () => {
    const s = hippos();
    s.power[0] = 0.5;
    stepMatch(s, { mx: 0, mz: 0, sprint: false, press: { k: "super" } });
    expect(s.gas.length).toBe(0);
  });
  it("the computer's hippos use it in a match", () => {
    let used = 0;
    for (const seed of [1, 2, 3, 4]) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1, breeds: Array.from({ length: 8 }, () => BREED_HIPPO) }, false);
      for (let n = 0; s.phase !== Phase.FullTime && n < 60 * 60 * 5; n++) {
        stepMatch(s, null);
        used += s.ev.filter((e) => e.t === "fart" && e.big).length;
      }
    }
    expect(used).toBeGreaterThan(0);
  });
});

describe("audit fixes", () => {
  it("a keeper punched facing his own goal spills it upfield, not into his net", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    const me = s.players[s.user], gk = s.players.find((p) => p.team === 1 && p.gk)!;
    Object.assign(gk, { x: 16.5, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    Object.assign(me, { x: 15.6, z: 0, vx: 0, vz: 0, hx: 1, hz: 0, act: Act.None });
    Object.assign(s.ball, { x: 16.8, z: 0, y: 1, vx: 0, vy: 0, vz: 0, owner: -1, held: gk.i, to: -1 });
    s.fists[0] = 3;
    const goals = s.teams[0].goals;
    for (let t = 0; t < 120; t++) stepMatch(s, { mx: 0, mz: 0, sprint: false, press: t === 0 ? { k: "punch" } : null });
    expect(s.teams[0].goals).toBe(goals);
  });
  it("tomatoes and gas don't carry over the kick-off", () => {
    const s = createMatch({ home: "A", away: "B", seed: 5, level: 1 }, true);
    while (s.phase !== Phase.Play) stepMatch(s, null);
    s.gas.push({ x: 0, z: 0, t: 0, team: 0, by: 0, hit: 0 });
    s.tomatoes.push({ x: 0, y: 1.5, z: 0, vx: 0, vy: 0, vz: 0, team: 0, by: 0 });
    for (const p of s.players) if (p.gk) Object.assign(p, { x: 0, z: -6 });
    Object.assign(s.ball, { x: HALF_L - 0.3, z: 0, y: 0.5, vx: 8, vy: 0, vz: 0, owner: -1, held: -1 });
    for (let t = 0; t < 400 && (s.phase as Phase) !== Phase.Kickoff; t++) stepMatch(s, null);
    expect(s.phase).toBe(Phase.Kickoff);
    expect(s.gas.length + s.tomatoes.length).toBe(0);
  });
});
