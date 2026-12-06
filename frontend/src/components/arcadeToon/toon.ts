/** The cartoon look of «Мульт-аркада»: flat colours in three bands of light
 * (cel shading) and a black ink line round everything (the inverted hull: a
 * copy of the mesh, blown out along its normals, drawn from the back). Parts
 * are built from primitives painted with vertex colours and merged, so a whole
 * limb or head is one mesh and one outline. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

let ramp: THREE.DataTexture | null = null;

/** Three bands: shadow, mid, lit. */
function gradient(): THREE.DataTexture {
  if (ramp) return ramp;
  ramp = new THREE.DataTexture(new Uint8Array([105, 105, 105, 255, 185, 185, 185, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();

/** The cel material: of one colour, or white over the vertex colours. */
export function toon(color: string | null = null): THREE.MeshToonMaterial {
  const key = color ?? "vertex";
  let m = toonCache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color: color ?? "#ffffff", vertexColors: color === null, gradientMap: gradient() });
    toonCache.set(key, m);
  }
  return m;
}

const inkCache = new Map<string, THREE.ShaderMaterial>();

/** The ink line: `width` metres out at the object, a touch more the further it is. */
export function ink(width = 0.03, color = "#1a1020"): THREE.ShaderMaterial {
  const key = `${width}|${color}`;
  let m = inkCache.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uW: { value: width }, uC: { value: new THREE.Color(color) } },
      vertexShader: `
        uniform float uW;
        void main() {
          vec4 p = vec4(position, 1.0);
          vec3 n = normal;
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
            n = mat3(instanceMatrix) * n;
          #endif
          vec4 mv = modelViewMatrix * p;
          vec3 nv = normalize(normalMatrix * n);
          mv.xyz += nv * (uW + -mv.z * 0.0016);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: "uniform vec3 uC; void main() { gl_FragColor = vec4(uC, 1.0); }",
    });
    inkCache.set(key, m);
  }
  return m;
}

/** A primitive painted one colour, moved into place: a piece for `merge`. */
export function paint(g: THREE.BufferGeometry, color: string, at?: { p?: [number, number, number]; s?: [number, number, number]; r?: [number, number, number] }): THREE.BufferGeometry {
  if (at) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(at.p ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(at.r ?? [0, 0, 0]))),
      new THREE.Vector3(...(at.s ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
  }
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  // Only what every piece has, so they merge.
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
  return g;
}

/** Pieces as one geometry. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const indexed = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const g = mergeGeometries(indexed, false)!;
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}

/** A mesh with its ink line, as one object. */
export function inked(geo: THREE.BufferGeometry, mat: THREE.Material = toon(), width = 0.03): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat));
  const line = new THREE.Mesh(geo, ink(width));
  g.add(line);
  return g;
}

/** A five-pointed star in the plane, for the stunned and for the sky. */
export function starShape(r = 1, inner = 0.45): THREE.Shape {
  const s = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const l = k % 2 ? r * inner : r;
    if (k === 0) s.moveTo(Math.cos(a) * l, Math.sin(a) * l);
    else s.lineTo(Math.cos(a) * l, Math.sin(a) * l);
  }
  s.closePath();
  return s;
}

/** A canvas drawn once, as a texture. */
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
