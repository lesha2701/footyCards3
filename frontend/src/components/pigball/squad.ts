/** Everyone on the pitch as instanced meshes: the full model for who's near
 * the camera, the light one for the rest, the light one again flattened on
 * the grass for the sun's shadows. A pose is two rows of the bake and a blend. */
import * as THREE from "three";

import { SHIRT_INK_DARK, SHIRT_INK_LIGHT, SHIRT_NUMBER_GLSL, digitAtlas, inkOn } from "@/components/career/goal3d/shirtNumber";

import { PLAYERS } from "@/lib/pigball/core";

import type { Baked, Merged, Pose } from "./baked";
import { PART_DARK, PART_WHITE } from "./pig";
import { SUN } from "./stadium";

/** Four a side, no referee on the beach. */
export const PEOPLE = PLAYERS;

const head = (b: Baked) => /* glsl */ `
uniform highp sampler2D uBake;
attribute vec4 aBones;
attribute vec4 aWeights;
attribute float aPart;
attribute vec4 aPose;
attribute vec4 aPoseW;
const int MC_COLUMNS = ${b.columns};
const int MC_FRAME = ${b.texture.image.width / b.columns};
mat4 mcBone(int row, int b) {
  ivec2 at = ivec2((row % MC_COLUMNS) * MC_FRAME + b * 3, row / MC_COLUMNS);
  vec4 a = texelFetch(uBake, at, 0);
  vec4 c = texelFetch(uBake, at + ivec2(1, 0), 0);
  vec4 d = texelFetch(uBake, at + ivec2(2, 0), 0);
  return mat4(a.x, c.x, d.x, 0., a.y, c.y, d.y, 0., a.z, c.z, d.z, 0., a.w, c.w, d.w, 1.);
}
mat4 mcPose(int b) {
  mat4 m = mcBone(int(aPose.x + .5), b) * aPoseW.x;
  if (aPoseW.y > 0.) m += mcBone(int(aPose.y + .5), b) * aPoseW.y;
  if (aPoseW.z > 0.) m += mcBone(int(aPose.z + .5), b) * aPoseW.z;
  if (aPoseW.w > 0.) m += mcBone(int(aPose.w + .5), b) * aPoseW.w;
  return m;
}
mat4 mcSkin() {
  mat4 s = mat4(0.);
  for (int k = 0; k < 4; k++) if (aWeights[k] > 0.) s += mcPose(int(aBones[k] + .5)) * aWeights[k];
  return s;
}
`;

function geometryOf(m: Merged): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute("aBones", new THREE.BufferAttribute(m.bones, 4));
  g.setAttribute("aWeights", new THREE.BufferAttribute(m.weights, 4));
  g.setAttribute("aPart", new THREE.BufferAttribute(m.part, 1));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.computeVertexNormals();
  return g;
}

export type Kit = { shirt: string; shorts: string; socks: string };
/** `strong`: the tone goes on in full (the boars' brown over the piglet's pink texture). */
export type Look = { kit: Kit; skin: string; hair: string; bald?: boolean; strong?: boolean; number: number };
/** Who plays: piglets and boars (cartoon heads, flat skin), footballers or wolf cubs (Meshy
 * models as they are; the cubs' fur keeps its own colour). */
export type Breed = "pigs" | "people" | "wolves" | "sharks" | "bees" | "girls" | "penaldo" | "blondes" | "paras" | "bears" | "ninjas" | "hippos";
export const BREEDS: readonly Breed[] = ["pigs", "people", "wolves", "sharks", "bees", "girls", "penaldo", "blondes", "paras", "bears", "ninjas", "hippos"];

/** Per-instance data of one mesh (an instance slot can hold anyone). */
type Layer = { mesh: THREE.InstancedMesh; pose: THREE.InstancedBufferAttribute; poseW: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute };

/** Colours per person: skin, shirt, shorts, socks, hair, then his number and its
 * ink. In a texture, not in attributes: phones allow 16 of those, and a matrix
 * alone takes four. */
function lookTexture(looks: Look[], cartoon: boolean) {
  const data = new Float32Array(looks.length * 6 * 4);
  looks.forEach((l, i) => {
    [cartoon || l.strong ? skinTone(l.skin) : humanTone(l.skin), tint(l.kit.shirt, 1.18), tint(l.kit.shorts, 1.18), tint(l.kit.socks, 1.18), tint(l.hair)].forEach((c, k) => {
      data.set([c.r, c.g, c.b, 1], (i * 6 + k) * 4);
    });
    data.set([l.number, inkOn(l.kit.shirt), 0, 1], (i * 6 + 5) * 4);
  });
  const t = new THREE.DataTexture(data, 6, looks.length, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

function layer(merged: Merged, baked: Baked, map: THREE.Texture | null, hairMap: THREE.Texture | null, looks: THREE.Texture, cartoon: boolean, hairGain: number): Layer {
  const geo = geometryOf(merged);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const poseW = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aPose", pose);
  geo.setAttribute("aPoseW", poseW);
  geo.setAttribute("aLook", look);

  const mat = new THREE.MeshLambertMaterial({ map });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBake = { value: baked.texture };
    sh.uniforms.uLooks = { value: looks };
    sh.uniforms.uHairMap = { value: hairMap };
    sh.uniforms.uDigits = { value: digitAtlas() };
    sh.vertexShader = (`${head(baked)}uniform highp sampler2D uLooks; attribute float aLook;
varying vec3 vMcTint; varying float vMcHair; varying vec2 vMcShirt; varying float vMcFlat;
` + sh.vertexShader)
      .replace("#include <beginnormal_vertex>", "mat4 mcS = mcSkin();\nvec3 objectNormal = normalize(mat3(mcS) * vec3(normal));")
      .replace("#include <begin_vertex>", `vec3 transformed = (mcS * vec4(position, 1.)).xyz;
        vMcTint = aPart < 4.5 ? texelFetch(uLooks, ivec2(int(aPart + .5), int(aLook + .5)), 0).rgb : aPart > ${PART_WHITE - 0.5} ? vec3(1.) : aPart > ${PART_DARK - 0.5} ? vec3(.08, .04, .05) : vec3(1.);
        // A cartoon's skin and eyes are flat colour: the human texture stays off them.
        vMcFlat = ${cartoon ? `aPart < .5 || aPart > ${PART_DARK - 0.5} ? 1. : 0.` : "0."};
        vMcHair = aPart > 3.5 && aPart < 4.5 ? 1. : 0.;
        vMcShirt = aPart > .5 && aPart < 1.5 ? texelFetch(uLooks, ivec2(5, int(aLook + .5)), 0).rg : vec2(-1., 0.);`);
    sh.fragmentShader = (`uniform sampler2D uHairMap;
varying vec3 vMcTint; varying float vMcHair; varying vec2 vMcShirt; varying float vMcFlat;
${SHIRT_NUMBER_GLSL}` + sh.fragmentShader).replace(
      "#include <map_fragment>",
      `diffuseColor *= shirtCloth(map, vMapUv, vMcShirt.x);
       if (vMcHair > .5) diffuseColor.rgb = texture2D(uHairMap, vMapUv).rgb * ${hairGain.toFixed(2)};
       diffuseColor.rgb *= vMcTint;
       if (vMcFlat > .5) diffuseColor.rgb = vMcTint * .82;
       diffuseColor.rgb = mix(diffuseColor.rgb, vMcShirt.y > .5 ? ${SHIRT_INK_LIGHT} : ${SHIRT_INK_DARK}, shirtInk(vMapUv, vMcShirt.x));`,
    );
    // The nicer look: a touch more colour (no edge light: it powdered them white).
    if (NICE) sh.fragmentShader = sh.fragmentShader.replace(
      "#include <opaque_fragment>",
      `outgoingLight = mix(vec3(dot(outgoingLight, vec3(.299, .587, .114))), outgoingLight, 1.15);
       #include <opaque_fragment>`,
    );
  };
  mat.customProgramCacheKey = () => (cartoon ? "pigball-player" : `pigball-footballer-${hairGain}`) + (NICE ? "-nice2" : "");
  // Sharper texture on the slanting view of the pitch.
  if (map) map.anisotropy = Math.max(map.anisotropy, 8);
  const mesh = new THREE.InstancedMesh(geo, mat, PEOPLE);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return { mesh, pose, poseW, look };
}

export type Squad = {
  group: THREE.Group;
  /** Place someone. `near`: draw him in full detail. */
  set: (i: number, x: number, y: number, z: number, yaw: number, pose: Pose, near: boolean, roll?: number, pitch?: number) => void;
  commit: () => void;
  dispose: () => void;
  shadow: THREE.InstancedMesh;
};

const tint = (s: string, k = 1) => new THREE.Color(s).multiplyScalar(k);
/** The skin's texture is human skin: a pig's tone goes on strongly. */
const skinTone = (s: string) => new THREE.Color(s);
/** A footballer's skin is painted on the texture already: only part of the tone goes on. */
const humanTone = (s: string) => new THREE.Color(s).lerp(new THREE.Color("#ffffff"), 0.4);

/** The players' nicer look (an edge light, more colour); `?look=old` on the dev stand: the plain one, to compare. */
const NICE = !(import.meta.env.DEV && typeof location !== "undefined" && /[?&]look=old/.test(location.search));

/** `cartoon`: the old pig built onto the footballer (flat skin), not a Meshy model. */
export function makeSquad(near: Merged, far: Merged, baked: Baked, map: THREE.Texture | null, hairMap: THREE.Texture | null, looks: Look[], breed: Breed = "pigs", cartoon = breed === "pigs", size = 1): Squad {
  const lookMap = lookTexture(looks, cartoon);
  // The cubs' fur (the "hair" part included) is drawn as painted, not lightened.
  const hairGain = breed === "people" || breed === "girls" || breed === "penaldo" || breed === "blondes" || breed === "paras" ? 1.6 : 1;
  const full = layer(near, baked, map, hairMap, lookMap, cartoon, hairGain);
  const light = layer(far, baked, map, hairMap, lookMap, cartoon, hairGain);
  const shadowMat = new THREE.MeshBasicMaterial({ color: "#5a4022", transparent: true, opacity: 0.34, depthFunc: THREE.LessDepth });
  shadowMat.onBeforeCompile = (sh) => {
    sh.uniforms.uBake = { value: baked.texture };
    sh.uniforms.uSun = { value: SUN };
    sh.vertexShader = (`${head(baked)}uniform vec3 uSun;\n` + sh.vertexShader)
      .replace("#include <begin_vertex>", "vec3 transformed = (mcSkin() * vec4(position, 1.)).xyz;")
      .replace("#include <project_vertex>", `vec4 mvPosition = instanceMatrix * vec4(transformed, 1.);
        mvPosition.xz -= uSun.xz / uSun.y * mvPosition.y;
        mvPosition.y = .015;
        mvPosition = viewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
  };
  shadowMat.customProgramCacheKey = () => "pigball-shadow";
  // Everybody of this squad is here, whichever detail he's drawn in.
  const shadowPose = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const shadowPoseW = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const shadowGeo = light.mesh.geometry.clone();
  shadowGeo.setAttribute("aPose", shadowPose);
  shadowGeo.setAttribute("aPoseW", shadowPoseW);
  const shadow = new THREE.InstancedMesh(shadowGeo, shadowMat, PEOPLE);
  shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadow.frustumCulled = false;
  shadow.renderOrder = 1;
  const group = new THREE.Group();
  group.add(full.mesh, light.mesh, shadow);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(size, size, size);
  let nFull = 0, nLight = 0, nShadow = 0;
  return {
    group, shadow,
    set: (i, x, y, z, yaw, pose, close, roll = 0, pitch = 0) => {
      q.setFromEuler(e.set(pitch, yaw, roll, "YXZ"));
      m.compose(p.set(x, y, z), q, one);
      const l = close ? full : light;
      const at = close ? nFull++ : nLight++;
      l.mesh.setMatrixAt(at, m);
      l.pose.setXYZW(at, pose.r[0], pose.r[1], pose.r[2], pose.r[3]);
      l.poseW.setXYZW(at, pose.w[0], pose.w[1], pose.w[2], pose.w[3]);
      l.look.setX(at, i);
      const sh = nShadow++;
      m.toArray(shadow.instanceMatrix.array, sh * 16);
      shadowPose.setXYZW(sh, pose.r[0], pose.r[1], pose.r[2], pose.r[3]);
      shadowPoseW.setXYZW(sh, pose.w[0], pose.w[1], pose.w[2], pose.w[3]);
    },
    commit: () => {
      for (const [l, n] of [[full, nFull], [light, nLight]] as const) {
        l.mesh.count = n;
        l.mesh.instanceMatrix.needsUpdate = true;
        l.pose.needsUpdate = true;
        l.poseW.needsUpdate = true;
        l.look.needsUpdate = true;
      }
      shadow.count = nShadow;
      shadow.instanceMatrix.needsUpdate = true;
      shadowPose.needsUpdate = true;
      shadowPoseW.needsUpdate = true;
      nFull = 0; nLight = 0; nShadow = 0;
    },
    dispose: () => {
      full.mesh.geometry.dispose();
      light.mesh.geometry.dispose();
      shadowGeo.dispose();
      (full.mesh.material as THREE.Material).dispose();
      (light.mesh.material as THREE.Material).dispose();
      shadowMat.dispose();
      lookMap.dispose();
    },
  };
}
