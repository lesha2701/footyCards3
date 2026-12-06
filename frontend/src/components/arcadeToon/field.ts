/** The cartoon ground of «Зверобол»: a striped pitch with chunky white
 * lines, padded boards in bright colours that wobble when the ball hits them,
 * goals with a drawn net that bulges, stepped stands of round little fans who
 * jump at a goal, a sky with fat clouds. Inked like the heroes. */
import * as THREE from "three";

import { BOX_D, BOX_HALF, GOAL_H, GOAL_HALF, HALF_L, HALF_W, NET_DEPTH, SIX_D, SIX_HALF } from "@/lib/arcade/core";

import { canvasTexture, ink, inked, merge, paint, toon } from "./toon";

export type Field = {
  group: THREE.Group;
  update: (dt: number) => void;
  /** The ball hit the boards here, this hard. */
  boardHit: (x: number, z: number, speed: number) => void;
  /** The net at this end (+1 / −1) took the ball. */
  netHit: (end: number) => void;
  /** A goal for this side: its fans jump. */
  cheer: (team: 0 | 1) => void;
  dispose: () => void;
};

const BOARD_H = 0.7;
const BOARD_T = 0.22;
const SEG = 3;
/** A fan's size and his room on the bench (m). */
const FAN = 1.35;
const FAN_GAP = 0.95;
const PANELS = ["#ffd23f", "#e63946", "#2f6fe4", "#ffffff"];

type Board = { g: THREE.Group; wob: number; v: number; nx: number; nz: number };

/** The fans are little animals, five kinds, all facing +z: what is white takes the
 * fur colour of the instance, the eyes and the nose stay dark. */
const FUR = "#ffffff", MUZZLE = "#fff1dc", DARK = "#1b1420";
const KINDS: { fur: string[]; head: () => THREE.BufferGeometry }[] = [
  { // a bear: round ears, a light muzzle
    fur: ["#a0663a", "#7a4a2a", "#c98a4e"],
    head: () => merge([
      paint(new THREE.SphereGeometry(0.2, 12, 10), FUR),
      ...[-1, 1].map((s) => paint(new THREE.SphereGeometry(0.075, 8, 6), FUR, { p: [s * 0.14, 0.15, -0.02] })),
      paint(new THREE.SphereGeometry(0.085, 8, 6), MUZZLE, { p: [0, -0.05, 0.16], s: [1.2, 0.85, 0.8] }),
    ]),
  },
  { // a bunny: long ears
    fur: ["#ffffff", "#d9d4e4", "#c9b8a0"],
    head: () => merge([
      paint(new THREE.SphereGeometry(0.19, 12, 10), FUR),
      ...[-1, 1].map((s) => paint(new THREE.CapsuleGeometry(0.045, 0.22, 4, 8), FUR, { p: [s * 0.075, 0.3, -0.02], r: [0, 0, -s * 0.18] })),
      paint(new THREE.SphereGeometry(0.06, 8, 6), MUZZLE, { p: [0, -0.06, 0.16] }),
    ]),
  },
  { // a cat: pointed ears
    fur: ["#f08a2c", "#8e939e", "#3a3440"],
    head: () => merge([
      paint(new THREE.SphereGeometry(0.2, 12, 10), FUR, { s: [1.08, 0.95, 1] }),
      ...[-1, 1].map((s) => paint(new THREE.ConeGeometry(0.08, 0.16, 4), FUR, { p: [s * 0.12, 0.2, 0], r: [0, Math.PI / 4, -s * 0.35] })),
      paint(new THREE.SphereGeometry(0.06, 8, 6), MUZZLE, { p: [0, -0.06, 0.17], s: [1.4, 0.8, 0.7] }),
    ]),
  },
  { // a mouse: big round ears
    fur: ["#9aa0ab", "#c7c2bb", "#6f6a75"],
    head: () => merge([
      paint(new THREE.SphereGeometry(0.18, 12, 10), FUR),
      ...[-1, 1].map((s) => paint(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 14), FUR, { p: [s * 0.16, 0.17, -0.03], r: [Math.PI / 2, 0, -s * 0.5] })),
      paint(new THREE.ConeGeometry(0.07, 0.14, 8), MUZZLE, { p: [0, -0.03, 0.2], r: [Math.PI / 2, 0, 0] }),
    ]),
  },
  { // a piglet: a snout and flop ears
    fur: ["#ffb3c1", "#f59aae", "#ffd0d8"],
    head: () => merge([
      paint(new THREE.SphereGeometry(0.2, 12, 10), FUR),
      ...[-1, 1].map((s) => paint(new THREE.ConeGeometry(0.075, 0.14, 4), FUR, { p: [s * 0.13, 0.17, 0.02], r: [0.5, Math.PI / 4, -s * 0.5] })),
      paint(new THREE.CylinderGeometry(0.075, 0.08, 0.07, 12), MUZZLE, { p: [0, -0.04, 0.2], r: [Math.PI / 2, 0, 0] }),
    ]),
  },
];
/** Eyes (and a nose) on every head: dark, so the fur tint leaves them dark. */
function face(kind: number): THREE.BufferGeometry[] {
  const nose = kind === 4 ? [] : [paint(new THREE.SphereGeometry(0.03, 6, 5), DARK, { p: [0, kind === 3 ? -0.03 : -0.02, kind === 3 ? 0.27 : 0.23] })];
  return [...[-1, 1].map((s) => paint(new THREE.SphereGeometry(0.032, 6, 5), DARK, { p: [s * 0.075, 0.04, 0.17] })), ...nose];
}

function boardTexture(bg: string): THREE.Texture {
  return canvasTexture(256, 64, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 256, 64);
    const dark = bg === "#ffffff" || bg === "#ffd23f";
    // A white piping round the pad, then the name.
    c.strokeStyle = dark ? "#1b1420" : "#ffffff";
    c.globalAlpha = 0.35;
    c.lineWidth = 4;
    c.strokeRect(6, 6, 244, 52);
    c.globalAlpha = 1;
    c.font = "900 34px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 6;
    c.strokeStyle = dark ? "#1b1420" : "#ffffff";
    c.fillStyle = dark ? "#e63946" : "#1b1420";
    c.strokeText("VICTOR FC", 128, 34);
    c.fillText("VICTOR FC", 128, 34);
  });
}

export function makeField(): Field {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];

  // Sand round the pitch, then the grass in stripes.
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(120, 90), new THREE.MeshBasicMaterial({ color: "#7fc35a" }));
  sand.rotation.x = -Math.PI / 2;
  sand.position.y = -0.02;
  group.add(sand);
  const stripes: THREE.BufferGeometry[] = [];
  const n = 12;
  for (let k = 0; k < n; k++) {
    const w = (HALF_L * 2 + 2) / n;
    stripes.push(paint(new THREE.PlaneGeometry(w, HALF_W * 2 + 2), k % 2 ? "#5cc14a" : "#4fb03f", { p: [-HALF_L - 1 + w * (k + 0.5), 0, 0], r: [-Math.PI / 2, 0, 0] }));
  }
  const grass = new THREE.Mesh(merge(stripes), new THREE.MeshBasicMaterial({ vertexColors: true }));
  group.add(grass);

  // The lines, fat, a little off the grass.
  const lines: THREE.BufferGeometry[] = [];
  const W = 0.14, Y = 0.01, WHITE = "#ffffff";
  const bar = (x0: number, z0: number, x1: number, z1: number) => {
    const l = Math.hypot(x1 - x0, z1 - z0);
    lines.push(paint(new THREE.PlaneGeometry(l + W, W), WHITE, { p: [(x0 + x1) / 2, Y, (z0 + z1) / 2], r: [-Math.PI / 2, 0, -Math.atan2(z1 - z0, x1 - x0)] }));
  };
  bar(-HALF_L, -HALF_W, HALF_L, -HALF_W); bar(-HALF_L, HALF_W, HALF_L, HALF_W);
  bar(-HALF_L, -HALF_W, -HALF_L, HALF_W); bar(HALF_L, -HALF_W, HALF_L, HALF_W);
  bar(0, -HALF_W, 0, HALF_W);
  for (const e of [-1, 1]) {
    const x = e * HALF_L;
    bar(x, -BOX_HALF, x - e * BOX_D, -BOX_HALF); bar(x, BOX_HALF, x - e * BOX_D, BOX_HALF); bar(x - e * BOX_D, -BOX_HALF, x - e * BOX_D, BOX_HALF);
    bar(x, -SIX_HALF, x - e * SIX_D, -SIX_HALF); bar(x, SIX_HALF, x - e * SIX_D, SIX_HALF); bar(x - e * SIX_D, -SIX_HALF, x - e * SIX_D, SIX_HALF);
  }
  lines.push(paint(new THREE.RingGeometry(3.2 - W / 2, 3.2 + W / 2, 48), WHITE, { p: [0, Y, 0], r: [-Math.PI / 2, 0, 0] }));
  lines.push(paint(new THREE.CircleGeometry(0.22, 16), WHITE, { p: [0, Y, 0], r: [-Math.PI / 2, 0, 0] }));
  group.add(new THREE.Mesh(merge(lines), new THREE.MeshBasicMaterial({ vertexColors: true })));

  // The boards: padded panels with the club's name and a soft roll on top, laid
  // in equal sections from each corner to the goal posts, a round post at every
  // corner. Each section wobbles on its own.
  const boards: Board[] = [];
  const mats = PANELS.map((c) => {
    const tex = boardTexture(c);
    own.push(tex);
    return new THREE.MeshToonMaterial({ map: tex, gradientMap: toon().gradientMap });
  });
  const ROLL = BOARD_T * 0.62;
  const rollMat = toon("#1b1420");
  const inkLine = ink(0.03);
  const geos = new Map<number, { panel: THREE.BufferGeometry; roll: THREE.BufferGeometry }>();
  const geoOf = (len: number) => {
    const key = Math.round(len * 100);
    let g = geos.get(key);
    if (!g) {
      g = {
        panel: new THREE.BoxGeometry(len - 0.08, BOARD_H, BOARD_T),
        roll: new THREE.CylinderGeometry(ROLL, ROLL, len - 0.08, 12).rotateZ(Math.PI / 2),
      };
      geos.set(key, g);
    }
    return g;
  };
  const addBoard = (x: number, z: number, len: number, along: "x" | "z", nx: number, nz: number, k: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const body = new THREE.Group();
    // Facing the pitch.
    body.rotation.y = along === "z" ? (nx < 0 ? -Math.PI / 2 : Math.PI / 2) : nz > 0 ? 0 : Math.PI;
    const { panel, roll } = geoOf(len);
    const m = new THREE.Mesh(panel, mats[k % mats.length]);
    m.position.y = BOARD_H / 2;
    const r = new THREE.Mesh(roll, rollMat);
    r.position.y = BOARD_H + ROLL * 0.4;
    for (const part of [m, r]) {
      const line = new THREE.Mesh(part.geometry, inkLine);
      line.position.copy(part.position);
      body.add(part, line);
    }
    g.add(body);
    group.add(g);
    boards.push({ g, wob: 0, v: 0, nx, nz });
  };
  const OUT = BOARD_T / 2 + 0.05;
  const run = (from: number, to: number, put: (at: number, len: number) => void) => {
    const n = Math.max(1, Math.round((to - from) / SEG));
    const len = (to - from) / n;
    for (let i = 0; i < n; i++) put(from + len * (i + 0.5), len);
  };
  let k = 0;
  for (const side of [-1, 1]) {
    run(-HALF_L, HALF_L, (x, len) => addBoard(x, side * (HALF_W + OUT), len, "x", 0, -side, k++));
    for (const half of [-1, 1]) {
      const post = GOAL_HALF + 0.2;
      run(post, HALF_W, (z, len) => addBoard(side * (HALF_L + OUT), half * z, len, "z", -side, 0, k++));
    }
  }
  const pillars: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = sx * (HALF_L + OUT), pz = sz * (HALF_W + OUT);
    pillars.push(paint(new THREE.CylinderGeometry(0.3, 0.34, BOARD_H + 0.2, 16), "#ffffff", { p: [px, (BOARD_H + 0.2) / 2, pz] }));
    pillars.push(paint(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 16), "#e63946", { p: [px, BOARD_H * 0.55, pz] }));
    pillars.push(paint(new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#ffd23f", { p: [px, BOARD_H + 0.2, pz] }));
  }
  group.add(inked(merge(pillars), toon(), 0.03));

  // The goals: chunky white frames, a drawn net.
  const nets: { g: THREE.Group; v: number; d: number; end: number }[] = [];
  for (const end of [-1, 1]) {
    const g = new THREE.Group();
    g.position.x = end * HALF_L;
    if (end < 0) g.rotation.y = Math.PI;
    const p: THREE.BufferGeometry[] = [];
    const R = 0.1;
    for (const z of [-1, 1]) p.push(paint(new THREE.CylinderGeometry(R, R, GOAL_H + R, 12), "#ffffff", { p: [0, (GOAL_H + R) / 2, z * (GOAL_HALF + R)] }));
    p.push(paint(new THREE.CylinderGeometry(R, R, GOAL_HALF * 2 + R * 4, 12), "#ffffff", { p: [0, GOAL_H + R, 0], r: [Math.PI / 2, 0, 0] }));
    for (const z of [-1, 1]) p.push(paint(new THREE.CylinderGeometry(0.04, 0.04, NET_DEPTH, 8), "#e9e9f0", { p: [NET_DEPTH / 2, 0.04, z * (GOAL_HALF + R)], r: [0, 0, Math.PI / 2] }));
    g.add(inked(merge(p), toon(), 0.03));
    const net = new THREE.Group();
    const segs: number[] = [];
    const D = NET_DEPTH, H = GOAL_H, Z = GOAL_HALF + R;
    const step = 0.3;
    // The back sloping down from the bar, the sides, and the roof.
    const back = (u: number, v: number) => [D * (0.45 + 0.55 * (1 - v)), H * v, -Z + 2 * Z * u];
    for (let i = 0; i <= Math.round((2 * Z) / step); i++) {
      const u = i / Math.round((2 * Z) / step);
      segs.push(...back(u, 0), ...back(u, 1), ...back(u, 1), 0, H, -Z + 2 * Z * u);
    }
    for (let j = 0; j <= Math.round(H / step); j++) {
      const v = j / Math.round(H / step);
      segs.push(...back(0, v), ...back(1, v));
      for (const s of [-1, 1]) segs.push(0, H * v, s * Z, D * (0.45 + 0.55 * (1 - v)), H * v, s * Z);
    }
    for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) segs.push((D * i) / 5, 0, s * Z, ((D * i) / 5) * 0.45, H, s * Z);
    const ng = new THREE.BufferGeometry();
    ng.setAttribute("position", new THREE.Float32BufferAttribute(segs, 3));
    net.add(new THREE.LineSegments(ng, new THREE.LineBasicMaterial({ color: "#2a2333", transparent: true, opacity: 0.55 })));
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2 * Z, H), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    sheet.rotation.y = Math.PI / 2;
    sheet.position.set(D * 0.72, H / 2, 0);
    net.add(sheet);
    g.add(net);
    group.add(g);
    nets.push({ g: net, v: 0, d: 0, end });
  }

  // The stands: three tiers all round, little round fans in the club colours.
  const tiers: THREE.BufferGeometry[] = [];
  const fans: { x: number; y: number; z: number; team: 0 | 1; ph: number; yaw: number; kind: number; at: number }[] = [];
  const TIER = ["#ffe8a8", "#ffd27a", "#f5b85c"];
  const stand = (cx: number, cz: number, len: number, alongX: boolean, out: number) => {
    for (let t = 0; t < 3; t++) {
      const depth = 1.4, h = 0.9 + t * 0.9;
      const off = 2.4 + t * depth;
      const w = alongX ? len : depth, d = alongX ? depth : len;
      const px = alongX ? cx : cx + out * off, pz = alongX ? cz + out * off : cz;
      tiers.push(paint(new THREE.BoxGeometry(w, h, d), TIER[t], { p: [px, h / 2, pz] }));
      const count = Math.floor(len / FAN_GAP);
      for (let i = 0; i < count; i++) {
        const a = -len / 2 + 0.45 + i * FAN_GAP + (t % 2) * 0.35;
        if (Math.abs(a) > len / 2 - 0.3) continue;
        const team: 0 | 1 = (alongX ? cx + a : cx) < 0 ? 0 : 1;
        // Facing the pitch.
        const yaw = alongX ? (out > 0 ? Math.PI : 0) : out > 0 ? -Math.PI / 2 : Math.PI / 2;
        const kind = (fans.length * 7 + t * 3) % KINDS.length;
        fans.push({ x: alongX ? cx + a : px, y: h, z: alongX ? pz : cz + a, team, ph: Math.random() * 7, yaw, kind, at: 0 });
      }
    }
  };
  stand(0, HALF_W, HALF_L * 2 + 6, true, 1);
  stand(0, -HALF_W, HALF_L * 2 + 6, true, -1);
  stand(HALF_L, 0, HALF_W * 2 + 2, false, 1);
  // None behind the home goal: the camera always looks from that end.
  group.add(inked(merge(tiers), toon(), 0.04));

  const SHIRTS = [["#e63946", "#ffd23f", "#ffffff"], ["#2f6fe4", "#14306e", "#ffffff"]];
  const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.22, 4, 8);
  const bodies = new THREE.InstancedMesh(bodyGeo, toon("#ffffff"), fans.length);
  const bodyInk = new THREE.InstancedMesh(bodyGeo, ink(0.02), fans.length);
  const c = new THREE.Color();
  fans.forEach((f, i) => bodies.setColorAt(i, c.set(SHIRTS[f.team][i % 3])));
  const crowd: THREE.InstancedMesh[] = [bodies, bodyInk];
  // One instanced head per kind of animal, with its outline.
  const heads = KINDS.map((kind, n) => {
    const geo = merge([kind.head(), ...face(n)]);
    const mine = fans.filter((f) => f.kind === n);
    const mesh = new THREE.InstancedMesh(geo, toon(), mine.length);
    const line = new THREE.InstancedMesh(kind.head(), ink(0.02), mine.length);
    mine.forEach((f, i) => { f.at = i; mesh.setColorAt(i, c.set(kind.fur[(i * 5) % kind.fur.length])); });
    crowd.push(mesh, line);
    return { mesh, line };
  });
  for (const m of crowd) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }

  // The sky and its clouds.
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 7; i++) {
    const parts: THREE.BufferGeometry[] = [];
    for (let j = 0; j < 4; j++) parts.push(paint(new THREE.SphereGeometry(1.6 + (j % 2) * 0.7, 14, 10), "#ffffff", { p: [j * 1.7 - 2.5, (j % 2) * 0.7, 0], s: [1, 0.8, 0.8] }));
    const cl = inked(merge(parts), toon(), 0.12);
    const a = (i / 7) * Math.PI * 2;
    cl.position.set(Math.cos(a) * 55, 16 + (i % 3) * 4, Math.sin(a) * 40);
    cl.lookAt(0, cl.position.y, 0);
    clouds.push(cl);
    group.add(cl);
  }

  const cheerT = [0, 0];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), size = new THREE.Vector3(FAN, FAN, FAN);
  let time = 0;
  const update = (dt: number) => {
    time += dt;
    cheerT[0] = Math.max(0, cheerT[0] - dt);
    cheerT[1] = Math.max(0, cheerT[1] - dt);
    fans.forEach((f, i) => {
      const loud = cheerT[f.team] > 0;
      const hop = loud ? Math.abs(Math.sin(time * 9 + f.ph)) * 0.55 : Math.max(0, Math.sin(time * 2.2 + f.ph)) * 0.08;
      q.setFromAxisAngle(up, f.yaw);
      m4.compose(pos.set(f.x, f.y + 0.31 * FAN + hop, f.z), q, size);
      bodies.setMatrixAt(i, m4);
      bodyInk.setMatrixAt(i, m4);
      // The head looks at the pitch, and tilts about when they're happy.
      q.setFromAxisAngle(up, f.yaw + (loud ? Math.sin(time * 7 + f.ph) * 0.35 : Math.sin(time * 0.7 + f.ph) * 0.2));
      m4.compose(pos.set(f.x, f.y + 0.75 * FAN + hop, f.z), q, size);
      heads[f.kind].mesh.setMatrixAt(f.at, m4);
      heads[f.kind].line.setMatrixAt(f.at, m4);
    });
    for (const m of crowd) m.instanceMatrix.needsUpdate = true;
    for (const b of boards) {
      if (b.wob === 0 && b.v === 0) continue;
      b.v += (-b.wob * 420 - b.v * 9) * dt;
      b.wob += b.v * dt;
      if (Math.abs(b.wob) < 0.001 && Math.abs(b.v) < 0.01) { b.wob = 0; b.v = 0; }
      b.g.scale.set(1 + b.wob * 0.3, 1 - b.wob, 1 + b.wob * 0.3);
      b.g.rotation.set(b.nz * b.wob * 0.8, 0, -b.nx * b.wob * 0.8);
    }
    for (const nt of nets) {
      nt.v += (-nt.d * 300 - nt.v * 10) * dt;
      nt.d += nt.v * dt;
      nt.g.scale.set(1 + nt.d, 1 - nt.d * 0.3, 1 - nt.d * 0.2);
    }
    for (let i = 0; i < clouds.length; i++) clouds[i].position.y += Math.sin(time * 0.3 + i) * dt * 0.2;
  };

  return {
    group,
    update,
    boardHit: (x, z, speed) => {
      let best: Board | null = null, top = 1e9;
      for (const b of boards) {
        const d = (b.g.position.x - x) ** 2 + (b.g.position.z - z) ** 2;
        if (d < top) { top = d; best = b; }
      }
      if (best) best.v += Math.min(2.2, speed * 0.1);
    },
    netHit: (end) => {
      const nt = nets.find((m) => m.end === end);
      if (nt) nt.v += 4;
    },
    cheer: (team) => { cheerT[team] = 4; },
    dispose: () => {
      for (const o of own) o.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    },
  };
}
