/** «Мимолёт» sounds of its own, synthesized with Web Audio like the strikes
 * in lib/freeKick3d/sfx; muted by the same «Звуки» switch. */
import { audio, soundEnabled } from "@/lib/sound";

/** One squawk: a buzzy voice whose pitch jumps up and falls, through a
 * nasal band-pass — a hen's «ко». */
function squawk(ac: AudioContext, at: number, from: number, peak: number, to: number, length: number, volume: number) {
  const t = ac.currentTime + at;
  const osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(peak, t + length * 0.25);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  // A fast wobble makes it a throaty cackle rather than a beep.
  const lfo = ac.createOscillator();
  lfo.frequency.value = 38;
  const depth = ac.createGain();
  depth.gain.value = peak * 0.06;
  lfo.connect(depth).connect(osc.frequency);
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 1500;
  filter.Q.value = 2.2;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  gain.gain.setValueAtTime(volume, t + length * 0.7);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(filter).connect(gain).connect(ac.destination);
  osc.start(t);
  lfo.start(t);
  osc.stop(t + length + 0.02);
  lfo.stop(t + length + 0.02);
}

/** The hen is hit: «ко-ко-ко-КУДАААХ!». */
export function playCluck(): void {
  if (!soundEnabled()) return;
  try {
    const ac = audio();
    if (!ac) return;
    squawk(ac, 0, 520, 760, 560, 0.08, 0.32);
    squawk(ac, 0.11, 540, 800, 580, 0.08, 0.32);
    squawk(ac, 0.22, 560, 840, 600, 0.08, 0.34);
    squawk(ac, 0.36, 600, 1250, 720, 0.42, 0.4);
  } catch {
    // Audio is a nicety; never break the game over it.
  }
}
