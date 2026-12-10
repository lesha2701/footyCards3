import { useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import * as THREE from "three";

import {
  PITCH_DEPTH,
  PITCH_WIDTH,
  PITCH_Z0,
  daySkyTexture,
  groundStripsGeometry,
  ledTexture,
  lineProfileTexture,
  pitchOverlayTexture,
  skyTexture,
} from "./textures";

export type Quality = "high" | "low";

/** Under the floodlights (the free kick) or in the afternoon sun. */
export type MatchTime = "night" | "day";

/** 0 = calm crowd, 1 = a goal just went in (decays in the scene). */
export type Hype = MutableRefObject<number>;

/** Art generated for the prototype (public/free-kick-3d, webp). */
const ASSETS = {
  stands: "/free-kick-3d/stands.webp",
  fans: "/free-kick-3d/fans.webp",
  grass: "/free-kick-3d/grass.webp",
  led: "/free-kick-3d/led.webp",
};

/** The stadium: sky, pitch, a crowd panorama for the stands, a few close
 * rows of live fans that celebrate (the hybrid: the panorama gives the
 * density, the sprites the reaction), LED boards. Images load lazily; until they do,
 * a plain pitch and the sky stand in. */
export function Stadium({ quality, hype, time = "night" }: { quality: Quality; hype: Hype; time?: MatchTime }) {
  return (
    <>
      <Sky time={time} />
      <StandsBase time={time} />
      <Suspense fallback={<PlainPitch quality={quality} />}>
        <Pitch quality={quality} time={time} />
        <PitchLines quality={quality} />
        <Backdrop />
        <FanSection quality={quality} hype={hype} time={time} />
        <LedBoards hype={hype} />
      </Suspense>
    </>
  );
}

/** The ground beyond the pitch, out to the stands: dark concrete. Without
 * it a ball flying high (the camera climbing after it) showed the empty
 * gap between the boards and the panorama as a grey band. */
function StandsBase({ time }: { time: MatchTime }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.03, BACKDROP_CENTER_Z]}>
      <circleGeometry args={[BACKDROP_RADIUS + 4, 64]} />
      <meshBasicMaterial color={time === "day" ? "#3c443c" : "#0a100c"} />
    </mesh>
  );
}

function Sky({ time }: { time: MatchTime }) {
  const tex = useMemo(() => (time === "day" ? daySkyTexture() : skyTexture()), [time]);
  return (
    <mesh>
      <sphereGeometry args={[160, 24, 16]} />
      <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

const PITCH_CENTER: [number, number, number] = [0, 0, PITCH_Z0 + PITCH_DEPTH / 2];

function PlainPitch({ quality }: { quality: Quality }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={PITCH_CENTER} receiveShadow={quality === "high"}>
      <planeGeometry args={[PITCH_WIDTH, PITCH_DEPTH]} />
      <meshLambertMaterial color="#2c8a47" />
    </mesh>
  );
}

/** Tiled grass photo, plus a transparent layer on top with the mowing
 * stripes and the markings (crisp at any distance, independent of the tile). */
export function Pitch({ quality, time }: { quality: Quality; time: MatchTime }) {
  const grass = useTexture(ASSETS.grass, (t) => {
    const tex = t as THREE.Texture;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(PITCH_WIDTH / 4, PITCH_DEPTH / 4);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
  });
  // In the sun the mowing shows as it does on TV: bold, both ways.
  const overlay = useMemo(() => pitchOverlayTexture(time === "day" ? 0.16 : 0.08), [time]);
  const shadows = quality === "high";
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={PITCH_CENTER} receiveShadow={shadows}>
        <planeGeometry args={[PITCH_WIDTH, PITCH_DEPTH]} />
        {/* The tile is already a muted night green: only a touch of warmth
            off at night, a fresh yellow-green in the sun. */}
        <meshLambertMaterial map={grass} color={time === "day" ? "#e6ffc4" : "#eafbe4"} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[PITCH_CENTER[0], 0.004, PITCH_CENTER[2]]} receiveShadow={shadows}>
        <planeGeometry args={[PITCH_WIDTH, PITCH_DEPTH]} />
        <meshLambertMaterial map={overlay} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
    </>
  );
}

/** The markings as flat geometry just above the grass: sharp at any
 * distance (as a texture across the pitch they'd blur near the camera).
 * The goal line runs along z = 0; the box opens towards +z (the kicker). */
const LINE_W = 0.12;
const LINE_Y = 0.008;
const PENALTY_ARC_ANGLE = Math.asin((16.5 - 11) / 9.15);

export function PitchLines({ quality }: { quality: Quality }) {
  const profile = useMemo(lineProfileTexture, []);
  const geometry = useMemo(() => {
    const box = (hw: number, depth: number): [number, number][] => [
      [-hw, 0],
      [-hw, depth],
      [hw, depth],
      [hw, 0],
    ];
    // The D: the part of the 9.15 m circle round the spot outside the box.
    const arc: [number, number][] = [];
    for (let i = 0; i <= 48; i++) {
      const a = PENALTY_ARC_ANGLE + (i / 48) * (Math.PI - 2 * PENALTY_ARC_ANGLE);
      arc.push([9.15 * Math.cos(a), 11 + 9.15 * Math.sin(a)]);
    }
    // The strip is twice the line's width: the line is its middle half.
    return groundStripsGeometry(
      [[[-PITCH_WIDTH / 2, 0], [PITCH_WIDTH / 2, 0]], box(20.16, 16.5), box(9.16, 5.5), arc],
      LINE_W * 2,
    );
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const shadows = quality === "high";
  return (
    <group position-y={LINE_Y}>
      <mesh geometry={geometry} receiveShadow={shadows}>
        <meshLambertMaterial
          color="#eef2ee"
          alphaMap={profile}
          transparent
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-z={11} receiveShadow={shadows}>
        <circleGeometry args={[0.15, 24]} />
        <meshLambertMaterial color="#eef2ee" depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
    </group>
  );
}

/** The stands: an arc of a cylinder around the goal end, seen from the
 * inside, papered with the crowd panorama. Stretched once over the arc the
 * people would come out three times life size, so the picture is laid
 * three times (stands.webp is cut to tile seamlessly: the flags at its
 * edges trimmed, the ends crossfaded). Its grey board line at the bottom
 * is cut off: it showed between the live fans as a grey patch. */
const BACKDROP_RADIUS = 82;
const BACKDROP_ARC = (150 / 180) * Math.PI;
const BACKDROP_CENTER_Z = 18;
const BACKDROP_TILES = 3;
/** The share of stands.webp's height taken by that board line. */
const BACKDROP_BOARD = 0.07;

function Backdrop() {
  const tex = useTexture(ASSETS.stands, (t) => {
    const tex = t as THREE.Texture;
    // Seen from inside the cylinder the u axis runs right → left: mirror it.
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.x = -BACKDROP_TILES;
    tex.offset.y = BACKDROP_BOARD;
    tex.repeat.y = 1 - BACKDROP_BOARD;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.SRGBColorSpace;
  });
  const image = tex.image as { width: number; height: number };
  const height = (BACKDROP_RADIUS * BACKDROP_ARC * image.height * (1 - BACKDROP_BOARD)) / (image.width * BACKDROP_TILES);
  return (
    <mesh position={[0, height / 2 - 1.5, BACKDROP_CENTER_Z]}>
      <cylinderGeometry
        args={[BACKDROP_RADIUS, BACKDROP_RADIUS, height, 48, 1, true, Math.PI - BACKDROP_ARC / 2, BACKDROP_ARC]}
      />
      <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} toneMapped={false} depthWrite={false} />
    </mesh>
  );
}

/** Supporters right behind the boards, cut from a 4×4 sprite sheet: one
 * instanced draw call, the cell picked per instance and the bobbing done
 * in the vertex shader — no per-frame CPU work. They jump on a goal. */
function FanSection({ quality, hype, time }: { quality: Quality; hype: Hype; time: MatchTime }) {
  const sheet = useTexture(ASSETS.fans, (t) => {
    (t as THREE.Texture).colorSpace = THREE.SRGBColorSpace;
  });
  const mesh = useRef<THREE.InstancedMesh>(null);
  // Just the front rows: the panorama behind is the rest of the crowd.
  const rows = quality === "high" ? 3 : 2;
  const fans = useMemo(() => {
    const out: { x: number; y: number; z: number; cell: number; scale: number }[] = [];
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let r = 0; r < rows; r++) {
      const cols = 46 + r * 4;
      for (let c = 0; c < cols; c++) {
        if (rnd() < 0.12) continue; // a few empty seats
        const x = -24 - r * 2 + ((c + 0.5 + (rnd() - 0.5) * 0.5) / cols) * (48 + r * 4);
        out.push({ x, y: 0.55 + r * 0.55, z: -6.6 - r * 0.85, cell: Math.floor(rnd() * 16), scale: 0.95 + rnd() * 0.2 });
      }
    }
    return out;
  }, [rows]);

  const material = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: sheet, alphaTest: 0.5, color: time === "day" ? "#f2f2f2" : "#c9cbd6" });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uHype = { value: 0 };
      m.userData.shader = shader;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float aCell;\nuniform float uTime;\nuniform float uHype;",
        )
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>
          vMapUv = (vMapUv + vec2(mod(aCell, 4.0), 3.0 - floor(aCell / 4.0))) / 4.0;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float ph = float(gl_InstanceID) * 1.618;
          float sway = sin(uTime * (1.4 + fract(ph) * 1.4) + ph * 6.0);
          float jump = abs(sin(uTime * (6.5 + fract(ph * 3.1) * 3.0) + ph * 9.0));
          transformed.y += sway * 0.025 + jump * uHype * 0.4;`,
        );
    };
    return m;
  }, [sheet, time]);

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute("aCell", new THREE.InstancedBufferAttribute(new Float32Array(fans.map((f) => f.cell)), 1));
    return g;
  }, [fans]);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new THREE.Object3D();
    fans.forEach((f, i) => {
      o.position.set(f.x, f.y, f.z);
      o.scale.setScalar(f.scale);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [fans]);

  useFrame((state) => {
    const shader = material.userData.shader as { uniforms: Record<string, { value: number }> } | undefined;
    if (!shader) return;
    shader.uniforms.uTime.value = state.clock.getElapsedTime();
    shader.uniforms.uHype.value = hype.current;
  });

  return (
    <>
      <instancedMesh key={fans.length} ref={mesh} args={[geometry, material, fans.length]} frustumCulled={false} />
      {/* Their terrace: dark steps behind them, so an empty seat or the gap
          under the panorama shows the stand, not whatever is far behind. */}
      <mesh position={[0, 0.85, -6.6 - rows * 0.85]}>
        <planeGeometry args={[60, 1.7]} />
        <meshBasicMaterial color={time === "day" ? "#2e343b" : "#0b120e"} fog={false} />
      </mesh>
    </>
  );
}

/** LED boards behind the goal line, scrolling; on a goal they flash «ГОЛ!». */
function LedBoards({ hype }: { hype: Hype }) {
  const BOARD = 60;
  const brand = useTexture(ASSETS.led, (t) => {
    const tex = t as THREE.Texture;
    const image = tex.image as { width: number; height: number };
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(BOARD / (image.width / image.height), 1);
    tex.colorSpace = THREE.SRGBColorSpace;
  });
  const goal = useMemo(() => {
    const tex = ledTexture("ГОЛ!", "#c6e63a");
    tex.repeat.set(BOARD / 16, 1);
    return tex;
  }, []);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((_, delta) => {
    const m = mat.current;
    if (!m) return;
    const celebrating = hype.current > 0.3;
    const tex = celebrating ? goal : brand;
    if (m.map !== tex) {
      m.map = tex;
      m.needsUpdate = true;
    }
    tex.offset.x = (tex.offset.x + delta * (celebrating ? 0.6 : 0.08)) % 1;
  });
  return (
    <mesh position={[0, 0.5, -5]}>
      <boxGeometry args={[BOARD, 1, 0.15]} />
      <meshBasicMaterial ref={mat} map={brand} toneMapped={false} />
    </mesh>
  );
}
