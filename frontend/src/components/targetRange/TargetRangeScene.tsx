import { Html } from "@react-three/drei";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, createContext, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";

import type { RangeHit, RangeShot, RangeTarget } from "@/api/targetRange";
import { ballGeometry } from "@/components/freeKick3d/textures";
import { playFreeKickSfx } from "@/lib/freeKick3d/sfx";

import { playCluck } from "./sfx";

/** «Мимолёт»: the yard. The house and the targets are the owner's drawings
 * standing in 3D (the ball, the goal and the net are real 3D); the physics and
 * the hits come from the server (target_range_engine) — this only plays the
 * sampled path back and makes the hits look juicy. */

export const BALL_R = 0.11;
export const BALL_Z = 14;
const GOAL_Z = -5;
const BACK_Z = -9;
const GOAL_HW = 3.66;
const GOAL_H = 2.44;
const SAMPLE_HZ = 60;

/** The run's clock (seconds): `base` + time since `at` (null = paused). */
export type RunClock = { base: number; at: number | null };
export function clockNow(c: RunClock, now = performance.now()): number {
  return c.base + (c.at === null ? 0 : (now - c.at) / 1000);
}

/** Where a moving target is on the run clock (x, z). */
export function targetPos(t: RangeTarget, clock: number): [number, number] {
  if (t.ax) {
    const a = (2 * Math.PI * clock) / (t.period ?? 1) + (t.phase ?? 0);
    return [t.x + t.ax * Math.sin(a), t.z + (t.az ?? 0) * Math.sin(2 * a)];
  }
  return [targetX(t, clock), t.z];
}

export function targetX(t: RangeTarget, clock: number): number {
  return t.amp ? t.x + t.amp * Math.sin((2 * Math.PI * clock) / (t.period ?? 1) + (t.phase ?? 0)) : t.x;
}

function binOpen(t: RangeTarget, clock: number): number {
  const s = Math.sin((2 * Math.PI * clock) / (t.period ?? 1) + (t.phase ?? 0));
  return THREE.MathUtils.clamp((s + 0.1) / 0.25, 0, 1);
}

export type LiveRangeShot = { id: number; data: RangeShot };

type Props = {
  targets: RangeTarget[];
  /** Ids knocked out before this scene showed them (a resumed state). */
  initiallyDown: string[];
  windowRect: { x0: number; x1: number; y0: number; y1: number };
  clockRef: MutableRefObject<RunClock>;
  shot: LiveRangeShot | null;
  droneActive: boolean;
  onShotDone: (id: number) => void;
};

type Fx = {
  down: Map<string, number>;
  /** Last time a repeatable target (gong) was struck. */
  struck: Map<string, number>;
  bursts: { x: number; y: number; z: number; color: string; at: number; n: number; spread: number }[];
  ballHidden: boolean;
  /** Knocked-flying targets (the chicken): the flight path from its hit time. */
  flights: Map<string, { at: number; path: [number, number, number][] }>;
};

type Label = { key: number; x: number; y: number; z: number; text: string; good: boolean };

export default function TargetRangeScene(props: Props) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ position: [0, 3.4, 19.4], fov: 70, near: 0.1, far: 200 }}
      style={{ position: "absolute", inset: 0 }}
    >
      <Suspense fallback={null}>
        <World {...props} />
      </Suspense>
    </Canvas>
  );
}

function CameraRig() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    // Keep the gallery's width in view on a tall phone: ~19° to each side.
    const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(19)) / aspect);
    cam.fov = Math.max(50, Math.min(90, THREE.MathUtils.radToDeg(2 * halfH)));
    cam.position.set(0, 3.4, 19.4);
    cam.lookAt(0, 1.0, 0);
    cam.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

function World({ targets, initiallyDown, windowRect, clockRef, shot, droneActive, onShotDone }: Props) {
  const fx = useRef<Fx>({ down: new Map(initiallyDown.map((id) => [id, -1e6])), struck: new Map(), bursts: [], ballHidden: false, flights: new Map() });
  const [labels, setLabels] = useState<Label[]>([]);
  const [windowBroken, setWindowBroken] = useState(initiallyDown.includes("window"));
  const labelKey = useRef(0);
  const byId = useMemo(() => new Map(targets.map((t) => [t.id, t])), [targets]);

  const addLabel = (x: number, y: number, z: number, text: string, good: boolean) => {
    const key = ++labelKey.current;
    // Keep it off the screen edges (the yard's sides are ±5 m).
    x = THREE.MathUtils.clamp(x, -3.2, 3.2);
    setLabels((ls) => [...ls.slice(-5), { key, x, y, z, text, good }]);
    window.setTimeout(() => setLabels((ls) => ls.filter((l) => l.key !== key)), 1300);
  };

  // Playback of the live shot.
  const play = useRef<{ id: number; start: number; next: number; done: boolean; endAt: number | null } | null>(null);
  useEffect(() => {
    if (!shot) {
      play.current = null;
      fx.current.ballHidden = false;
      return;
    }
    play.current = { id: shot.id, start: performance.now(), next: 0, done: false, endAt: null };
    playFreeKickSfx("kick");
  }, [shot]);

  const ballRef = useRef<THREE.Mesh>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const ballGeo = useMemo(() => ballGeometry("#f4f4f6", "#121216"), []);

  const art = useArt();

  const triggerHit = (hit: RangeHit, at: number, ballPos: THREE.Vector3) => {
    const f = fx.current;
    const t = byId.get(hit.id);
    const clock = clockNow(clockRef.current, at);
    const [tx, tz] = t ? targetPos(t, clock) : [ballPos.x, ballPos.z];
    const ty = t ? t.y + (t.h ? t.h * 0.6 : 0) : ballPos.y;
    const pts = hit.points ?? 0;
    switch (hit.kind) {
      case "crossbar":
        playFreeKickSfx("post");
        addLabel(ballPos.x, GOAL_H + 0.5, GOAL_Z, `Дзынь! +${pts}`, true);
        if (hit.scared) f.down.set("pigeon", at);
        f.bursts.push({ x: ballPos.x, y: GOAL_H, z: GOAL_Z, color: "#ffffff", at, n: 10, spread: 1.2 });
        return;
      case "post":
        playFreeKickSfx("post");
        addLabel(ballPos.x, ballPos.y + 0.6, GOAL_Z, `Штанга! +${pts}`, true);
        f.bursts.push({ x: ballPos.x, y: ballPos.y, z: GOAL_Z, color: "#ffffff", at, n: 8, spread: 1 });
        return;
      case "corner":
        playFreeKickSfx("post");
        addLabel(ballPos.x, GOAL_H + 0.5, GOAL_Z, `В крестовину! +${pts}`, true);
        if (hit.scared) f.down.set("pigeon", at);
        f.bursts.push({ x: ballPos.x, y: GOAL_H, z: GOAL_Z, color: "#ffe066", at, n: 16, spread: 1.6 });
        return;
      case "bin_lid":
        playFreeKickSfx("wall");
        addLabel(tx, 1.6, tz, "Клац! Закрыто", false);
        return;
      case "window":
        playFreeKickSfx("laugh");
        setWindowBroken(true);
        f.bursts.push({ x: ballPos.x, y: ballPos.y, z: BACK_Z + 0.1, color: "#bfe6ff", at, n: 26, spread: 2.2 });
        addLabel(ballPos.x, ballPos.y + 0.8, BACK_Z, `Ну опять!! ${pts}`, false);
        return;
    }
    if (!t) return;
    if (t.kind === "gong") {
      f.struck.set(t.id, at);
      playFreeKickSfx("post");
      addLabel(tx, t.y + 1, tz, `БОНГ! +${pts}`, true);
      return;
    }
    f.down.set(t.id, at);
    hit.falls?.forEach((id, i) => f.down.set(id, at + (i + 1) * 110));
    const burst = (color: string, n = 18, spread = 1.6) => f.bursts.push({ x: tx, y: ty, z: tz, color, at, n, spread });
    switch (t.kind) {
      case "melon":
        playFreeKickSfx("wall");
        burst("#e8344a", 26, 2.4);
        burst("#2f8f3a", 10, 1.8);
        addLabel(tx, t.y + 0.8, tz, `Шмяк! +${pts}`, true);
        break;
      case "coffee":
        playFreeKickSfx("wall");
        burst("#6b3b1f", 20, 1.6);
        addLabel(tx, 1.6, tz, `Кофе тренера! +${pts}`, true);
        break;
      case "dummy":
        playFreeKickSfx("wall");
        addLabel(tx, 2.2, tz, `Стенка легла! +${pts}`, true);
        break;
      case "pin":
        playFreeKickSfx("wall");
        addLabel(tx, 1, tz, hit.strike ? `СТРАЙК! +${pts}` : `+${pts}`, true);
        break;
      case "bin":
        f.ballHidden = true;
        playFreeKickSfx("roar");
        burst("#8fd14f", 14, 1.2);
        addLabel(tx, 2, tz, `В бак! +${pts}`, true);
        break;
      case "bus":
        f.ballHidden = true;
        playFreeKickSfx("roar");
        addLabel(tx, 3.2, tz, `Запарковал автобус! +${pts}`, true);
        break;
      case "spidercam":
      case "drone":
        playFreeKickSfx("roar");
        burst("#444a52", 16, 1.6);
        addLabel(tx, t.y + 0.8, tz, `Сбит! +${pts}`, true);
        break;
      case "mascot":
        playFreeKickSfx("groan");
        addLabel(tx, 2.6, tz, `Талисман в нокауте! +${pts}`, true);
        break;
      case "duck":
        playFreeKickSfx("roar");
        burst("#ffd23f", 30, 2.2);
        addLabel(tx, 1.4, tz, `ЗОЛОТАЯ УТКА! +${pts}`, true);
        break;
      case "rubber_duck":
        playFreeKickSfx("post");
        burst("#6fc6ff", 22, 1.8);
        addLabel(tx, 1.1, tz, `Пи-и-ик! +${pts}`, true);
        break;
      case "chicken": {
        playCluck();
        burst("#ffffff", 26, 1.6);
        if (hit.flight) f.flights.set(t.id, { at, path: hit.flight });
        const land = hit.flight?.[hit.flight.length - 1];
        const flyMs = ((hit.flight?.length ?? 1) / SAMPLE_HZ) * 1000;
        window.setTimeout(
          () => addLabel(land?.[0] ?? tx, 1.4, land?.[2] ?? tz, `Ко-ко! ${hit.distance ?? 0} м · +${pts}`, true),
          flyMs,
        );
        break;
      }
      case "fence_bottle":
        playFreeKickSfx("post");
        burst("#7fd18b", 12, 1.2);
        addLabel(tx, t.y + 0.7, tz, `Дзынь с забора! +${pts}`, true);
        break;
      case "spider":
        playFreeKickSfx("roar");
        burst("#f2f2f2", 22, 1.4);
        addLabel(tx, t.y + 1.6, tz, `Паук с паутиной! +${pts}`, true);
        break;
      case "roof_pigeon":
        playFreeKickSfx("roar");
        burst("#d9d9de", 18, 1.6);
        addLabel(tx, t.y + 0.7, tz, `Голубь с крыши! +${pts}`, true);
        break;
      case "cat":
        playFreeKickSfx("laugh");
        addLabel(tx, t.y + 0.8, tz, `Мяу!! ${pts}, комбо сгорело`, false);
        break;
      case "pigeon":
        playFreeKickSfx("laugh");
        burst("#d9d9de", 14, 1.2);
        addLabel(tx, t.y + 0.6, tz, "Голубь цел, удар — мимо", false);
        break;
    }
  };

  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const now = performance.now();
    const p = play.current;
    const ball = ballRef.current;
    if (!ball) return;
    if (!p || !shot) {
      ball.visible = true;
      ball.position.set(0, BALL_R, BALL_Z);
    } else {
      const path = shot.data.path;
      const t = (now - p.start) / 1000;
      const f = Math.min(t * SAMPLE_HZ, path.length - 1);
      const i = Math.floor(f);
      const k = f - i;
      const a = path[i];
      const b = path[Math.min(i + 1, path.length - 1)];
      tmp.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
      ball.position.copy(tmp);
      ball.rotation.x -= 0.25;
      ball.visible = !fx.current.ballHidden;
      const hits = shot.data.hits;
      while (p.next < hits.length && hits[p.next].t <= t) {
        triggerHit(hits[p.next], now, tmp.clone());
        p.next += 1;
      }
      const last = Math.max((path.length - 1) / SAMPLE_HZ, hits.length ? hits[hits.length - 1].t : 0);
      if (!p.done && t >= last) {
        if (p.endAt === null) {
          p.endAt = now;
          if (shot.data.end === "net") playFreeKickSfx("net");
        }
        if (now - p.endAt > 650) {
          p.done = true;
          onShotDone(p.id);
        }
      }
    }
    const sh = shadowRef.current;
    if (sh) {
      sh.position.set(ball.position.x, 0.012, ball.position.z);
      const s = 1 + ball.position.y * 0.35;
      sh.scale.set(s, s, s);
      (sh.material as THREE.MeshBasicMaterial).opacity = ball.visible ? Math.max(0.08, 0.4 - ball.position.y * 0.06) : 0;
    }
  });

  return (
    <>
      <CameraRig />
      {/* The painted sky's top colour, above the picture. */}
      <color attach="background" args={["#2195fc"]} />
      <hemisphereLight args={["#e9f5ff", "#4f7a3a", 0.9]} />
      <directionalLight position={[6, 12, 10]} intensity={1.6} />
      <ArtCtx.Provider value={art}>
      <Yard windowRect={windowRect} windowBroken={windowBroken} />
      {targets.map((t) =>
        t.kind === "drone" && !droneActive && !fx.current.down.has(t.id) ? null : (
          <TargetModel key={t.id} target={t} fx={fx} clockRef={clockRef} />
        ),
      )}
      </ArtCtx.Provider>
      <Bursts fx={fx} />
      <mesh ref={ballRef} geometry={ballGeo} position={[0, BALL_R, BALL_Z]}>
        <meshStandardMaterial vertexColors roughness={0.45} />
      </mesh>
      <mesh ref={shadowRef} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.13, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      {labels.map((l) => (
        <FloatingLabel key={l.key} label={l} />
      ))}
    </>
  );
}

function FloatingLabel({ label }: { label: Label }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef(performance.now());
  useFrame(() => {
    if (ref.current) ref.current.position.y = label.y + ((performance.now() - born.current) / 1000) * 0.9;
  });
  return (
    <group ref={ref} position={[label.x, label.y, label.z]}>
      <Html center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div
          className={`whitespace-nowrap rounded-full px-2.5 py-1 font-display text-sm font-bold shadow-lg ${
            label.good ? "bg-accent-lime text-black" : "bg-red-500 text-white"
          }`}
        >
          {label.text}
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------- art */

/** The owner's drawings (public/target-range, cut out of the PNGs): width / height of each. */
const ART = {
  yard: 2,
  chicken: 0.9082,
  chicken_fly: 1.0199,
  chicken_dazed: 0.9766,
  coffee: 0.9121,
  drone: 1.5299,
  duck_gold: 0.9766,
  wall_big: 0.5964,
  wall_face: 0.4349,
  wall_groin: 0.487,
  wall_bald: 0.6068,
  wall_bald_hit: 0.4948,
  wall_tall: 0.4193,
  wall_tall_hit: 0.5964,
  gong: 0.959,
  mascot: 0.8887,
  melon: 0.5098,
  pigeon: 1.1395,
  pigeon_fly: 1.1361,
  pin: 0.375,
  fence_bottle: 0.3939,
  spider: 1.4344,
  rubber_duck_pool: 1.3438,
  rubber_duck_toy: 0.9041,
  spidercam: 1.0364,
  window: 1,
  window_broken: 1,
  bus: 2.3326,
  bin_open: 0.6641,
  bin_shut: 0.6641,
  cat: 0.9323,
} as const;
type ArtName = keyof typeof ART;
type Art = Record<ArtName | "grass", THREE.Texture>;
const ART_NAMES = [...(Object.keys(ART) as ArtName[]), "grass" as const];
const ArtCtx = createContext<Art | null>(null);
const PLANE = new THREE.PlaneGeometry(1, 1);

function useArt(): Art {
  const texs = useLoader(
    THREE.TextureLoader,
    ART_NAMES.map((n) => `${import.meta.env.BASE_URL}target-range/${n}.webp`),
  );
  return useMemo(() => {
    const out = {} as Art;
    ART_NAMES.forEach((n, i) => {
      const t = texs[i];
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      out[n] = t;
    });
    // The lawn: a patch of the painted lawn in front of the house, a 6 m tile mirrored.
    const g = out.grass;
    g.wrapS = g.wrapT = THREE.MirroredRepeatWrapping;
    g.repeat.set(80 / 6, 60 / 6);
    g.needsUpdate = true;
    return out;
  }, [texs]);
}

/** A drawing standing in the yard, facing the player: by default its bottom
 * edge on `y`, `center` puts its middle there. `w` or `h` sizes it (metres). */
/** Centre height of the toy duck in its pool sprite, m. */
const DUCK_LIFT = 0.5;

function Sprite({
  art,
  w,
  h,
  x = 0,
  y = 0,
  z = 0,
  center = false,
  tag,
  visible = true,
}: {
  art: ArtName;
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  z?: number;
  center?: boolean;
  tag?: string;
  visible?: boolean;
}) {
  const tex = useContext(ArtCtx)![art];
  const height = h ?? (w ?? 1) / ART[art];
  const width = w ?? height * ART[art];
  return (
    <mesh
      name={tag}
      visible={visible}
      geometry={PLANE}
      position={[x, y + (center ? 0 : height / 2), z]}
      scale={[width, height, 1]}
    >
      <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

function show(root: THREE.Object3D, tag: string, on: boolean) {
  const o = root.getObjectByName(tag);
  if (o) o.visible = on;
}

/* ------------------------------------------------------------------ yard */

/** The painted yard: how tall the picture is in the yard and where the house
 * wall meets the lawn (a fraction of the picture, from the top). The wall is
 * the middle 46% of the picture, ±5.5 m, and 4.15 m up to the gutter, as the
 * server has it (BACK_HEIGHT). */
const YARD_H = 12;
const YARD_FOOT = 0.733;

function Yard({ windowRect, windowBroken }: { windowRect: Props["windowRect"]; windowBroken: boolean }) {
  const art = useContext(ArtCtx)!;
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 4]}>
        <planeGeometry args={[80, 60]} />
        <meshBasicMaterial map={art.grass} toneMapped={false} />
      </mesh>
      {/* The spot. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, BALL_Z]}>
        <circleGeometry args={[0.18, 20]} />
        <meshBasicMaterial color="#f5f5f5" />
      </mesh>
      <Goal />
      <mesh position={[0, YARD_H * (YARD_FOOT - 0.5), BACK_Z - 0.05]} scale={[YARD_H * ART.yard, YARD_H, 1]} geometry={PLANE}>
        <meshBasicMaterial map={art.yard} toneMapped={false} />
      </mesh>
      <NeighbourWindow rect={windowRect} broken={windowBroken} />
    </group>
  );
}

/** The net: a diamond mesh drawn once on a canvas, ~24 cm cells, thick strings so they survive mipmapping at distance. */
const NET_CELL = 0.24;
const NET_D = 1.6;
let netImage: HTMLCanvasElement | null = null;
function netTexture(w: number, h: number): THREE.Texture {
  if (!netImage) {
    netImage = document.createElement("canvas");
    netImage.width = netImage.height = 64;
    const g = netImage.getContext("2d")!;
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(64, 64);
    g.moveTo(64, 0);
    g.lineTo(0, 64);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(netImage);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(w / NET_CELL, h / NET_CELL);
  t.anisotropy = 8;
  return t;
}

function NetPanel({ w, h, ...rest }: { w: number; h: number; position: [number, number, number]; rotation?: [number, number, number] }) {
  const tex = useMemo(() => netTexture(w, h), [w, h]);
  return (
    <mesh {...rest}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function Goal() {
  const white = <meshStandardMaterial color="#ffffff" roughness={0.3} />;
  const grey = <meshStandardMaterial color="#c9ced3" roughness={0.5} />;
  return (
    <group position={[0, 0, GOAL_Z]}>
      {[-GOAL_HW, GOAL_HW].map((x) => (
        <mesh key={x} position={[x, GOAL_H / 2, 0]}>
          <cylinderGeometry args={[0.06, 0.06, GOAL_H, 12]} />
          {white}
        </mesh>
      ))}
      <mesh position={[0, GOAL_H, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.06, 0.06, GOAL_HW * 2 + 0.12, 12]} />
        {white}
      </mesh>
      {/* The frame holding the net at the back. */}
      {[-GOAL_HW, GOAL_HW].map((x) => (
        <group key={x}>
          <mesh position={[x, GOAL_H / 2, -NET_D]}>
            <cylinderGeometry args={[0.025, 0.025, GOAL_H, 8]} />
            {grey}
          </mesh>
          <mesh position={[x, GOAL_H, -NET_D / 2]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.025, 0.025, NET_D, 8]} />
            {grey}
          </mesh>
        </group>
      ))}
      <mesh position={[0, GOAL_H, -NET_D]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.025, 0.025, GOAL_HW * 2, 8]} />
        {grey}
      </mesh>
      <NetPanel w={GOAL_HW * 2} h={GOAL_H} position={[0, GOAL_H / 2, -NET_D]} />
      <NetPanel w={GOAL_HW * 2} h={NET_D} position={[0, GOAL_H, -NET_D / 2]} rotation={[-Math.PI / 2, 0, 0]} />
      {[-GOAL_HW, GOAL_HW].map((x) => (
        <NetPanel key={x} w={NET_D} h={GOAL_H} position={[x, GOAL_H / 2, -NET_D / 2]} rotation={[0, Math.PI / 2, 0]} />
      ))}
    </group>
  );
}

function NeighbourWindow({ rect, broken }: { rect: Props["windowRect"]; broken: boolean }) {
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  // The white frame is the middle 79% of the drawing's width, centred 46% down it.
  const size = (rect.x1 - rect.x0) / 0.794;
  return (
    <group position={[cx, 0, BACK_Z + 0.03]}>
      <Sprite art={broken ? "window_broken" : "window"} w={size} y={cy - 0.04 * size} center />
    </group>
  );
}

/* --------------------------------------------------------------- targets */

function TargetModel({ target: t, fx, clockRef }: { target: RangeTarget; fx: MutableRefObject<Fx>; clockRef: MutableRefObject<RunClock> }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  /** Where a moving target was knocked down: it stays there. */
  const frozen = useRef<[number, number] | null>(null);

  useFrame(() => {
    const g = root.current;
    const b = body.current;
    if (!g || !b) return;
    const now = performance.now();
    const clock = clockNow(clockRef.current, now);
    const downAt = fx.current.down.get(t.id);
    const since = downAt === undefined ? -1 : (now - downAt) / 1000;
    const down = since >= 0;
    const flight = fx.current.flights.get(t.id);
    if (flight && down) {
      // Knocked flying: follow the server's path tumbling, then lie there dazed.
      const i = Math.min(flight.path.length - 1, Math.floor(since * SAMPLE_HZ));
      const p = flight.path[i];
      const landed = i >= flight.path.length - 1;
      g.position.set(p[0], 0, p[2]);
      b.position.y = 0;
      show(b, "walk", false);
      show(b, "fly", !landed);
      show(b, "dazed", landed);
      const fly = b.getObjectByName("fly");
      if (fly) {
        fly.position.y = p[1];
        fly.rotation.z = since * 9;
      }
      return;
    }
    let [px, pz] = targetPos(t, clock);
    if (down) {
      frozen.current ??= [px, pz];
      [px, pz] = frozen.current;
    } else frozen.current = null;
    g.position.x = px;
    g.position.z = pz;
    if (t.ax && !down) {
      // Walk: face the way it goes, bob.
      const [nx] = targetPos(t, clock + 0.05);
      const walk = b.getObjectByName("walk");
      if (walk) walk.scale.x = Math.abs(walk.scale.x) * (nx >= px ? 1 : -1);
      b.position.y = Math.abs(Math.sin(now / 130)) * 0.04;
    }
    if (t.kind === "bin") {
      const open = binOpen(t, clock) > 0.5;
      show(b, "open", open);
      show(b, "shut", !open);
    }
    if (t.kind === "gong") {
      const s = fx.current.struck.get(t.id);
      const k = s === undefined ? 1e9 : (now - s) / 1000;
      b.rotation.z = k < 1.6 ? Math.sin(k * 22) * 0.06 * Math.exp(-k * 2.2) : 0;
      b.scale.setScalar(k < 0.3 ? 1 + Math.sin((k / 0.3) * Math.PI) * 0.05 : 1);
    }
    // Idle life.
    if (!down) {
      if (t.kind === "duck") b.rotation.z = Math.sin(now / 700) * 0.06;
      if (t.kind === "mascot") b.position.y = Math.abs(Math.sin(now / 180)) * 0.12;
      if (t.kind === "spider") b.position.y = Math.sin(now / 900) * 0.05;
      if (t.kind === "pigeon" || t.kind === "roof_pigeon") b.position.y = Math.abs(Math.sin(now / 350)) * 0.03;
      if (t.kind === "drone" || t.kind === "spidercam") b.position.y = Math.sin(now / 400) * 0.08;
      return;
    }
    const k = Math.min(1, since / 0.45);
    switch (t.kind) {
      case "dummy": {
        // The hit face first, then over backwards.
        if (b.getObjectByName("hit")) {
          show(b, "idle", false);
          show(b, "hit", true);
        }
        // Like dominoes: sideways, towards the middle of the yard, onto the next one.
        const f = Math.min(1, Math.max(0, since - 0.25) / 0.45);
        const inward = t.x < 0 ? -1 : 1;
        b.rotation.z = since < 0.25 ? Math.sin(since * 50) * 0.08 : inward * f * f * 1.35;
        break;
      }
      case "pin":
      case "mascot":
        b.rotation.x = -k * k * (Math.PI / 2);
        break;
      case "melon":
      case "duck":
        b.scale.setScalar(Math.max(0.001, 1 - since * 8));
        break;
      case "chicken":
        // Down with no flight to replay (a resumed run): it has left.
        b.visible = false;
        break;
      case "rubber_duck": {
        // Knocked out of the pool (the pool stays): up and back over the rim,
        // tumbling, then it lies in the grass behind.
        const toy = b.getObjectByName("toy");
        if (!toy) break;
        const air = Math.min(since, 0.7);
        toy.position.y = Math.max(DUCK_LIFT - 0.32, DUCK_LIFT + 3.0 * air - 4.9 * air * air);
        toy.position.z = -Math.min(since, 0.8) * 2.2;
        toy.position.x = Math.sign(t.x) * Math.min(since, 0.8) * 0.6;
        toy.rotation.z = -Math.sign(t.x) * Math.min(since, 0.7) * 10;
        break;
      }
      case "coffee": {
        // Knocked over: the table tips onto its side, away from the middle,
        // and slides a little back.
        const tip = Math.min(1, since / 0.45);
        const side = t.x < 0 ? 1 : -1;
        b.rotation.z = side * (Math.PI / 2) * tip * tip;
        b.position.x = -side * 0.35 * tip;
        b.position.z = -0.4 * tip;
        break;
      }
      case "spidercam":
      case "drone":
        b.position.y = Math.max(-t.y + 0.4, -4.9 * since * since);
        b.rotation.z = since * 6;
        break;
      case "cat":
        b.position.y = since < 0.8 ? Math.sin((since / 0.8) * Math.PI) * 0.8 : -3;
        b.position.z = -since * 1.5;
        break;
      case "pigeon":
      case "roof_pigeon":
        show(b, "sit", false);
        show(b, "fly", true);
        b.position.y = since * 2.5;
        b.position.x = since * 3;
        b.visible = since < 2.5;
        break;
      case "spider":
        // Torn down: the web and the spider drop out of the corner, tumbling.
        b.position.y = -4.9 * since * since;
        b.rotation.z = (t.x < 0 ? -1 : 1) * since * 2.5;
        b.visible = since < 0.9;
        break;
      case "fence_bottle":
        // Knocked off the fence: a hop up and away, spinning, then gone behind it.
        b.position.x = Math.sign(t.x) * since * 1.4;
        b.position.y = 1.6 * since - 4.9 * since * since;
        b.rotation.z = -Math.sign(t.x) * since * 12;
        b.visible = since < 0.6;
        break;
    }
  });

  const shadow =
    !["spidercam", "drone", "pigeon", "cat", "bus", "fence_bottle", "roof_pigeon", "spider"].includes(t.kind) &&
    (t.kind === "bus_body" ? 2.4 : Math.max(0.25, t.r * 1.4));
  return (
    <group ref={root} position={[t.x, 0, t.z]}>
      <group ref={body}>
        <Model t={t} />
      </group>
      {shadow !== false && (
        <mesh rotation-x={-Math.PI / 2} position={[t.kind === "bus_body" ? 0 : 0, 0.01, 0]}>
          <circleGeometry args={[shadow, 20]} />
          <meshBasicMaterial color="#000" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/** The wall of five, row 0 at the outer end; some pull a face when hit. */
const WALL: { idle: ArtName; hit?: ArtName; h: number }[] = [
  { idle: "wall_tall", hit: "wall_tall_hit", h: 2.05 },
  { idle: "wall_big", h: 1.85 },
  { idle: "wall_face", h: 1.8 },
  { idle: "wall_groin", h: 1.75 },
  { idle: "wall_bald", hit: "wall_bald_hit", h: 1.5 },
];

function Model({ t }: { t: RangeTarget }) {
  switch (t.kind) {
    case "rubber_duck":
      // The duck (y 0.48 on the server) sits in the middle of its pool; it is
      // its own sprite so a hit can knock it out while the pool stays.
      return (
        <>
          <Sprite art="rubber_duck_pool" w={0.95} />
          <group name="toy" position={[0.007, DUCK_LIFT, 0.02]}>
            <Sprite art="rubber_duck_toy" w={0.367} center />
          </group>
        </>
      );
    case "chicken":
      return (
        <>
          <Sprite art="chicken" h={0.8} tag="walk" />
          <Sprite art="chicken_fly" h={0.85} y={t.y} center tag="fly" visible={false} />
          <Sprite art="chicken_dazed" h={0.6} tag="dazed" visible={false} />
        </>
      );
    case "melon":
      return <Sprite art="melon" h={1.05} />;
    case "coffee":
      // The whole table is the target (a box on the server); the cup is on its left.
      return <Sprite art="coffee" h={1.29} />;
    case "gong":
      return <Sprite art="gong" w={1.97} />;
    case "dummy": {
      const c = WALL[(t.row ?? 0) % WALL.length];
      return (
        <>
          <Sprite art={c.idle} h={c.h} tag="idle" />
          {c.hit && <Sprite art={c.hit} h={c.h} tag="hit" visible={false} />}
        </>
      );
    }
    case "pin":
      return <Sprite art="pin" h={0.34} />;
    case "bin":
      return (
        <>
          <Sprite art="bin_open" h={1.28} tag="open" />
          <Sprite art="bin_shut" h={1.28} tag="shut" visible={false} />
        </>
      );
    case "spidercam":
      return (
        <group position={[0, t.y, 0]}>
          <Sprite art="spidercam" h={1.1} center />
          {/* Its cables, up into the sky. */}
          {[
            [-1, 1],
            [1, 1],
            [-1, -1],
            [1, -1],
          ].map(([sx, sz]) => (
            <Cable key={`${sx}${sz}`} to={[sx * 3, 6, sz * 3]} />
          ))}
        </group>
      );
    case "bus":
      // The door is drawn on the bus (bus_body).
      return null;
    case "bus_body":
      // On the body's front face.
      return <Sprite art="bus" w={t.w ?? 6} z={0.8} />;
    case "mascot":
      return <Sprite art="mascot" h={2.1} />;
    case "duck":
      return <Sprite art="duck_gold" h={1.26} />;
    case "drone":
      return <Sprite art="drone" w={1.1} y={t.y} center />;
    case "cat":
      // On the fence top, between the bottles.
      return <Sprite art="cat" h={0.62} y={t.y - 0.31} />;
    case "pigeon":
      return (
        <>
          <Sprite art="pigeon" h={0.38} y={t.y - 0.17} tag="sit" />
          <Sprite art="pigeon_fly" h={0.45} y={t.y - 0.17} tag="fly" visible={false} />
        </>
      );
    case "fence_bottle":
      // Standing on the fence top: red glass with a white rim, so it reads
      // against the trees from across the yard.
      return <Sprite art="fence_bottle" h={1.0} y={t.y - 0.5} />;
    case "spider": {
      // The drawn web's corner sits on the post-bar joint; mirrored on the right.
      const side = t.x < 0 ? -1 : 1;
      return (
        <group position={[side * 0.133, t.y + 0.527, 0]} scale={[-side, 1, 1]}>
          <Sprite art="spider" h={1.541} center />
        </group>
      );
    }
    case "roof_pigeon":
      return (
        <>
          <Sprite art="pigeon" h={0.56} y={t.y - 0.22} tag="sit" />
          <Sprite art="pigeon_fly" h={0.66} y={t.y - 0.22} tag="fly" visible={false} />
        </>
      );
  }
  return null;
}
function Cable({ to }: { to: [number, number, number] }) {
  const { mid, quat, len } = useMemo(() => {
    const v = new THREE.Vector3(...to);
    return {
      mid: v.clone().multiplyScalar(0.5),
      len: v.length(),
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()),
    };
  }, [to]);
  return (
    <mesh position={mid} quaternion={quat}>
      <cylinderGeometry args={[0.012, 0.012, len, 4]} />
      <meshBasicMaterial color="#1a1a1a" />
    </mesh>
  );
}

/* ---------------------------------------------------------------- bursts */

const MAX_PARTICLES = 220;

function Bursts({ fx }: { fx: MutableRefObject<Fx> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const now = performance.now();
    const f = fx.current;
    f.bursts = f.bursts.filter((b) => now - b.at < 1400);
    let n = 0;
    for (const b of f.bursts) {
      const s = (now - b.at) / 1000;
      for (let i = 0; i < b.n && n < MAX_PARTICLES; i++) {
        // A fixed scatter per particle (golden-angle spiral).
        const a = i * 2.39996;
        const up = 0.4 + ((i * 7) % 10) / 10;
        const vx = Math.cos(a) * b.spread * (0.5 + ((i * 3) % 5) / 6);
        const vz = Math.sin(a) * b.spread * (0.5 + ((i * 5) % 7) / 8);
        const vy = up * b.spread * 2;
        const y = Math.max(0.03, b.y + vy * s - 4.9 * s * s);
        dummy.position.set(b.x + vx * s, y, b.z + vz * s);
        dummy.rotation.set(s * 9 + i, s * 7, 0);
        const size = 0.07 * Math.max(0, 1 - s / 1.4);
        dummy.scale.setScalar(size / 0.07);
        dummy.updateMatrix();
        m.setMatrixAt(n, dummy.matrix);
        m.setColorAt(n, color.set(b.color));
        n += 1;
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_PARTICLES]} frustumCulled={false}>
      <boxGeometry args={[0.07, 0.07, 0.07]} />
      <meshStandardMaterial />
    </instancedMesh>
  );
}
