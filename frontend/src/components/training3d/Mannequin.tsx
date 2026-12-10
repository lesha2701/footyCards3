/** A training mannequin (the free-kick dummy): a flat yellow figure on a
 * pole in a weighted base. `hitAt` (scene clock, s): it rocks on its
 * spring from then — beaten by a feint, or knocked by the ball. */
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

function silhouette() {
  const s = new THREE.Shape();
  // From the left foot round to the right; the head is its own circle.
  s.moveTo(-0.2, 0);
  s.lineTo(-0.12, 0);
  s.lineTo(-0.06, 0.62);
  s.lineTo(0.06, 0.62);
  s.lineTo(0.12, 0);
  s.lineTo(0.2, 0);
  s.lineTo(0.17, 0.75);
  s.lineTo(0.27, 1.22);
  s.quadraticCurveTo(0.27, 1.42, 0.1, 1.44);
  s.lineTo(-0.1, 1.44);
  s.quadraticCurveTo(-0.27, 1.42, -0.27, 1.22);
  s.lineTo(-0.17, 0.75);
  s.closePath();
  return s;
}

export function Mannequin({
  x, z, color = "#facc15", hitAt = null, side = 1, rotY = 0,
}: { x: number; z: number; color?: string; hitAt?: number | null; side?: number; rotY?: number }) {
  const body = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(silhouette(), { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
    g.translate(0, 0.32, -0.025);
    return g;
  }, []);
  const tilt = useRef<THREE.Group>(null);
  useFrame((state) => {
    const g = tilt.current;
    if (!g) return;
    if (hitAt === null) {
      g.rotation.z = 0;
      return;
    }
    const t = state.clock.getElapsedTime() - hitAt;
    g.rotation.z = t < 0 ? 0 : -side * 0.32 * Math.exp(-3 * t) * Math.sin(11 * t + 0.3);
  });
  return (
    <group position={[x, 0, z]} rotation-y={rotY}>
      {/* Weighted base. */}
      <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.2, 0.24, 0.08, 20]} />
        <meshStandardMaterial color="#111827" roughness={0.7} />
      </mesh>
      <group ref={tilt} position={[0, 0.08, 0]}>
        <mesh position={[0, 0.16, 0]} castShadow>
          <cylinderGeometry args={[0.025, 0.025, 0.32, 8]} />
          <meshStandardMaterial color="#374151" metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh geometry={body} castShadow>
          <meshStandardMaterial color={color} roughness={0.45} />
        </mesh>
        <mesh position={[0, 1.88, 0]} castShadow>
          <sphereGeometry args={[0.13, 18, 14]} />
          <meshStandardMaterial color={color} roughness={0.45} />
        </mesh>
        {/* A dark band across the chest: the club's training kit. */}
        <mesh position={[0, 1.42, 0.04]}>
          <planeGeometry args={[0.42, 0.06]} />
          <meshStandardMaterial color="#111827" />
        </mesh>
      </group>
    </group>
  );
}
