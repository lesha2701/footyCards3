/** The cast of «Мульт-аркада»: eight original cartoon animals, a keeper and
 * three a side, built from primitives on the spot (no models): a big head, a
 * round body, short legs in big boots, white gloves. Each outfield hero has a
 * super strike of his own (`Trick`), which the engine flies its own way.
 *
 * A hero is a little rig of pivots the animation turns: body (squash and
 * stretch, lean) → head, two arms at the shoulders, two legs at the hips, a
 * tail; the root stands on the pitch and turns to the heading. Local +z is
 * forward, y up, metres. */
import * as THREE from "three";

import { Trick } from "@/lib/arcade/core";

import { canvasTexture, inked, merge, paint, toon } from "./toon";

type V3 = [number, number, number];
type Piece = (color: string, geo: THREE.BufferGeometry, p?: V3, s?: V3, r?: V3) => void;

export type Kit = { shirt: string; shorts: string; trim: string; gloves: string };

export type HeroDef = {
  name: string;
  /** Who he is, for the intro. */
  kind: string;
  fur: string;
  trick: Trick;
  /** His colours on the HUD and in his super strike's trail. */
  fire: [string, string];
  head: (add: Piece) => void;
  tail?: (add: Piece) => void;
  /** Head size (1 = 0.42 m). */
  big?: number;
};

const BLACK = "#1b1420";
const sphere = (r: number, w = 18, h = 14) => new THREE.SphereGeometry(r, w, h);
const cone = (r: number, h: number, n = 14) => new THREE.ConeGeometry(r, h, n);
const cyl = (a: number, b: number, h: number, n = 14) => new THREE.CylinderGeometry(a, b, h, n);

/** Big cartoon eyes: whites and pupils, looking a bit inwards. */
function eyes(add: Piece, spread = 0.14, y = 0.5, z = 0.32, size = 1) {
  for (const k of [-1, 1]) {
    add("#ffffff", sphere(0.12 * size, 16, 12), [k * spread, y, z], [0.85, 1.15, 0.6]);
    add(BLACK, sphere(0.055 * size, 12, 10), [k * (spread - 0.015), y - 0.01, z + 0.075 * size]);
  }
}

function nose(add: Piece, y: number, z: number, r = 0.065) {
  add(BLACK, sphere(r, 12, 10), [0, y, z], [1.2, 0.85, 1]);
}

const BEAR: HeroDef = {
  name: "Бурый", kind: "медведь-вратарь", fur: "#8a5a32", trick: Trick.None, fire: ["#ffb347", "#fff2c2"], big: 1.05,
  head: (add) => {
    for (const k of [-1, 1]) {
      add("#8a5a32", sphere(0.13), [k * 0.29, 0.74, 0], [1, 1, 0.6]);
      add("#e8b98a", sphere(0.075), [k * 0.29, 0.74, 0.05], [1, 1, 0.4]);
    }
    add("#e8c49a", sphere(0.18), [0, 0.3, 0.33], [1.15, 0.85, 0.85]);
    nose(add, 0.37, 0.5);
    eyes(add, 0.15, 0.52, 0.3);
  },
  tail: (add) => add("#8a5a32", sphere(0.09), [0, 0, 0]),
};

const BISON: HeroDef = {
  name: "Бац", kind: "бизон", fur: "#6b4426", trick: Trick.Cannon, fire: ["#ff4010", "#ffd833"],
  head: (add) => {
    add("#3d2514", sphere(0.27), [0, 0.76, 0.02], [1.35, 0.72, 1.05]);
    for (const k of [-1, 1]) {
      add("#f4ead2", cone(0.075, 0.3), [k * 0.42, 0.6, 0.02], [1, 1, 1], [0, 0, -k * 1.25]);
      add("#f4ead2", cone(0.055, 0.2), [k * 0.55, 0.74, 0.02], [1, 1, 1], [0, 0, -k * 0.2]);
    }
    add("#3d2514", sphere(0.22), [0, 0.26, 0.31], [1.3, 0.8, 0.8]);
    for (const k of [-1, 1]) add(BLACK, sphere(0.04, 10, 8), [k * 0.08, 0.3, 0.48]);
    add("#ffcf3a", new THREE.TorusGeometry(0.06, 0.018, 8, 18), [0, 0.18, 0.47]);
    add("#3d2514", cone(0.12, 0.22), [0, 0.02, 0.22], [1, 1, 0.7], [Math.PI, 0, 0]);
    eyes(add, 0.16, 0.5, 0.3);
  },
  tail: (add) => {
    add("#6b4426", cyl(0.025, 0.025, 0.3, 8), [0, -0.12, 0]);
    add("#3d2514", sphere(0.06), [0, -0.28, 0]);
  },
};

const ROO: HeroDef = {
  name: "Прыг", kind: "кенгурёнок", fur: "#d79a55", trick: Trick.Hop, fire: ["#ff9f1c", "#fff4b0"],
  head: (add) => {
    for (const k of [-1, 1]) {
      add("#d79a55", sphere(0.1), [k * 0.17, 0.92, -0.02], [0.8, 2.5, 0.6], [0, 0, k * 0.22]);
      add("#f6b8c4", sphere(0.06), [k * 0.17, 0.9, 0.02], [0.7, 2.6, 0.4], [0, 0, k * 0.22]);
    }
    add("#f2d3a8", sphere(0.17), [0, 0.3, 0.34], [0.9, 0.8, 1.25]);
    nose(add, 0.36, 0.53, 0.055);
    eyes(add, 0.14, 0.52, 0.3);
  },
  tail: (add) => add("#d79a55", cone(0.11, 0.75), [0, -0.3, -0.25], [1, 1, 1], [-2.2, 0, 0]),
};

const COON: HeroDef = {
  name: "Винт", kind: "енот", fur: "#8e939e", trick: Trick.Spiral, fire: ["#22d39a", "#e0fff2"],
  head: (add) => {
    add("#2a2b31", sphere(0.2), [0, 0.48, 0.25], [1.95, 0.55, 0.85]);
    for (const k of [-1, 1]) {
      add("#8e939e", cone(0.12, 0.24), [k * 0.26, 0.78, -0.02], [1, 1, 0.6], [0, 0, -k * 0.35]);
      add(BLACK, cone(0.06, 0.1), [k * 0.3, 0.88, -0.02], [1, 1, 0.6], [0, 0, -k * 0.35]);
    }
    add("#f1f1f1", sphere(0.16), [0, 0.3, 0.36], [1, 0.8, 1.1]);
    nose(add, 0.34, 0.53);
    eyes(add, 0.14, 0.5, 0.34);
  },
  tail: (add) => {
    for (let k = 0; k < 5; k++) add(k % 2 ? "#2a2b31" : "#8e939e", sphere(0.1 - k * 0.008), [0, -0.05 - k * 0.1, -0.05 - k * 0.11]);
  },
};

const WALRUS: HeroDef = {
  name: "Ласт", kind: "морж-вратарь", fur: "#a17b63", trick: Trick.None, fire: ["#9ad7ff", "#ffffff"], big: 1.05,
  head: (add) => {
    for (const k of [-1, 1]) {
      add("#d8b9a0", sphere(0.13), [k * 0.11, 0.28, 0.34], [1, 0.9, 0.9]);
      add("#ffffff", cone(0.04, 0.26, 10), [k * 0.09, 0.06, 0.42], [1, 1, 1], [Math.PI, 0, 0]);
      for (const d of [0, 1, 2]) add("#4a3326", sphere(0.012, 6, 5), [k * (0.12 + d * 0.04), 0.27 - d * 0.03, 0.46]);
    }
    nose(add, 0.38, 0.46);
    eyes(add, 0.15, 0.56, 0.28, 0.85);
  },
};

const FOX: HeroDef = {
  name: "Зиг", kind: "лис", fur: "#ef7d22", trick: Trick.Zigzag, fire: ["#1aa0ff", "#c8f6ff"],
  head: (add) => {
    for (const k of [-1, 1]) {
      add("#ef7d22", cone(0.13, 0.34), [k * 0.25, 0.8, 0], [1, 1, 0.6], [0, 0, -k * 0.35]);
      add(BLACK, cone(0.06, 0.12), [k * 0.3, 0.93, 0], [1, 1, 0.6], [0, 0, -k * 0.35]);
      add("#fff6ea", sphere(0.13), [k * 0.2, 0.26, 0.24], [1, 0.8, 0.8]);
    }
    add("#fff6ea", cone(0.17, 0.36), [0, 0.3, 0.46], [1, 1, 0.8], [Math.PI / 2, 0, 0]);
    nose(add, 0.3, 0.64, 0.055);
    eyes(add, 0.14, 0.52, 0.3);
  },
  tail: (add) => {
    add("#ef7d22", sphere(0.16), [0, -0.12, -0.24], [0.8, 0.8, 2]);
    add("#fff6ea", sphere(0.1), [0, -0.18, -0.52], [0.9, 0.9, 1.1]);
  },
};

const OWL: HeroDef = {
  name: "Метео", kind: "филин", fur: "#7b5ea7", trick: Trick.Meteor, fire: ["#8a1cff", "#ff5ad0"], big: 1.08,
  head: (add) => {
    for (const k of [-1, 1]) {
      add("#ffb02e", new THREE.TorusGeometry(0.15, 0.035, 8, 20), [k * 0.17, 0.48, 0.32]);
      add("#ffffff", sphere(0.15, 16, 12), [k * 0.17, 0.48, 0.3], [1, 1, 0.55]);
      add(BLACK, sphere(0.07, 12, 10), [k * 0.15, 0.47, 0.38]);
      add("#5b4380", cone(0.08, 0.26), [k * 0.26, 0.86, 0], [1, 1, 0.6], [0, 0, -k * 0.3]);
    }
    add("#ffb02e", cone(0.07, 0.2), [0, 0.3, 0.42], [1, 1, 0.8], [2.4, 0, 0]);
    add("#c9b6e6", sphere(0.3), [0, 0.12, 0.12], [1, 0.6, 0.8]);
  },
  tail: (add) => {
    for (const k of [-1, 0, 1]) add("#5b4380", cone(0.06, 0.3), [k * 0.08, -0.1, -0.06], [1, 1, 0.5], [-2.4, 0, k * 0.3]);
  },
};

const CHAMELEON: HeroDef = {
  name: "Бумер", kind: "хамелеон", fur: "#45b649", trick: Trick.Boomerang, fire: ["#b6ff3a", "#ffffff"],
  head: (add) => {
    add("#2f8a35", cone(0.22, 0.4), [0, 0.8, -0.08], [0.35, 1, 1.5], [-0.3, 0, 0]);
    for (const k of [-1, 1]) {
      add("#45b649", sphere(0.15), [k * 0.33, 0.5, 0.16]);
      add("#ffffff", sphere(0.08, 12, 10), [k * 0.4, 0.52, 0.24]);
      add(BLACK, sphere(0.045, 10, 8), [k * 0.43, 0.52, 0.29]);
    }
    add("#e86a7a", sphere(0.2), [0, 0.22, 0.3], [1.25, 0.25, 0.8]);
    add("#7ed957", sphere(0.2), [0, 0.32, 0.3], [1.2, 0.6, 0.9]);
  },
  tail: (add) => add("#45b649", new THREE.TorusGeometry(0.17, 0.055, 8, 22, Math.PI * 1.6), [0, -0.12, -0.2], [1, 1, 1], [0, Math.PI / 2, 0]),
};

/** By side and slot (0 the keeper). */
export const CAST: readonly [readonly HeroDef[], readonly HeroDef[]] = [
  [BEAR, BISON, ROO, COON],
  [WALRUS, FOX, OWL, CHAMELEON],
];

/** Who plays which super strike: the engine's `Setup.tricks`. */
export const CAST_TRICKS: readonly [readonly Trick[], readonly Trick[]] = [CAST[0].map((h) => h.trick), CAST[1].map((h) => h.trick)];

export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group;
  tail: THREE.Group;
  /** The wheel of legs at a sprint, drawn as a blur. */
  wheel: THREE.Mesh;
  shadow: THREE.Mesh;
  def: HeroDef;
};

export const HIP = 0.5;
export const NECK = 1.06;
export const SHOULDER = 0.97;

function pieces(): { list: THREE.BufferGeometry[]; add: Piece } {
  const list: THREE.BufferGeometry[] = [];
  return { list, add: (color, geo, p, s, r) => list.push(paint(geo, color, { p, s, r })) };
}

let wheelTex: THREE.Texture | null = null;
function wheelTexture() {
  wheelTex ??= canvasTexture(128, 128, (c) => {
    c.translate(64, 64);
    c.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      c.strokeStyle = k === 1 ? "rgba(40,30,40,.75)" : "rgba(255,255,255,.9)";
      c.lineWidth = 7 - k;
      c.beginPath();
      c.arc(0, 0, 54 - k * 15, k * 1.4, k * 1.4 + 4.2);
      c.stroke();
    }
  });
  return wheelTex;
}

const shadowMat = new THREE.MeshBasicMaterial({ color: "#1d4a1a", transparent: true, opacity: 0.38, depthWrite: false });

export function makeHero(def: HeroDef, kit: Kit, keeper: boolean): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const line = 0.022;

  // The body: shirt, shorts, a collar and a badge.
  const t = pieces();
  t.add(kit.shirt, sphere(0.3, 20, 16), [0, 0.82, 0], [1, 1.02, 0.86]);
  t.add(kit.shorts, sphere(0.29, 20, 14), [0, 0.6, 0], [1.03, 0.62, 0.9]);
  t.add(kit.trim, new THREE.TorusGeometry(0.13, 0.04, 8, 18), [0, 1.06, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
  t.add(kit.trim, sphere(0.11, 14, 10), [0, 0.86, 0.24], [1, 1, 0.3]);
  t.add(kit.trim, sphere(0.31, 20, 6), [0, 0.68, 0], [1.02, 0.08, 0.88]);
  body.add(inked(merge(t.list), toon(), line));

  const head = new THREE.Group();
  head.position.set(0, NECK, 0);
  const h = pieces();
  h.add(def.fur, sphere(0.42, 24, 18), [0, 0.42, 0], [1, 0.96, 0.95]);
  def.head(h.add);
  const hg = new THREE.Group();
  hg.add(inked(merge(h.list), toon(), line));
  hg.scale.setScalar(def.big ?? 1);
  head.add(hg);
  body.add(head);

  const arm = (k: number) => {
    const g = new THREE.Group();
    // Out at the side of the round body, so the arms always read: a short
    // sleeve, a fat furry arm, a big cartoon glove with a thumb.
    g.position.set(k * 0.36, SHOULDER, 0);
    const a = pieces();
    a.add(kit.shirt, sphere(0.115, 14, 10), [0, -0.03, 0], [1, 1.1, 1]);
    a.add(def.fur, cyl(0.07, 0.065, 0.24, 12), [0, -0.19, 0]);
    const glove = keeper ? "#ff8a1f" : kit.gloves;
    a.add(glove, cyl(0.085, 0.075, 0.07, 12), [0, -0.31, 0]);
    a.add(glove, sphere(keeper ? 0.16 : 0.13, 16, 12), [0, -0.4, 0.01], [1, 0.95, 0.85]);
    a.add(glove, sphere(0.055, 10, 8), [-k * 0.02, -0.36, 0.11]);
    g.add(inked(merge(a.list), toon(), line));
    body.add(g);
    return g;
  };
  const leg = (k: number) => {
    const g = new THREE.Group();
    g.position.set(k * 0.13, HIP, 0);
    const l = pieces();
    l.add(def.fur, cyl(0.075, 0.07, 0.3, 10), [0, -0.16, 0]);
    l.add(kit.trim, cyl(0.08, 0.08, 0.1, 10), [0, -0.3, 0]);
    l.add(BLACK, sphere(0.13, 14, 10), [0, -0.42, 0.07], [0.88, 0.55, 1.45]);
    l.add("#ffffff", sphere(0.06, 10, 8), [0, -0.38, 0.18], [1.3, 0.5, 0.6]);
    g.add(inked(merge(l.list), toon(), line));
    body.add(g);
    return g;
  };

  const tail = new THREE.Group();
  tail.position.set(0, 0.62, -0.24);
  if (def.tail) {
    const tl = pieces();
    def.tail(tl.add);
    tail.add(inked(merge(tl.list), toon(), line));
  }
  body.add(tail);

  const wheel = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ map: wheelTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  wheel.rotation.y = Math.PI / 2;
  wheel.position.set(0, 0.3, 0.02);
  wheel.visible = false;
  body.add(wheel);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1, 0.8, 1);

  return { root, body, head, armL: arm(-1), armR: arm(1), legL: leg(-1), legR: leg(1), tail, wheel, shadow, def };
}
