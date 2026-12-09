import { describe, expect, it } from "vitest";

import { Act, BALL_R, Kick, BREED_BEAR, BREED_NINJA, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_PARA, BREED_MAN, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH, Phase, type MatchEvent, type MatchState } from "./core";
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
    // Over a few matches: one seed alone swings (0–6% far), whatever the dribble.
    let owned = 0, far = 0, behind = 0;
    for (let seed = 1; seed <= 6; seed++) play(seed, 1, (s) => {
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
    expect(far / owned).toBeLessThan(0.03);
    expect(behind / owned).toBeLessThan(0.1);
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
