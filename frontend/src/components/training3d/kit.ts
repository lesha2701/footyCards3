/** The people of «Тренировка 3D»: «Хрюкбол»'s footballers in the model's own
 * white training kit — the Meshy texture as it is, not tinted in team colours
 * (it's a training session), with a soft sheen on the cloth at the edges. */
import * as THREE from "three";

import type { MatchAssets } from "@/components/pigball/assets";
import { PEOPLE, makeSquad, type Look, type Squad } from "@/components/pigball/squad";

export const ME = 0;
export const OTHER = 1;

// Kit colours are not drawn (the cloth keeps the texture); only skin and hair tint.
const WHITE = { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff" };

function looksFor(): Look[] {
  const out: Look[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const me = i === ME;
    out.push({ kit: WHITE, skin: me ? "#e9c3a0" : "#c98f68", hair: me ? "#3a2a20" : "#1c1612", number: -1 });
  }
  return out;
}

const VERT_HEAD = `varying float vTrPart;
`;
const VERT = `vTrPart = aPart;
#include <project_vertex>`;

const FRAG_HEAD = `varying float vTrPart;
`;
// Cloth (shirt, shorts, socks): the texture's own colour.
const FRAG_CLOTH = `bool trCloth = vTrPart > .5 && vTrPart < 3.5;
       if (!trCloth) diffuseColor.rgb *= vMcTint;`;
const FRAG_SHEEN = `if (trCloth) {
         float trRim = 1. - abs(dot(normalize(vViewPosition), normal));
         outgoingLight += pow(trRim, 3.) * .16 * diffuseColor.rgb;
       }
       #include <opaque_fragment>`;

function originalKit(mesh: THREE.InstancedMesh) {
  const mat = mesh.material as THREE.Material;
  const base = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (sh, renderer) => {
    base(sh, renderer);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <project_vertex>", VERT);
    sh.fragmentShader = (FRAG_HEAD + sh.fragmentShader)
      .replace("diffuseColor.rgb *= vMcTint;", FRAG_CLOTH)
      .replace("#include <opaque_fragment>", FRAG_SHEEN);
  };
  mat.customProgramCacheKey = () => "training-footballer";
}

/** The squad of a drill (index ME is the player, OTHER the runner / the
 * coach). `size`: drawn this much taller (the free kick's tall keeper). */
export function trainingSquad(assets: MatchAssets, size = 1): Squad {
  const p = assets.people;
  const squad = makeSquad(p.near, p.far, assets.baked, p.map ?? assets.map, p.hairMap ?? assets.hairMap, looksFor(), "people", false, (p.scale ?? 1) * size);
  squad.group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o !== squad.shadow) originalKit(o as THREE.InstancedMesh);
  });
  return squad;
}
