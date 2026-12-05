/** The beach of «Хрюкбол»: a sand pitch with rope lines, inflatable boards
 * all round it (the ball comes off them), small goals with nets, tall nets
 * behind them, the sea along the far side, palms and umbrellas. All static
 * but the nets and the waves. */
import * as THREE from "three";

import { NET_TILE, daySkyTexture, netTexture } from "@/components/freeKick3d/textures";
import { BOX_D, BOX_HALF, GOAL_H, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH } from "@/lib/pigball/core";

/** Where the sun is (a direction): the shadows on the sand fall from it. */
export const SUN = new THREE.Vector3(-0.42, 1, 0.34);

/** Where the sand meets the water (z), beyond the far boards. */
const SHORE = -HALF_W - 13;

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

function goal(side: 1 | -1, group: THREE.Group, tex: THREE.Texture, own: <T extends THREE.BufferGeometry | THREE.Material>(x: T) => T): Net {
  const g = new THREE.Group();
  g.position.x = side * HALF_L;
  if (side < 0) g.rotation.y = Math.PI;
  // Posts in stripes, like a beach goal.
  const stripes = own(new THREE.MeshLambertMaterial({ color: "#ffffff" }));
  const red = own(new THREE.MeshLambertMaterial({ color: side > 0 ? "#ff4f7b" : "#1fb6d6" }));
  const tube = (len: number) => own(new THREE.CylinderGeometry(POST, POST, len, 10));
  for (const z of [-1, 1]) {
    const bands = 5;
    for (let k = 0; k < bands; k++) {
      const seg = (GOAL_H + POST) / bands;
      const m = new THREE.Mesh(tube(seg), k % 2 ? stripes : red);
      m.position.set(POST, seg * (k + 0.5), z * (GOAL_HALF + POST));
      g.add(m);
    }
  }
  const bar = new THREE.Mesh(tube(GOAL_HALF * 2 + POST * 3), red);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(POST, GOAL_H + POST, 0);
  g.add(bar);
  const hw = GOAL_HALF + POST;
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

/** Sand with ripples, footprints of the day and rope lines; the sea past the shore. */
function sandMaterial() {
  const mat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  const time = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = ("varying highp vec2 vPbWorld;\n" + sh.vertexShader).replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvPbWorld = position.xz;",
    );
    sh.fragmentShader = (`varying highp vec2 vPbWorld;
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
  float d = pbBox(a, vec2(0.), vec2(${(HALF_L - 0.08).toFixed(3)}, ${(HALF_W - 0.6).toFixed(3)}));
  d = min(d, a.y < ${(HALF_W - 0.6).toFixed(3)} ? a.x : 1e3);
  d = min(d, abs(length(a) - 3.));
  d = min(d, pbBox(a, vec2(${(HALF_L - 0.08 - BOX_D / 2).toFixed(3)}, 0.), vec2(${(BOX_D / 2).toFixed(3)}, ${BOX_HALF.toFixed(3)})));
  return d;
}
` + sh.fragmentShader).replace(
      "#include <map_fragment>",
      `vec2 w = vPbWorld;
       float grain = pbNoise(w * 9.) * .5 + pbNoise(w * 2.3) * .35 + pbNoise(w * .35) * .5;
       float ripple = sin(w.x * 2.1 + pbNoise(w * .5) * 4.) * .5 + .5;
       vec3 sand = mix(vec3(.80, .64, .42), vec3(.88, .74, .52), grain * .7) * (.92 + ripple * .06);
       // Kicked up and trodden inside the boards.
       float inside = step(abs(w.x), ${HALF_L.toFixed(3)}) * step(abs(w.y), ${HALF_W.toFixed(3)});
       sand *= mix(1., .9 + pbNoise(w * 4.) * .1, inside);
       // Wet sand, then the sea.
       float shore = ${SHORE.toFixed(3)} + sin(w.x * .21 + uTime * .6) * .6 + sin(w.x * .05 - uTime * .3) * 1.2;
       float wet = smoothstep(shore + 4., shore, w.y);
       sand = mix(sand, vec3(.70, .58, .40), wet * .8);
       float sea = smoothstep(shore + .3, shore - .3, w.y);
       float far = clamp((shore - w.y) / 140., 0., 1.);
       vec3 water = mix(vec3(.18, .74, .78), vec3(.05, .36, .62), pow(far, .45));
       float glint = pbNoise(vec2(w.x * .35 + uTime * .4, w.y * 1.2 - uTime * .25));
       water += vec3(.5) * smoothstep(.78, .95, glint) * (1. - far);
       float foam = smoothstep(.6, 0., abs(w.y - shore - .1)) * (.6 + .4 * sin(w.x * 1.3 + uTime * 2.));
       vec3 c = mix(sand, water, sea);
       c = mix(c, vec3(1.), clamp(foam, 0., 1.) * .8);
       // Rope lines pegged into the sand.
       float d = pbLines(w);
       float aa = max(fwidth(d), .002);
       float rope = 1. - smoothstep(.06 - aa, .06 + aa, d);
       c = mix(c, vec3(.16, .38, .86), rope * .9 * (1. - sea));
       diffuseColor.rgb = c;`,
    );
  };
  mat.customProgramCacheKey = () => "pigball-sand";
  return { mat, time };
}

export type Stadium = {
  group: THREE.Group;
  cheer: (team: 0 | 1) => void;
  /** The ball went into this end's net, at this height and across position, this hard. */
  netHit: (end: 1 | -1, y: number, z: number, speed: number) => void;
  /** The ball hit the boards here: they wobble. */
  boardHit: (x: number, z: number, speed: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const BOARD_COLOURS = ["#ff5c8a", "#ffd23f", "#2ec4e6", "#ffffff"];

export function makeStadium(): Stadium {
  const group = new THREE.Group();
  const disposable: { dispose: () => void }[] = [];
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const own = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T) => { disposable.push(x); return x; };

  const sky = own(daySkyTexture());
  add(new THREE.Mesh(own(new THREE.SphereGeometry(420, 24, 16)), own(new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }))));

  const sand = sandMaterial();
  own(sand.mat);
  const ground = add(new THREE.Mesh(own(new THREE.PlaneGeometry(700, 500, 1, 1)), sand.mat));
  ground.geometry.rotateX(-Math.PI / 2);

  const netTex = own(netTexture());
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.anisotropy = 4;
  const nets: Record<string, Net> = { "1": goal(1, group, netTex, own), "-1": goal(-1, group, netTex, own) };

  // The inflatable boards: fat tubes in beach colours, end to end.
  const boardMats = BOARD_COLOURS.map((c) => own(new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.12 })));
  const R = 0.32;
  const wobble: { mesh: THREE.Mesh; x: number; z: number; v: number; k: number; y: number }[] = [];
  const tube = (x0: number, z0: number, x1: number, z1: number, k: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const m = add(new THREE.Mesh(own(new THREE.CapsuleGeometry(R, Math.max(0.01, len - R * 2), 6, 12)), boardMats[k % boardMats.length]));
    m.rotation.z = Math.PI / 2;
    m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    m.position.set((x0 + x1) / 2, R, (z0 + z1) / 2);
    wobble.push({ mesh: m, x: m.position.x, z: m.position.z, v: 0, k: 0, y: R });
  };
  const PIECE = 3;
  let n = 0;
  for (const z of [-1, 1]) {
    const zz = z * (HALF_W + R);
    for (let x = -HALF_L - R; x < HALF_L + R - 0.1; x += PIECE) tube(x, zz, Math.min(x + PIECE, HALF_L + R), zz, n++);
  }
  for (const x of [-1, 1]) {
    const xx = x * (HALF_L + R);
    for (const [a, b] of [[-HALF_W, -GOAL_HALF - 0.2], [GOAL_HALF + 0.2, HALF_W]]) {
      for (let z = a; z < b - 0.1; z += PIECE) tube(xx, z, xx, Math.min(z + PIECE, b), n++);
    }
  }
  // Tall nets behind the goals, on poles, so nothing goes in the sea.
  const fence = own(netTex.clone());
  fence.repeat.set((HALF_W * 2) / NET_TILE.w, 4.5 / NET_TILE.h);
  fence.needsUpdate = true;
  const fenceMat = own(new THREE.MeshBasicMaterial({ map: fence, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  const poleMat = own(new THREE.MeshLambertMaterial({ color: "#d9c7a0" }));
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

  // Palms, umbrellas and towels round the pitch, in fixed places.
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

  return {
    group,
    cheer: () => {},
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
    update: (dt) => {
      sand.time.value += dt;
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
        const sq = Math.max(0.6, 1 + w.k);
        w.mesh.scale.set(sq, 1, sq);
      }
    },
    dispose: () => disposable.forEach((d) => d.dispose()),
  };
}
