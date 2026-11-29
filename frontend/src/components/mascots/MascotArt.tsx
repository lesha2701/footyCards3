import { motion, useReducedMotion } from "framer-motion";

import type { Mascot, MascotAnchors, MascotMood, MascotScene, MascotWorn } from "@/api/mascots";
import { staticUrl } from "@/lib/api";
import { RARITY_GRADIENTS } from "@/lib/rarity";
import type { Rarity } from "@/types";

/** Back to front: «Спина» (a cape) is drawn behind the mascot. */
const BEHIND = ["back"];
const IN_FRONT = ["feet", "neck", "eyes", "head"];
/** For an emoji mascot (no picture yet): the emoji sits in the middle. */
const EMOJI_ANCHORS: MascotAnchors = {
  head: [50, 30, 34],
  eyes: [50, 44, 30],
  neck: [50, 62, 24],
  back: [50, 36, 64],
  feet: [50, 88, 30],
};

/** An uploaded picture (transparent PNG/webp) or the emoji fallback. */
export function MascotPicture({ emoji, image_path, name, className = "", eager = false }: {
  emoji: string; image_path: string | null; name: string; className?: string; eager?: boolean;
}) {
  return image_path ? (
    <img src={staticUrl(image_path)} alt={name} loading={eager ? "eager" : "lazy"} decoding="async" draggable={false}
      className={`h-full w-full object-contain ${className}`} />
  ) : (
    <span className={`leading-none ${className}`} role="img" aria-label={name}>{emoji}</span>
  );
}

/** The scene behind a mascot: its picture (cover) or the gradient + emoji. */
export function SceneBackdrop({ scene, className = "" }: { scene: MascotScene; className?: string }) {
  const [from, to] = scene.gradient.split(",");
  return (
    <span className={`absolute inset-0 overflow-hidden ${className}`} style={{ background: `linear-gradient(160deg, ${from}, ${to})` }}>
      {scene.image_path ? (
        <img src={staticUrl(scene.image_path)} alt="" loading="lazy" decoding="async" draggable={false}
          className="h-full w-full object-cover" />
      ) : (
        <span className="absolute -right-[6%] -top-[8%] text-[4rem] opacity-25" aria-hidden>{scene.emoji}</span>
      )}
    </span>
  );
}

/** One worn item placed on its anchor (percent of the mascot's square). */
function Worn({ item, anchors, box }: { item: MascotWorn; anchors: MascotAnchors; box: number }) {
  const [x, y, w] = anchors[item.slot] ?? anchors.head ?? [50, 20, 30];
  const style: React.CSSProperties = { left: `${x - w / 2}%`, width: `${w}%` };
  if (item.slot === "head" || item.slot === "feet") style.bottom = `${100 - y}%`;
  else if (item.slot === "eyes") { style.top = `${y}%`; style.transform = "translateY(-50%)"; }
  else style.top = `${y}%`;
  return (
    <span className="absolute flex justify-center" style={style}>
      {item.image_path ? (
        <img src={staticUrl(item.image_path)} alt={item.name} loading="lazy" decoding="async" draggable={false}
          className="h-auto w-full drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)]" />
      ) : (
        <span className="leading-none drop-shadow" role="img" aria-label={item.name}
          style={{ fontSize: Math.max(10, Math.round((box * w) / 100 * 0.8)) }}>{item.emoji}</span>
      )}
    </span>
  );
}

type ArtMascot = Pick<Mascot, "name" | "emoji" | "image_path" | "rarity"> & {
  outfit?: MascotWorn[];
  mood?: MascotMood;
  anchors?: MascotAnchors;
  background?: MascotScene | null;
};

/** A mascot: its picture (or emoji) with the outfits layered on it — each
 * on this species' anchor for the slot, a cape behind — a gentle bounce
 * (livelier after care) and a small cloud when it is sad.
 *  - frame="ring": a round «пятачок» in the rarity colors (shop, lists);
 *  - frame="scene": its background scene as a rounded square;
 *  - frame="none": just the mascot (on a scene drawn by the parent).
 * `size` is the box in px. */
export default function MascotArt({
  mascot,
  size = 160,
  locked = false,
  animate = true,
  frame = "ring",
}: {
  mascot: ArtMascot;
  size?: number;
  locked?: boolean;
  animate?: boolean;
  frame?: "ring" | "scene" | "none";
}) {
  const reduce = useReducedMotion();
  const mood = mascot.mood ?? "ok";
  const bounce = animate && !reduce && !locked && mood !== "sad";
  const hasPicture = !!mascot.image_path;
  const anchors = hasPicture ? { ...EMOJI_ANCHORS, ...mascot.anchors } : EMOJI_ANCHORS;
  // The mascot's own square inside the box: on a scene it stands on the
  // ground with headroom above for hats and crowns.
  const inset = frame === "ring" ? 0.08 : frame === "scene" ? 0.09 : 0;
  const box = size * (1 - inset * 2);
  const place = frame === "scene"
    ? { left: `${inset * 100}%`, right: `${inset * 100}%`, top: `${inset * 200}%`, bottom: 0 }
    : { inset: `${inset * 100}%` };
  const worn = locked ? [] : mascot.outfit ?? [];
  const scene = frame === "scene" ? mascot.background : null;
  return (
    <span className={`relative inline-block shrink-0 ${frame === "scene" ? "overflow-hidden rounded-[18%]" : ""}`} style={{ width: size, height: size }}>
      {frame === "ring" && (
        <span className={`absolute inset-[4%] rounded-full bg-gradient-to-b p-[2px] ${locked ? "from-white/15 to-white/5" : RARITY_GRADIENTS[mascot.rarity as Rarity]}`}>
          <span className="relative block h-full w-full overflow-hidden rounded-full bg-bg-base">
            <span className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.14),transparent_65%)]" aria-hidden />
          </span>
        </span>
      )}
      {frame === "scene" && (
        scene ? <SceneBackdrop scene={scene} className="rounded-[18%]" /> : (
          <span className="absolute inset-0 rounded-[18%] bg-gradient-to-b from-accent-lime/15 to-bg-base" aria-hidden />
        )
      )}
      {frame !== "none" && (
        <span className="absolute inset-x-[24%] bottom-[7%] h-[6%] rounded-full bg-black/40 blur-sm" aria-hidden />
      )}
      <motion.span
        className={`absolute ${locked ? "opacity-25 grayscale" : mood === "sad" ? "saturate-50" : ""}`}
        style={place}
        animate={bounce ? { y: [0, -size * 0.03, 0] } : undefined}
        transition={bounce ? { duration: mood === "happy" ? 1.4 : 2.6, repeat: Infinity, ease: "easeInOut" } : undefined}
      >
        {worn.filter((o) => BEHIND.includes(o.slot)).map((o) => <Worn key={o.slot} item={o} anchors={anchors} box={box} />)}
        <span className="absolute inset-0 flex items-center justify-center" style={{ fontSize: Math.round(box * 0.55) }}>
          {/* Eager: the outfits must never show up before the mascot they sit on. */}
          <MascotPicture emoji={mascot.emoji} image_path={mascot.image_path} name={mascot.name} eager
            className={hasPicture ? "drop-shadow-[0_4px_6px_rgba(0,0,0,0.35)]" : ""} />
        </span>
        {IN_FRONT.flatMap((slot) => worn.filter((o) => o.slot === slot)).map((o) => (
          <Worn key={o.slot} item={o} anchors={anchors} box={box} />
        ))}
      </motion.span>
      {!locked && mood === "sad" && (
        <span className="absolute right-[4%] top-[2%]" style={{ fontSize: Math.max(12, size * 0.14) }} role="img" aria-label="Грустит">🌧️</span>
      )}
      {!locked && mood === "happy" && (
        <span className="absolute right-[6%] top-[4%]" style={{ fontSize: Math.max(10, size * 0.12) }} aria-hidden>✨</span>
      )}
      {locked && (
        <span className="absolute inset-0 flex items-center justify-center font-display text-2xl font-bold text-ink-mist-dim">?</span>
      )}
    </span>
  );
}
