import { useNavigate } from "react-router-dom";

import type { MascotQuest } from "@/api/mascots";
import { IconCoin } from "@/components/icons";
import { haptic } from "@/lib/telegram";

/** «Задание талисмана»: a speech bubble above the mascot with today's ask,
 * the reward and «Перейти» straight into the mode. The tail points down to
 * the mascot (`tail`: where it stands under the bubble). */
export default function QuestBubble({ quest, tail = "center", className = "" }: {
  quest: MascotQuest;
  tail?: "left" | "center";
  className?: string;
}) {
  const navigate = useNavigate();
  const reward = (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      +{quest.coins} <IconCoin size={12} /> · +{quest.xp} опыта
    </span>
  );
  return (
    <div className={`relative rounded-2xl bg-ink-chalk px-3 py-2 text-bg-base shadow-lg ${className}`} data-testid="mascot-quest">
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
      <span aria-hidden
        className={`absolute -bottom-1.5 h-3 w-3 rotate-45 bg-ink-chalk ${tail === "left" ? "left-14" : "left-1/2 -translate-x-1/2"}`} />
    </div>
  );
}
