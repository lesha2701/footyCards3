import { motion, useReducedMotion } from "framer-motion";

import type { Mascot, MascotMood, MascotWorn } from "@/api/mascots";
import { staticUrl } from "@/lib/api";
import { RARITY_GRADIENTS } from "@/lib/rarity";
import type { Rarity } from "@/types";

/** Where each outfit slot sits on the round portrait. */
const SLOT_POSITIONS: Record<string, string> = {
  head: "left-1/2 top-[4%] -translate-x-1/2",
  neck: "left-1/2 top-[56%] -translate-x-1/2",
  body: "right-[8%] top-[46%]",
  feet: "left-1/2 bottom-[4%] -translate-x-1/2",
  extra: "left-[6%] top-[40%]",
};

function Picture({ emoji, image_path, name }: { emoji: string; image_path: string | null; name: string }) {
  return image_path ? (
    <img src={staticUrl(image_path)} alt={name} loading="lazy" decoding="async" className="h-[1em] w-[1em] object-contain" />
  ) : (
    <span className="leading-none" role="img" aria-label={name}>{emoji}</span>
  );
}

/** A mascot on a round «пятачок» in its rarity colors: the uploaded picture
 * or the species emoji, its outfits on top (each in its slot), a gentle
 * bounce (livelier after care) and a small cloud when it is sad. `size` is
 * the box in px. */
export default function MascotArt({
  mascot,
  size = 160,
  locked = false,
  animate = true,
}: {
  mascot: Pick<Mascot, "name" | "emoji" | "image_path" | "rarity"> & { outfit?: MascotWorn[]; mood?: MascotMood };
  size?: number;
  locked?: boolean;
  animate?: boolean;
}) {
  const reduce = useReducedMotion();
  const mood = mascot.mood ?? "ok";
  const bounce = animate && !reduce && !locked && mood !== "sad";
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span
        className={`absolute inset-[4%] rounded-full bg-gradient-to-b p-[2px] ${locked ? "from-white/15 to-white/5" : RARITY_GRADIENTS[mascot.rarity as Rarity]}`}
      >
        <span className="relative block h-full w-full overflow-hidden rounded-full bg-bg-base">
          <span className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.14),transparent_65%)]" aria-hidden />
          <span className="absolute inset-x-[22%] bottom-[16%] h-[9%] rounded-full bg-black/45 blur-sm" aria-hidden />
        </span>
      </span>
      <motion.span
        className={`absolute inset-0 ${locked ? "opacity-25 grayscale" : mood === "sad" ? "saturate-50" : ""}`}
        animate={bounce ? { y: [0, -size * 0.03, 0] } : undefined}
        transition={bounce ? { duration: mood === "happy" ? 1.4 : 2.6, repeat: Infinity, ease: "easeInOut" } : undefined}
      >
        <span className="absolute inset-0 flex items-center justify-center" style={{ fontSize: Math.round(size * 0.5) }}>
          <Picture emoji={mascot.emoji} image_path={mascot.image_path} name={mascot.name} />
        </span>
        {!locked && mascot.outfit?.map((o) => (
          <span
            key={o.slot}
            className={`absolute drop-shadow ${SLOT_POSITIONS[o.slot] ?? SLOT_POSITIONS.extra}`}
            style={{ fontSize: Math.max(12, Math.round(size * 0.2)) }}
          >
            <Picture emoji={o.emoji} image_path={o.image_path} name={o.name} />
          </span>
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
