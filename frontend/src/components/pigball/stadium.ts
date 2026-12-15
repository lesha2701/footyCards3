/** The grounds of «Хрюкбол», four to pick from: a beach by the sea, a meadow
 * under the mountains, a snowfield, a small stadium with a crowd. All share
 * the pitch (mown grass, white lines), the low boards the ball comes off and
 * the small goals with nets; around them each has its own ground, boards,
 * scenery and light. The camera looks steeply down from the near touchline,
 * so only a band behind the far boards and the ends shows: the scenery rises
 * right behind them. All static but the nets, the boards, the sea, the snow
 * and the crowd. */
import * as THREE from "three";

import { NET_TILE, netTexture } from "@/components/freeKick3d/textures";
import { makeSimField } from "./simField";
import { BOX_D, BOX_HALF, GOAL_H, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH } from "@/lib/pigball/core";

/** Where the sun is (a direction): the shadows on the ground fall from it. */
export const SUN = new THREE.Vector3(-0.42, 1, 0.34);

export type Arena = "beach" | "mountains" | "snow" | "stadium" | "field";

/** The choice on the intro screen: a name, a badge, the button, the loading line and the backdrop. */
export const ARENAS: { id: Arena; name: string; icon: string; go: string; out: string; bg: string }[] = [
  { id: "beach", name: "Пляж", icon: "🏖️", go: "На пляж!", out: "Поросята выходят на песок…", bg: "linear-gradient(180deg, #7fd3f0 0%, #bfeaf7 45%, #f6dca6 46%, #e9c58a 100%)" },
  { id: "mountains", name: "Горы", icon: "🏔️", go: "В горы!", out: "Поросята поднимаются в горы…", bg: "linear-gradient(180deg, #8cc4ee 0%, #d7ecfa 38%, #9fb8a8 39%, #5f8f4a 62%, #4b7a3a 100%)" },
  { id: "snow", name: "Снег", icon: "❄️", go: "На снег!", out: "Поросята надевают шарфы…", bg: "linear-gradient(180deg, #a9c3dc 0%, #e4eef8 44%, #f7fbff 45%, #dde7f3 100%)" },
  { id: "stadium", name: "Стадион", icon: "🏟️", go: "На стадион!", out: "Трибуны заполняются…", bg: "linear-gradient(180deg, #1d3557 0%, #3d5a80 40%, #2f6b3a 41%, #23552d 100%)" },
  // The asset's training ground (`simField.ts`): on the dev stand only, its files aren't shipped.
  ...(import.meta.env.DEV ? [{ id: "field" as const, name: "Поле", icon: "⚽", go: "На поле!", out: "Поросята выходят на тренировочное поле…", bg: "linear-gradient(180deg, #9cc8e8 0%, #d9ecf7 42%, #4f8f3a 43%, #3c7a2c 100%)" }] : []),
];

const ARENA_KEY = "pigball.arena";
export const savedArena = (): Arena => {
  try {
    const q = new URLSearchParams(location.search).get("arena");
    if (q && ARENAS.some((a) => a.id === q)) return q as Arena;
    const v = localStorage.getItem(ARENA_KEY);
    return ARENAS.some((a) => a.id === v) ? (v as Arena) : "beach";
  } catch { return "beach"; }
};
export const saveArena = (a: Arena) => {
  try { localStorage.setItem(ARENA_KEY, a); } catch { /* the choice just isn't remembered */ }
};

/** The light of each ground: the sky and ground halves of the ambient, the sun, the exposure. */
export type Light = { sky: string; ground: string; hemi: number; sun: string; sunI: number; exposure: number };
const LIGHT: Record<Arena, Light> = {
  beach: { sky: "#eaf4ff", ground: "#6f8f55", hemi: 1.5, sun: "#fff2dc", sunI: 2.5, exposure: 1.02 },
  mountains: { sky: "#e4efff", ground: "#5e7a48", hemi: 1.45, sun: "#fff6e8", sunI: 2.6, exposure: 1 },
  snow: { sky: "#eef4ff", ground: "#c9d4e4", hemi: 1.55, sun: "#f3f6ff", sunI: 2.2, exposure: 0.94 },
  stadium: { sky: "#e2e9ff", ground: "#4f6a4c", hemi: 1.35, sun: "#ffffff", sunI: 2.8, exposure: 1.04 },
  field: { sky: "#e6f0ff", ground: "#5a7a4a", hemi: 1.4, sun: "#fff8ec", sunI: 2.6, exposure: 1 },
};

/** Where the sand meets the water (z), beyond the far boards. */
const SHORE = -HALF_W - 13;
/** The boards: height, thickness, length of a panel. */
const BH = 0.8, BT = 0.14, PIECE = 3;

type Own = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T) => T;

/* ------------------------------------------------------------------ helpers */

const hash2 = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function vnoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
/** A seeded random: the scenery stands in the same places every match. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ground's height: flat round the pitch, a slope rising behind the far
 * boards and beyond the ends (the hills), nothing on the near side. */
function hillHeight(x: number, z: number) {
  const far = -z - (HALF_W + 3.5);
  const end = Math.abs(x) - (HALF_L + 5.5);
  const a = far > 0 ? Math.pow(far, 1.45) * 0.4 : 0;
  const b = end > 0 ? Math.pow(end, 1.35) * 0.32 : 0;
  const h = Math.sqrt(a * a + b * b);
  if (h <= 0) return 0;
  const n = (vnoise(x * 0.07, z * 0.07) - 0.5) * 2 + (vnoise(x * 0.23, z * 0.23) - 0.5) * 0.6;
  return Math.max(0, h + n * Math.min(1, h / 4) * (1.5 + h * 0.18));
}

/** Pieces in their own colours, made one flat-shaded mesh (for instancing). */
function mergeColoured(parts: [THREE.BufferGeometry, string | number][]) {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  for (const [g0, colour] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.getAttribute("position");
    if (typeof colour === "number") c.setScalar(colour); else c.set(colour);
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); col.push(c.r, c.g, c.b); }
    if (g !== g0) g.dispose();
    g0.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function skyTexture(stops: [number, string][]) {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [at, colour] of stops) g.addColorStop(at, colour);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const SKY: Record<Arena, [number, string][]> = {
  beach: [[0, "#3d7fd1"], [0.3, "#7fb3ea"], [0.47, "#cfe2f3"], [0.5, "#f1ece0"], [0.53, "#9aa79a"], [1, "#56604f"]],
  mountains: [[0, "#2f6fc4"], [0.32, "#79b0e8"], [0.48, "#d8e9f7"], [0.5, "#e9f0f2"], [0.53, "#7d8f7a"], [1, "#4a5a44"]],
  snow: [[0, "#8fa9c6"], [0.35, "#c3d4e6"], [0.49, "#eef3f9"], [0.5, "#f6f9fd"], [1, "#dfe7f1"]],
  // No pale band at the horizon: the stands close it, and the bit of sky over the roof stays blue.
  stadium: [[0, "#2d64b8"], [0.32, "#5f98d8"], [0.48, "#87aedb"], [0.5, "#3a4048"], [1, "#2a2e33"]],
  // No ground below the horizon here: wherever the asset's trees leave a gap it is sky, light down to the haze.
  field: [[0, "#3f86d8"], [0.3, "#86bdee"], [0.46, "#d4e8f7"], [0.5, "#e6f1fa"], [0.56, "#d4e8f7"], [1, "#b4d2ee"]],
};

/* -------------------------------------------------------------------- goals */

function netSheet(w: number, h: number, nx: number, ny: number, place: (u: number, v: number, out: THREE.Vector3) => void) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      place(i / nx, j / ny, p);
      pos.push(p.x, p.y, p.z);
      uv.push(((i / nx) * w) / NET_TILE.w, ((j / ny) * h) / NET_TILE.h);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  }
  return { pos, uv, index };
}

const POST = 0.07;

type Net = { uniform: { value: THREE.Vector4 }; force: number; vel: number; y: number; z: number };

/** Posts in bands of the team's colour (white on the stadium's proper goals). They stand where
 * the engine has them (`POST_R` round centres at x = ±HALF_L, z = ±GOAL_HALF): on the goal line,
 * just inside the ends of the boards. */
function goal(side: 1 | -1, group: THREE.Group, tex: THREE.Texture, own: Own, arena: Arena): Net {
  const g = new THREE.Group();
  g.position.x = side * HALF_L;
  if (side < 0) g.rotation.y = Math.PI;
  const white = own(new THREE.MeshLambertMaterial({ color: "#ffffff" }));
  const band = arena === "stadium" ? white : own(new THREE.MeshLambertMaterial({ color: side > 0 ? "#ff4f7b" : "#1fb6d6" }));
  const tube = (len: number) => own(new THREE.CylinderGeometry(POST, POST, len, 10));
  for (const z of [-1, 1]) {
    const bands = 5;
    for (let k = 0; k < bands; k++) {
      const seg = (GOAL_H + POST) / bands;
      const m = new THREE.Mesh(tube(seg), k % 2 ? white : band);
      m.position.set(0, seg * (k + 0.5), z * GOAL_HALF);
      g.add(m);
    }
  }
  // The bar from post centre to post centre, the corners rounded off by a ball joint: no pipe end
  // sticking out past the posts.
  const bar = new THREE.Mesh(tube(GOAL_HALF * 2), band);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0, GOAL_H + POST, 0);
  g.add(bar);
  const joint = own(new THREE.SphereGeometry(POST, 12, 8));
  for (const z of [-1, 1]) {
    const j = new THREE.Mesh(joint, white);
    j.position.set(0, GOAL_H + POST, z * GOAL_HALF);
    g.add(j);
  }
  // The frame the net hangs on, as on a real goal: thin tubes along the grass at the sides and
  // the back, the slanting back stanchions and the top bars from the crossbar's corners to them.
  const frameMat = own(new THREE.MeshLambertMaterial({ color: "#dfe3e8" }));
  const thin = POST * 0.45;
  const rodGeo = own(new THREE.CylinderGeometry(thin, thin, 1, 8));
  const knotGeo = own(new THREE.SphereGeometry(thin, 8, 6));
  const up = new THREE.Vector3(0, 1, 0);
  const rod = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), d = b.clone().sub(a);
    const m = new THREE.Mesh(rodGeo, frameMat);
    m.scale.y = d.length();
    m.quaternion.setFromUnitVectors(up, d.normalize());
    m.position.copy(a).add(b).multiplyScalar(0.5);
    g.add(m);
    for (const k of [a, b]) { const n = new THREE.Mesh(knotGeo, frameMat); n.position.copy(k); g.add(n); }
  };
  const backTop = NET_DEPTH - 0.5, low = thin;
  for (const z of [-1, 1]) {
    const zz = z * GOAL_HALF;
    rod(POST, low, zz, NET_DEPTH, low, zz);
    rod(NET_DEPTH, low, zz, backTop, GOAL_H, zz);
    rod(POST * 0.6, GOAL_H + POST * 0.4, zz, backTop, GOAL_H, zz);
  }
  rod(NET_DEPTH, low, -GOAL_HALF, NET_DEPTH, low, GOAL_HALF);
  rod(backTop, GOAL_H, -GOAL_HALF, backTop, GOAL_H, GOAL_HALF);
  // A little snow on the bar.
  if (arena === "snow") {
    // Along the bar (z), squashed flat and sitting on top of it.
    const cap = new THREE.Mesh(own(new THREE.CylinderGeometry(POST * 1.2, POST * 1.2, GOAL_HALF * 2, 10)), own(new THREE.MeshLambertMaterial({ color: "#f7fbff" })));
    cap.rotation.x = Math.PI / 2;
    cap.scale.set(1, 1, 0.6);
    cap.position.set(0, GOAL_H + POST * 1.55, 0);
    g.add(cap);
  }
  const hw = GOAL_HALF;
  const backProfile = (v: number) => ({ x: NET_DEPTH - v * 0.5, y: v * GOAL_H });
  const sheets = [
    netSheet(hw * 2, GOAL_H, 14, 8, (u, v, o) => { const { x, y } = backProfile(v); o.set(x, y, (u * 2 - 1) * hw); }),
    netSheet(NET_DEPTH, hw * 2, 3, 10, (u, v, o) => o.set(POST + (1 - u) * (NET_DEPTH - 0.5 - POST), GOAL_H, (v * 2 - 1) * hw)),
    ...[-1, 1].map((z) => netSheet(NET_DEPTH, GOAL_H, 6, 6, (u, v, o) => {
      const top = backProfile(v).x;
      o.set(POST + u * (top - POST), v * GOAL_H, z * hw);
    })),
  ];
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (const s of sheets) {
    const base = pos.length / 3;
    pos.push(...s.pos);
    uv.push(...s.uv);
    index.push(...s.index.map((i) => i + base));
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  const uniform = { value: new THREE.Vector4(0, 1, 0, 0) };
  const mat = own(new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.95, toneMapped: false }));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNet = uniform;
    sh.vertexShader = (`uniform vec4 uNet;\n` + sh.vertexShader).replace(
      "#include <begin_vertex>",
      `vec3 transformed = position;
       float nd = distance(position.yz, uNet.xy);
       float nk = exp(-nd * nd * 0.9) * smoothstep(0.1, 1., position.x);
       transformed.x += uNet.z * nk;
       transformed.y += uNet.w * nk;`,
    );
  };
  mat.customProgramCacheKey = () => "pigball-net";
  const net = new THREE.Mesh(geo, mat);
  net.frustumCulled = false;
  net.renderOrder = 2;
  g.add(net);
  group.add(g);
  return { uniform, force: 0, vel: 0, y: 1, z: 0 };
}

/* ------------------------------------------------------------------- ground */

const f3 = (v: number) => v.toFixed(3);

/** What lies round the pitch, in GLSL: sets `vec3 c` from the world point `w`,
 * the height `h`, the steepness `st`, noises `n1` (broad) … `n3` (fine) and `uTime`. */
const SURROUND: Record<Arena, string> = {
  beach: `
    float ripple = sin(w.x * 2.1 + pbNoise(w * .5) * 4.) * .5 + .5;
    float grain = n3 * .5 + n2 * .35 + n1 * .5;
    c = mix(vec3(.80, .64, .42), vec3(.88, .74, .52), grain * .7) * (.92 + ripple * .06);
    // Wet sand, then the sea.
    float shore = ${f3(SHORE)} + sin(w.x * .21 + uTime * .6) * .6 + sin(w.x * .05 - uTime * .3) * 1.2;
    float wet = smoothstep(shore + 4., shore, w.y);
    c = mix(c, vec3(.70, .58, .40), wet * .8);
    float sea = smoothstep(shore + .3, shore - .3, w.y);
    float far = clamp((shore - w.y) / 140., 0., 1.);
    vec3 water = mix(vec3(.18, .74, .78), vec3(.05, .36, .62), pow(far, .45));
    float glint = pbNoise(vec2(w.x * .35 + uTime * .4, w.y * 1.2 - uTime * .25));
    water += vec3(.5) * smoothstep(.78, .95, glint) * (1. - far);
    float foam = smoothstep(.6, 0., abs(w.y - shore - .1)) * (.6 + .4 * sin(w.x * 1.3 + uTime * 2.));
    c = mix(c, water, sea);
    c = mix(c, vec3(1.), clamp(foam, 0., 1.) * .8);`,
  mountains: `
    vec3 meadow = mix(vec3(.13, .33, .09), vec3(.27, .44, .12), n1) * (.82 + n2 * .22 + n3 * .07);
    // Flowers in the grass: white, yellow, violet.
    vec2 fc = floor(w * 2.2);
    float fh = pbHash(fc);
    vec2 fp = fract(w * 2.2) - .5 - (vec2(pbHash(fc + 3.1), pbHash(fc + 7.7)) - .5) * .6;
    float fl = step(.87, fh) * (1. - smoothstep(.06, .1, length(fp)));
    vec3 flc = fh > .975 ? vec3(.97, .97, 1.) : fh > .92 ? vec3(1., .82, .18) : vec3(.72, .42, .92);
    meadow = mix(meadow, flc, fl * (1. - smoothstep(5., 9., h)));
    float rock = smoothstep(.34, .52, st + (n2 - .5) * .3);
    vec3 stone = mix(vec3(.40, .38, .36), vec3(.60, .58, .55), n3) * (.82 + n1 * .3);
    c = mix(meadow, stone, rock);
    c = mix(c, vec3(.93, .95, 1.), smoothstep(10., 12.5, h + (n1 - .5) * 6.) * (1. - rock * .4));
    // A gravel path round the boards.
    vec2 q = abs(w) - vec2(${f3(HALF_L)}, ${f3(HALF_W)});
    float out_ = length(max(q, 0.));
    c = mix(c, vec3(.55, .50, .42) * (.84 + n3 * .3), 1. - smoothstep(1.1, 1.5, out_));`,
  snow: `
    c = mix(vec3(.84, .88, .96), vec3(.97, .98, 1.), n1) * (.93 + n2 * .07);
    c += step(.988, pbHash(floor(w * 16.))) * .3;
    float rock = smoothstep(.48, .62, st + (n2 - .5) * .3);
    c = mix(c, vec3(.33, .36, .43) * (.85 + n3 * .3), rock * .85);
    // Trodden snow along the boards.
    vec2 q = abs(w) - vec2(${f3(HALF_L)}, ${f3(HALF_W)});
    float out_ = length(max(q, 0.));
    c = mix(c, vec3(.76, .80, .89) * (.9 + n3 * .15), (1. - smoothstep(1., 1.6, out_)) * .8);`,
  stadium: `
    vec2 q = abs(w) - vec2(${f3(HALF_L)}, ${f3(HALF_W)});
    float out_ = length(max(q, 0.));
    vec3 turf = mix(vec3(.10, .34, .12), vec3(.12, .39, .14), step(.5, fract(w.x / 4.))) * (.92 + n2 * .08);
    vec2 jd = (.5 - abs(fract(w / 3.) - .5)) * 3.;
    float joint = 1. - smoothstep(.03, .06, min(jd.x, jd.y));
    vec3 conc = vec3(.56, .57, .59) * (.88 + n3 * .12 + n1 * .08) * (1. - joint * .25);
    c = mix(turf, conc, smoothstep(5.5, 6., out_));`,
  field: "",
};

/** The pitch's two stripes: mown grass, raked sand on the beach. */
const GRASS: Record<Arena, [string, string]> = {
  beach: ["vec3(.74, .58, .37)", "vec3(.77, .61, .40)"],
  mountains: ["vec3(.09, .36, .08)", "vec3(.12, .43, .10)"],
  snow: ["vec3(.21, .48, .21)", "vec3(.26, .55, .25)"],
  stadium: ["vec3(.17, .50, .19)", "vec3(.23, .61, .25)"],
  field: ["vec3(.17, .50, .19)", "vec3(.23, .61, .25)"],
};

/** The ground: the surround of the arena, the striped pitch inside the boards, the lines. */
function groundMaterial(arena: Arena) {
  const mat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  const time = { value: 0 };
  const [ga, gb] = GRASS[arena];
  const frost = arena === "snow"
    ? `float edge = max(smoothstep(${f3(HALF_W - 3.5)}, ${f3(HALF_W)}, abs(w.y)), smoothstep(${f3(HALF_L - 4)}, ${f3(HALF_L)}, abs(w.x)));
       float fr = smoothstep(.45, .8, pbNoise(w * .35) * .7 + edge * .55 + n3 * .15);
       grass = mix(grass * vec3(.95, 1., 1.06), vec3(.90, .93, .98), fr * .85);`
    : "";
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = ("attribute float steep;\nvarying highp vec2 vPbWorld;\nvarying float vPbH;\nvarying float vPbSteep;\n" + sh.vertexShader).replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvPbWorld = position.xz; vPbH = position.y; vPbSteep = steep;",
    );
    sh.fragmentShader = (`varying highp vec2 vPbWorld;
varying float vPbH;
varying float vPbSteep;
uniform float uTime;
float pbHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pbNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(pbHash(i), pbHash(i + vec2(1, 0)), u.x), mix(pbHash(i + vec2(0, 1)), pbHash(i + vec2(1, 1)), u.x), u.y);
}
float pbBox(vec2 p, vec2 c, vec2 h) {
  vec2 q = abs(p - c) - h;
  return abs(length(max(q, 0.)) + min(max(q.x, q.y), 0.));
}
float pbLines(vec2 w) {
  vec2 a = abs(w);
  // The goal lines run right through the goal mouths (the box ends on them),
  // the touchlines a little in from the boards.
  float d = pbBox(a, vec2(0.), vec2(${f3(HALF_L - 0.03)}, ${f3(HALF_W - 0.6)}));
  d = min(d, a.y < ${f3(HALF_W - 0.6)} ? a.x : 1e3);
  d = min(d, abs(length(a) - 3.));
  d = min(d, pbBox(a, vec2(${f3(HALF_L - 0.03 - BOX_D / 2)}, 0.), vec2(${f3(BOX_D / 2)}, ${f3(BOX_HALF)})));
  return d;
}
` + sh.fragmentShader).replace(
      "#include <map_fragment>",
      `vec2 w = vPbWorld;
       float h = vPbH, st = vPbSteep;
       float n1 = pbNoise(w * .15), n2 = pbNoise(w * 1.7), n3 = pbNoise(w * 6.);
       vec3 c = vec3(0.);
       ${SURROUND[arena]}
       // Inside the boards: a mown grass pitch, in stripes.
       float inside = step(abs(w.x), ${f3(HALF_L)} + .05) * step(abs(w.y), ${f3(HALF_W)} + .05);
       float stripe = step(.5, fract(w.x / 4.));
       vec3 grass = mix(${ga}, ${gb}, stripe) * (.92 + pbNoise(w * 3.) * .1 + pbNoise(w * .4) * .06);
       ${frost}
       ${arena === "beach" ? "grass *= .94 + (sin(w.x * 2.1 + pbNoise(w * .5) * 4.) * .5 + .5) * .05 + pbNoise(w * 9.) * .05;" : ""}
       c = mix(c, grass, inside);
       float d = pbLines(w);
       float aa = max(fwidth(d), .002);
       float line = 1. - smoothstep(.055 - aa, .055 + aa, d);
       c = mix(c, ${arena === "beach" ? "vec3(.10, .32, .78)" : "vec3(.96)"}, line * .95 * inside);
       diffuseColor.rgb = c;`,
    );
  };
  mat.customProgramCacheKey = () => `pigball-ground-${arena}`;
  return { mat, time };
}

function groundGeometry(arena: Arena) {
  const hills = arena === "mountains" || arena === "snow";
  // Hills: 2 m cells from the near side to far up the slope; flat grounds: one quad.
  const geo = hills ? new THREE.PlaneGeometry(280, 190, 140, 95) : new THREE.PlaneGeometry(700, 500, 1, 1);
  geo.rotateX(-Math.PI / 2);
  if (hills) geo.translate(0, 0, -35);
  const p = geo.getAttribute("position");
  if (hills) for (let i = 0; i < p.count; i++) p.setY(i, hillHeight(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const n = geo.getAttribute("normal");
  const steep = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) steep[i] = 1 - n.getY(i);
  geo.setAttribute("steep", new THREE.BufferAttribute(steep, 1));
  return geo;
}

/* ------------------------------------------------------------------ scenery */

/** A fir: a trunk and three tiers, in snow if it snows. ~5 m tall. */
function pineGeometry(snowy: boolean) {
  const parts: [THREE.BufferGeometry, string][] = [[new THREE.CylinderGeometry(0.13, 0.2, 1.3, 6).translate(0, 0.65, 0), "#5b3d24"]];
  const tiers: [number, number, number, string][] = [[1.6, 2.2, 1.0, "#21492a"], [1.25, 1.9, 2.15, "#285532"], [0.85, 1.6, 3.25, "#2f6139"]];
  for (const [r, h, y, c] of tiers) {
    parts.push([new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0), c]);
    if (snowy) parts.push([new THREE.ConeGeometry(r * 0.66, h * 0.6, 7).scale(1.04, 1, 1.04).translate(0, y + h * 0.4 + (h * 0.6) / 2 + 0.02, 0), "#f4f8ff"]);
  }
  return mergeColoured(parts);
}

function instanced(group: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, at: { x: number; y: number; z: number; s: number; r: number; sy?: number }[]) {
  const mesh = new THREE.InstancedMesh(geo, mat, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  at.forEach((a, i) => {
    q.setFromAxisAngle(up, a.r);
    m.compose(v.set(a.x, a.y, a.z), q, sc.set(a.s, a.s * (a.sy ?? 1), a.s));
    mesh.setMatrixAt(i, m);
  });
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

/** Firs on the slopes behind the far boards and beyond the ends, under the tree line. */
function forest(group: THREE.Group, own: Own, snowy: boolean, clear: [number, number][] = []) {
  const r = rng(snowy ? 77 : 41);
  const at: { x: number; y: number; z: number; s: number; r: number }[] = [];
  for (let tries = 0; at.length < 260 && tries < 4000; tries++) {
    const x = (r() * 2 - 1) * 70;
    const z = -HALF_W - 3 - r() * 45 + (Math.abs(x) > HALF_L + 6 ? r() * 40 : 0);
    const far = -z - (HALF_W + 3.5), end = Math.abs(x) - (HALF_L + 5.5);
    if (far < 1.8 && end < 0.8) continue;
    if (clear.some(([cx, cz]) => (x - cx) ** 2 + (z - cz) ** 2 < 36)) continue;
    // The near side and the near corners: behind the camera.
    if (z > HALF_W + 2) continue;
    const y = hillHeight(x, z);
    if (y > (snowy ? 16 : 10) + r() * 3) continue;
    // Clumps: thinner where the noise is low.
    if (vnoise(x * 0.12, z * 0.12) < 0.35 && r() < 0.7) continue;
    at.push({ x, y: y - 0.2, z, s: (0.6 + r() * 0.6) * (far < 6 && end < 2 ? 0.8 : 1), r: r() * 6.28 });
  }
  const geo = own(pineGeometry(snowy));
  instanced(group, geo, own(new THREE.MeshLambertMaterial({ vertexColors: true })), at);
}

/** Boulders on the slopes. */
function rocks(group: THREE.Group, own: Own, colour: string, n: number, seed: number) {
  const r = rng(seed);
  const at: { x: number; y: number; z: number; s: number; r: number; sy: number }[] = [];
  while (at.length < n) {
    const x = (r() * 2 - 1) * 60;
    const z = -HALF_W - 2.5 - r() * 30 + (Math.abs(x) > HALF_L + 6 ? r() * 34 : 0);
    if (z > HALF_W + 2 || (-z - HALF_W < 2.2 && Math.abs(x) < HALF_L + 6)) continue;
    at.push({ x, y: hillHeight(x, z) - 0.15, z, s: 0.35 + r() * 1.1, r: r() * 6.28, sy: 0.55 + r() * 0.3 });
  }
  const geo = own(new THREE.DodecahedronGeometry(1, 0).toNonIndexed());
  geo.computeVertexNormals();
  instanced(group, geo, own(new THREE.MeshLambertMaterial({ color: colour, flatShading: true })), at);
}

/** A wooden chalet on the slope (on a stone footing, the slope runs under it). */
function chalet(group: THREE.Group, own: Own, x: number, z: number, yaw: number, roofColour: string) {
  const g = new THREE.Group();
  const y = hillHeight(x, z + 2.2);
  const stone = own(new THREE.MeshLambertMaterial({ color: "#8d8a84" }));
  const wood = own(new THREE.MeshLambertMaterial({ color: "#8a5a32" }));
  const dark = own(new THREE.MeshLambertMaterial({ color: "#5a3a22" }));
  const roof = own(new THREE.MeshLambertMaterial({ color: roofColour, side: THREE.DoubleSide }));
  const glass = own(new THREE.MeshLambertMaterial({ color: "#ffe9a8", emissive: "#5a4a20" }));
  const W = 5.2, D = 4.2, H = 2.8;
  const foot = new THREE.Mesh(own(new THREE.BoxGeometry(W + 0.3, 6, D + 0.3)), stone);
  foot.position.y = -2.6;
  g.add(foot);
  const walls = new THREE.Mesh(own(new THREE.BoxGeometry(W, H, D)), wood);
  walls.position.y = 0.4 + H / 2;
  g.add(walls);
  // The gable: a prism of logs, the roof two slabs with eaves over it.
  const RISE = 1.5;
  const tri = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, RISE)]);
  const gable = new THREE.Mesh(own(new THREE.ExtrudeGeometry(tri, { depth: W, bevelEnabled: false }).translate(0, 0, -W / 2).rotateY(Math.PI / 2)), wood);
  gable.position.y = 0.4 + H;
  g.add(gable);
  const pitch = Math.atan2(RISE, D / 2), slope = Math.hypot(RISE, D / 2) + 0.55;
  for (const s of [-1, 1]) {
    const slab = new THREE.Mesh(own(new THREE.BoxGeometry(W + 0.9, 0.16, slope)), roof);
    slab.rotation.x = s * pitch;
    slab.position.set(0, 0.4 + H + RISE / 2 + 0.02, s * (D / 4 + 0.08));
    g.add(slab);
  }
  for (const wx of [-1.4, 1.4]) {
    const win = new THREE.Mesh(own(new THREE.BoxGeometry(0.9, 0.9, 0.06)), glass);
    win.position.set(wx, 0.4 + H * 0.55, D / 2 + 0.02);
    g.add(win);
    const sill = new THREE.Mesh(own(new THREE.BoxGeometry(1.1, 0.12, 0.25)), dark);
    sill.position.set(wx, 0.4 + H * 0.55 - 0.5, D / 2 + 0.1);
    g.add(sill);
  }
  const balcony = new THREE.Mesh(own(new THREE.BoxGeometry(W, 0.6, 0.12)), dark);
  balcony.position.set(0, 0.4 + H * 0.12 + 0.3, D / 2 + 0.6);
  g.add(balcony);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  group.add(g);
}

/** A snowman in a scarf of the team's colour. */
function snowman(group: THREE.Group, own: Own, x: number, z: number, yaw: number, scarf: string) {
  const g = new THREE.Group();
  const snow = own(new THREE.MeshLambertMaterial({ color: "#f6f9ff" }));
  const coal = own(new THREE.MeshLambertMaterial({ color: "#1b1b1f" }));
  let y = 0;
  for (const r of [0.62, 0.45, 0.32]) {
    const b = new THREE.Mesh(own(new THREE.SphereGeometry(r, 14, 10)), snow);
    b.position.y = y + r * 0.9;
    y += r * 1.7;
    g.add(b);
  }
  const head = 0.62 * 1.7 + 0.45 * 1.7 + 0.32 * 0.9;
  const nose = new THREE.Mesh(own(new THREE.ConeGeometry(0.06, 0.32, 8)), own(new THREE.MeshLambertMaterial({ color: "#ff8a1c" })));
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, head, 0.42);
  g.add(nose);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(own(new THREE.SphereGeometry(0.04, 6, 4)), coal);
    eye.position.set(s * 0.11, head + 0.1, 0.28);
    g.add(eye);
  }
  const hat = new THREE.Mesh(own(new THREE.CylinderGeometry(0.2, 0.22, 0.34, 12)), coal);
  hat.position.y = head + 0.4;
  g.add(hat);
  const brim = new THREE.Mesh(own(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 14)), coal);
  brim.position.y = head + 0.24;
  g.add(brim);
  const sc = new THREE.Mesh(own(new THREE.TorusGeometry(0.3, 0.07, 6, 14)), own(new THREE.MeshLambertMaterial({ color: scarf })));
  sc.rotation.x = Math.PI / 2;
  sc.position.y = 0.62 * 1.7 + 0.45 * 1.55;
  g.add(sc);
  g.position.set(x, hillHeight(x, z), z);
  g.rotation.y = yaw;
  group.add(g);
}

/** Falling snow round the pitch: points drifting down, wrapped in a box. */
function snowfall(group: THREE.Group, own: Own) {
  const N = 1600;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  const r = rng(5);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (r() * 2 - 1) * 42;
    pos[i * 3 + 1] = r() * 16;
    pos[i * 3 + 2] = -28 + r() * 48;
    seed[i] = r();
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const time = { value: 0 };
  const mat = own(new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    vertexShader: `uniform float uTime;
attribute float aSeed;
varying float vFade;
void main() {
  vec3 p = position;
  p.y = mod(p.y - uTime * (.8 + aSeed * .7), 16.);
  p.x += sin(uTime * .7 + aSeed * 20.) * .7;
  p.z += cos(uTime * .5 + aSeed * 13.) * .45;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  // Capped: a flake passing the lens must not swell into a white disc.
  gl_PointSize = min((2.5 + aSeed * 3.) * 42. / -mv.z, 7.);
  vFade = smoothstep(2., 6., -mv.z);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `varying float vFade;
void main() {
  float d = length(gl_PointCoord - .5);
  if (d > .5) discard;
  gl_FragColor = vec4(1., 1., 1., (1. - d * 2.) * .9 * vFade);
}`,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  group.add(pts);
  return time;
}

/** Palms, umbrellas and towels round the beach pitch, in fixed places. */
function beach(group: THREE.Group, own: Own, poleMat: THREE.Material) {
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const trunk = own(new THREE.MeshLambertMaterial({ color: "#8a6a43" }));
  const leaf = own(new THREE.MeshLambertMaterial({ color: "#3fa34d", side: THREE.DoubleSide }));
  const palm = (x: number, z: number, h: number, lean: number) => {
    const g = new THREE.Group();
    const t = new THREE.Mesh(own(new THREE.CylinderGeometry(0.18, 0.3, h, 7)), trunk);
    t.position.y = h / 2;
    g.add(t);
    for (let k = 0; k < 7; k++) {
      const l = new THREE.Mesh(own(new THREE.PlaneGeometry(0.9, 3.4, 1, 3)), leaf);
      const pa = l.geometry.getAttribute("position");
      for (let i = 0; i < pa.count; i++) pa.setZ(i, -Math.pow((pa.getY(i) + 1.7) / 3.4, 2) * 1.3);
      l.geometry.translate(0, 1.7, 0);
      l.rotation.set(-1.1, (k / 7) * Math.PI * 2, 0, "YXZ");
      l.position.y = h;
      g.add(l);
    }
    g.position.set(x, 0, z);
    g.rotation.z = lean;
    add(g);
  };
  for (const [x, z, h, l] of [[-HALF_L - 6, HALF_W + 5, 7, 0.12], [HALF_L + 7, HALF_W + 3, 8, -0.15], [-HALF_L - 9, -HALF_W - 4, 8.5, 0.1], [HALF_L + 10, -HALF_W - 6, 7.5, -0.08], [-4, -HALF_W - 7, 6.5, 0.18], [14, -HALF_W - 8, 7, -0.12], [-30, -HALF_W - 3, 9, 0.06], [32, HALF_W + 9, 8, -0.1]]) palm(x, z, h, l);
  const umbrellaColours = ["#ff5c8a", "#ffd23f", "#2ec4e6", "#7bd389", "#ff9f1c"];
  const umbrella = (x: number, z: number, c: number) => {
    const s = add(new THREE.Mesh(own(new THREE.ConeGeometry(1.4, 0.55, 10, 1, true)), own(new THREE.MeshLambertMaterial({ color: umbrellaColours[c % umbrellaColours.length], side: THREE.DoubleSide }))));
    s.position.set(x, 2.25, z);
    const p = add(new THREE.Mesh(own(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6)), poleMat));
    p.position.set(x, 1.15, z);
    const towel = add(new THREE.Mesh(own(new THREE.PlaneGeometry(0.8, 1.7)), own(new THREE.MeshLambertMaterial({ color: umbrellaColours[(c + 2) % umbrellaColours.length] }))));
    towel.rotation.x = -Math.PI / 2;
    towel.rotation.z = c * 0.7;
    towel.position.set(x + 0.9, 0.02, z + 0.3);
  };
  [[-14, -HALF_W - 4], [-8, -HALF_W - 5], [2, -HALF_W - 4.5], [9, -HALF_W - 5], [20, -HALF_W - 4], [-20, -HALF_W - 5.5], [-12, HALF_W + 5], [6, HALF_W + 6], [18, HALF_W + 5]].forEach(([x, z], i) => umbrella(x, z, i));
}

/* ------------------------------------------------------------------- boards */

/** Metres of board one copy of the board texture covers (it is 0.8 m high). */
const BOARD_RUN = 6.4;
/** The boards' face: one solid colour, the VICTOR FC crest and name; in the snow
 * a white board with snowflakes, icicles and a garland of lights. */
const BOARD: Record<Arena, { bg: string; ink: string }> = {
  beach: { bg: "#1f6fd6", ink: "#ffffff" },
  mountains: { bg: "#2e7d3a", ink: "#ffffff" },
  snow: { bg: "#ffffff", ink: "#1d3557" },
  stadium: { bg: "#0f1d33", ink: "#ffffff" },
  field: { bg: "#1f3d2a", ink: "#ffffff" },
};

function boardTexture(arena: Arena) {
  const W = 1024, H = 128;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const { bg, ink } = BOARD[arena];
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  const CX = 330, R = 50;
  const draw = (crest: HTMLImageElement | null) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (arena === "snow") {
      // Snowflakes in pale blue, away from the crest and the name.
      const r = rng(21);
      ctx.strokeStyle = "#9cc6ee";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      for (let i = 0; i < 16; i++) {
        const x = r() * W, y = 40 + r() * 76, s = 7 + r() * 9;
        if (x > CX - 80 && x < CX + 420) { i--; continue; }
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s);
          ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
          ctx.stroke();
        }
      }
      // A garland of lights sagging along the top.
      const bulbs = ["#ff3b4e", "#ffd23f", "#3fd17a", "#3aa8ff", "#ff7ad9"];
      const sag = (x: number) => 14 + Math.sin(((x % 128) / 128) * Math.PI) * 16;
      ctx.strokeStyle = "#2f5f3a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 4) { if (x === 0) ctx.moveTo(x, sag(x)); else ctx.lineTo(x, sag(x)); }
      ctx.stroke();
      for (let x = 16, k = 0; x < W; x += 32, k++) {
        ctx.fillStyle = bulbs[k % bulbs.length];
        ctx.beginPath();
        ctx.ellipse(x, sag(x) + 7, 5, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.7)";
        ctx.beginPath();
        ctx.arc(x - 1.5, sag(x) + 4.5, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      // Icicles from the top edge.
      const ri = rng(33);
      for (let x = 4; x < W; x += 10 + ri() * 14) {
        const w = 5 + ri() * 6, h = 10 + ri() * 22;
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#d8ecff");
        g.addColorStop(1, "rgba(160,205,245,.85)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x + w, 0); ctx.lineTo(x + w / 2, h);
        ctx.closePath();
        ctx.fill();
      }
    }
    // The crest: the club badge in a round frame.
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, H / 2 + 4, R, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = "#0b0d10";
    ctx.fill();
    if (crest) {
      ctx.clip();
      ctx.drawImage(crest, 165, 175, 950, 950, CX - R, H / 2 + 4 - R, R * 2, R * 2);
    }
    ctx.restore();
    ctx.font = "900 64px Manrope, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ink;
    ctx.fillText("VICTOR FC", CX + R + 22, H / 2 + 8);
    tex.needsUpdate = true;
  };
  draw(null);
  const img = new Image();
  img.onload = () => draw(img);
  img.src = "/brand/victor-fc-crest.jpg";
  return tex;
}

/* ------------------------------------------------------------------ stadium */

type Crowd = { update: (dt: number) => void; cheer: (team: 0 | 1) => void; ooh: (team: 0 | 1) => void; wave: (team: 0 | 1 | -1) => void };

/** The upper tier's fans, painted: rows of seats with round heads and shirts in both teams'
 * colours (pink and yellow, blue, a few in black), 4 m of deck per tile. */
function paintedCrowd(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const x = c.getContext("2d")!;
  const r = rng(31);
  x.fillStyle = "#565b63";
  x.fillRect(0, 0, 256, 128);
  const shirts = ["#ff5c8a", "#ffd23f", "#1fb6d6", "#ff5c8a", "#ffd23f", "#222831", "#ffffff"];
  const heads = ["#f4b3a8", "#e09a8a", "#8a5a3c", "#f4b3a8"];
  const ROW = 16;
  for (let y = 0; y < 128; y += ROW) {
    x.fillStyle = y % (ROW * 2) ? "#4b5058" : "#61666e";
    x.fillRect(0, y + ROW - 4, 256, 4);
    for (let px = 3 + (y / ROW % 2) * 5; px < 256; px += 10) {
      if (r() < 0.08) continue;
      x.fillStyle = shirts[Math.floor(r() * shirts.length)];
      x.beginPath(); x.roundRect(px - 3.5, y + 6, 7, 7, 2); x.fill();
      x.fillStyle = heads[Math.floor(r() * heads.length)];
      x.beginPath(); x.arc(px, y + 4, 2.6, 0, Math.PI * 2); x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Stands behind the far boards and both ends, a crowd of piglets and boars
 * in them (each team's fans jump when it scores), LED ribbons on the stand
 * fronts, floodlight masts in the corners. */
function stands(group: THREE.Group, own: Own, people: boolean): Crowd {
  // Four rows of fans at the footballers' own scale (FAN): the game on a phone first, the crowd
  // second. Concrete terraces, not a blue block.
  const FAN = 1.65;
  const R = 4, STEP = 0.85 * FAN, RISE = 0.42 * FAN, WALL = 1.1;
  const seatA = own(new THREE.MeshLambertMaterial({ color: "#9a9ea6" }));
  const seatB = own(new THREE.MeshLambertMaterial({ color: "#868a92" }));
  const wallMat = own(new THREE.MeshLambertMaterial({ color: "#5d6168" }));
  const frontMat = own(new THREE.MeshLambertMaterial({ color: "#1b4a26" }));
  const fans: { x: number; y: number; z: number; yaw: number; team: 0 | 1; ph: number }[] = [];
  const r = rng(9);
  // A stand: rows stepping back from a front wall at `front`, along `len`;
  // `dir` is where back is (in x for the ends, z for the far side).
  const stand = (alongX: boolean, front: number, from: number, to: number, dir: 1 | -1) => {
    const len = to - from, mid = (from + to) / 2;
    const wall = new THREE.Mesh(own(new THREE.PlaneGeometry(len, WALL)), frontMat);
    for (let k = 0; k < R; k++) {
      const hgt = WALL + (k + 1) * RISE;
      const d = front + dir * (k * STEP + STEP / 2);
      const row = new THREE.Mesh(own(alongX ? new THREE.BoxGeometry(len, hgt, STEP) : new THREE.BoxGeometry(STEP, hgt, len)), k % 2 ? seatB : seatA);
      if (alongX) row.position.set(mid, hgt / 2, d); else row.position.set(d, hgt / 2, mid);
      group.add(row);
      for (let a = from + 0.35 * FAN; a < to - 0.3 * FAN; a += 0.62 * FAN) {
        if (r() < 0.1) continue;
        const x = alongX ? a + (r() - 0.5) * 0.08 : d, z = alongX ? d : a + (r() - 0.5) * 0.08;
        const team: 0 | 1 = x < 0 ? 0 : 1;
        fans.push({ x, y: hgt, z, yaw: alongX ? 0 : dir > 0 ? -Math.PI / 2 : Math.PI / 2, team: r() < 0.88 ? team : (1 - team) as 0 | 1, ph: r() * 6.28 });
      }
    }
    // The back wall closing the top row.
    const top = WALL + R * RISE + 1.4;
    const back = new THREE.Mesh(own(alongX ? new THREE.BoxGeometry(len, top, 0.3) : new THREE.BoxGeometry(0.3, top, len)), wallMat);
    const bd = front + dir * (R * STEP + 0.15);
    if (alongX) back.position.set(mid, top / 2, bd); else back.position.set(bd, top / 2, mid);
    group.add(back);
    // The front wall facing the pitch: plain concrete (the boards carry the crest).
    if (alongX) { wall.position.set(mid, WALL / 2, front + 0.01); wall.rotation.y = dir > 0 ? Math.PI : 0; }
    else { wall.position.set(front - dir * 0.01, WALL / 2, mid); wall.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2; }
    group.add(wall);
  };
  const endFront = HALF_L + NET_DEPTH + 2;
  stand(true, -HALF_W - 2.4, -endFront - R * STEP, endFront + R * STEP, -1);
  stand(false, endFront, -HALF_W - 2.4, HALF_W + 4, 1);
  stand(false, -endFront, -HALF_W - 2.4, HALF_W + 4, -1);

  // The upper tier and the roof all round the three stands: a raked deck of painted fans rising
  // from the back walls and a dark canopy over it, so behind the stands there is the stadium
  // itself, not the bare sky (and the corners close, no gaps between the blocks).
  const top = WALL + R * RISE + 1.4, deep = R * STEP + 0.3;
  const farBack = -HALF_W - 2.4 - deep, endBack = endFront + deep;
  const UP = 7.5, OUT = 9, ROOF = 1.2;
  const crowdTex = own(paintedCrowd());
  crowdTex.wrapS = crowdTex.wrapT = THREE.RepeatWrapping;
  const deckMat = own(new THREE.MeshLambertMaterial({ map: crowdTex, side: THREE.DoubleSide }));
  const roofMat = own(new THREE.MeshLambertMaterial({ color: "#2b3038", side: THREE.DoubleSide }));
  const edgeMat = own(new THREE.MeshBasicMaterial({ color: "#e6ebf2", toneMapped: false }));
  const quad = (pts: number[][], u: number, v: number, mat: THREE.Material) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...pts[0], ...pts[1], ...pts[2], ...pts[0], ...pts[2], ...pts[3]], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, u, 0, u, v, 0, 0, u, v, 0, v], 2));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(own(g), mat));
  };
  // The far side, along x (its ends run on into the corners), and the two ends, along z.
  const xA = -endBack - OUT, xB = endBack + OUT, zA = farBack - OUT, zB = HALF_W + 4;
  const tiles = (len: number) => Math.round(len / 4);
  quad([[xA, top, farBack], [xB, top, farBack], [xB, top + UP, farBack - OUT], [xA, top + UP, farBack - OUT]], tiles(xB - xA), 2, deckMat);
  for (const sx of [-1, 1]) {
    const b = sx * endBack, o = sx * (endBack + OUT);
    quad([[b, top, zB], [b, top, zA], [o, top + UP, zA], [o, top + UP, zB]], tiles(zB - zA), 2, deckMat);
  }
  // The canopy: a band over the top of the deck reaching in a little, its front edge lit.
  const roofY = top + UP + ROOF;
  quad([[xA, roofY, farBack - OUT - 0.5], [xB, roofY, farBack - OUT - 0.5], [xB, roofY, farBack - OUT * 0.45], [xA, roofY, farBack - OUT * 0.45]], 1, 1, roofMat);
  const edge = new THREE.Mesh(own(new THREE.BoxGeometry(xB - xA, 0.25, 0.25)), edgeMat);
  edge.position.set(0, roofY - 0.1, farBack - OUT * 0.45);
  group.add(edge);
  for (const sx of [-1, 1]) {
    const o = sx * (endBack + OUT + 0.5), i = sx * (endBack + OUT * 0.55);
    quad([[o, roofY, zB], [o, roofY, zA], [i, roofY, zA], [i, roofY, zB]], 1, 1, roofMat);
    const e = new THREE.Mesh(own(new THREE.BoxGeometry(0.25, 0.25, zB - zA)), edgeMat);
    e.position.set(i, roofY - 0.1, (zA + zB) / 2);
    group.add(e);
  }
  // Under the canopy, behind the last painted row: a dark wall up to the roof.
  quad([[xA, top + UP, farBack - OUT], [xB, top + UP, farBack - OUT], [xB, roofY, farBack - OUT], [xA, roofY, farBack - OUT]], 1, 1, roofMat);
  for (const sx of [-1, 1]) {
    const o = sx * (endBack + OUT);
    quad([[o, top + UP, zB], [o, top + UP, zA], [o, roofY, zA], [o, roofY, zB]], 1, 1, roofMat);
  }

  // The fans, little figures: dark legs, a shirt with arms (down, or up when their team
  // scores), the head of a piglet (pink) or a boar (brown) with ears and a snout.
  const torso = (armsUp: boolean) => {
    const parts: [THREE.BufferGeometry, number][] = [[new THREE.CapsuleGeometry(0.15, 0.2, 2, 6).scale(1, 1, 0.75).translate(0, 0.5, 0), 1]];
    for (const sx of [-1, 1]) {
      const arm = new THREE.CapsuleGeometry(0.045, 0.24, 1, 4);
      if (armsUp) arm.rotateZ(sx * -2.75).translate(sx * 0.24, 0.8, 0);
      else arm.rotateZ(sx * 0.22).translate(sx * 0.2, 0.45, 0);
      parts.push([arm, 1]);
    }
    return own(mergeColoured(parts));
  };
  const legs = own(mergeColoured([-1, 1].map((sx) => [new THREE.CylinderGeometry(0.05, 0.055, 0.32, 4, 1, true).translate(sx * 0.075, 0.16, 0), 1] as [THREE.BufferGeometry, number])));
  // Footballers on the pitch: people in the stands too — a head and a cap of hair.
  const head = own(mergeColoured(people ? [
    [new THREE.SphereGeometry(0.13, 8, 6).scale(1, 1.12, 1).translate(0, 0.86, 0), 1],
    [new THREE.SphereGeometry(0.137, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, 0.875, -0.012), 0.22],
  ] : [
    [new THREE.SphereGeometry(0.16, 8, 6).translate(0, 0.88, 0), 1],
    [new THREE.CylinderGeometry(0.08, 0.09, 0.1, 6).rotateX(Math.PI / 2).translate(0, 0.85, 0.16), 0.62],
    [new THREE.SphereGeometry(0.028, 4, 2).translate(-0.065, 0.95, 0.135), 0.08],
    [new THREE.SphereGeometry(0.028, 4, 2).translate(0.065, 0.95, 0.135), 0.08],
    [new THREE.ConeGeometry(0.055, 0.12, 3).rotateZ(0.3).translate(-0.1, 1.02, 0), 0.9],
    [new THREE.ConeGeometry(0.055, 0.12, 3).rotateZ(-0.3).translate(0.1, 1.02, 0), 0.9],
  ]));
  const shirtMat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const down = new THREE.InstancedMesh(torso(false), shirtMat, fans.length);
  const upMesh = new THREE.InstancedMesh(torso(true), shirtMat, fans.length);
  const legMesh = new THREE.InstancedMesh(legs, own(new THREE.MeshLambertMaterial({ color: "#26262e" })), fans.length);
  const heads = new THREE.InstancedMesh(head, own(new THREE.MeshLambertMaterial({ vertexColors: true })), fans.length);
  const shirts = [["#ffd23f", "#1fb6d6", "#ffd23f", "#ff5c8a"], ["#ff6fa8", "#3a3a44", "#ff6fa8", "#e0457f"]];
  const human = ["#f1d2bd", "#c98f68", "#7a4a32"];
  const skins = people ? [human, human] : [["#f4a3b5", "#f7b6c4", "#ee93a8"], ["#7a5638", "#6a4a30", "#8a6444"]];
  const c = new THREE.Color();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(FAN, FAN, FAN), none = new THREE.Vector3(0, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const place = (i: number, lift: number, armsUp: boolean) => {
    const f = fans[i];
    q.setFromAxisAngle(up, f.yaw);
    m.compose(v.set(f.x, f.y + lift, f.z), q, one);
    legMesh.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
    (armsUp ? upMesh : down).setMatrixAt(i, m);
    m.compose(v, q, none);
    (armsUp ? down : upMesh).setMatrixAt(i, m);
  };
  fans.forEach((f, i) => {
    place(i, 0, false);
    c.set(shirts[f.team][Math.floor(r() * 4)]);
    down.setColorAt(i, c);
    upMesh.setColorAt(i, c);
    heads.setColorAt(i, c.set(skins[f.team][Math.floor(r() * 3)]));
  });
  const crowd = [down, upMesh, legMesh, heads];
  for (const im of crowd) { im.frustumCulled = false; group.add(im); }
  // Arms up only while a side cheers: drawn, the hidden torsos would cost as much as the shown.
  upMesh.visible = false;

  // Floodlight masts in the corners.
  const steel = own(new THREE.MeshLambertMaterial({ color: "#9aa3ad" }));
  const lamp = own(new THREE.MeshBasicMaterial({ color: "#fffbe6", toneMapped: false }));
  for (const [x, z] of [[-31, -24], [31, -24], [-31, 16], [31, 16]]) {
    const mast = new THREE.Mesh(own(new THREE.CylinderGeometry(0.25, 0.4, 24, 8)), steel);
    mast.position.set(x, 12, z);
    group.add(mast);
    const head = new THREE.Mesh(own(new THREE.BoxGeometry(4, 2.4, 0.4)), lamp);
    head.position.set(x * 0.97, 24.5, z * 0.97);
    head.lookAt(0, 0, 0);
    group.add(head);
  }

  let t = 0;
  const jump: [number, number] = [0, 0];
  // «У-у-у!»: a near thing — that side's fans up off their seats, hands to their heads, a moment.
  const oohT: [number, number] = [0, 0];
  // Way ahead: that side's fans do the wave round their stand (−1: nobody).
  let waving: 0 | 1 | -1 = -1;
  let still = true;
  return {
    cheer: (team) => { jump[team] = 3; },
    ooh: (team) => { oohT[team] = 1.1; },
    wave: (team) => { waving = team; },
    update: (dt) => {
      t += dt;
      if (jump[0] <= 0 && jump[1] <= 0 && oohT[0] <= 0 && oohT[1] <= 0 && waving < 0) {
        // The cheer just over: everyone back down, arms down (the arms-up torsos are hidden now).
        if (still) return;
        for (let i = 0; i < fans.length; i++) place(i, 0, false);
        for (const im of crowd) im.instanceMatrix.needsUpdate = true;
        upMesh.visible = false;
        still = true;
        return;
      }
      still = false;
      upMesh.visible = true;
      for (let i = 0; i < fans.length; i++) {
        const f = fans[i], k = jump[f.team], o = oohT[f.team];
        if (k > 0) { place(i, Math.abs(Math.sin(t * 9 + f.ph)) * 0.38 * Math.min(1, k), true); continue; }
        if (o > 0) { place(i, 0.22 * Math.min(1, o * 3), true); continue; }
        if (waving === f.team) {
          // A crest running along the stand: up with arms up as it passes, down after.
          const w = Math.sin(t * 2.6 - (f.x + f.z) * 0.22);
          place(i, w > 0.55 ? (w - 0.55) * 0.75 : 0, w > 0.7);
          continue;
        }
        place(i, 0, false);
      }
      for (const im of crowd) im.instanceMatrix.needsUpdate = true;
      for (const s of [0, 1] as const) {
        if (jump[s] > 0) jump[s] = Math.max(0, jump[s] - dt);
        if (oohT[s] > 0) oohT[s] = Math.max(0, oohT[s] - dt);
      }
    },
  };
}

/* -------------------------------------------------------------------- arena */

export type Stadium = {
  group: THREE.Group;
  light: Light;
  cheer: (team: 0 | 1) => void;
  /** A near thing for `team` (a save, the post): its fans up, hands to heads. */
  ooh: (team: 0 | 1) => void;
  /** `team`'s fans do the wave (−1: stop). */
  wave: (team: 0 | 1 | -1) => void;
  /** The ball went into this end's net, at this height and across position, this hard. */
  netHit: (end: 1 | -1, y: number, z: number, speed: number) => void;
  /** The ball hit the boards here: they wobble. */
  boardHit: (x: number, z: number, speed: number) => void;
  /** `camera`: for a ground whose look turns with the view («Поле»'s mowing stripes). */
  update: (dt: number, camera?: THREE.Camera) => void;
  dispose: () => void;
};

export function makeStadium(arena: Arena = "beach", people = false): Stadium {
  const group = new THREE.Group();
  const disposable: { dispose: () => void }[] = [];
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const own: Own = (x) => { disposable.push(x); return x; };

  const sky = own(skyTexture(SKY[arena]));
  add(new THREE.Mesh(own(new THREE.SphereGeometry(420, 24, 16)), own(new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }))));

  const ground = groundMaterial(arena);
  own(ground.mat);
  // «Поле»: the asset's own grass and ground instead of ours.
  const field = arena === "field" ? makeSimField(SUN) : null;
  if (field) { add(field.group); disposable.push(field); } else add(new THREE.Mesh(own(groundGeometry(arena)), ground.mat));

  const netTex = own(netTexture());
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.anisotropy = 4;
  const nets: Record<string, Net> = { "1": goal(1, group, netTex, own, arena), "-1": goal(-1, group, netTex, own, arena) };

  // The boards: low panels all round, the ball comes off them. One solid colour
  // per ground with the VICTOR FC crest and name; white with snow on top in the snow.
  const boardTex = own(boardTexture(arena));
  let garland: { mesh: THREE.InstancedMesh; n: number } | null = null;
  let blink = 0;
  const boardSide = own(new THREE.MeshLambertMaterial({ color: BOARD[arena].bg }));
  const boardFace = own(new THREE.MeshLambertMaterial({ map: boardTex }));
  const boardMat = [boardSide, boardSide, boardSide, boardSide, boardFace, boardFace];
  const snowCap = arena === "snow" ? own(new THREE.MeshLambertMaterial({ color: "#f6f9ff" })) : null;
  const wobble: { mesh: THREE.Mesh; x: number; z: number; v: number; k: number; y: number }[] = [];
  const runs: [number, number, number, number][] = [];
  const panel = (x0: number, z0: number, x1: number, z1: number) => {
    runs.push([x0, z0, x1, z1]);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const geo = own(new THREE.BoxGeometry(len, BH, BT));
    // The crest runs on from panel to panel: u is metres along the run (read
    // the right way round from either side).
    const uv = geo.getAttribute("uv"), p = geo.getAttribute("position"), along = x0 === x1 ? (z0 + z1) / 2 : (x0 + x1) / 2;
    for (let i = 16; i < 24; i++) uv.setX(i, ((i < 20 ? 1 : -1) * (along + p.getX(i))) / BOARD_RUN);
    const m = add(new THREE.Mesh(geo, boardMat));
    m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    m.position.set((x0 + x1) / 2, BH / 2, (z0 + z1) / 2);
    if (snowCap) {
      const cap = new THREE.Mesh(own(new THREE.BoxGeometry(len + 0.02, 0.09, BT + 0.08)), snowCap);
      cap.position.y = BH / 2 + 0.04;
      cap.scale.y = 0.8 + hash2(x0, z0) * 0.6;
      m.add(cap);
    }
    wobble.push({ mesh: m, x: m.position.x, z: m.position.z, v: 0, k: 0, y: BH / 2 });
  };
  for (const z of [-1, 1]) {
    const zz = z * (HALF_W + BT / 2);
    for (let x = -HALF_L - BT; x < HALF_L + BT - 0.1; x += PIECE) panel(x, zz, Math.min(x + PIECE, HALF_L + BT), zz);
  }
  for (const x of [-1, 1]) {
    const xx = x * (HALF_L + BT / 2);
    // Up to the posts, never through them.
    for (const [a, b] of [[-HALF_W - BT, -GOAL_HALF - POST - 0.03], [GOAL_HALF + POST + 0.03, HALF_W + BT]]) {
      for (let z = a; z < b - 0.1; z += PIECE) panel(xx, z, xx, Math.min(z + PIECE, b));
    }
  }

  // In the snow: icicles under the snow on the boards and a garland of lights along their top.
  if (arena === "snow") {
    const r = rng(17);
    const ice: { x: number; y: number; z: number; s: number; r: number; sy: number }[] = [];
    const bulbs: { x: number; y: number; z: number; s: number; r: number }[] = [];
    for (const [x0, z0, x1, z1] of runs) {
      const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      for (const side of [-1, 1]) {
        const off = BT / 2 + 0.035;
        const nx = -uz * side * off, nz = ux * side * off;
        for (let a = 0.1; a < len; a += 0.16 + r() * 0.22) ice.push({ x: x0 + ux * a + nx, y: BH, z: z0 + uz * a + nz, s: 0.9 + r() * 0.5, r: 0, sy: 0.6 + r() * 1.3 });
        for (let a = 0.25; a < len; a += 0.5) bulbs.push({ x: x0 + ux * a + nx * 1.25, y: BH - 0.07, z: z0 + uz * a + nz * 1.25, s: 1, r: 0 });
      }
    }
    const icicle = own(new THREE.ConeGeometry(0.03, 0.16, 5).rotateX(Math.PI).translate(0, -0.08, 0));
    instanced(group, icicle, own(new THREE.MeshLambertMaterial({ color: "#cfe8ff", emissive: "#3a5a7a" })), ice);
    const lights = instanced(group, own(new THREE.SphereGeometry(0.045, 8, 6)), own(new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false })), bulbs);
    const colours = ["#ff3b4e", "#ffd23f", "#3fd17a", "#3aa8ff", "#ff7ad9"];
    const c = new THREE.Color();
    bulbs.forEach((_, i) => lights.setColorAt(i, c.set(colours[i % colours.length])));
    garland = { mesh: lights, n: bulbs.length };
  }

  // Tall nets behind the goals, on poles (the stadium has its stands there).
  const poleMat = own(new THREE.MeshLambertMaterial({ color: arena === "mountains" ? "#6b4a2c" : arena === "snow" ? "#3a3f4a" : "#d9c7a0" }));
  if (arena !== "stadium" && arena !== "field") {
    const fence = own(netTex.clone());
    fence.repeat.set((HALF_W * 2) / NET_TILE.w, 4.5 / NET_TILE.h);
    fence.needsUpdate = true;
    const fenceMat = own(new THREE.MeshBasicMaterial({ map: fence, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    const pole = own(new THREE.CylinderGeometry(0.06, 0.07, 4.8, 8));
    for (const x of [-1, 1]) {
      const f = add(new THREE.Mesh(own(new THREE.PlaneGeometry(HALF_W * 2, 4.5)), fenceMat));
      f.rotation.y = Math.PI / 2;
      f.position.set(x * (HALF_L + NET_DEPTH + 0.6), 2.25, 0);
      f.renderOrder = 1;
      for (const z of [-1, -0.33, 0.33, 1]) {
        const p = add(new THREE.Mesh(pole, poleMat));
        p.position.set(x * (HALF_L + NET_DEPTH + 0.6), 2.4, z * HALF_W);
      }
    }
  }

  let snow: { value: number } | null = null;
  let crowd: Crowd | null = null;
  if (arena === "beach") beach(group, own, poleMat);
  if (arena === "mountains") {
    forest(group, own, false, [[-7, -17.5], [27, -9]]);
    rocks(group, own, "#8b8780", 46, 3);
    chalet(group, own, -7, -17.5, 0.12, "#6b3b2a");
    chalet(group, own, 27, -9, -1.1, "#6b3b2a");
    // Hay bales by the near corners and the ends.
    const hay = own(new THREE.MeshLambertMaterial({ color: "#d9b45a" }));
    const bale = own(new THREE.CylinderGeometry(0.7, 0.7, 1.2, 14));
    for (const [x, z, yaw] of [[-HALF_L - 4, -HALF_W - 1.5, 0.3], [-HALF_L - 5.4, -HALF_W - 0.8, 1.2], [HALF_L + 4.2, -HALF_W - 1.2, 0.7], [HALF_L + 4.5, HALF_W - 1, 1.9], [-HALF_L - 4.4, HALF_W - 2, 0.2]]) {
      const b = add(new THREE.Mesh(bale, hay));
      b.rotation.set(Math.PI / 2, 0, yaw);
      b.position.set(x, 0.7, z);
    }
  }
  if (arena === "snow") {
    forest(group, own, true, [[6, -17.5]]);
    rocks(group, own, "#5d6472", 24, 8);
    chalet(group, own, 6, -17.5, -0.1, "#f2f6fc");
    snowman(group, own, -HALF_L - 4, -HALF_W - 1.6, 0.4, "#ff5c8a");
    snowman(group, own, HALF_L + 4.5, -HALF_W - 1, -0.5, "#151515");
    snowman(group, own, -9, -HALF_W - 2.6, 0.1, "#ffd23f");
    snowman(group, own, HALF_L + 5, 3, -1.4, "#1fb6d6");
    // Drifts along the far boards.
    const drift = own(new THREE.SphereGeometry(1, 12, 8));
    const white = own(new THREE.MeshLambertMaterial({ color: "#f3f7fe" }));
    const r = rng(12);
    for (let x = -HALF_L - 2; x < HALF_L + 2; x += 2.2 + r() * 2) {
      const d = add(new THREE.Mesh(drift, white));
      d.scale.set(1.2 + r() * 1.4, 0.35 + r() * 0.35, 0.7 + r() * 0.4);
      d.position.set(x, 0, -HALF_W - 0.9 - r() * 0.5);
    }
    snow = snowfall(group, own);
  }
  if (arena === "stadium") crowd = stands(group, own, people);

  return {
    group,
    light: LIGHT[arena],
    cheer: (team) => crowd?.cheer(team),
    ooh: (team) => crowd?.ooh(team),
    wave: (team) => crowd?.wave(team),
    netHit: (end, y, z, speed) => {
      const nt = nets[String(end)];
      nt.y = y; nt.z = end > 0 ? z : -z;
      nt.vel = Math.min(speed, 30) * 0.16;
    },
    boardHit: (x, z, speed) => {
      let best = wobble[0], top = 1e9;
      for (const w of wobble) {
        const d = (w.x - x) ** 2 + (w.z - z) ** 2;
        if (d < top) { top = d; best = w; }
      }
      best.v += Math.min(speed, 25) * 0.05;
    },
    update: (dt, camera) => {
      ground.time.value += dt;
      if (field && camera) field.update(camera);
      if (snow) snow.value += dt;
      crowd?.update(dt);
      // The garland twinkles: every other bulb dims in turn.
      if (garland) {
        blink += dt;
        const on = Math.floor(blink * 1.6) % 2;
        const col = garland.mesh.instanceColor!;
        if (Math.floor((blink - dt) * 1.6) % 2 !== on) {
          const c = new THREE.Color(), colours = ["#ff3b4e", "#ffd23f", "#3fd17a", "#3aa8ff", "#ff7ad9"];
          for (let i = 0; i < garland.n; i++) { c.set(colours[i % colours.length]); if (i % 2 === on) c.multiplyScalar(0.35); garland.mesh.setColorAt(i, c); }
          col.needsUpdate = true;
        }
      }
      for (const nt of [nets["1"], nets["-1"]]) {
        nt.vel += (-nt.force * 90 - nt.vel * 7) * dt;
        nt.force += nt.vel * dt;
        nt.uniform.value.set(nt.y, nt.z, nt.force, Math.max(nt.force, 0) * -0.25);
      }
      for (const w of wobble) {
        if (w.v === 0 && w.k === 0) continue;
        w.v += (-w.k * 160 - w.v * 9) * dt;
        w.k += w.v * dt;
        if (Math.abs(w.k) < 1e-4 && Math.abs(w.v) < 1e-3) { w.k = 0; w.v = 0; }
        w.mesh.position.y = w.y + Math.max(-0.05, Math.min(0.05, w.k * 0.2));
      }
    },
    dispose: () => disposable.forEach((d) => d.dispose()),
  };
}
