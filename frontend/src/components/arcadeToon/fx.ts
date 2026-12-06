/** The cartoon effects of «Мульт-аркада»: puffs of dust from under the feet,
 * speed lines behind a sprint, stars round a stunned head, comic-book bursts
 * («БАЦ!») on hard contacts, a flash and a coloured trail on a strike. Pools
 * made once; nothing is allocated in a frame. */
import * as THREE from "three";

import { canvasTexture, ink, starShape, toon } from "./toon";

const PUFFS = 56;
const LINES = 40;
const BURSTS = 6;
export const WORDS = ["БАЦ!", "БУМ!", "ВЖУХ!", "ХРЯСЬ!", "ДЗЫНЬ!", "ГОЛ!"] as const;
export type Word = (typeof WORDS)[number];

type Puff = { s: THREE.Sprite; m: THREE.SpriteMaterial; life: number; age: number; size: number; vx: number; vy: number; vz: number };
type Burst = { s: THREE.Sprite; m: THREE.SpriteMaterial; age: number; life: number; size: number };

function puffTexture() {
  return canvasTexture(64, 64, (c) => {
    c.beginPath();
    c.arc(32, 32, 26, 0, Math.PI * 2);
    c.fillStyle = "#fff6e0";
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = "#3b2a2a";
    c.stroke();
    c.beginPath();
    c.arc(25, 25, 8, 0, Math.PI * 2);
    c.fillStyle = "#ffffff";
    c.fill();
  });
}

function burstTexture(word: string | null, fill: string) {
  return canvasTexture(256, 256, (c) => {
    c.translate(128, 128);
    c.beginPath();
    const n = 14;
    for (let k = 0; k <= n * 2; k++) {
      const a = (k / (n * 2)) * Math.PI * 2;
      const r = k % 2 ? 70 : 118 - (k % 4) * 10;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = 9;
    c.strokeStyle = "#1b1420";
    c.stroke();
    if (word) {
      c.rotate(-0.12);
      c.font = `900 ${word.length > 4 ? 50 : 62}px system-ui, sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineWidth = 10;
      c.strokeStyle = "#1b1420";
      c.strokeText(word, 0, 4);
      c.fillStyle = "#ffffff";
      c.fillText(word, 0, 4);
    }
  });
}

export class Fx {
  readonly group = new THREE.Group();
  private readonly puffs: Puff[] = [];
  private next = 0;
  private readonly lines: THREE.InstancedMesh;
  private lineN = 0;
  private readonly bursts: Burst[] = [];
  private nextBurst = 0;
  private readonly words = new Map<string, THREE.Texture>();
  private readonly flash: THREE.Texture;
  private readonly owned: { dispose(): void }[] = [];
  readonly stars: THREE.Group[] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  readonly trail: Trail;

  constructor(people: number) {
    const tex = puffTexture();
    this.owned.push(tex);
    for (let i = 0; i < PUFFS; i++) {
      const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      const s = new THREE.Sprite(m);
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, m, life: 1, age: 1, size: 1, vx: 0, vy: 0, vz: 0 });
    }
    const lg = new THREE.BoxGeometry(0.035, 0.035, 1);
    this.lines = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: "#ffffff" }), LINES);
    this.lines.frustumCulled = false;
    this.lines.count = 0;
    this.group.add(this.lines);
    for (const w of WORDS) {
      const t = burstTexture(w, w === "ГОЛ!" ? "#ff3b5c" : w === "ВЖУХ!" ? "#2fc1ff" : "#ffd23f");
      this.words.set(w, t);
      this.owned.push(t);
    }
    this.flash = burstTexture(null, "#fff3a8");
    this.owned.push(this.flash);
    for (let i = 0; i < BURSTS; i++) {
      const m = new THREE.SpriteMaterial({ map: this.flash, transparent: true, depthWrite: false, depthTest: false });
      const s = new THREE.Sprite(m);
      s.visible = false;
      s.renderOrder = 10;
      this.group.add(s);
      this.bursts.push({ s, m, age: 1, life: 1, size: 1 });
    }
    const starGeo = new THREE.ExtrudeGeometry(starShape(0.21, 0.46), { depth: 0.05, bevelEnabled: false });
    starGeo.center();
    for (let i = 0; i < people; i++) {
      const g = new THREE.Group();
      for (let k = 0; k < 5; k++) {
        const st = new THREE.Group();
        st.add(new THREE.Mesh(starGeo, toon("#ffe14a")), new THREE.Mesh(starGeo, ink(0.015)));
        const a = (k / 5) * Math.PI * 2;
        st.position.set(Math.cos(a) * 0.62, Math.sin(k * 2.1) * 0.08, Math.sin(a) * 0.62);
        g.add(st);
      }
      g.visible = false;
      this.group.add(g);
      this.stars.push(g);
    }
    this.trail = new Trail();
    this.group.add(this.trail.mesh);
  }

  /** A puff of dust (or smoke, tinted). */
  puff(x: number, y: number, z: number, size = 0.5, life = 0.45, vx = 0, vy = 0.6, vz = 0, tint = "#ffffff") {
    const p = this.puffs[this.next];
    this.next = (this.next + 1) % PUFFS;
    p.s.position.set(x, y, z);
    p.m.color.set(tint);
    p.age = 0; p.life = life; p.size = size; p.vx = vx; p.vy = vy; p.vz = vz;
    p.s.visible = true;
  }

  /** A ring of puffs on the ground: a landing, a slide, a meteor. */
  ring(x: number, z: number, n = 6, size = 0.45, speed = 1.6) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      this.puff(x, 0.15, z, size, 0.5, Math.cos(a) * speed, 0.5, Math.sin(a) * speed);
    }
  }

  /** A comic burst, with a word or a bare flash. */
  burst(x: number, y: number, z: number, word: Word | null, size = 1.4, life = 0.6) {
    const b = this.bursts[this.nextBurst];
    this.nextBurst = (this.nextBurst + 1) % BURSTS;
    b.m.map = word ? this.words.get(word)! : this.flash;
    b.m.rotation = word ? 0 : Math.random() * 3;
    b.m.needsUpdate = true;
    b.s.position.set(x, y, z);
    b.age = 0; b.life = life; b.size = size;
    b.s.visible = true;
  }

  /** Speed lines behind a man at a sprint: call each frame before `update`. */
  speedLines(x: number, z: number, hx: number, hz: number, speed: number, seed: number) {
    const yaw = Math.atan2(hx, hz);
    this.q.setFromAxisAngle(this.up, yaw);
    for (let k = 0; k < 4 && this.lineN < LINES; k++) {
      const flick = (Math.sin(seed * 13.7 + k * 4.1) + 1) * 0.5;
      const len = 0.5 + flick * 0.9 * Math.min(1, speed / 8);
      const side = (k - 1.5) * 0.28;
      const back = 0.7 + flick * 0.5 + len / 2;
      this.v.set(x - hx * back + hz * side, 0.45 + (k % 2) * 0.55 + flick * 0.2, z - hz * back - hx * side);
      this.sc.set(1, 1, len);
      this.m4.compose(this.v, this.q, this.sc);
      this.lines.setMatrixAt(this.lineN++, this.m4);
    }
  }

  update(dt: number) {
    for (const p of this.puffs) {
      if (!p.s.visible) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) { p.s.visible = false; continue; }
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      p.vx *= 1 - dt * 3; p.vz *= 1 - dt * 3;
      const k = p.size * (0.5 + t * 0.9);
      p.s.scale.set(k, k, 1);
      p.m.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }
    for (const b of this.bursts) {
      if (!b.s.visible) continue;
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) { b.s.visible = false; continue; }
      const pop = t < 0.18 ? (t / 0.18) * 1.2 : 1.2 - Math.min(0.2, (t - 0.18) * 0.6);
      const k = b.size * pop;
      b.s.scale.set(k, k, 1);
      b.m.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    }
    this.lines.count = this.lineN;
    this.lines.instanceMatrix.needsUpdate = true;
    this.lineN = 0;
  }

  dispose() {
    for (const o of this.owned) o.dispose();
    this.trail.dispose();
  }
}

/** The ball's tail: white on a hard shot, the hero's own colours on his super strike. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly n = 22;
  private readonly pos: Float32Array;
  private readonly fade: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  private readonly fadeAttr: THREE.BufferAttribute;
  private readonly x: Float32Array; private readonly y: Float32Array; private readonly z: Float32Array;
  private readonly uni: { uA: { value: THREE.Color }; uB: { value: THREE.Color } };
  on = 0;

  constructor() {
    const n = this.n;
    this.pos = new Float32Array(n * 2 * 3);
    this.fade = new Float32Array(n * 2);
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.fadeAttr = new THREE.BufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.attr);
    geo.setAttribute("aFade", this.fadeAttr);
    const side = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { side[i * 2] = 1; side[i * 2 + 1] = -1; }
    geo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    this.uni = { uA: { value: new THREE.Color("#ffffff") }, uB: { value: new THREE.Color("#ffffff") } };
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.uni,
      vertexShader: "attribute float aFade; attribute float aSide; varying float vF; varying float vS; void main(){ vF = aFade; vS = aSide; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
      // Flat bands, as a cartoon draws it: the hot core, the colour, an ink rim.
      fragmentShader: "uniform vec3 uA; uniform vec3 uB; varying float vF; varying float vS; void main(){ float e = abs(vS); if (vF < .04) discard; vec3 c = e < .4 ? uB : e < .8 ? uA : vec3(.1, .07, .12); gl_FragColor = vec4(c, .95); }",
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(frames: number, a: string, b: string) {
    this.on = frames;
    this.uni.uA.value.set(a);
    this.uni.uB.value.set(b);
  }

  draw(x: number, y: number, z: number, cam: THREE.Vector3, dt: number, width: number) {
    const n = this.n;
    this.on = Math.max(0, this.on - dt * 60);
    this.mesh.visible = this.on > 0;
    if (!this.mesh.visible) {
      this.x.fill(x); this.y.fill(y); this.z.fill(z);
      return;
    }
    for (let i = n - 1; i > 0; i--) { this.x[i] = this.x[i - 1]; this.y[i] = this.y[i - 1]; this.z[i] = this.z[i - 1]; }
    this.x[0] = x; this.y[0] = y; this.z[0] = z;
    for (let i = 0; i < n; i++) {
      const j = Math.min(i + 1, n - 1), h = Math.max(i - 1, 0);
      let dx = this.x[h] - this.x[j], dy = this.y[h] - this.y[j], dz = this.z[h] - this.z[j];
      const vx = cam.x - this.x[i], vy = cam.y - this.y[i], vz = cam.z - this.z[i];
      const ox = dy * vz - dz * vy, oy = dz * vx - dx * vz, oz = dx * vy - dy * vx;
      const l = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
      dx = ox / l; dy = oy / l; dz = oz / l;
      const f = 1 - i / n, w = width * f;
      this.pos.set([this.x[i] + dx * w, this.y[i] + dy * w, this.z[i] + dz * w, this.x[i] - dx * w, this.y[i] - dy * w, this.z[i] - dz * w], i * 6);
      this.fade[i * 2] = this.fade[i * 2 + 1] = f * Math.min(1, this.on / 12);
    }
    this.attr.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
