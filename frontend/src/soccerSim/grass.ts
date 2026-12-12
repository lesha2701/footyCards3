// Port of the asset's field shader: Arts/Shaders/FieldGrassShader/Shaders/GrassLayers.hlsl
// ("Grass/GrassLayersModded") with the values of Materials/TrainingField.mat.
// The geometry shader that extrudes 5 shell layers is replaced by 5 meshes (uLayer = l / 4).
// Gamma colour space like the Unity project; lighting = URP UniversalFragmentBlinnPhong
// without specular (no _SPECULAR_COLOR keyword): albedo * (ambient + light * NdotL).
// Dynamic render textures (ShadowRenderer / DirtRenderer) start black: player shadows are
// drawn as blob meshes on top, dirt marks are not simulated.
import * as THREE from "three";
import { tex } from "./assets";

const ST = (x: number, y: number, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);

const vert = /* glsl */ `
uniform float uLayer;
uniform float uTotalHeight;
varying vec2 vUv;
varying vec3 vPosU;   // Unity world position (the mesh lives in the mirrored Unity-space group)
varying float vFogDepth;
void main() {
  vec3 p = position + vec3(0.0, 1.0, 0.0) * (uLayer * uTotalHeight);
  vUv = uv;
  vPosU = p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
uniform float uLayer;
uniform sampler2D tBase; uniform vec4 stBase; uniform float uBasePower;
uniform vec3 uBaseColor; uniform vec3 uTopColor;
uniform sampler2D tNoise; uniform vec4 stDetail; uniform vec4 stSmooth; uniform float uDetailDepth; uniform float uSmoothDepth;
uniform sampler2D tLines; uniform vec4 stLines; uniform vec3 uLinesColor;
uniform sampler2D tVoronoi; uniform vec4 stLinesNoise; uniform float uLinesNoisePower;
uniform sampler2D tPatH; uniform vec4 stPatH; uniform float uPatHPower;
uniform sampler2D tPatV; uniform vec4 stPatV; uniform float uPatVPower;
uniform sampler2D tArea; uniform vec4 stArea;
uniform vec3 uOutColor; uniform float uOutPower;
uniform vec4 stHeight; uniform float uHeightPower;
uniform sampler2D tStaticDirt;
uniform vec3 uCamPosU; uniform vec3 uCamFwdU;
uniform vec3 uLightColor; uniform vec3 uLightDirU;
uniform vec3 uSpotPos[4]; uniform vec3 uSpotDir[4]; uniform vec3 uSpotColor;
uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
varying vec2 vUv;
varying vec3 vPosU;
varying float vFogDepth;
vec2 T(vec2 uv, vec4 st) { return uv * st.xy + st.zw; }
void main() {
  vec2 worldUV = vPosU.xz;
  vec2 uv = vUv;
  float heightMap = texture2D(tVoronoi, T(uv, stHeight)).r;
  heightMap += (1.0 - heightMap) * (1.0 - uHeightPower);
  vec3 heightWound = vec3(0.0);            // ShadowRenderer RT (black when empty)
  float fieldArea = texture2D(tArea, T(uv, stArea)).r;
  float dirtMap = (0.0 * 0.5 + texture2D(tStaticDirt, uv).r) * 2.0 + (1.0 - fieldArea) / 2.0;
  heightMap = mix(heightMap, 2.0, min(1.0, dirtMap));
  float height = uLayer * heightMap;
  float detailNoise = texture2D(tNoise, T(worldUV, stDetail)).r;
  float smoothNoise = texture2D(tNoise, T(worldUV, stSmooth)).r;
  detailNoise = 1.0 - (1.0 - detailNoise) * uDetailDepth;
  smoothNoise = 1.0 - (1.0 - smoothNoise) * uSmoothDepth;
  if (detailNoise * smoothNoise - height < 0.0) discard;
  vec3 baseTex = texture2D(tBase, T(uv, stBase)).rgb;
  vec3 albedo = mix(uBaseColor, uTopColor, height);
  albedo = mix(albedo, vec3(0.0) * heightWound, heightMap * uHeightPower);
  albedo = mix(albedo, baseTex * uBaseColor, uBasePower);
  float pH = texture2D(tPatH, T(uv, stPatH)).r * uPatHPower * fieldArea;
  float pV = texture2D(tPatV, T(uv, stPatV)).r * uPatVPower * fieldArea;
  vec3 nv = normalize(uCamFwdU); nv.y = 0.0;
  vec3 vtp = normalize(vPosU - uCamPosU); vtp.y = 0.0;
  float camToPix = dot(nv, vtp);
  float defH = abs(nv.x);
  float dotAbs = 1.0 - abs(camToPix);
  float sideH = mix(dotAbs, 0.0, defH);
  float sideV = mix(0.0, dotAbs, defH);
  float patV = (1.0 - defH) * pV + sideV * pV;
  float patH = defH * pH + sideH * pH;
  albedo = albedo * (1.0 - patH);
  albedo = albedo * (1.0 - patV);
  float lineNoise = texture2D(tVoronoi, T(uv, stLinesNoise)).r * uLinesNoisePower;
  float lineTex = texture2D(tLines, T(uv, stLines)).r;
  float lineA = fieldArea * (1.0 * lineTex + lineNoise * lineTex);
  albedo = albedo * (1.0 - lineA) + uLinesColor * lineA;
  albedo = mix(albedo, albedo * uOutColor, (1.0 - fieldArea) * uOutPower);
  albedo = mix(albedo, heightWound * vec3(0.0), dirtMap);
  // InputData is zero-initialised and bakedGI is never set: no ambient on the grass, direct lights only
  float ndl = max(0.0, dot(vec3(0.0, 1.0, 0.0), -uLightDirU));
  vec3 light = uLightColor * ndl;
  for (int i = 0; i < 4; i++) {
    vec3 L = uSpotPos[i] - vPosU;
    float d2 = max(dot(L, L), 0.0001);
    vec3 Ln = L * inversesqrt(d2);
    float f = d2 / (200.0 * 200.0); float sm = clamp(1.0 - f * f, 0.0, 1.0);
    float att = sm * sm / d2;
    const float cosOuter = 0.57357644; // cos(110/2)
    float sa = clamp((dot(uSpotDir[i], -Ln) - cosOuter) / (1.0 - cosOuter), 0.0, 1.0);
    light += uSpotColor * att * sa * sa * max(0.0, Ln.y);
  }
  vec3 col = albedo * light;
  float f = clamp((vFogDepth - fogNear) / (fogFar - fogNear), 0.0, 1.0); // Unity linear fog
  col = mix(col, fogColor, f);
  gl_FragColor = vec4(col, 1.0);
}`;

export interface GrassLight { color: THREE.Color; dirU: THREE.Vector3; fog: THREE.Fog; spots: { pos: THREE.Vector3; dir: THREE.Vector3 }[]; spotColor: THREE.Color }

export function makeGrassMaterials(light: GrassLight, layers = 5) {
  const t = (n: string) => { const x = tex(n, false, true); x.anisotropy = 8; return x; };
  const shared = {
    uTotalHeight: { value: 0.2 },
    tBase: { value: t("fieldGrass.png") }, stBase: { value: ST(11, 11) }, uBasePower: { value: 0.5 },
    uBaseColor: { value: new THREE.Vector3(0, 1, 0.10369277) }, uTopColor: { value: new THREE.Vector3(1, 1, 1) },
    tNoise: { value: t("heightNoise.png") }, stDetail: { value: ST(0.1, 0.1) }, stSmooth: { value: ST(-0.36, 0.15) },
    uDetailDepth: { value: 1 }, uSmoothDepth: { value: 0.666 },
    tLines: { value: t("field_lines.png") }, stLines: { value: ST(1.165, 1.66, -0.0815, -0.325) }, uLinesColor: { value: new THREE.Vector3(1, 1, 1) },
    tVoronoi: { value: t("voronoi.png") }, stLinesNoise: { value: ST(70, 70) }, uLinesNoisePower: { value: 3 },
    tPatH: { value: t("grassPatternHorizontal.png") }, stPatH: { value: ST(20.99, 13.04, 0, 0.31) }, uPatHPower: { value: 0.12 },
    tPatV: { value: t("grassPatternVertical.png") }, stPatV: { value: ST(14.15, 20, -1.35, 0) }, uPatVPower: { value: 0.12 },
    tArea: { value: t("field_area.png") }, stArea: { value: ST(0.89, 1.28, 0.055, -0.135) },
    uOutColor: { value: new THREE.Vector3(2.828427, 2.828427, 2.828427) }, uOutPower: { value: 1 },
    stHeight: { value: ST(7, 7) }, uHeightPower: { value: 0.4 },
    tStaticDirt: { value: t("staticDirtTexture_27440.png") },
    uCamPosU: { value: new THREE.Vector3() }, uCamFwdU: { value: new THREE.Vector3(0, 0, 1) },
    uLightColor: { value: light.color }, uLightDirU: { value: light.dirU },
    uSpotPos: { value: light.spots.map((s) => s.pos) }, uSpotDir: { value: light.spots.map((s) => s.dir) }, uSpotColor: { value: light.spotColor },
    fogColor: { value: light.fog.color }, fogNear: { value: light.fog.near }, fogFar: { value: light.fog.far },
  };
  const mats: THREE.ShaderMaterial[] = [];
  for (let l = 0; l < layers; l++) {
    mats.push(new THREE.ShaderMaterial({
      uniforms: { ...shared, uLayer: { value: l / (layers - 1) } },
      vertexShader: vert, fragmentShader: frag,
    }));
  }
  return { mats, shared };
}
