/** The ground of «Аркада 4 на 4»: a small grass pitch with its lines painted
 * in, LED boards all round it at the lines (the ball comes off them, they
 * flash), two small goals whose nets take the ball, and the stands of «Ферги
 * Тайм» close round it. All static but the nets, the boards and the crowd. */
import * as THREE from "three";

import { NET_TILE, daySkyTexture, ledTexture, netTexture } from "@/components/freeKick3d/textures";
import stadiumArt from "@/assets/arcade/stadium.webp";
import { makeCrowd } from "@/components/match3d/crowd";
import { BOX_D, BOX_HALF, GOAL_H, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH } from "@/lib/arcade/core";

import type { MatchAssets } from "./assets";

/** Where the sun is (a direction): the shadows on the grass fall from it. */
export const SUN = new THREE.Vector3(-0.42, 1, 0.34);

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
  const stripes = own(new THREE.MeshLambertMaterial({ color: "#f7f7f4" }));
  const red = stripes;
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
  mat.customProgramCacheKey = () => "arcade-net";
  const net = new THREE.Mesh(geo, mat);
  net.frustumCulled = false;
  net.renderOrder = 2;
  g.add(net);
  group.add(g);
  return { uniform, force: 0, vel: 0, y: 1, z: 0 };
}

/** Grass with mown bands and chalk lines (centre circle, the keepers' boxes). */
function pitchMaterial(grass: THREE.Texture) {
  const mat = new THREE.MeshLambertMaterial({ map: grass, color: "#ffffff" });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = ("varying highp vec2 vArWorld;\n" + sh.vertexShader).replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvArWorld = position.xz;",
    );
    sh.fragmentShader = (`varying highp vec2 vArWorld;
float arBox(vec2 p, vec2 c, vec2 h) {
  vec2 q = abs(p - c) - h;
  return abs(length(max(q, 0.)) + min(max(q.x, q.y), 0.));
}
float arLines(vec2 w) {
  vec2 a = abs(w);
  float d = arBox(a, vec2(0.), vec2(${(HALF_L - 0.1).toFixed(3)}, ${(HALF_W - 0.1).toFixed(3)}));
  d = min(d, a.y < ${HALF_W.toFixed(3)} ? a.x : 1e3);
  d = min(d, abs(length(a) - 3.2));
  d = min(d, length(a) - .12);
  d = min(d, arBox(a, vec2(${(HALF_L - 0.1 - BOX_D / 2).toFixed(3)}, 0.), vec2(${(BOX_D / 2).toFixed(3)}, ${BOX_HALF.toFixed(3)})));
  return d;
}
` + sh.fragmentShader).replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       vec2 w = vArWorld;
       float inside = step(abs(w.x), ${(HALF_L + 0.5).toFixed(3)}) * step(abs(w.y), ${(HALF_W + 0.5).toFixed(3)});
       float band = step(.5, fract((w.x + ${HALF_L.toFixed(3)}) / 6.));
       float patchy = texture2D(map, vMapUv * .083).g;
       vec3 turf = mix(vec3(.24, .34, .2), mix(vec3(.4, .6, .3), vec3(.46, .68, .34), band), inside);
       turf *= .86 + patchy * .5;
       diffuseColor.rgb = diffuseColor.rgb * 1.95 * turf;
       float d = arLines(w);
       float aa = max(fwidth(d), .002);
       float paint = 1. - smoothstep(.07 - aa, .07 + aa, d);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .93, .86), paint * .85 * inside);`,
    );
  };
  mat.customProgramCacheKey = () => "arcade-pitch";
  return mat;
}

export type Stadium = {
  group: THREE.Group;
  cheer: (team: 0 | 1) => void;
  /** The ball went into this end's net, at this height and across position, this hard. */
  netHit: (end: 1 | -1, y: number, z: number, speed: number) => void;
  /** The ball hit the boards here: they flash. */
  boardHit: (x: number, z: number, speed: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const BOARD_H = 0.9;
const BOARD_D = 0.25;
const PIECE = 4;

export function makeStadium(assets: Pick<MatchAssets, "grass" | "fans">, colours: readonly [string, string]): Stadium {
  const group = new THREE.Group();
  const disposable: { dispose: () => void }[] = [];
  const add = <T extends THREE.Object3D>(o: T) => { group.add(o); return o; };
  const own = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T) => { disposable.push(x); return x; };

  const sky = own(daySkyTexture());
  add(new THREE.Mesh(own(new THREE.SphereGeometry(420, 24, 16)), own(new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }))));

  const grass = own(assets.grass.clone());
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.repeat.set(16, 12);
  grass.anisotropy = 8;
  grass.needsUpdate = true;
  const ground = add(new THREE.Mesh(own(new THREE.PlaneGeometry(110, 80)), own(pitchMaterial(grass))));
  ground.geometry.rotateX(-Math.PI / 2);

  const netTex = own(netTexture());
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.anisotropy = 4;
  const nets: Record<string, Net> = { "1": goal(1, group, netTex, own), "-1": goal(-1, group, netTex, own) };

  // The boards: LED panels end to end on the lines, the goal mouths open.
  const texts = [["VICTOR FC", "#ffffff"], ["АРКАДА 4 НА 4", "#7cd1ff"], ["СУПЕРУДАР ⚡", "#ffd23f"]] as const;
  const faces = texts.map(([t, c]) => {
    const tex = own(ledTexture(t, c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(PIECE / 8, 1);
    return tex;
  });
  const back = own(new THREE.MeshLambertMaterial({ color: "#1a2433" }));
  const flashes: { mat: THREE.MeshBasicMaterial; x: number; z: number; k: number }[] = [];
  const piece = (x0: number, z0: number, x1: number, z1: number, n: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const face = own(new THREE.MeshBasicMaterial({ map: faces[n % faces.length], toneMapped: false, color: "#ffffff" }));
    // Box faces: +x, −x, +y, −y, +z, −z; the −z one is the panel, turned to the pitch.
    const m = add(new THREE.Mesh(own(new THREE.BoxGeometry(len, BOARD_H, BOARD_D)), [back, back, back, back, back, face]));
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    m.position.set(cx, BOARD_H / 2, cz);
    m.rotation.y = x0 === x1 ? (cx > 0 ? Math.PI / 2 : -Math.PI / 2) : cz > 0 ? 0 : Math.PI;
    flashes.push({ mat: face, x: cx, z: cz, k: 0 });
  };
  let n = 0;
  const bz = HALF_W + BOARD_D / 2, bx = HALF_L + BOARD_D / 2;
  for (const z of [-1, 1]) for (let x = -HALF_L - BOARD_D; x < HALF_L + BOARD_D - 0.1; x += PIECE) piece(x, z * bz, Math.min(x + PIECE, HALF_L + BOARD_D), z * bz, n++);
  for (const x of [-1, 1]) {
    for (const [a, c] of [[-HALF_W, -GOAL_HALF - 0.2], [GOAL_HALF + 0.2, HALF_W]]) {
      for (let z = a; z < c - 0.1; z += PIECE) piece(x * bx, z, x * bx, Math.min(z + PIECE, c), n++);
    }
  }
  // Glass behind the goals, so the stands there don't swallow the picture.
  const fence = own(netTex.clone());
  fence.repeat.set((GOAL_HALF * 2 + 6) / NET_TILE.w, 3 / NET_TILE.h);
  fence.needsUpdate = true;
  const fenceMat = own(new THREE.MeshBasicMaterial({ map: fence, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  for (const x of [-1, 1]) {
    const f = add(new THREE.Mesh(own(new THREE.PlaneGeometry(GOAL_HALF * 2 + 6, 3)), fenceMat));
    f.rotation.y = Math.PI / 2;
    f.position.set(x * (HALF_L + NET_DEPTH + 0.5), 1.5, 0);
  }

  // The stands: a rectangle of terraces close round the boards.
  const crowd = makeCrowd(assets.fans, colours);
  disposable.push({ dispose: crowd.dispose });
  const terrace = (a0: number, b0: number, y0: number, a1: number, b1: number, y1: number, rows: number) => {
    const pos: number[] = [], uv: number[] = [], index: number[] = [];
    const ring = (a: number, b: number) => [[-a, -b], [a, -b], [a, b], [-a, b], [-a, -b]];
    const r0 = ring(a0, b0), r1 = ring(a1, b1);
    let u = 0;
    for (let i = 0; i < 4; i++) {
      const len = Math.hypot(r0[i + 1][0] - r0[i][0], r0[i + 1][1] - r0[i][1]);
      const k = pos.length / 3;
      pos.push(r0[i][0], y0, r0[i][1], r0[i + 1][0], y0, r0[i + 1][1], r1[i][0], y1, r1[i][1], r1[i + 1][0], y1, r1[i + 1][1]);
      uv.push(u, 0, u + len / 56, 0, u, rows, u + len / 56, rows);
      u += len / 56;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const geo = own(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return geo;
  };
  // No modelled stands: a painted panorama of the home end all round, the
  // crowd as a picture (4:1, its ends meet), its dark rail on the grass.
  void terrace;
  const paint = own(new THREE.TextureLoader().load(stadiumArt));
  paint.colorSpace = THREE.SRGBColorSpace;
  paint.wrapS = THREE.RepeatWrapping;
  paint.anisotropy = 8;
  // The picture is ~7.6 m tall up the slope, so a painted fan stands about as
  // tall as a footballer; four times as wide, it spans 30.5 m, and `terrace`
  // counts 56 m to a unit.
  paint.repeat.set(56 / 30.5, 1);
  const wall = add(new THREE.Mesh(terrace(HALF_L + 3.5, HALF_W + 3.5, -0.4, HALF_L + 6, HALF_W + 6, 6.8, 1),
    own(new THREE.MeshBasicMaterial({ map: paint, side: THREE.DoubleSide, toneMapped: false, fog: false }))));
  wall.renderOrder = 0;
  return {
    group,
    cheer: crowd.cheer,
    netHit: (end, y, z, speed) => {
      const nt = nets[String(end)];
      nt.y = y; nt.z = end > 0 ? z : -z;
      nt.vel = Math.min(speed, 30) * 0.16;
    },
    boardHit: (x, z, speed) => {
      let best = flashes[0], top = 1e9;
      for (const f of flashes) {
        const d = (f.x - x) ** 2 + (f.z - z) ** 2;
        if (d < top) { top = d; best = f; }
      }
      best.k = Math.min(1, best.k + speed * 0.08);
    },
    update: (dt) => {
      for (const nt of [nets["1"], nets["-1"]]) {
        nt.vel += (-nt.force * 90 - nt.vel * 7) * dt;
        nt.force += nt.vel * dt;
        nt.uniform.value.set(nt.y, nt.z, nt.force, Math.max(nt.force, 0) * -0.25);
      }
      faces.forEach((t, i) => { t.offset.x += dt * (i % 2 ? 0.06 : -0.06); });
      for (const f of flashes) {
        if (f.k <= 0) continue;
        f.k = Math.max(0, f.k - dt * 2.5);
        f.mat.color.setRGB(1 + f.k * 2, 1 + f.k * 1.6, 1 + f.k * 0.6);
      }
      crowd.update(dt);
    },
    dispose: () => disposable.forEach((d) => d.dispose()),
  };
}
