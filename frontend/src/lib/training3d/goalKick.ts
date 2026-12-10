/** «Выбивание от ворот»: the keeper's long goal kick from the six-yard box to
 * a team-mate standing in a zone up the pitch. The finger drags the landing
 * spot; the power marker (the free kick's) decides how true it flies. The
 * flight is a `Cross` so `crossAt` carries it (lofted, then bounce and roll).
 * The goal is at z = 0, the pitch runs to +z. */
import { mulberry32 } from "@/lib/freeKick3d/trajectory";

import type { Cross } from "./drills";
import { timingMiss } from "./freeKick";

export type GoalKickAttempt = {
  ball: { x: number; z: number };
  /** The team-mate's zone: land the ball in it. */
  zone: { x: number; z: number; r: number };
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Three goal kicks, each to a smaller zone further off; the technique coach
 * widens the zones by `zonePct` %. */
export function goalKickAttempts(seed: number, zonePct = 0): GoalKickAttempt[] {
  const rnd = mulberry32(seed ^ 0x6a09e667);
  const widen = 1 + zonePct / 100;
  let side = rnd() < 0.5 ? -1 : 1;
  return [0, 1, 2].map((i) => {
    side = -side;
    const ball = { x: side * lerp(2.5, 4.5, rnd()), z: 5 };
    // Down his own side or across to the far wing.
    const across = rnd() < 0.5 ? 1 : -1;
    const zone = {
      x: -side * across * lerp(6, 20, rnd()),
      z: lerp(34, 44, rnd()) + i * 4,
      r: [4.6, 4, 3.4][i] * widen,
    };
    return { ball, zone };
  });
}

/** Where a finger may put the landing spot. */
export function clampLanding(p: { x: number; z: number }): { x: number; z: number } {
  return { x: clamp(p.x, -30, 30), z: clamp(p.z, 15, 62) };
}

/** Where the kick comes down: the spot aimed at when the marker stops in the
 * zone's middle; towards its edges up to ~2 m long or short, and outside it
 * well long (too hard) or short (too soft) and off line. */
export function goalKickLanding(
  ball: { x: number; z: number },
  aim: { x: number; z: number },
  power: number,
  zone: { from: number; to: number },
): { x: number; z: number } {
  const dx = aim.x - ball.x;
  const dz = aim.z - ball.z;
  const n = Math.hypot(dx, dz) || 1;
  const ux = dx / n;
  const uz = dz / n;
  const off = timingMiss(power, zone);
  const mid = (zone.from + zone.to) / 2;
  const dev = clamp((power - mid) / ((zone.to - zone.from) / 2 || 1), -1, 1);
  const along = off === 0 ? dev * 2.2 : off * 45 + Math.sign(off) * 2;
  const side = off === 0 ? Math.abs(dev) * 0.8 : 1.5 + Math.abs(off) * 10;
  // It drifts to the kicking foot's outside (a right-footer's: his right).
  return clampLanding({ x: aim.x + ux * along - uz * side, z: aim.z + uz * along + ux * side });
}

/** The flight from the ball to the landing spot: high and long. */
export function goalKickFlight(ball: { x: number; z: number }, land: { x: number; z: number }): Cross {
  const dx = land.x - ball.x;
  const dz = land.z - ball.z;
  const dist = Math.hypot(dx, dz) || 1;
  return { dir: { x: dx / dist, z: dz / dist }, dist, flight: 1 + dist / 22, peak: 2 + dist * 0.17, land };
}

export function landsInZone(land: { x: number; z: number }, zone: { x: number; z: number; r: number }): boolean {
  return Math.hypot(land.x - zone.x, land.z - zone.z) <= zone.r;
}
