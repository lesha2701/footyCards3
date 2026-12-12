// URP/Volumes/GeneralPostFXVolume.asset of the asset, approximated:
// Bloom (threshold 1, intensity 2, scatter 0.2), ColorAdjustments (contrast -10, saturation +10),
// ChromaticAberration 0.05, LensDistortion 0.29 (URP's formula). MotionBlur / Panini are skipped.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

// LensDistortion.cs → URP PostProcessPass: amount = 1.6 * max(|intensity*100|, 1) degrees
const INTENSITY = 0.29;
const amount = 1.6 * Math.max(Math.abs(INTENSITY * 100), 1);
const theta = THREE.MathUtils.degToRad(Math.min(160, amount));
const sigma = 2 * Math.tan(theta * 0.5);

const Uber = {
  uniforms: {
    tDiffuse: { value: null },
    uDist: { value: new THREE.Vector4(INTENSITY >= 0 ? theta : 1 / theta, sigma, 1, INTENSITY * 100) },
    uCA: { value: 0.05 },
    uLens: { value: 1 },
    uContrast: { value: 0.9 },
    uSaturation: { value: 1.1 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform vec4 uDist; uniform float uCA; uniform float uLens; uniform float uContrast; uniform float uSaturation;
varying vec2 vUv;
vec2 distort(vec2 uv) {
  if (uLens < 0.5) return uv;
  uv = (uv - 0.5) * uDist.z + 0.5;
  vec2 ruv = uv - 0.5;
  float ru = length(ruv);
  if (uDist.w > 0.0) { float wu = ru * uDist.x; ru = tan(wu) * (1.0 / (ru * uDist.y)); uv = uv + ruv * (ru - 1.0); }
  else { ru = (1.0 / ru) * uDist.x * atan(ru * uDist.y); uv = uv + ruv * (ru - 1.0); }
  return uv;
}
void main() {
  vec2 uv = distort(vUv);
  // URP chromatic aberration: _Chroma_Params = intensity * 0.05, delta grows with r^2
  vec2 co = 2.0 * vUv - 1.0;
  vec2 d = co * dot(co, co) * uCA * 0.05;
  vec3 c = vec3(texture2D(tDiffuse, uv).r, texture2D(tDiffuse, distort(vUv - d)).g, texture2D(tDiffuse, distort(vUv - 2.0 * d)).b);
  c = clamp(c, 0.0, 1.0);
  c = (c - 0.5) * uContrast + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * uSaturation;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
};

/** lens = false: no LensDistortion / ChromaticAberration (straight lines). */
export function makePostFX(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, lens = true) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.2, 1.0);
  composer.addPass(bloom);
  const uber = new ShaderPass(Uber);
  uber.uniforms.uLens.value = lens ? 1 : 0;
  if (!lens) uber.uniforms.uCA.value = 0;
  composer.addPass(uber);
  return {
    composer,
    setSize(w: number, h: number, pr: number) { composer.setPixelRatio(pr); composer.setSize(w, h); },
    render() { composer.render(); },
  };
}
