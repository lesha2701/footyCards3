/** The cartoon ground of «Мульт-аркада»: a striped pitch with chunky white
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
const PANELS = ["#ffd23f", "#e63946", "#2f6fe4", "#ffffff"];

type Board = { g: THREE.Group; wob: number; v: number; nx: number; nz: number };

function boardTexture(bg: string): THREE.Texture {
  return canvasTexture(256, 64, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 256, 64);
    const dark = bg === "#ffffff" || bg === "#ffd23f";
    c.font = "900 38px system-ui, sans-serif";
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

  // The boards: padded blocks with the club's name, in segments that wobble.
  const boards: Board[] = [];
  const mats = PANELS.map((c) => {
    const tex = boardTexture(c);
    own.push(tex);
    return new THREE.MeshToonMaterial({ map: tex, gradientMap: toon().gradientMap });
  });
  const boardGeo = new THREE.BoxGeometry(SEG - 0.06, BOARD_H, BOARD_T, 1, 1, 1);
  const inkLine = ink(0.03);
  const addBoard = (x: number, z: number, along: "x" | "z", nx: number, nz: number, k: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const m = new THREE.Mesh(boardGeo, mats[k % mats.length]);
    m.position.y = BOARD_H / 2;
    if (along === "z") m.rotation.y = Math.PI / 2;
    // Facing the pitch.
    if ((along === "x" && nz > 0) || (along === "z" && nx < 0)) m.rotation.y += Math.PI;
    const line = new THREE.Mesh(boardGeo, inkLine);
    line.position.copy(m.position);
    line.rotation.copy(m.rotation);
    g.add(m, line);
    group.add(g);
    boards.push({ g, wob: 0, v: 0, nx, nz });
  };
  let k = 0;
  for (const side of [-1, 1]) {
    for (let x = -HALF_L + SEG / 2; x < HALF_L; x += SEG) addBoard(x, side * (HALF_W + BOARD_T / 2 + 0.05), "x", 0, -side, k++);
    for (let z = -HALF_W + SEG / 2 - 0.5; z < HALF_W; z += SEG) {
      if (Math.abs(z) < GOAL_HALF + SEG / 2 - 0.1) continue;
      addBoard(side * (HALF_L + BOARD_T / 2 + 0.05), z, "z", -side, 0, k++);
    }
  }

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
  const fans: { x: number; y: number; z: number; team: 0 | 1; ph: number }[] = [];
  const TIER = ["#ffe8a8", "#ffd27a", "#f5b85c"];
  const stand = (cx: number, cz: number, len: number, alongX: boolean, out: number) => {
    for (let t = 0; t < 3; t++) {
      const depth = 1.4, h = 0.9 + t * 0.9;
      const off = 2.4 + t * depth;
      const w = alongX ? len : depth, d = alongX ? depth : len;
      const px = alongX ? cx : cx + out * off, pz = alongX ? cz + out * off : cz;
      tiers.push(paint(new THREE.BoxGeometry(w, h, d), TIER[t], { p: [px, h / 2, pz] }));
      const count = Math.floor(len / 0.75);
      for (let i = 0; i < count; i++) {
        const a = -len / 2 + 0.4 + i * 0.75 + (t % 2) * 0.3;
        if (Math.abs(a) > len / 2 - 0.3) continue;
        const team: 0 | 1 = (alongX ? cx + a : cx) < 0 ? 0 : 1;
        fans.push({ x: alongX ? cx + a : px, y: h, z: alongX ? pz : cz + a, team, ph: Math.random() * 7 });
      }
    }
  };
  stand(0, HALF_W, HALF_L * 2 + 6, true, 1);
  stand(0, -HALF_W, HALF_L * 2 + 6, true, -1);
  stand(HALF_L, 0, HALF_W * 2 + 2, false, 1);
  stand(-HALF_L, 0, HALF_W * 2 + 2, false, -1);
  group.add(inked(merge(tiers), toon(), 0.04));

  const SHIRTS = [["#e63946", "#ffd23f", "#ffffff"], ["#2f6fe4", "#14306e", "#ffffff"]];
  const SKIN = ["#ffd9b8", "#e8b48c", "#c68a5e", "#8d5a3c", "#d79a55", "#8e939e", "#ef7d22"];
  const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.22, 4, 8);
  const headGeo = new THREE.SphereGeometry(0.2, 10, 8);
  const bodies = new THREE.InstancedMesh(bodyGeo, toon("#ffffff"), fans.length);
  const heads = new THREE.InstancedMesh(headGeo, toon("#ffffff"), fans.length);
  const bodyInk = new THREE.InstancedMesh(bodyGeo, ink(0.02), fans.length);
  const headInk = new THREE.InstancedMesh(headGeo, ink(0.02), fans.length);
  const c = new THREE.Color();
  fans.forEach((f, i) => {
    const pal = SHIRTS[f.team];
    bodies.setColorAt(i, c.set(pal[i % 3]));
    heads.setColorAt(i, c.set(SKIN[(i * 7) % SKIN.length]));
  });
  for (const m of [bodies, heads, bodyInk, headInk]) {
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
  let time = 0;
  const update = (dt: number) => {
    time += dt;
    cheerT[0] = Math.max(0, cheerT[0] - dt);
    cheerT[1] = Math.max(0, cheerT[1] - dt);
    fans.forEach((f, i) => {
      const loud = cheerT[f.team] > 0;
      const hop = loud ? Math.abs(Math.sin(time * 9 + f.ph)) * 0.55 : Math.max(0, Math.sin(time * 2.2 + f.ph)) * 0.08;
      m4.makeTranslation(f.x, f.y + 0.31 + hop, f.z);
      bodies.setMatrixAt(i, m4);
      bodyInk.setMatrixAt(i, m4);
      m4.makeTranslation(f.x, f.y + 0.75 + hop, f.z);
      heads.setMatrixAt(i, m4);
      headInk.setMatrixAt(i, m4);
    });
    for (const m of [bodies, heads, bodyInk, headInk]) m.instanceMatrix.needsUpdate = true;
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
