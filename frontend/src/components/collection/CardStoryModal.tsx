import { motion } from "framer-motion";
import { useState } from "react";

import { staticUrl } from "@/lib/api";
import { haptic } from "@/lib/telegram";
import type { Player } from "@/types";

/** «Большое сердце»: the real story behind a card. The card opens face up
 * (art, name, the story's title); a tap turns it over and its back reads
 * the story — a turned page of the album. */
export default function CardStoryModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const [flipped, setFlipped] = useState(false);
  const turn = () => { haptic("light"); setFlipped((f) => !f); };
  const art = staticUrl(player.image_path ?? undefined) ?? staticUrl("players/placeholder/player_placeholder.webp");

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`История: ${player.story_title ?? player.display_name}`}
    >
      <div className="flex w-full max-w-xs flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="relative aspect-[3/4] w-full [perspective:1200px]">
          <motion.div
            className="relative h-full w-full [transform-style:preserve-3d]"
            animate={{ rotateY: flipped ? 180 : 0 }}
            transition={{ duration: 0.55, ease: "easeInOut" }}
          >
            {/* Face */}
            <button
              type="button"
              onClick={turn}
              aria-label="Перевернуть и прочитать историю"
              className="absolute inset-0 overflow-hidden rounded-3xl border border-rose-200/30 bg-bg-surface shadow-[0_12px_40px_rgba(244,63,94,0.25)] [backface-visibility:hidden]"
            >
              <img src={art} alt={player.display_name} className="h-full w-full object-cover" decoding="async" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pb-4 pt-12 text-left">
                <p className="text-micro font-bold uppercase tracking-[0.18em] text-rose-200/80">❤️ Большое сердце</p>
                <p className="mt-1 font-display text-xl font-bold leading-tight text-white">{player.display_name}</p>
                {player.story_title && <p className="mt-0.5 text-sm font-semibold italic text-amber-200">«{player.story_title}»</p>}
                <p className="mt-2 text-caption text-ink-mist">Нажми, чтобы перевернуть ↻</p>
              </div>
            </button>
            {/* Back: the story */}
            <div
              className="absolute inset-0 flex flex-col overflow-hidden rounded-3xl border border-amber-200/30 bg-[radial-gradient(ellipse_at_top,#3b2a1a,#1a120b)] shadow-[0_12px_40px_rgba(251,191,36,0.2)] [backface-visibility:hidden] [transform:rotateY(180deg)]"
            >
              <div className="shrink-0 px-5 pt-5 text-center">
                <p className="text-micro font-bold uppercase tracking-[0.18em] text-rose-200/80">❤️ Реальная история</p>
                <p className="mt-1 font-display text-lg font-bold leading-tight text-amber-100">«{player.story_title}»</p>
                <p className="text-xs text-amber-100/60">{player.display_name}</p>
                <div className="mx-auto mt-3 h-px w-16 bg-amber-200/30" />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
                <p className="whitespace-pre-line text-sm leading-relaxed text-amber-50/90">{player.story_text}</p>
              </div>
              <button type="button" onClick={turn} className="shrink-0 py-3 text-caption font-semibold text-amber-200/70 active:scale-95">
                ↻ К лицевой стороне
              </button>
            </div>
          </motion.div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] w-full rounded-2xl bg-white/10 text-sm font-semibold text-ink-chalk active:scale-[0.98]"
        >
          Закрыть
        </button>
      </div>
    </div>
  );
}

/** The little 📖 on an album sticker / card that has a story. */
export function StoryBadge({ onOpen, className = "" }: { onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      aria-label="Прочитать историю"
      className={`flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/90 text-[12px] shadow-[0_2px_8px_rgba(244,63,94,0.5)] ring-1 ring-white/40 active:scale-90 ${className}`}
    >
      📖
    </button>
  );
}
