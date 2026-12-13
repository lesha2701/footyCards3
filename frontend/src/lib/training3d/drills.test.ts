import { describe, expect, it } from "vitest";

import { playedKick, sweetZone } from "./freeKick";

import { quantizeSwipe, simulateShot, swipeToKick } from "@/lib/freeKick3d/trajectory";

import {
  ATTEMPTS,
  DEFENDER_Z,
  attackerAt,
  diveFromSwipe,
  defenderX,
  crossMeets,
  dribbleAttempts,
  tackledBy,
  emptyGoalSetup,
  passAttempts,
  passGoal,
  ringHit,
  saveAttempts,
  saveMade,
  saveTrajectory,
  shotAttempts,
  swipeToPass,
  passPlayed,
  dribbleShotAim,
  clampPassAim,
  tackleAttempts,
  tackleWindow,
  tackleWins,
  gateCrossing,
  crossFrom,
  crossHits,
  throughPass,
  MANNEQUIN_SPREAD,
  stickToVelocity,
  DRIBBLE_MAX,
} from "./drills";

describe("training 3D drills", () => {
  it("gives three attempts per drill, the same for a seed", () => {
    for (const make of [shotAttempts, dribbleAttempts, passAttempts, tackleAttempts, saveAttempts]) {
      expect(make(7)).toHaveLength(ATTEMPTS);
      expect(make(7)).toEqual(make(7));
    }
  });

  it("the technique coach widens the targets", () => {
    expect(shotAttempts(3, 20)[0].ring.r).toBeCloseTo(shotAttempts(3, 0)[0].ring.r * 1.2);
    const k = dribbleAttempts(3, 0).findIndex((a) => a.gates.length > 0);
    expect(dribbleAttempts(3, 20)[k].gates[0].half).toBeCloseTo(dribbleAttempts(3, 0)[k].gates[0].half * 1.2);
  });

  it("an empty goal: a straight drive goes in, the keeper is nowhere", () => {
    const setup = emptyGoalSetup({ x: 0, z: 17 });
    const traj = simulateShot(setup, swipeToKick(setup, quantizeSwipe({ dx: 0, dy: -0.2, curve: 0, durationMs: 150 })));
    expect(traj.outcome).toBe("goal");
    // A ring right where it crossed counts; one in the far corner doesn't.
    const p = traj.end.position;
    expect(ringHit(traj, { x: p.x, y: p.y, r: 0.5 })).toBe(true);
    expect(ringHit(traj, { x: 3, y: 2, r: 0.5 })).toBe(false);
  });

  it("slalom: the stick leads him, the gates count only between the cones", () => {
    expect(stickToVelocity(0.005, 0)).toEqual({ vx: 0, vz: 0 });
    const up = stickToVelocity(0, -0.3);
    expect(up.vz).toBeCloseTo(-DRIBBLE_MAX);
    expect(stickToVelocity(0.3, 0).vx).toBeCloseTo(DRIBBLE_MAX);
    const g = { x: 2, z: 20, half: 1 };
    expect(gateCrossing({ x: 2.3, z: 20.2 }, { x: 2.4, z: 19.9 }, g)).toBe("through");
    expect(gateCrossing({ x: 0, z: 20.2 }, { x: 0, z: 19.9 }, g)).toBe("missed");
    expect(gateCrossing({ x: 2, z: 21 }, { x: 2, z: 20.5 }, g)).toBeNull();
    // Three different situations of the five; gates zigzag about the lane.
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const all = dribbleAttempts(seed);
      expect(new Set(all.map((a) => a.finish)).size).toBe(3);
      for (const a of all) {
        seen.add(a.finish);
        if (a.gates.length >= 2) {
          const mid = a.finish === "cross" ? a.startX : 0;
          expect(Math.sign(a.gates[0].x - mid)).toBe(-Math.sign(a.gates[1].x - mid));
        }
        if (a.finish === "beat") expect(a.defenders.length).toBeGreaterThanOrEqual(2);
      }
    }
    expect([...seen].sort()).toEqual(["beat", "cross", "keeper", "shot", "through"]);
    expect(dribbleAttempts(9, 20)[0].seconds).toBeGreaterThan(dribbleAttempts(9)[0].seconds);
    // A sled tackles what it reaches, not what is a metre away.
    const d = { cx: 0, z: 20, amp: 3, period: 3, phase: 0 };
    expect(tackledBy([d], 0, { x: 0.3, z: 20.2 })).toBe(true);
    expect(tackledBy([d], 0, { x: 1.2, z: 20 })).toBe(false);
    expect(defenderX(d, 0.75)).toBeCloseTo(3);
  });

  it("the mate meets a cross he can run to, not one far over him", () => {
    const from = { x: 20, z: 11 };
    const mate = { x: 0.6, z: 11 };
    const to = (x: number, z: number, speed: number) => {
      const dx = x - from.x, dz = z - from.z, n = Math.hypot(dx, dz);
      return crossFrom(from, { x: dx / n, z: dz / n }, speed);
    };
    // Into his path at a good pace: met inside the box.
    const good = crossMeets(from, to(0.6, 10, 16), mate);
    expect(good).not.toBeNull();
    expect(Math.abs(good!.x)).toBeLessThan(9);
    // Out of the box over the far side: nobody gets there.
    expect(crossMeets(from, to(-12, 30, 21), mate)).toBeNull();
    // Every cross plan has a mate running into the box.
    for (let seed = 1; seed <= 20; seed++) {
      for (const a of dribbleAttempts(seed)) {
        if (a.finish === "cross") expect(a.mate!.to.z).toBeLessThan(16.5);
        else expect(a.mate).toBeNull();
      }
    }
  });

  it("a cross lands by its pace, a through pass needs the gap and the pace", () => {
    const from = { x: 14.5, z: 12.5 };
    const target = { x: 1, z: 9, r: 1.5 };
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    const len = Math.hypot(dx, dz);
    const dir = { x: dx / len, z: dz / len };
    let best = 0;
    for (let v = 7; v <= 21; v += 0.25) if (crossHits(crossFrom(from, dir, v), target)) best = v;
    expect(best).toBeGreaterThan(0);
    expect(crossHits(crossFrom(from, dir, 7), target)).toBe(false);
    expect(crossHits(crossFrom(from, dir, 21), target)).toBe(false);

    const gap = { x: 0, z: 19, half: 0.6, zoneZ: 13, zoneHalf: 1.8 };
    const p = { x: 0, z: 25.5 };
    expect(throughPass(p, { x: 0, z: -1 }, 15, gap)).toBe("ok");
    expect(throughPass(p, { x: 0, z: -1 }, 7, gap)).toBe("short");
    const toMan = { x: MANNEQUIN_SPREAD, z: -6.5 };
    const n = Math.hypot(toMan.x, toMan.z);
    expect(throughPass(p, { x: toMan.x / n, z: toMan.z / n }, 15, gap)).toBe("blocked");
    expect(throughPass(p, { x: -0.6, z: -0.8 }, 15, gap)).toBe("wide");
  });

  it("a pass rolls into the goal it is aimed at when hard enough", () => {
    const a = passAttempts(5)[0];
    const g = a.goals[a.lit];
    const dx = g.x - a.from.x;
    const dz = g.z - a.from.z;
    const len = Math.hypot(dx, dz);
    const dir = { x: dx / len, z: dz / len };
    expect(passGoal(a.from, dir, 20, a.goals)).toBe(a.lit);
    expect(passGoal(a.from, dir, 3, a.goals)).toBe(-1); // dies on the way
    expect(passGoal(a.from, { x: -dir.x, z: -dir.z }, 20, a.goals)).toBe(-1);
    // A flick straight up the screen is a pass straight ahead.
    const p = swipeToPass(0, -0.3, 150)!;
    expect(p.dir.x).toBeCloseTo(0);
    expect(p.dir.z).toBeLessThan(0);
    expect(swipeToPass(0, 0.3, 150)).toBeNull();
  });

  it("a tackle wins only in the ring and on the ball's side", () => {
    const a = tackleAttempts(9)[0];
    const w = tackleWindow(a);
    const mid = (w.from + w.to) / 2;
    const side = Math.sign(attackerAt(a, mid).ball.x) || 1;
    expect(tackleWins(a, mid, side)).toBe(true);
    expect(tackleWins(a, w.from - 0.3, side)).toBe(false);
    expect(tackleWins(a, w.to + 0.3, side)).toBe(false);
    expect(attackerAt(a, w.to + 1).ball.z).toBeLessThan(DEFENDER_Z);
  });

  it("a save: diving to where it crosses in time saves it, the other way doesn't", () => {
    const a = saveAttempts(11)[0];
    const traj = saveTrajectory(a);
    expect(traj.outcome).toBe("goal");
    const p = traj.end.position;
    expect(saveMade(traj, { x: p.x, y: p.y }, 0.2)).toBe(true);
    expect(saveMade(traj, { x: -p.x, y: p.y }, 0.2)).toBe(false);
    expect(saveMade(traj, { x: p.x, y: p.y }, traj.end.t)).toBe(false); // too late
    // Swipe right and up on screen: the top right corner (+x).
    const d = diveFromSwipe(0.3, -0.2);
    expect(d.x).toBeGreaterThan(2);
    expect(d.y).toBeGreaterThan(1.5);
    // Flat sideways or down: the low corner; the length doesn't matter.
    expect(diveFromSwipe(-0.05, 0).y).toBeLessThan(0.6);
    expect(diveFromSwipe(-0.4, 0.1)).toEqual(diveFromSwipe(-0.05, 0.0125));
    // Every low and every high shot is saved by the swipe to its corner in time.
    for (let seed = 1; seed < 40; seed++) {
      for (const at of saveAttempts(seed)) {
        const tr = saveTrajectory(at);
        const end = tr.end.position;
        const sw = diveFromSwipe(Math.sign(end.x) * 0.3, at.target.y > 1.2 ? -0.25 : 0.02);
        expect(saveMade(tr, sw, 0.3)).toBe(true);
      }
    }
  });
});

describe("dribbling drills", () => {
  it("a dribbling drill is one situation three times, harder each", async () => {
    const { DRIBBLE_DRILLS } = await import("./drills");
    for (const finish of Object.values(DRIBBLE_DRILLS)) {
      const a = dribbleAttempts(7, 0, finish);
      expect(a.map((x) => x.finish)).toEqual([finish, finish, finish]);
      expect(a[2].seconds).toBeLessThan(a[0].seconds);
    }
  });
});

describe("pass aimed like the goal kick", () => {
  const zone = { from: 0.7, to: 0.9 };
  it("rolls into the goal aimed at with the marker in the zone, short when soft, off when hard", () => {
    for (const a of passAttempts(5)) {
      const g = a.goals[a.lit];
      const ok = passPlayed(a.from, { x: g.x, z: g.z }, 0.8, zone);
      expect(passGoal(a.from, ok.dir, ok.speed, a.goals)).toBe(a.lit);
      const soft = passPlayed(a.from, { x: g.x, z: g.z }, 0.3, zone);
      expect(passGoal(a.from, soft.dir, soft.speed, a.goals)).toBe(-1);
      const hard = passPlayed(a.from, { x: g.x, z: g.z }, 1, zone);
      expect(passGoal(a.from, hard.dir, hard.speed, a.goals)).not.toBe(a.lit);
    }
  });
  it("keeps the target on the grass in front of him", () => {
    expect(clampPassAim({ x: 40, z: 40 })).toEqual({ x: 11, z: 19 });
  });
});

describe("target shot aimed like the free kick", () => {
  it("hits the ring aimed at with the marker in the zone's middle, misses well outside it", () => {
    const zone = sweetZone(0);
    for (const a of shotAttempts(9)) {
      const setup = emptyGoalSetup(a.ball);
      const aim = { x: a.ring.x, y: a.ring.y };
      expect(ringHit(simulateShot(setup, playedKick(setup, aim, "drive", (zone.from + zone.to) / 2, zone)), a.ring)).toBe(true);
      expect(ringHit(simulateShot(setup, playedKick(setup, aim, "drive", 0.2, zone)), a.ring)).toBe(false);
    }
  });
});

describe("slalom shot aimed as in «1 на 1»", () => {
  it("the stick's lean puts it across, the hold lifts it, no stick — the fallback", () => {
    expect(dribbleShotAim({ dx: 0.08, dy: -0.01 }, 0.3, 0).x).toBeCloseTo(3.2);
    expect(dribbleShotAim({ dx: -0.02, dy: -0.002 }, 0.3, 0).x).toBeCloseTo(-3.2);
    expect(dribbleShotAim({ dx: 0, dy: -0.1 }, 0.3, 0).x).toBe(0);
    expect(dribbleShotAim(null, 0.3, 1.7).x).toBe(1.7);
    expect(dribbleShotAim(null, 0.2, 0).y).toBeLessThan(dribbleShotAim(null, 0.7, 0).y);
    expect(dribbleShotAim(null, 1, 0).y).toBeGreaterThan(2.44);
  });
});
