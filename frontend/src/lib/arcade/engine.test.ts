import { describe, expect, it } from "vitest";

import { charge, planShot, planSuper, startKick, startSlide } from "./actions";
import { Act, BALL_R, HALF_L, HALF_W, HZ, MATCH_SECONDS, PLAYERS, Phase, TRICK_NAME, Trick, ballAt, predict, type MatchState } from "./core";
import { DIRS, NO_INPUT, STUNNED, clockText, createMatch, stepMatch, type Input } from "./engine";

const SETUP = { seed: 1234, home: "VICTOR FC", away: "Гости", homeRating: 0.78, awayRating: 0.76 };

/** A scripted human: pure in the tick, so a replay feeds it again. */
function scripted(tick: number): Input {
  const dir = (tick >> 6) % 16 < 8 ? [15, 0, 1, 0][(tick >> 6) & 3] : [7, 8, 9, 8][(tick >> 6) & 3];
  const press = tick % 97 === 0 ? { k: "pass" as const, power: 0.4 } : tick % 431 === 0 ? { k: "shot" as const, power: 0.8, curl: 0.3, chip: false }
    : tick % 173 === 0 ? { k: "super" as const } : tick % 211 === 0 ? { k: "slide" as const } : tick % 389 === 0 ? { k: "through" as const, power: 0.5 } : null;
  return { dir, gear: (tick & 256) !== 0 ? 3 : (tick & 128) !== 0 ? 1 : 2, press };
}

const hash = (s: MatchState) => {
  let h = 0;
  const mix = (v: number) => { h = (Math.imul(h, 31) + Math.round(v * 1e6)) | 0; };
  for (const p of s.players) { mix(p.x); mix(p.z); mix(p.act); mix(p.power); }
  mix(s.ball.x); mix(s.ball.y); mix(s.ball.z); mix(s.teams[0].goals); mix(s.teams[1].goals); mix(s.clock); mix(s.energy[0]); mix(s.energy[1]);
  return h;
};

const LIMIT = HZ * 60 * 6;

const play = (user: 0 | null, seed = SETUP.seed) => {
  const s = createMatch({ ...SETUP, seed }, user);
  const marks: number[] = [];
  let outside = 0, stuns = 0;
  while (s.phase !== Phase.FullTime && s.tick < LIMIT) {
    stepMatch(s, user === null ? NO_INPUT : scripted(s.tick));
    const b = s.ball;
    if (!b.inNet && (Math.abs(b.x) > HALF_L + 0.2 || Math.abs(b.z) > HALF_W + 0.2)) outside += 1;
    for (const e of s.ev) if (e.t === "stun") stuns += 1;
    if (s.tick % 600 === 0) marks.push(hash(s));
  }
  return { s, marks, outside, stuns };
};

/** Into open play: past the kick-off. */
const kickedOff = (seed: number, user: 0 | null = null) => {
  const s = createMatch({ ...SETUP, seed }, user);
  for (let i = 0; i < 400 && s.phase !== Phase.Play; i++) stepMatch(s, NO_INPUT);
  return s;
};

describe("arcade 3v3 engine", () => {
  it("is a keeper and three a side, two and a half minutes", () => {
    const s = createMatch(SETUP, 0);
    expect(s.players).toHaveLength(PLAYERS);
    expect(PLAYERS).toBe(8);
    expect(s.players.filter((p) => p.role === "GK")).toHaveLength(2);
    expect(s.players[s.user].team).toBe(0);
    expect(clockText(s)).toBe("1:00");
  });

  it("a setup can set the match's length, then a golden goal if level", () => {
    const s = createMatch({ ...SETUP, seconds: 30 }, null);
    expect(clockText(s)).toBe("0:30");
    let n = 0;
    while (s.phase !== Phase.FullTime && n++ < 60 * HZ * 3) stepMatch(s, NO_INPUT);
    expect(s.phase).toBe(Phase.FullTime);
    expect(s.clock).toBeGreaterThanOrEqual(30);
    expect(s.clock).toBeLessThan(MATCH_SECONDS);
  });

  it("is a pure function of the setup and the quantized inputs", () => {
    expect(play(0).marks).toEqual(play(0).marks);
  });

  it("plays to the final whistle, with goals, super strikes and stuns, and the ball never leaves the pitch", () => {
    let goals = 0, supers = 0, stuns = 0;
    for (const seed of [11, 12, 13, 14]) {
      const r = play(null, seed);
      expect(r.s.phase).toBe(Phase.FullTime);
      expect(r.s.clock).toBeGreaterThanOrEqual(MATCH_SECONDS);
      expect(r.outside).toBe(0);
      goals += r.s.teams[0].goals + r.s.teams[1].goals;
      supers += r.s.teams[0].supers + r.s.teams[1].supers;
      stuns += r.stuns;
    }
    console.log("4 AI matches", { goals, supers, stuns });
    // One minute a match: a couple of goals each, more than none.
    expect(goals).toBeGreaterThan(3);
    expect(supers).toBeGreaterThan(1);
    expect(stuns).toBeGreaterThan(3);
  });

  it("the human plays with the stick and the buttons, to the end", () => {
    const { s, outside } = play(0);
    expect(s.phase).toBe(Phase.FullTime);
    expect(outside).toBe(0);
  });

  it("the stick has 16 directions: the man runs exactly along the one he's given, at the gear's pace", () => {
    for (const dir of [0, 3, 6, 13]) {
      const s = kickedOff(5, 0);
      const u = s.players[s.user];
      s.ball.owner = -1; ballAt(s.ball, 0, BALL_R, HALF_W - 1); predict(s);
      u.x = -5; u.z = -3; u.vx = 0; u.vz = 0; u.act = Act.None; u.beat = 0;
      for (const p of s.players) if (p !== u) { p.x = p.team ? 12 : -12; p.z = -8; }
      const speeds: number[] = [];
      for (const gear of [1, 2]) {
        for (let i = 0; i < 18; i++) stepMatch(s, { dir, gear, press: null });
        const v = Math.sqrt(u.vx * u.vx + u.vz * u.vz);
        // Up to pace in a fraction of a second, along the table.
        expect(u.vx / v).toBeCloseTo(DIRS[dir][0], 5);
        expect(u.vz / v).toBeCloseTo(DIRS[dir][1], 5);
        speeds.push(v);
      }
      expect(speeds[0]).toBeLessThan(3);
      expect(speeds[1]).toBeGreaterThan(5.5);
    }
  });

  it("the ball is glued in front of the man who runs with it", () => {
    const s = kickedOff(9, 0);
    const u = s.players[s.user];
    for (const p of s.players) if (p !== u && p.role !== "GK") { p.x = p.team ? 14 : -14; p.z = 9; }
    u.x = -6; u.z = 0; u.act = Act.None;
    ballAt(s.ball, u.x + 0.5, BALL_R, u.z); s.ball.owner = u.i; s.ball.since = 30;
    for (let i = 0; i < 90; i++) {
      stepMatch(s, { dir: (i >> 4) % 2 ? 2 : 14, gear: 2, press: null });
      if (s.ball.owner !== u.i || u.act !== Act.None) continue;
      const d = Math.sqrt((s.ball.x - u.x) ** 2 + (s.ball.z - u.z) ** 2);
      expect(d).toBeCloseTo(0.58, 2);
      expect(((s.ball.x - u.x) * u.hx + (s.ball.z - u.z) * u.hz) / d).toBeCloseTo(1, 5);
    }
    expect(s.ball.owner).toBe(u.i);
  });

  it("a slide that gets there stuns the man on the ball; one that misses leaves the slider down longer", () => {
    let stunned = 0, whiffs = 0, hitUp = 0, missUp = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = kickedOff(seed, null);
      for (const p of s.players) if (p.role !== "GK") { p.x = -14; p.z = (p.i % 4) * 3 - 6; p.act = Act.None; p.cool = 0; }
      const c = s.players[5], t = s.players[1];
      c.x = 2; c.z = 0; c.vx = -2; c.vz = 0; c.hx = -1; c.hz = 0;
      ballAt(s.ball, c.x - 0.5, BALL_R, c.z); s.ball.owner = c.i; s.ball.since = 30;
      // A hit: from three metres, straight at him. A miss: from the side, well wide.
      const hit = seed % 2 === 0;
      t.x = hit ? -1 : 0; t.z = hit ? 0 : 5; t.hx = hit ? 1 : 0; t.hz = hit ? 0 : 1; t.vx = hit ? 6 : 0; t.vz = hit ? 0 : 6;
      startSlide(s, t);
      if (!hit) { t.vx = 0; t.vz = 6; t.hx = 0; t.hz = 1; }
      let up = 0, got = false;
      for (let i = 0; i < 200; i++) {
        stepMatch(s, NO_INPUT);
        if (s.ev.some((e) => e.t === "stun" && e.p === c.i)) got = true;
        if (t.act === Act.None) { up = i; break; }
      }
      if (hit) {
        expect(got).toBe(true);
        expect(c.sub === STUNNED || c.act === Act.Getup || c.act === Act.None).toBe(true);
        stunned += 1; hitUp += up;
      } else {
        expect(got).toBe(false);
        whiffs += 1; missUp += up;
      }
    }
    expect(stunned).toBe(6);
    expect(whiffs).toBe(6);
    expect(missUp / whiffs).toBeGreaterThan(hitUp / stunned + 20);
  });

  /** Team 0's striker alone in front of goal, `d` metres out. */
  const alone = (seed: number, d: number, sup: boolean, who = 3, trick?: Trick) => {
    const s = kickedOff(seed, null);
    for (const p of s.players) if (p.role !== "GK") { p.x = -10; p.z = (p.i % 4) * 2 - 4; p.vx = 0; p.vz = 0; p.act = Act.None; }
    const k = s.players.find((p) => p.team === 1 && p.role === "GK")!;
    k.x = HALF_L - 0.9; k.z = 0;
    const p = s.players[who];
    p.x = HALF_L - d; p.z = (seed % 5) - 2; p.hx = 1; p.hz = 0;
    if (sup) charge(s, 0, 1);
    if (trick) p.trick = trick;
    ballAt(s.ball, p.x + 0.4, BALL_R, p.z);
    s.ball.owner = p.i; s.ball.since = 30;
    predict(s);
    startKick(s, p, sup ? planSuper(s, p, seed % 2 ? 0.7 : -0.7) : planShot(s, p, seed % 2 ? 0.8 : -0.8, 0.7, 0, false));
    const path: { x: number; y: number; z: number }[] = [];
    let hops = 0;
    for (let i = 0; i < 150; i++) {
      stepMatch(s, NO_INPUT);
      if (s.ball.owner < 0) path.push({ x: s.ball.x, y: s.ball.y, z: s.ball.z });
      hops += s.ev.filter((e) => e.t === "hop").length;
      if (s.ev.some((e) => e.t === "goal")) return { goal: true, s, path, hops };
      if (s.ev.some((e) => e.t === "save")) return { goal: false, s, path, hops };
    }
    return { goal: false, s, path, hops };
  };

  it("the super strike beats the keeper far more often than a shot, and empties the side's charge", () => {
    let shot = 0, sup = 0;
    for (let seed = 1; seed <= 40; seed++) {
      if (alone(seed, 10, false).goal) shot += 1;
      const r = alone(seed, 10, true);
      if (r.goal) sup += 1;
      expect(r.s.energy[0]).toBeLessThan(0.1);
      expect(r.s.players.filter((p) => p.team === 0).every((p) => p.power < 0.1)).toBe(true);
    }
    console.log("alone from 10 m", { shot, sup });
    expect(sup).toBeGreaterThan(shot * 1.5);
    expect(sup).toBeLessThan(40);
  });

  it("every super strike flies its own way, and each beats the keeper more often than a shot", () => {
    let shot = 0;
    for (let seed = 1; seed <= 30; seed++) if (alone(seed, 12, false).goal) shot += 1;
    for (const trick of [Trick.Cannon, Trick.Zigzag, Trick.Meteor, Trick.Hop, Trick.Spiral, Trick.Boomerang]) {
      let goals = 0, hops = 0, top = 0, swing = 0, low = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const r = alone(seed, 12, true, 3, trick);
        if (r.goal) goals += 1;
        hops += r.hops;
        const a = r.path[0], b = r.path[r.path.length - 1];
        for (const q of r.path) {
          if (q.x > HALF_L) break;
          top = Math.max(top, q.y);
          if (q.y < 0.3) low += 1;
          // Off the straight line from where it left to where it got.
          const k = (q.x - a.x) / ((b.x - a.x) || 1);
          swing = Math.max(swing, Math.abs(q.z - (a.z + (b.z - a.z) * k)));
        }
        expect(r.s.ball.y, TRICK_NAME[trick]).toBeLessThan(9.5);
      }
      console.log(TRICK_NAME[trick], { goals, shot, hops, top: top.toFixed(2), swing: swing.toFixed(2), low });
      expect(goals, TRICK_NAME[trick]).toBeGreaterThan(shot);
      if (trick === Trick.Hop) expect(hops).toBeGreaterThan(10);
      if (trick === Trick.Spiral || trick === Trick.Zigzag || trick === Trick.Boomerang) expect(swing, TRICK_NAME[trick]).toBeGreaterThan(0.6);
      if (trick === Trick.Meteor) expect(top).toBeGreaterThan(3);
    }
  });

  it("the charge comes only from play: nothing fills it while nobody passes, tackles or shoots", () => {
    const s = kickedOff(3, 0);
    expect(s.energy).toEqual([0, 0]);
    charge(s, 1, 0.5);
    expect(s.energy[1]).toBe(0.5);
    expect(s.players.filter((p) => p.team === 1 && p.role !== "GK").every((p) => p.power === 0.5)).toBe(true);
    charge(s, 1, 0.7);
    expect(s.energy[1]).toBe(1);
    expect(s.ev.some((e) => e.t === "charged" && e.team === 1)).toBe(true);
  });

  it("after a super strike the side's charge rests a while before it fills again", () => {
    const { s } = alone(3, 10, true);
    expect(s.energy[0]).toBe(0);
    charge(s, 0, 0.5);
    expect(s.energy[0]).toBe(0);
    s.tick += 900;
    charge(s, 0, 0.5);
    expect(s.energy[0]).toBe(0.5);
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
