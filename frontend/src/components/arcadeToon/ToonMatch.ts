/** «Зверобол» on screen: the same «Аркада 3 на 3» engine stepped at a
 * fixed 60 Hz, drawn as a cartoon — cel-shaded animal heroes with ink lines,
 * a camera behind and above the human's side (the phone upright), dust,
 * speed lines, stars and comic bursts, every hero's own super strike in his
 * own colours. It only ever reads the simulation; what the human does reaches
 * it as one quantized `Input` per tick. No replay: the camera runs to the
 * scorer instead. */
import * as THREE from "three";

import { play, startMusic, stopMusic } from "@/components/arcade/sfx";
import { whistle } from "@/components/arcade/whistle";
import type { GameEnd, Hud } from "@/components/arcade/game";
import {
  Act, BALL_R, HALF_L, HALF_W, Kick, PRED_STEP, Phase, SIDE, TICK, TRICK_NAME, Trick, clamp, type MatchEvent, type MatchState, type Setup,
} from "@/lib/arcade/core";
import { STUNNED, clockText, createMatch, passTarget, stepMatch, type Input, type Press } from "@/lib/arcade/engine";
import { haptic } from "@/lib/telegram";

import { Animator } from "./animate";
import { makeField, type Field } from "./field";
import { Fx } from "./fx";
import { castOf, makeHero, tricksOf, type HeroDef, type Kit, type Rig } from "./heroes";
import { canvasTexture, inked, merge, paint, toon } from "./toon";

export const HOME_KIT: Kit = { shirt: "#e63946", shorts: "#ffffff", trim: "#ffd23f", gloves: "#ffffff" };
export const AWAY_KIT: Kit = { shirt: "#2f6fe4", shorts: "#14306e", trim: "#ffffff", gloves: "#ffffff" };
const KEEPER_KITS: [Kit, Kit] = [
  { shirt: "#ffd23f", shorts: "#1b1420", trim: "#1b1420", gloves: "#ff8a1f" },
  { shirt: "#2ec46d", shorts: "#10243d", trim: "#ffffff", gloves: "#ff8a1f" },
];

const PEOPLE = SIDE * 2;
/** Heroes drawn a little under the engine's men: the whole side has to fit on a phone. */
const HERO_SCALE = 0.92;
const BALL_SHOWN = 1.9;
/** The ring in the side's colour under every man (home red, away blue). */
const TEAM_RING = ["#ff2e3a", "#2f7bff"];
const DPR_MAX = 2;
const RING_SEGMENTS = 64;
const CAM_BACK = 11.5;
const CAM_UP = 12.5;
const CAM_AHEAD = 2.5;
/** Of the ball's way across, how much the camera slides and how much it turns. */
const CAM_SLIDE = 0.8;
const CAM_FOV = 60;
const TOUCH_REACH = 52;
/** From this pace (m/s) a man leaves speed lines. */
const SPRINT_LINES = 7.2;

const shortest = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** The stick (screen axes, up +) as the engine's input: up is +x, right is +z. */
function quantize(x: number, y: number, sprint: boolean): { dir: number; gear: number } {
  const l = Math.sqrt(x * x + y * y);
  if (l < 0.05) return { dir: -1, gear: 0 };
  const k = Math.round(Math.atan2(x, y) / (Math.PI / 8));
  return { dir: ((k % 16) + 16) % 16, gear: sprint ? 3 : l < 0.55 ? 1 : 2 };
}

function theirGroundPass(s: MatchState, team: 0 | 1) {
  const b = s.ball;
  if (b.to < 0 || s.players[b.to].team === team) return false;
  return b.kick === Kick.Pass || b.kick === Kick.Through || b.kick === Kick.GkRoll;
}

export type ToonHooks = {
  onHud: (h: Hud) => void;
  onMessage: (text: string, big?: boolean) => void;
  onEnd: (e: GameEnd) => void;
};

function makeBall(): THREE.Group {
  const parts: THREE.BufferGeometry[] = [paint(new THREE.SphereGeometry(1, 20, 14), "#ffffff")];
  // Black patches round it: the twelve corners of an icosahedron.
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const p = ico.getAttribute("position");
  const seen: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    if (seen.some((u) => u.distanceTo(v) < 0.01)) continue;
    seen.push(v);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    const e = new THREE.Euler().setFromQuaternion(q);
    parts.push(paint(new THREE.SphereGeometry(0.36, 10, 8), "#1b1420", { p: [v.x * 0.86, v.y * 0.86, v.z * 0.86], s: [1, 1, 0.45], r: [e.x, e.y, e.z] }));
  }
  ico.dispose();
  return inked(merge(parts), toon(), 0.012);
}

function skyTexture() {
  return canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#3aa6ff");
    g.addColorStop(0.6, "#8fd3ff");
    g.addColorStop(1, "#d8f3ff");
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
}

/** From this ball speed (m/s) a kick sounds like a cannon. */
const HARD_KICK = 18;

export class ToonMatch {
  readonly s: MatchState;
  readonly stick = { x: 0, y: 0 };
  sprint = false;
  paused = false;

  private press: Press | null = null;
  private shake = 0;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CAM_FOV, 0.5, 0.5, 400);
  private readonly field: Field;
  private readonly rigs: Rig[] = [];
  private readonly rings: THREE.Mesh[] = [];
  /** On a narrow (upright) screen the camera sits higher and sees wider: 1 on a wide one. */
  private reach = 1;
  private readonly anims: Animator[] = [];
  /** Who plays tonight, by side and slot. */
  private readonly cast: readonly [readonly HeroDef[], readonly HeroDef[]];
  private readonly fx: Fx;
  private readonly sky: THREE.Texture;
  private readonly ball: THREE.Group;
  private readonly ballShadow: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly ringBack: THREE.Mesh;
  private readonly arrow: THREE.Group;
  private readonly aim: THREE.Mesh;
  private readonly landing: THREE.Mesh;
  private aimAt = -1;
  private readonly px = new Float32Array(PEOPLE);
  private readonly pz = new Float32Array(PEOPLE);
  private readonly pa = new Float32Array(PEOPLE);
  private readonly yaw = new Float32Array(PEOPLE);
  private readonly pb = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly look = new THREE.Vector3(0, 1, 0);
  private readonly camPos = new THREE.Vector3(-CAM_BACK, CAM_UP, 0);
  private readonly spin = new THREE.Quaternion();
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  /** The trick of the super strike in flight, for its smoke. */
  private trick: Trick = Trick.None;
  private trickColor = "#ffffff";
  private lastVz = 0;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private dead = false;
  private frameN = 0;
  private frameSum = 0;
  private dpr: number;
  private hudT = 0;
  private hudKey = "";
  private ended = false;
  private width = 2;
  private height = 1;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, setup: Setup, private readonly hooks: ToonHooks, demo = false) {
    this.cast = castOf(setup.seed);
    this.s = createMatch({ ...setup, tricks: tricksOf(this.cast) }, demo ? null : 0);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    this.renderer.setPixelRatio(this.dpr);

    this.sky = skyTexture();
    this.scene.background = this.sky;
    this.scene.add(new THREE.AmbientLight("#ffffff", 1.1));
    const sun = new THREE.DirectionalLight("#ffffff", 2.2);
    sun.position.set(-30, 60, 25);
    this.scene.add(sun);

    this.field = makeField();
    this.scene.add(this.field.group);
    for (let i = 0; i < PEOPLE; i++) {
      const team = i < SIDE ? 0 : 1, slot = i % SIDE;
      const kit = slot === 0 ? KEEPER_KITS[team] : team ? AWAY_KIT : HOME_KIT;
      const rig = makeHero(this.cast[team][slot], kit, slot === 0);
      rig.root.scale.setScalar(HERO_SCALE);
      this.scene.add(rig.root, rig.shadow);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.62, 28), new THREE.MeshBasicMaterial({ color: TEAM_RING[team], transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      this.scene.add(ring);
      this.rings.push(ring);
      this.rigs.push(rig);
      this.anims.push(new Animator(rig));
    }
    this.fx = new Fx(PEOPLE);
    this.scene.add(this.fx.group);

    this.ball = makeBall();
    this.ball.scale.setScalar(BALL_R * BALL_SHOWN);
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * BALL_SHOWN, 18), new THREE.MeshBasicMaterial({ color: "#1d4a1a", transparent: true, opacity: 0.45, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);

    const ring = new THREE.RingGeometry(0.66, 0.9, RING_SEGMENTS, 1, Math.PI / 2, -Math.PI * 2);
    this.marker = new THREE.Mesh(ring.clone(), new THREE.MeshBasicMaterial({ color: "#d6ff3f", transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 2;
    this.ringBack = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: "#1b1420", transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    this.ringBack.rotation.x = -Math.PI / 2;
    this.ringBack.renderOrder = 1;
    const cone = new THREE.ConeGeometry(0.28, 0.46, 4);
    this.arrow = inked(cone, toon("#d6ff3f"), 0.03);
    this.arrow.rotation.x = Math.PI;
    this.aim = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false }));
    this.aim.rotation.x = -Math.PI / 2;
    this.aim.renderOrder = 1;
    this.aim.visible = false;
    this.landing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.5, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7, depthWrite: false }));
    this.landing.rotation.x = -Math.PI / 2;
    this.landing.visible = false;
    this.scene.add(this.marker, this.ringBack, this.arrow, this.aim, this.landing);

    startMusic();
    this.savePrev();
    for (let i = 0; i < PEOPLE; i++) {
      const p = this.s.players[i];
      this.yaw[i] = Math.atan2(p.hx, p.hz);
    }
    this.focus.set(this.s.ball.x, 0, this.s.ball.z);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Upright the view is narrow: back off and up so both touchlines still show.
    this.reach = clamp(0.8 / (w / h || 1), 1, 1.6);
  }

  act(press: Press) {
    this.press = press;
  }

  /** The team-mate under a touch (box pixels), -1 if there's none near. */
  mateAt(x: number, y: number, w: number, h: number): number {
    const s = this.s;
    if (s.user < 0) return -1;
    const team = s.players[s.user].team;
    const v = new THREE.Vector3();
    let best = -1, top = TOUCH_REACH;
    for (const m of s.players) {
      if (m.team !== team || m.i === s.user) continue;
      v.set(m.x, 1, m.z).project(this.camera);
      const d = Math.hypot((v.x + 1) * 0.5 * w - x, (1 - v.y) * 0.5 * h - y);
      if (d < top) { top = d; best = m.i; }
    }
    return best;
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    stopMusic();
    this.field.dispose();
    this.fx.dispose();
    this.sky.dispose();
    this.renderer.dispose();
  }

  private savePrev() {
    const s = this.s;
    for (let i = 0; i < PEOPLE; i++) {
      this.px[i] = s.players[i].x;
      this.pz[i] = s.players[i].z;
      this.pa[i] = s.players[i].air;
    }
    this.pb.set(s.ball.x, s.ball.y, s.ball.z);
  }

  private frame = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(real, 0.1);
    this.adaptDpr(real);
    if (!this.paused) {
      this.time += dt;
      this.field.update(dt);
      this.acc += dt;
      while (this.acc >= TICK) {
        this.acc -= TICK;
        this.tick();
      }
      this.draw(this.acc / TICK, dt);
      this.fx.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.08;
      this.sendHud();
    }
  };

  private tick() {
    const s = this.s;
    this.savePrev();
    const inp: Input = { ...quantize(this.stick.x, this.stick.y, this.sprint), press: this.press };
    this.press = null;
    stepMatch(s, inp);
    for (const e of s.ev) this.onEvent(e);
    if (s.phase === Phase.FullTime && !this.ended && s.phaseT > 330) {
      this.ended = true;
      this.hooks.onEnd({ home: s.teams[0].name, away: s.teams[1].name, g0: s.teams[0].goals, g1: s.teams[1].goals, s });
    }
  }

  private head(i: number) {
    const p = this.s.players[i];
    return { x: p.x, y: (p.air + 2.1) * HERO_SCALE, z: p.z };
  }

  private onEvent(e: MatchEvent) {
    const s = this.s, b = s.ball;
    const you = s.user >= 0 ? s.players[s.user].team : 0;
    switch (e.t) {
      case "kick": {
        const p = s.players[e.p];
        this.anims[e.p].kickSquash(e.kind === Kick.Super ? 4 : e.speed > HARD_KICK ? 2.5 : 1.2);
        if (e.kind === Kick.Super) { play("hard"); play("blast", 1); }
        // A hard one booms, the harder the deeper; a touch is a «бамс».
        else if (e.speed > HARD_KICK) play("blast", Math.min(1, (e.speed - HARD_KICK) / 12));
        else play("kick", 1 + (s.tick % 5) * 0.06);
        if (e.kind === Kick.Shot && e.speed > HARD_KICK) {
          this.shake = Math.max(this.shake, 0.35);
          this.fx.trail.start(36, "#ffd23f", "#ffffff");
          this.fx.burst(b.x, b.y + 0.4, b.z, null, 1.3, 0.3);
          this.fx.puff(p.x, 0.2, p.z, 0.6);
        }
        break;
      }
      case "super": {
        const p = s.players[e.p];
        const hero = this.cast[p.team][p.slot];
        this.shake = 1;
        haptic("heavy");
        play("super");
        this.trick = e.trick;
        this.trickColor = hero.fire[0];
        this.fx.trail.start(e.trick === Trick.Meteor ? 120 : 90, hero.fire[0], hero.fire[1]);
        this.fx.burst(p.x, 1.8, p.z, "ВЖУХ!", 2.2, 0.8);
        this.fx.ring(p.x, p.z, 8, 0.6, 3);
        const name = TRICK_NAME[e.trick];
        this.hooks.onMessage(p.team === you ? `${hero.name}: «${name}»!` : `«${name}» соперника!`, true);
        if (e.trick === Trick.Zigzag) play("zigzag");
        break;
      }
      case "fly": {
        const p = s.players[e.p];
        const hero = this.cast[p.team][p.slot];
        haptic("medium");
        play("buzz");
        this.fx.ring(p.x, p.z, 7, 0.5, 2.4);
        this.fx.puff(p.x, 0.2, p.z, 0.8);
        this.hooks.onMessage(p.team === you ? `${hero.name} взлетает!` : "Пчела летит к воротам!", true);
        break;
      }
      case "hop":
        play("boing", 1.3);
        this.fx.ring(b.x, b.z, 6, 0.5, 2.2);
        break;
      case "stun": {
        play("blown");
        const h = this.head(e.p);
        this.fx.burst(h.x, 1.6, h.z, "БАЦ!", 2, 0.8);
        this.fx.ring(h.x, h.z, 7, 0.55, 2.4);
        const mine = s.players[e.p].team === you;
        this.hooks.onMessage(mine ? "Бац! Наш видит звёзды 💫" : "Бац! Соперник видит звёзды 💫");
        if (!mine) haptic("medium");
        break;
      }
      case "whiff":
        if (s.players[e.p].team === you) this.hooks.onMessage("Мимо! Подкат наказан");
        break;
      case "meteor":
        play("meteor");
        this.shake = 0.7;
        this.fx.burst(b.x, b.y, b.z, "БУМ!", 2, 0.6);
        break;
      case "blown": {
        play("blown");
        const p = s.players[e.p];
        this.fx.burst(p.x, 1.5, p.z, "ХРЯСЬ!", 1.9, 0.7);
        this.hooks.onMessage(p.role === "GK" ? "Вратаря снесло!" : "Снесло с ног!");
        break;
      }
      case "charged":
        if (e.team === you) {
          play("charged");
          this.hooks.onMessage("Суперудар заряжен ⚡");
        }
        break;
      case "wall":
        this.field.boardHit(b.x, b.z, e.speed);
        if (e.speed > 4) play("boing", e.speed > 14 ? 0.8 : 1.2);
        if (e.speed > 9) this.fx.burst(b.x, b.y + 0.3, b.z, null, 1, 0.25);
        break;
      case "golden":
        play("golden");
        this.hooks.onMessage("Золотой гол! Кто забьёт — тот победил", true);
        break;
      case "post": case "bar":
        play("post");
        this.fx.burst(b.x, b.y, b.z, "ДЗЫНЬ!", 1.8, 0.6);
        this.hooks.onMessage(e.t === "post" ? "Штанга!" : "Перекладина!");
        break;
      case "net":
        this.field.netHit(b.x > 0 ? 1 : -1);
        play("net");
        break;
      case "goal":
        this.field.cheer(e.team);
        this.field.netHit(b.x > 0 ? 1 : -1);
        this.fx.burst(b.x > 0 ? HALF_L - 1 : -HALF_L + 1, 2.4, b.z * 0.5, "ГОЛ!", 3.2, 1.4);
        play(e.team === you ? "goal" : "conceded");
        this.hooks.onMessage(e.kind === Kick.Super ? "ГОЛ! СУПЕРУДАР!" : e.long ? "ГОЛ! Издали!" : e.kind === Kick.Header ? "ГОЛ! Головой!" : "ГОЛ!", true);
        break;
      case "save":
        play("save");
        this.hooks.onMessage(e.held ? "Вратарь забирает" : "Сейв!");
        break;
      case "whistle":
        whistle(e.n);
        break;
      case "foul":
        play("foul");
        this.hooks.onMessage("Жёстко! Играем дальше");
        break;
      case "feint":
        if (e.beat >= 0) this.hooks.onMessage("Красивый финт!");
        break;
      default:
    }
  }

  private draw(alpha: number, dt: number) {
    const s = this.s;
    this.updateCamera(dt);
    for (let i = 0; i < PEOPLE; i++) {
      const p = s.players[i], rig = this.rigs[i], an = this.anims[i];
      const target = Math.atan2(p.hx, p.hz);
      const sharp = p.act === Act.Slide || p.act === Act.Dive || p.act === Act.Kick || p.act === Act.Fly ? 30 : 16;
      this.yaw[i] += shortest(this.yaw[i], target) * damp(sharp, dt);
      const x = this.px[i] + (p.x - this.px[i]) * alpha, z = this.pz[i] + (p.z - this.pz[i]) * alpha;
      const air = this.pa[i] + (p.air - this.pa[i]) * alpha;
      rig.root.position.set(x, air * 1.4, z);
      rig.root.rotation.y = this.yaw[i];
      rig.shadow.position.set(x, 0.015, z);
      rig.shadow.scale.setScalar(HERO_SCALE * (p.act === Act.Down || p.act === Act.Slide ? 1.5 : 1) / (1 + air));
      this.rings[i].position.set(x, 0.02, z);
      this.rings[i].scale.setScalar(HERO_SCALE);
      an.update(p, dt, s.ball.owner === i && p.role === "GK");
      const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
      if (an.step) this.fx.puff(x - p.hx * 0.2, 0.12, z - p.hz * 0.2, v > SPRINT_LINES ? 0.55 : 0.38, 0.4, -p.vx * 0.08, 0.5, -p.vz * 0.08);
      if (an.landed) this.fx.ring(x, z, 5, 0.4, 1.5);
      if (p.act === Act.Fly && p.air > 0.3 && (s.tick + i) % 4 === 0) this.fx.puff(x - p.hx * 0.4, air * 1.4 + 0.7, z - p.hz * 0.4, 0.35, 0.4, -p.vx * 0.1, 0.1, -p.vz * 0.1, this.cast[p.team][p.slot].fire[1]);
      if (p.act === Act.Slide && p.actT < 26 && (s.tick + i) % 3 === 0) this.fx.puff(x + p.hx * 0.6, 0.15, z + p.hz * 0.6, 0.6, 0.5, -p.vx * 0.2, 0.9, -p.vz * 0.2);
      if (v > SPRINT_LINES && p.act === Act.None) this.fx.speedLines(x, z, p.vx / v, p.vz / v, v, this.time * 8 + i);
      const stars = this.fx.stars[i];
      stars.visible = (p.act === Act.Down || p.act === Act.Getup) && p.sub === STUNNED;
      if (stars.visible) {
        // Lying down, the head is a metre off along his back; up, it's over him.
        const down = p.act === Act.Down ? clamp(p.actT / 8, 0, 1) : 1 - clamp(p.actT / 20, 0, 1);
        stars.position.set(x - p.hx * 1.35 * down, 0.75 + (1 - down) * 1.7, z - p.hz * 1.35 * down);
        stars.rotation.y += dt * 6;
        stars.rotation.z = Math.sin(this.time * 4) * 0.2;
      }
    }
    const b = s.ball;
    const x = this.pb.x + (b.x - this.pb.x) * alpha, y = this.pb.y + (b.y - this.pb.y) * alpha, z = this.pb.z + (b.z - this.pb.z) * alpha;
    const held = b.owner >= 0 && (s.players[b.owner].act === Act.Hold || s.players[b.owner].act === Act.Catch);
    const r = BALL_R * BALL_SHOWN;
    this.placeBall(x, held ? Math.max(y, 1.05) : Math.max(y, BALL_R) + (r - BALL_R), z, b.vx, b.vz, dt);
    this.superFx(x, y, z);
    this.fx.trail.draw(x, Math.max(y, r), z, this.camera.position, dt, r * 0.95);
    this.drawMarkers(alpha, dt);
  }

  /** The super strike's own smoke on its way. */
  private superFx(x: number, y: number, z: number) {
    const b = this.s.ball;
    if (b.trick === Trick.None || b.kick !== Kick.Super || b.owner >= 0) {
      this.trick = Trick.None;
      return;
    }
    const t = this.s.tick;
    switch (this.trick) {
      case Trick.Cannon:
        if (t % 2 === 0) this.fx.puff(x, y, z, 0.7, 0.6, 0, 0.4, 0, "#9a9aa8");
        break;
      case Trick.Zigzag:
        if (Math.sign(b.vz) !== Math.sign(this.lastVz)) this.fx.burst(x, y, z, null, 0.9, 0.2);
        break;
      case Trick.Meteor:
        if (t % 2 === 0) this.fx.puff(x, y, z, 0.8, 0.5, 0, 0.3, 0, b.trickV ? "#ff8a1f" : this.trickColor);
        break;
      default:
        if (t % 3 === 0) this.fx.puff(x, y, z, 0.45, 0.5, 0, 0.2, 0, this.trickColor);
    }
    this.lastVz = b.vz;
  }

  private placeBall(x: number, y: number, z: number, vx: number, vz: number, dt: number) {
    this.ball.position.set(x, y, z);
    const v = Math.sqrt(vx * vx + vz * vz);
    if (v > 0.1) {
      this.tmp.set(vz / v, 0, -vx / v);
      this.tmpQ.setFromAxisAngle(this.tmp, (v / (BALL_R * BALL_SHOWN)) * dt);
      this.spin.premultiply(this.tmpQ);
      this.ball.quaternion.copy(this.spin);
    }
    this.ballShadow.position.set(x + y * 0.3, 0.02, z - y * 0.25);
    this.ballShadow.scale.setScalar(1 + y * 0.06);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.45 / (1 + y * 0.15);
  }

  private drawMarkers(alpha: number, dt: number) {
    const s = this.s;
    const show = s.user >= 0 && s.phase !== Phase.FullTime && s.phase !== Phase.Goal;
    this.marker.visible = show;
    this.arrow.visible = show;
    this.ringBack.visible = show;
    if (s.tick % 6 === 0) this.aimAt = show ? passTarget(s, this.stick.y, this.stick.x) : -1;
    this.aim.visible = this.aimAt >= 0;
    if (this.aimAt >= 0) {
      const m = s.players[this.aimAt];
      this.aim.position.set(this.px[m.i] + (m.x - this.px[m.i]) * alpha, 0.03, this.pz[m.i] + (m.z - this.pz[m.i]) * alpha);
    }
    if (show) {
      const p = s.players[s.user];
      const x = this.px[p.i] + (p.x - this.px[p.i]) * alpha, z = this.pz[p.i] + (p.z - this.pz[p.i]) * alpha;
      const k = 1 + Math.sin(s.tick * 0.12) * 0.05;
      this.marker.position.set(x, 0.03, z);
      this.marker.scale.set(k, k, 1);
      this.ringBack.position.set(x, 0.025, z);
      this.ringBack.scale.set(k, k, 1);
      this.marker.geometry.setDrawRange(0, 6 * Math.max(1, Math.round(RING_SEGMENTS * p.stamina)));
      (this.marker.material as THREE.MeshBasicMaterial).color.set(p.stamina > 0.5 ? "#d6ff3f" : p.stamina > 0.25 ? "#fbbf24" : "#ef4444");
      this.arrow.position.set(x, 2.75 * HERO_SCALE + p.air + Math.sin(s.tick * 0.09) * 0.08, z);
      this.arrow.rotation.y += dt * 2.4;
    }
    const b = s.ball;
    let on = false;
    if (b.owner < 0 && b.y > 2.2) {
      const start = Math.max(0, Math.floor((s.tick - s.predFrom) / PRED_STEP));
      for (let i = start; i < s.predN; i++) {
        if (s.pred[i * 3 + 1] < 1.5) {
          this.landing.position.set(s.pred[i * 3], 0.03, s.pred[i * 3 + 2]);
          on = true;
          break;
        }
      }
    }
    this.landing.visible = on;
  }

  private updateCamera(dt: number) {
    const s = this.s, b = s.ball;
    const cam = this.camera;
    let fov = CAM_FOV;
    if (s.phase === Phase.Goal && s.lastGoal) {
      // To the scorer, low and close, while he dances.
      const c = s.players[s.lastGoal.p >= 0 ? s.lastGoal.p : 0];
      const dir = s.lastGoal.team === 0 ? 1 : -1;
      this.camPos.lerp(this.tmp.set(c.x - dir * 5.5, 3, c.z + 5.5), damp(1.8, dt));
      this.look.lerp(this.tmp.set(c.x, 1.3, c.z), damp(5, dt));
      fov = 50;
    } else {
      const ownerV = b.owner >= 0 ? s.players[b.owner] : null;
      const vx = ownerV ? ownerV.vx : b.vx, vz = ownerV ? ownerV.vz : b.vz;
      const fx = b.x + clamp(vx * 0.35, -3, 3);
      const fz = b.z + clamp(vz * 0.2, -2, 2);
      this.focus.x += (fx - this.focus.x) * damp(3, dt);
      this.focus.z += (fz - this.focus.z) * damp(2.4, dt);
      // Follows the ball all the way to either touchline: it slides part of the
      // way across and turns for the rest, so the side of the pitch the ball is
      // on comes into view; further back and higher on a narrow screen.
      const cx = clamp(this.focus.x, -HALF_L + 4, HALF_L - 4);
      const lz = clamp(this.focus.z * 0.85, -HALF_W + 2, HALF_W - 2);
      const back = CAM_BACK * (1 + (this.reach - 1) * 0.25), up = CAM_UP * (1 + (this.reach - 1) * 0.55);
      fov = CAM_FOV + (this.reach - 1) * 34;
      this.camPos.x += (cx - back - this.camPos.x) * damp(3.2, dt);
      this.camPos.y += (up - this.camPos.y) * damp(1.6, dt);
      this.camPos.z += (lz * CAM_SLIDE - this.camPos.z) * damp(2.6, dt);
      this.look.lerp(this.tmp.set(cx + CAM_AHEAD, 0, lz), damp(5, dt));
    }
    this.shake = Math.max(0, this.shake - dt * 1.8);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      const k = this.shake * this.shake * 0.35;
      cam.position.x += Math.sin(this.s.tick * 1.7) * k;
      cam.position.y += Math.cos(this.s.tick * 2.3) * k;
    }
    cam.lookAt(this.look);
    const f = cam.fov + (fov - cam.fov) * damp(2, dt);
    if (Math.abs(cam.fov - f) > 0.01) {
      cam.fov = f;
      cam.updateProjectionMatrix();
    }
  }

  private sendHud() {
    const s = this.s;
    const u = s.user >= 0 ? s.players[s.user] : null;
    const set = s.set;
    const taking = !!(u && set && set.taker === u.i);
    const hud: Hud = {
      g0: s.teams[0].goals, g1: s.teams[1].goals, clock: clockText(s),
      attack: !!(u && (s.ball.owner === u.i || taking || (s.phase === Phase.Play && s.ball.owner < 0 && !theirGroundPass(s, u.team)))),
      setKind: taking ? set!.kind : null,
      keeper: !!(u && u.role === "GK" && (s.ball.owner === u.i || taking) && u.act !== Act.None),
      chipHere: !!u && !set && u.x * (u.team === 0 ? 1 : -1) > HALF_L - 9 && Math.abs(u.z) < 6,
      power: u ? Math.round(s.energy[u.team] * 20) / 20 : 0,
      replay: false,
      ended: s.phase === Phase.FullTime,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.hooks.onHud(hud);
    }
  }

  private adaptDpr(real: number) {
    this.frameN += 1;
    this.frameSum += real;
    if (this.frameN < 90) return;
    const avg = this.frameSum / this.frameN;
    this.frameN = 0;
    this.frameSum = 0;
    const cap = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    let next = this.dpr;
    if (avg > 0.0215) next = Math.max(1, this.dpr - 0.2);
    else if (avg < 0.0172 && this.dpr < cap) next = Math.min(cap, this.dpr + 0.05);
    if (next !== this.dpr) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(this.width, this.height, false);
    }
  }
}
