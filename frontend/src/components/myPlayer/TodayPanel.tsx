import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";

import type { MyPlayer, MyPlayerView } from "@/api/myPlayer";
import { IconChevronRight } from "@/components/icons";
import { DRILL_ICONS } from "@/lib/myPlayer";

interface Props {
  view: MyPlayerView;
  player: MyPlayer;
  onTrain: () => void;
  onStaff: () => void;
  onStats: () => void;
  /** Opens the «Карьера» tab (sponsor, duels). */
  onCareer: () => void;
}

/** Freshness as a ring: green / amber / red. */
function FreshRing({ value }: { value: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const color = value >= 70 ? "#c6e63a" : value >= 40 ? "#fbbf24" : "#f87171";
  return (
    <div className="relative h-24 w-24 shrink-0" data-testid="fresh-ring">
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
        <motion.circle
          cx="40" cy="40" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-xl font-bold leading-none text-ink-chalk">{value}%</span>
        <span className="mt-0.5 text-micro text-ink-mist">свежесть</span>
      </div>
    </div>
  );
}

interface Item {
  key: string;
  icon: string;
  title: string;
  sub: string;
  hot?: boolean;
  onClick: () => void;
}

/** «Сегодня»: freshness, the match rating with «Пик формы», and today's to-do
 * list — each line jumps straight to the thing. */
export default function TodayPanel({ view, player, onTrain, onStaff, onStats, onCareer }: Props) {
  const navigate = useNavigate();
  const fresh = view.freshness;
  const staff = view.staff;
  const t = view.training;
  const peak = staff?.peak;
  const matchRating = player.rating - (fresh?.penalty ?? 0) + (peak?.active ? peak.rating : 0);

  const items: Item[] = [];
  if (t.can_train) {
    items.push({
      key: "train", icon: DRILL_ICONS[t.drill.code], hot: !t.done_today,
      title: t.done_today ? "Ещё одна тренировка" : `Тренировка: ${t.drill.name.toLowerCase()}`,
      sub: peak && !peak.active && peak.left > 0 ? `до пика формы ${peak.left} дн.` : `серия 🔥 ${t.streak}`,
      onClick: onTrain,
    });
  }
  if (staff?.massage_ready) {
    items.push({ key: "massage", icon: "💆", hot: true, title: "Массаж готов", sub: "восстанови свежесть", onClick: onStaff });
  }
  if (staff && staff.unpaid_wages > 0) {
    items.push({ key: "wages", icon: "💰", hot: true, title: "Зарплата штабу", sub: `${staff.unpaid_wages} монет за неделю`, onClick: onStaff });
  }
  if (staff && !staff.posts.some((p) => p.member)) {
    items.push({ key: "hire", icon: "👥", title: "Собери личный штаб", sub: "фитнес, массаж, питание, техника", onClick: onStaff });
  }
  if (view.attention.points) {
    items.push({ key: "points", icon: "🎯", hot: true, title: `Очков не распределено: ${view.points_available}`, sub: "атака или защита", onClick: onStats });
  }
  if (view.attention.career_offers) {
    items.push({ key: "offers", icon: "📝", hot: true, title: "Клубы ждут ответа", sub: "предложения в «Карьере игрока»", onClick: () => navigate("/play/player-career") });
  }
  if (view.attention.sponsor) {
    items.push({ key: "sponsor", icon: "🤝", title: "Спонсор", sub: "контракт или выплата ждёт", onClick: onCareer });
  }

  return (
    <section className="rounded-2xl bg-bg-surface p-4" data-testid="today-panel">
      <div className="flex items-center gap-4">
        {fresh && <FreshRing value={fresh.value} />}
        <div className="min-w-0 flex-1">
          <p className="text-micro font-semibold uppercase tracking-wider text-ink-mist">В матче сегодня</p>
          <p className="flex items-baseline gap-2">
            <span className="font-display text-4xl font-bold text-ink-chalk" data-testid="match-rating">{matchRating}</span>
            <span className="text-xs text-ink-mist">рейтинг</span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {fresh && fresh.penalty > 0 && (
              <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-micro font-semibold text-red-300">усталость −{fresh.penalty}</span>
            )}
            {peak?.active && (
              <span className="rounded-full bg-accent-lime/15 px-2 py-0.5 text-micro font-semibold text-accent-lime">⚡ пик формы +{peak.rating}</span>
            )}
            {fresh && (
              <span className="rounded-full bg-bg-raised px-2 py-0.5 text-micro text-ink-mist">+{fresh.regen_per_hour} свежести/час</span>
            )}
          </div>
        </div>
      </div>

      {fresh && (
        <p className="mt-3 text-caption text-ink-mist" data-testid="freshness">
          {fresh.penalty > 0 ? `Устал: −${fresh.penalty} к рейтингу в матчах. ` : "Полон сил. "}
          Матч «Карьеры игрока» −{fresh.per_match}, тренировка +{fresh.training}
          {fresh.regen_bonus > 0 ? `, бонус к восстановлению +${fresh.regen_bonus}/час` : ""}.
        </p>
      )}

      <p className="mt-4 text-micro font-semibold uppercase tracking-wider text-ink-mist">На сегодня</p>
      {items.length ? (
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map((it, i) => (
            <motion.li key={it.key} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
              <button
                onClick={it.onClick}
                className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left active:scale-[0.99] ${it.hot ? "bg-accent-lime/10" : "bg-bg-raised"}`}
                data-testid={`today-${it.key}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-surface text-lg">{it.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink-chalk">{it.title}</span>
                  <span className="block truncate text-caption text-ink-mist">{it.sub}</span>
                </span>
                {it.hot && <span className="h-2 w-2 shrink-0 rounded-full bg-accent-lime" />}
                <IconChevronRight size={16} className="shrink-0 text-ink-mist-dim" />
              </button>
            </motion.li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 rounded-xl bg-bg-raised p-3 text-center text-sm text-ink-mist">✅ Всё сделано — отдыхай до завтра</p>
      )}
    </section>
  );
}
