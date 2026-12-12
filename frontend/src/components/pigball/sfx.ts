/** The sounds of «Хрюкбол», all synthesised with Web Audio (no files): a
 * cartoon thump for a kick, a «боинг» off the boards, the whoosh and zap of
 * the super strike, a slide whistle for a man blown over, an oink and a
 * fanfare for a goal, a sad trombone for one let in, and a surf-pop loop under
 * it all. Everything is off with the app's «Звуки» switch; the music has its
 * own switch on top. */
import { audio, soundEnabled } from "@/lib/sound";

const MUSIC_KEY = "pigball.music";

export function musicEnabled(): boolean {
  try {
    return localStorage.getItem(MUSIC_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setMusicEnabled(on: boolean) {
  try {
    localStorage.setItem(MUSIC_KEY, on ? "on" : "off");
  } catch {
    /* the choice just isn't remembered */
  }
}

function ctx(): AudioContext | null {
  if (!soundEnabled()) return null;
  const ac = audio();
  if (!ac) return null;
  if (ac.state === "suspended") void ac.resume();
  return ac;
}

let master: GainNode | null = null;
function out(ac: AudioContext): AudioNode {
  if (!master || master.context !== ac) {
    master = ac.createGain();
    master.gain.value = 0.7;
    master.connect(ac.destination);
  }
  return master;
}

/** One tone with an envelope and a pitch glide. */
function tone(ac: AudioContext, o: { type: OscillatorType; f0: number; f1?: number; at?: number; len: number; vol: number; attack?: number; vib?: number; to?: AudioNode }) {
  const t = ac.currentTime + (o.at ?? 0);
  const osc = ac.createOscillator();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.len);
  if (o.vib) {
    const lfo = ac.createOscillator();
    const depth = ac.createGain();
    lfo.frequency.value = o.vib;
    depth.gain.value = o.f0 * 0.04;
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t); lfo.stop(t + o.len + 0.05);
  }
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack ?? 0.008));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
  osc.connect(g).connect(o.to ?? out(ac));
  osc.start(t);
  osc.stop(t + o.len + 0.05);
}

let noiseBuf: AudioBuffer | null = null;
/** A burst of noise through a band-pass that sweeps from f0 to f1. */
function noise(ac: AudioContext, o: { f0: number; f1: number; at?: number; len: number; vol: number; q?: number }) {
  if (!noiseBuf || noiseBuf.sampleRate !== ac.sampleRate) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + (o.at ?? 0);
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = o.q ?? 1.2;
  bp.frequency.setValueAtTime(o.f0, t);
  bp.frequency.exponentialRampToValueAtTime(o.f1, t + o.len);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.len);
  src.connect(bp).connect(g).connect(out(ac));
  src.start(t);
  src.stop(t + o.len + 0.05);
}

const NOTE = (n: number) => 440 * 2 ** ((n - 69) / 12);

export type PigSound = "kick" | "hard" | "head" | "fart" | "cough" | "boing" | "super" | "blown" | "oink" | "goal" | "conceded" | "save" | "post" | "charged" | "foul" | "golden" | "net" | "zigzag" | "meteor" | "pop" | "munch" | "quack" | "crab" | "tapGrass" | "tapSand" | "tapSnow";

/** Played by footballers: no squeal after a goal. */
let oinks = true;
export function setOinks(on: boolean) { oinks = on; }

export function play(name: PigSound, k = 1) {
  const ac = ctx();
  if (!ac) return;
  switch (name) {
    case "kick":
      // A rubbery «бамс».
      tone(ac, { type: "sine", f0: 210 * k, f1: 70, len: 0.14, vol: 0.5 });
      noise(ac, { f0: 1800, f1: 400, len: 0.06, vol: 0.18 });
      break;
    // A foot on the ball, by the ground under it: a crisp «ток» on the grass, a dull «туп» in the
    // sand, a soft creak in the snow.
    case "tapGrass":
      tone(ac, { type: "sine", f0: 330 * k, f1: 140, len: 0.06, vol: 0.09 });
      noise(ac, { f0: 2600, f1: 900, len: 0.03, vol: 0.05 });
      break;
    case "tapSand":
      tone(ac, { type: "sine", f0: 180 * k, f1: 80, len: 0.07, vol: 0.1 });
      noise(ac, { f0: 700, f1: 250, len: 0.06, vol: 0.06 });
      break;
    case "tapSnow":
      tone(ac, { type: "sine", f0: 240 * k, f1: 110, len: 0.06, vol: 0.07 });
      noise(ac, { f0: 3800, f1: 1600, len: 0.08, vol: 0.06, q: 3 });
      break;
    // «Пук»: a low wobbly brass «пррр» over a rumble of air.
    case "fart":
      tone(ac, { type: "sawtooth", f0: 95, f1: 60, len: 0.55, vol: 0.22, vib: 22 });
      tone(ac, { type: "square", f0: 70, f1: 48, at: 0.05, len: 0.45, vol: 0.12, vib: 30 });
      noise(ac, { f0: 400, f1: 120, len: 0.5, vol: 0.2 });
      break;
    // Caught in the cloud: «кхе-кхе».
    case "cough":
      noise(ac, { f0: 1600, f1: 500, len: 0.12, vol: 0.22 });
      noise(ac, { f0: 1500, f1: 450, at: 0.2, len: 0.12, vol: 0.18 });
      break;
    // The ball off a forehead: a hollow «бумц» and the slap of leather.
    case "head":
      tone(ac, { type: "sine", f0: 120 * k, f1: 48, len: 0.18, vol: 0.55 });
      tone(ac, { type: "triangle", f0: 520 * k, f1: 180, len: 0.07, vol: 0.18 });
      noise(ac, { f0: 2400, f1: 700, len: 0.05, vol: 0.22 });
      break;
    case "hard":
      tone(ac, { type: "square", f0: 160, f1: 55, len: 0.2, vol: 0.28 });
      noise(ac, { f0: 3000, f1: 600, len: 0.12, vol: 0.3 });
      break;
    case "boing":
      tone(ac, { type: "sine", f0: 140 * k, f1: 420 * k, len: 0.09, vol: 0.32 });
      tone(ac, { type: "sine", f0: 420 * k, f1: 160 * k, at: 0.08, len: 0.32, vol: 0.28, vib: 18 });
      break;
    case "super":
      // Wound up and let go: a rising whoosh, then the zap.
      noise(ac, { f0: 300, f1: 5000, len: 0.45, vol: 0.4, q: 3 });
      tone(ac, { type: "sawtooth", f0: 220, f1: 1760, len: 0.4, vol: 0.12 });
      tone(ac, { type: "square", f0: 1200, f1: 90, at: 0.38, len: 0.35, vol: 0.2 });
      break;
    case "blown":
      // The slide whistle down, and the «бонк».
      tone(ac, { type: "sine", f0: 1500, f1: 260, len: 0.5, vol: 0.22, vib: 7 });
      tone(ac, { type: "triangle", f0: 180, f1: 90, at: 0.48, len: 0.18, vol: 0.4 });
      break;
    case "oink":
      for (const [at, f] of [[0, 520], [0.2, 460]] as const) {
        tone(ac, { type: "sawtooth", f0: f, f1: f * 0.62, at, len: 0.17, vol: 0.12, vib: 30 });
        noise(ac, { f0: 900, f1: 500, at, len: 0.15, vol: 0.12, q: 4 });
      }
      break;
    case "goal":
      // A fanfare up the major chord, and the piglets squeal.
      [60, 64, 67, 72].forEach((n, i) => tone(ac, { type: "square", f0: NOTE(n + 7), at: i * 0.11, len: i === 3 ? 0.6 : 0.14, vol: 0.12 }));
      [60, 64, 67, 72].forEach((n, i) => tone(ac, { type: "triangle", f0: NOTE(n - 5), at: i * 0.11, len: i === 3 ? 0.6 : 0.14, vol: 0.18 }));
      if (oinks) play("oink");
      break;
    case "conceded":
      // The sad trombone: wah, wah, wah, waaah.
      [[63, 0, 0.3], [62, 0.32, 0.3], [61, 0.64, 0.3], [60, 0.96, 0.9]].forEach(([n, at, len]) =>
        tone(ac, { type: "sawtooth", f0: NOTE(n - 12), f1: NOTE(n - 12) * 0.97, at, len, vol: 0.1, attack: 0.05, vib: len > 0.5 ? 6 : 0 }));
      break;
    case "save":
      tone(ac, { type: "triangle", f0: 300, f1: 600, len: 0.12, vol: 0.25 });
      break;
    case "post":
      tone(ac, { type: "sine", f0: 1320, len: 0.6, vol: 0.18, vib: 9 });
      tone(ac, { type: "sine", f0: 1980, len: 0.4, vol: 0.08 });
      break;
    case "charged":
      [76, 79, 84].forEach((n, i) => tone(ac, { type: "sine", f0: NOTE(n), at: i * 0.07, len: 0.25, vol: 0.12 }));
      break;
    case "foul":
      // A spring: «бдзынь».
      tone(ac, { type: "square", f0: 180, f1: 900, len: 0.25, vol: 0.1, vib: 25 });
      break;
    case "golden":
      [72, 76, 79, 84, 79, 84].forEach((n, i) => tone(ac, { type: "square", f0: NOTE(n), at: i * 0.09, len: 0.12, vol: 0.1 }));
      break;
    case "zigzag":
      // Crackles of electricity, up and down.
      for (let i = 0; i < 5; i++) tone(ac, { type: "square", f0: i % 2 ? 1400 : 700, f1: i % 2 ? 700 : 1400, at: 0.1 + i * 0.13, len: 0.1, vol: 0.07 });
      break;
    case "meteor":
      // A falling whistle and the crash.
      tone(ac, { type: "sine", f0: 2200, f1: 300, len: 0.45, vol: 0.18 });
      noise(ac, { f0: 2000, f1: 120, at: 0.4, len: 0.6, vol: 0.45, q: 0.7 });
      tone(ac, { type: "triangle", f0: 110, f1: 40, at: 0.4, len: 0.5, vol: 0.4 });
      break;
    case "pop":
      tone(ac, { type: "sine", f0: 300, f1: 1200, len: 0.12, vol: 0.25 });
      break;
    case "munch":
      // Chomp, chomp, and the power coming up.
      for (const at of [0, 0.14, 0.28]) noise(ac, { f0: 900, f1: 400, at, len: 0.09, vol: 0.35, q: 2 });
      [72, 76, 79, 84].forEach((n, i) => tone(ac, { type: "square", f0: NOTE(n), at: 0.4 + i * 0.06, len: 0.12, vol: 0.08 }));
      break;
    case "quack":
      for (const at of [0, 0.18]) {
        tone(ac, { type: "sawtooth", f0: 620, f1: 380, at, len: 0.14, vol: 0.13 });
        noise(ac, { f0: 1400, f1: 800, at, len: 0.12, vol: 0.1, q: 5 });
      }
      break;
    case "crab":
      // Tiny feet on the sand, clicking.
      for (let i = 0; i < 6; i++) tone(ac, { type: "square", f0: 2400, at: i * 0.07, len: 0.025, vol: 0.06 });
      break;
    case "net":
      noise(ac, { f0: 700, f1: 300, len: 0.3, vol: 0.25, q: 0.8 });
      break;
    default:
  }
}

// --- the music ----------------------------------------------------------------------------------------

const BPM = 138;
const STEP = 60 / BPM / 2;
/** Eight bars of surf-pop, our own: chords I–vi–IV–V in C, a walking bass, a
 * hook on the pentatonic. -1 is a rest. */
const CHORDS = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];
const HOOK = [
  72, -1, 74, 76, -1, 79, 76, -1, 74, -1, 72, 74, 76, -1, -1, -1,
  69, -1, 72, 74, -1, 76, 74, -1, 72, -1, 69, 72, 74, -1, -1, -1,
  65, -1, 69, 72, -1, 74, 72, -1, 69, -1, 72, -1, 74, 76, 74, -1,
  67, -1, 71, 74, -1, 79, 77, 76, 74, -1, 71, -1, 67, -1, -1, -1,
];

let music: { stop: () => void } | null = null;

export function startMusic() {
  if (music || !musicEnabled()) return;
  const ac = ctx();
  if (!ac) return;
  const bus = ac.createGain();
  bus.gain.value = 0.0001;
  bus.gain.exponentialRampToValueAtTime(0.5, ac.currentTime + 1.2);
  bus.connect(out(ac));
  let step = 0;
  let next = ac.currentTime + 0.1;
  const timer = setInterval(() => {
    while (next < ac.currentTime + 0.25) {
      const bar = Math.floor(step / 8) % 4;
      const chord = CHORDS[bar];
      const at = next - ac.currentTime;
      // Bass on the beats, the root and the fifth; chords on the off-beats.
      if (step % 2 === 0) tone(ac, { type: "triangle", f0: NOTE(chord[(step / 2) % 2 === 0 ? 0 : 2] - 12), at, len: STEP * 1.6, vol: 0.22, to: bus });
      else chord.forEach((n) => tone(ac, { type: "square", f0: NOTE(n + 12), at, len: STEP * 0.6, vol: 0.025, to: bus }));
      const h = HOOK[step % HOOK.length];
      if (h > 0 && Math.floor(step / HOOK.length) % 2 === 1) tone(ac, { type: "square", f0: NOTE(h), at, len: STEP * 1.4, vol: 0.05, to: bus, vib: 5 });
      // A shaker, every step.
      if (step % 2 === 1) noise(ac, { f0: 7000, f1: 5000, at, len: 0.05, vol: 0.03 });
      step += 1;
      next += STEP;
    }
  }, 60);
  music = {
    stop: () => {
      clearInterval(timer);
      bus.gain.cancelScheduledValues(ac.currentTime);
      bus.gain.setValueAtTime(bus.gain.value, ac.currentTime);
      bus.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.4);
      setTimeout(() => bus.disconnect(), 600);
    },
  };
}

export function stopMusic() {
  music?.stop();
  music = null;
}

// --- recorded lines (the only sounds from files) -----------------------------------------------------------

const voices = new Map<string, Promise<AudioBuffer | null>>();

/** A recorded line (the ninja's «Иди сюда!»), off with the app's «Звуки» like the rest. */
export function voice(url: string, vol = 1) {
  const ac = ctx();
  if (!ac) return;
  let buf = voices.get(url);
  if (!buf) {
    buf = fetch(url).then((r) => r.arrayBuffer()).then((a) => ac.decodeAudioData(a)).catch(() => null);
    voices.set(url, buf);
  }
  void buf.then((b) => {
    if (!b) return;
    const src = ac.createBufferSource();
    const g = ac.createGain();
    g.gain.value = vol;
    src.buffer = b;
    src.connect(g).connect(out(ac));
    src.start();
  });
}
