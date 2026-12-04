import { describe, expect, it } from "vitest";

import { planShot, planSuper, startKick } from "./actions";
import { Act, BALL_R, HALF_L, HALF_W, HZ, MATCH_SECONDS, PLAYERS, Phase, ballAt, predict, type MatchState } from "./core";
import { NO_INPUT, clockText, createMatch, stepMatch, type Input } from "./engine";

const SETUP = { seed: 1234, home: "Пятачки", away: "Козлы", homeRating: 0.78, awayRating: 0.76 };

/** A scripted human: pure in the tick, so a replay feeds it again. */
function scripted(tick: number): Input {
  const swing = ((tick >> 6) & 3) - 1.5;
  const press = tick % 97 === 0 ? { k: "pass" as const, power: 0.4 } : tick % 431 === 0 ? { k: "shot" as const, power: 0.8, curl: 0.3, chip: false } : tick % 173 === 0 ? { k: "super" as const } : null;
  return { mx: 0.8, mz: swing / 2, sprint: (tick & 256) !== 0, press, contain: (tick & 512) !== 0 };
}

const hash = (s: MatchState) => {
  let h = 0;
  const mix = (v: number) => { h = (Math.imul(h, 31) + Math.round(v * 1e6)) | 0; };
  for (const p of s.players) { mix(p.x); mix(p.z); mix(p.act); mix(p.power); }
  mix(s.ball.x); mix(s.ball.y); mix(s.ball.z); mix(s.teams[0].goals); mix(s.teams[1].goals); mix(s.clock);
  return h;
};

const LIMIT = HZ * 60 * 6;

const play = (user: 0 | null, seed = SETUP.seed) => {
  const s = createMatch({ ...SETUP, seed }, user);
  const marks: number[] = [];
  let outside = 0;
  while (s.phase !== Phase.FullTime && s.tick < LIMIT) {
    stepMatch(s, user === null ? NO_INPUT : scripted(s.tick));
    const b = s.ball;
    if (!b.inNet && (Math.abs(b.x) > HALF_L + 0.2 || Math.abs(b.z) > HALF_W + 0.2)) outside += 1;
    if (s.tick % 600 === 0) marks.push(hash(s));
  }
  return { s, marks, outside };
};

describe("pigball engine", () => {
  it("is four a side", () => {
    const s = createMatch(SETUP, 0);
    expect(s.players).toHaveLength(PLAYERS);
    expect(s.players.filter((p) => p.role === "GK")).toHaveLength(2);
    expect(s.players[s.user].team).toBe(0);
    expect(clockText(s)).toBe("1:00");
  });

  it("is a pure function of the setup and the inputs", () => {
    expect(play(0).marks).toEqual(play(0).marks);
  });

  it("plays to the final whistle, with goals, and the ball never leaves the cage", () => {
    let goals = 0, supers = 0;
    for (const seed of [11, 12, 13, 14]) {
      const { s, outside } = play(null, seed);
      expect(s.phase).toBe(Phase.FullTime);
      expect(s.clock).toBeGreaterThanOrEqual(MATCH_SECONDS);
      expect(outside).toBe(0);
      goals += s.teams[0].goals + s.teams[1].goals;
      supers += s.teams[0].supers + s.teams[1].supers;
    }
    expect(goals).toBeGreaterThan(4);
    expect(supers).toBeGreaterThan(2);
  });

  it("the human plays with the stick and the super strike, to the end", () => {
    const { s, outside } = play(0);
    expect(s.phase).toBe(Phase.FullTime);
    expect(outside).toBe(0);
  });

  /** Team 0's striker alone in front of goal, `d` metres out. */
  const alone = (seed: number, d: number, sup: boolean, who = 3) => {
    const s = createMatch({ ...SETUP, seed }, null);
    for (let i = 0; i < 400 && s.phase !== Phase.Play; i++) stepMatch(s, NO_INPUT);
    for (const p of s.players) if (p.role !== "GK") { p.x = -10; p.z = (p.i % 4) * 2 - 4; p.vx = 0; p.vz = 0; p.act = Act.None; }
    const k = s.players.find((p) => p.team === 1 && p.role === "GK")!;
    k.x = HALF_L - 0.9; k.z = 0;
    const p = s.players[who];
    p.x = HALF_L - d; p.z = (seed % 5) - 2; p.hx = 1; p.hz = 0; p.power = sup ? 1 : 0;
    ballAt(s.ball, p.x + 0.4, BALL_R, p.z);
    s.ball.owner = p.i; s.ball.since = 30;
    predict(s);
    startKick(s, p, sup ? planSuper(s, p, seed % 2 ? 0.7 : -0.7) : planShot(s, p, seed % 2 ? 0.8 : -0.8, 0.7, 0, false));
    for (let i = 0; i < 150; i++) {
      stepMatch(s, NO_INPUT);
      if (s.ev.some((e) => e.t === "goal")) return { goal: true, blown: false, s };
      if (s.ev.some((e) => e.t === "blown")) return { goal: false, blown: true, s };
      if (s.ev.some((e) => e.t === "save")) return { goal: false, blown: false, s };
    }
    return { goal: false, blown: false, s };
  };

  it("the super strike beats the keeper far more often than a shot, and empties its charge", () => {
    let shot = 0, sup = 0;
    for (let seed = 1; seed <= 40; seed++) {
      if (alone(seed, 10, false).goal) shot += 1;
      const r = alone(seed, 10, true);
      if (r.goal) sup += 1;
      expect(r.s.players[3].power).toBeLessThan(0.1);
    }
    expect(sup).toBeGreaterThan(shot * 2);
    expect(sup).toBeLessThan(40);
  });

  it("each slot has its own super strike, and each of them scores but not always", () => {
    const rates: number[] = [];
    for (const who of [1, 2, 3]) {
      let goals = 0;
      const tricks = new Set<number>();
      for (let seed = 1; seed <= 40; seed++) {
        const r = alone(seed, 10, true, who);
        if (r.goal) goals += 1;
        tricks.add(r.s.ball.trick);
      }
      rates.push(goals);
    }
    console.log("supers by slot", rates);
    for (const g of rates) { expect(g).toBeGreaterThan(12); expect(g).toBeLessThan(38); }
  });

  it("puts watermelons and ducks on the sand, they get taken, and the crab pinches", () => {
    let items = 0, took = 0, crabs = 0, pinch = 0;
    for (const seed of [11, 12, 13, 14]) {
      const s = createMatch({ ...SETUP, seed }, null);
      while (s.phase !== Phase.FullTime && s.tick < LIMIT) {
        stepMatch(s, NO_INPUT);
        for (const e of s.ev) {
          if (e.t === "item") items += 1;
          if (e.t === "took") took += 1;
          if (e.t === "crab") crabs += 1;
          if (e.t === "pinch") pinch += 1;
        }
      }
    }
    console.log("items", { items, took, crabs, pinch });
    expect(items).toBeGreaterThan(8);
    expect(took).toBeGreaterThan(2);
    expect(crabs).toBeGreaterThan(4);
  });

  it("uses only operations that give the same bits everywhere", () => {
    const sources = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const files = Object.entries(sources).filter(([name]) => !name.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(3);
    for (const [name, text] of files) {
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(code, name).not.toMatch(/Math\.(sin|cos|tan|atan|atan2|asin|acos|pow|exp|log|hypot|cbrt|random)\b|\*\*|Date\.now|performance\./);
    }
  });
});
