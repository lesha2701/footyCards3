/** «Пляжный футбол» on screen: steps the match at a fixed 60 Hz and draws it — the
 * footballers barefoot on the sand, the ball, a broadcast camera from the side, the
 * sand they kick up and the prints they leave, the sounds. It only reads the
 * simulation; the human's stick and buttons reach it as one `Input` a tick. */
import * as THREE from "three";

import { ballGeometry } from "@/components/freeKick3d/textures";
import type { MatchAssets } from "@/components/pigball/assets";
import { jointAt } from "@/components/pigball/baked";
import { play, setOinks, startMusic, stopMusic } from "@/components/pigball/sfx";
import { whistle } from "@/components/pigball/whistle";
import { Act, BALL_R, PACE, GOAL_H, GOAL_HALF, HALF_L, dirOf, How, HZ, Kick, PEN_SPOT, PLAYERS, Phase, SIDE, TICK, Trick, clamp, clockText, periodText, type MatchEvent, type MatchState, type Setup } from "@/lib/beach/core";
import { LIFT_AT, aimedMate, attacking, createMatch, guessingKeeper, setAim, setReady, stepMatch, type Input, type Press } from "@/lib/beach/sim";
import { haptic } from "@/lib/telegram";

import { Anim } from "./anim";
import * as say from "./commentary";
import { makeSquad, type Look, type Squad } from "./squad";
import { SUN, makeStadium, type Stadium } from "./stadium";

/** The kits: ours sunset orange, theirs sea teal; the keepers apart. */
export const HOME = { shirt: "#ff7a1a", shorts: "#1b2a4a", socks: "#ff7a1a" };
export const AWAY = { shirt: "#16b3c9", shorts: "#ffffff", socks: "#16b3c9" };
const KEEPER_HOME = { shirt: "#7a3cff", shorts: "#1b1b2a", socks: "#7a3cff" };
const KEEPER_AWAY = { shirt: "#c6e63a", shorts: "#1b2a1b", socks: "#c6e63a" };
/** Sun-tanned skins and their hair, mixed by the seed. */
const SKINS = ["#e6b896", "#c98f68", "#7a4a32", "#f1d2bd", "#9c6646", "#e0ac86"];
const HAIRS = ["#2b1d14", "#3a2a20", "#14100d", "#6b4a2c", "#a97c42", "#20160f"];
const NUMBERS = [1, 5, 7, 10, 11];

export type Kit = { shirt: string; shorts: string; socks: string };

function looks(seed: number, plain: boolean, kits?: { home: Kit; away: Kit }): Look[] {
  const out: Look[] = [];
  for (let i = 0; i < PLAYERS; i++) {
    const team = i < SIDE ? 0 : 1, slot = i % SIDE;
    const kit0 = slot === 0 ? (team ? KEEPER_AWAY : KEEPER_HOME) : team ? kits?.away ?? AWAY : kits?.home ?? HOME;
    const n = (seed * 7 + i * 13) >>> 0;
    const skin = SKINS[n % SKINS.length];
    // Barefoot (the beach model has no socks; the old footballer, if it loads instead, gets skin-toned ones).
    const kit = { ...kit0, socks: skin };
    out.push({ kit, skin, hair: HAIRS[(n >>> 2) % HAIRS.length], number: plain ? -1 : NUMBERS[slot] });
  }
  return out;
}

/** «Пас» held this long (ms) is lofted. */
export const LOFT_MS = 280;
/** Holding «Удар» this long (ms) is the hardest shot. */
export const CHARGE_FULL_MS = 800;

/** What our side did in the match, beyond the score (the final screen, the server's counters). */
export type Feats = { bicycle: number; scissors: number; volley: number; header: number; free: number; juggle: number };

export type GameEnd = { home: string; away: string; g0: number; g1: number; s: MatchState; feats: Feats;
  /** The shoot-out's goals, when there was one. */
  pens: [number, number] | null };

export type Hud = {
  g0: number; g1: number; clock: string;
  /** «2-й период», «Овертайм», «Пенальти». */
  period: string;
  attack: boolean;
  ended: boolean;
  /** A goal shown again in slow motion (a tap skips it). */
  replay?: boolean;
  /** Our keeper has it in his hands: a tap on a team-mate throws it to him. */
  keeper: boolean;
  /** Our man's own ball up in the air: «Подброс» keeps it up (a juggle). */
  lift: boolean;
  /** Our man takes a set piece: what the buttons do (null: not now). */
  set: string | null;
  /** The human takes a free kick or a penalty: straight at goal, no flick-up. */
  direct: boolean;
  /** A penalty / direct free kick seen close up: «shoot» — ours, a swipe strikes it; «save» — theirs, a swipe dives. */
  close: "shoot" | "save" | null;
  /** The shoot-out so far (null: none). */
  pens: [boolean[], boolean[]] | null;
  flash: Flash | null;
};

export type Flash = "big" | "small" | "trick" | "lift" | "cross";

export type GameHooks = {
  onHud: (h: Hud) => void;
  /** `big`: a shout (at the bottom, blue); `goal`: the goal's own, big in the middle. */
  onMessage: (text: string, big?: boolean, goal?: boolean) => void;
  onComment?: (text: string) => void;
  onEnd: (e: GameEnd) => void;
};

/** A touch over its real size, to be seen on a phone. */
const BALL_SHOWN = 1.2;
const NEAR_LOD = 40;
/** A touch you can feel: over the last ticks before a kick the drawn ball is drawn onto the
 * striking boot (or the forehead), and after it leaves from there, not from where the engine had it. */
const MEET_IN = 9;
const MEET_OUT = 7;
/** A replay: the last this many ticks before the goal, at this pace, after this much celebration. */
const REPLAY_TICKS = 170;
const REPLAY_RATE = 0.4;
const REPLAY_AFTER = 80;
const COMMENT_GAP = 3500;
const FPS_SAMPLE = 90;
const DPR_MIN = 1;
const DPR_MAX = 2;
/** Grains of sand in the air (a ring buffer) and footprints on the sand (another). */
const SPRAY = 260;
const PRINTS = 320;
/** A print every this many metres of a man's run, gone after this many seconds. */
const STRIDE = 0.8;
const PRINT_LIFE = 9;
const SAND = ["#e9c891", "#dcb57a", "#f2d6a2", "#c99f63"];
const len2 = (x: number, z: number) => Math.sqrt(x * x + z * z);
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class MatchGame {
  /** The match (during a replay, the frame shown). */
  s: MatchState;
  /** Set by the controls: the stick (x right, y up the screen), the sprint. */
  readonly stick = { x: 0, y: 0 };
  /** The strike being charged (0..1, held «Удар»): the free kick's arrow grows with it. */
  charge = 0;
  sprint = false;
  /** «Прессинг» held. */
  chase = false;
  paused = false;
  /** The computer plays our side too (the controls only show what it presses); a touch takes over. */
  auto = false;
  readonly feats: Feats = { bicycle: 0, scissors: 0, volley: 0, header: 0, free: 0, juggle: 0 };
  private saidAt = 0;
  private hist: MatchState[] = [];
  private replayFrames: MatchState[] | null = null;
  private replayIn = 0;
  private replay: { frames: MatchState[]; pos: number } | null = null;
  private flash: { slot: Flash; at: number } | null = null;
  private userAct = -1;

  private press: Press | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 2, 0.5, 900);
  private readonly stadium: Stadium;
  private readonly squad: Squad;
  private readonly anim: Anim;
  private readonly baked: MatchAssets["baked"];
  private readonly size: number;
  private readonly bones: { right: number; left: number; head: number };
  private readonly squadAt = new Float32Array(PLAYERS * 2);
  private readonly meetAt = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();
  private readonly meeting = { who: -1, x: 0, y: 0, z: 0, k: 0, out: 0 };
  private readonly ball: THREE.Mesh;
  private readonly ballShadow: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly arrow: THREE.Mesh;
  private readonly aim: THREE.Mesh;
  /** The human's free kick or penalty: an arrow on the sand from the ball, a ring where it'll go in the goal. */
  private readonly fkArrow: THREE.Mesh;
  private swiped: Press | null = null;
  private readonly tmpPlane = new THREE.Plane();
  private readonly tmpN = new THREE.Vector3();
  /** The close-up camera, kept a moment after the kick so the ball's flight is seen from it. */
  private close: { px: number; py: number; pz: number; lx: number; ly: number; lz: number; hold: number } | null = null;
  private readonly fkTarget: THREE.Mesh;
  private readonly mates: THREE.Mesh[] = [];
  /** Sand in the air: x, y, z, vx, vy, vz, life per grain. */
  private readonly spray: THREE.InstancedMesh;
  private readonly sprayAt = new Float32Array(SPRAY * 7);
  private sprayNext = 0;
  /** Footprints: x, z, yaw, age per print; and how far each man has run since his last. */
  private readonly prints: THREE.InstancedMesh;
  private readonly printAt = new Float32Array(PRINTS * 4);
  private printNext = 0;
  private readonly walked = new Float32Array(PLAYERS);
  private readonly foot = new Uint8Array(PLAYERS);
  private readonly lastAct = new Int8Array(PLAYERS).fill(-1);
  /** Bursts of sand to throw a moment later (a bicycle kick's landing): tick, x, z, grains. */
  private later: [number, number, number, number][] = [];
  /** The period whose kick-off was announced. */
  private period = 1;
  private readonly m4 = new THREE.Matrix4();
  private readonly q4 = new THREE.Quaternion();
  private readonly ray = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly spin = new THREE.Quaternion();
  private readonly px = new Float32Array(PLAYERS);
  private readonly pz = new Float32Array(PLAYERS);
  private readonly yaw = new Float32Array(PLAYERS);
  private readonly pb = new THREE.Vector3();
  private readonly lastBall = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly look = new THREE.Vector3(0, 0.5, 0);
  private readonly camPos = new THREE.Vector3(0, 11, 20);
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private acc = 0;
  private last = 0;
  private raf = 0;
  private dead = false;
  private ended = false;
  private hudT = 0;
  private dpr: number;
  private frameN = 0;
  private frameSum = 0;
  private width = 2;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, assets: MatchAssets, setup: Setup & { kits?: { home: Kit; away: Kit } }, private readonly hooks: GameHooks, demo = false) {
    this.s = createMatch(setup, !demo);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false, preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    this.renderer.setPixelRatio(this.dpr);

    this.stadium = makeStadium();
    this.scene.add(this.stadium.group);
    const light = this.stadium.light;
    this.renderer.toneMappingExposure = light.exposure;
    this.scene.fog = new THREE.Fog(light.fog, 90, 420);
    this.scene.add(new THREE.HemisphereLight(light.sky, light.ground, light.hemi));
    const sun = new THREE.DirectionalLight(light.sun, light.sunI);
    sun.position.copy(SUN).multiplyScalar(100);
    this.scene.add(sun);

    const people = assets.people;
    this.squad = makeSquad(people.near, people.far, assets.baked, people.map ?? assets.map, people.hairMap ?? assets.hairMap, looks(setup.seed, people.hq, setup.kits), people.scale ?? 1);
    this.scene.add(this.squad.group);
    setOinks(false);
    this.anim = new Anim(assets.baked, assets.moves, assets.paces, PLAYERS);
    this.baked = assets.baked;
    this.size = people.scale ?? 1;
    const bone = (...re: RegExp[]) => { for (const r of re) { const k = assets.baked.bones.findIndex((n) => r.test(n)); if (k >= 0) return k; } return -1; };
    this.bones = { right: bone(/RightToe_?Base$/i, /RightFoot$/i), left: bone(/LeftToe_?Base$/i, /LeftFoot$/i), head: bone(/Head$/i) };

    // A beach ball: the classic panels in sunny yellow and sea blue.
    const geo = ballGeometry();
    const col = geo.getAttribute("color");
    if (col) {
      const yellow = new THREE.Color("#ffd21a"), blue = new THREE.Color("#1f5fd6"), c = new THREE.Color();
      for (let i = 0; i < col.count; i++) {
        c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
        const to = c.r + c.g + c.b > 1.5 ? yellow : blue;
        col.setXYZ(i, to.r, to.g, to.b);
      }
      col.needsUpdate = true;
    }
    geo.computeBoundingSphere();
    this.ball = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.ball.scale.setScalar((BALL_R * BALL_SHOWN) / geo.boundingSphere!.radius);
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * BALL_SHOWN, 18), new THREE.MeshBasicMaterial({ color: "#6a3a1c", transparent: true, opacity: 0.4, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);

    // The sand: grains (lit, so they glow in the low sun) and prints (darker hollows).
    this.spray = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.035, 0), new THREE.MeshLambertMaterial({ color: "#ffffff" }), SPRAY);
    this.spray.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < SPRAY; i++) {
      this.spray.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
      this.spray.setColorAt(i, c.set(SAND[i % SAND.length]));
    }
    this.scene.add(this.spray);
    const printGeo = new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2);
    this.prints = new THREE.InstancedMesh(printGeo, new THREE.MeshBasicMaterial({ color: "#8a5a2c", transparent: true, opacity: 0.22, depthWrite: false }), PRINTS);
    this.prints.frustumCulled = false;
    this.prints.renderOrder = 1;
    for (let i = 0; i < PRINTS; i++) { this.prints.setMatrixAt(i, this.m4.makeScale(0, 0, 0)); this.printAt[i * 4 + 3] = PRINT_LIFE; }
    this.scene.add(this.prints);

    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.66, 40), new THREE.MeshBasicMaterial({ color: "#d6ff3f", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 2;
    this.scene.add(this.marker);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 4), new THREE.MeshBasicMaterial({ color: "#d6ff3f", toneMapped: false }));
    this.arrow.rotation.x = Math.PI;
    this.scene.add(this.arrow);
    this.aim = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.58, 28), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }));
    this.aim.rotation.x = -Math.PI / 2;
    this.aim.renderOrder = 1;
    this.scene.add(this.aim);
    // An arrow pointing along +x from its tail at the origin (scaled in x by the power).
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.13); shape.lineTo(0.72, -0.13); shape.lineTo(0.72, -0.32); shape.lineTo(1, 0); shape.lineTo(0.72, 0.32); shape.lineTo(0.72, 0.13); shape.lineTo(0, 0.13);
    const arrowGeo = new THREE.ShapeGeometry(shape);
    arrowGeo.rotateX(-Math.PI / 2);
    this.fkArrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: "#ffd23f", transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    this.fkArrow.renderOrder = 3;
    this.fkArrow.visible = false;
    this.scene.add(this.fkArrow);
    this.fkTarget = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.46, 28), new THREE.MeshBasicMaterial({ color: "#ffd23f", transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    this.fkTarget.rotation.y = Math.PI / 2;
    this.fkTarget.renderOrder = 3;
    this.fkTarget.visible = false;
    this.scene.add(this.fkTarget);
    this.marker.visible = this.arrow.visible = this.aim.visible = !demo;

    for (let i = 0; i < SIDE - 1; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32), new THREE.MeshBasicMaterial({ color: "#7fd3f0", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 1;
      ring.visible = false;
      this.scene.add(ring);
      this.mates.push(ring);
    }

    for (let i = 0; i < PLAYERS; i++) {
      const p = this.s.players[i];
      this.yaw[i] = Math.atan2(p.hx, p.hz);
      this.anim.update(i, p, this.s, 0);
    }
    this.savePrev();
    this.lastBall.set(this.s.ball.x, this.s.ball.y, this.s.ball.z);
    startMusic();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private get uid(): number { return this.s.user; }

  /** A button. */
  act(press: Press) { this.press = press; }

  /** A penalty / direct free kick close up: ours to strike by a swipe, or theirs to guess (null: none now). */
  closeMode(): "shoot" | "save" | null {
    const s = this.s, set = s.set;
    if (!set || !set.direct || this.uid < 0 || s.ball.owner !== set.taker) return null;
    if (set.taker === this.uid) return "shoot";
    const k = guessingKeeper(s);
    return k && !k.guess ? "save" : null;
  }

  /** A swipe on the close-up, box pixels from (x0, y0) to (x1, y1) in `ms`: where it ends is where on the goal the
   * ball goes (or the keeper dives), its pace how hard. */
  swipe(x0: number, y0: number, x1: number, y1: number, ms: number): boolean {
    const mode = this.closeMode(), set = this.s.set;
    if (!mode || !set) return false;
    const gx = mode === "shoot" ? dirOf(set.team) * HALF_L : dirOf(1) * HALF_L;
    this.ray.setFromCamera(new THREE.Vector2((x1 / this.width) * 2 - 1, -(y1 / this.height) * 2 + 1), this.camera);
    const hit = this.ray.ray.intersectPlane(this.tmpPlane.set(this.tmpN.set(1, 0, 0), -gx), this.tmp);
    if (!hit) return false;
    const z = clamp(hit.z, -GOAL_HALF - 2, GOAL_HALF + 2), y = clamp(hit.y, 0.1, GOAL_H + 1.5);
    if (mode === "save") { this.press = { k: "dive", z, y }; return true; }
    const pace = Math.hypot(x1 - x0, y1 - y0) / this.height / Math.max(0.06, ms / 1000);
    if (Math.hypot(x1 - x0, y1 - y0) < this.height * 0.08) return false;
    this.swiped = { k: "aim", z, y, power: clamp((pace - 0.8) / 3.5, 0, 1) };
    return true;
  }
  /** Which way the buttons work now: our keeper's ball, ours, or theirs / loose. */
  mode(): "keeper" | "attack" | "defence" {
    const b = this.s.ball;
    if (b.held >= 0 && this.s.players[b.held].team === 0 && this.uid >= 0) return "keeper";
    return attacking(this.s, 0) ? "attack" : "defence";
  }

  /** A tap at (x, y) on the canvas while our keeper holds it: throws it to the team-mate there. */
  tapAt(x: number, y: number): boolean {
    const s = this.s, b = s.ball;
    if (b.held < 0 || s.players[b.held].team !== 0) return false;
    this.ray.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const hit = this.ray.ray.intersectPlane(this.ground, this.tmp);
    if (!hit) return false;
    let best = -1, top = 2.6;
    for (const p of s.players) {
      if (p.team !== 0 || p.gk) continue;
      const d = Math.hypot(p.x - hit.x, p.z - hit.z);
      if (d < top) { top = d; best = p.i; }
    }
    if (best < 0) return false;
    this.press = { k: "throw", to: best };
    return true;
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    stopMusic();
    this.squad.dispose();
    this.stadium.dispose();
    for (const m of [this.spray, this.prints]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.renderer.dispose();
  }

  private savePrev() {
    const s = this.s;
    for (let i = 0; i < PLAYERS; i++) { this.px[i] = s.players[i].x; this.pz[i] = s.players[i].z; }
    this.pb.set(s.ball.x, s.ball.y, s.ball.z);
  }

  private frame = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(real, 0.1);
    this.adaptDpr(real);
    if (this.replay && !this.paused) {
      this.stadium.update(dt);
      this.stepReplay(dt);
    } else if (!this.paused) {
      this.stadium.update(dt);
      this.acc += dt * this.slowmo() * PACE;
      let n = 0;
      while (this.acc >= TICK && n < 6) { this.tick(); this.acc -= TICK; n += 1; }
      if (n === 6) this.acc = Math.min(this.acc, TICK);
      this.draw(Math.min(1, this.acc / TICK), dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.sendHud(); }
  };

  /** Over his head, scissors in the air: from the take-off till the ball is a few metres off, slowly. */
  private slowmo(): number {
    const s = this.s, b = s.ball;
    if (s.phase !== Phase.Play) return 1;
    for (const p of s.players) {
      if (p.act === Act.Kick && p.kick && p.kick.kind === Kick.Bicycle) return 0.4;
    }
    if (b.kind === Kick.Bicycle && b.last >= 0 && b.since < 30) return 0.45;
    return 1;
  }

  private stepReplay(dt: number) {
    const r = this.replay!;
    r.pos += dt * HZ * REPLAY_RATE;
    const i = Math.floor(r.pos);
    if (i >= r.frames.length) { this.skipReplay(); return; }
    const real = this.s, f = r.frames[i];
    this.s = f;
    for (let k = 0; k < PLAYERS; k++) this.anim.update(k, f.players[k], f, dt * REPLAY_RATE);
    this.savePrev();
    this.draw(1, dt);
    this.s = real;
  }

  /** The pitch as it is now, as a picture (for «Поделиться»). */
  snapshot(): string | null {
    try {
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL("image/jpeg", 0.85);
    } catch { return null; }
  }

  /** A goal's replay on screen (or the celebration before it). */
  get replaying() { return !!this.replay || (!!this.replayFrames && this.s.phase === Phase.Goal); }

  /** A tap on the goal's replay (or the celebration before it): straight on to the kick-off. */
  skipReplay() {
    if (!this.replay && !this.replayFrames) return;
    this.replay = null;
    this.replayFrames = null;
    for (let n = 0; this.s.phase === Phase.Goal && n < 900; n++) this.tick();
    this.acc = 0;
    this.sendHud();
  }

  private tick() {
    const s = this.s;
    if (this.replayFrames && s.phase === Phase.Goal && --this.replayIn <= 0) {
      this.replay = { frames: this.replayFrames, pos: 0 };
      this.replayFrames = null;
      this.sendHud();
      return;
    }
    this.savePrev();
    // A swipe made before the whistle waits for it.
    if (this.swiped && this.closeMode() === "shoot" && setReady(s)) { this.press = this.swiped; this.swiped = null; }
    else if (this.swiped && this.closeMode() !== "shoot") this.swiped = null;
    let inp: Input | null = { mx: this.stick.x, mz: -this.stick.y, sprint: this.sprint, press: this.press, chase: this.chase };
    this.press = null;
    if (this.auto) {
      inp = this.autoInput();
      // Playing by itself: the keeper guesses by himself too, nobody waits for a swipe.
      if (guessingKeeper(s) && !guessingKeeper(s)!.guess) inp = { ...(inp ?? { mx: 0, mz: 0, sprint: false, chase: false }), press: { k: "dive", z: (Math.random() * 2 - 1) * GOAL_HALF, y: Math.random() * GOAL_H } };
    }
    const vy = s.ball.vy;
    stepMatch(s, inp);
    if (this.auto) this.watchUser();
    if (s.phase === Phase.Play) {
      this.hist.push(structuredClone(s));
      if (this.hist.length > REPLAY_TICKS) this.hist.shift();
    }
    for (const e of s.ev) this.onEvent(e);
    this.sandTick(vy);
    for (let i = 0; i < PLAYERS; i++) this.anim.update(i, s.players[i], s, TICK);
    if (s.phase === Phase.FullTime && !this.ended && s.phaseT > 150) {
      this.ended = true;
      const so = s.shootout;
      this.hooks.onEnd({ home: s.teams[0].name, away: s.teams[1].name, g0: s.teams[0].goals, g1: s.teams[1].goals, s, feats: this.feats,
        pens: so ? [so.kicks[0].filter(Boolean).length, so.kicks[1].filter(Boolean).length] : null });
    }
  }

  /** Playing by itself: the AI moves our men; only our keeper's ball needs a word (after a moment). */
  private autoInput(): Input | null {
    const s = this.s, b = s.ball;
    if (b.held < 0 || s.players[b.held].team !== 0 || s.players[b.held].actT < 50) return null;
    this.flash = { slot: "small", at: performance.now() };
    return { mx: 0, mz: 0, sprint: false, press: { k: "pass" } };
  }

  private watchUser() {
    const s = this.s;
    if (this.uid < 0) return;
    const p = s.players[this.uid];
    const act = p.act + this.uid * 16;
    if (act === this.userAct) return;
    this.userAct = act;
    let slot: Flash | null = null;
    if (p.act === Act.Kick && p.kick) {
      const k = p.kick.kind;
      slot = k === Kick.Shot || k === Kick.Header || k === Kick.Volley || k === Kick.Bicycle ? "big" : k === Kick.Cross ? "cross" : "small";
    } else if (p.act === Act.Feint) slot = "trick";
    else if (p.act === Act.Lift) slot = "lift";
    else if (p.act === Act.Tackle || p.act === Act.Slide) slot = "big";
    if (slot) this.flash = { slot, at: performance.now() };
  }

  private comment(text: string, always = false) {
    const now = performance.now();
    if (!always && now - this.saidAt < COMMENT_GAP) return;
    this.saidAt = now;
    this.hooks.onComment?.(text);
  }

  private onEvent(e: MatchEvent) {
    const s = this.s;
    switch (e.t) {
      case "kick": {
        play(e.speed > 20 ? "hard" : "kick", Math.min(1, e.speed / 20));
        const p = s.players[e.p];
        // Off the sand, the kick throws a spray of it after the ball.
        const air = e.kind === Kick.Volley || e.kind === Kick.Bicycle || e.kind === Kick.Header;
        if (!air) this.burst(p.x + p.hx * 0.35, 0.05, p.z + p.hz * 0.35, Math.round(5 + e.speed * 0.45), p.hx * e.speed * 0.12, p.hz * e.speed * 0.12, 2.6);
        if (e.kind === Kick.Bicycle) this.later.push([s.tick + 26, p.x, p.z, 26]);
        if (e.how === How.Heel) {
          if (e.p === this.uid) this.hooks.onMessage("Пяткой!");
          this.comment(say.onHeel());
        } else if (e.how === How.Fish) this.hooks.onMessage("Рыбкой!");
        else if (e.p === this.uid && e.kind === Kick.Bicycle) this.hooks.onMessage("Через себя!", true);
        else if (e.p === this.uid && e.how === How.Scissors) this.hooks.onMessage("Ножницы!", true);
        break;
      }
      case "lift": {
        const p = s.players[e.p];
        play("kick", 0.35);
        this.burst(p.x + p.hx * 0.3, 0.05, p.z + p.hz * 0.3, e.juggle > 0 ? 2 : 7, 0, 0, 2.2);
        if (p.team === 0 && e.juggle > this.feats.juggle) this.feats.juggle = e.juggle;
        if (e.juggle >= 3) {
          if (p.team === 0) this.hooks.onMessage(`Набивает ×${e.juggle}!`);
          this.comment(say.onJuggle());
        }
        break;
      }
      case "trap": if (e.high) this.anim.chest(e.p); break;
      // A lump in the sand under a rolling ball: it hops, a little sand kicked up.
      case "lump": this.burst(e.x, 0.04, e.z, 6, 0, 0, 1.6); break;
      case "feint":
        if (e.rainbow) {
          this.hooks.onMessage("Радуга!", e.p === this.uid);
          this.comment(say.onRainbow());
        } else if (e.p === this.uid && e.beat > 0) this.hooks.onMessage(e.trick === Trick.Dragback ? "Протяжка!" : e.trick === Trick.Roulette ? "Рулетка!" : "Переступ!");
        break;
      case "tackle": if (e.won) play("boing", 0.6); break;
      case "barge": play("boing", 0.7); break;
      case "save":
        play("save");
        if (s.players[e.p].team !== 0) this.hooks.onMessage(e.caught ? "Вратарь ловит" : "Сейв!");
        if (!e.caught) this.comment(say.onSave());
        break;
      case "post": play("post"); this.hooks.onMessage("Штанга!"); this.comment(say.onPost()); break;
      case "net": this.stadium.netHit(e.end, e.y, e.z, e.speed); play("net"); break;
      case "foul": {
        play("foul");
        const ours = s.players[e.p].team === 0;
        this.hooks.onMessage(e.penalty ? (ours ? "Фол в штрафной — пенальти в наши ворота" : "Пенальти!") : ours ? "Фол — штрафной в наши ворота" : "Фол! Штрафной без стенки", true);
        this.comment(say.onFoul());
        break;
      }
      case "set":
        if (s.phase === Phase.Shootout) break;
        if (e.kind === "kickin") this.hooks.onMessage(e.team === 0 ? "Аут — наш мяч" : "Аут");
        else if (e.kind === "corner") this.hooks.onMessage(e.team === 0 ? "Угловой — наш!" : "Угловой");
        break;
      case "break":
        this.hooks.onMessage("Ничья — овертайм!", true, true);
        this.comment(say.onBreak(), true);
        break;
      case "kickoff":
        if (e.period !== this.period) {
          this.period = e.period;
        }
        break;
      case "extra":
        this.hooks.onMessage("Овертайм: золотой гол", true, true);
        play("golden");
        break;
      case "pen": {
        const ours = e.team === 0;
        play(e.scored ? (ours ? "goal" : "conceded") : ours ? "conceded" : "save");
        if (e.scored) this.stadium.cheer(e.team);
        this.hooks.onMessage(e.scored ? (ours ? "Забил!" : "Соперник забивает") : ours ? "Мимо!" : "Вратарь спас!", true);
        break;
      }
      case "goal": {
        const ours = e.team === 0;
        play(ours ? "goal" : "conceded");
        this.stadium.cheer(e.team);
        if (ours) haptic("heavy");
        const how = e.how === How.Penalty ? " С пенальти!" : e.how === How.Free ? " Со штрафного!" : e.how === How.Scissors ? " Ножницами!" : e.how === How.Fish ? " Рыбкой!"
          : e.kind === Kick.Header ? " Головой!" : e.kind === Kick.Bicycle ? " Через себя!" : e.kind === Kick.Volley ? " С лёта!" : "";
        this.hooks.onMessage((e.golden ? "Золотой гол!" : "ГОЛ!") + how, true, true);
        if ((e.kind === Kick.Bicycle || e.kind === Kick.Volley || e.how === How.Fish || e.how === How.Scissors) && this.hist.length > 30) {
          this.replayFrames = this.hist.slice();
          this.replayIn = REPLAY_AFTER;
        }
        this.hist = [];
        this.comment(say.onGoal(e.kind, e.how), true);
        if (ours && e.p >= 0) {
          const f = this.feats;
          if (e.kind === Kick.Bicycle) f.bicycle += 1;
          else if (e.how === How.Scissors) f.scissors += 1;
          else if (e.kind === Kick.Volley) f.volley += 1;
          else if (e.kind === Kick.Header) f.header += 1;
          if (e.how === How.Free) f.free += 1;
        }
        break;
      }
      case "whistle": whistle(e.n); break;
      default:
    }
  }

  /* ------------------------------------------------------------------ the sand */

  /** Throws `n` grains up from (x, y, z), drifting along (vx, vz), up to `up` m/s. */
  private burst(x: number, y: number, z: number, n: number, vx: number, vz: number, up: number) {
    const a = this.sprayAt;
    for (let k = 0; k < n; k++) {
      const o = this.sprayNext * 7;
      this.sprayNext = (this.sprayNext + 1) % SPRAY;
      a[o] = x + (Math.random() - 0.5) * 0.25; a[o + 1] = y; a[o + 2] = z + (Math.random() - 0.5) * 0.25;
      a[o + 3] = vx + (Math.random() - 0.5) * 2.2;
      a[o + 4] = up * (0.45 + Math.random() * 0.7);
      a[o + 5] = vz + (Math.random() - 0.5) * 2.2;
      a[o + 6] = 0.5 + Math.random() * 0.45;
    }
  }

  /** What the sand does this tick: a dive, a slide, a landing, a sprint, a ball bouncing, prints. */
  private sandTick(vyBefore: number) {
    const s = this.s, b = s.ball;
    // The ball comes down hard: a puff where it lands (it barely bounces).
    if (b.held < 0 && vyBefore < -3 && b.vy >= 0 && b.y < 0.25) this.burst(b.x, 0.04, b.z, Math.min(14, Math.round(-vyBefore * 1.4)), b.vx * 0.15, b.vz * 0.15, 1.8);
    for (const [i, l] of this.later.entries()) {
      if (s.tick >= l[0]) { this.burst(l[1], 0.05, l[2], l[3], 0, 0, 2.4); this.later.splice(i, 1); break; }
    }
    for (const p of s.players) {
      const i = p.i;
      const v = len2(p.vx, p.vz);
      // A keeper's dive hits the sand.
      if (p.act === Act.Dive && p.actT === 16) this.burst(p.x + p.diveSide * 0.4 * (p.hx === 0 ? 1 : 0), 0.05, p.z + p.diveSide * 0.6, 18, 0, p.diveSide * 1.2, 2.6);
      // A slide ploughs a furrow of sand in front of him.
      if (p.act === Act.Slide && p.actT < 26 && v > 3 && s.tick % 2 === 0) this.burst(p.x + p.hx * 0.5, 0.05, p.z + p.hz * 0.5, 3, p.vx * 0.4, p.vz * 0.4, 2.4);
      // Down on the sand (a trip, a header at full stretch).
      if (p.act === Act.Stagger && this.lastAct[i] !== Act.Stagger && p.actLen > 30) this.burst(p.x, 0.05, p.z, 12, 0, 0, 2);
      this.lastAct[i] = p.act;
      // Running hard: a little kicked up behind the heels.
      if (v > 5.4 && s.tick % 5 === i % 5) this.burst(p.x - p.hx * 0.25, 0.04, p.z - p.hz * 0.25, 1, -p.vx * 0.15, -p.vz * 0.15, 1.6);
      // Prints: one foot then the other, a step to the side of his line.
      this.walked[i] += v * TICK;
      if (this.walked[i] >= STRIDE && v > 0.8) {
        this.walked[i] = 0;
        const side = this.foot[i] ? 0.11 : -0.11;
        this.foot[i] ^= 1;
        const ux = p.vx / v, uz = p.vz / v;
        const o = this.printNext * 4;
        this.printNext = (this.printNext + 1) % PRINTS;
        this.printAt[o] = p.x - uz * side; this.printAt[o + 1] = p.z + ux * side;
        this.printAt[o + 2] = Math.atan2(ux, uz); this.printAt[o + 3] = 0;
      }
    }
  }

  private drawSand(dt: number) {
    const a = this.sprayAt;
    for (let i = 0; i < SPRAY; i++) {
      const o = i * 7;
      if (a[o + 6] <= 0) continue;
      a[o + 6] -= dt;
      a[o + 4] -= 9.8 * dt;
      a[o + 3] *= 1 - dt * 1.5; a[o + 5] *= 1 - dt * 1.5;
      a[o] += a[o + 3] * dt; a[o + 1] = Math.max(0.03, a[o + 1] + a[o + 4] * dt); a[o + 2] += a[o + 5] * dt;
      const sc = a[o + 6] > 0 ? Math.min(1, a[o + 6] * 3) * (0.7 + (i % 5) * 0.12) : 0;
      this.m4.makeScale(sc, sc, sc).setPosition(a[o], a[o + 1], a[o + 2]);
      this.spray.setMatrixAt(i, this.m4);
    }
    this.spray.instanceMatrix.needsUpdate = true;
    const pa = this.printAt;
    for (let i = 0; i < PRINTS; i++) {
      const o = i * 4;
      if (pa[o + 3] >= PRINT_LIFE) continue;
      pa[o + 3] += dt;
      const k = pa[o + 3] >= PRINT_LIFE ? 0 : Math.min(1, (PRINT_LIFE - pa[o + 3]) / 2);
      this.q4.setFromAxisAngle(this.up, pa[o + 2]);
      this.m4.compose(this.tmp.set(pa[o], 0.012, pa[o + 1]), this.q4, new THREE.Vector3(0.16 * k, 1, 0.3 * k));
      this.prints.setMatrixAt(i, this.m4);
    }
    this.prints.instanceMatrix.needsUpdate = true;
  }

  /* ------------------------------------------------------------------- drawing */

  private draw(alpha: number, dt: number) {
    const s = this.s;
    this.updateCamera(dt);
    for (let i = 0; i < PLAYERS; i++) {
      const p = s.players[i];
      const x = this.px[i] + (p.x - this.px[i]) * alpha, z = this.pz[i] + (p.z - this.pz[i]) * alpha;
      // Into a kick he turns at once: the boot meets the ball where he is looking.
      const quick = p.act === Act.Kick || p.act === Act.Lift;
      const turn = shortest(this.yaw[i], Math.atan2(p.hx, p.hz)) * damp(quick ? 24 : 9, dt), most = (quick ? 22 : 10) * dt;
      this.yaw[i] += Math.max(-most, Math.min(most, turn));
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      this.squad.set(i, x, 0, z, this.yaw[i], this.anim.pose[i], dx * dx + dz * dz < NEAR_LOD * NEAR_LOD);
      this.squadAt[i * 2] = x; this.squadAt[i * 2 + 1] = z;
    }
    this.squad.commit();
    const b = s.ball;
    let bx = this.pb.x + (b.x - this.pb.x) * alpha, by = this.pb.y + (b.y - this.pb.y) * alpha, bz = this.pb.z + (b.z - this.pb.z) * alpha;
    [bx, by, bz] = this.meet(bx, by, bz, alpha);
    this.placeBall(bx, Math.max(by, BALL_R), bz);
    this.drawSand(dt);
    this.drawMarkers(alpha);
  }

  /** The ball on the boot (head) that plays it: see MEET_IN. */
  private meet(bx: number, by: number, bz: number, alpha: number): [number, number, number] {
    const s = this.s;
    let who = -1, left = 0, head = false;
    for (const p of s.players) {
      if (p.act === Act.Kick && p.kick && s.ball.held !== p.i) {
        who = p.i; left = p.actLen - p.actT - alpha; head = p.kick.kind === Kick.Header;
        break;
      }
      if (p.act === Act.Lift && p.actT < LIFT_AT) { who = p.i; left = LIFT_AT - p.actT - alpha; break; }
    }
    const m = this.meeting;
    if (who >= 0 && left < MEET_IN && left > -1) {
      const t = this.contactPoint(who, head, bx, by, bz);
      const w = clamp(1 - left / MEET_IN, 0, 1), k = w * w * (3 - 2 * w);
      m.who = who; m.x = t.x; m.y = t.y; m.z = t.z; m.k = k; m.out = 0;
      return [bx + (t.x - bx) * k, by + (t.y - by) * k, bz + (t.z - bz) * k];
    }
    // Just played: it leaves from the boot, the gap closing as it goes.
    if (m.who >= 0) {
      // The gap from where it left the boot to where the engine has it, closing.
      if (m.out === 0) { m.out = s.tick + alpha; m.x -= bx; m.y -= by; m.z -= bz; }
      const k = m.k * Math.max(0, 1 - (s.tick + alpha - m.out) / MEET_OUT);
      if (k <= 0) { m.who = -1; return [bx, by, bz]; }
      return [bx + m.x * k, by + m.y * k, bz + m.z * k];
    }
    return [bx, by, bz];
  }

  /** Where player i's striking boot (or his forehead) is in the drawn pose: the foot nearer the ball. */
  private contactPoint(i: number, head: boolean, bx: number, by: number, bz: number): THREE.Vector3 {
    const out = this.meetAt, yaw = this.yaw[i], c = Math.cos(yaw), sn = Math.sin(yaw);
    const px = this.squadAt[i * 2], pz = this.squadAt[i * 2 + 1];
    const world = (bone: number, v: THREE.Vector3) => {
      jointAt(this.baked, this.anim.pose[i], bone, v).multiplyScalar(this.size);
      return v.set(px + v.x * c + v.z * sn, v.y, pz - v.x * sn + v.z * c);
    };
    if (head && this.bones.head >= 0) {
      world(this.bones.head, out);
      // The forehead: a little above the joint, in front of the face.
      return out.set(out.x + Math.sin(yaw) * 0.12, out.y + 0.12, out.z + Math.cos(yaw) * 0.12);
    }
    let best = Infinity;
    for (const bone of [this.bones.right, this.bones.left]) {
      if (bone < 0) continue;
      world(bone, this.tmpV);
      const d = (this.tmpV.x - bx) ** 2 + (this.tmpV.y - by) ** 2 + (this.tmpV.z - bz) ** 2;
      if (d < best) { best = d; out.copy(this.tmpV); }
    }
    if (best === Infinity) return out.set(bx, by, bz);
    // The ball sits on the instep, not inside the boot.
    out.y = Math.max(out.y + BALL_R * 0.6, BALL_R);
    return out;
  }

  /** On the sand it turns by how far it went; in the air it keeps its spin. */
  private placeBall(x: number, y: number, z: number) {
    const dx = x - this.lastBall.x, dz = z - this.lastBall.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1e-4 && d < 3) {
      this.tmp.set(dz / d, 0, -dx / d);
      this.tmpQ.setFromAxisAngle(this.tmp, d / (BALL_R * BALL_SHOWN));
      this.spin.premultiply(this.tmpQ);
      this.ball.quaternion.copy(this.spin);
    }
    this.lastBall.set(x, y, z);
    this.ball.position.set(x, y, z);
    this.ballShadow.position.set(x - (SUN.x / SUN.y) * y, 0.02, z - (SUN.z / SUN.y) * y);
    this.ballShadow.scale.setScalar(1 + y * 0.06);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.42 / (1 + y * 0.15);
  }

  private drawMarkers(alpha: number) {
    const s = this.s;
    this.drawFreeKick();
    const k = s.ball.held >= 0 && s.players[s.ball.held].team === 0 && this.uid >= 0 && this.marker.visible;
    let n = 0;
    for (const p of s.players) {
      if (p.team !== 0 || p.gk || n >= this.mates.length) continue;
      const ring = this.mates[n++];
      ring.visible = k;
      if (k) { ring.position.set(p.x, 0.04, p.z); ring.scale.setScalar(1 + Math.sin(s.tick * 0.15) * 0.08); }
    }
    const u = this.uid;
    if (u < 0 || !this.marker.visible) return;
    const p = s.players[u];
    const x = this.px[u] + (p.x - this.px[u]) * alpha, z = this.pz[u] + (p.z - this.pz[u]) * alpha;
    this.marker.position.set(x, 0.03, z);
    this.arrow.position.set(x, 2.25 + Math.sin(s.tick * 0.12) * 0.06, z);
    // Close up the arrow over his head would fill the screen.
    this.arrow.scale.setScalar(this.close ? 0.001 : 1);
    const sl = Math.hypot(this.stick.x, this.stick.y);
    const m = s.ball.owner === u && !s.set?.direct ? aimedMate(s, p, sl > 0.2 ? this.stick.x : p.hx, sl > 0.2 ? -this.stick.y : p.hz) : null;
    this.aim.visible = !!m && s.phase === Phase.Play;
    if (m) this.aim.position.set(m.x, 0.03, m.z);
  }

  /** The human's direct free kick or penalty: where it goes (the stick across the goal) and how hard
   * (the arrow's length and colour, the ring's height — a harder strike flies higher). */
  private drawFreeKick() {
    const s = this.s, set = s.set;
    // The swipe aims now (the close-up): the arrow only for the stand's keys.
    const on = !!set && set.direct && set.taker === this.uid && this.uid >= 0 && !this.auto && Math.hypot(this.stick.x, this.stick.y) > 0.2;
    this.fkArrow.visible = this.fkTarget.visible = on;
    if (!on || !set) return;
    const sl = Math.hypot(this.stick.x, this.stick.y);
    const gx = dirOf(set.team) * HALF_L, gz = setAim(s, -this.stick.y, sl);
    const dx = gx - set.x, dz = gz - set.z, d = Math.hypot(dx, dz) || 1;
    const pw = clamp(this.charge, 0, 1);
    this.fkArrow.position.set(set.x + (dx / d) * 0.35, 0.05, set.z + (dz / d) * 0.35);
    this.fkArrow.rotation.y = Math.atan2(-dz, dx);
    this.fkArrow.scale.set(1.8 + pw * 3.6, 1, 1.5);
    const c = (this.fkArrow.material as THREE.MeshBasicMaterial).color;
    c.setRGB(1, 0.82 - pw * 0.6, 0.25 - pw * 0.15);
    (this.fkTarget.material as THREE.MeshBasicMaterial).color.copy(c);
    this.fkTarget.position.set(gx - dirOf(set.team) * 0.05, 0.35 + pw * 1.4, gz);
    this.fkTarget.scale.setScalar(1 + Math.sin(s.tick * 0.2) * 0.08);
  }

  /** A broadcast camera: high on the near touchline, following the play (a penalty: behind the taker). */
  private updateCamera(dt: number) {
    const s = this.s, b = s.ball;
    // A penalty / direct free kick: close, as in «Пенальти».
    const set = s.set;
    if (set?.direct && b.owner === set.taker && s.phase !== Phase.Break) {
      // Over the taker's shoulder, at the goal: ours to strike, or theirs — our keeper in sight, a swipe dives him.
      const gx = dirOf(set.team) * HALF_L;
      const dx = gx - set.x, dz = -set.z, d = Math.hypot(dx, dz) || 1;
      const ux = dx / d, uz = dz / d;
      this.close = { px: set.x - ux * 3.4 - uz * 1.1, py: 2.2, pz: set.z - uz * 3.4 + ux * 1.1, lx: gx, ly: 0.5, lz: 0, hold: 75 };
    } else if (this.close && --this.close.hold <= 0) this.close = null;
    if (this.close) {
      const c = this.close, k = damp(6, dt);
      this.camPos.x += (c.px - this.camPos.x) * k;
      this.camPos.y += (c.py - this.camPos.y) * k;
      this.camPos.z += (c.pz - this.camPos.z) * k;
      this.camera.position.copy(this.camPos);
      this.look.lerp(this.tmp.set(c.lx, c.ly, c.lz), k);
      this.camera.lookAt(this.look);
      this.zoom(30, dt);
      this.focus.x = b.x; this.focus.z = b.z;
      return;
    }
    this.zoom(42, dt);
    const o = b.owner >= 0 ? s.players[b.owner] : null;
    const vx = o ? o.vx : b.vx, vz = o ? o.vz : b.vz;
    let fx = clamp(b.x + clamp(vx * 0.35, -3, 3), -HALF_L + 4, HALF_L - 4);
    let fz = b.z + clamp(vz * 0.2, -1.5, 1.5);
    let height = 7.6, back = 17;
    if (s.phase === Phase.Shootout && s.shootout) {
      const d = s.shootout.next === 0 ? 1 : -1;
      fx = d * (HALF_L - PEN_SPOT * 0.55); fz = 0; height = 7.5; back = 13;
    } else if (s.phase === Phase.Break) { fx = 0; fz = 0; height = 12; back = 21; }
    this.focus.x += (fx - this.focus.x) * damp(2.4, dt);
    this.focus.z += (fz - this.focus.z) * damp(1.8, dt);
    this.camPos.x += (this.focus.x * 0.92 - this.camPos.x) * damp(3, dt);
    this.camPos.y += (height - this.camPos.y) * damp(2, dt);
    this.camPos.z += (back + this.focus.z * 0.45 - this.camPos.z) * damp(2, dt);
    this.camera.position.copy(this.camPos);
    this.look.lerp(this.tmp.set(this.focus.x, 0.2, this.focus.z * 0.8 - 9.5), damp(5, dt));
    this.camera.lookAt(this.look);
  }

  /** The lens: narrower close up. */
  private zoom(fov: number, dt: number) {
    if (Math.abs(this.camera.fov - fov) < 0.05) return;
    this.camera.fov += (fov - this.camera.fov) * damp(5, dt);
    this.camera.updateProjectionMatrix();
  }

  private setHint(): string | null {
    const s = this.s, set = s.set;
    if (!set || set.taker !== this.uid || this.uid < 0 || this.auto) return null;
    if (set.kind === "penalty") return "Пенальти: свайп в точку ворот — чем быстрее, тем сильнее";
    if (set.direct) return "Штрафной: свайп в точку ворот — чем быстрее, тем сильнее";
    if (set.kind === "corner") return "Угловой: «Навес» в штрафную или «Пас»";
    return "Аут: «Пас» партнёру или «Подброс»";
  }

  private sendHud() {
    const s = this.s, b = s.ball;
    const holder = b.owner >= 0 ? s.players[b.owner] : b.held >= 0 ? s.players[b.held] : null;
    const so = s.shootout;
    this.hooks.onHud({
      g0: s.teams[0].goals, g1: s.teams[1].goals, clock: clockText(s), period: periodText(s),
      attack: (!!holder && holder.team === 0) || (!holder && attacking(s, 0)),
      ended: s.phase === Phase.FullTime,
      replay: !!this.replay || (!!this.replayFrames && this.s.phase === Phase.Goal),
      keeper: b.held >= 0 && s.players[b.held].team === 0 && this.uid >= 0,
      lift: this.uid >= 0 && b.owner < 0 && b.held < 0 && b.last === this.uid && b.y > 0.25,
      set: this.setHint(),
      direct: !!s.set?.direct && s.set.taker === this.uid && !this.auto,
      close: this.auto ? null : this.closeMode(),
      pens: so ? [so.kicks[0].slice(), so.kicks[1].slice()] : null,
      flash: this.flash && performance.now() - this.flash.at < 420 ? this.flash.slot : null,
    });
  }

  private adaptDpr(real: number) {
    this.frameN += 1;
    this.frameSum += real;
    if (this.frameN < FPS_SAMPLE) return;
    const avg = this.frameSum / this.frameN;
    this.frameN = 0;
    this.frameSum = 0;
    const cap = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    let next = this.dpr;
    if (avg > 0.0215) next = Math.max(DPR_MIN, this.dpr - 0.2);
    else if (avg < 0.0172 && this.dpr < cap) next = Math.min(cap, this.dpr + 0.05);
    if (next !== this.dpr) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(this.width, this.height, false);
    }
  }
}

