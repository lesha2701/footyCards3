// Stadium crowd synthesizer (no samples): hundreds of formant "voices" babbling / shouting, clappers and whistlers,
// through distance filtering and a Freeverb-style stadium reverb. Writes 16-bit stereo WAVs.
// usage: node crowd.js <outDir>
const fs = require("fs"), path = require("path");
const SR = 32000;
let seed = 1234567;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const R = (a, b) => a + (b - a) * rnd();
const pick = (a) => a[Math.floor(rnd() * a.length)];
const VOW = { a: [730, 1090, 2440], o: [570, 840, 2410], u: [320, 870, 2240], e: [530, 1840, 2480], i: [300, 2200, 2950], y: [440, 1020, 2240] };

function bp(f, Q) { // constant 0 dB peak band-pass
  const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, al = Math.sin(w) / (2 * Q), a0 = 1 + al;
  return [al / a0, 0, -al / a0, (-2 * Math.cos(w)) / a0, (1 - al) / a0];
}

/** one voice: plan = [{t0, t1, v0, v1, amp, p0, p1}] (vowel glide v0→v1, pitch multiplier glide p0→p1) */
function voice(L, Rr, N, f0, female, plan, pan, gain, vib = 0) {
  const fm = female ? 1.17 : 1;
  const st = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  let ph = 0, env = 0, k = 0;
  const gl = Math.cos(pan * Math.PI / 2) * gain, gr = Math.sin(pan * Math.PI / 2) * gain;
  const envA = 1 - Math.exp(-1 / (0.025 * SR));
  let co = null, amp = 0, pm = 1;
  const vibF = R(4.5, 6.5), vibPh = R(0, 6.28);
  for (let s = 0; s < N; s += 32) {
    const t = s / SR;
    while (k < plan.length && plan[k].t1 < t) k++;
    const seg = plan[k];
    if (seg && t >= seg.t0) {
      const u = (t - seg.t0) / Math.max(1e-3, seg.t1 - seg.t0);
      const v0 = VOW[seg.v0], v1 = VOW[seg.v1 || seg.v0];
      const F = v0.map((f, i) => (f + (v1[i] - f) * u) * fm);
      co = [bp(F[0], F[0] / 90), bp(F[1], F[1] / 110), bp(F[2], F[2] / 160)];
      amp = seg.amp; pm = seg.p0 + (seg.p1 - seg.p0) * u;
    } else amp = 0;
    if (!co) continue;
    const end = Math.min(N, s + 32);
    for (let i = s; i < end; i++) {
      env += (amp - env) * envA;
      if (env < 1e-4 && amp === 0) { continue; }
      const f = f0 * pm * (1 + vib * Math.sin(vibPh + 2 * Math.PI * vibF * i / SR) + 0.004 * (rnd() - 0.5));
      ph += f / SR; if (ph >= 1) ph -= 1;
      const src = (2 * ph - 1) * 0.7 + (rnd() * 2 - 1) * 0.25;
      let y = 0;
      for (let j = 0; j < 3; j++) {
        const c = co[j], z = st[j];
        const o = c[0] * src + c[2] * z[1] - c[3] * z[2] - c[4] * z[3];
        z[1] = z[0]; z[0] = src; z[3] = z[2]; z[2] = o; // z: x1,x2? (x1=z0,x2=z1,y1=z2,y2=z3)
        y += o * (j === 0 ? 1 : j === 1 ? 0.55 : 0.28);
      }
      y *= env;
      L[i] += y * gl; Rr[i] += y * gr;
    }
  }
}
// NOTE on the biquad state above: z[0]=x[n-1], z[1]=x[n-2], z[2]=y[n-1], z[3]=y[n-2]; b1 = 0 so x[n-1] is unused
// in the output and b2·x[n-2] = c[2]*z[1] is evaluated before the shift.

function talkPlan(D, shout) {
  const plan = []; let t = R(0, 2);
  while (t < D) {
    if (rnd() < shout) { // a shout
      const d = R(0.3, 1.1), v = pick(["a", "o", "e", "y"]), p = R(1.3, 1.65);
      plan.push({ t0: t, t1: t + d, v0: v, v1: rnd() < 0.4 ? pick(["a", "o", "e"]) : v, amp: R(0.7, 1), p0: p, p1: p * R(0.85, 1.1) });
      t += d + R(0.3, 2.5);
    } else { // a few words
      const words = 1 + Math.floor(rnd() * 4);
      for (let w = 0; w < words; w++) {
        const syl = 1 + Math.floor(rnd() * 3);
        for (let s = 0; s < syl; s++) {
          const d = R(0.08, 0.22), p = R(0.95, 1.15);
          plan.push({ t0: t, t1: t + d, v0: pick(Object.keys(VOW)), v1: pick(Object.keys(VOW)), amp: R(0.25, 0.6), p0: p, p1: p * R(0.9, 1.05) });
          t += d + R(0.01, 0.06);
        }
        t += R(0.05, 0.25);
      }
      t += R(0.4, 2.8);
    }
  }
  return plan;
}

function clap(L, Rr, at, gain, pan) {
  const n = Math.floor(0.03 * SR), f = R(900, 2200), c = bp(f, R(1.2, 2.5));
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const gl = Math.cos(pan * Math.PI / 2) * gain, gr = Math.sin(pan * Math.PI / 2) * gain;
  for (let i = 0; i < n && at + i < L.length; i++) {
    const x = (rnd() * 2 - 1) * Math.exp(-i / (0.006 * SR));
    const y = c[0] * x + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y;
    L[at + i] += y * gl; Rr[at + i] += y * gr;
  }
}
function clapper(L, Rr, t0, t1, rate, gain) {
  const pan = R(0.1, 0.9);
  for (let t = t0; t < t1; t += 1 / rate * R(0.85, 1.15)) clap(L, Rr, Math.floor(t * SR), gain * R(0.6, 1), pan);
}
function whistle(L, Rr, at, d, gain) { // a fan's finger whistle
  const f0 = R(1900, 3000), f1 = f0 * R(0.85, 1.25), n = Math.floor(d * SR), pan = R(0.1, 0.9);
  let ph = 0;
  for (let i = 0; i < n && at + i < L.length; i++) {
    const u = i / n, e = Math.min(1, u * 20, (1 - u) * 8);
    ph += (f0 + (f1 - f0) * u) / SR;
    const y = Math.sin(2 * Math.PI * ph) * e * gain * (0.85 + 0.15 * Math.sin(i / SR * 30));
    L[at + i] += y * Math.cos(pan * Math.PI / 2); Rr[at + i] += y * Math.sin(pan * Math.PI / 2);
  }
}

function post(L, Rr, wet = 0.38, lp = 2800) {
  // distance: high-pass 90 Hz + low-pass
  for (const ch of [L, Rr]) {
    let hp = 0, px = 0, l = 0;
    const ah = Math.exp(-2 * Math.PI * 90 / SR), al = 1 - Math.exp(-2 * Math.PI * lp / SR);
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i]; hp = ah * (hp + x - px); px = x;
      l += (hp - l) * al; ch[i] = l;
    }
  }
  // Freeverb (stereo spread 23 samples)
  const sc = SR / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], aps = [556, 441, 341, 225];
  const rev = (inp, spread) => {
    const out = new Float32Array(inp.length);
    for (const d0 of combs) {
      const d = Math.floor((d0 + spread) * sc * 1.6), buf = new Float32Array(d); let p = 0, f = 0;
      for (let i = 0; i < inp.length; i++) { const o = buf[p]; f = o * 0.7 + f * 0.3; buf[p] = inp[i] * 0.015 + f * 0.86; p = (p + 1) % d; out[i] += o; }
    }
    for (const d0 of aps) {
      const d = Math.floor((d0 + spread) * sc), buf = new Float32Array(d); let p = 0;
      for (let i = 0; i < out.length; i++) { const b = buf[p]; const x = out[i]; buf[p] = x + b * 0.5; out[i] = b - x; p = (p + 1) % d; }
    }
    return out;
  };
  const mono = new Float32Array(L.length); for (let i = 0; i < L.length; i++) mono[i] = (L[i] + Rr[i]) * 0.5;
  const wl = rev(mono, 0), wr = rev(mono, 23);
  for (let i = 0; i < L.length; i++) { L[i] = L[i] * (1 - wet) + wl[i] * wet; Rr[i] = Rr[i] * (1 - wet) + wr[i] * wet; }
}

function loopify(L, Rr, D, X) { // the X seconds past D fold back over the start: seamless loop of length D
  const n = Math.floor(D * SR), x = Math.floor(X * SR);
  const oL = L.slice(0, n), oR = Rr.slice(0, n);
  for (let i = 0; i < x; i++) { const a = i / x; oL[i] = L[i] * Math.sqrt(a) + L[n + i] * Math.sqrt(1 - a); oR[i] = Rr[i] * Math.sqrt(a) + Rr[n + i] * Math.sqrt(1 - a); }
  return [oL, oR];
}
function norm(L, Rr, mode, target) {
  let m = 0, s = 0;
  for (let i = 0; i < L.length; i++) { m = Math.max(m, Math.abs(L[i]), Math.abs(Rr[i])); s += L[i] * L[i] + Rr[i] * Rr[i]; }
  const rms = Math.sqrt(s / (2 * L.length));
  let g = mode === "rms" ? target / rms : target / m;
  if (m * g > 0.97) g = 0.97 / m;
  for (let i = 0; i < L.length; i++) { L[i] *= g; Rr[i] *= g; }
}
function wav(file, L, Rr) {
  const n = L.length, b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, Rr[i])) * 32767), 46 + i * 4); }
  fs.writeFileSync(file, b);
  console.log(path.basename(file), (n / SR).toFixed(1) + "s", (b.length / 1e6).toFixed(1) + "MB");
}
const people = (n, fn) => { for (let k = 0; k < n; k++) { const female = rnd() < 0.3; fn(female ? R(175, 250) : R(95, 150), female, R(0.05, 0.95), R(0.4, 1)); } };

function bed(D, voices, shout, claps, whistles) {
  const X = 2.5, N = Math.floor((D + X) * SR), L = new Float32Array(N), Rr = new Float32Array(N);
  people(voices, (f0, fe, pan, g) => voice(L, Rr, N, f0, fe, talkPlan(D + X, shout), pan, g));
  for (let k = 0; k < claps; k++) { const t = R(0, D + X - 2); clapper(L, Rr, t, t + R(0.5, 2.5), R(2.5, 4.5), 0.25); }
  for (let k = 0; k < whistles; k++) whistle(L, Rr, Math.floor(R(0, D + X - 1) * SR), R(0.3, 0.9), 0.05);
  post(L, Rr);
  return loopify(L, Rr, D, X);
}

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

// 1. the murmur under the whole match
{ const [L, Rr] = bed(36, 260, 0.06, 10, 4); norm(L, Rr, "rms", 0.12); wav(path.join(out, "CrowdBed1.wav"), L, Rr); }
// 2. an attack is on: louder, more shouting, clapping and whistles
{ const [L, Rr] = bed(24, 300, 0.45, 40, 14); norm(L, Rr, "rms", 0.16); wav(path.join(out, "CrowdExcite1.wav"), L, Rr); }
// 3. goal: the roar, then cheering and applause
{
  const D = 8, N = D * SR, L = new Float32Array(N), Rr = new Float32Array(N);
  people(340, (f0, fe, pan, g) => {
    const t0 = R(0.05, 0.4), d = R(1.8, 3.4), v = pick(["a", "o", "e"]), p = R(1.45, 1.85);
    const plan = [{ t0, t1: t0 + d, v0: v, v1: pick(["a", "o"]), amp: 1, p0: p, p1: p * R(0.8, 0.95) }];
    let t = t0 + d + R(0.1, 0.6);
    while (t < D - 0.5) { const dd = R(0.25, 0.8), pp = R(1.3, 1.6); plan.push({ t0: t, t1: t + dd, v0: pick(["a", "o", "e", "y"]), amp: Math.max(0.15, 1 - t / D) * R(0.5, 0.9), p0: pp, p1: pp * 0.9 }); t += dd + R(0.15, 1.2); }
    voice(L, Rr, N, f0, fe, plan, pan, g, 0.02);
  });
  for (let k = 0; k < 90; k++) { const t = R(1.5, 3.5); clapper(L, Rr, t, Math.min(D, t + R(2.5, 4.5)), R(3, 5), 0.35); }
  for (let k = 0; k < 25; k++) whistle(L, Rr, Math.floor(R(0.3, 5) * SR), R(0.4, 1.2), 0.07);
  post(L, Rr, 0.42);
  for (let i = 0; i < N; i++) { const u = i / N, f = u > 0.75 ? (1 - u) / 0.25 : 1; L[i] *= f; Rr[i] *= f; }
  norm(L, Rr, "peak", 0.92); wav(path.join(out, "CrowdGoal1.wav"), L, Rr);
}
// 4. "оооу" — a chance goes begging / a save
{
  const D = 3.2, N = Math.floor(D * SR), L = new Float32Array(N), Rr = new Float32Array(N);
  people(300, (f0, fe, pan, g) => {
    const t0 = R(0, 0.25), d = R(1.3, 2.0), p = R(1.15, 1.35);
    voice(L, Rr, N, f0, fe, [{ t0, t1: t0 + d * 0.35, v0: "u", v1: "o", amp: 0.9, p0: p, p1: p * 1.22 }, { t0: t0 + d * 0.35, t1: t0 + d, v0: "o", v1: "u", amp: 0.55, p0: p * 1.22, p1: p * 0.85 }], pan, g, 0.012);
  });
  for (let k = 0; k < 20; k++) { const t = R(1.4, 2.2); clapper(L, Rr, t, t + R(0.6, 1.2), R(3, 5), 0.2); }
  post(L, Rr, 0.42);
  for (let i = 0; i < N; i++) { const u = i / N, f = u > 0.8 ? (1 - u) / 0.2 : 1; L[i] *= f; Rr[i] *= f; }
  norm(L, Rr, "peak", 0.85); wav(path.join(out, "CrowdOoh1.wav"), L, Rr);
}
// 5. a terrace chant: clap clap, "о-ле, о-ле-о-ле" sung by the end behind the goal
{
  const BPM = 124, b = 60 / BPM, D = 16 * b, N = Math.floor((D + 1.5) * SR), L = new Float32Array(N), Rr = new Float32Array(N);
  const song = [[0, 0.9, "o", 0], [1, 1.8, "e", -2], [4, 0.42, "o", 0], [4.5, 0.42, "e", -2], [5, 0.42, "o", 0], [5.5, 1.6, "e", -4]];
  people(220, (f0, fe, pan, g) => {
    const base = (fe ? 2 : 1) * 155 * R(0.97, 1.03), plan = [];
    for (const cyc of [0, 8]) for (const [bt, d, v, sem] of song) {
      const t0 = (cyc + bt) * b + R(-0.04, 0.05), m = Math.pow(2, sem / 12);
      plan.push({ t0, t1: t0 + d * b * 0.95, v0: v, amp: R(0.7, 1), p0: m, p1: m });
    }
    voice(L, Rr, N, base, false, plan, pan, g, 0.01);
  });
  for (let k = 0; k < 80; k++) { const pan = R(0.1, 0.9); for (const cyc of [0, 8]) for (const bt of [2.5, 3, 6.75, 7.25, 7.75]) clap(L, Rr, Math.floor(((cyc + bt) * b + R(-0.02, 0.02)) * SR), 0.3, pan); }
  post(L, Rr, 0.45);
  for (let i = 0; i < N; i++) { const u = i / N, f = Math.min(1, u * 12, (1 - u) * 8); L[i] *= f; Rr[i] *= f; }
  norm(L, Rr, "peak", 0.85); wav(path.join(out, "CrowdChant1.wav"), L, Rr);
}
