import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { fetchFocusCollections, type FocusCollection } from "@/api/packs";
import ErrorScreen from "@/components/common/ErrorScreen";
import LoadingScreen from "@/components/common/LoadingScreen";
import { staticUrl } from "@/lib/api";
import { haptic } from "@/lib/telegram";
import type { Pack } from "@/types";

const LAST_KEY = "scout.lastCollection";

function lastPick(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** «Скаутский пак»: before the opening the player picks the collection the
 * scout searches. Unfinished collections first, the last pick preselected. */
export default function ScoutPicker({
  pack, onPick, onCancel,
}: { pack: Pack; onPick: (collectionId: number) => void; onCancel: () => void }) {
  const { data, isLoading, isError } = useQuery({ queryKey: ["packs", "focus-collections"], queryFn: fetchFocusCollections });
  const [picked, setPicked] = useState<number | null>(lastPick);

  if (isLoading) return <LoadingScreen />;
  if (isError || !data) return <ErrorScreen message="Не удалось загрузить коллекции" onRetry={onCancel} />;

  const list = [...data].sort((a, b) => Number(a.owned >= a.total) - Number(b.owned >= b.total));
  const selected = list.find((c) => c.id === picked) ?? null;
  const pct = Math.round((pack.focus_chance ?? 0) * 100);

  const confirm = () => {
    if (!selected) return;
    haptic("medium");
    try {
      localStorage.setItem(LAST_KEY, String(selected.id));
    } catch {
      /* storage unavailable */
    }
    onPick(selected.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg-base">
      <div className="safe-top flex items-center justify-between px-4 pb-2 pt-4">
        <button onClick={onCancel} className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-ink-chalk active:scale-95">
          Назад
        </button>
        <span className="font-display text-base font-bold text-ink-chalk">{pack.name}</span>
        <span className="w-16" />
      </div>
      <p className="px-4 pb-3 text-center text-sm text-ink-mist">
        Куда отправить скаута? Каждая карта с шансом <b className="text-accent-lime">{pct}%</b> придёт из выбранной
        коллекции. Редкость — как в обычном паке.
      </p>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {list.length === 0 ? (
          <p className="pt-10 text-center text-sm text-ink-mist">Скауту пока некого искать — загляни позже</p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {list.map((c) => (
              <CollectionTile key={c.id} c={c} active={c.id === selected?.id} onClick={() => { haptic("light"); setPicked(c.id); }} />
            ))}
          </div>
        )}
      </div>

      <div className="safe-bottom border-t border-white/5 px-4 pb-4 pt-3">
        <button
          onClick={confirm}
          disabled={!selected}
          className="w-full rounded-2xl bg-accent-lime py-3.5 font-display text-base font-bold text-bg-base transition active:scale-95 disabled:opacity-40"
        >
          {selected ? `Искать: ${selected.name}` : "Выбери коллекцию"}
        </button>
      </div>
    </div>
  );
}

function CollectionTile({ c, active, onClick }: { c: FocusCollection; active: boolean; onClick: () => void }) {
  const done = c.owned >= c.total;
  const progress = c.total ? Math.min(100, Math.round((100 * c.owned) / c.total)) : 0;
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col overflow-hidden rounded-2xl bg-bg-surface text-left transition active:scale-95 ${
        active ? "ring-2 ring-accent-lime" : "ring-1 ring-white/5"
      } ${done ? "opacity-60" : ""}`}
    >
      <div className="relative aspect-square w-full bg-white/5">
        {c.image_path ? (
          <img src={staticUrl(c.image_path)} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-3xl">🔭</div>
        )}
        {active && (
          <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent-lime text-xs font-bold text-bg-base shadow">
            ✓
          </span>
        )}
        {done && (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-accent-lime">
            собрана
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1 p-2">
        <span className="line-clamp-2 text-xs font-semibold leading-tight text-ink-chalk">{c.name}</span>
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-accent-lime" style={{ width: `${progress}%` }} />
        </div>
        <span className="font-mono text-[10px] text-ink-mist">
          {c.owned} / {c.total}
        </span>
      </div>
    </button>
  );
}
