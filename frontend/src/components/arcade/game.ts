/** «Аркада 4 на 4» on screen: steps the engine at a fixed 60 Hz, turns its
 * state into footballers, a ball, a camera behind and above the human's side
 * (a phone held upright) and sound, keeps the last few seconds for the replay
 * of a goal. It only ever reads the simulation; what the human does reaches it
 * as one quantized `Input` per tick. */
import * as THREE from "three";

import { ballGeometry } from "@/components/freeKick3d/textures";
import { play, startMusic, stopMusic } from "./sfx";
import {
  Act, BALL_R, HALF_L, HALF_W, HZ, Kick, PRED_STEP, Phase, SIDE, TICK, TRICK_NAME, Trick, clamp, type MatchEvent, type MatchState, type Setup,
} from "@/lib/arcade/core";
import { STUNNED, clockText, createMatch, passTarget, stepMatch, type Input, type Press } from "@/lib/arcade/engine";

import type { MatchAssets } from "./assets";
import { Motion } from "./motion";
import { PEOPLE, makeSquad, type Look, type Squad } from "./squad";
import { SUN, makeStadium, type Stadium } from "./stadium";
import { whistle } from "./whistle";
import { haptic } from "@/lib/telegram";

const haptics = () => haptic("heavy");

/** A touch over its real size, to be seen on a phone, not more. */
const BALL_SHOWN = 1.1;
/** Piglets in yellow, boars in green; the keepers stand out. */
/** The trail of each super strike: cannon fire, the zigzag's lightning, the meteor's purple flame. */
const TRICK_FIRE: Record<number, [string, string]> = {
  [Trick.Cannon]: ["#ff4010", "#ffd833"],
  [Trick.Zigzag]: ["#1aa0ff", "#c8f6ff"],
  [Trick.Meteor]: ["#8a1cff", "#ff5ad0"],
};

export const HOME = { shirt: "#d4202f", shorts: "#ffffff", socks: "#d4202f" };
export const AWAY = { shirt: "#f2f4f8", shorts: "#1c3f94", socks: "#1c3f94" };
const KEEPER_HOME = { shirt: "#1bb36b", shorts: "#10243d", socks: "#1bb36b" };
const KEEPER_AWAY = { shirt: "#f7c81e", shorts: "#2a2a2a", socks: "#f7c81e" };
const SKINS = ["#f1d2bd", "#e6b896", "#c98f68", "#7a4a32", "#f4dcc9", "#9c6646", "#e0ac86"];
const HAIRS = ["#2b1d14", "#3a2a20", "#14100d", "#6b4a2c", "#a97c42", "#20160f"];
const NUMBERS = [1, 5, 8, 10];

function looks(seed: number): Look[] {
  const out: Look[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const team = i < SIDE ? 0 : 1, slot = i % SIDE;
    const kit = slot === 0 ? (team ? KEEPER_AWAY : KEEPER_HOME) : team ? AWAY : HOME;
    const n = Math.imul(i + 3, seed | 1) >>> 7;
    out.push({ kit, skin: SKINS[n % SKINS.length], hair: HAIRS[(n >>> 3) % HAIRS.length], number: NUMBERS[slot] });
  }
  return out;
}

/** The stick (screen axes, up +) as the engine's input: the camera looks up
 * the pitch along +x, so up is +x and right is +z. 16 directions, 3 gears. */
export function quantize(x: number, y: number, sprint: boolean): { dir: number; gear: number } {
  const l = Math.sqrt(x * x + y * y);
  if (l < 0.05) return { dir: -1, gear: 0 };
  const k = Math.round(Math.atan2(x, y) / (Math.PI / 8));
  return { dir: ((k % 16) + 16) % 16, gear: sprint ? 3 : l < 0.55 ? 1 : 2 };
}

/** Rolling to one of theirs: there's something to contest. Anything in the air
 * or loose is a ball to play, and the buttons are for playing it. */
function theirGroundPass(s: MatchState, team: 0 | 1) {
  const b = s.ball;
  if (b.to < 0 || s.players[b.to].team === team) return false;
  return b.kick === Kick.Pass || b.kick === Kick.Through || b.kick === Kick.GkRoll;
}

export type GameEnd = { home: string; away: string; g0: number; g1: number; s: MatchState };

export type Hud = {
  g0: number; g1: number; clock: string;
  /** The human's team has the ball at his feet, or he takes the restart. */
  attack: boolean;
  /** He stands over a set piece. */
  setKind: string | null;
  /** The ball is in his keeper's hands, or he takes the goal kick. */
  keeper: boolean;
  /** In front of goal: the lofted ball here is the chip. */
  chipHere: boolean;
  /** The human's man's super strike, 0..1 (in twentieths). */
  power: number;
  replay: boolean;
  ended: boolean;
};

export type GameHooks = {
  onHud: (h: Hud) => void;
  onMessage: (text: string, big?: boolean) => void;
  onEnd: (e: GameEnd) => void;
};

/** Seconds of play the frame rate is averaged over before the resolution moves. */
const FPS_SAMPLE = 0.75;
const DPR_MIN = 0.6;
const DPR_MAX = 2;
const DPR_START = 1.25;
/** In a replay's close-up, metres from the camera within which a man wears the
 * full model. In play everyone wears the light one: on a phone they are a few
 * dozen pixels tall, it looks the same and skins a quarter of the vertices. */
const NEAR_LOD = 19;
const RING = 420;
const REC = 3 + 7 * PEOPLE;
const REPLAY_RATE = 0.5;
/** Ticks into the celebration when the replay cuts in. */
const REPLAY_AT = 100;
/** Real speed: a touch under real time, so the play reads on a phone. */
const GAME_SPEED = 0.85;
const RING_SEGMENTS = 64;

/** A renderer the phone can give: weaker phones refuse a smoothed, high-power
 * context, so ask for less before giving up. */
function makeRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const asks: THREE.WebGLRendererParameters[] = [
    // Smoothing costs a lot on a dense phone screen and hardly shows there.
    { antialias: (window.devicePixelRatio || 1) < 1.5, powerPreference: "high-performance" },
    { antialias: false, powerPreference: "default" },
    { antialias: false, powerPreference: "low-power", precision: "mediump" },
  ];
  let last: unknown = null;
  for (const ask of asks) {
    try {
      return new THREE.WebGLRenderer({ canvas, stencil: false, ...ask });
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("WebGL недоступен на этом устройстве");
}
/** The camera: metres behind the play, up, the point it looks at ahead of it, its (vertical) field. */
const CAM_BACK = 12;
const CAM_UP = 13;
const CAM_AHEAD = 4;
const CAM_FOV = 62;
/** How near a touch has to come to a man to mean him (px). */
const TOUCH_REACH = 48;

const shortest = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

export class MatchGame {
  readonly s: MatchState;
  /** Set by the controls. */
  readonly stick = { x: 0, y: 0 };
  sprint = false;
  contain = false;
  paused = false;

  private press: Press | null = null;
  /** The camera's shake after a super strike, decaying. */
  private shake = 0;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 2, 1, 900);
  private readonly stadium: Stadium;
  private readonly squad: Squad;
  /** Stars over each man's head while a slide has him seeing them. */
  private readonly stars: THREE.Group[];
  private readonly motion: Motion;
  private readonly ball: THREE.Mesh;
  private readonly ballShadow: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly arrow: THREE.Mesh;
  /** Who a pass would go to right now. */
  private readonly aim: THREE.Mesh;
  private aimAt = -1;
  /** The ring under the human's man is his legs: the arc left is what's left. */
  private readonly ringBack: THREE.Mesh;
  private readonly speed = new Float32Array(PEOPLE);
  private readonly roll = new Float32Array(PEOPLE);
  private readonly pitch = new Float32Array(PEOPLE);
  private readonly landing: THREE.Mesh;
  private readonly trail: { mesh: THREE.Mesh; pos: Float32Array; at: number; attr: THREE.BufferAttribute; fade: Float32Array; fadeAttr: THREE.BufferAttribute; x: Float32Array; y: Float32Array; z: Float32Array; on: number; hot: { value: number }; tint: { value: THREE.Color[] } };
  private readonly px = new Float32Array(PEOPLE);
  private readonly pz = new Float32Array(PEOPLE);
  private readonly pa = new Float32Array(PEOPLE);
  private readonly yaw = new Float32Array(PEOPLE);
  private readonly turned = new Uint8Array(PEOPLE);
  private readonly pb = new THREE.Vector3();
  private readonly focus = new THREE.Vector3(0, 0, 0);
  private readonly look = new THREE.Vector3(0, 1, 0);
  private readonly camPos = new THREE.Vector3(-CAM_BACK, CAM_UP, 0);
  private readonly spin = new THREE.Quaternion();
  private readonly ring = new Float32Array(RING * REC);
  private ringTick = 0;
  private lastKickTick = 0;
  private goalTick = -1;
  private replayF = -1;
  private replayEnd = 0;
  private replayed = false;
  private fov = 24;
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
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly demo: boolean;

  constructor(canvas: HTMLCanvasElement, assets: MatchAssets, setup: Setup, private readonly hooks: GameHooks, demo = false) {
    this.demo = demo;
    this.s = createMatch(setup, demo ? null : 0);
    this.renderer = makeRenderer(canvas);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Start modest; `adaptDpr` sharpens it while the phone keeps up.
    this.dpr = Math.min(window.devicePixelRatio || 1, DPR_START);
    this.renderer.setPixelRatio(this.dpr);

    this.scene.add(new THREE.HemisphereLight("#eaf4ff", "#d9b98a", 1.6));
    const sun = new THREE.DirectionalLight("#fff2dc", 2.6);
    sun.position.copy(SUN).multiplyScalar(100);
    this.scene.add(sun);

    this.stadium = makeStadium(assets, [HOME.shirt, AWAY.shorts]);
    this.scene.add(this.stadium.group);
    this.squad = makeSquad(assets.near, assets.far, assets.baked, assets.map, assets.hairMap, looks(setup.seed));
    this.scene.add(this.squad.group);
    this.stars = this.makeStars();
    this.motion = new Motion(assets.baked, assets.moves, assets.paces, PEOPLE);

    const geo = ballGeometry();
    geo.computeBoundingSphere();
    const shown = (BALL_R * BALL_SHOWN) / geo.boundingSphere!.radius;
    this.ball = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.ball.scale.setScalar(shown);
    this.scene.add(this.ball);
    const blob = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * BALL_SHOWN, 18), new THREE.MeshBasicMaterial({ color: "#071a0c", transparent: true, opacity: 0.45, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    this.ballShadow = blob;
    this.scene.add(blob);

    const ring = new THREE.RingGeometry(0.62, 0.88, RING_SEGMENTS, 1, Math.PI / 2, -Math.PI * 2);
    this.marker = new THREE.Mesh(ring.clone(), new THREE.MeshBasicMaterial({ color: "#d6ff3f", transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 2;
    this.scene.add(this.marker);
    this.ringBack = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.ringBack.rotation.x = -Math.PI / 2;
    this.ringBack.renderOrder = 1;
    this.scene.add(this.ringBack);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 4), new THREE.MeshBasicMaterial({ color: "#d6ff3f", toneMapped: false }));
    this.arrow.rotation.x = Math.PI;
    this.scene.add(this.arrow);
    this.aim = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.68, 28), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    this.aim.rotation.x = -Math.PI / 2;
    this.aim.renderOrder = 1;
    this.aim.visible = false;
    this.scene.add(this.aim);
    this.landing = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    this.landing.rotation.x = -Math.PI / 2;
    this.landing.visible = false;
    this.scene.add(this.landing);

    this.trail = this.makeTrail();
    startMusic();
    this.motion.snap(this.s);
    this.savePrev();
    this.focus.set(this.s.ball.x, 0, this.s.ball.z);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Called with the box's size in CSS pixels (the landscape box, rotated or not). */
  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** A button was let go. */
  act(press: Press) {
    if (this.replayF >= 0) {
      this.endReplay();
      return;
    }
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

  skipReplay() {
    if (this.replayF >= 0) this.endReplay();
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    stopMusic();
    this.squad.dispose();
    this.stadium.dispose();
    this.renderer.dispose();
  }

  private makeStars(): THREE.Group[] {
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const mat = new THREE.MeshBasicMaterial({ color: "#ffe14a", toneMapped: false });
    return Array.from({ length: PEOPLE }, () => {
      const g = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(geo, mat);
        const a = (k / 4) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.38, Math.sin(k * 2.1) * 0.05, Math.sin(a) * 0.38);
        g.add(m);
      }
      g.visible = false;
      this.scene.add(g);
      return g;
    });
  }

  private makeTrail() {
    const n = 18;
    const pos = new Float32Array(n * 2 * 3), fade = new Float32Array(n * 2);
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    const fadeAttr = new THREE.BufferAttribute(fade, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", attr);
    geo.setAttribute("aFade", fadeAttr);
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: "attribute float aFade; varying float vF; void main(){ vF = aFade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
      uniforms: { uHot: { value: 0 }, uTint: { value: [new THREE.Color(1, 0.25, 0.05), new THREE.Color(1, 0.85, 0.2)] } },
      // White for a hard shot, the super strike's own colours for it.
      fragmentShader: "uniform float uHot; uniform vec3 uTint[2]; varying float vF; void main(){ vec3 c = mix(vec3(1., .95, .75), mix(uTint[0], uTint[1], vF), uHot); gl_FragColor = vec4(c * vF * vF * (.75 + uHot * .6), 1.); }",
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.scene.add(mesh);
    return { mesh, pos, at: 0, attr, fade, fadeAttr, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), on: 0, hot: mat.uniforms.uHot, tint: mat.uniforms.uTint };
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
      this.stadium.update(dt);
      if (this.replayF >= 0) this.playReplay(dt);
      else this.live(dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.08;
      this.sendHud();
    }
  };

  private live(dt: number) {
    this.acc += dt * GAME_SPEED;
    while (this.acc >= TICK) {
      this.acc -= TICK;
      this.tick();
      if (this.replayF >= 0) return;
    }
    this.draw(this.acc / TICK, dt);
  }

  private tick() {
    const s = this.s;
    this.savePrev();
    const inp: Input = { ...quantize(this.stick.x, this.stick.y, this.sprint), press: this.press };
    this.press = null;
    stepMatch(s, inp);
    for (const e of s.ev) this.onEvent(e);
    for (let i = 0; i < PEOPLE; i++) this.motion.update(i, s.players[i], s, TICK);
    this.record();
    if (s.phase === Phase.Goal && !this.replayed && !s.lastGoal?.scene && s.phaseT >= REPLAY_AT) this.startReplay();
    if (s.phase !== Phase.Goal) this.replayed = false;
    if (s.phase === Phase.FullTime && !this.ended && s.phaseT > 330) {
      this.ended = true;
      this.hooks.onEnd({ home: s.teams[0].name, away: s.teams[1].name, g0: s.teams[0].goals, g1: s.teams[1].goals, s });
    }
  }

  private onEvent(e: MatchEvent) {
    const s = this.s;
    const you = s.user >= 0 ? s.players[s.user].team : 0;
    switch (e.t) {
      case "kick":
        this.lastKickTick = s.tick;
        if (e.kind === Kick.Super) play("hard");
        else play("kick", e.speed > 20 ? 0.8 : 1 + (s.tick % 5) * 0.06);
        if (e.kind === Kick.Super) { this.trail.on = 70; this.trail.hot.value = 1; }
        else if (e.kind === Kick.Shot && e.speed > 20) { this.trail.on = 40; this.trail.hot.value = 0; }
        break;
      case "super": {
        this.shake = 1;
        haptics();
        play("super");
        const [a, b] = TRICK_FIRE[e.trick] ?? TRICK_FIRE[Trick.Cannon];
        this.trail.tint.value[0].set(a); this.trail.tint.value[1].set(b);
        const name = TRICK_NAME[e.trick];
        this.hooks.onMessage(s.players[e.p].team === you ? `СУПЕРУДАР: ${name}!` : `${name} соперника!`, true);
        if (e.trick === Trick.Zigzag) play("zigzag");
        break;
      }
      case "stun": {
        play("blown");
        const mine = s.players[e.p].team === you;
        this.hooks.onMessage(mine ? "Сбили! Наш оглушён 💫" : "Подкат! Соперник оглушён 💫");
        if (!mine) haptic("medium");
        break;
      }
      case "whiff":
        if (s.players[e.p].team === you) this.hooks.onMessage("Мимо! Подкат наказан");
        break;
      case "meteor":
        play("meteor");
        this.shake = 0.7;
        break;
      case "blown":
        play("blown");
        this.hooks.onMessage(s.players[e.p].role === "GK" ? "Вратаря снесло!" : "Снесло с ног!");
        break;
      case "charged":
        if (e.team === you) {
          play("charged");
          this.hooks.onMessage("Суперудар заряжен ⚡");
        }
        break;
      case "wall":
        this.stadium.boardHit(s.ball.x, s.ball.z, e.speed);
        if (e.speed > 4) play("boing", e.speed > 14 ? 0.8 : 1.2);
        break;
      case "golden":
        play("golden");
        this.hooks.onMessage("Золотой гол! Кто забьёт — тот победил", true);
        break;
      case "post": case "bar":
        play("post");
        this.hooks.onMessage(e.t === "post" ? "Штанга!" : "Перекладина!");
        break;
      case "net": {
        const b = s.ball;
        this.stadium.netHit(b.x > 0 ? 1 : -1, b.y, b.z, Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz) + 8);
        play("net");
        break;
      }
      case "goal":
        this.goalTick = s.tick;
        this.stadium.cheer(e.team);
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

  private place(i: number, x: number, y: number, z: number, yaw: number, a: number, b: number, w: number, roll = 0, pitch = 0) {
    const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
    this.squad.set(i, x, y, z, yaw, a, b, w, this.replayF >= 0 && dx * dx + dz * dz < NEAR_LOD * NEAR_LOD, roll, pitch);
  }

  private draw(alpha: number, dt: number) {
    const s = this.s;
    this.updateCamera(dt);
    for (let i = 0; i < PEOPLE; i++) {
      const p = s.players[i];
      const target = Math.atan2(p.hx, p.hz);
      if (this.motion.turning(i)) this.turned[i] = 1;
      else if (this.turned[i]) { this.turned[i] = 0; this.yaw[i] = target; }
      // The engine turns him already: the body follows it at once, or he'd
      // be seen running one way while facing another.
      else this.yaw[i] += shortest(this.yaw[i], target) * damp(38, dt);
      // Into the bends, and over the toes when he pushes off.
      const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
      const free = p.act === Act.None;
      const dv = dt > 0 ? (v - this.speed[i]) / dt : 0;
      this.speed[i] = v;
      this.roll[i] += ((free ? clamp(-shortest(this.yaw[i], target) * v * 0.075, -0.17, 0.17) : 0) - this.roll[i]) * damp(9, dt);
      this.pitch[i] += ((free ? clamp(dv * 0.018, -0.07, 0.1) : 0) - this.pitch[i]) * damp(7, dt);
      const pose = this.motion.pose[i];
      this.place(i, this.px[i] + (p.x - this.px[i]) * alpha, this.pa[i] + (p.air - this.pa[i]) * alpha, this.pz[i] + (p.z - this.pz[i]) * alpha, this.yaw[i], pose.rowA, pose.rowB, pose.w, this.roll[i], this.pitch[i]);
    }
    this.squad.commit();
    for (let i = 0; i < PEOPLE; i++) {
      const p = s.players[i], g = this.stars[i];
      g.visible = (p.act === Act.Down || p.act === Act.Getup) && p.sub === STUNNED;
      if (!g.visible) continue;
      const x = this.px[i] + (p.x - this.px[i]) * alpha, z = this.pz[i] + (p.z - this.pz[i]) * alpha;
      // Lying down, the head is a metre off along his back; up, it's over him.
      const down = p.act === Act.Down ? clamp(p.actT / 14, 0, 1) : 1 - clamp(p.actT / 20, 0, 1);
      g.position.set(x - p.hx * 0.9 * down, 0.55 + (1 - down) * 1.35, z - p.hz * 0.9 * down);
      g.rotation.y += dt * 5;
    }
    const b = s.ball;
    const x = this.pb.x + (b.x - this.pb.x) * alpha, y = this.pb.y + (b.y - this.pb.y) * alpha, z = this.pb.z + (b.z - this.pb.z) * alpha;
    const held = b.owner >= 0 && (s.players[b.owner].act === Act.Hold || s.players[b.owner].act === Act.Catch);
    this.placeBall(x, Math.max(y, held ? 0.9 : BALL_R), z, b.vx, b.vz, dt);
    this.drawTrail(x, y, z, dt);
    this.drawMarkers(alpha, dt);
  }

  private placeBall(x: number, y: number, z: number, vx: number, vz: number, dt: number) {
    this.ball.position.set(x, y, z);
    const v = Math.sqrt(vx * vx + vz * vz);
    if (v > 0.1) {
      this.tmp.set(vz / v, 0, -vx / v);
      this.tmpQ.setFromAxisAngle(this.tmp, (v / BALL_R) * dt);
      this.spin.premultiply(this.tmpQ);
      this.ball.quaternion.copy(this.spin);
    }
    this.ballShadow.position.set(x - (SUN.x / SUN.y) * y, 0.02, z - (SUN.z / SUN.y) * y);
    const k = 1 / (1 + y * 0.12);
    this.ballShadow.scale.setScalar(1 + y * 0.05);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.45 * k;
  }

  private drawTrail(x: number, y: number, z: number, dt: number) {
    const t = this.trail, n = t.x.length;
    t.on = Math.max(0, t.on - dt * 60);
    t.mesh.visible = t.on > 0;
    if (!t.mesh.visible) {
      t.x.fill(x); t.y.fill(y); t.z.fill(z);
      return;
    }
    for (let i = n - 1; i > 0; i--) { t.x[i] = t.x[i - 1]; t.y[i] = t.y[i - 1]; t.z[i] = t.z[i - 1]; }
    t.x[0] = x; t.y[0] = y; t.z[0] = z;
    const cam = this.camera.position;
    for (let i = 0; i < n; i++) {
      const j = Math.min(i + 1, n - 1), h = Math.max(i - 1, 0);
      let dx = t.x[h] - t.x[j], dy = t.y[h] - t.y[j], dz = t.z[h] - t.z[j];
      const vx = cam.x - t.x[i], vy = cam.y - t.y[i], vz = cam.z - t.z[i];
      const ox = dy * vz - dz * vy, oy = dz * vx - dx * vz, oz = dx * vy - dy * vx;
      const l = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
      dx = ox / l; dy = oy / l; dz = oz / l;
      const f = 1 - i / n, w = BALL_R * 1.1 * f;
      t.pos.set([t.x[i] + dx * w, t.y[i] + dy * w, t.z[i] + dz * w, t.x[i] - dx * w, t.y[i] - dy * w, t.z[i] - dz * w], i * 6);
      t.fade[i * 2] = t.fade[i * 2 + 1] = f * Math.min(1, t.on / 12);
    }
    t.attr.needsUpdate = true;
    t.fadeAttr.needsUpdate = true;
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
      this.arrow.position.set(x, 2.32 + Math.sin(s.tick * 0.09) * 0.06, z);
      this.arrow.rotation.y += dt * 2.4;
    }
    // Where a ball in the air comes down.
    const b = s.ball;
    let on = false;
    if (b.owner < 0 && b.y > 2.2) {
      const start = Math.max(0, Math.floor((s.tick - s.predFrom) / PRED_STEP));
      for (let i = start; i < s.predN; i++) {
        const y = s.pred[i * 3 + 1];
        if (y < 1.5) {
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
    if (s.phase === Phase.Goal && s.lastGoal) {
      const c = s.players[s.lastGoal.p >= 0 ? s.lastGoal.p : 0];
      const dir = s.lastGoal.team === 0 ? 1 : -1;
      this.camPos.lerp(this.tmp.set(c.x - dir * 6, 2.4, c.z + 7), damp(1.8, dt));
      this.look.lerp(this.tmp.set(c.x, 1.1, c.z), damp(5, dt));
      this.fov += (26 - this.fov) * damp(2, dt);
    } else {
      // Behind and above the human's side, looking up the pitch: the phone is
      // held upright, so the pitch runs up the screen. Ahead of the play, more
      // so the faster it goes.
      const ownerV = b.owner >= 0 ? s.players[b.owner] : null;
      const vx = ownerV ? ownerV.vx : b.vx, vz = ownerV ? ownerV.vz : b.vz;
      const fx = b.x + clamp(vx * 0.35, -3, 3);
      const fz = b.z + clamp(vz * 0.2, -2, 2);
      this.focus.x += (fx - this.focus.x) * damp(3, dt);
      this.focus.z += (fz - this.focus.z) * damp(2.4, dt);
      const cx = clamp(this.focus.x, -HALF_L + 5, HALF_L - 3);
      const cz = clamp(this.focus.z * 0.7, -HALF_W + 5.5, HALF_W - 5.5);
      this.camPos.x += (cx - CAM_BACK - this.camPos.x) * damp(3.2, dt);
      this.camPos.y += (CAM_UP - this.camPos.y) * damp(1.6, dt);
      this.camPos.z += (cz - this.camPos.z) * damp(2.6, dt);
      this.look.lerp(this.tmp.set(cx + CAM_AHEAD, 0, cz), damp(6, dt));
      this.fov += (CAM_FOV - this.fov) * damp(2, dt);
    }
    this.shake = Math.max(0, this.shake - dt * 1.8);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      const k = this.shake * this.shake * 0.35;
      cam.position.x += Math.sin(this.s.tick * 1.7) * k;
      cam.position.y += Math.cos(this.s.tick * 2.3) * k;
    }
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  // --- the replay ---------------------------------------------------------------------------------

  private record() {
    const s = this.s;
    const at = (s.tick % RING) * REC;
    const r = this.ring;
    r[at] = s.ball.x; r[at + 1] = s.ball.y; r[at + 2] = s.ball.z;
    for (let i = 0; i < PEOPLE; i++) {
      const k = at + 3 + i * 7;
      const pose = this.motion.pose[i];
      const p = s.players[i];
      r[k] = p.x; r[k + 1] = p.air; r[k + 2] = p.z;
      r[k + 3] = Math.atan2(p.hx, p.hz);
      r[k + 4] = pose.rowA; r[k + 5] = pose.rowB; r[k + 6] = pose.w;
    }
    this.ringTick = s.tick;
  }

  private startReplay() {
    this.replayed = true;
    if (this.goalTick < 0 || this.demo) return;
    const oldest = this.ringTick - RING + 2;
    this.replayF = Math.max(oldest, Math.min(this.goalTick - 150, this.lastKickTick - 70));
    this.replayEnd = this.goalTick + 36;
    const s = this.s;
    const dir = s.ball.x > 0 ? 1 : -1;
    // Low on the near boards, by the goal.
    this.camPos.set(dir * (HALF_L - 7), 3.2, HALF_W + 3);
    // Wide: the phone is upright.
    this.fov = 55;
    this.look.set(s.ball.x, 1, s.ball.z);
    this.sendHud();
  }

  private endReplay() {
    this.replayF = -1;
    this.last = performance.now();
    const s = this.s;
    const c = s.players[s.lastGoal && s.lastGoal.p >= 0 ? s.lastGoal.p : 0];
    this.camPos.set(c.x - Math.sign(c.x || 1) * 6, 2.4, c.z + 7);
    this.look.set(c.x, 1.3, c.z);
    this.sendHud();
  }

  private playReplay(dt: number) {
    this.replayF += dt * HZ * REPLAY_RATE;
    if (this.replayF >= this.replayEnd) {
      this.endReplay();
      return;
    }
    const f0 = Math.floor(this.replayF), t = this.replayF - f0;
    const a = (f0 % RING) * REC, c = ((f0 + 1) % RING) * REC;
    const r = this.ring;
    const bx = r[a] + (r[c] - r[a]) * t, by = r[a + 1] + (r[c + 1] - r[a + 1]) * t, bz = r[a + 2] + (r[c + 2] - r[a + 2]) * t;
    this.look.lerp(this.tmp.set(bx, by * 0.7 + 0.4, bz), damp(7, dt));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.look);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    for (let i = 0; i < PEOPLE; i++) {
      const k = a + 3 + i * 7, q = c + 3 + i * 7;
      const yaw = r[k + 3] + shortest(r[k + 3], r[q + 3]) * t;
      this.place(i, r[k] + (r[q] - r[k]) * t, r[k + 1] + (r[q + 1] - r[k + 1]) * t, r[k + 2] + (r[q + 2] - r[k + 2]) * t, yaw, r[k + 4], r[k + 5], r[k + 6]);
    }
    this.squad.commit();
    this.placeBall(bx, Math.max(by, BALL_R), bz, (r[c] - r[a]) * HZ, (r[c + 2] - r[a + 2]) * HZ, dt * REPLAY_RATE);
    this.drawTrail(bx, by, bz, dt);
    this.marker.visible = false;
    this.arrow.visible = false;
    this.aim.visible = false;
    this.ringBack.visible = false;
    this.landing.visible = false;
  }

  // --- housekeeping -------------------------------------------------------------------------------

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
      replay: this.replayF >= 0,
      ended: s.phase === Phase.FullTime,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.hooks.onHud(hud);
    }
  }

  private adaptDpr(real: number) {
    if (real <= 0 || real > 1) return; // a hidden tab, not a slow phone
    this.frameN += 1;
    this.frameSum += real;
    if (this.frameSum < FPS_SAMPLE) return;
    const avg = this.frameSum / this.frameN;
    this.frameN = 0;
    this.frameSum = 0;
    const cap = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    let next = this.dpr;
    // Far too slow: drop straight to what the frame time says would fit.
    if (avg > 0.05) next = Math.max(DPR_MIN, this.dpr * Math.sqrt(0.02 / avg));
    else if (avg > 0.0215) next = Math.max(DPR_MIN, this.dpr - 0.2);
    else if (avg < 0.0172 && this.dpr < cap) next = Math.min(cap, this.dpr + 0.05);
    if (next !== this.dpr) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(this.width, this.height, false);
    }
  }
}
