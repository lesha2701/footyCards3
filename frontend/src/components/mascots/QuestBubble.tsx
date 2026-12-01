import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import type { MascotQuest } from "@/api/mascots";
import { IconCoin } from "@/components/icons";
import { haptic } from "@/lib/telegram";

const FOLD_KEY = "mascot:quest:folded";

/** The player's choice to keep the bubble folded — per device, best effort. */
function readFolded(): boolean {
  try {
    return window.localStorage.getItem(FOLD_KEY) === "1";
  } catch {
    return false;
  }
}

function writeFolded(on: boolean): void {
  try {
    window.localStorage.setItem(FOLD_KEY, on ? "1" : "0");
  } catch {
    /* private mode — the fold lasts for this visit only */
  }
}

/** «Задание талисмана»: a speech bubble above the mascot with today's ask,
 * the reward and «Перейти» straight into the mode. The tail points down to
 * the mascot (`tail`: where it stands under the bubble). It folds into a
 * small thought cloud (remembered; a done quest is folded by itself) and
 * opens again on a tap. */
export default function QuestBubble({ quest, tail = "center", className = "" }: {
  quest: MascotQuest;
  tail?: "left" | "center";
  className?: string;
}) {
  const navigate = useNavigate();
  const [folded, setFolded] = useState<boolean>(() => readFolded() || quest.done);
  const fold = (on: boolean) => { haptic("light"); setFolded(on); writeFolded(on); };
  const reward = (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      +{quest.coins} <IconCoin size={12} /> · +{quest.xp} опыта
    </span>
  );
  const tailCls = tail === "left" ? "left-14" : "left-1/2 -translate-x-1/2";
  return (
    <div className={`flex flex-col ${className}`}>
    <AnimatePresence mode="wait" initial={false}>
      {folded ? (
        <motion.button key="cloud" onClick={() => fold(false)} data-testid="mascot-quest-cloud"
          aria-label={quest.done ? "Задание выполнено — показать" : "Задание талисмана — показать"}
          initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}
          className={`relative inline-flex items-center gap-1.5 self-start rounded-full bg-ink-chalk px-3 py-1.5 text-xs font-bold text-bg-base shadow-lg active:scale-95 ${
            tail === "left" ? "ml-8" : "self-center"}`}>
          <span className="text-base leading-none">💭</span>
          {quest.done ? <span className="text-emerald-600">✓ выполнено</span> : <span>Задание</span>}
          {!quest.done && <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent-lime text-[10px] text-bg-base">!</span>}
          {/* the little thought dots down to the mascot */}
          <span aria-hidden className={`absolute -bottom-2 h-2 w-2 rounded-full bg-ink-chalk ${tailCls}`} />
          <span aria-hidden className={`absolute -bottom-3.5 h-1 w-1 rounded-full bg-ink-chalk ${tailCls}`} />
        </motion.button>
      ) : (
        <motion.div key="bubble" initial={{ opacity: 0, y: 6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.96 }}
          className="relative rounded-2xl bg-ink-chalk px-3 py-2 text-bg-base shadow-lg" data-testid="mascot-quest">
          <button onClick={() => fold(true)} aria-label="Свернуть задание" data-testid="mascot-quest-fold"
            className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-bg-base text-xs font-bold text-ink-chalk ring-2 ring-ink-chalk active:scale-90">
            –
          </button>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-micro font-bold uppercase tracking-wide text-bg-base/60">
                {quest.done ? "Задание выполнено!" : "Талисман просит"}
              </p>
              <p className={`font-display text-sm font-bold leading-tight ${quest.done ? "line-through decoration-2 opacity-60" : ""}`}>{quest.title}</p>
              {!quest.done && <p className="text-micro text-bg-base/70">{quest.hint}</p>}
              <p className="mt-0.5 text-micro font-semibold text-bg-base/80">{quest.done ? <>Получено: {reward}</> : reward}</p>
            </div>
            {quest.done ? (
              <span className="shrink-0 rounded-full bg-emerald-500 px-2 py-1 text-xs font-bold text-white" aria-label="Выполнено">✓</span>
            ) : (
              <button onClick={() => { haptic("light"); navigate(quest.route); }}
                className="shrink-0 rounded-xl bg-bg-base px-3 py-1.5 text-xs font-bold text-accent-lime active:scale-95">
                Перейти
              </button>
            )}
          </div>
          <span aria-hidden className={`absolute -bottom-1.5 h-3 w-3 rotate-45 bg-ink-chalk ${tailCls}`} />
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
}
