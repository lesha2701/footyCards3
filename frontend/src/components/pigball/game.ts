/** «Хрюкбол» on screen: steps the match at a fixed 60 Hz and draws it — the
 * piglets and boars, the ball, a broadcast camera from the side, the sounds.
 * It only reads the simulation; the human's stick and buttons reach it as one
 * `Input` a tick. */
import * as THREE from "three";

import { ballGeometry } from "@/components/freeKick3d/textures";
import { haptic } from "@/lib/telegram";
import { Act, BALL_R, BREED_BEAR, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_MAN, BREED_NINJA, BREED_PARA, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, HALF_L, HALF_W, How, Kick, Phase, SIDE, TICK, HZ, clamp, clockText, type MatchEvent, type MatchState, type Setup } from "@/lib/pigball/core";
import { aimedMate, attacking, createMatch, stepMatch, type Input, type Press } from "@/lib/pigball/sim";

import { Anim } from "./anim";
import { jointAt, type Baked } from "./baked";
import { CHAIN_FLY, CHAIN_PULL, FRIDGE_DOWN, FRIDGE_FALL } from "@/lib/pigball/extras";
import comeHereUrl from "@/assets/pigball-come-here.mp3?url";

/** Ticks after it lands still in slow motion; the last ticks of his time down he's out from under it, dizzy. */
const FRIDGE_SLOW = 30;
const FRIDGE_UP = 50;
import * as say from "./commentary";
import { waveReach } from "@/lib/pigball/traps";
import type { MatchAssets } from "./assets";
import { Mischief } from "./mischief";
import { play, setOinks, startMusic, stopMusic, voice } from "./sfx";
import { BREEDS, PEOPLE, makeSquad, type Breed, type Look, type Squad } from "./squad";
import { SUN, makeStadium, type Arena, type Stadium } from "./stadium";
import type { DuelLink } from "./duel";
import { whistle } from "./whistle";

export const HOME = { shirt: "#ffd23f", shorts: "#1fb6d6", socks: "#ffd23f" };
export const AWAY = { shirt: "#ff6fa8", shorts: "#151515", socks: "#151515" };
const KEEPER_HOME = { shirt: "#8e5cf0", shorts: "#1d2b4a", socks: "#8e5cf0" };
const KEEPER_AWAY = { shirt: "#ff9f1c", shorts: "#2a2a2a", socks: "#ff9f1c" };
const PIG = { skin: "#ffb3c6", hair: "#ffa3bb" };
const BOAR = { skin: "#a06a48", hair: "#3b2414" };
/** Footballers' skin tones and hair (as in «Ферги Тайм»), mixed by the seed. */
const SKINS = ["#f1d2bd", "#e6b896", "#c98f68", "#7a4a32", "#f4dcc9", "#9c6646", "#e0ac86"];
const HAIRS = ["#2b1d14", "#3a2a20", "#14100d", "#6b4a2c", "#a97c42", "#20160f"];
/** Wolf cubs: the fur as painted, a touch warmer or cooler from cub to cub. */
const FURS = ["#ffffff", "#f3e9df", "#e8eef3", "#efe4d6", "#f7f7f2"];
/** Beach girls: their painted tan, a little lighter or warmer from one to the next. */
const TANS = ["#ffffff", "#fff4ec", "#fbefe6", "#ffffff", "#f6e6da"];

const BREED_CODE: Record<Breed, number> = { pigs: BREED_PIG, people: BREED_MAN, wolves: BREED_WOLF, sharks: BREED_SHARK, bees: BREED_BEE, girls: BREED_GIRL, penaldo: BREED_PENALDO, blondes: BREED_BLONDE, paras: BREED_PARA, bears: BREED_BEAR, ninjas: BREED_NINJA };

/** `plain`: the model's shirt has no place for a number (the Meshy footballer). */
function looks(breed: Breed, seed: number, plain = false): Look[] {
  const out: Look[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const team = i < SIDE ? 0 : 1, slot = i % SIDE;
    const kit = slot === 0 ? (team ? KEEPER_AWAY : KEEPER_HOME) : team ? AWAY : HOME;
    const number = plain ? -1 : [1, 4, 7, 9][slot];
    if (breed === "pigs" && plain) {
      // The Meshy piglet: painted soft pink; the boars a full reddish brown, apart from their pink kit.
      const tone = team ? "#a07a5a" : "#ffffff";
      out.push({ kit, skin: tone, hair: tone, strong: team === 1, number });
      continue;
    }
    if (breed === "bears") {
      // White fur as painted (the boars' side a touch creamier).
      const fur = team ? "#fff3e0" : "#ffffff";
      out.push({ kit, skin: fur, hair: fur, number });
      continue;
    }
    if (breed === "ninjas") {
      // Hood, mask and arm wraps painted as they are.
      out.push({ kit, skin: "#ffffff", hair: "#ffffff", number });
      continue;
    }
    if (breed === "wolves" || breed === "sharks" || breed === "bees") {
      const fur = FURS[((seed * 5 + i * 11) >>> 0) % FURS.length];
      out.push({ kit, skin: fur, hair: fur, number });
      continue;
    }
    if (breed === "girls" || breed === "penaldo" || breed === "blondes" || breed === "paras") {
      // Already sun-tanned on the texture: only a touch lighter or darker, the hair by the seed.
      const n = (seed * 7 + i * 13) >>> 0;
      out.push({ kit, skin: TANS[n % TANS.length], hair: HAIRS[(n >>> 2) % HAIRS.length], number });
      continue;
    }
    if (breed === "people") {
      const n = (seed * 7 + i * 13) >>> 0;
      out.push({ kit, skin: SKINS[n % SKINS.length], hair: HAIRS[(n >>> 2) % HAIRS.length], number });
      continue;
    }
    const kind = team ? BOAR : PIG;
    out.push({ kit, skin: kind.skin, hair: kind.hair, number });
  }
  return out;
}

/** «Пас» held this long (ms) is lofted: a cross or a lob. */
export const LOFT_MS = 280;
/** Holding «Удар» this long (ms) is the hardest shot. */
export const CHARGE_FULL_MS = 800;

/** What this phone's side did in the match, beyond the score: for the tasks and the profile's
 * counters (`fergie_service.record_feats`). */
export type Feats = {
  /** Super-strike goals by who struck them (`BREED_*` → goals). */
  supers: Record<number, number>;
  bicycle: number; fish: number; heel: number; rainbow: number; barge: number;
};

export type GameEnd = { home: string; away: string; g0: number; g1: number; s: MatchState; /** This phone's team. */ me: 0 | 1; feats: Feats };

export type Hud = {
  g0: number; g1: number; clock: string;
  /** A friend's match stands still, waiting for his phone (since this many seconds). */
  waiting?: number;
  /** The human's side has the ball. */
  attack: boolean;
  golden: boolean;
  ended: boolean;
  /** A goal shown again in slow motion (a tap skips it). */
  replay?: boolean;
  /** Our super strike's charge, 0..1. */
  power: number;
  /** Our man is a ninja: his super («Цепь») is there without the ball too. */
  chain?: boolean;
  /** Our keeper has it in his hands: a tap on a team-mate throws it to him. */
  keeper: boolean;
  /** Playing by itself: the button it just pressed (lit for a moment). */
  flash: Flash | null;
  /** Our punches and tomatoes left this match. */
  fists: number;
  ammo: number;
  /** Our snowballs left (the snow arena; elsewhere 0). */
  snowballs: number;
  /** Our «Удар с ноги» left (bought). */
  boots: number;
};

export type Flash = "big" | "small" | "trick" | "super" | "cross" | "punch" | "tomato" | "snowball" | "boot";

export type GameHooks = {
  onHud: (h: Hud) => void;
  /** `big`: a shout (at the bottom, blue); `goal`: the goal's own, big in the middle. */
  onMessage: (text: string, big?: boolean, goal?: boolean) => void;
  /** The commentator's line. */
  onComment?: (text: string) => void;
  onEnd: (e: GameEnd) => void;
};

/** A touch over its real size, to be seen on a phone. */
const BALL_SHOWN = 1.15;
const NEAR_LOD = 40;
/** A replay: the last this many ticks before the goal, played at this pace, after this many ticks of the celebration. */
const REPLAY_TICKS = 170;
const REPLAY_RATE = 0.4;
const REPLAY_AFTER = 80;
/** The commentator keeps quiet this long (ms) after a line. */
const COMMENT_GAP = 3500;
const FPS_SAMPLE = 90;
const DPR_MIN = 1;
const DPR_MAX = 2;
/** The fireball's tail: this many glows, one every this many ticks. */
const TRAIL = 12;
/** Bits of turf a slide throws up (a ring buffer), and their colour on each ground. */
const SPRAY = 120;
const SPRAY_COLOUR: Record<Arena, string> = { beach: "#d9b98a", mountains: "#3f7a2e", snow: "#f4f8ff", stadium: "#3d8a3a" };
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
  sprint = false;
  /** «Прессинг» held. */
  chase = false;
  paused = false;
  /** The computer plays our side too (the controls only show what it presses); a touch takes over. */
  auto = false;
  /** A match with a friend: the link to his phone (lockstep), and which side this phone plays. */
  private readonly duel: DuelLink | null;
  /** This phone's side: 0, or 1 for the friend who joined. */
  readonly me: 0 | 1;
  /** The match waits for the friend's input (his phone lags or is gone). */
  waiting = false;
  private waitSince = 0;
  /** What our side did this match (for the tasks and the counters). */
  readonly feats: Feats = { supers: {}, bicycle: 0, fish: 0, heel: 0, rainbow: 0, barge: 0 };
  private saidAt = 0;
  /** The last moments of play, a copy a tick (not in a friend's match): a beautiful goal is shown
   * again from them in slow motion. */
  private hist: MatchState[] = [];
  private replayFrames: MatchState[] | null = null;
  private replayIn = 0;
  private replay: { frames: MatchState[]; pos: number } | null = null;
  private flash: { slot: Flash; at: number } | null = null;
  private userAct = -1;

  private press: Press | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 2, 0.5, 900);
  private readonly stadium: Stadium;
  /** One squad per breed on the pitch; `squadOf[i]`: the one that draws man i. */
  private readonly squads: Squad[] = [];
  private readonly squadOf: Squad[] = [];
  private readonly anim: Anim;
  private readonly ball: THREE.Mesh;
  private readonly ballShadow: THREE.Mesh;
  /** The wave's water over the pitch (the beach). */
  private water: THREE.Mesh | null = null;
  /** Each man's model size and whether he is the old cartoon pig (a big head): for the hats. */
  private readonly sizeOf: number[] = Array.from({ length: PEOPLE }, () => 1);
  private readonly cartoonOf: boolean[] = Array.from({ length: PEOPLE }, () => false);
  /** New Year hats on our side (`wearHats`), by man (null: none). */
  private hats: (THREE.Group | null)[] = [];
  private readonly baked: Baked;
  private headBone = -1;
  private readonly hatAt = new THREE.Vector3();
  private foam: THREE.Mesh | null = null;
  /** «Холодильник»: falls on their keeper and lies on him (shown while `s.fridge`). */
  private fridge: THREE.Object3D | null = null;
  /** The splat where the keeper was, under the fridge. */
  private splat: THREE.Mesh | null = null;
  /** «Цепь»: links from the ninja's hand to a bronze weight (shown while `s.chain` flies or pulls). */
  private readonly chain: THREE.Mesh;
  private readonly weight: THREE.Mesh;
  private readonly chainGlow: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly arrow: THREE.Mesh;
  private readonly aim: THREE.Mesh;
  /** Rings under our men while our keeper holds it: tap one. */
  private readonly mates: THREE.Mesh[] = [];
  private readonly trail: THREE.Mesh[] = [];
  private readonly trailAt: THREE.Vector3[] = [];
  /** Turf (sand, snow) kicked up by a slide: x, y, z, vx, vy, vz, life per bit. */
  private readonly spray: THREE.InstancedMesh;
  private readonly mischief = new Mischief(PEOPLE);
  private readonly sprayAt = new Float32Array(SPRAY * 7);
  private sprayNext = 0;
  private readonly sprayM = new THREE.Matrix4();
  private readonly ray = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly spin = new THREE.Quaternion();
  private readonly px = new Float32Array(PEOPLE);
  private readonly pz = new Float32Array(PEOPLE);
  private readonly yaw = new Float32Array(PEOPLE);
  private readonly pb = new THREE.Vector3();
  private readonly lastBall = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly look = new THREE.Vector3(0, 0.5, 0);
  private readonly camPos = new THREE.Vector3(0, 11, 20);
  private readonly tmp = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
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

  /** `lineup`: who each man is, by index (both sides). `duel`: a friend's match over this link. */
  constructor(canvas: HTMLCanvasElement, assets: MatchAssets, setup: Setup, private readonly hooks: GameHooks, demo = false, arena: Arena = "beach", lineup: Breed[] = [], duel: DuelLink | null = null) {
    const breedOf = (i: number): Breed => lineup[i] ?? "pigs";
    this.duel = duel;
    this.me = duel ? duel.side : 0;
    this.s = createMatch({ ...setup, versus: !!duel, snow: arena === "snow", beach: arena === "beach", breeds: Array.from({ length: PEOPLE }, (_, i) => BREED_CODE[breedOf(i)]) }, !demo);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    this.renderer.setPixelRatio(this.dpr);

    // Our side not all piglets: people in the stands.
    this.stadium = makeStadium(arena, Array.from({ length: SIDE }, (_, i) => breedOf(i)).some((b) => b !== "pigs"));
    this.spray = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshLambertMaterial({ color: SPRAY_COLOUR[arena] }), SPRAY);
    this.spray.frustumCulled = false;
    for (let i = 0; i < SPRAY; i++) this.spray.setMatrixAt(i, this.sprayM.makeScale(0, 0, 0));
    this.scene.add(this.spray);
    this.scene.add(this.stadium.group);
    if (assets.hen) this.mischief.useHen(assets.hen);
    if (assets.fridge) {
      // Centred on its middle, so it lies right on top of him whichever way it's turned.
      const model = assets.fridge.clone();
      // A red retro fridge: seen from across the pitch (the Meshy one is pale mint, lost on snow).
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.material = new THREE.MeshStandardMaterial({ color: "#e0262b", roughness: 0.35, metalness: 0.1 });
      });
      const box = new THREE.Box3().setFromObject(model), mid = box.getCenter(new THREE.Vector3());
      model.position.sub(mid);
      this.fridge = new THREE.Group().add(model);
      this.fridge.visible = false;
      this.scene.add(this.fridge);
      this.splat = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: "#3a2a1a", transparent: true, opacity: 0.5, depthWrite: false }));
      this.splat.rotation.x = -Math.PI / 2;
      this.splat.visible = false;
      this.scene.add(this.splat);
    }
    this.scene.add(this.mischief.group);
    const light = this.stadium.light;
    this.renderer.toneMappingExposure = light.exposure;
    this.scene.add(new THREE.HemisphereLight(light.sky, light.ground, light.hemi));
    const sun = new THREE.DirectionalLight(light.sun, light.sunI);
    sun.position.copy(SUN).multiplyScalar(100);
    this.scene.add(sun);
    for (const breed of BREEDS) {
      if (!Array.from({ length: PEOPLE }, (_, i) => breedOf(i)).includes(breed)) continue;
      // A Meshy player; pigs without one: the cartoon pig, the rest: the footballers.
      const people = breed === "people" ? assets.people : breed === "pigs" ? (assets.breeds.pigs ?? null) : (assets.breeds[breed] ?? assets.people);
      const model = people ?? assets;
      const squad = makeSquad(model.near, model.far, assets.baked, people?.map ?? assets.map, people?.hairMap ?? assets.hairMap, looks(breed, setup.seed, !!people?.hq), breed, !people, people?.scale ?? 1);
      this.squads.push(squad);
      for (let i = 0; i < PEOPLE; i++) if (breedOf(i) === breed) { this.squadOf[i] = squad; this.sizeOf[i] = people?.scale ?? 1; this.cartoonOf[i] = !people; }
      this.scene.add(squad.group);
    }
    setOinks(Array.from({ length: PEOPLE }, (_, i) => breedOf(i)).includes("pigs"));
    this.anim = new Anim(assets.baked, assets.moves, assets.paces, PEOPLE);
    this.baked = assets.baked;

    const geo = ballGeometry();
    geo.computeBoundingSphere();
    this.ball = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.ball.scale.setScalar((BALL_R * BALL_SHOWN) / geo.boundingSphere!.radius);
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * BALL_SHOWN, 18), new THREE.MeshBasicMaterial({ color: "#1d3a12", transparent: true, opacity: 0.4, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
    // The traps of the ground: ice patches (the snow), the wave's water (the beach).
    for (let k = 0; k < this.s.ice.length; k += 3) {
      const ice = new THREE.Mesh(new THREE.CircleGeometry(this.s.ice[k + 2], 40), new THREE.MeshStandardMaterial({ color: "#bfe6ff", roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.72, depthWrite: false }));
      ice.rotation.x = -Math.PI / 2;
      ice.position.set(this.s.ice[k], 0.012, this.s.ice[k + 1]);
      this.scene.add(ice);
    }
    if (this.s.wave >= 0) {
      const g = new THREE.PlaneGeometry(HALF_L * 2 + 2, 1);
      g.translate(0, -0.5, 0);
      this.water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: "#2fb8de", roughness: 0.1, transparent: true, opacity: 0.7, depthWrite: false }));
      this.water.rotation.x = -Math.PI / 2;
      this.water.visible = false;
      this.scene.add(this.water);
      // The foam on its edge.
      this.foam = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2 + 2, 0.7), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, depthWrite: false }));
      this.foam.rotation.x = -Math.PI / 2;
      this.foam.visible = false;
      this.scene.add(this.foam);
    }

    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.66, 40), new THREE.MeshBasicMaterial({ color: "#d6ff3f", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.renderOrder = 2;
    this.scene.add(this.marker);
    // The chain: thin burning links (a fire-striped texture running along it), a glowing ember weight at the end.
    const links = document.createElement("canvas");
    links.width = 8; links.height = 64;
    const lc = links.getContext("2d");
    if (lc) {
      const grad = lc.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0, "#fff3a0"); grad.addColorStop(0.25, "#ffb21a"); grad.addColorStop(0.5, "#ff4d0a");
      grad.addColorStop(0.75, "#ffb21a"); grad.addColorStop(1, "#fff3a0");
      lc.fillStyle = grad; lc.fillRect(0, 0, 8, 64);
      // The links' gaps, a dark red between them.
      lc.fillStyle = "#8a1a05"; lc.fillRect(0, 28, 8, 5); lc.fillRect(0, 60, 8, 4);
    }
    const linkMap = new THREE.CanvasTexture(links);
    linkMap.wrapT = THREE.RepeatWrapping;
    this.chain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: linkMap, toneMapped: false }));
    // A soft glow round it: a wider see-through sleeve, added on.
    this.chainGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#ff6a1a", transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.chain.add(this.chainGlow);
    this.chain.visible = false;
    this.weight = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), new THREE.MeshBasicMaterial({ color: "#ffc23a", toneMapped: false }));
    this.weight.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), new THREE.MeshBasicMaterial({ color: "#ff5a0a", transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    this.weight.visible = false;
    this.scene.add(this.chain, this.weight);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 4), new THREE.MeshBasicMaterial({ color: "#d6ff3f", toneMapped: false }));
    this.arrow.rotation.x = Math.PI;
    this.scene.add(this.arrow);
    this.aim = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.58, 28), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }));
    this.aim.rotation.x = -Math.PI / 2;
    this.aim.renderOrder = 1;
    this.scene.add(this.aim);
    this.marker.visible = this.arrow.visible = this.aim.visible = !demo;
    for (let i = 0; i < SIDE - 1; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32), new THREE.MeshBasicMaterial({ color: "#7fd3f0", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 1;
      ring.visible = false;
      this.scene.add(ring);
      this.mates.push(ring);
    }
    for (let i = 0; i < TRAIL; i++) {
      // Yellow at the ball, through orange to red at the end of the tail.
      const colour = new THREE.Color("#ffd23f").lerp(new THREE.Color("#ff2a00"), i / (TRAIL - 1));
      const glow = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.7, 10, 8), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      glow.visible = false;
      this.scene.add(glow);
      this.trail.push(glow);
      this.trailAt.push(new THREE.Vector3());
    }

    for (let i = 0; i < PEOPLE; i++) {
      const p = this.s.players[i];
      this.yaw[i] = Math.atan2(p.hx, p.hz);
      this.anim.update(i, p, this.s, 0);
    }
    this.savePrev();
    this.lastBall.set(this.s.ball.x, this.s.ball.y, this.s.ball.z);
    this.focus.set(0, 0, 0);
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

  /** The man this phone's player plays (−1: none). */
  private get uid(): number { return this.me === 0 ? this.s.user : this.s.user1; }

  /** A button. */
  act(press: Press) { this.press = press; }
  /** Which way the buttons work now: our keeper's ball, ours, or theirs / loose. */
  mode(): "keeper" | "attack" | "defence" {
    const b = this.s.ball;
    if (b.held >= 0 && this.s.players[b.held].team === this.me && this.uid >= 0) return "keeper";
    return attacking(this.s, this.me) ? "attack" : "defence";
  }

  /** A tap at (x, y) on the canvas while our keeper holds it: throws it to the team-mate there. */
  tapAt(x: number, y: number): boolean {
    const s = this.s, b = s.ball;
    if (b.held < 0 || s.players[b.held].team !== this.me) return false;
    this.ray.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    const hit = this.ray.ray.intersectPlane(this.ground, this.tmp);
    if (!hit) return false;
    let best = -1, top = 2.6;
    for (const p of s.players) {
      if (p.team !== this.me || p.gk) continue;
      const d = Math.hypot(p.x - hit.x, p.z - hit.z);
      if (d < top) { top = d; best = p.i; }
    }
    if (best < 0) return false;
    this.press = { k: "throw", to: best };
    return true;
  }

  /** «Новогодние колпаки» (bought): a Santa hat on each of our men, riding on his head joint. */
  /** Down from the sky on to their keeper, then flat on top of him till he crawls out. */
  private placeFridge() {
    const f = this.s.fridge, m = this.fridge;
    if (!m) return;
    // Gone (and the splat with it) when he crawls out.
    const off = FRIDGE_FALL + FRIDGE_DOWN - FRIDGE_UP;
    m.visible = !!f && f.t < off;
    if (this.splat) this.splat.visible = !!f && f.t >= FRIDGE_FALL && f.t < off;
    if (!f || f.t >= off) return;
    const k = this.s.players[f.on];
    if (this.splat) { this.splat.position.set(k.x, 0.02, k.z); this.splat.scale.set(1.3, 0.9, 1); }
    const fall = Math.min(1, f.t / FRIDGE_FALL);
    // Falls upright, turning, and stands where he stood — a little squash and wobble as it lands.
    const since = Math.max(0, f.t - FRIDGE_FALL);
    const wob = fall < 1 ? 0 : Math.sin(since * 0.7) * 0.12 * Math.max(0, 1 - since / 25);
    m.position.set(k.x, fall < 1 ? 0.85 + 12 * (1 - fall * fall) : 0.85, k.z);
    m.rotation.set(wob, fall < 1 ? fall * 4 : 4, wob * 0.6);
    // It shrinks away in the last few ticks before he's out.
    const left = off - f.t;
    const k2 = left < 10 ? Math.max(0.01, left / 10) : 1;
    const squash = fall < 1 ? 1 : 1 - 0.18 * Math.max(0, 1 - since / 8);
    m.scale.set(k2 * (2 - squash), k2 * squash, k2 * (2 - squash));
    if (fall >= 1) m.position.y = 0.85 * squash;
  }

  /** «Цепь»: out from the ninja's hand to the man, then taut while it pulls him in. */
  private placeChain() {
    const c = this.s.chain, m = this.chain;
    // Seen till he's over the stun (it holds him, a moment to see what happened).
    const on = !!c;
    m.visible = on; this.weight.visible = on;
    if (!c || !on) return;
    const p = this.s.players[c.p], k = this.s.players[c.on];
    const from = new THREE.Vector3(p.x + p.hx * 0.35, 1.25, p.z + p.hz * 0.35);
    const to = new THREE.Vector3(k.x, 1.1, k.z);
    // Flying: a little arc on the way; caught: straight and taut.
    const f = Math.min(1, c.t / CHAIN_FLY);
    const end = from.clone().lerp(to, f);
    if (f < 1) end.y += Math.sin(f * Math.PI) * 0.8;
    const d = from.distanceTo(end);
    m.position.copy(from);
    m.lookAt(end);
    m.scale.set(1, 1, Math.max(0.01, d));
    // The fire runs along it from the ninja's hand, and flickers.
    const map = (m.material as THREE.MeshBasicMaterial).map!;
    map.repeat.set(1, Math.max(1, d * 4));
    map.offset.y = -c.t * 0.35;
    const flick = 0.28 + 0.14 * Math.sin(c.t * 1.7) + 0.06 * Math.sin(c.t * 4.3);
    (this.chainGlow.material as THREE.MeshBasicMaterial).opacity = flick;
    this.weight.position.copy(end);
    this.weight.scale.setScalar(1 + 0.15 * Math.sin(c.t * 2.1));
  }

  wearHats() {
    if (this.hats.length) return;
    this.headBone = this.baked.bones.findIndex((n) => /Head$/i.test(n));
    if (this.headBone < 0) return;
    const red = new THREE.MeshLambertMaterial({ color: "#d61f2c" }), white = new THREE.MeshLambertMaterial({ color: "#ffffff" });
    const cone = new THREE.ConeGeometry(0.12, 0.3, 14).translate(0, 0.15, 0);
    const brim = new THREE.TorusGeometry(0.115, 0.035, 8, 18).rotateX(Math.PI / 2);
    const pom = new THREE.SphereGeometry(0.045, 10, 8);
    for (let i = 0; i < PEOPLE; i++) {
      if ((i < SIDE ? 0 : 1) !== this.me) { this.hats.push(null); continue; }
      const g = new THREE.Group();
      const tip = new THREE.Group();
      tip.add(new THREE.Mesh(cone, red));
      const ball = new THREE.Mesh(pom, white);
      ball.position.set(0, 0.3, 0);
      tip.add(ball);
      // The tip flops back a little.
      tip.rotation.x = -0.35;
      g.add(tip, new THREE.Mesh(brim, white));
      g.scale.setScalar(this.sizeOf[i] * (this.cartoonOf[i] ? 1.5 : 1));
      this.scene.add(g);
      this.hats.push(g);
    }
  }

  private placeHat(i: number, x: number, z: number) {
    const v = jointAt(this.baked, this.anim.pose[i], this.headBone, this.hatAt).multiplyScalar(this.sizeOf[i]);
    const yaw = this.yaw[i], c = Math.cos(yaw), sn = Math.sin(yaw);
    // Over the crown: the head joint is at the neck end of the head.
    const up = (this.cartoonOf[i] ? 0.36 : 0.2) * this.sizeOf[i];
    const h = this.hats[i]!;
    h.position.set(x + v.x * c + v.z * sn, v.y + up, z - v.x * sn + v.z * c);
    h.rotation.set(0, yaw, 0);
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    stopMusic();
    for (const q of this.squads) q.dispose();
    this.stadium.dispose();
    this.mischief.dispose();
    this.spray.geometry.dispose();
    (this.spray.material as THREE.Material).dispose();
    this.renderer.dispose();
  }

  private savePrev() {
    const s = this.s;
    for (let i = 0; i < PEOPLE; i++) { this.px[i] = s.players[i].x; this.pz[i] = s.players[i].z; }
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
      this.acc += dt * this.slowmo();
      let n = 0;
      this.waiting = false;
      while (this.acc >= TICK && n < 6) {
        if (!this.tick()) { this.waiting = true; break; }
        this.acc -= TICK; n += 1;
      }
      // Waiting for the friend: no catching up in a burst after.
      if (n === 6 || this.waiting) this.acc = Math.min(this.acc, TICK);
      if (!this.waiting) this.waitSince = 0; else if (!this.waitSince) this.waitSince = now;
      this.draw(Math.min(1, this.acc / TICK), dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.sendHud(); }
  };

  /** «Холодильник»: the fall and the landing in slow motion (not with a friend: both phones keep the same pace). */
  private slowmo(): number {
    const f = this.s.fridge;
    if (this.duel || !f) return 1;
    return f.t < FRIDGE_FALL + FRIDGE_SLOW ? 0.3 : 1;
  }

  /** The keeper squashed under the fridge: not drawn (a splat instead) till he crawls out, dizzy. */
  private squashed(i: number): boolean {
    const f = this.s.fridge;
    return !!f && f.on === i && f.t >= FRIDGE_FALL && f.t < FRIDGE_FALL + FRIDGE_DOWN - FRIDGE_UP;
  }

  /** The replay on: the frames played slowly, the match standing still meanwhile. */
  private stepReplay(dt: number) {
    const r = this.replay!;
    r.pos += dt * HZ * REPLAY_RATE;
    const i = Math.floor(r.pos);
    if (i >= r.frames.length) { this.skipReplay(); return; }
    const real = this.s, f = r.frames[i];
    this.s = f;
    for (let k = 0; k < PEOPLE; k++) this.anim.update(k, f.players[k], f, dt * REPLAY_RATE);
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

  /** Back to the match (a tap, or the replay is over). */
  skipReplay() {
    if (!this.replay) return;
    this.replay = null;
    this.acc = 0;
    this.sendHud();
  }

  /** One tick; false: not this time (a friend's match waits for his input). */
  private tick(): boolean {
    const s = this.s;
    // A beautiful goal: shown again once the scorer has begun to celebrate.
    if (this.replayFrames && s.phase === Phase.Goal && --this.replayIn <= 0) {
      this.replay = { frames: this.replayFrames, pos: 0 };
      this.replayFrames = null;
      this.sendHud();
      return true;
    }
    // The stick in world axes: right is +x up the pitch, up the screen is −z (away from the camera).
    const local = (): Input => {
      const inp: Input = { mx: this.stick.x, mz: -this.stick.y, sprint: this.sprint, press: this.press, chase: this.chase };
      this.press = null;
      return inp;
    };
    if (this.duel) {
      const pair = this.duel.inputs(s.tick, local);
      if (!pair) return false;
      this.savePrev();
      stepMatch(s, pair[0], pair[1]);
      this.duel.check(s.tick, `${s.ball.x.toFixed(4)}|${s.ball.z.toFixed(4)}|${s.teams[0].goals}|${s.teams[1].goals}`);
    } else {
      this.savePrev();
      let inp: Input | null = local();
      if (this.auto) inp = this.autoInput();
      stepMatch(s, inp);
    }
    if (this.auto) this.watchUser();
    if (!this.duel && s.phase === Phase.Play) {
      this.hist.push(structuredClone(s));
      if (this.hist.length > REPLAY_TICKS) this.hist.shift();
    }
    for (const e of s.ev) this.onEvent(e);
    for (let i = 0; i < PEOPLE; i++) this.anim.update(i, s.players[i], s, TICK);
    if (s.phase === Phase.FullTime && !this.ended && s.phaseT > 150) {
      this.ended = true;
      // From this phone's side: its own team first.
      const a = s.teams[this.me], z = s.teams[1 - this.me];
      this.hooks.onEnd({ home: a.name, away: z.name, g0: a.goals, g1: z.goals, s, me: this.me, feats: this.feats });
    }
    return true;
  }

  /** Playing by itself: the AI moves our men; only our keeper's ball needs a word (after a moment). */
  private autoInput(): Input | null {
    const s = this.s, b = s.ball;
    if (b.held < 0 || s.players[b.held].team !== 0 || s.players[b.held].actT < 50) return null;
    this.flash = { slot: "small", at: performance.now() };
    return { mx: 0, mz: 0, sprint: false, press: { k: "pass" } };
  }

  /** Playing by itself: what our man just did, as the button that would have done it. */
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
      slot = p.kick.sup ? "super" : k === Kick.Shot || k === Kick.Header || k === Kick.Volley || k === Kick.Bicycle ? "big" : "small";
    } else if (p.act === Act.Feint) slot = "trick";
    else if (p.act === Act.Tackle || p.act === Act.Slide) slot = "big";
    else if (p.act === Act.Punch) slot = "punch";
    else if (p.act === Act.Roundhouse) slot = "boot";
    if (slot) this.flash = { slot, at: performance.now() };
  }

  /** The commentator says it, unless he spoke a moment ago (a goal always). */
  private comment(text: string, always = false) {
    const now = performance.now();
    if (!always && now - this.saidAt < COMMENT_GAP) return;
    this.saidAt = now;
    this.hooks.onComment?.(text);
  }

  private onEvent(e: MatchEvent) {
    const s = this.s;
    switch (e.t) {
      case "kick":
        play(e.speed > 20 ? "hard" : "kick", Math.min(1, e.speed / 20));
        if (e.how === How.Heel) {
          if (s.players[e.p].team === this.me) this.feats.heel += 1;
          if (e.p === this.uid) this.hooks.onMessage("Пяткой!");
          this.comment(say.onHeel());
        } else if (e.how === How.Fish) this.hooks.onMessage("Рыбкой!");
        break;
      case "barge":
        play("boing", 0.8);
        if (s.players[e.p].team === this.me) { this.feats.barge += 1; this.hooks.onMessage("Плечом!"); }
        this.comment(say.onBarge());
        break;
      case "trap": if (e.high) this.anim.chest(e.p); break;
      case "fridge":
        if (e.land) {
          play("hard", 1.4); haptic("heavy");
          this.hooks.onMessage(s.players[e.on].team === this.me ? "Наш вратарь под холодильником!" : "Ворота пустые — бей!", true);
          this.comment(say.onFridge());
        }
        break;
      case "chain": {
        const ours = s.players[e.p].team === this.me;
        if (!e.hook) { voice(comeHereUrl, 1); haptic("medium"); break; }
        play("hard", 1.1); haptic("heavy");
        if (e.gk) this.hooks.onMessage(ours ? "Ворота пустые — бей!" : "Нашего вратаря утащили!", true);
        else this.hooks.onMessage(ours ? "Попался! Мяч наш" : "Тебя тянут цепью!", true);
        this.comment(say.onChain());
        break;
      }
      case "touch": break;
      case "super":
        play(e.breed === BREED_WOLF ? "zigzag" : "hard", 1); haptic("medium");
        this.hooks.onMessage(e.breed === BREED_PIG ? "ТАРАН!" : e.breed === BREED_MAN ? "СУХОЙ ЛИСТ!" : e.breed === BREED_SHARK ? "ТОРПЕДА!" : e.breed === BREED_BEE ? "ЖАЛО!" : e.breed === BREED_GIRL ? "БАНАН!" : e.breed === BREED_PENALDO ? "НОЖНИЦЫ!" : e.breed === BREED_BLONDE ? "МОЛНИЯ!" : e.breed === BREED_PARA ? "ДЕСАНТ!" : e.breed === BREED_BEAR ? "ХОЛОДИЛЬНИК!" : e.breed === BREED_NINJA ? "ЦЕПЬ!" : "ЗИГЗАГ!", true);
        break;
      case "feint":
        if (e.rainbow) {
          if (s.players[e.p].team === this.me) this.feats.rainbow += 1;
          this.hooks.onMessage("Радуга!", e.p === this.uid);
          this.comment(say.onRainbow());
        } else if (e.p === this.uid && e.beat > 0) this.hooks.onMessage("Финт!");
        break;
      case "tackle": if (e.won) play("boing", 0.6); break;
      case "save":
        play("save");
        if (s.players[e.p].team !== this.me) this.hooks.onMessage(e.caught ? "Вратарь ловит" : "Сейв!");
        if (!e.caught) this.comment(say.onSave());
        break;
      case "post": play("post"); this.hooks.onMessage("Штанга!"); this.comment(say.onPost()); break;
      case "board": this.stadium.boardHit(e.x, e.z, e.speed); if (e.speed > 6) play("boing", Math.min(1, e.speed / 18)); break;
      case "net": this.stadium.netHit(e.end, e.y, e.z, e.speed); play("net"); break;
      case "goal": {
        const ours = e.team === this.me;
        play(ours ? "goal" : "conceded");
        this.stadium.cheer(e.team);
        if (ours) haptic("heavy");
        const how = e.how === How.Fish ? " Рыбкой!" : e.kind === Kick.Header ? " Головой!" : e.kind === Kick.Bicycle ? " Через себя!" : e.kind === Kick.Volley ? " С лёта!" : "";
        this.hooks.onMessage((e.golden ? "Золотой гол!" : "ГОЛ!") + how, true, true);
        const scorer = e.p >= 0 ? s.players[e.p] : null;
        // Worth seeing again: a super strike, over his head, a diving header.
        if (!this.duel && (e.sup || e.kind === Kick.Bicycle || e.how === How.Fish) && this.hist.length > 30) {
          this.replayFrames = this.hist.slice();
          this.replayIn = REPLAY_AFTER;
        }
        this.hist = [];
        if (scorer) this.comment(say.onGoal(scorer.breed, e.kind, e.sup, e.how), true);
        if (ours && scorer) {
          const f = this.feats;
          if (e.sup) f.supers[e.sb ?? scorer.breed] = (f.supers[e.sb ?? scorer.breed] ?? 0) + 1;
          if (e.kind === Kick.Bicycle) f.bicycle += 1;
          if (e.how === How.Fish) f.fish += 1;
        }
        break;
      }
      case "chicken":
        this.mischief.onEvent(e);
        play("quack");
        if (s.players[e.p].team === this.me) { haptic("light"); this.hooks.onMessage("Курица! +⚡ к супер"); }
        else this.hooks.onMessage("Соперник сбил курицу");
        break;
      case "pinch": play("crab"); this.hooks.onMessage(s.players[e.p].team === this.me ? "Краб ущипнул!" : "Краб ущипнул соперника!"); break;
      case "punch":
        play("boing", 1);
        if (s.players[e.on].team === this.me) haptic("medium");
        if (e.boot) this.hooks.onMessage(s.players[e.p].team === this.me ? "Удар с ноги! Лежит!" : "С ноги прилетело!", true);
        else this.hooks.onMessage(s.players[e.p].team === this.me ? "Бац! В звёздочки" : "Тебе прилетело!", true);
        break;
      case "tomato": play("kick", 0.3); if (s.players[e.p].team === this.me) this.flash = { slot: e.snow ? "snowball" : "tomato", at: performance.now() }; break;
      case "splat":
        this.mischief.onEvent(e);
        play("pop");
        if (e.on >= 0 && e.snow) this.hooks.onMessage(s.players[e.on].team === this.me ? "Снежком в тебя!" : "Снежок попал!");
        else if (e.on >= 0) this.hooks.onMessage(s.players[e.on].team === this.me ? "Помидором в тебя!" : "Помидор попал!");
        break;
      case "wave":
        play("net", 0.5);
        this.hooks.onMessage("Волна!", true);
        this.comment("Волна накрывает поле! Держитесь крепче", true);
        break;
      case "whistle":
        whistle(e.n);
        if (e.n === 2) this.hooks.onMessage("Золотой гол: кто забьёт — победил", true, true);
        break;
      default:
    }
  }

  private draw(alpha: number, dt: number) {
    const s = this.s;
    this.updateCamera(dt);
    for (let i = 0; i < PEOPLE; i++) {
      const p = s.players[i];
      const x = this.px[i] + (p.x - this.px[i]) * alpha, z = this.pz[i] + (p.z - this.pz[i]) * alpha;
      // Turned smoothly and no faster than a man turns: no twitching on the spot.
      const turn = shortest(this.yaw[i], Math.atan2(p.hx, p.hz)) * damp(9, dt), most = 10 * dt;
      this.yaw[i] += Math.max(-most, Math.min(most, turn));
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const flat = this.squashed(i);
      this.squadOf[i].set(i, x, flat ? -9 : 0, z, this.yaw[i], this.anim.pose[i], dx * dx + dz * dz < NEAR_LOD * NEAR_LOD);
      if (this.hats[i]) this.placeHat(i, x, z);
      // Out from under it: dizzy, stars round his head.
      const dizzy = (!flat && s.fridge?.on === i && s.fridge.t >= FRIDGE_FALL) || (s.chain?.on === i && s.chain.t >= CHAIN_FLY + CHAIN_PULL);
      this.mischief.drawStars(i, dizzy ? Act.Dazed : p.act, x, flat ? -9 : z, 2.15);
    }
    this.mischief.update(s, dt);
    if (this.water) {
      const r = waveReach(s);
      this.water.visible = r > 0.05;
      // From the sea-side boards up the pitch (the plane's local +y is −z on the ground).
      this.water.scale.y = Math.max(0.01, r);
      this.water.position.set(0, 0.02, -HALF_W);
      (this.water.material as THREE.MeshStandardMaterial).opacity = 0.5 + 0.3 * Math.min(1, r / 3);
      this.foam!.visible = this.water.visible;
      this.foam!.position.set(0, 0.03, -HALF_W + r);
    }
    this.placeFridge();
    this.placeChain();
    for (const q of this.squads) q.commit();
    const b = s.ball;
    const bx = this.pb.x + (b.x - this.pb.x) * alpha, by = this.pb.y + (b.y - this.pb.y) * alpha, bz = this.pb.z + (b.z - this.pb.z) * alpha;
    this.placeBall(bx, Math.max(by, BALL_R), bz);
    this.drawTrail(bx, Math.max(by, BALL_R), bz);
    this.drawSpray(dt);
    this.drawMarkers(alpha);
  }

  /** On the grass it turns by how far it went (it rolls, never slides); in the air it keeps its spin. */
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
    this.ballShadow.scale.setScalar(1 + y * 0.05);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.4 / (1 + y * 0.15);
  }

  /** A slide along the ground throws up the turf in front of his boots. */
  private drawSpray(dt: number) {
    const a = this.sprayAt;
    for (const p of this.s.players) {
      if (p.act !== Act.Slide || p.actT > 26 || len2(p.vx, p.vz) < 4) continue;
      for (let k = 0; k < 3; k++) {
        const o = this.sprayNext * 7;
        this.sprayNext = (this.sprayNext + 1) % SPRAY;
        const side = (Math.random() - 0.5) * 2;
        a[o] = p.x + p.hx * 0.5 + side * 0.15; a[o + 1] = 0.05; a[o + 2] = p.z + p.hz * 0.5;
        a[o + 3] = p.vx * 0.35 - p.hz * side * 1.2 + (Math.random() - 0.5);
        a[o + 4] = 1.6 + Math.random() * 1.8;
        a[o + 5] = p.vz * 0.35 + p.hx * side * 1.2 + (Math.random() - 0.5);
        a[o + 6] = 0.45 + Math.random() * 0.3;
      }
    }
    for (let i = 0; i < SPRAY; i++) {
      const o = i * 7;
      if (a[o + 6] <= 0) continue;
      a[o + 6] -= dt;
      a[o + 4] -= 9.8 * dt;
      a[o] += a[o + 3] * dt; a[o + 1] = Math.max(0.03, a[o + 1] + a[o + 4] * dt); a[o + 2] += a[o + 5] * dt;
      const sc = a[o + 6] > 0 ? Math.min(1, a[o + 6] * 3) : 0;
      this.sprayM.makeScale(sc, sc, sc).setPosition(a[o], a[o + 1], a[o + 2]);
      this.spray.setMatrixAt(i, this.sprayM);
    }
    this.spray.instanceMatrix.needsUpdate = true;
  }

  /** A super strike's fireball: a tail of glows behind it. */
  private drawTrail(x: number, y: number, z: number) {
    const on = this.s.ball.fire;
    for (let i = TRAIL - 1; i > 0; i--) this.trailAt[i].copy(this.trailAt[i - 1]);
    this.trailAt[0].set(x, y, z);
    for (let i = 0; i < TRAIL; i++) {
      const g = this.trail[i];
      g.visible = on;
      if (!on) { this.trailAt[i].set(x, y, z); continue; }
      g.position.copy(this.trailAt[i]);
      g.scale.setScalar(1.35 - i * 0.08);
      (g.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - i / (TRAIL + 2));
    }
  }

  private drawMarkers(alpha: number) {
    const s = this.s;
    // Our keeper's ball: rings under the men he can throw to.
    const k = s.ball.held >= 0 && s.players[s.ball.held].team === this.me && this.uid >= 0 && this.marker.visible;
    let n = 0;
    for (const p of s.players) {
      if (p.team !== this.me || p.gk || n >= this.mates.length) continue;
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
    // Who a pass would go to.
    const sl = Math.hypot(this.stick.x, this.stick.y);
    const m = s.ball.owner === u ? aimedMate(s, p, sl > 0.2 ? this.stick.x : p.hx, sl > 0.2 ? -this.stick.y : p.hz) : null;
    this.aim.visible = !!m && s.phase === Phase.Play;
    if (m) this.aim.position.set(m.x, 0.03, m.z);
  }

  /** A broadcast camera: high on the near touchline, following the play. */
  private updateCamera(dt: number) {
    const s = this.s, b = s.ball;
    const o = b.owner >= 0 ? s.players[b.owner] : null;
    const vx = o ? o.vx : b.vx, vz = o ? o.vz : b.vz;
    const fx = clamp(b.x + clamp(vx * 0.35, -3, 3), -HALF_L + 4, HALF_L - 4);
    const fz = b.z + clamp(vz * 0.2, -1.5, 1.5);
    this.focus.x += (fx - this.focus.x) * damp(2.4, dt);
    this.focus.z += (fz - this.focus.z) * damp(1.8, dt);
    this.camPos.x += (this.focus.x * 0.92 - this.camPos.x) * damp(3, dt);
    this.camPos.y = 9.6;
    this.camPos.z += (17 + this.focus.z * 0.45 - this.camPos.z) * damp(2, dt);
    this.camera.position.copy(this.camPos);
    this.look.lerp(this.tmp.set(this.focus.x, 0.2, this.focus.z * 0.85 - 3.5), damp(5, dt));
    this.camera.lookAt(this.look);
  }

  private sendHud() {
    const s = this.s, b = s.ball;
    const holder = b.owner >= 0 ? s.players[b.owner] : b.held >= 0 ? s.players[b.held] : null;
    this.hooks.onHud({
      g0: s.teams[0].goals, g1: s.teams[1].goals, clock: clockText(s),
      waiting: this.waitSince ? (performance.now() - this.waitSince) / 1000 : 0,
      attack: (!!holder && holder.team === this.me) || (!holder && attacking(s, this.me)),
      golden: s.golden,
      ended: s.phase === Phase.FullTime,
      replay: !!this.replay,
      power: s.power[this.me],
      chain: this.uid >= 0 && s.players[this.uid]?.breed === BREED_NINJA,
      keeper: b.held >= 0 && s.players[b.held].team === this.me && this.uid >= 0,
      flash: this.flash && performance.now() - this.flash.at < 420 ? this.flash.slot : null,
      fists: s.fists[this.me],
      ammo: s.ammo[this.me],
      snowballs: s.snowballs[this.me],
      boots: s.boots[this.me],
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

