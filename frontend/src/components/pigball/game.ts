/** «Хрюкбол» on screen: steps the match at a fixed 60 Hz and draws it — the
 * piglets and boars, the ball, a broadcast camera from the side, the sounds.
 * It only reads the simulation; the human's stick and buttons reach it as one
 * `Input` a tick. */
import * as THREE from "three";

import { ballGeometry } from "@/components/freeKick3d/textures";
import { haptic } from "@/lib/telegram";
import { Act, BALL_R, GOAL_H, GOAL_HALF, dirOf, BREED_BEAR, BREED_BEE, BREED_BLONDE, BREED_GIRL, BREED_MAN, BREED_NINJA, BREED_HIPPO, BREED_PARA, BREED_PENALDO, BREED_PIG, BREED_SHARK, BREED_WOLF, HALF_L, HALF_W, How, Kick, Phase, SIDE, TICK, HZ, clamp, clockText, type MatchEvent, type MatchState, type Player, type Setup } from "@/lib/pigball/core";
import { aimedMate, attacking, createMatch, stepMatch, type Input, type Press } from "@/lib/pigball/sim";

import { Anim } from "./anim";
import { jointAt, type Baked } from "./baked";
import { CHAIN_FLY, CHAIN_PULL, FRIDGE_DOWN, FRIDGE_FALL, GAS_BIG, GAS_LEN, batter, gasRadius } from "@/lib/pigball/extras";

/** The dev stand (pigball-dev.html): punches, boots, tomatoes, snowballs and «пук» without end. */
const UNLIMITED = import.meta.env.DEV && typeof location !== "undefined" && /pigball-dev/.test(location.pathname);
/** `?bat` on the dev stand: our side swings bats instead of fists. */
const DEV_BAT = UNLIMITED && /[?&]bat(?:[=&]|$)/.test(location.search);
import comeHereUrl from "@/assets/pigball-come-here.mp3?url";

/** Ticks after it lands still in slow motion; the last ticks of his time down he's out from under it, dizzy. */
const FRIDGE_SLOW = 30;
const FRIDGE_UP = 50;
import * as say from "./commentary";
import { waveReach } from "@/lib/pigball/traps";
import type { MatchAssets } from "./assets";
import { Mischief } from "./mischief";
import { play, setOinks, startMusic, stopMusic, voice, type PigSound } from "./sfx";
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

/** Dev stand, `?solo`: their outfield men off the pitch and the clock held — the dribble seen in peace. */
const SOLO = import.meta.env.DEV && typeof location !== "undefined" && /[?&]solo/.test(location.search);
function alone(s: MatchState) {
  for (const p of s.players) {
    if (p.team === s.players[s.user]?.team || p.gk) continue;
    Object.assign(p, { x: 40, z: p.i * 3, vx: 0, vz: 0 });
  }
  if (s.clock > 30) s.clock = 30;
}

/** Footballers' skin tones and hair (as in «Ферги Тайм»), mixed by the seed. */
const SKINS = ["#f1d2bd", "#e6b896", "#c98f68", "#7a4a32", "#f4dcc9", "#9c6646", "#e0ac86"];
const HAIRS = ["#2b1d14", "#3a2a20", "#14100d", "#6b4a2c", "#a97c42", "#20160f"];
/** Wolf cubs: the fur as painted, a touch warmer or cooler from cub to cub. */
const FURS = ["#ffffff", "#f3e9df", "#e8eef3", "#efe4d6", "#f7f7f2"];
/** Beach girls: their painted tan, a little lighter or warmer from one to the next. */
const TANS = ["#ffffff", "#fff4ec", "#fbefe6", "#ffffff", "#f6e6da"];

const BREED_CODE: Record<Breed, number> = { pigs: BREED_PIG, people: BREED_MAN, wolves: BREED_WOLF, sharks: BREED_SHARK, bees: BREED_BEE, girls: BREED_GIRL, penaldo: BREED_PENALDO, blondes: BREED_BLONDE, paras: BREED_PARA, bears: BREED_BEAR, ninjas: BREED_NINJA, hippos: BREED_HIPPO };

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
    if (breed === "hippos") {
      // Grey-lilac hide as painted (theirs a touch warmer).
      const hide = team ? "#fff0e8" : "#ffffff";
      out.push({ kit, skin: hide, hair: hide, number });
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
  /** This match's little task, and whether it's done. */
  task?: { text: string; done: boolean } | null;
  /** Our man is a ninja: his super («Цепь») is there without the ball too. */
  chain?: boolean;
  /** Our man is a hippo: his super («Пук») is there without the ball too. */
  gas?: boolean;
  /** Our man swings a bat, not a fist. */
  bat?: boolean;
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
  /** Our «Пук» left. */
  farts: number;
};

export type Flash = "big" | "small" | "trick" | "super" | "cross" | "punch" | "tomato" | "snowball" | "boot" | "fart";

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
// Everyone on our small pitch in full detail (the light model only for a far-off camera).
const NEAR_LOD = 80;
/** A replay: the last this many ticks before the goal, played at this pace, after this many ticks of the celebration. */
const REPLAY_TICKS = 170;
const REPLAY_RATE = 0.4;
const REPLAY_AFTER = 80;
/** The aim ring shows within this of their goal line (m). */
const AIM_RANGE = 20;
/** A shot this near their line (m), going in: slow motion. */
const LINE_SLOW = 2.2;

/** A little task for the match (`need` times): done, the super charges full. */
type MatchTask = { k: "head" | "far" | "combo" | "tackle" | "barge" | "super"; text: string; need: number };
const TASKS: MatchTask[] = [
  { k: "head", text: "Забей головой", need: 1 },
  { k: "far", text: "Забей издалека (12+ м)", need: 1 },
  { k: "combo", text: "Забей после финта или в одно касание", need: 1 },
  { k: "tackle", text: "Отбери мяч", need: 3 },
  { k: "barge", text: "Снеси соперника плечом", need: 1 },
  { k: "super", text: "Забей суперударом", need: 1 },
];
/** The commentator keeps quiet this long (ms) after a line. */
const COMMENT_GAP = 3500;
const FPS_SAMPLE = 90;
const DPR_MIN = 1;
const DPR_MAX = 2;
/** The fireball's tail: this many glows, one every this many ticks. */
const TRAIL = 12;
/** Bits of turf a slide throws up (a ring buffer), and their colour on each ground. */
const SPRAY = 120;
const SPRAY_COLOUR: Record<Arena, string> = { beach: "#d9b98a", mountains: "#3f7a2e", snow: "#f4f8ff", stadium: "#3d8a3a", field: "#3d8a3a" };
const len2 = (x: number, z: number) => Math.sqrt(x * x + z * z);

const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const clampN = (v: number, most: number) => Math.max(-most, Math.min(most, v));
/** The lean (radians): per m/s² across him and along him, per m/s of pace, and its most. */
const LEAN_TURN = 0.011;
const LEAN_ROLL_MAX = 0.2;
const LEAN_GO = 0.006;
const LEAN_PACE = 0.008;
const LEAN_FWD_MAX = 0.13;
const LEAN_BACK_MAX = 0.09;
const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** A frozen puddle: a ragged rim, deep blue under clear ice, white cracks and a gloss streak,
 * so the slippery patch reads as ice and not as a pale disc. One per patch (seeded by its index). */
function iceTexture(seed: number): THREE.CanvasTexture {
  const S = 256, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const R = S * 0.46, cx = S / 2;
  const bumps = Array.from({ length: 5 }, () => [1 + Math.floor(rnd() * 5), rnd() * 6.3, 0.02 + rnd() * 0.04]);
  const edge = (a: number) => R * (1 - bumps.reduce((m, [f, ph, amp]) => m + amp * (1 + Math.sin(a * f + ph)), 0) * 0.5);
  const outline = (grow: number) => {
    g.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2, e = edge(a) + grow;
      if (i) g.lineTo(cx + Math.cos(a) * e, cx + Math.sin(a) * e); else g.moveTo(cx + Math.cos(a) * e, cx + Math.sin(a) * e);
    }
    g.closePath();
  };
  // A snowy rim, then the ice: dark blue in the middle, paler to the edge.
  outline(4); g.fillStyle = "rgba(245,250,255,.95)"; g.fill();
  outline(0);
  const fill = g.createRadialGradient(cx * 0.9, cx * 0.9, 4, cx, cx, R);
  fill.addColorStop(0, "#5aa7d9"); fill.addColorStop(0.65, "#8cc8ec"); fill.addColorStop(1, "#cbe9fb");
  g.fillStyle = fill; g.fill();
  g.save(); g.clip();
  // Cracks: a few broken white lines from a point off-centre.
  g.strokeStyle = "rgba(255,255,255,.75)"; g.lineCap = "round";
  const ox = cx + (rnd() - 0.5) * R * 0.5, oy = cx + (rnd() - 0.5) * R * 0.5;
  for (let i = 0; i < 6; i++) {
    let x = ox, y = oy, a = rnd() * 6.3;
    g.lineWidth = 1.2 + rnd() * 1.5;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 5; j++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * R * 0.22; y += Math.sin(a) * R * 0.22; g.lineTo(x, y); }
    g.stroke();
  }
  // A gloss streak across.
  const gl = g.createLinearGradient(cx - R, cx - R, cx + R, cx + R);
  gl.addColorStop(0.3, "rgba(255,255,255,0)"); gl.addColorStop(0.42, "rgba(255,255,255,.55)"); gl.addColorStop(0.5, "rgba(255,255,255,0)");
  g.fillStyle = gl; g.fillRect(0, 0, S, S);
  g.restore();
  outline(0); g.lineWidth = 3; g.strokeStyle = "rgba(60,130,190,.55)"; g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class MatchGame {
  /** The match (during a replay, the frame shown). */
  s: MatchState;
  /** Set by the controls: the stick (x right, y up the screen), the sprint. */
  readonly stick = { x: 0, y: 0 };
  sprint = false;
  /** The sound of a foot on the ball here. */
  private tap: PigSound = "tapSand";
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
  /** The ball's own size (its mesh scale), and the squash a strike gives it (0 → none). */
  private ballSize = 1;
  private squash = 0;
  /** A strike's feel: the play held a few frames (s), the camera's jolt (m), the burst at the boot. */
  private hitStop = 0;
  private shake = 0;
  private readonly impact: THREE.Mesh;
  /** Where the shot would go: a ring in their goal mouth while our man has it within shooting range. */
  private readonly goalAim: THREE.Mesh;
  /** This match's task (not with a friend, not the demo): what, its count so far, done. */
  private task: MatchTask | null = null;
  private taskN = 0;
  private taskDone = false;
  /** For the tasks: where our last shot was struck from (m from their line), the man whose combo it was. */
  private shotFrom = 0;
  private comboBy = -1;
  private impactT = 1;
  private readonly ballShadow: THREE.Mesh;
  /** The wave's water over the pitch (the beach). */
  private water: THREE.Mesh | null = null;
  /** Each man's model size and whether he is the old cartoon pig (a big head): for the hats. */
  private readonly sizeOf: number[] = Array.from({ length: PEOPLE }, () => 1);
  /** Each player's baked clips (a breed on its own skeleton has its own): where his hands and head are. */
  private readonly bakedOf: Baked[] = [];
  private readonly cartoonOf: boolean[] = Array.from({ length: PEOPLE }, () => false);
  /** New Year hats on our side (`wearHats`), by man (null: none). */
  private hats: (THREE.Group | null)[] = [];
  private readonly baked: Baked;
  private headBone = -1;
  /** The keeper's palms (left, right), the ball held between them. */
  private get handBones() {
    return (this.hands ??= [this.baked.bones.findIndex((n) => /LeftHand$/.test(n)), this.baked.bones.findIndex((n) => /RightHand$/.test(n))]);
  }
  private hands: number[] | undefined;
  private readonly handL = new THREE.Vector3();
  private readonly handR = new THREE.Vector3();
  private readonly handTurn = new THREE.Euler();
  private readonly hatAt = new THREE.Vector3();
  private foam: THREE.Mesh | null = null;
  /** «Холодильник»: falls on their keeper and lies on him (shown while `s.fridge`). */
  private fridge: THREE.Object3D | null = null;
  /** The splat where the keeper was, under the fridge. */
  private splat: THREE.Mesh | null = null;
  /** «Цепь»: links from the ninja's hand to a bronze weight (shown while `s.chain` flies or pulls). */
  private readonly chain: THREE.Mesh;
  private readonly weight: THREE.Mesh;
  /** «Пук»: a few green puffs per cloud (a pool, one group a cloud). */
  private readonly clouds: THREE.Group[] = [];
  /** The batter's bat (one, shown in the hands of whoever swings it now). */
  private readonly bats: THREE.Mesh[] = [];
  private readonly batAxis = new THREE.Vector3();
  private readonly batUp = new THREE.Vector3(0, 1, 0);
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
  /** His velocity smoothed, and the lean it gives him: into a turn (roll), forward as he speeds
   * up, back as he brakes (pitch) — radians, from the feet. */
  private readonly lvx = new Float32Array(PEOPLE);
  private readonly lvz = new Float32Array(PEOPLE);
  private readonly roll = new Float32Array(PEOPLE);
  private readonly pitch = new Float32Array(PEOPLE);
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
    this.s = createMatch({ ...setup, versus: !!duel, snow: arena === "snow", beach: arena === "beach", ground: arena === "stadium" ? "grass" : arena === "snow" ? "snow" : "sand", breeds: Array.from({ length: PEOPLE }, (_, i) => BREED_CODE[breedOf(i)]) }, !demo);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    this.renderer.setPixelRatio(this.dpr);

    // Our side not all piglets: people in the stands.
    this.tap = arena === "stadium" ? "tapGrass" : arena === "snow" ? "tapSnow" : "tapSand";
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
      const squad = makeSquad(model.near, model.far, people?.baked ?? assets.baked, people?.map ?? assets.map, people?.hairMap ?? assets.hairMap, looks(breed, setup.seed, !!people?.hq), breed, !people, people?.scale ?? 1);
      this.squads.push(squad);
      for (let i = 0; i < PEOPLE; i++) if (breedOf(i) === breed) { this.squadOf[i] = squad; this.sizeOf[i] = people?.scale ?? 1; this.cartoonOf[i] = !people; this.bakedOf[i] = people?.baked ?? assets.baked; }
      this.scene.add(squad.group);
    }
    setOinks(Array.from({ length: PEOPLE }, (_, i) => breedOf(i)).includes("pigs"));
    this.anim = new Anim(assets.baked, assets.moves, assets.paces, PEOPLE);
    this.baked = assets.baked;

    const geo = ballGeometry();
    geo.computeBoundingSphere();
    this.ball = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.ballSize = (BALL_R * BALL_SHOWN) / geo.boundingSphere!.radius;
    this.ball.scale.setScalar(this.ballSize);
    this.scene.add(this.ball);
    // The burst where boot (head) meets ball: a white ring flung out and fading, turned to the camera.
    this.impact = new THREE.Mesh(new THREE.RingGeometry(0.55, 1, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    this.impact.visible = false;
    this.scene.add(this.impact);
    // A target: a ring and a dot, turned to the camera (seen from the side, a flat ring would be a line).
    const aimMat = new THREE.MeshBasicMaterial({ color: "#ffe14d", transparent: true, opacity: 0.9, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
    this.goalAim = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.5, 32), aimMat);
    this.goalAim.add(new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), aimMat));
    this.goalAim.visible = false;
    this.goalAim.renderOrder = 5;
    this.scene.add(this.goalAim);
    if (!demo && !duel) this.task = TASKS[Math.floor(Math.random() * TASKS.length)];
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * BALL_SHOWN, 18), new THREE.MeshBasicMaterial({ color: "#1d3a12", transparent: true, opacity: 0.4, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
    // The traps of the ground: ice patches (the snow), the wave's water (the beach).
    for (let k = 0; k < this.s.ice.length; k += 3) {
      // A plane a touch wider than the patch: the painted ice has a ragged rim inside it.
      const d = this.s.ice[k + 2] * 2.15;
      const ice = new THREE.Mesh(new THREE.PlaneGeometry(d, d), new THREE.MeshStandardMaterial({ map: iceTexture(k), roughness: 0.12, metalness: 0.05, transparent: true, depthWrite: false }));
      ice.rotation.x = -Math.PI / 2;
      ice.rotation.z = k;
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
    // The chain: thin steel links (a striped texture repeated along it), a small iron weight at the end.
    const links = document.createElement("canvas");
    links.width = 8; links.height = 32;
    const lc = links.getContext("2d");
    if (lc) { lc.fillStyle = "#3a3f46"; lc.fillRect(0, 0, 8, 32); lc.fillStyle = "#b9c0c8"; lc.fillRect(0, 2, 8, 12); lc.fillStyle = "#7d858e"; lc.fillRect(0, 18, 8, 12); }
    const linkMap = new THREE.CanvasTexture(links);
    linkMap.wrapT = THREE.RepeatWrapping;
    this.chain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: linkMap, metalness: 0.75, roughness: 0.35 }));
    this.chain.visible = false;
    this.weight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshStandardMaterial({ color: "#4a4d52", metalness: 0.85, roughness: 0.4 }));
    this.weight.visible = false;
    this.scene.add(this.chain, this.weight);
    // The gas: eight clouds at most, each six soft green puffs about its middle.
    const puffGeo = new THREE.SphereGeometry(1, 12, 8);
    for (let k = 0; k < 8; k++) {
      const g = new THREE.Group();
      for (let q = 0; q < 6; q++) {
        const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: q % 2 ? "#9bd35a" : "#c3e07a", transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
        const a = (q / 6) * Math.PI * 2 + k;
        m.position.set(Math.cos(a) * 0.45, 0.35 + (q % 3) * 0.22, Math.sin(a) * 0.45);
        m.userData.size = 0.55 + ((q * 37 + k * 11) % 10) / 25;
        g.add(m);
      }
      g.visible = false;
      this.clouds.push(g);
      this.scene.add(g);
    }
    // A wooden bat, 0.95 m (a real one's proportions): a thin grip with a knob, tapering out to the barrel (+y along it).
    const batGeo = new THREE.LatheGeometry([[0, -0.03], [0.026, -0.03], [0.026, -0.012], [0.016, 0], [0.017, 0.34], [0.032, 0.63], [0.04, 0.88], [0.037, 0.93], [0, 0.95]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
    const batMat = new THREE.MeshStandardMaterial({ color: "#c98d4b", roughness: 0.55 });
    for (let k = 0; k < SIDE * 2; k++) {
      const m = new THREE.Mesh(batGeo, batMat);
      m.visible = false;
      this.bats.push(m);
      this.scene.add(m);
    }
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

  /** The clouds: puffed out quick, drifting up and thinning till they're gone. */
  private placeGas() {
    const gas = this.s.gas ?? [];
    for (let k = 0; k < this.clouds.length; k++) {
      const c = this.clouds[k], g = gas[k];
      c.visible = !!g;
      if (!g) continue;
      const r = gasRadius(g.t, g.big), fade = 1 - g.t / GAS_LEN;
      c.position.set(g.x, g.t * 0.004, g.z);
      c.rotation.y = g.t * 0.01;
      for (const m of c.children as THREE.Mesh[]) {
        // The puffs grow with the cloud and the cloud spreads with it: a big one's puffs only as big
        // as a little one's (or it would grow twice over).
        m.scale.setScalar((g.big ? r / GAS_BIG : r) * 0.55 * (m.userData.size as number));
        (m.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.min(1, g.t / 8) * fade;
      }
      c.scale.set(r / 1.2, 1, r / 1.2);
    }
  }

  /** The batter's bat while he swings: in both hands, the grip at the lower one, on along the line
   * from it through the upper one (both hands are on the handle all through the swing). */
  private placeBats(alpha: number) {
    const s = this.s;
    for (let k = 0; k < this.bats.length; k++) {
      const m = this.bats[k], p = s.players[k];
      const on = !!p && p.act === Act.Punch && batter(s, p) && this.handBones[0] >= 0 && this.handBones[1] >= 0;
      m.visible = on;
      if (!on) continue;
      const turn = this.handTurn.set(this.pitch[k], this.yaw[k], this.roll[k], "YXZ"), size = this.sizeOf[k];
      const l = jointAt(this.bakedOf[k] ?? this.baked, this.anim.pose[k], this.handBones[0], this.handL).multiplyScalar(size).applyEuler(turn);
      const r = jointAt(this.bakedOf[k] ?? this.baked, this.anim.pose[k], this.handBones[1], this.handR).multiplyScalar(size).applyEuler(turn);
      const ax = this.batAxis.subVectors(r, l);
      if (ax.lengthSq() < 1e-4) ax.set(p.hx, 0.3, p.hz);
      ax.normalize();
      const x = this.px[k] + (p.x - this.px[k]) * alpha, z = this.pz[k] + (p.z - this.pz[k]) * alpha;
      m.position.set(x + l.x - ax.x * 0.04 * size, l.y - ax.y * 0.04 * size, z + l.z - ax.z * 0.04 * size);
      m.quaternion.setFromUnitVectors(this.batUp, ax);
      m.scale.setScalar(size);
    }
  }

  /** «Цепь»: out from the ninja's hand to the man, then taut while it pulls him in. */
  /** The aim: the corner our man's shot would go for — the stick held up or down picks it, else the
   * one their keeper is further from — shown while he has it within range of their goal. */
  private placeAim() {
    const s = this.s, b = s.ball, u = this.uid;
    const p = u >= 0 ? s.players[u] : null;
    const d = dirOf(this.me);
    const on = !!p && s.phase === Phase.Play && b.owner === u && !this.replay && Math.abs(d * HALF_L - p.x) < AIM_RANGE && (p.x - d * HALF_L) * d < 0;
    this.goalAim.visible = on;
    if (!on) return;
    const mx = this.stick.x, mz = -this.stick.y, sl = Math.hypot(mx, mz), uz = sl > 0.05 ? mz / Math.max(1, sl) : 0;
    const k = s.players.find((q) => q.gk && q.team !== this.me);
    const side = sl > 0.3 && Math.abs(uz) > 0.3 ? Math.sign(uz) : k && k.z > 0 ? -1 : 1;
    const pulse = 1 + Math.sin(performance.now() / 140) * 0.12;
    this.goalAim.position.set(d * (HALF_L + 0.05), 0.8, side * (GOAL_HALF - 0.6));
    this.goalAim.quaternion.copy(this.camera.quaternion);
    this.goalAim.scale.setScalar(pulse);
  }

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
    // About 8 links a metre.
    (m.material as THREE.MeshStandardMaterial).map!.repeat.set(1, Math.max(1, d * 8));
    this.weight.position.copy(end);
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
    const v = jointAt(this.bakedOf[i] ?? this.baked, this.anim.pose[i], this.headBone, this.hatAt).multiplyScalar(this.sizeOf[i]);
    // Over the crown: the head joint is at the neck end of the head. Turned and leant as he is.
    const up = (this.cartoonOf[i] ? 0.36 : 0.2) * this.sizeOf[i];
    const h = this.hats[i]!;
    h.rotation.set(this.pitch[i], this.yaw[i], this.roll[i], "YXZ");
    v.y += up;
    v.applyEuler(h.rotation);
    h.position.set(x + v.x, v.y, z + v.z);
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
    // Everything else on the scene (ball, rings, trail, clouds, bats, ice, chain, hats…): «Ещё раз»
    // builds a new renderer on the same canvas, so the GL context lives on and would keep it all.
    // A shared asset freed here is only uploaded again the next time it is drawn.
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    for (const g of geos) g.dispose();
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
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
      this.stadium.update(dt, this.camera);
      this.stepReplay(dt);
    } else if (!this.paused) {
      this.stadium.update(dt, this.camera);
      // A strike's hit-stop: the play holds a few frames (never online: the friend's clock runs on).
      if (this.hitStop > 0) this.hitStop -= dt;
      else this.acc += dt * this.slowmo();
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
    // Not in a friend's match: both phones must keep the same pace.
    if (this.duel) return 1;
    const f = this.s.fridge, c = this.s.chain;
    if (f && f.t < FRIDGE_FALL + FRIDGE_SLOW) return 0.3;
    // The chain: slow from the throw till he's pulled in (and the shout is heard).
    if (c && c.t < CHAIN_FLY + CHAIN_PULL + 10) return 0.35;
    // A shot about to cross the line (in, or saved on it): the moment drawn out.
    const g = this.s.ball;
    if (this.s.phase === Phase.Play && g.owner < 0 && g.held < 0 && Math.abs(g.x) > HALF_L - LINE_SLOW && Math.sign(g.vx) === Math.sign(g.x)
      && Math.abs(g.vx) > 8 && Math.abs(g.z) < GOAL_HALF + 0.5 && g.y < GOAL_H + 0.4) return 0.45;
    // «Ножницы»: from the flick up till the ball's a few metres off his boot.
    const b = this.s.ball;
    if (this.s.players.some((p) => p.breed === BREED_PENALDO && p.scissor > 0)) return 0.35;
    if (b.fire && b.kind === Kick.Bicycle && b.last >= 0) {
      const p = this.s.players[b.last];
      if (p.breed === BREED_PENALDO && Math.hypot(b.x - p.x, b.z - p.z) < 6) return 0.35;
    }
    return 1;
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
    // The dev stand: everything without end, to try it all (`?bat`: our side swings bats).
    if (UNLIMITED) {
      const m = this.me;
      s.fists[m] = Math.max(s.fists[m], 99); s.ammo[m] = Math.max(s.ammo[m], 99); s.snowballs[m] = Math.max(s.snowballs[m], 99);
      s.boots[m] = Math.max(s.boots[m], 99); s.farts[m] = Math.max(s.farts[m], 99);
      if (DEV_BAT) s.bats[m] = true;
    }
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
      if (SOLO) alone(s);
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

  /** A strike felt: a header or a hit with pace on it holds the play a few frames (hit-stop), jolts
   * the camera, squashes the ball and flings a ring off the contact; ours buzz the phone too. A pass
   * is only a nudge of all that. */
  private strike(e: Extract<MatchEvent, { t: "kick" }>) {
    const head = e.kind === Kick.Header || e.how === How.Fish;
    const big = e.kind === Kick.Shot || e.kind === Kick.Volley || e.kind === Kick.Bicycle || e.kind === Kick.Clear;
    const k = clamp(e.speed / 28, 0.2, 1) * (head ? 1.25 : big ? 1 : 0.45);
    if (!this.duel) this.hitStop = Math.max(this.hitStop, head || big ? 0.03 + 0.06 * k : 0.015);
    this.shake = Math.max(this.shake, 0.03 + 0.14 * k * (head || big ? 1 : 0.3));
    this.squash = Math.min(1, 0.5 + k * 0.6);
    const b = this.s.ball;
    this.impact.position.set(b.x, Math.max(b.y, BALL_R), b.z);
    this.impactT = 0;
    (this.impact.material as THREE.MeshBasicMaterial).color.set(head ? "#fff4c2" : "#ffffff");
    if (head) play("head", Math.min(1.2, 0.6 + k));
    if (this.s.players[e.p]?.team === this.me && e.p === this.uid) haptic(head || big ? "medium" : "light");
  }

  /** Counts towards this match's task; done: the super charged full, the fans up. */
  private taskHit(k: MatchTask["k"]) {
    const t = this.task;
    if (!t || this.taskDone || t.k !== k) return;
    this.taskN += 1;
    if (this.taskN < t.need) { this.hooks.onMessage(`${t.text}: ${this.taskN}/${t.need}`); return; }
    this.taskDone = true;
    this.s.power[this.me] = 1;
    this.stadium.cheer(this.me);
    haptic("heavy");
    this.hooks.onMessage("Задание выполнено! Супер заряжен ⚡", true);
    this.sendHud();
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
        if (s.players[e.p].team === this.me && (e.kind === Kick.Shot || e.kind === Kick.Volley || e.kind === Kick.Header)) {
          this.shotFrom = Math.abs(dirOf(this.me) * HALF_L - s.players[e.p].x);
          if (e.p !== this.comboBy) this.comboBy = -1;
        }
        this.strike(e);
        if (e.how === How.Heel) {
          if (s.players[e.p].team === this.me) this.feats.heel += 1;
          if (e.p === this.uid) this.hooks.onMessage("Пяткой!");
          this.comment(say.onHeel());
        } else if (e.how === How.Fish) this.hooks.onMessage("Рыбкой!");
        break;
      case "barge":
        play("boing", 0.8);
        if (s.players[e.p].team === this.me) { this.feats.barge += 1; this.hooks.onMessage(e.loose ? "Снёс плечом!" : "Плечом!"); this.taskHit("barge"); }
        else if (s.players[e.on].team === this.me && e.loose) this.hooks.onMessage("Тебя снесли плечом!");
        this.comment(say.onBarge());
        break;
      case "trap": if (e.high) this.anim.chest(e.p); else if (e.sway) this.anim.sway(e.p, e.sway); break;
      case "fridge":
        if (e.land) {
          play("hard", 1.4); haptic("heavy");
          this.hooks.onMessage(s.players[e.on].team === this.me ? "Наш вратарь под холодильником!" : "Ворота пустые — бей!", true);
          this.comment(say.onFridge());
        }
        break;
      case "chain": {
        const ours = s.players[e.p].team === this.me;
        if (!e.hook) { voice(comeHereUrl, 1.6); haptic("medium"); break; }
        play("hard", 1.1); haptic("heavy");
        if (e.gk) this.hooks.onMessage(ours ? "Ворота пустые — бей!" : "Нашего вратаря утащили!", true);
        else this.hooks.onMessage(ours ? "Попался! Мяч наш" : "Тебя тянут цепью!", true);
        this.comment(say.onChain());
        break;
      }
      case "touch":
        this.anim.touch(e.p, s.players[e.p], e);
        play(this.tap, e.drag ? 0.85 : 1);
        break;
      case "super":
        play(e.breed === BREED_WOLF ? "zigzag" : "hard", 1); haptic("medium");
        this.hooks.onMessage(e.breed === BREED_PIG ? "ТАРАН!" : e.breed === BREED_MAN ? "СУХОЙ ЛИСТ!" : e.breed === BREED_SHARK ? "ТОРПЕДА!" : e.breed === BREED_BEE ? "ЖАЛО!" : e.breed === BREED_GIRL ? "БАНАН!" : e.breed === BREED_PENALDO ? "НОЖНИЦЫ!" : e.breed === BREED_BLONDE ? "МОЛНИЯ!" : e.breed === BREED_PARA ? "ДЕСАНТ!" : e.breed === BREED_BEAR ? "ХОЛОДИЛЬНИК!" : e.breed === BREED_NINJA ? "ЦЕПЬ!" : e.breed === BREED_HIPPO ? "ПУК!" : "ЗИГЗАГ!", true);
        break;
      case "feint":
        if (e.rainbow) {
          if (s.players[e.p].team === this.me) this.feats.rainbow += 1;
          this.hooks.onMessage("Радуга!", e.p === this.uid);
          this.comment(say.onRainbow());
        } else if (e.p === this.uid && e.beat > 0) this.hooks.onMessage("Финт!");
        break;
      case "tackle":
        if (e.won) { play("boing", 0.6); if (s.players[e.p].team === this.me) this.taskHit("tackle"); }
        break;
      case "save":
        play("save");
        this.stadium.ooh(s.players[e.p].team === 0 ? 1 : 0);
        if (s.players[e.p].team !== this.me) this.hooks.onMessage(e.caught ? "Вратарь ловит" : "Сейв!");
        if (!e.caught) this.comment(say.onSave());
        break;
      case "post":
        play("post"); this.hooks.onMessage("Штанга!"); this.comment(say.onPost());
        if (s.ball.lastTeam >= 0) this.stadium.ooh(s.ball.lastTeam as 0 | 1);
        this.shake = Math.max(this.shake, 0.18);
        break;
      case "combo":
        if (s.players[e.p].team === this.me) {
          this.comboBy = e.p;
          this.hooks.onMessage(e.k === "feint" ? "Финт и удар! +⚡" : "В одно касание! +⚡");
        }
        break;
      case "board": this.stadium.boardHit(e.x, e.z, e.speed); if (e.speed > 6) play("boing", Math.min(1, e.speed / 18)); break;
      case "net": this.stadium.netHit(e.end, e.y, e.z, e.speed); play("net"); break;
      case "goal": {
        const ours = e.team === this.me;
        play(ours ? "goal" : "conceded");
        this.stadium.cheer(e.team);
        if (ours) haptic("heavy");
        const how = e.how === How.Fish ? " Рыбкой!" : e.kind === Kick.Header ? " Головой!" : e.kind === Kick.Bicycle ? " Через себя!" : e.kind === Kick.Volley ? " С лёта!" : "";
        this.hooks.onMessage((e.golden ? "Золотой гол!" : "ГОЛ!") + how, true, true);
        this.shake = Math.max(this.shake, 0.4);
        if (ours) {
          if (e.kind === Kick.Header || e.how === How.Fish) this.taskHit("head");
          if (this.shotFrom >= 12 && !e.sup) this.taskHit("far");
          if (this.comboBy >= 0 && this.comboBy === e.p) this.taskHit("combo");
          if (e.sup) this.taskHit("super");
        }
        this.comboBy = -1; this.shotFrom = 0;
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
        if (e.bat) this.hooks.onMessage(s.players[e.p].team === this.me ? "Битой по ногам! Лежит!" : "Битой прилетело!", true);
        else if (e.boot) this.hooks.onMessage(s.players[e.p].team === this.me ? "Удар с ноги! Лежит!" : "С ноги прилетело!", true);
        else this.hooks.onMessage(s.players[e.p].team === this.me ? "Бац! В звёздочки" : "Тебе прилетело!", true);
        break;
      case "fart":
        if (e.big) {
          // The hippo's super: loud, the ground shakes; «ПУК!» is said by the super's own event.
          play("fart", 1.6); haptic("heavy");
          this.shake = Math.max(this.shake, 0.25);
          this.comment(say.onGas());
          break;
        }
        play("fart");
        if (s.players[e.p].team === this.me) { this.flash = { slot: "fart", at: performance.now() }; if (e.p === this.uid) this.hooks.onMessage("Газовая атака!"); }
        break;
      case "gassed":
        play("cough");
        if (s.players[e.on].team === this.me) haptic("light");
        this.hooks.onMessage(s.players[e.on].team === this.me ? "Задыхаемся!" : "Попал в облако!");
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

  /** A runner leans: into a turn as far as it pulls him round, forward speeding up (and a little
   * at pace), back braking. Only on his own legs — a kick, a slide or a fall has its own body. */
  private lean(i: number, p: Player, dt: number) {
    if (dt <= 0) return;
    const ax = (p.vx - this.lvx[i]) * damp(12, dt), az = (p.vz - this.lvz[i]) * damp(12, dt);
    this.lvx[i] += ax; this.lvz[i] += az;
    const free = p.act === Act.None;
    // His acceleration (m/s²) along his facing and to his left.
    const fx = Math.sin(this.yaw[i]), fz = Math.cos(this.yaw[i]);
    const gx = ax / dt, gz = az / dt;
    const ahead = gx * fx + gz * fz, left = gx * fz - gz * fx;
    const v = Math.sqrt(this.lvx[i] * this.lvx[i] + this.lvz[i] * this.lvz[i]);
    const wantRoll = free ? -clampN(left * LEAN_TURN, LEAN_ROLL_MAX) : 0;
    const wantPitch = free ? clampN(ahead * LEAN_GO + v * LEAN_PACE, ahead > 0 ? LEAN_FWD_MAX : LEAN_BACK_MAX) : 0;
    this.roll[i] += (wantRoll - this.roll[i]) * damp(8, dt);
    this.pitch[i] += (wantPitch - this.pitch[i]) * damp(8, dt);
  }

  private draw(alpha: number, dt: number) {
    const s = this.s;
    this.updateCamera(dt);
    for (let i = 0; i < PEOPLE; i++) {
      const p = s.players[i];
      const x = this.px[i] + (p.x - this.px[i]) * alpha, z = this.pz[i] + (p.z - this.pz[i]) * alpha;
      // Turned smoothly and no faster than a man turns: no twitching on the spot. Into a kick, a
      // tackle or a slide he whips round, so he faces the ball on the contact.
      const quick = p.act === Act.Kick || p.act === Act.Tackle || p.act === Act.Slide || p.act === Act.Punch;
      const turn = shortest(this.yaw[i], Math.atan2(p.hx, p.hz)) * damp(quick ? 20 : 9, dt), most = (quick ? 18 : 10) * dt;
      this.yaw[i] += Math.max(-most, Math.min(most, turn));
      this.lean(i, p, dt);
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const flat = this.squashed(i);
      this.squadOf[i].set(i, x, flat ? -9 : 0, z, this.yaw[i], this.anim.pose[i], dx * dx + dz * dz < NEAR_LOD * NEAR_LOD, this.roll[i], this.pitch[i]);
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
    this.placeAim();
    this.stadium.wave(Math.abs(s.teams[0].goals - s.teams[1].goals) >= 3 ? (s.teams[0].goals > s.teams[1].goals ? 0 : 1) : -1);
    this.placeBats(alpha);
    this.placeGas();
    for (const q of this.squads) q.commit();
    const b = s.ball;
    let bx = this.pb.x + (b.x - this.pb.x) * alpha, by = this.pb.y + (b.y - this.pb.y) * alpha, bz = this.pb.z + (b.z - this.pb.z) * alpha;
    // In the keeper's hands: between his palms, wherever the clip has them (held, wound up, thrown).
    if (b.held >= 0 && this.handBones[0] >= 0 && this.handBones[1] >= 0) {
      const k = b.held, p = s.players[k];
      const l = jointAt(this.bakedOf[k] ?? this.baked, this.anim.pose[k], this.handBones[0], this.handL);
      const r = jointAt(this.bakedOf[k] ?? this.baked, this.anim.pose[k], this.handBones[1], this.handR);
      const v = l.add(r).multiplyScalar(this.sizeOf[k] / 2);
      v.applyEuler(this.handTurn.set(this.pitch[k], this.yaw[k], this.roll[k], "YXZ"));
      bx = this.px[k] + (p.x - this.px[k]) * alpha + v.x; by = v.y; bz = this.pz[k] + (p.z - this.pz[k]) * alpha + v.z;
    }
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
    // Struck: flattened against the boot for a blink, then round again with a little wobble.
    if (this.squash > 0) {
      const k = this.squash, w = 1 + Math.sin((1 - k) * Math.PI * 3) * 0.18 * k;
      this.ball.scale.set(this.ballSize * w, this.ballSize / w, this.ballSize * w);
      this.squash = Math.max(0, k - 0.12);
    } else this.ball.scale.setScalar(this.ballSize);
    if (this.impactT < 1) {
      this.impactT = Math.min(1, this.impactT + 0.09);
      const m = this.impact, t = this.impactT;
      m.visible = t < 1;
      m.scale.setScalar(0.25 + t * 0.75);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t) * (1 - t);
      m.quaternion.copy(this.camera.quaternion);
    }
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
    // A strike's jolt, dying away in a blink.
    if (this.shake > 0.002) {
      const t = performance.now() * 0.06;
      this.camera.position.x += Math.sin(t * 1.7) * this.shake;
      this.camera.position.y += Math.cos(t * 2.3) * this.shake * 0.7;
      this.shake *= Math.exp(-dt * 14);
    } else this.shake = 0;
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
      task: this.task ? { text: this.task.text, done: this.taskDone } : null,
      chain: this.uid >= 0 && s.players[this.uid]?.breed === BREED_NINJA,
      gas: this.uid >= 0 && s.players[this.uid]?.breed === BREED_HIPPO,
      bat: this.uid >= 0 && !!s.players[this.uid] && batter(s, s.players[this.uid]),
      keeper: b.held >= 0 && s.players[b.held].team === this.me && this.uid >= 0,
      flash: this.flash && performance.now() - this.flash.at < 420 ? this.flash.slot : null,
      fists: s.fists[this.me],
      ammo: s.ammo[this.me],
      snowballs: s.snowballs[this.me],
      boots: s.boots[this.me],
      farts: s.farts[this.me],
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

