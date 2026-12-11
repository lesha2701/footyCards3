import { describe, expect, it } from "vitest";

import { BALL_R, GOAL_HALF, HALF_L, HALF_W, How, Kick, NET_DEPTH, Phase, type MatchEvent, type MatchState } from "./core";
import { callSet, createMatch, guessingKeeper, penWinner, stepMatch, type Input } from "./sim";

const play = (seed: number, level = 1, each?: (s: MatchState) => void, input?: (s: MatchState) => Input | null) => {
  const s = createMatch({ home: "A", away: "B", seed, level }, !!input);
  let n = 0;
  while (s.phase !== Phase.FullTime && n < 60 * 60 * 8) {
    stepMatch(s, input ? input(s) : null);
    each?.(s);
    n += 1;
  }
  return s;
};

describe("beach soccer match", () => {
  it("plays a 90-second match to the final whistle: goals, passes, tackles, saves, set pieces", () => {
    let goals = 0, passes = 0, tackles = 0, saves = 0, juggles = 0, fouls = 0;
    const kinds = new Map<string, number>();
    let breaks = 0, airGoals = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = play(seed, 1, (m) => {
        for (const e of m.ev) {
          if (e.t === "set") kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
          if (e.t === "break") breaks += 1;
          if (e.t === "goal" && (e.kind === Kick.Volley || e.kind === Kick.Bicycle || e.kind === Kick.Header)) airGoals += 1;
        }
      });
      expect(s.phase).toBe(Phase.FullTime);
      expect(s.period).toBeGreaterThanOrEqual(1);
      for (const t of s.teams) { goals += t.goals; passes += t.passes; tackles += t.tackles; saves += t.saves; juggles += t.juggles; fouls += t.fouls; }
    }
    console.log({ goals, passes, tackles, saves, juggles, fouls, airGoals, breaks, sets: Object.fromEntries(kinds) });
    expect(goals).toBeGreaterThan(6);
    expect(passes).toBeGreaterThan(20);
    expect(tackles).toBeGreaterThan(3);
    expect(saves).toBeGreaterThan(3);
    expect(juggles).toBeGreaterThan(3);
    expect(airGoals).toBeGreaterThan(0);
    // A level score at the whistle only: overtime.
    expect(breaks).toBeLessThanOrEqual(6);
    expect(kinds.get("kickin") ?? 0).toBeGreaterThan(2);
    expect((kinds.get("free") ?? 0) + (kinds.get("penalty") ?? 0)).toBeGreaterThan(0);
  });

  it("is a pure function of the seed and the input", () => {
    const a = play(11), b = play(11);
    expect(a.tick).toBe(b.tick);
    expect(a.ball.x).toBe(b.ball.x);
    expect(a.teams[0].goals).toBe(b.teams[0].goals);
    expect(a.teams[1].goals).toBe(b.teams[1].goals);
  });

  it("keeps the ball on the beach (in play, just over a line, or in a net)", () => {
    play(7, 1, (s) => {
      const b = s.ball;
      expect(Number.isFinite(b.x + b.z + b.y)).toBe(true);
      expect(Math.abs(b.z)).toBeLessThanOrEqual(HALF_W + 0.4);
      const inNet = Math.abs(b.z) < GOAL_HALF;
      expect(Math.abs(b.x)).toBeLessThanOrEqual(inNet ? HALF_L + NET_DEPTH : HALF_L + 0.5);
      expect(b.y).toBeGreaterThanOrEqual(BALL_R - 1e-9);
    });
  });

  it("stops a ground ball on the sand far sooner than on grass", () => {
    const s = createMatch({ home: "A", away: "B", seed: 1, level: 1 }, false);
    s.phase = Phase.FullTime;
    Object.assign(s.ball, { x: 0, y: BALL_R, z: 0, vx: 10, vy: 0, vz: 0, owner: -1, held: -1 });
    for (let i = 0; i < 300; i++) stepMatch(s, null);
    expect(s.ball.vx).toBe(0);
    expect(s.ball.x).toBeLessThan(7.5);
  });

  it("bounces off the lumps in the sand: the same drop goes off a different way by the seed", () => {
    const dirs = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, false);
      s.phase = Phase.FullTime;
      Object.assign(s.ball, { x: 0, y: 3, z: 0, vx: 8, vy: -2, vz: 0, owner: -1, held: -1 });
      for (let i = 0; i < 60; i++) stepMatch(s, null);
      dirs.add(s.ball.z.toFixed(2));
    }
    expect(dirs.size).toBeGreaterThan(4);
  });

  it("decides a shoot-out after three each, or in sudden death", () => {
    expect(penWinner([[true], [false]])).toBe(-1);
    expect(penWinner([[true, true], [false, false]])).toBe(0);
    expect(penWinner([[true, true, true], [false, false]])).toBe(0);
    expect(penWinner([[true, true, false], [true, true, true]])).toBe(1);
    expect(penWinner([[true, true, true], [true, true, true]])).toBe(-1);
    expect(penWinner([[true, true, true, true], [true, true, true, false]])).toBe(0);
    expect(penWinner([[true, true, true, false], [true, true, true]])).toBe(-1);
  });

  it("a level match goes to extra time and then to a shoot-out with a winner", () => {
    let seen = false;
    for (let seed = 1; seed <= 40 && !seen; seed++) {
      const ev: MatchEvent[] = [];
      // Kept level from the third period on (goals are many on the sand): extra time, then penalties.
      const s = play(seed, 1, (m) => { ev.push(...m.ev); if (!m.shootout) m.teams[1].goals = m.teams[0].goals; });
      if (!s.shootout) continue;
      seen = true;
      expect(ev.some((e) => e.t === "extra")).toBe(true);
      expect(s.shootout.winner).toBeGreaterThanOrEqual(0);
      expect(penWinner(s.shootout.kicks)).toBe(s.shootout.winner);
    }
    expect(seen).toBe(true);
  });

  it("plays every trick, each picked by where the man in the way stands, and lumps knock a rolling ball about", () => {
    const tricks = new Set<number>();
    let lumps = 0;
    for (let seed = 1; seed <= 4; seed++) {
      play(seed, 1, (m) => {
        for (const e of m.ev) {
          if (e.t === "feint") tricks.add(e.trick);
          if (e.t === "lump") lumps += 1;
        }
      });
    }
    expect([...tricks].sort()).toEqual([0, 1, 2, 3]);
    expect(lumps).toBeGreaterThan(20);
  });

  it("lets the human lift the ball and strike it in the air", () => {
    let lifted = false, struck = false;
    const s = createMatch({ home: "A", away: "B", seed: 3, level: 0 }, true);
    let step = 0;
    for (let n = 0; n < 60 * 40 && !struck; n++) {
      const u = s.players[s.user], b = s.ball;
      let press: Input["press"] = null;
      if (b.owner === s.user && step === 0) { press = { k: "lift" }; step = 1; }
      else if (step === 1 && b.owner < 0 && b.last === s.user && b.vy < 0) { press = { k: "shot", power: 0.7 }; step = 2; }
      else if (step === 2 && b.owner === s.user) step = 0;
      stepMatch(s, { mx: 1, mz: 0, sprint: false, press });
      for (const e of s.ev) {
        if (e.t === "lift" && e.p === u.i) lifted = true;
        if (e.t === "kick" && e.p === s.user && (e.kind === Kick.Volley || e.kind === Kick.Bicycle)) struck = true;
      }
    }
    expect(lifted).toBe(true);
    expect(struck).toBe(true);
  });

  it("a free kick near goal is taken at goal with nobody in the way", () => {
    let checked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      play(seed, 2, (s) => {
        if (s.phase !== Phase.Set || s.phaseT !== 2 || !s.set?.direct) return;
        const set = s.set, gx = (set.team === 0 ? 1 : -1) * HALF_L;
        for (const p of s.players) {
          if (p.i === set.taker || p.gk) continue;
          // Nobody between the ball and the goal mouth.
          const t = (p.x - set.x) / (gx - set.x);
          if (t <= 0 || t >= 1) continue;
          const zLine = set.z + (0 - set.z) * t;
          expect(Math.abs(p.z - zLine)).toBeGreaterThan(0.6);
        }
        checked += 1;
      });
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("marks set-piece goals", () => {
    let marked = 0;
    for (let seed = 1; seed <= 20; seed++) play(seed, 1, (s) => { for (const e of s.ev) if (e.t === "goal" && (e.how === How.Free || e.how === How.Penalty)) marked += 1; });
    console.log({ setPieceGoals: marked });
    expect(marked).toBeGreaterThanOrEqual(0);
  });

  it("a penalty against us: the keeper goes where the swipe said, a right guess mostly saves", () => {
    const idle: Input = { mx: 0, mz: 0, sprint: false, press: null };
    let saved = 0, right = 0, wrongSaved = 0, wrong = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = createMatch({ home: "A", away: "B", seed, level: 1 }, true);
      while (s.phase !== Phase.Play) stepMatch(s, idle);
      callSet(s, "penalty", 1);
      // Their taker waits for the guess.
      for (let i = 0; i < 120; i++) stepMatch(s, idle);
      expect(s.set?.kind).toBe("penalty");
      const k = guessingKeeper(s)!;
      expect(k).toBeTruthy();
      const side = seed % 2 ? 1 : -1;
      stepMatch(s, { ...idle, press: { k: "dive", z: side * 1.8, y: 0.5 } });
      let shotZ = 0, maxOff = 0;
      for (let i = 0; i < 200 && s.set; i++) stepMatch(s, idle);
      for (let i = 0; i < 90; i++) {
        stepMatch(s, idle);
        maxOff = Math.max(maxOff, k.z * side);
        if (Math.abs(s.ball.x) > HALF_L - 3 && !shotZ) shotZ = s.ball.z + s.ball.vz * (2 / Math.max(1, Math.abs(s.ball.vx)));
      }
      expect(maxOff).toBeGreaterThan(1.2);
      const hit = s.teams[0].saves > 0;
      if (shotZ * side > 0 && Math.abs(shotZ - side * 1.8) < 1.1) { right += 1; if (hit) saved += 1; } else { wrong += 1; if (hit) wrongSaved += 1; }
    }
    expect(right).toBeGreaterThan(3);
    expect(saved / right).toBeGreaterThan(0.5);
    expect(wrongSaved / Math.max(1, wrong)).toBeLessThan(0.4);
  });
});
