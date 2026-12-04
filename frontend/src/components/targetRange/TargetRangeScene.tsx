import { Html } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";

import type { RangeHit, RangeShot, RangeTarget } from "@/api/targetRange";
import { ballGeometry } from "@/components/freeKick3d/textures";
import { playFreeKickSfx } from "@/lib/freeKick3d/sfx";

/** «Точно в цель»: the yard. Everything is built from plain shapes; the
 * physics and the hits come from the server (target_range_engine) — this
 * only plays the sampled path back and makes the hits look juicy. */

export const BALL_R = 0.11;
export const BALL_Z = 14;
const GOAL_Z = -5;
const BACK_Z = -9;
const BACK_H = 3.2;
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
      <World {...props} />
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
      case "balloon":
        playFreeKickSfx("post");
        burst(balloonColor(t), 12, 1.4);
        addLabel(tx, t.y + 0.5, tz, hit.prize === "ball" ? `+1 мяч! +${pts}` : `Бах! +${pts}`, true);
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
        playFreeKickSfx("laugh");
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
      <color attach="background" args={["#8ec9f0"]} />
      <fog attach="fog" args={["#bfe0f5", 35, 80]} />
      <hemisphereLight args={["#e9f5ff", "#4f7a3a", 0.9]} />
      <directionalLight position={[6, 12, 10]} intensity={1.6} />
      <Yard windowRect={windowRect} windowBroken={windowBroken} />
      {targets.map((t) =>
        t.kind === "drone" && !droneActive && !fx.current.down.has(t.id) ? null : (
          <TargetModel key={t.id} target={t} fx={fx} clockRef={clockRef} />
        ),
      )}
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

/* ------------------------------------------------------------------ yard */

function Yard({ windowRect, windowBroken }: { windowRect: Props["windowRect"]; windowBroken: boolean }) {
  const stripes = useMemo(() => Array.from({ length: 12 }, (_, i) => i), []);
  return (
    <group>
      {/* Grass in mowed stripes. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 4]}>
        <planeGeometry args={[80, 60]} />
        <meshStandardMaterial color="#4f9a3c" />
      </mesh>
      {stripes.map((i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[0, 0.003, BACK_Z + 1.5 + i * 2.6]}>
          <planeGeometry args={[34, 1.3]} />
          <meshStandardMaterial color="#5aa846" />
        </mesh>
      ))}
      {/* The spot. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, BALL_Z]}>
        <circleGeometry args={[0.18, 20]} />
        <meshBasicMaterial color="#f5f5f5" />
      </mesh>
      <Goal />
      {/* The house: brick wall, roof edge, the neighbour's window. */}
      <mesh position={[0, BACK_H / 2, BACK_Z - 0.3]}>
        <boxGeometry args={[34, BACK_H, 0.6]} />
        <meshStandardMaterial color="#b5643f" roughness={0.9} />
      </mesh>
      <mesh position={[0, BACK_H + 0.08, BACK_Z - 0.3]}>
        <boxGeometry args={[34.4, 0.16, 0.8]} />
        <meshStandardMaterial color="#d9cbb4" />
      </mesh>
      <mesh position={[0, BACK_H + 2.2, BACK_Z - 3]}>
        <boxGeometry args={[34, 4.4, 5]} />
        <meshStandardMaterial color="#e6d9c3" />
      </mesh>
      <mesh position={[0, BACK_H + 4.6, BACK_Z - 3]} rotation-x={0.0}>
        <boxGeometry args={[35, 0.5, 6]} />
        <meshStandardMaterial color="#7a3b2a" />
      </mesh>
      {[-11, -7, 9, 12].map((x) => (
        <mesh key={x} position={[x, BACK_H + 2.2, BACK_Z - 0.45]}>
          <boxGeometry args={[1.4, 1.2, 0.05]} />
          <meshStandardMaterial color="#9fd3f2" metalness={0.3} roughness={0.2} />
        </mesh>
      ))}
      <NeighbourWindow rect={windowRect} broken={windowBroken} />
      {/* Side fences. */}
      {[-15, 15].map((x) => (
        <mesh key={x} position={[x, 0.6, 3]}>
          <boxGeometry args={[0.15, 1.2, 24]} />
          <meshStandardMaterial color="#d8c29b" />
        </mesh>
      ))}
      {/* A few trees for depth. */}
      {[
        [-13, 9],
        [13, 7],
        [-12, -1],
        [12.5, 0],
      ].map(([x, z]) => (
        <group key={`${x}:${z}`} position={[x, 0, z]}>
          <mesh position={[0, 1, 0]}>
            <cylinderGeometry args={[0.18, 0.25, 2, 8]} />
            <meshStandardMaterial color="#6b4a2b" />
          </mesh>
          <mesh position={[0, 2.8, 0]}>
            <icosahedronGeometry args={[1.5, 0]} />
            <meshStandardMaterial color="#3d7d35" flatShading />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Goal() {
  const white = <meshStandardMaterial color="#ffffff" roughness={0.3} />;
  const net = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pts: number[] = [];
    const d = 1.6;
    for (let x = -GOAL_HW; x <= GOAL_HW + 1e-6; x += 0.3) {
      pts.push(x, GOAL_H, 0, x, GOAL_H, -d, x, GOAL_H, -d, x, 0, -d);
    }
    for (let y = 0; y <= GOAL_H + 1e-6; y += 0.3) {
      pts.push(-GOAL_HW, y, -d, GOAL_HW, y, -d);
      pts.push(-GOAL_HW, y, 0, -GOAL_HW, y, -d, GOAL_HW, y, 0, GOAL_HW, y, -d);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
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
      <lineSegments geometry={net}>
        <lineBasicMaterial color="#e8eef2" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}

function NeighbourWindow({ rect, broken }: { rect: Props["windowRect"]; broken: boolean }) {
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  return (
    <group position={[cx, cy, BACK_Z + 0.02]}>
      <mesh>
        <boxGeometry args={[w + 0.2, h + 0.2, 0.06]} />
        <meshStandardMaterial color="#f3efe6" />
      </mesh>
      <mesh position={[0, 0, 0.04]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={broken ? "#1d2430" : "#a8dcff"} metalness={0.2} roughness={broken ? 0.9 : 0.1} />
      </mesh>
      {broken ? (
        <mesh position={[0.1, 0.05, 0.05]} rotation-z={0.4}>
          <planeGeometry args={[w * 0.5, 0.05]} />
          <meshBasicMaterial color="#cfe9ff" />
        </mesh>
      ) : (
        <>
          <mesh position={[0, 0, 0.05]}>
            <boxGeometry args={[0.06, h, 0.02]} />
            <meshStandardMaterial color="#f3efe6" />
          </mesh>
          {/* Flowers on the sill — the neighbour cares. */}
          <mesh position={[0, -h / 2 - 0.18, 0.15]}>
            <boxGeometry args={[w, 0.2, 0.25]} />
            <meshStandardMaterial color="#8a5a3a" />
          </mesh>
          {[-0.6, -0.2, 0.2, 0.6].map((x) => (
            <mesh key={x} position={[x * w * 0.8, -h / 2 - 0.02, 0.15]}>
              <sphereGeometry args={[0.1, 8, 8]} />
              <meshStandardMaterial color={x < 0 ? "#ff5a8a" : "#ffd23f"} />
            </mesh>
          ))}
        </>
      )}
    </group>
  );
}

/* --------------------------------------------------------------- targets */

const BALLOON_COLORS = ["#ff4d5e", "#3fa9ff", "#ffcf3f", "#b76bff"];
function balloonColor(t: RangeTarget): string {
  return t.prize === "ball" ? "#ffd23f" : BALLOON_COLORS[Number(t.id.replace(/\D/g, "")) % BALLOON_COLORS.length];
}

function TargetModel({ target: t, fx, clockRef }: { target: RangeTarget; fx: MutableRefObject<Fx>; clockRef: MutableRefObject<RunClock> }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const lid = useRef<THREE.Group>(null);
  const disc = useRef<THREE.Group>(null);
  const rotors = useRef<THREE.Group>(null);
  const wings = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);

  useFrame((_, dt) => {
    const g = root.current;
    const b = body.current;
    if (!g || !b) return;
    const now = performance.now();
    const clock = clockNow(clockRef.current, now);
    const downAt = fx.current.down.get(t.id);
    const since = downAt === undefined ? -1 : (now - downAt) / 1000;
    const down = since >= 0;
    const flight = fx.current.flights.get(t.id);
    if (flight && since >= 0) {
      // Knocked flying: follow the server's path, flapping and spinning, then lie there dazed.
      const i = Math.min(flight.path.length - 1, Math.floor(since * SAMPLE_HZ));
      const p = flight.path[i];
      g.position.set(p[0], p[1] - t.y, p[2]);
      const landed = i >= flight.path.length - 1;
      b.rotation.set(landed ? 0 : since * 9, landed ? 0.6 : since * 5, landed ? Math.PI / 2 : 0);
      if (wings.current) wings.current.rotation.z = landed ? 0 : Math.sin(now / 40) * 0.9;
      return;
    }
    const [px, pz] = targetPos(t, clock);
    if (t.ax) {
      // Walk: face the way it goes, bob and peck.
      const [nx, nz] = targetPos(t, clock + 0.05);
      g.rotation.y = Math.atan2(nx - px, nz - pz);
      b.position.y = Math.abs(Math.sin(now / 130)) * 0.05;
      if (head.current) head.current.rotation.x = Math.max(0, Math.sin(now / 260)) * 0.6;
    }
    g.position.x = px;
    g.position.z = pz;
    if (t.kind === "bin" && lid.current) lid.current.rotation.x = -binOpen(t, clock) * 1.9;
    if (rotors.current) rotors.current.rotation.y += dt * 40;
    if (t.kind === "gong" && disc.current) {
      const s = fx.current.struck.get(t.id);
      const k = s === undefined ? 1e9 : (now - s) / 1000;
      disc.current.rotation.x = k < 1.6 ? Math.sin(k * 22) * 0.35 * Math.exp(-k * 2.2) : 0;
    }
    // Idle life.
    if (!down) {
      if (t.kind === "balloon") b.position.y = Math.sin(now / 600 + t.x * 3) * 0.06;
      if (t.kind === "duck") b.rotation.y = Math.sin(now / 900) * 0.4;
      if (t.kind === "mascot") b.position.y = Math.abs(Math.sin(now / 180)) * 0.12;
      if (t.kind === "cat") b.rotation.y = Math.sin(now / 1500) * 0.3;
      if (t.kind === "pigeon") b.position.y = Math.abs(Math.sin(now / 350)) * 0.03;
      return;
    }
    const k = Math.min(1, since / 0.45);
    switch (t.kind) {
      case "dummy":
      case "pin":
      case "mascot":
        b.rotation.x = -k * k * (Math.PI / 2);
        break;
      case "melon":
      case "balloon":
      case "duck":
        b.scale.setScalar(Math.max(0.001, 1 - since * 8));
        break;
      case "coffee":
        // The cup flies off, the table stays.
        if (b.children[1]) {
          b.children[1].position.set(since * 1.2, 0.95 + since * 3 - 9.8 * since * since * 0.5, -since * 2);
          b.children[1].rotation.z = since * 12;
          if (b.children[1].position.y < 0.05) b.children[1].visible = false;
        }
        // The coach jumps.
        if (b.children[2]) b.children[2].position.y = since < 0.6 ? Math.sin((since / 0.6) * Math.PI) * 0.5 : 0;
        break;
      case "spidercam":
      case "drone": {
        const y = Math.max(-t.y + 0.25, -4.9 * since * since);
        b.position.y = y;
        b.rotation.z = since * 6;
        break;
      }
      case "cat":
        b.position.y = since < 0.8 ? Math.sin((since / 0.8) * Math.PI) * 0.8 : -3;
        b.position.z = -since * 1.5;
        break;
      case "pigeon":
        b.position.y = since * 2.5;
        b.position.x = since * 3;
        b.visible = since < 2.5;
        break;
      case "bin":
      case "bus":
      case "bus_body":
      case "gong":
        break;
    }
  });

  return (
    <group ref={root} position={[t.x, 0, t.z]}>
      <group ref={body}>
        <Model t={t} lid={lid} disc={disc} rotors={rotors} wings={wings} head={head} />
      </group>
      {t.kind !== "spidercam" && t.kind !== "drone" && t.kind !== "pigeon" && t.kind !== "cat" && t.kind !== "bus" && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]}>
          <circleGeometry args={[t.kind === "bus_body" ? 2.4 : Math.max(0.25, t.r * 1.4), 20]} />
          <meshBasicMaterial color="#000" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

type Refs = {
  lid: MutableRefObject<THREE.Group | null>;
  disc: MutableRefObject<THREE.Group | null>;
  rotors: MutableRefObject<THREE.Group | null>;
  wings: MutableRefObject<THREE.Group | null>;
  head: MutableRefObject<THREE.Group | null>;
};

function Std({ color, ...rest }: { color: string; metalness?: number; roughness?: number; emissive?: string }) {
  return <meshStandardMaterial color={color} {...rest} />;
}

function Model({ t, lid, disc, rotors, wings, head }: { t: RangeTarget } & Refs) {
  switch (t.kind) {
    case "rubber_duck":
      return (
        <group>
          {/* A kids' paddling pool. */}
          <mesh position={[0, 0.09, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.62, 0.09, 10, 28]} />
            <Std color="#ff5a8a" />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.07, 0]}>
            <circleGeometry args={[0.6, 28]} />
            <Std color="#5cc8ff" roughness={0.1} metalness={0.2} />
          </mesh>
          <mesh position={[0, t.y, 0]} scale={[1.25, 0.8, 1]}>
            <sphereGeometry args={[t.r, 20, 16]} />
            <Std color="#ffd21f" roughness={0.35} />
          </mesh>
          <mesh position={[0, t.y + t.r * 0.95, t.r * 0.3]}>
            <sphereGeometry args={[t.r * 0.6, 18, 14]} />
            <Std color="#ffd21f" roughness={0.35} />
          </mesh>
          <mesh position={[0, t.y + t.r * 0.88, t.r * 0.95]} rotation-x={Math.PI / 2}>
            <coneGeometry args={[t.r * 0.25, t.r * 0.6, 10]} />
            <Std color="#ff7a1a" />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * t.r * 0.25, t.y + t.r * 1.1, t.r * 0.78]}>
              <sphereGeometry args={[t.r * 0.08, 8, 8]} />
              <meshBasicMaterial color="#111" />
            </mesh>
          ))}
        </group>
      );
    case "chicken":
      return (
        <group>
          {[-0.08, 0.08].map((x) => (
            <mesh key={x} position={[x, 0.1, 0]}>
              <cylinderGeometry args={[0.018, 0.018, 0.2, 6]} />
              <Std color="#f0a020" />
            </mesh>
          ))}
          <mesh position={[0, t.y, 0]} scale={[0.85, 0.8, 1.1]}>
            <sphereGeometry args={[t.r, 18, 14]} />
            <Std color="#fbfbf5" roughness={0.9} />
          </mesh>
          {/* Tail. */}
          <mesh position={[0, t.y + 0.12, -t.r * 0.95]} rotation-x={-0.6}>
            <coneGeometry args={[0.12, 0.25, 8]} />
            <Std color="#f1f1ea" roughness={0.9} />
          </mesh>
          <group ref={wings} position={[0, t.y + 0.02, 0]}>
            {[-1, 1].map((sx) => (
              <mesh key={sx} position={[sx * t.r * 0.82, 0, -0.02]} scale={[0.25, 0.6, 0.9]}>
                <sphereGeometry args={[t.r * 0.7, 12, 10]} />
                <Std color="#ecece4" roughness={0.9} />
              </mesh>
            ))}
          </group>
          <group ref={head} position={[0, t.y + t.r * 0.75, t.r * 0.75]}>
            <mesh position={[0, 0.06, 0.02]}>
              <sphereGeometry args={[0.12, 14, 12]} />
              <Std color="#fbfbf5" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.2, 0]}>
              <boxGeometry args={[0.03, 0.09, 0.14]} />
              <Std color="#e3262b" />
            </mesh>
            <mesh position={[0, 0.05, 0.14]} rotation-x={Math.PI / 2}>
              <coneGeometry args={[0.035, 0.08, 8]} />
              <Std color="#f0a020" />
            </mesh>
            <mesh position={[0, -0.02, 0.11]}>
              <sphereGeometry args={[0.03, 8, 8]} />
              <Std color="#e3262b" />
            </mesh>
            {[-1, 1].map((sx) => (
              <mesh key={sx} position={[sx * 0.07, 0.09, 0.08]}>
                <sphereGeometry args={[0.018, 6, 6]} />
                <meshBasicMaterial color="#111" />
              </mesh>
            ))}
          </group>
        </group>
      );
    case "melon":
      return (
        <group>
          <mesh position={[0, 0.28, 0]}>
            <coneGeometry args={[0.22, 0.56, 16]} />
            <Std color="#ff7a1a" />
          </mesh>
          <mesh position={[0, t.y, 0]} scale={[1.15, 1, 1]}>
            <sphereGeometry args={[t.r, 20, 16]} />
            <Std color="#2f8a3a" roughness={0.5} />
          </mesh>
          <mesh position={[0, t.y, 0]} scale={[1.16, 1.01, 0.4]}>
            <sphereGeometry args={[t.r, 20, 16]} />
            <Std color="#1f5e27" />
          </mesh>
        </group>
      );
    case "balloon": {
      const color = balloonColor(t);
      return (
        <group>
          <mesh position={[0, t.y, 0]} scale={[1, 1.18, 1]}>
            <sphereGeometry args={[t.r, 20, 16]} />
            <Std color={color} roughness={0.25} metalness={t.prize ? 0.6 : 0.05} emissive={t.prize ? "#5a4200" : "#000000"} />
          </mesh>
          <mesh position={[0, t.y / 2, 0]}>
            <cylinderGeometry args={[0.006, 0.006, t.y - t.r, 4]} />
            <Std color="#eeeeee" />
          </mesh>
          {t.prize && (
            <Html center position={[0, t.y, 0]} style={{ pointerEvents: "none" }} zIndexRange={[10, 0]}>
              <div className="font-display text-xs font-black text-amber-900">+1⚽</div>
            </Html>
          )}
        </group>
      );
    }
    case "coffee":
      return (
        <group>
          <mesh position={[0, 0.42, 0]}>
            <boxGeometry args={[0.7, 0.84, 0.5]} />
            <Std color="#3a3f4a" />
          </mesh>
          <group position={[0, 0.95, 0]}>
            <mesh>
              <cylinderGeometry args={[0.07, 0.055, 0.16, 14]} />
              <Std color="#ffffff" />
            </mesh>
            <mesh position={[0, 0.081, 0]}>
              <cylinderGeometry args={[0.065, 0.065, 0.01, 14]} />
              <Std color="#5a2f14" />
            </mesh>
          </group>
          {/* The coach, beside his coffee. */}
          <group position={[0.75, 0, -0.1]}>
            <mesh position={[0, 0.85, 0]}>
              <capsuleGeometry args={[0.2, 0.9, 4, 10]} />
              <Std color="#1d2a44" />
            </mesh>
            <mesh position={[0, 1.6, 0]}>
              <sphereGeometry args={[0.16, 14, 12]} />
              <Std color="#f0c19c" />
            </mesh>
            <mesh position={[0, 1.7, 0]}>
              <cylinderGeometry args={[0.17, 0.17, 0.08, 14]} />
              <Std color="#222" />
            </mesh>
          </group>
        </group>
      );
    case "gong":
      return (
        <group>
          {[-0.75, 0.75].map((x) => (
            <mesh key={x} position={[x, 1.1, 0]}>
              <boxGeometry args={[0.1, 2.2, 0.1]} />
              <Std color="#5b3a1e" />
            </mesh>
          ))}
          <mesh position={[0, 2.2, 0]}>
            <boxGeometry args={[1.7, 0.12, 0.12]} />
            <Std color="#5b3a1e" />
          </mesh>
          <group ref={disc} position={[0, 2.15, 0]}>
            <mesh position={[0, t.y - 2.15, 0]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[t.r, t.r, 0.05, 28]} />
              <Std color="#d9a63a" metalness={0.85} roughness={0.25} />
            </mesh>
            <mesh position={[0, t.y - 2.15, 0.03]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[t.r * 0.35, t.r * 0.35, 0.03, 20]} />
              <Std color="#b17d1a" metalness={0.9} roughness={0.3} />
            </mesh>
          </group>
        </group>
      );
    case "dummy":
      return (
        <group>
          <mesh position={[0, 0.85, 0]}>
            <capsuleGeometry args={[t.r, 1.3, 4, 12]} />
            <Std color="#ffd400" />
          </mesh>
          <mesh position={[0, 1.15, t.r * 0.9]}>
            <boxGeometry args={[t.r * 1.6, 0.12, 0.02]} />
            <Std color="#1b3a8a" />
          </mesh>
          <mesh position={[0, 1.72, 0]}>
            <sphereGeometry args={[0.15, 14, 12]} />
            <Std color="#ffd400" />
          </mesh>
        </group>
      );
    case "pin":
      return (
        <group>
          <mesh position={[0, 0.14, 0]}>
            <cylinderGeometry args={[t.r, t.r, 0.28, 12]} />
            <meshStandardMaterial color="#4aa8ff" transparent opacity={0.75} roughness={0.1} />
          </mesh>
          <mesh position={[0, 0.31, 0]}>
            <cylinderGeometry args={[0.025, t.r * 0.8, 0.07, 10]} />
            <meshStandardMaterial color="#4aa8ff" transparent opacity={0.75} />
          </mesh>
          <mesh position={[0, 0.355, 0]}>
            <cylinderGeometry args={[0.028, 0.028, 0.03, 8]} />
            <Std color="#e0312b" />
          </mesh>
        </group>
      );
    case "bin":
      return (
        <group>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[0.36, 0.3, 1.0, 18]} />
            <Std color="#2f8f4a" />
          </mesh>
          <mesh position={[0, 0.5, 0.31]}>
            <planeGeometry args={[0.3, 0.3]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <group ref={lid} position={[0, 1.0, -0.36]}>
            <mesh position={[0, 0.03, 0.36]}>
              <cylinderGeometry args={[0.38, 0.38, 0.06, 18]} />
              <Std color="#246f39" />
            </mesh>
          </group>
        </group>
      );
    case "spidercam":
      return (
        <group position={[0, t.y, 0]}>
          <mesh>
            <boxGeometry args={[0.5, 0.35, 0.5]} />
            <Std color="#2c3138" metalness={0.5} />
          </mesh>
          <mesh position={[0, -0.25, 0.1]}>
            <sphereGeometry args={[0.13, 12, 10]} />
            <Std color="#0b0d10" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0, -0.25, 0.22]}>
            <circleGeometry args={[0.06, 12]} />
            <meshBasicMaterial color="#ff3344" />
          </mesh>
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
      return (
        <group position={[0, t.y, -0.22]}>
          {/* A lit-up open door: the target. */}
          <mesh>
            <boxGeometry args={[1.3, 1.7, 0.04]} />
            <meshBasicMaterial color="#c6e63a" />
          </mesh>
          <mesh position={[0, 0, 0.025]}>
            <boxGeometry args={[1.1, 1.5, 0.02]} />
            <Std color="#141821" />
          </mesh>
        </group>
      );
    case "bus_body":
      return (
        <group>
          <mesh position={[0, 1.45, 0]}>
            <boxGeometry args={[t.w ?? 4.6, 2.3, 1.6]} />
            <Std color="#ffcc1a" />
          </mesh>
          <mesh position={[0, 1.85, 0.81]}>
            <boxGeometry args={[(t.w ?? 4.6) - 0.4, 0.6, 0.02]} />
            <Std color="#8fc7ef" metalness={0.3} roughness={0.15} />
          </mesh>
          <mesh position={[0, 0.85, 0.81]}>
            <boxGeometry args={[t.w ?? 4.6, 0.18, 0.02]} />
            <Std color="#1b5fd0" />
          </mesh>
          {[-1.5, 1.5].map((x) => (
            <mesh key={x} position={[x, 0.32, 0.7]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[0.32, 0.32, 0.25, 16]} />
              <Std color="#15171c" />
            </mesh>
          ))}
          <Html center position={[0, 2.85, 0.8]} style={{ pointerEvents: "none" }} zIndexRange={[10, 0]}>
            <div className="whitespace-nowrap rounded bg-black/60 px-1.5 text-[10px] font-bold text-yellow-300">🚌 Закати в дверь</div>
          </Html>
        </group>
      );
    case "mascot":
      return (
        <group>
          <mesh position={[0, 0.8, -0.15]}>
            <sphereGeometry args={[0.55, 18, 14]} />
            <Std color="#ff8a1f" roughness={0.95} />
          </mesh>
          <mesh position={[0, 1.6, -0.15]}>
            <sphereGeometry args={[0.38, 18, 14]} />
            <Std color="#ff8a1f" roughness={0.95} />
          </mesh>
          {[-0.14, 0.14].map((x) => (
            <mesh key={x} position={[x, 1.7, 0.2]}>
              <sphereGeometry args={[0.08, 10, 8]} />
              <Std color="#ffffff" />
            </mesh>
          ))}
          {[-0.28, 0.28].map((x) => (
            <mesh key={`e${x}`} position={[x, 1.95, -0.15]}>
              <coneGeometry args={[0.1, 0.25, 8]} />
              <Std color="#ff8a1f" />
            </mesh>
          ))}
          {/* The shield with rings (the target). */}
          <group position={[0, t.y, 0.25]} rotation-x={Math.PI / 2}>
            {[
              [t.r, "#ffffff"],
              [t.r * 0.7, "#e0312b"],
              [t.r * 0.4, "#ffffff"],
              [t.r * 0.15, "#e0312b"],
            ].map(([r, c], i) => (
              <mesh key={i} position={[0, i * 0.012, 0]}>
                <cylinderGeometry args={[r as number, r as number, 0.04, 24]} />
                <Std color={c as string} />
              </mesh>
            ))}
          </group>
        </group>
      );
    case "duck":
      return (
        <group>
          <mesh position={[0, (t.y - t.r * 0.8) / 2, 0]}>
            <cylinderGeometry args={[0.3, 0.36, t.y - t.r * 0.8, 18]} />
            <Std color="#ece6da" />
          </mesh>
          <mesh position={[0, t.y, 0]} scale={[1.25, 0.85, 1]}>
            <sphereGeometry args={[t.r, 20, 16]} />
            <Std color="#ffcf2e" metalness={0.85} roughness={0.2} emissive="#4a3500" />
          </mesh>
          <mesh position={[0, t.y + t.r * 0.95, t.r * 0.3]}>
            <sphereGeometry args={[t.r * 0.6, 18, 14]} />
            <Std color="#ffcf2e" metalness={0.85} roughness={0.2} emissive="#4a3500" />
          </mesh>
          <mesh position={[0, t.y + t.r * 0.9, t.r * 0.95]} rotation-x={Math.PI / 2}>
            <coneGeometry args={[t.r * 0.25, t.r * 0.6, 10]} />
            <Std color="#ff7a1a" />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * t.r * 0.25, t.y + t.r * 1.1, t.r * 0.78]}>
              <sphereGeometry args={[t.r * 0.08, 8, 8]} />
              <meshBasicMaterial color="#111" />
            </mesh>
          ))}
        </group>
      );
    case "drone":
      return (
        <group position={[0, t.y, 0]}>
          <mesh>
            <boxGeometry args={[0.36, 0.1, 0.36]} />
            <Std color="#f2f2f2" />
          </mesh>
          <group ref={rotors}>
            {[
              [-0.3, -0.3],
              [0.3, -0.3],
              [-0.3, 0.3],
              [0.3, 0.3],
            ].map(([x, z]) => (
              <mesh key={`${x}${z}`} position={[x, 0.08, z]}>
                <boxGeometry args={[0.32, 0.01, 0.04]} />
                <Std color="#222" />
              </mesh>
            ))}
          </group>
          {/* The pennant. */}
          <mesh position={[0, -0.45, 0]}>
            <planeGeometry args={[0.5, 0.6]} />
            <meshStandardMaterial color="#c6e63a" side={THREE.DoubleSide} />
          </mesh>
        </group>
      );
    case "cat":
      return (
        <group position={[0, t.y - 0.1, 0]}>
          <mesh position={[0, 0, 0]} scale={[1.3, 0.8, 0.9]}>
            <sphereGeometry args={[0.2, 14, 10]} />
            <Std color="#222226" />
          </mesh>
          <mesh position={[0.24, 0.18, 0.05]}>
            <sphereGeometry args={[0.13, 14, 10]} />
            <Std color="#222226" />
          </mesh>
          {[-0.06, 0.06].map((z) => (
            <mesh key={z} position={[0.27, 0.32, 0.05 + z]}>
              <coneGeometry args={[0.04, 0.1, 6]} />
              <Std color="#222226" />
            </mesh>
          ))}
          {[-0.04, 0.04].map((z) => (
            <mesh key={`eye${z}`} position={[0.33, 0.2, 0.13 + z]}>
              <sphereGeometry args={[0.02, 6, 6]} />
              <meshBasicMaterial color="#c6f03a" />
            </mesh>
          ))}
          <mesh position={[-0.3, 0.12, 0]} rotation-z={0.7}>
            <cylinderGeometry args={[0.025, 0.03, 0.4, 6]} />
            <Std color="#222226" />
          </mesh>
        </group>
      );
    case "pigeon":
      return (
        <group position={[0, t.y - 0.05, 0]}>
          <mesh scale={[1.3, 0.9, 0.9]}>
            <sphereGeometry args={[0.1, 12, 10]} />
            <Std color="#8d929c" />
          </mesh>
          <mesh position={[0.1, 0.09, 0]}>
            <sphereGeometry args={[0.06, 10, 8]} />
            <Std color="#5d6b7a" />
          </mesh>
          <mesh position={[0.16, 0.08, 0]} rotation-z={-Math.PI / 2}>
            <coneGeometry args={[0.015, 0.05, 6]} />
            <Std color="#e0a030" />
          </mesh>
        </group>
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
