import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  fetchStaffCandidates, fireStaff, hireStaff, payStaffWeek, staffMassage,
  type MyPlayer, type MyPlayerRarity, type MyPlayerStaff, type MyPlayerStaffEffects, type MyPlayerStaffPost, type MyPlayerView,
} from "@/api/myPlayer";
import { IconCoin } from "@/components/icons";
import PlayerAvatar from "@/components/myPlayer/PlayerAvatar";
import { staticUrl } from "@/lib/api";
import { formatGameError } from "@/lib/errors";
import { haptic, hapticNotify } from "@/lib/telegram";

const RARITY_RING: Record<MyPlayerRarity, string> = {
  common: "ring-slate-300/60", rare: "ring-sky-400", epic: "ring-fuchsia-400", legendary: "ring-amber-300",
};
const RARITY_LABEL: Record<MyPlayerRarity, string> = { common: "обычный", rare: "редкий", epic: "эпический", legendary: "легендарный" };

/** «+2 свежести в час · −15% усталости в матче» — what a member gives. */
function effectLines(fx: MyPlayerStaffEffects | undefined): string[] {
  if (!fx) return [];
  const out: string[] = [];
  if (fx.fitness_regen) out.push(`+${fx.fitness_regen} свежести в час`);
  if (fx.fitness_drain_cut) out.push(`−${fx.fitness_drain_cut}% усталости за матч`);
  if (fx.fitness_risk_cut) out.push(`риск микротравмы −${fx.fitness_risk_cut}%`);
  if (fx.massage_fresh) out.push(`массаж +${fx.massage_fresh} свежести`);
  if (fx.massage_injury_cut) out.push(`травмы в карьере −${fx.massage_injury_cut}%`);
  if (fx.nutrition_xp_pct) out.push(`+${fx.nutrition_xp_pct}% опыта за тренировку`);
  if (fx.technique_hit_xp) out.push(`+${fx.technique_hit_xp} опыта за попадание`);
  if (fx.technique_zone_pct) out.push(`зона шире на ${fx.technique_zone_pct}%`);
  return out;
}

// Seats around the player: top-left, top-right, bottom-left, bottom-right.
const SEAT = ["left-0 top-0", "right-0 top-0", "left-0 bottom-0", "right-0 bottom-0"];

interface Props {
  view: MyPlayerView;
  player: MyPlayer;
  staff: MyPlayerStaff;
  onSaved: (view: MyPlayerView) => void;
}

/** «Личный штаб»: four posts around the player filled by the owner's own
 * «Жители города». Wages are paid a week ahead; an unpaid member rests. */
export default function StaffCircle({ view, player, staff, onSaved }: Props) {
  const [open, setOpen] = useState<MyPlayerStaffPost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const done = (next: MyPlayerView, msg?: string) => {
    setError(null);
    hapticNotify("success");
    onSaved(next);
    if (msg) {
      setToast(msg);
      setTimeout(() => setToast(null), 2200);
    }
  };
  const fail = (err: unknown) => setError(formatGameError(err, "Не получилось"));
  const pay = useMutation({ mutationFn: payStaffWeek, onSuccess: (v) => done(v, "Зарплата выплачена — штаб работает"), onError: fail });
  const massage = useMutation({
    mutationFn: staffMassage,
    onSuccess: (v) => done(v, `💆 Массаж: +${v.massage_fresh ?? 0} свежести`),
    onError: fail,
  });
  const working = staff.posts.filter((p) => p.member?.working).length;
  const post = staff.posts.find((p) => p.code === open) ?? null;

  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-900/40 to-bg-surface p-4" data-testid="staff-circle">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-ink-chalk">Личный штаб</h2>
        <span className="rounded-full bg-bg-raised px-2 py-0.5 text-caption font-semibold text-ink-mist">работают {working}/4</span>
      </div>

      <div className="relative mx-auto mt-3 aspect-square w-full max-w-[300px]">
        {/* the pitch circle */}
        <div className="absolute inset-[14%] rounded-full border-2 border-dashed border-white/10" />
        <div className="absolute left-1/2 top-1/2 h-[42%] w-[42%] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-bg-raised ring-4 ring-accent-lime/40">
          <PlayerAvatar appearance={player.appearance} number={player.number} background={false} />
        </div>
        {staff.posts.map((p, i) => {
          const m = p.member;
          const idle = m && (!m.working || m.gone);
          return (
            <button
              key={p.code}
              onClick={() => { haptic("light"); setOpen(p.code); }}
              className={`absolute ${SEAT[i]} flex w-[34%] flex-col items-center gap-1 active:scale-95`}
              data-testid={`staff-post-${p.code}`}
            >
              <span
                className={`relative flex aspect-square w-[78%] items-center justify-center overflow-hidden rounded-full text-3xl ${
                  m && !m.gone ? `bg-bg-raised ring-4 ${RARITY_RING[m.rarity ?? "common"]}` : "border-2 border-dashed border-ink-mist/40 bg-bg-base/40"
                } ${idle ? "opacity-50 grayscale" : ""}`}
              >
                {m && !m.gone
                  ? m.image_path ? <img src={staticUrl(m.image_path)} alt="" className="h-full w-full object-cover" /> : m.icon
                  : <span className="text-2xl text-ink-mist">＋</span>}
                <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-bg-surface text-base shadow">
                  {p.emoji}
                </span>
              </span>
              <span className="w-full truncate text-center text-micro font-semibold leading-tight text-ink-chalk">
                {m && !m.gone ? m.name : p.name}
              </span>
              <span className={`text-micro leading-tight ${m?.working ? "text-accent-lime" : m ? "text-amber-300" : "text-ink-mist"}`}>
                {m?.gone ? "ушёл" : m?.working ? "в работе" : m ? "не оплачен" : "нанять"}
              </span>
            </button>
          );
        })}
      </div>

      {staff.unpaid_wages > 0 && (
        <button
          disabled={pay.isPending}
          onClick={() => pay.mutate()}
          className="mt-3 flex w-full items-center justify-between rounded-xl bg-amber-400/15 px-3 py-2.5 text-left active:scale-[0.99]"
          data-testid="staff-pay"
        >
          <span className="text-xs font-semibold text-amber-200">Новая неделя — штаб ждёт зарплату</span>
          <span className="flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-bold text-bg-base">
            <IconCoin size={12} /> {staff.unpaid_wages}
          </span>
        </button>
      )}
      {staff.massage_ready && (
        <button
          disabled={massage.isPending}
          onClick={() => massage.mutate()}
          className="mt-2 w-full rounded-xl bg-accent-cyan/15 py-2.5 text-sm font-bold text-accent-cyan active:scale-[0.99]"
          data-testid="staff-massage"
        >
          💆 Массаж — восстановить свежесть
        </button>
      )}
      {!working && !staff.unpaid_wages && (
        <p className="mt-3 text-center text-caption text-ink-mist">
          Нанимай своих «Жителей города»: по профессии — полный эффект, другие — {staff.offpro_pct}%.
        </p>
      )}
      {error && <p className="mt-2 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}

      <AnimatePresence>
        {toast && (
          <motion.p
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="absolute inset-x-4 bottom-4 z-10 rounded-xl bg-accent-lime px-3 py-2 text-center text-sm font-bold text-bg-base shadow-lg"
          >
            {toast}
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {post && (
          <PostSheet
            key={post.code}
            post={post}
            balance={view.balance}
            onClose={() => setOpen(null)}
            onSaved={(v, msg) => { done(v, msg); setOpen(null); }}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

function PostSheet({
  post, balance, onClose, onSaved,
}: {
  post: MyPlayerStaff["posts"][number];
  balance: number;
  onClose: () => void;
  onSaved: (v: MyPlayerView, msg?: string) => void;
}) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { data: candidates, isLoading } = useQuery({
    queryKey: ["my-player-staff-candidates", post.code],
    queryFn: () => fetchStaffCandidates(post.code),
  });
  const hire = useMutation({
    mutationFn: (id: number) => hireStaff(post.code, id),
    onSuccess: (v) => onSaved(v, `${post.emoji} ${post.name}: в штабе!`),
    onError: (err) => setError(formatGameError(err, "Не получилось нанять")),
  });
  const fire = useMutation({
    mutationFn: () => fireStaff(post.code),
    onSuccess: (v) => onSaved(v, "Место освобождено"),
    onError: (err) => setError(formatGameError(err, "Не получилось")),
  });
  const m = post.member;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 60 }} animate={{ y: 0 }} exit={{ y: 60 }}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
        data-testid="staff-sheet"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-raised text-3xl">{post.emoji}</span>
          <span>
            <span className="block font-display text-lg font-bold text-ink-chalk">{post.name}</span>
            <span className="block text-xs text-ink-mist">{post.about}</span>
          </span>
        </div>

        {m && !m.gone && (
          <div className="mt-4 rounded-2xl bg-bg-raised p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink-chalk">{m.icon} {m.name}</span>
              <span className={`text-caption ${m.working ? "text-accent-lime" : "text-amber-300"}`}>
                {m.working ? "в работе" : "ждёт зарплату"}
              </span>
            </div>
            <p className="mt-1 text-caption text-ink-mist">
              {m.title ?? "житель"} · {RARITY_LABEL[m.rarity ?? "common"]}{m.fits ? " · профессия подходит" : " · не по профессии"}
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {effectLines(m.effects).map((l) => (
                <li key={l} className="rounded-full bg-accent-lime/15 px-2 py-0.5 text-caption font-semibold text-accent-lime">{l}</li>
              ))}
            </ul>
            <button
              disabled={fire.isPending}
              onClick={() => fire.mutate()}
              className="mt-3 w-full rounded-xl bg-bg-surface py-2 text-xs font-semibold text-ink-mist active:scale-[0.99]"
            >
              Освободить место
            </button>
          </div>
        )}

        <p className="mt-4 text-micro font-semibold uppercase tracking-wider text-ink-mist">
          {m && !m.gone ? "Заменить" : "Нанять"} · зарплата за неделю вперёд
        </p>
        {isLoading ? (
          <p className="mt-2 text-sm text-ink-mist">Ищем жителей…</p>
        ) : !candidates?.length ? (
          <div className="mt-2 rounded-2xl bg-bg-raised p-4 text-center">
            <p className="text-sm text-ink-chalk">У тебя пока нет жителей</p>
            <p className="mt-1 text-caption text-ink-mist">Они выпадают из паков «Жители» и продаются в магазине.</p>
            <button onClick={() => navigate("/town")} className="mt-3 rounded-xl bg-floodlight px-4 py-2 text-xs font-bold text-bg-base">
              В город
            </button>
          </div>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {candidates.filter((c) => c.resident_id !== m?.resident_id).map((c) => (
              <li key={c.resident_id} className="flex items-center gap-3 rounded-2xl bg-bg-raised p-2.5">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-bg-surface text-2xl ring-2 ${RARITY_RING[c.rarity]}`}>
                  {c.image_path ? <img src={staticUrl(c.image_path)} alt="" className="h-full w-full object-cover" /> : c.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink-chalk">
                    {c.name} {c.fits && <span className="text-accent-lime">✓</span>}
                  </span>
                  <span className="block truncate text-caption text-ink-mist">
                    {c.title ?? "житель"}{c.busy_post ? " · уже в штабе" : ""}
                  </span>
                  <span className="block truncate text-micro text-accent-lime">{effectLines(c.effects).join(" · ")}</span>
                </span>
                <button
                  disabled={hire.isPending || balance < c.wage}
                  onClick={() => hire.mutate(c.resident_id)}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-floodlight px-3 py-2 text-xs font-bold text-bg-base disabled:opacity-40 active:scale-95"
                >
                  <IconCoin size={12} /> {c.wage}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
      </motion.div>
    </motion.div>
  );
}
