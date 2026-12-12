/** The beach arena of «Пляжный футбол» at the golden hour: a raked sand pitch
 * marked with blue tape (no boards: the ball goes out), the halfway's red flags
 * and the penalty areas' yellow ones on both touchlines, yellow goals with
 * nets, scaffold grandstands behind both goals with a crowd in beachwear and
 * strings of lamps, the sea behind the far touchline — waves rolling in, foam,
 * the sun's glitter path — and palms. The camera looks down from the near touchline: everything
 * stands behind the far side and the ends. Static but the sea, the flags,
 * the nets, the lamps and the crowd. */
import * as THREE from "three";

import { NET_TILE, netTexture } from "@/components/freeKick3d/textures";
import { GOAL_H, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH, PEN_SPOT } from "@/lib/beach/core";

/** Where the sun light comes from (a direction): low, from the left — long shadows. */
export const SUN = new THREE.Vector3(-0.62, 0.62, 0.28);
/** Where the sun stands in the sky: low over the sea, to the left. */
const SUN_SKY = new THREE.Vector3(-0.62, 0.1, -0.78).normalize();

export type Light = { sky: string; ground: string; hemi: number; sun: string; sunI: number; exposure: number; fog: string };
export const LIGHT: Light = { sky: "#ffd6b0", ground: "#a8743f", hemi: 1.15, sun: "#ffc890", sunI: 2.75, exposure: 0.93, fog: "#f0b98c" };

/** Where the dry sand meets the wet (z), beyond the far touchline. */
const SHORE = -HALF_W - 17;
/** The grandstands behind the goals: their front (x), rows, step, rise. */
const STAND_X = HALF_L + NET_DEPTH + 3.2;
const ROWS = 9, STEP = 0.8, RISE = 0.45, DECK = 1.2;

type Own = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T) => T;

/* ------------------------------------------------------------------ helpers */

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

/* ---------------------------------------------------------------------- sky */

/** The sunset: deep blue overhead, peach and gold to the horizon, a few lit clouds. */
function skyTexture() {
  const W = 1024, H = 512;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  // v: 0 the zenith, .5 the horizon.
  for (const [at, colour] of [[0, "#25407e"], [0.2, "#4f6fae"], [0.34, "#9a9bc2"], [0.42, "#f1b48e"], [0.47, "#ffc982"], [0.5, "#ffe0a8"], [0.52, "#e8b585"], [1, "#a8774e"]] as [number, string][]) g.addColorStop(at, colour);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Clouds: long thin streaks low in the sky, gold underneath.
  const r = rng(5);
  for (let i = 0; i < 26; i++) {
    const x = r() * W, y = H * (0.3 + r() * 0.15), w = 60 + r() * 220, h = 4 + r() * 9;
    const cg = ctx.createLinearGradient(0, y - h, 0, y + h);
    cg.addColorStop(0, "rgba(255,236,214,0)");
    cg.addColorStop(0.5, `rgba(255,${190 + Math.floor(r() * 40)},${150 + Math.floor(r() * 40)},${0.35 + r() * 0.3})`);
    cg.addColorStop(1, "rgba(255,170,120,0)");
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** The sun's disc and its glow, a sprite far out over the sea. */
function sunSprite(own: Own) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,252,236,1)");
  g.addColorStop(0.12, "rgba(255,240,200,1)");
  g.addColorStop(0.16, "rgba(255,210,140,.75)");
  g.addColorStop(0.45, "rgba(255,170,100,.22)");
  g.addColorStop(1, "rgba(255,150,90,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = own(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false, transparent: true })));
  s.position.copy(SUN_SKY).multiplyScalar(380);
  s.scale.setScalar(150);
  return s;
}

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

/** A beach goal: round yellow posts and bar with crisp corners, the white frame and net behind. */
function goal(side: 1 | -1, group: THREE.Group, tex: THREE.Texture, own: Own): Net {
  const g = new THREE.Group();
  g.position.x = side * HALF_L;
  if (side < 0) g.rotation.y = Math.PI;
  // As on a real beach: round posts and bar welded at a crisp mitred right angle (the «крестовина»):
  // each tube runs on into the corner and is cut there at 45°, so the joint is one sharp seam,
  // the posts standing on the line (centred on ±GOAL_HALF, as in the engine) — and the frame that holds the net:
  // rods back from the corners, slanted stays down to the sand, a bar along the back on the ground.
  const yellow = own(new THREE.MeshPhongMaterial({ color: "#ffd21f", shininess: 80, specular: "#7a6a30" }));
  const top = GOAL_H + POST;
  for (const zc of [-GOAL_HALF, GOAL_HALF]) {
    const sgn = zc > 0 ? 1 : -1;
    const post = own(new THREE.CylinderGeometry(POST, POST, 1, 32, 1, true).translate(0, 0.5, 0));
    const at = post.getAttribute("position");
    for (let k = 0; k < at.count; k++) {
      const z = at.getZ(k) + zc;
      at.setY(k, at.getY(k) > 0.5 ? top + sgn * (z - zc) : -0.05);
    }
    post.translate(0, 0, zc);
    post.computeBoundingSphere();
    g.add(new THREE.Mesh(post, yellow));
  }
  const bar = own(new THREE.CylinderGeometry(POST, POST, 1, 32, 1, true).rotateX(Math.PI / 2));
  const bat = bar.getAttribute("position");
  for (let k = 0; k < bat.count; k++) {
    const dy = bat.getY(k), right = bat.getZ(k) > 0;
    bat.setZ(k, right ? GOAL_HALF + dy : -GOAL_HALF - dy);
    bat.setY(k, dy + top);
  }
  bar.computeBoundingSphere();
  g.add(new THREE.Mesh(bar, yellow));
  // The back frame: thinner, white, as the net's own.
  const white = own(new THREE.MeshPhongMaterial({ color: "#f2f2ee", shininess: 40 }));
  const rodGeo = own(new THREE.CylinderGeometry(0.035, 0.035, 1, 12));
  const rod = (a: THREE.Vector3, b: THREE.Vector3) => {
    const m = new THREE.Mesh(rodGeo, white);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.y = a.distanceTo(b);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(m);
  };
  const topBack = NET_DEPTH - 0.45, P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const z of [-GOAL_HALF, GOAL_HALF]) {
    rod(P(POST * 0.5, GOAL_H, z), P(topBack, GOAL_H, z));
    rod(P(topBack, GOAL_H, z), P(NET_DEPTH, 0.03, z));
    rod(P(POST, 0.03, z), P(NET_DEPTH, 0.03, z));
  }
  rod(P(topBack, GOAL_H, -GOAL_HALF), P(topBack, GOAL_H, GOAL_HALF));
  rod(P(NET_DEPTH, 0.03, -GOAL_HALF), P(NET_DEPTH, 0.03, GOAL_HALF));
  const hw = GOAL_HALF;
  const backProfile = (v: number) => ({ x: NET_DEPTH - v * 0.45, y: v * GOAL_H });
  const sheets = [
    netSheet(hw * 2, GOAL_H, 14, 8, (u, v, o) => { const { x, y } = backProfile(v); o.set(x, y, (u * 2 - 1) * hw); }),
    netSheet(NET_DEPTH, hw * 2, 3, 10, (u, v, o) => o.set(POST + (1 - u) * (NET_DEPTH - 0.45 - POST), GOAL_H, (v * 2 - 1) * hw)),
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
  mat.customProgramCacheKey = () => "beach-net";
  const net = new THREE.Mesh(geo, mat);
  net.frustumCulled = false;
  net.renderOrder = 2;
  g.add(net);
  group.add(g);
  return { uniform, force: 0, vel: 0, y: 1, z: 0 };
}

/* ------------------------------------------------------------------- ground */

const f3 = (v: number) => v.toFixed(3);

/** The sand, the tape, the wet shore and the sea, all in one shader on one big quad. */
function groundMaterial() {
  const mat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  const time = { value: 0 };
  const sun = { value: SUN_SKY.clone() };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.uniforms.uSunDir = sun;
    sh.vertexShader = ("varying highp vec3 vBcWorld;\n" + sh.vertexShader).replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvBcWorld = (modelMatrix * vec4(position, 1.)).xyz;",
    );
    sh.fragmentShader = (`varying highp vec3 vBcWorld;
uniform float uTime;
uniform vec3 uSunDir;
float bcHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(bcHash(i), bcHash(i + vec2(1, 0)), u.x), mix(bcHash(i + vec2(0, 1)), bcHash(i + vec2(1, 1)), u.x), u.y);
}
float bcBox(vec2 p, vec2 h) {
  vec2 q = abs(p) - h;
  return abs(length(max(q, 0.)) + min(max(q.x, q.y), 0.));
}
` + sh.fragmentShader).replace(
      "#include <map_fragment>",
      `vec2 w = vBcWorld.xz;
       float n1 = bcNoise(w * .12), n2 = bcNoise(w * 1.3), n3 = bcNoise(w * 7.), n4 = bcNoise(w * 22.);
       // Dry sand, warm, grainy, wind ripples across it.
       float ripple = sin(w.x * 2.3 + w.y * .6 + bcNoise(w * .45) * 5.) * .5 + .5;
       vec3 c = mix(vec3(.86, .63, .38), vec3(.95, .76, .50), n1 * .6 + n2 * .3);
       c *= .9 + ripple * .07 + n3 * .05 + n4 * .05;
       // The pitch: raked, a touch paler, scuffed where they play (darker clumps).
       vec2 a = abs(w);
       float inside = step(a.x, ${f3(HALF_L)}) * step(a.y, ${f3(HALF_W)});
       float rake = sin(w.y * 9. + bcNoise(w * 1.5) * 1.5) * .5 + .5;
       vec3 pitch = mix(vec3(.91, .71, .46), vec3(.98, .81, .57), n2 * .5 + rake * .25) * (.93 + n4 * .08);
       float scuff = smoothstep(.55, .85, bcNoise(w * .8 + 3.)) * (1. - smoothstep(${f3(HALF_W - 3)}, ${f3(HALF_W)}, a.y));
       pitch *= 1. - scuff * .1 * (.6 + n3 * .6);
       c = mix(c, pitch, inside);
       // The blue tape round the pitch (a little proud of the sand: a thin dark edge).
       float d = bcBox(w, vec2(${f3(HALF_L)}, ${f3(HALF_W)}));
       float aa = max(fwidth(d), .002);
       float tape = 1. - smoothstep(.11 - aa, .11 + aa, d);
       float edge = (1. - smoothstep(.125 - aa, .16 + aa, d)) - tape;
       c = mix(c, c * .7, edge * .8);
       c = mix(c, vec3(.03, .22, .78) * (.95 + n4 * .1), tape);
       // The centre: a small raked cross where the ball is set down.
       float cm = max(1. - smoothstep(.04, .06, abs(w.x)) , 1. - smoothstep(.04, .06, abs(w.y))) * step(length(w), .35);
       c = mix(c, vec3(.08, .30, .80), cm * .8);
       // The penalty spots (9 m out).
       float spot = 1. - smoothstep(.1, .13, length(vec2(a.x - ${f3(HALF_L - PEN_SPOT)}, w.y)));
       c = mix(c, vec3(.08, .30, .80), spot * .9);
       // The wet sand and the sea: the shore runs and runs back.
       float swash = sin(uTime * .55) * 1.6 + sin(uTime * .23 + 1.3) * .9;
       float shore = ${f3(SHORE)} + swash + sin(w.x * .17 + uTime * .3) * .8 + (n1 - .5) * 1.6;
       float wet = smoothstep(shore + 5.5, shore + .2, w.y);
       c = mix(c, vec3(.62, .48, .33) * (.95 + n3 * .08), wet * .75);
       // A shine on the wet sand, the sky in it.
       c += vec3(.35, .25, .17) * wet * smoothstep(shore + 3., shore + .3, w.y) * .35;
       float sea = smoothstep(shore + .25, shore - .25, w.y);
       float far = clamp((shore - w.y) / 190., 0., 1.);
       vec3 water = mix(vec3(.16, .58, .62), vec3(.10, .26, .48), pow(far, .4));
       water = mix(water, vec3(.98, .72, .55), smoothstep(.55, 1., far) * .55);
       // Swell: long crests rolling in towards the shore.
       float swell = sin((w.y - shore) * 1.15 + uTime * 1.9 + bcNoise(vec2(w.x * .1, w.y * .05)) * 4.);
       water *= .94 + swell * .05 * (1. - far);
       // The sun's path on the water: light off a rippled surface back to the eye.
       vec3 v = normalize(vBcWorld - cameraPosition);
       vec2 wob = vec2(bcNoise(vec2(w.x * .9, w.y * 2.4 + uTime * 1.3)), bcNoise(vec2(w.x * 1.7 - uTime * .7, w.y * .9))) - .5;
       vec3 nrm = normalize(vec3(wob.x * .5, 1., wob.y * .9));
       float glint = pow(max(dot(reflect(v, nrm), uSunDir), 0.), 90.);
       water += vec3(1., .82, .55) * glint * 2.4;
       // Foam: the breaking line, and a second line further out.
       float f1 = smoothstep(.9, 0., abs(w.y - shore + .2)) * (.6 + .4 * bcNoise(vec2(w.x * 1.3, uTime * .8)));
       float line2 = shore - 4. - fract(uTime * .12) * 10.;
       float f2 = smoothstep(.5, 0., abs(w.y - line2)) * smoothstep(.35, .7, bcNoise(vec2(w.x * .7, line2))) * (1. - fract(uTime * .12));
       c = mix(c, water, sea);
       c = mix(c, vec3(1., .97, .92), clamp(f1 * 1.1 + f2 * .7 * sea, 0., 1.) * .85);
       diffuseColor.rgb = c;`,
    );
  };
  mat.customProgramCacheKey = () => "beach-ground";
  return { mat, time };
}

/* ------------------------------------------------------------------- flags */

type Flags = { update: (t: number) => void };

/** Flags on poles along both touchlines: red at the halfway line, yellow where
 * the penalty areas end, red in the corners. The cloth waves in the shader. */
function flags(group: THREE.Group, own: Own): Flags {
  const time = { value: 0 };
  const cloth = (colour: string) => {
    const m = own(new THREE.MeshLambertMaterial({ color: colour, side: THREE.DoubleSide }));
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = ("uniform float uTime;\n" + sh.vertexShader).replace(
        "#include <begin_vertex>",
        `vec3 transformed = position;
         float u = position.x / .5;
         vec4 wp = modelMatrix * vec4(0., 0., 0., 1.);
         transformed.z += sin(u * 4. - uTime * 7. + wp.x * .7) * .07 * u;
         transformed.y -= u * u * .03;`,
      );
    };
    m.customProgramCacheKey = () => `beach-flag-${colour}`;
    return m;
  };
  const red = cloth("#ff3b2f"), yellow = cloth("#ffd21a");
  const pole = own(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6).translate(0, 0.75, 0));
  const poleMat = own(new THREE.MeshLambertMaterial({ color: "#f5f1e8" }));
  const flagGeo = own(new THREE.PlaneGeometry(0.5, 0.36, 6, 1).translate(0.25, 1.3, 0));
  const put = (x: number, z: number, mat: THREE.Material) => {
    const p = new THREE.Mesh(pole, poleMat);
    p.position.set(x, 0, z);
    const f = new THREE.Mesh(flagGeo, mat);
    f.position.set(x, 0, z);
    // Blowing off the sea, inland.
    f.rotation.y = -Math.PI / 2 + 0.3;
    group.add(p, f);
  };
  const off = HALF_W + 0.9;
  for (const z of [-off, off]) {
    put(0, z, red);
    for (const x of [-1, 1]) {
      put(x * (HALF_L - PEN_SPOT), z, yellow);
      put(x * (HALF_L + 0.5), z, red);
    }
  }
  return { update: (t) => { time.value = t; } };
}

/* --------------------------------------------------------------- grandstands */

type Crowd = { update: (dt: number) => void; cheer: (team: 0 | 1) => void };

/** The banner along a stand's front: the club's crest and name on a sunset stripe. */
function bannerTexture() {
  const W = 1024, H = 128;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  const draw = (crest: HTMLImageElement | null) => {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "#ff6a3d"); g.addColorStop(0.5, "#ff9a2a"); g.addColorStop(1, "#ff6a3d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1f5fd6";
    ctx.fillRect(0, H - 14, W, 14);
    ctx.fillRect(0, 0, W, 8);
    const CX = 150, R = 46;
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, H / 2, R, 0, Math.PI * 2);
    ctx.fillStyle = "#0b0d10";
    ctx.fill();
    if (crest) { ctx.clip(); ctx.drawImage(crest, 165, 175, 950, 950, CX - R, H / 2 - R, R * 2, R * 2); }
    ctx.restore();
    ctx.font = "900 58px Manrope, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("VICTOR FC", CX + R + 22, H / 2 + 2);
    ctx.font = "800 34px Manrope, system-ui, sans-serif";
    ctx.fillStyle = "#fff3c4";
    ctx.fillText("BEACH SOCCER ☀", CX + R + 400, H / 2 + 4);
    tex.needsUpdate = true;
  };
  draw(null);
  const img = new Image();
  img.onload = () => draw(img);
  img.src = "/brand/victor-fc-crest.jpg";
  return tex;
}

/** Two scaffold grandstands behind the goals: steel frames under the rows, the
 * banner on the front, lamps strung along the top rail, and a crowd in beachwear
 * (each side's fans behind the goal it attacks into jump when it scores). */
function grandstands(group: THREE.Group, own: Own): Crowd & { lamps: THREE.InstancedMesh } {
  const deck = own(new THREE.MeshLambertMaterial({ color: "#e9e4da" }));
  const deckB = own(new THREE.MeshLambertMaterial({ color: "#d8d1c4" }));
  const steel = own(new THREE.MeshLambertMaterial({ color: "#8d96a3" }));
  const bannerMat = own(new THREE.MeshLambertMaterial({ map: own(bannerTexture()) }));
  const fans: { x: number; y: number; z: number; yaw: number; team: 0 | 1; ph: number }[] = [];
  const bulbs: { x: number; y: number; z: number; s: number; r: number }[] = [];
  const r = rng(9);
  const from = -HALF_W - 1.5, to = HALF_W + 4, len = to - from, mid = (from + to) / 2;
  const tube = own(new THREE.CylinderGeometry(0.05, 0.05, 1, 6));
  const strut = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const m = new THREE.Mesh(tube, steel);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.y = a.distanceTo(b);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    group.add(m);
  };
  for (const dir of [-1, 1] as const) {
    const front = dir * STAND_X;
    // Rows: planks stepping up and back.
    for (let k = 0; k < ROWS; k++) {
      const y = DECK + k * RISE, x = front + dir * (k * STEP + STEP / 2);
      const row = new THREE.Mesh(own(new THREE.BoxGeometry(STEP, 0.12, len)), k % 2 ? deckB : deck);
      row.position.set(x, y, mid);
      group.add(row);
      const riser = new THREE.Mesh(own(new THREE.BoxGeometry(0.04, RISE, len)), steel);
      riser.position.set(x - dir * STEP / 2, y - RISE / 2, mid);
      group.add(riser);
      for (let a = from + 0.35; a < to - 0.3; a += 0.58) {
        if (r() < 0.12) continue;
        // The home fans behind the goal the home side attacks into (+x), and the other way round.
        const team: 0 | 1 = dir > 0 ? 0 : 1;
        fans.push({ x: x + (r() - 0.5) * 0.1, y: y + 0.06, z: a + (r() - 0.5) * 0.1, yaw: dir > 0 ? -Math.PI / 2 : Math.PI / 2, team: r() < 0.85 ? team : (1 - team) as 0 | 1, ph: r() * 6.28 });
      }
    }
    // The scaffold: uprights every 2.5 m, braced crosswise.
    const backX = front + dir * ROWS * STEP, topY = DECK + ROWS * RISE;
    for (let z = from; z <= to + 0.01; z += 2.5) {
      strut(front, 0, z, front, DECK, z);
      strut(backX, 0, z, backX, topY + 1.2, z);
      strut(front, 0, z, backX, topY - 0.4, z);
    }
    // The back rail and the lamps on it.
    strut(backX, topY + 1.2, from, backX, topY + 1.2, to);
    for (let z = from + 0.3; z < to; z += 0.7) bulbs.push({ x: backX, y: topY + 1.1 - Math.abs(Math.sin(((z - from) / 2.5) * Math.PI)) * 0.25, z, s: 1, r: 0 });
    // The banner on the front.
    const b = new THREE.Mesh(own(new THREE.PlaneGeometry(len, DECK)), bannerMat);
    b.position.set(front - dir * 0.02, DECK / 2, mid);
    b.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    const uv = b.geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (len / 8));
    group.add(b);
  }
  const lamps = instanced(group, own(new THREE.SphereGeometry(0.07, 8, 6)), own(new THREE.MeshBasicMaterial({ color: "#ffd890", toneMapped: false })), bulbs);

  // The fans, little figures: legs (bare, or shorts), a T-shirt or a top, arms (down, or up when
  // their side scores), a head with hair, some in caps or straw hats.
  const torso = (armsUp: boolean) => {
    const parts: [THREE.BufferGeometry, number][] = [[new THREE.CapsuleGeometry(0.15, 0.2, 3, 8).scale(1, 1, 0.75).translate(0, 0.5, 0), 1]];
    for (const sx of [-1, 1]) {
      const arm = new THREE.CapsuleGeometry(0.045, 0.24, 2, 6);
      if (armsUp) arm.rotateZ(sx * -2.75).translate(sx * 0.24, 0.8, 0);
      else arm.rotateZ(sx * 0.22).translate(sx * 0.2, 0.45, 0);
      parts.push([arm, 1]);
    }
    return own(mergeColoured(parts));
  };
  const legs = own(mergeColoured([-1, 1].map((sx) => [new THREE.CylinderGeometry(0.05, 0.055, 0.32, 6).translate(sx * 0.075, 0.16, 0), 1] as [THREE.BufferGeometry, number])));
  const head = own(mergeColoured([
    [new THREE.SphereGeometry(0.13, 10, 8).scale(1, 1.12, 1).translate(0, 0.86, 0), 1],
    [new THREE.SphereGeometry(0.137, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, 0.875, -0.012), 0.22],
  ]));
  const hat = own(mergeColoured([
    [new THREE.CylinderGeometry(0.24, 0.24, 0.02, 14).translate(0, 0.95, 0), 1],
    [new THREE.CylinderGeometry(0.12, 0.14, 0.12, 12).translate(0, 1.01, 0), 0.92],
  ]));
  const shirtMat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const down = new THREE.InstancedMesh(torso(false), shirtMat, fans.length);
  const upMesh = new THREE.InstancedMesh(torso(true), shirtMat, fans.length);
  const legMesh = new THREE.InstancedMesh(legs, own(new THREE.MeshLambertMaterial({ vertexColors: true })), fans.length);
  const heads = new THREE.InstancedMesh(head, own(new THREE.MeshLambertMaterial({ vertexColors: true })), fans.length);
  const hats = new THREE.InstancedMesh(hat, own(new THREE.MeshLambertMaterial({ vertexColors: true })), fans.length);
  // Each side's colours, and bright summer ones among them.
  const shirts = [["#ff7a1a", "#ff7a1a", "#ffffff", "#ffd23f", "#ff5c8a"], ["#16b3c9", "#16b3c9", "#ffffff", "#7bd389", "#3a6fd8"]];
  const skins = ["#f1d2bd", "#e6b896", "#c98f68", "#7a4a32", "#f4dcc9", "#9c6646"];
  const hatColours = ["#e8d39a", "#ffffff", "#ff5c8a", "#1fb6d6"];
  const c = new THREE.Color();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), none = new THREE.Vector3(0, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const hatted = fans.map(() => r() < 0.3);
  const place = (i: number, lift: number, armsUp: boolean) => {
    const f = fans[i];
    q.setFromAxisAngle(up, f.yaw);
    m.compose(v.set(f.x, f.y + lift, f.z), q, one);
    legMesh.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
    (armsUp ? upMesh : down).setMatrixAt(i, m);
    if (hatted[i]) hats.setMatrixAt(i, m);
    m.compose(v, q, none);
    (armsUp ? down : upMesh).setMatrixAt(i, m);
    if (!hatted[i]) hats.setMatrixAt(i, m);
  };
  fans.forEach((f, i) => {
    place(i, 0, false);
    c.set(shirts[f.team][Math.floor(r() * 5)]);
    down.setColorAt(i, c);
    upMesh.setColorAt(i, c);
    legMesh.setColorAt(i, c.set(r() < 0.5 ? skins[Math.floor(r() * 6)] : ["#2c3e6b", "#f2efe6", "#3a3a3a"][Math.floor(r() * 3)]));
    heads.setColorAt(i, c.set(skins[Math.floor(r() * 6)]));
    hats.setColorAt(i, c.set(hatColours[Math.floor(r() * 4)]));
  });
  const crowd = [down, upMesh, legMesh, heads, hats];
  for (const im of crowd) { im.frustumCulled = false; group.add(im); }

  let t = 0;
  const jump: [number, number] = [0, 0];
  return {
    lamps,
    cheer: (team) => { jump[team] = 3; },
    update: (dt) => {
      t += dt;
      if (jump[0] <= 0 && jump[1] <= 0) return;
      for (let i = 0; i < fans.length; i++) {
        const k = jump[fans[i].team];
        place(i, k > 0 ? Math.abs(Math.sin(t * 9 + fans[i].ph)) * 0.38 * Math.min(1, k) : 0, k > 0);
      }
      for (const im of crowd) im.instanceMatrix.needsUpdate = true;
      for (const s of [0, 1] as const) if (jump[s] > 0) jump[s] = Math.max(0, jump[s] - dt);
    },
  };
}

/* ------------------------------------------------------------------ scenery */

type Boat = { g: THREE.Group; x: number; z: number; v: number; ph: number };

/** Palms: the only thing on the beach besides the pitch and the stands. */
function scenery(group: THREE.Group, own: Own): Boat[] {
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const trunk = own(new THREE.MeshLambertMaterial({ color: "#8a6a43" }));
  const leaf = own(new THREE.MeshLambertMaterial({ color: "#3d8f45", side: THREE.DoubleSide }));
  const leafB = own(new THREE.MeshLambertMaterial({ color: "#5aa84c", side: THREE.DoubleSide }));
  const palm = (x: number, z: number, h: number, lean: number, yaw: number) => {
    const g = new THREE.Group();
    // A curved trunk: segments leaning more and more.
    let px = 0, py = 0;
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const l = h / segs, a = lean * (k / segs) * 1.6;
      const s = new THREE.Mesh(own(new THREE.CylinderGeometry(0.17 - k * 0.012, 0.21 - k * 0.012, l, 7)), trunk);
      s.position.set(px + Math.sin(a) * l / 2, py + Math.cos(a) * l / 2, 0);
      s.rotation.z = -a;
      g.add(s);
      px += Math.sin(a) * l; py += Math.cos(a) * l;
    }
    for (let k = 0; k < 9; k++) {
      const l = new THREE.Mesh(own(new THREE.PlaneGeometry(0.8, 3.2, 1, 4)), k % 2 ? leaf : leafB);
      const pa = l.geometry.getAttribute("position");
      for (let i = 0; i < pa.count; i++) {
        const u = (pa.getY(i) + 1.6) / 3.2;
        pa.setZ(i, -u * u * 1.5);
        pa.setX(i, pa.getX(i) * (1 - u * 0.7));
      }
      l.geometry.translate(0, 1.6, 0);
      l.rotation.set(-1.05 - (k % 3) * 0.12, (k / 9) * Math.PI * 2, 0, "YXZ");
      l.position.set(px, py, 0);
      g.add(l);
    }
    // Coconuts.
    for (let k = 0; k < 3; k++) {
      const n = new THREE.Mesh(own(new THREE.SphereGeometry(0.12, 8, 6)), own(new THREE.MeshLambertMaterial({ color: "#5b3a1e" })));
      n.position.set(px + Math.cos(k * 2.1) * 0.18, py - 0.15, Math.sin(k * 2.1) * 0.18);
      g.add(n);
    }
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    add(g);
  };
  for (const [x, z, h, l, y] of [
    [-HALF_L - 7, -HALF_W - 6, 8.5, 0.25, 0.3], [-HALF_L - 11, -HALF_W - 2, 7.2, 0.3, 2.2], [HALF_L + 8, -HALF_W - 7, 9, 0.22, 2.8],
    [HALF_L + 12, -HALF_W - 1, 7.5, 0.28, 1.2], [-9, -HALF_W - 11, 8, 0.2, 0.9], [11, -HALF_W - 12, 9.5, 0.18, 2.5],
    [-32, -HALF_W - 9, 10, 0.2, 1.7], [34, -HALF_W - 8, 8.5, 0.25, 0.4], [-HALF_L - 8, HALF_W + 4, 7.5, 0.3, 0.6], [HALF_L + 9, HALF_W + 5, 8, 0.25, 2.4],
  ]) palm(x, z, h, l, y);

  // Nothing else on the beach: the sea, the palms and the stands behind the goals.
  return [];
}

/* -------------------------------------------------------------------- arena */

export type Stadium = {
  group: THREE.Group;
  light: Light;
  cheer: (team: 0 | 1) => void;
  /** The ball went into this end's net, at this height and across position, this hard. */
  netHit: (end: 1 | -1, y: number, z: number, speed: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

export function makeStadium(): Stadium {
  const group = new THREE.Group();
  const disposable: { dispose: () => void }[] = [];
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const own: Own = (x) => { disposable.push(x); return x; };

  const sky = own(skyTexture());
  // The sky turned so that its warmest part (the middle of the texture) is behind the sun.
  const dome = add(new THREE.Mesh(own(new THREE.SphereGeometry(420, 32, 16)), own(new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }))));
  dome.rotation.y = Math.atan2(SUN_SKY.x, SUN_SKY.z) - Math.PI / 2;
  add(sunSprite(own));

  const ground = groundMaterial();
  own(ground.mat);
  const plane = own(new THREE.PlaneGeometry(900, 700, 1, 1).rotateX(-Math.PI / 2));
  add(new THREE.Mesh(plane, ground.mat));

  const netTex = own(netTexture());
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.anisotropy = 4;
  const nets: Record<string, Net> = { "1": goal(1, group, netTex, own), "-1": goal(-1, group, netTex, own) };

  const flagSet = flags(group, own);
  const crowd = grandstands(group, own);
  const boats = scenery(group, own);

  let t = 0;
  const lampColour = new THREE.Color();
  return {
    group,
    light: LIGHT,
    cheer: (team) => crowd.cheer(team),
    netHit: (end, y, z, speed) => {
      const nt = nets[String(end)];
      nt.y = y; nt.z = end > 0 ? z : -z;
      nt.vel = Math.min(speed, 30) * 0.16;
    },
    update: (dt) => {
      t += dt;
      ground.time.value = t;
      flagSet.update(t);
      crowd.update(dt);
      for (const b of boats) {
        b.x += b.v * dt;
        b.g.position.set(b.x, Math.sin(t * 0.9 + b.ph) * 0.12, b.z);
        b.g.rotation.z = Math.sin(t * 0.7 + b.ph) * 0.05;
      }
      // The lamps flicker, warm.
      const n = crowd.lamps.count;
      if (Math.floor(t * 6) !== Math.floor((t - dt) * 6)) {
        for (let i = 0; i < n; i++) crowd.lamps.setColorAt(i, lampColour.set("#ffd890").multiplyScalar(0.85 + 0.15 * Math.sin(t * 3 + i * 1.7)));
        crowd.lamps.instanceColor!.needsUpdate = true;
      }
      for (const nt of [nets["1"], nets["-1"]]) {
        nt.vel += (-nt.force * 90 - nt.vel * 7) * dt;
        nt.force += nt.vel * dt;
        nt.uniform.value.set(nt.y, nt.z, nt.force, Math.max(nt.force, 0) * -0.25);
      }
    },
    dispose: () => disposable.forEach((d) => d.dispose()),
  };
}
