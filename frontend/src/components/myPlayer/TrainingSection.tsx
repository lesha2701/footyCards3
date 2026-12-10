import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { buyExtraTraining, type MyPlayerIntensity, type MyPlayerView } from "@/api/myPlayer";
import { IconCoin } from "@/components/icons";
import { formatGameError } from "@/lib/errors";
import { DRILL_ICONS } from "@/lib/myPlayer";
import { payMyPlayerWithStars } from "@/lib/myPlayerStars";
import { hapticNotify } from "@/lib/telegram";

interface Props {
  view: MyPlayerView;
  onSaved: (view: MyPlayerView) => void;
  onStart: (intensity: MyPlayerIntensity) => void;
}

const LOAD_ICON: Record<MyPlayerIntensity, string> = { recovery: "🧘", normal: "🏃", intense: "🔥" };

/** «Тренировка дня»: the drill of the day (changes with the weekday and the
 * line), the free daily run with its streak, then extra runs bought for
 * coins or Telegram Stars (up to the daily max set in the admin panel). */
export default function TrainingSection({ view, onSaved, onStart }: Props) {
  const t = view.training;
  const staff = view.staff;
  const [load, setLoad] = useState<MyPlayerIntensity>(t.intensity ?? "normal");
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [starsBusy, setStarsBusy] = useState(false);
  const maxXp = t.xp_base + t.xp_per_hit * t.max_hits;

  const buyCoins = useMutation({
    mutationFn: buyExtraTraining,
    onSuccess: (next) => { setError(null); hapticNotify("success"); onSaved(next); },
    onError: (err) => setError(formatGameError(err, "Не получилось купить тренировку")),
  });
  const buyStars = async () => {
    setError(null);
    setStarsBusy(true);
    try {
      if ((await payMyPlayerWithStars({ purchase: "training" })) === "paid") {
        hapticNotify("success");
        await queryClient.invalidateQueries({ queryKey: ["my-player"] });
      }
    } catch (err) {
      setError(formatGameError(err, "Не получилось оплатить"));
    } finally {
      setStarsBusy(false);
    }
  };

  const status = !t.done_today
    ? `До +${maxXp} опыта сверх лимита · +${t.freshness_bonus} свежести${t.villa_perk ? " · ⚽ +1 от виллы" : ""}`
    : t.villa_left
      ? "⚽ Ещё одна бесплатная — от поля на вилле"
      : t.extra_credits > 0
        ? `Дополнительных тренировок: ${t.extra_credits}`
        : "Бесплатная на сегодня пройдена";
  const canBuy = t.done_today && !t.villa_left && t.extra_credits === 0 && t.extra_left_today > 0;
  // Dots for the current streak window; today's dot is lit once done.
  const filled = t.streak % t.streak_days || (t.streak > 0 ? t.streak_days : 0);

  const peak = staff && staff.peak.days > 0 ? staff.peak : null;
  const segments = t.streak_days;
  const peakAt = peak && peak.days <= segments ? peak.days : null;
  const daysWord = t.streak === 1 ? "день" : t.streak > 1 && t.streak < 5 ? "дня" : "дней";

  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-900/50 via-bg-surface to-bg-surface p-4">
      <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-accent-lime/10 blur-2xl" />

      <div className="relative flex items-center gap-3">
        <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-accent-cyan/25 to-accent-lime/20 text-3xl ring-1 ring-white/10">
          {DRILL_ICONS[t.drill.code]}
          {!t.can_train && (
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent-lime text-[11px] font-bold text-bg-base">
              ✓
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-micro font-semibold uppercase tracking-wider text-accent-lime">Тренировка дня</span>
          {/* Long names («Обыграй защитников») wrap rather than cut off. */}
          <span className="block font-display text-base font-bold leading-tight text-ink-chalk [overflow-wrap:anywhere]">{t.drill.name}</span>
          <span className="block text-caption text-ink-mist">
            {status}
            {t.view === "2d" && <span className="text-amber-300/90"> · 2D</span>}
          </span>
        </span>
        {t.can_train && (
          <button
            onClick={() => onStart(load)}
            className="shrink-0 rounded-2xl bg-floodlight px-4 py-2.5 text-sm font-bold text-bg-base shadow-[0_0_18px_rgba(198,230,58,0.35)] active:scale-95"
          >
            Начать
          </button>
        )}
      </div>

      {t.can_train && staff && (
        <div className="relative mt-3" data-testid="training-load">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-black/25 p-1">
            {staff.intensities.map((i) => (
              <button
                key={i.code}
                onClick={() => setLoad(i.code)}
                aria-pressed={load === i.code}
                className={`rounded-xl px-1 py-1.5 text-center transition-colors ${load === i.code ? "bg-ink-chalk text-bg-base" : "text-ink-mist"}`}
              >
                <span className="block text-base leading-none">{LOAD_ICON[i.code]}</span>
                <span className="mt-0.5 block text-micro font-semibold">{i.name}</span>
              </button>
            ))}
          </div>
          <p className="mt-1.5 px-1 text-caption text-ink-mist">
            {load === "recovery"
              ? `Опыт ×${staff.intensity.recovery_xp_pct / 100}, свежесть +${Math.floor((t.freshness_bonus * staff.intensity.recovery_fresh_pct) / 100)}`
              : load === "intense"
                ? `Опыт ×${staff.intensity.intense_xp_pct / 100}, свежесть −${staff.intensity.intense_fresh}, риск микротравмы ${staff.intensity.intense_risk_pct}%`
                : `Опыт ×1, свежесть +${t.freshness_bonus}`}
            {(t.xp_pct_bonus ?? 0) > 0 && <span className="text-accent-lime"> · 🥗 +{t.xp_pct_bonus}% опыта</span>}
          </p>
        </div>
      )}

      {(t.streak_tokens > 0 || peak) && (
        <div className="relative mt-3 rounded-2xl bg-black/25 p-3" data-testid="training-streak">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-bold leading-none text-orange-300">🔥 {t.streak}</span>
              <span className="text-xs text-ink-mist">{daysWord} подряд</span>
            </span>
            {peak && (
              <span
                data-testid="peak-form"
                className={`rounded-full px-2.5 py-1 text-micro font-bold ${
                  peak.active ? "bg-accent-lime text-bg-base shadow-[0_0_14px_rgba(198,230,58,0.45)]" : "bg-bg-raised text-ink-mist"
                }`}
              >
                {peak.active ? `⚡ Пик формы +${peak.rating}` : `⚡ пик через ${peak.left} дн.`}
              </span>
            )}
          </div>
          {/* One track for both: ⚡ «Пик формы» on its day, 🎟 the skill token at the end. */}
          <div className="mt-3 grid gap-1" style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}>
            {Array.from({ length: segments }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <span className="h-4 text-[11px] leading-4">
                  {i + 1 === segments && t.streak_tokens > 0 ? "🎟" : i + 1 === peakAt ? "⚡" : ""}
                </span>
                <span
                  className={`h-2 w-full rounded-full ${
                    i < filled ? "bg-gradient-to-r from-orange-400 to-amber-300" : "bg-white/10"
                  }`}
                />
              </div>
            ))}
          </div>
          <p className="mt-2 text-caption text-ink-mist">
            {t.streak_tokens > 0 && (t.done_today && filled === segments
              ? `+${t.streak_tokens} жетон навыка получен!`
              : `ещё ${t.streak_left} → +${t.streak_tokens} жетон навыка`)}
          </p>
        </div>
      )}

      {t.done_today && t.extra_max > 0 && (
        <div className="relative mt-3 flex items-center gap-3 rounded-2xl bg-black/25 p-3" data-testid="extra-training">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink-chalk">Ещё тренировка</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-caption text-ink-mist">
              до +{maxXp} опыта
              <span className="flex gap-1">
                {Array.from({ length: t.extra_max }).map((_, i) => (
                  <span key={i} className={`h-1.5 w-3 rounded-full ${i < t.extra_bought_today ? "bg-ink-mist/40" : "bg-accent-lime"}`} />
                ))}
              </span>
              <span className="font-mono">{t.extra_left_today}/{t.extra_max}</span>
            </span>
          </span>
          {canBuy ? (
            <span className="flex shrink-0 gap-1.5">
              {t.extra_coins_price > 0 && (
                <button
                  disabled={buyCoins.isPending}
                  onClick={() => buyCoins.mutate()}
                  className="flex items-center gap-1 rounded-xl bg-bg-raised px-3 py-2 text-xs font-bold text-ink-chalk ring-1 ring-accent-lime/40 disabled:opacity-40 active:scale-95"
                >
                  <IconCoin size={12} /> {t.extra_coins_price}
                </button>
              )}
              {t.extra_stars_price > 0 && (
                <button
                  disabled={starsBusy}
                  onClick={buyStars}
                  className="rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-bg-base disabled:opacity-40 active:scale-95"
                >
                  ⭐ {t.extra_stars_price}
                </button>
              )}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-bg-raised px-2.5 py-1 text-micro text-ink-mist">
              {t.extra_left_today === 0 ? "лимит на сегодня" : "уже куплена"}
            </span>
          )}
        </div>
      )}
      {error && <p className="relative mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
    </section>
  );
}
