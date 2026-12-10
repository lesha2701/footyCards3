/** The club's training ground by day: no stands, no crowd. A pitch of the
 * free kick's grass and markings in a wider meadow, a tall ball-stop net
 * behind the goal, the club's flags, the kit of a session about (a ball
 * cart, cone stacks, an agility ladder, spare mini goals, mannequins, a
 * bench) and, far off, the training centre: a panorama picture
 * (public/training-3d/backdrop.webp) or, until there is one, a drawn
 * skyline of trees, pitches and buildings. */
import { useTexture } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useState } from "react";
import * as THREE from "three";

import { Pitch, PitchLines, type Quality } from "@/components/freeKick3d/Stadium";
import { daySkyTexture, groundStripsGeometry, lineProfileTexture, netTexture } from "@/components/freeKick3d/textures";

import { Mannequin } from "./Mannequin";

const BACKDROP_URL = "/training-3d/backdrop.webp";
const GRASS_URL = "/free-kick-3d/grass.webp";
const LIME = "#c6e63a";

export default function TrainingGround({ quality, fullPitch = false }: { quality: Quality; fullPitch?: boolean }) {
  return (
    <>
      <Sky />
      <Suspense fallback={<PlainMeadow />}>
        <Meadow />
        <Pitch quality={quality} time="day" />
        <PitchLines quality={quality} />
        {fullPitch && <FarHalf />}
      </Suspense>
      <Panorama full={fullPitch} />
      <BallStopNet />
      <Flag x={-19} />
      <Flag x={19} />
      <BallCart x={-8.5} z={-4.2} />
      <ConeStack x={7.6} z={-3.2} color="#f97316" />
      <ConeStack x={8.3} z={-3.6} color={LIME} />
      <ConeStack x={8.9} z={-3.0} color="#38bdf8" />
      <AgilityLadder x={-12} z={3} />
      <SpareGoal x={-15.5} z={-5.5} />
      <Bench x={14.5} z={-6.5} />
      {[0, 1, 2, 3].map((i) => (
        <Mannequin key={i} x={10.6 + i * 0.62} z={-6.8} />
      ))}
      <Hurdles x={12} z={4} />
    </>
  );
}

function Sky() {
  const tex = useMemo(() => daySkyTexture(), []);
  return (
    <mesh>
      <sphereGeometry args={[220, 24, 16]} />
      <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function PlainMeadow() {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 10]}>
      <circleGeometry args={[200, 48]} />
      <meshLambertMaterial color="#4f8a3a" />
    </mesh>
  );
}

/** The grass beyond the pitch, out to the horizon: the same tile, a shade
 * wilder and lighter, so the pitch reads as the mown part of it. */
function Meadow() {
  const grass = useTexture(GRASS_URL) as THREE.Texture;
  const tiled = useMemo(() => {
    const tex = grass.clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(70, 70);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [grass]);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 10]}>
      <circleGeometry args={[200, 64]} />
      <meshLambertMaterial map={tiled} color="#d4f0a8" />
    </mesh>
  );
}

/** The rest of a full pitch, for the goal kick: the mown grass on to the far
 * goal line (105 m), the halfway line and circle, the far box and the goal. */
const FAR_LINE = 105;
const HALF_LINE = FAR_LINE / 2;
function FarHalf() {
  const grass = useTexture(GRASS_URL) as THREE.Texture;
  const tiled = useMemo(() => {
    const tex = grass.clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(96 / 4, 58 / 4);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [grass]);
  const profile = useMemo(lineProfileTexture, []);
  const lines = useMemo(() => {
    const circle = (cx: number, cz: number, r: number, from = 0, to = Math.PI * 2): [number, number][] =>
      Array.from({ length: 65 }, (_, i) => {
        const a = from + ((to - from) * i) / 64;
        return [cx + r * Math.cos(a), cz + r * Math.sin(a)] as [number, number];
      });
    const box = (hw: number, depth: number): [number, number][] => [
      [-hw, FAR_LINE], [-hw, FAR_LINE - depth], [hw, FAR_LINE - depth], [hw, FAR_LINE],
    ];
    const arcA = Math.asin((16.5 - 11) / 9.15);
    return groundStripsGeometry(
      [
        [[-34, HALF_LINE], [34, HALF_LINE]],
        circle(0, HALF_LINE, 9.15),
        [[-34, FAR_LINE], [34, FAR_LINE]],
        [[-34, 0], [-34, FAR_LINE]],
        [[34, 0], [34, FAR_LINE]],
        box(20.16, 16.5),
        box(9.16, 5.5),
        circle(0, FAR_LINE - 11, 9.15, Math.PI + arcA, Math.PI * 2 - arcA),
      ],
      0.24,
    );
  }, []);
  useEffect(() => () => lines.dispose(), [lines]);
  const post = "#f4f4f2";
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.005, 58 + 29]} receiveShadow>
        <planeGeometry args={[96, 58]} />
        <meshLambertMaterial map={tiled} color="#e6ffc4" />
      </mesh>
      <group position-y={0.008}>
        <mesh geometry={lines}>
          <meshLambertMaterial color="#eef2ee" alphaMap={profile} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
        {[HALF_LINE, FAR_LINE - 11].map((z) => (
          <mesh key={z} rotation-x={-Math.PI / 2} position-z={z}>
            <circleGeometry args={[0.18, 20]} />
            <meshLambertMaterial color="#eef2ee" />
          </mesh>
        ))}
      </group>
      {/* The far goal. */}
      <group position={[0, 0, FAR_LINE]}>
        {[-3.66, 3.66].map((x) => (
          <mesh key={x} position={[x, 1.22, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.06, 2.44, 10]} />
            <meshStandardMaterial color={post} />
          </mesh>
        ))}
        <mesh position={[0, 2.44, 0]} rotation-z={Math.PI / 2} castShadow>
          <cylinderGeometry args={[0.06, 0.06, 7.44, 10]} />
          <meshStandardMaterial color={post} />
        </mesh>
        <mesh position={[0, 1.22, 1.6]}>
          <boxGeometry args={[7.32, 2.44, 3.2]} />
          <meshStandardMaterial color="#ffffff" transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </>
  );
}

// ---------------------------------------------------------------------------
// The far training centre.
// ---------------------------------------------------------------------------

const PANO_RADIUS = 110;
const PANO_ARC = (210 / 180) * Math.PI;
const PANO_CENTER_Z = 10;
/** About how tall (m) one copy of the picture stands at that distance. */
const PANO_HEIGHT = 40;

/** The picture if it's there, the drawn skyline otherwise. */
function Panorama({ full = false }: { full?: boolean }) {
  const drawn = useMemo(() => skylineTexture(), []);
  const [photo, setPhoto] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    new THREE.TextureLoader().load(
      BACKDROP_URL,
      (tex) => {
        if (!alive) return;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        setPhoto(tex);
      },
      undefined,
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  const tex = photo ?? drawn;
  const image = tex.image as { width: number; height: number };
  // The goal kick looks up the whole pitch: the ring closes all round, wider.
  const radius = full ? 150 : PANO_RADIUS;
  const arc = full ? Math.PI * 2 : PANO_ARC;
  const centerZ = full ? 50 : PANO_CENTER_Z;
  const arcLen = radius * arc;
  const aspect = image.width / image.height;
  const tiles = Math.max(1, Math.round(arcLen / (PANO_HEIGHT * aspect)));
  const height = arcLen / tiles / aspect;
  const map = useMemo(() => {
    const t = tex.clone();
    // Inside the cylinder u runs right → left: mirrored.
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(-tiles, 1);
    t.needsUpdate = true;
    return t;
  }, [tex, tiles]);
  // Its sky melts into ours: the top third fades out.
  const fade = useMemo(() => verticalFade(), []);
  return (
    <mesh position={[0, height / 2 - 0.6, centerZ]}>
      <cylinderGeometry args={[radius, radius, height, 96, 1, true, Math.PI - arc / 2, arc]} />
      <meshBasicMaterial map={map} alphaMap={fade} transparent side={THREE.BackSide} fog={false} toneMapped={false} depthWrite={false} />
    </mesh>
  );
}

function verticalFade() {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#000");
  g.addColorStop(0.3, "#000");
  g.addColorStop(0.55, "#fff");
  g.addColorStop(1, "#fff");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** A drawn skyline (transparent sky): poplars and oaks, the glass-and-white
 * training centre with the club's lime band, low dressing-room blocks,
 * floodlight masts and the fences of the next pitches. Tiles sideways. */
function skylineTexture() {
  const W = 2048;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ground = H * 0.86;

  // Far hills, hazy.
  ctx.fillStyle = "#9fb8a6";
  ctx.beginPath();
  ctx.moveTo(0, ground);
  for (let x = 0; x <= W; x += 32) ctx.lineTo(x, ground - 70 - Math.sin(x / 260) * 22 - Math.sin(x / 90) * 8);
  ctx.lineTo(W, ground);
  ctx.fill();

  // Tree line: overlapping crowns, a few tall poplars.
  for (let i = 0; i < 260; i++) {
    const x = rnd() * W;
    const poplar = rnd() < 0.18;
    const h = poplar ? 70 + rnd() * 50 : 30 + rnd() * 40;
    const w = poplar ? 12 + rnd() * 8 : 26 + rnd() * 30;
    const shade = 40 + Math.floor(rnd() * 35);
    ctx.fillStyle = `rgb(${shade - 10},${shade + 35},${shade - 5})`;
    ctx.beginPath();
    ctx.ellipse(x, ground - h / 2 - 8, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The training centre: two glass-and-white blocks with a lime band.
  const block = (x: number, w: number, h: number) => {
    ctx.fillStyle = "#eef1f3";
    ctx.fillRect(x, ground - h, w, h);
    ctx.fillStyle = "#5d7486";
    for (let fy = ground - h + 10; fy < ground - 12; fy += 18) ctx.fillRect(x + 8, fy, w - 16, 9);
    ctx.fillStyle = LIME;
    ctx.fillRect(x, ground - h, w, 6);
    ctx.fillStyle = "#2b3a33";
    ctx.fillRect(x - 4, ground - h - 4, w + 8, 4);
  };
  block(820, 300, 62);
  block(1140, 170, 44);
  // Low dressing rooms and a pavilion elsewhere.
  for (const [x, w] of [[260, 120], [1560, 140], [1820, 90]] as const) {
    ctx.fillStyle = "#d9d4c8";
    ctx.fillRect(x, ground - 26, w, 26);
    ctx.fillStyle = "#8a4b3a";
    ctx.fillRect(x - 6, ground - 30, w + 12, 6);
  }
  // Floodlight masts of the next pitches.
  for (const x of [120, 610, 1440, 1960]) {
    ctx.fillStyle = "#6b7378";
    ctx.fillRect(x, ground - 150, 4, 150);
    ctx.fillStyle = "#dfe6ea";
    ctx.fillRect(x - 12, ground - 158, 28, 12);
  }
  // Fences and goals of the neighbouring pitches.
  ctx.fillStyle = "rgba(40,70,52,0.55)";
  ctx.fillRect(0, ground - 14, W, 14);
  ctx.strokeStyle = "#f5f5f5";
  ctx.lineWidth = 2;
  for (const x of [400, 1350, 1700]) {
    ctx.strokeRect(x, ground - 9, 36, 9);
  }
  // The grass up to the bottom edge.
  ctx.fillStyle = "#5c9447";
  ctx.fillRect(0, ground, W, H - ground);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// Around the pitch.
// ---------------------------------------------------------------------------

/** The tall net behind the goal that keeps the balls in, on dark poles. */
function BallStopNet() {
  const W = 64;
  const H = 7;
  const tex = useMemo(() => {
    const t = netTexture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(W / 1.2, H / 0.6);
    return t;
  }, []);
  return (
    <group position={[0, 0, -11]}>
      <mesh position={[0, H / 2, 0]}>
        <planeGeometry args={[W, H]} />
        <meshBasicMaterial map={tex} color="#1d2b24" transparent opacity={0.75} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {Array.from({ length: 9 }).map((_, i) => (
        <mesh key={i} position={[-W / 2 + (i * W) / 8, H / 2, 0]} castShadow>
          <cylinderGeometry args={[0.07, 0.08, H, 8]} />
          <meshStandardMaterial color="#2d3a33" roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, H, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.04, 0.04, W, 6]} />
        <meshStandardMaterial color="#2d3a33" />
      </mesh>
    </group>
  );
}

/** A club flag: lime and black, a white «V». */
function Flag({ x }: { x: number }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#0b0f0c";
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = LIME;
    ctx.fillRect(0, 0, 256, 44);
    ctx.fillRect(0, 116, 256, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 64px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("V", 128, 82);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  return (
    <group position={[x, 0, -10]}>
      <mesh position={[0, 4.5, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.06, 9, 8]} />
        <meshStandardMaterial color="#d8dde2" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh position={[0.95 * Math.sign(-x), 8.2, 0]}>
        <planeGeometry args={[1.9, 1.2, 8, 1]} />
        <meshStandardMaterial map={tex} side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
    </group>
  );
}

/** A wire ball cart full of balls. */
function BallCart({ x, z }: { x: number; z: number }) {
  const balls = useMemo(() => {
    const out: [number, number, number][] = [];
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 18; i++) out.push([(rnd() - 0.5) * 0.85, 0.62 + rnd() * 0.32, (rnd() - 0.5) * 0.55]);
    return out;
  }, []);
  return (
    <group position={[x, 0, z]} rotation-y={0.3}>
      <mesh position={[0, 0.65, 0]}>
        <boxGeometry args={[1.1, 0.7, 0.75]} />
        <meshStandardMaterial color="#1f2937" wireframe />
      </mesh>
      {[-0.5, 0.5].map((sx) =>
        [-0.32, 0.32].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[sx, 0.15, sz]}>
            <cylinderGeometry args={[0.025, 0.025, 0.3, 6]} />
            <meshStandardMaterial color="#374151" />
          </mesh>
        )),
      )}
      {balls.map((b, i) => (
        <mesh key={i} position={b} castShadow>
          <sphereGeometry args={[0.11, 14, 10]} />
          <meshStandardMaterial color={i % 4 === 0 ? LIME : "#f4f4f5"} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

function ConeStack({ x, z, color }: { x: number; z: number; color: string }) {
  return (
    <group position={[x, 0, z]}>
      {Array.from({ length: 6 }).map((_, i) => (
        <mesh key={i} position={[0, 0.1 + i * 0.03, 0]} castShadow>
          <coneGeometry args={[0.13, 0.2, 14, 1, true]} />
          <meshStandardMaterial color={color} roughness={0.55} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

function AgilityLadder({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.01, z]} rotation-y={0.15}>
      {[-0.25, 0.25].map((sx) => (
        <mesh key={sx} position={[sx, 0, 0]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.03, 4.5]} />
          <meshBasicMaterial color="#111827" />
        </mesh>
      ))}
      {Array.from({ length: 10 }).map((_, i) => (
        <mesh key={i} position={[0, 0.005, -2.25 + i * 0.5]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.52, 0.05]} />
          <meshBasicMaterial color="#facc15" />
        </mesh>
      ))}
    </group>
  );
}

function Hurdles({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]} rotation-y={-0.2}>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} position={[0, 0, i * 0.9]}>
          {[-0.3, 0.3].map((sx) => (
            <mesh key={sx} position={[sx, 0.12, 0]}>
              <boxGeometry args={[0.03, 0.24, 0.03]} />
              <meshStandardMaterial color="#f97316" />
            </mesh>
          ))}
          <mesh position={[0, 0.23, 0]}>
            <boxGeometry args={[0.62, 0.03, 0.03]} />
            <meshStandardMaterial color="#f97316" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A spare small goal standing by. */
function SpareGoal({ x, z }: { x: number; z: number }) {
  const half = 0.9;
  const h = 0.9;
  return (
    <group position={[x, 0, z]} rotation-y={0.6}>
      {[-half, half].map((px) => (
        <mesh key={px} position={[px, h / 2, 0]}>
          <cylinderGeometry args={[0.035, 0.035, h, 8]} />
          <meshStandardMaterial color="#e5e7eb" />
        </mesh>
      ))}
      <mesh position={[0, h, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.035, 0.035, half * 2, 8]} />
        <meshStandardMaterial color="#e5e7eb" />
      </mesh>
      <mesh position={[0, h / 2, -0.7]}>
        <planeGeometry args={[half * 2, h]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.25} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** A bench with a crate of water bottles. */
function Bench({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]} rotation-y={-0.35}>
      <mesh position={[0, 0.45, 0]} castShadow>
        <boxGeometry args={[2.2, 0.06, 0.4]} />
        <meshStandardMaterial color="#1f2937" roughness={0.6} />
      </mesh>
      {[-0.95, 0.95].map((sx) => (
        <mesh key={sx} position={[sx, 0.22, 0]}>
          <boxGeometry args={[0.06, 0.45, 0.36]} />
          <meshStandardMaterial color="#9ca3af" />
        </mesh>
      ))}
      <mesh position={[0.4, 0.13, 0.55]} castShadow>
        <boxGeometry args={[0.45, 0.26, 0.32]} />
        <meshStandardMaterial color={LIME} roughness={0.7} />
      </mesh>
      {Array.from({ length: 6 }).map((_, i) => (
        <mesh key={i} position={[0.25 + (i % 3) * 0.15, 0.36, 0.48 + Math.floor(i / 3) * 0.14]}>
          <cylinderGeometry args={[0.035, 0.035, 0.22, 8]} />
          <meshStandardMaterial color="#e0f2fe" transparent opacity={0.85} roughness={0.2} />
        </mesh>
      ))}
    </group>
  );
}
