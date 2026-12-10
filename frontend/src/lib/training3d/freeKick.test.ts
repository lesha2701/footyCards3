import { describe, expect, it } from "vitest";

import { simulateShot } from "@/lib/freeKick3d/trajectory";

import {
  BLOCK_ARM,
  DIVE_ARM,
  KICK_STYLES,
  LOW_AIM_MAX,
  POWER_PERIOD,
  aimOnSwitch,
  clampAim,
  crossingOf,
  curlFor,
  curledTowards,
  curledWith,
  isLow,
  styleFor,
  defaultAim,
  freeKickAttempts,
  keeperBodyX,
  keeperBodyY,
  keeperPlan,
  playedKick,
  powerAt,
  previewPath,
  solveKick,
  sweetZone,
  techniqueOf,
  timingMiss,
} from "./freeKick";

describe("training free kick", () => {
  it("the power marker swings and the zone narrows", () => {
    expect(powerAt(0)).toBeCloseTo(0);
    expect(powerAt(POWER_PERIOD / 2)).toBeCloseTo(1);
    const [a, , c] = [0, 1, 2].map((i) => sweetZone(i));
    expect(c.to - c.from).toBeLessThan(a.to - a.from);
    expect(timingMiss(0.8, a)).toBe(0);
    expect(timingMiss(1, a)).toBeGreaterThan(0);
    expect(timingMiss(0.3, a)).toBeLessThan(0);
  });

  it("every strike goes where it is aimed in free flight", () => {
    const setup = freeKickAttempts(11)[0];
    for (const style of KICK_STYLES) {
      const aim = { x: 2.2, y: isLow(style) ? 0.11 : 1.6 };
      const c = crossingOf(setup.ball, solveKick(setup.ball, aim, style, 0.8));
      expect(c).not.toBeNull();
      expect(Math.abs(c!.x - aim.x), style).toBeLessThan(0.1);
      if (isLow(style)) expect(c!.y, style).toBeLessThan(0.45);
      else expect(Math.abs(c!.y - aim.y), style).toBeLessThan(0.1);
    }
  });

  it("a mistimed strike goes off target; a timed one can beat the wall and keeper", () => {
    const zone = sweetZone(0);
    let goals = 0;
    for (const setup of freeKickAttempts(5)) {
      const aim = defaultAim(setup);
      const good = simulateShot(setup, playedKick(setup, aim, setup.ball.x > 0 ? "curl_l" : "curl_r", 0.8, zone));
      if (good.outcome === "goal") goals++;
      const bad = crossingOf(setup.ball, playedKick(setup, aim, "power", 1, zone));
      expect(bad === null || Math.hypot(bad.x - aim.x, bad.y - aim.y) > 0.8).toBe(true);
    }
    expect(goals).toBeGreaterThan(0);
  });

  it("only the zone's centre is exact", () => {
    const setup = freeKickAttempts(5)[0];
    const zone = sweetZone(0);
    const aim = defaultAim(setup);
    const at = (p: number) => crossingOf(setup.ball, playedKick(setup, aim, "dip", p, zone))!;
    const mid = (zone.from + zone.to) / 2;
    expect(Math.hypot(at(mid).x - aim.x, at(mid).y - aim.y)).toBeLessThan(0.1);
    expect(Math.hypot(at(zone.to - 0.005).x - aim.x, at(zone.to - 0.005).y - aim.y)).toBeGreaterThan(0.4);
  });

  it("each foot has its technique: the inside curls away from its side, the outside towards it", () => {
    // The inside of the foot: the right bending left, the left bending right.
    expect(techniqueOf("curl_l", "right")).toMatchObject({ clip: "shot_r", part: "inside" });
    expect(techniqueOf("curl_r", "left")).toMatchObject({ clip: "shot_l", part: "inside" });
    expect(techniqueOf("curl_r", "left").yaw).toBeCloseTo(-techniqueOf("curl_l", "right").yaw);
    // The other way round: the outside (trivela).
    expect(techniqueOf("curl_r", "right").part).toBe("outside");
    expect(techniqueOf("curl_l", "left")).toMatchObject({ clip: "shot_l", part: "outside" });
    expect(techniqueOf("power", "left").clip).toBe("power_l");
    expect(techniqueOf("dip", "left").clip).toBe("chip_l");
    // Low under the wall: the inside of the foot, not the laces.
    expect(techniqueOf("low", "right").clip).toBe("pass_r");
    expect(techniqueOf("low", "left").clip).toBe("pass_l");
  });

  it("the keeper dives late towards the ball and never flies further than a real dive", () => {
    let dives = 0;
    for (const setup of freeKickAttempts(9).concat(freeKickAttempts(10))) {
      for (const x of [-3.2, 3.2]) {
        const traj = simulateShot(setup, playedKick(setup, { x, y: 1.4 }, "dip", 0.8, sweetZone(0)));
        const plan = keeperPlan(setup, traj);
        if (plan.move === "watch") continue;
        if (plan.move.startsWith("dive")) {
          dives++;
          expect(plan.move === "dive_l").toBe(plan.ballX > plan.fromX);
          expect(plan.diveAt).toBeGreaterThanOrEqual(setup.keeper.reaction);
          expect(plan.diveAt).toBeLessThan(plan.arriveAt);
          expect(Math.abs(plan.toX - plan.fromX)).toBeLessThanOrEqual(2.81 * 1.08);
          // Off his line only after the strike is read, at the target at the end.
          expect(keeperBodyX(plan, 0)).toBe(plan.fromX);
          expect(Math.abs(keeperBodyX(plan, 3) - plan.toX)).toBeLessThanOrEqual(0.25);
          expect(keeperBodyY(plan, 0)).toBe(0);
        }
      }
    }
    expect(dives).toBeGreaterThan(0);
  });

  it("on a save his gloves are on the ball", () => {
    let saves = 0;
    for (let seed = 1; seed <= 30; seed++) {
      for (const setup of freeKickAttempts(seed)) {
        for (const x of [-1.6, 1.6, 0.3]) {
          const traj = simulateShot(setup, playedKick(setup, { x, y: 1.2 }, "power", 0.8, sweetZone(0)));
          const save = traj.events.find((e) => e.type === "save");
          if (!save) continue;
          saves++;
          const plan = keeperPlan(setup, traj);
          expect(plan.arriveAt).toBeCloseTo(save.t);
          const arm = { dive_l: DIVE_ARM, dive_r: -DIVE_ARM, block_l: BLOCK_ARM, block_r: -BLOCK_ARM }[plan.move as string] ?? 0;
          const hands = keeperBodyX(plan, save.t) + arm;
          expect(Math.abs(hands - plan.ballX)).toBeLessThan(0.35);
        }
      }
    }
    expect(saves).toBeGreaterThan(0);
  });

  it("a low strike is aimed at the grass; a curl bends towards the corner aimed at", () => {
    const up = { x: 2, y: 1.8 };
    const low = aimOnSwitch("curl_l", "low", up);
    expect(low.y).toBeLessThanOrEqual(LOW_AIM_MAX);
    expect(clampAim({ x: 2, y: 2 }, "low").y).toBe(LOW_AIM_MAX);
    expect(aimOnSwitch("low", "dip", low).y).toBeGreaterThan(1.5);
    expect(curlFor(-3, { x: -3.5, y: 1.8 })).toBe("l");
    expect(curlFor(-3, { x: 2.5, y: 1.8 })).toBe("r");
    expect(curledTowards("lowcurl_l", -3, { x: 2.5, y: 0.3 })).toBe("lowcurl_r");
    expect(curledTowards("low", -3, { x: 2.5, y: 0.3 })).toBe("low");
    expect(styleFor("low", true, "r")).toBe("lowcurl_r");
    expect(styleFor("power", true, "r")).toBe("power");
    expect(curledWith("curl_r", "right")).toBe("curl_l");
    expect(curledWith("lowcurl_l", "left")).toBe("lowcurl_r");
    expect(curledWith("curl_l", "right", "outside")).toBe("curl_r");
    expect(curledWith("curl_r", "left", "outside")).toBe("curl_l");
    // Right foot's inside into the right corner: out past the post, back in.
    const st = freeKickAttempts(11)[0];
    const c = crossingOf(st.ball, solveKick(st.ball, { x: 2.6, y: 1.6 }, "curl_l", 0.8));
    expect(Math.abs(c!.x - 2.6)).toBeLessThan(0.1);
    // A low drive flies low all the way to the goal.
    const setup = freeKickAttempts(3)[0];
    const kick = solveKick(setup.ball, low, "low", 0.8);
    expect(Math.max(...previewPath(setup.ball, kick, 1, 30).map((p) => p.y))).toBeLessThan(0.35);
    // …and through the jumping wall more often than not.
    let under = 0, n = 0;
    for (let seed = 1; seed <= 20; seed++) {
      for (const st of freeKickAttempts(seed)) {
        const o = simulateShot(st, playedKick(st, { x: st.ball.x > 0 ? -2.5 : 2.5, y: 0.3 }, "low", 0.8, sweetZone(0))).outcome;
        n++;
        if (o !== "wall") under++;
      }
    }
    expect(under / n).toBeGreaterThan(0.5);
    // Low with a curl: still along the grass, bending round to the aim.
    const lc = solveKick(setup.ball, { x: 2.5, y: 0.3 }, "lowcurl_r", 0.8);
    const lp = previewPath(setup.ball, lc, 1, 30);
    expect(Math.max(...lp.map((p) => p.y))).toBeLessThan(0.35);
    expect(Math.abs(crossingOf(setup.ball, lc)!.x - 2.5)).toBeLessThan(0.15);
  });
});
