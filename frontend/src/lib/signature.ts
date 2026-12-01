// A handwritten-looking signature for a name: the first name's initial as a
// big looped capital with a dot, then the surname — a looped capital and a
// joined cursive run (tall loops for letters with ascenders, loops below the
// line for descenders, small arches for the rest), rising slightly like a
// real autograph, and an underline flourish. Deterministic per name.

const ASC = new Set("бвдйфbdfhklt".split(""));
const DESC = new Set("дзруфцщgjpqyz".split(""));

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

const f = (n: number) => Math.round(n * 10) / 10;

export interface Signature {
  /** Strokes in writing order (each drawn as its own path). */
  strokes: string[];
  width: number;
  height: number;
}

function capital(x: number, y: number, size: number, j: number): string {
  // A tall loop: up from the line, over the top, down through itself, out to the right.
  return `M${f(x)},${f(y + 3)} C${f(x + 1)},${f(y - size * 0.9)} ${f(x + size * 0.75)},${f(y - size * 1.15 - j)} ${f(x + size * 0.5)},${f(y - size * 0.35)}`
    + ` C${f(x + size * 0.35)},${f(y + 3)} ${f(x - 2)},${f(y + 1)} ${f(x + size * 0.95)},${f(y - size * 0.3)}`;
}

export function signature(name: string): Signature {
  const words = name.replace(/[«»"()]/g, "").split(/\s+/).filter(Boolean);
  const rnd = hash(name);
  const first = words.length > 1 ? words[0] : "";
  const last = words[words.length - 1] ?? "X";
  const strokes: string[] = [];
  let x = 6;
  let y = 44;
  const rise = 0.35 + ((rnd >> 3) % 4) * 0.08;  // the slant up
  if (first) {
    strokes.push(capital(x, y, 30, (rnd % 5) - 2));
    x += 26;
    strokes.push(`M${f(x)},${f(y - 2)} a1.6,1.6 0 1,0 0.2,0`);
    x += 7;
    y -= 2;
  }
  const startX = x;
  // The surname: its capital, then one joined stroke for the rest.
  strokes.push(capital(x, y, 34, ((rnd >> 5) % 5) - 2));
  x += 26;
  let run = `M${f(x)},${f(y - 9)}`;
  const letters = [...last.slice(1).toLowerCase()].slice(0, 9);
  letters.forEach((ch, i) => {
    const w = 6.5 + ((rnd >> (i % 16)) % 3);
    const yy = y - i * rise;
    if (ASC.has(ch)) {
      run += ` C${f(x + 1)},${f(yy - 26)} ${f(x + 7)},${f(yy - 26)} ${f(x + 4)},${f(yy)} S${f(x + w)},${f(yy - 6)} ${f(x + w + 1)},${f(yy - 7)}`;
    } else if (DESC.has(ch)) {
      run += ` C${f(x + 3)},${f(yy - 10)} ${f(x + 5)},${f(yy + 18)} ${f(x + 2)},${f(yy + 16)} S${f(x + w)},${f(yy - 4)} ${f(x + w + 1)},${f(yy - 8)}`;
    } else {
      const h = 8 + ((rnd >> (i + 2)) % 4);
      run += ` C${f(x + 1)},${f(yy - h)} ${f(x + w - 1)},${f(yy - h)} ${f(x + w)},${f(yy - 1)}`;
    }
    x += w + 1;
  });
  // A trailing tail.
  run += ` q4,-3 8,-9`;
  strokes.push(run);
  x += 8;
  // The underline: a quick swoosh back under the whole name, ending in a hook.
  const end = x + 4;
  const uy = 52 - letters.length * rise * 0.6;
  strokes.push(`M${f(startX - 8)},${f(uy + 4)} C${f(startX + 20)},${f(uy - 2)} ${f(end - 20)},${f(uy - 4)} ${f(end)},${f(uy - 8)} q-6,2 -10,7`);
  return { strokes, width: Math.ceil(end + 8), height: 64 };
}
