/** The things on the sand, drawn: a watermelon, a rubber duck, the crab. Small
 * procedural meshes (no files), bobbing so they catch the eye. */
import * as THREE from "three";

import { Item, type MatchState } from "@/lib/pigball/core";

const mat = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra });

function melon(): THREE.Group {
  const g = new THREE.Group();
  const rind = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14).scale(1.25, 0.9, 1), mat("#2f9e3a"));
  rind.position.y = 0.38;
  g.add(rind);
  // Stripes: thin dark bands round it.
  for (let i = 0; i < 6; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.405, 0.025, 6, 28), mat("#1d6b25"));
    band.scale.set(1.25, 0.9, 1);
    band.rotation.y = (i / 6) * Math.PI;
    band.position.y = 0.38;
    g.add(band);
  }
  // A slice cut out on top, red with pips.
  const slice = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), mat("#ff3b55", { emissive: "#7a0010", emissiveIntensity: 0.3 }));
  slice.rotation.x = -Math.PI / 2;
  slice.position.y = 0.745;
  g.add(slice);
  for (let i = 0; i < 5; i++) {
    const pip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), mat("#1a1a1a"));
    const a = (i / 5) * Math.PI * 2;
    pip.position.set(Math.cos(a) * 0.15, 0.75, Math.sin(a) * 0.15);
    g.add(pip);
  }
  return g;
}

function duck(): THREE.Group {
  const g = new THREE.Group();
  const yellow = mat("#ffd400", { emissive: "#5a4500", emissiveIntensity: 0.25 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.38, 18, 12).scale(1.3, 0.85, 1), yellow);
  body.position.y = 0.32;
  g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 10).rotateZ(Math.PI / 2 + 0.7), yellow);
  tail.position.set(-0.5, 0.48, 0);
  g.add(tail);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), yellow);
  head.position.set(0.3, 0.78, 0);
  g.add(head);
  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8).scale(1.4, 0.5, 1), mat("#ff7a00"));
  beak.position.set(0.53, 0.74, 0);
  g.add(beak);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat("#111111"));
    eye.position.set(0.44, 0.85, side * 0.13);
    g.add(eye);
  }
  return g;
}

function crab(): THREE.Group {
  const g = new THREE.Group();
  const red = mat("#ff4a2a", { emissive: "#5a0a00", emissiveIntensity: 0.25 });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 10).scale(1.3, 0.55, 1), red);
  shell.position.y = 0.22;
  g.add(shell);
  // Eyes on stalks.
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 6), red);
    stalk.position.set(0.12, 0.42, side * 0.1);
    g.add(stalk);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat("#ffffff"));
    eye.position.set(0.13, 0.52, side * 0.1);
    g.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mat("#111111"));
    pupil.position.set(0.18, 0.53, side * 0.1);
    g.add(pupil);
    // Claws: up, open, a menace.
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 6).rotateX(side * 0.9), red);
    arm.position.set(0.25, 0.32, side * 0.32);
    g.add(arm);
    const claw = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8).scale(1, 0.7, 0.6), red);
    claw.position.set(0.32, 0.45, side * 0.45);
    g.add(claw);
    // Legs.
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 5).rotateX(side * 1.1), red);
      leg.position.set(-0.15 + k * 0.12, 0.12, side * 0.36);
      g.add(leg);
    }
  }
  return g;
}

export type Props = { group: THREE.Group; update: (s: MatchState, time: number) => void; dispose: () => void };

export function makeProps(): Props {
  const group = new THREE.Group();
  const melons = [melon()], ducks = [duck()];
  const theCrab = crab();
  for (const m of [...melons, ...ducks, theCrab]) {
    m.visible = false;
    group.add(m);
  }
  return {
    group,
    update(s, time) {
      let mi = 0, di = 0;
      for (const m of melons) m.visible = false;
      for (const d of ducks) d.visible = false;
      for (const it of s.items) {
        const g = it.kind === Item.Melon ? melons[mi++] : ducks[di++];
        if (!g) continue;
        g.visible = true;
        // It pops up when it comes, and blinks before it goes.
        const born = Math.min(1, (12 * 60 - it.left) / 15);
        const blink = it.left < 120 && Math.floor(it.left / 8) % 2 === 0;
        g.visible = !blink;
        g.scale.setScalar(born * (1 + Math.sin(time * 6) * 0.05));
        g.position.set(it.x, Math.abs(Math.sin(time * 3)) * 0.15, it.z);
        g.rotation.y = time * 1.2;
      }
      const c = s.crab;
      theCrab.visible = c.on;
      if (c.on) {
        theCrab.position.set(c.x, Math.abs(Math.sin(time * 18)) * 0.04, c.z);
        // Sideways, as crabs go: he faces along the pitch and walks across it.
        theCrab.rotation.z = Math.sin(time * 18) * 0.08;
      }
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
    },
  };
}
