import { describe, expect, it } from "vitest";

import { crossAt } from "./drills";
import { sweetZone } from "./freeKick";
import { goalKickAttempts, goalKickFlight, goalKickLanding, landsInZone } from "./goalKick";

describe("goal kick", () => {
  it("three kicks from the six-yard box to zones up the pitch, smaller each time", () => {
    const a = goalKickAttempts(5);
    expect(a).toHaveLength(3);
    expect(a).toEqual(goalKickAttempts(5));
    for (const k of a) {
      expect(k.ball.z).toBe(5);
      expect(k.zone.z).toBeGreaterThan(30);
    }
    expect(a[2].zone.r).toBeLessThan(a[0].zone.r);
    expect(goalKickAttempts(5, 20)[0].zone.r).toBeCloseTo(a[0].zone.r * 1.2);
  });

  it("timed in the middle it lands on the aim; mistimed it misses the zone", () => {
    const k = goalKickAttempts(9)[0];
    const zone = sweetZone(0);
    const mid = (zone.from + zone.to) / 2;
    const good = goalKickLanding(k.ball, k.zone, mid, zone);
    expect(landsInZone(good, k.zone)).toBe(true);
    const hard = goalKickLanding(k.ball, k.zone, Math.min(1, zone.to + 0.2), zone);
    expect(landsInZone(hard, k.zone)).toBe(false);
    const soft = goalKickLanding(k.ball, k.zone, Math.max(0, zone.from - 0.2), zone);
    expect(landsInZone(soft, k.zone)).toBe(false);
  });

  it("the flight goes up high and comes down on the landing spot", () => {
    const from = { x: 3, z: 5 };
    const c = goalKickFlight(from, { x: -10, z: 45 });
    const top = crossAt(from, c, c.flight / 2);
    expect(top.y).toBeGreaterThan(6);
    const end = crossAt(from, c, c.flight);
    expect(Math.hypot(end.x + 10, end.z - 45)).toBeLessThan(0.1);
  });
});
