/**
 * The grounds' own traps, on the match's pure rules (+ − × ÷ and Math.sqrt, its own generator):
 * - «Снег»: frozen patches on the pitch — on the ice a man barely speeds up or brakes (he slides
 *   on the way he went) and the ball rolls on and on (`onIce` in core);
 * - «Пляж»: now and then a wave runs in from the sea (−z) over the near third of the pitch —
 *   it pushes the men and the ball up the sand and slows the men in it.
 * Nothing here depends on who plays: both sides meet the same ice and the same waves.
 */
import { HALF_L, HALF_W, HZ, TICK, rnd, type MatchState, type Player } from "./core";

/** Ice patches: how many, their radius (m); none near the centre spot. */
const ICE_PATCHES = 3;
const ICE_R_LO = 1.6;
const ICE_R_HI = 2.3;
/** On the ice: what's left of his grip (speeding up and braking). */
export const ICE_GRIP = 0.22;

/** A wave: the first after this long, then every so often; it runs in and back over WAVE_LEN ticks. */
const WAVE_FIRST = 14 * HZ;
const WAVE_EVERY = 17 * HZ;
export const WAVE_LEN = 110;
/** How far up the pitch (m from the sea-side boards) it reaches at its height. */
export const WAVE_REACH = 7;
/** In the water: the push up the sand (m/s²) on the men and the ball, and the drag on their run across. */
const WAVE_PUSH = 9;
const WAVE_BALL = 7;
const WAVE_DRAG = 0.04;

/** Lays the patches (the snow) or sets the first wave (the beach). Uses the match's generator. */
export function newTraps(s: MatchState, snow: boolean, beach: boolean) {
  s.ice = [];
  s.wave = beach ? WAVE_FIRST : -1;
  s.waveT = -1;
  if (!snow) return;
  let tries = 0;
  while (s.ice.length < ICE_PATCHES * 3 && tries < 40) {
    tries += 1;
    const r = ICE_R_LO + rnd(s) * (ICE_R_HI - ICE_R_LO);
    const x = (rnd(s) * 2 - 1) * (HALF_L - 6), z = (rnd(s) * 2 - 1) * (HALF_W - 2.5);
    // Not on the spot, and apart from each other.
    if (x * x + z * z < 16) continue;
    let near = false;
    for (let k = 0; k < s.ice.length; k += 3) {
      const dx = s.ice[k] - x, dz = s.ice[k + 1] - z, rr = s.ice[k + 2] + r + 1;
      if (dx * dx + dz * dz < rr * rr) near = true;
    }
    if (!near) s.ice.push(x, z, r);
  }
}

/** How far up from the sea-side boards the water is now (0: no wave). */
export function waveReach(s: MatchState): number {
  if (s.waveT < 0) return 0;
  const h = s.waveT / WAVE_LEN;
  return WAVE_REACH * (h < 0.5 ? h * 2 : (1 - h) * 2);
}

/** In the water now. */
export const inWave = (s: MatchState, z: number) => s.waveT >= 0 && z < -HALF_W + waveReach(s);

/** One tick of the waves (in play only). */
export function stepTraps(s: MatchState) {
  if (s.wave < 0) return;
  if (s.waveT >= 0) {
    s.waveT += 1;
    if (s.waveT >= WAVE_LEN) { s.waveT = -1; s.wave = WAVE_EVERY; return; }
    for (const p of s.players) if (inWave(s, p.z)) pushed(p);
    const b = s.ball;
    if (b.owner < 0 && b.held < 0 && b.y < 0.4 && inWave(s, b.z)) b.vz += WAVE_BALL * TICK;
    return;
  }
  s.wave -= 1;
  if (s.wave <= 0) { s.waveT = 0; s.ev.push({ t: "wave" }); }
}

function pushed(p: Player) {
  p.vz += WAVE_PUSH * TICK;
  p.vx *= 1 - WAVE_DRAG;
}
