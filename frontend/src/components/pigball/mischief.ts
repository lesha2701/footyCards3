/** «Хрюкбол»'s mischief on screen (the rules are in lib/pigball/extras.ts): the chicken and
 * the crab, tomatoes (snowballs) in flight and their splats (white puffs), feathers, stars round a punched man's head.
 * Made of a few primitives each: small on the pitch, read by their colours. */
import * as THREE from "three";

import { Act, type MatchEvent, type MatchState } from "@/lib/pigball/core";

const FEATHERS = 24;
const SPLATS = 8;
const STARS = 3;

const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

function chickenMesh(): THREE.Group {
  const g = new THREE.Group();
  const white = lambert("#fbfaf4");
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), white);
  body.scale.set(1, 0.85, 1.25);
  body.position.y = 0.3;
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 6), white);
  tail.position.set(0, 0.42, -0.22); tail.rotation.x = -0.9;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), white);
  head.position.set(0, 0.55, 0.18);
  const comb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.1), lambert("#e4252b"));
  comb.position.set(0, 0.66, 0.18);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 6), lambert("#f5a623"));
  beak.position.set(0, 0.54, 0.3); beak.rotation.x = Math.PI / 2;
  const legM = lambert("#f08c1a");
  g.add(body, tail, head, comb, beak);
  for (const x of [-0.07, 0.07]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 5), legM);
    leg.position.set(x, 0.08, 0.02);
    leg.name = "leg";
    g.add(leg);
  }
  return g;
}

function crabMesh(): THREE.Group {
  const g = new THREE.Group();
  const red = lambert("#e8462e"), dark = lambert("#b8301c");
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), red);
  body.scale.set(1.3, 0.45, 1);
  body.position.y = 0.12;
  g.add(body);
  for (const s of [-1, 1]) {
    const claw = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), red);
    claw.scale.set(1.2, 0.7, 0.8);
    claw.position.set(s * 0.32, 0.14, 0.14);
    claw.name = "claw";
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), lambert("#111"));
    eye.position.set(s * 0.06, 0.26, 0.12);
    g.add(claw, eye);
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 4), dark);
      leg.position.set(s * 0.26, 0.06, -0.1 + k * 0.09);
      leg.rotation.z = s * 1.1;
      g.add(leg);
    }
  }
  return g;
}

function starShape(): THREE.ShapeGeometry {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.045 : 0.11, a = (i / 10) * Math.PI * 2;
    if (i === 0) sh.moveTo(Math.sin(a) * r, Math.cos(a) * r); else sh.lineTo(Math.sin(a) * r, Math.cos(a) * r);
  }
  return new THREE.ShapeGeometry(sh);
}

export class Mischief {
  readonly group = new THREE.Group();
  private chicken = chickenMesh();
  /** The chicken is the Meshy hen (`useHen`): it pecks with its whole body. */
  private hen = false;
  private readonly crab = crabMesh();
  private readonly tomatoes: THREE.Mesh[] = [];
  private readonly tomatoMat = lambert("#e3261b");
  private readonly snowMat = lambert("#f7fbff");
  private readonly splats: { m: THREE.Mesh; life: number }[] = [];
  private splatNext = 0;
  private readonly feathers: THREE.InstancedMesh;
  private readonly feather = new Float32Array(FEATHERS * 7);
  private readonly stars: THREE.Mesh[][] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private t = 0;

  constructor(people: number) {
    this.group.add(this.chicken, this.crab);
    const tomatoGeo = new THREE.SphereGeometry(0.11, 10, 8);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(tomatoGeo, this.tomatoMat);
      m.visible = false;
      this.tomatoes.push(m);
      this.group.add(m);
    }
    const splatGeo = new THREE.CircleGeometry(0.45, 12);
    for (let i = 0; i < SPLATS; i++) {
      const m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ color: "#c41a12", transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      m.visible = false;
      this.splats.push({ m, life: 0 });
      this.group.add(m);
    }
    this.feathers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.05), new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide }), FEATHERS);
    this.feathers.frustumCulled = false;
    for (let i = 0; i < FEATHERS; i++) this.feathers.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
    this.group.add(this.feathers);
    const starGeo = starShape(), starMat = new THREE.MeshBasicMaterial({ color: "#ffe14a", side: THREE.DoubleSide, toneMapped: false });
    for (let i = 0; i < people; i++) {
      const ring: THREE.Mesh[] = [];
      for (let k = 0; k < STARS; k++) {
        const m = new THREE.Mesh(starGeo, starMat);
        m.visible = false;
        ring.push(m);
        this.group.add(m);
      }
      this.stars.push(ring);
    }
  }

  onEvent(e: MatchEvent) {
    if (e.t === "chicken") {
      for (let i = 0; i < FEATHERS; i++) {
        const o = i * 7, a = Math.random() * Math.PI * 2;
        this.feather[o] = e.x; this.feather[o + 1] = 0.4; this.feather[o + 2] = e.z;
        this.feather[o + 3] = Math.cos(a) * (0.8 + Math.random() * 1.6);
        this.feather[o + 4] = 1.5 + Math.random() * 2;
        this.feather[o + 5] = Math.sin(a) * (0.8 + Math.random() * 1.6);
        this.feather[o + 6] = 1.2 + Math.random() * 0.8;
      }
    } else if (e.t === "splat") {
      const sp = this.splats[this.splatNext];
      this.splatNext = (this.splatNext + 1) % SPLATS;
      sp.life = 3;
      sp.m.position.set(e.x, 0.03, e.z);
      sp.m.scale.setScalar(e.on >= 0 ? 0.8 : 0.6);
      (sp.m.material as THREE.MeshBasicMaterial).color.set(e.snow ? "#ffffff" : "#c41a12");
      sp.m.visible = true;
    }
  }

  update(s: MatchState, dt: number) {
    this.t += dt;
    // The chicken and the crab, bobbing as they go.
    for (const c of s.critters) {
      const g = c.kind === 0 ? this.chicken : this.crab;
      g.visible = c.away === 0;
      if (!g.visible) continue;
      const v = Math.hypot(c.vx, c.vz);
      g.position.set(c.x, c.kind === 0 ? Math.abs(Math.sin(this.t * (v > 2 ? 18 : 8))) * 0.05 * Math.min(1, v) : 0, c.z);
      // The crab goes sideways: its face stays across its way.
      if (v > 0.1) g.rotation.y = Math.atan2(c.vx, c.vz) + (c.kind === 1 ? Math.PI / 2 : 0);
      if (c.kind === 1) {
        for (const o of g.children) if (o.name === "claw") o.position.y = 0.14 + (c.cool > 0 ? 0.1 : Math.sin(this.t * 6 + o.position.x * 10) * 0.03);
      } else {
        // Pecks when it stands.
        if (this.hen) g.rotation.x = v < 0.1 ? Math.abs(Math.sin(this.t * 5)) * 0.3 : 0;
        else g.children[2].position.y = v < 0.1 ? 0.5 + Math.abs(Math.sin(this.t * 5)) * 0.05 : 0.55;
      }
    }
    for (let i = 0; i < this.tomatoes.length; i++) {
      const m = this.tomatoes[i], t = s.tomatoes[i];
      m.visible = !!t;
      if (t) { m.material = t.snow ? this.snowMat : this.tomatoMat; m.position.set(t.x, t.y, t.z); m.rotation.x += dt * 12; }
    }
    for (const sp of this.splats) {
      if (sp.life <= 0) continue;
      sp.life -= dt;
      (sp.m.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, sp.life * 0.6);
      if (sp.life <= 0) sp.m.visible = false;
    }
    // Feathers: up, then floating down, turning.
    const f = this.feather;
    for (let i = 0; i < FEATHERS; i++) {
      const o = i * 7;
      if (f[o + 6] <= 0) continue;
      f[o + 6] -= dt;
      f[o + 4] = Math.max(-0.6, f[o + 4] - 6 * dt);
      f[o + 3] *= 0.97; f[o + 5] *= 0.97;
      f[o] += f[o + 3] * dt; f[o + 1] = Math.max(0.02, f[o + 1] + f[o + 4] * dt); f[o + 2] += f[o + 5] * dt;
      const sc = f[o + 6] > 0 ? Math.min(1, f[o + 6] * 2) : 0;
      this.q.setFromEuler(new THREE.Euler(this.t * 3 + i, this.t * 2 + i * 0.7, 0));
      this.m4.compose(new THREE.Vector3(f[o], f[o + 1], f[o + 2]), this.q, new THREE.Vector3(sc, sc, sc));
      this.feathers.setMatrixAt(i, this.m4);
    }
    this.feathers.instanceMatrix.needsUpdate = true;
  }

  /** Stars round the head of every man dazed by a punch; `x`, `z` where he's drawn. */
  drawStars(i: number, act: Act, x: number, z: number, head: number) {
    const ring = this.stars[i];
    const on = act === Act.Dazed;
    for (let k = 0; k < STARS; k++) {
      const m = ring[k];
      m.visible = on;
      if (!on) continue;
      const a = this.t * 5 + (k / STARS) * Math.PI * 2;
      m.position.set(x + Math.cos(a) * 0.32, head + Math.sin(this.t * 7 + k) * 0.04, z + Math.sin(a) * 0.32);
      m.rotation.y = -a;
    }
  }

  /** The Meshy golden hen in the primitives' place (its own copy: `dispose` frees it). */
  useHen(model: THREE.Object3D) {
    const g = new THREE.Group();
    const m = model.clone();
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry = mesh.geometry.clone();
      mesh.material = new THREE.MeshLambertMaterial({ map: (mesh.material as THREE.MeshStandardMaterial).map ?? null });
    });
    g.add(m);
    g.rotation.order = "YXZ";
    g.visible = this.chicken.visible;
    this.group.remove(this.chicken);
    this.chicken.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });
    this.chicken = g;
    this.group.add(g);
    this.hen = true;
    (this.feathers.material as THREE.MeshBasicMaterial).color.set("#c9874a");
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
  }
}
