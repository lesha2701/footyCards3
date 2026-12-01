import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  fetchManagerCoaches, fireManagerCoach, openManagerTalk,
  type ManagerClub, type ManagerCoach, type ManagerMarketCoach, type ManagerTalk,
} from "@/api/manager";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import NegotiationScene, { GOALS } from "@/components/manager/NegotiationScene";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { staffArt } from "@/lib/staffArt";

const STYLE_LABEL: Record<string, string> = { attacking: "Атака", possession: "Владение", defensive: "Оборона", counter: "Контратака" };
const PLAN_TEXT: Record<string, string> = {
  read: "читает соперника: «автобус» против сильных, прессинг против слабых",
  rotate: "даёт отдых лидерам, когда соперник слабее",
  press: "высокий прессинг каждую игру",
  bus: "«автобус» почти всегда",
};
const LINE_TEXT: Record<string, string> = { GK: "вратаря", DEF: "защитника", MID: "полузащитника", FWD: "нападающего", weak: "игрока на самую слабую линию" };

export function Stars({ n, className = "" }: { n: number; className?: string }) {
  return <span className={`tracking-tight text-amber-300 ${className}`} aria-label={`${n} из 5`}>{"★".repeat(n)}<span className="text-white/20">{"★".repeat(Math.max(0, 5 - n))}</span></span>;
}

function subsText(s?: { shift: number; extra: number }): string {
  if (!s) return "замены по плану";
  const when = s.shift > 0 ? "поздние замены" : s.shift < 0 ? "ранние замены" : "замены по плану";
  return s.extra > 0 ? `${when}, +${s.extra} замена` : when;
}

/** The coach's profile: character, philosophy on the pitch, reputation, contract, career. */
export function CoachProfile({ coach, compact = false }: { coach: ManagerCoach & Partial<Omit<ManagerMarketCoach, "reputation">>; compact?: boolean }) {
  const art = staffArt(`coach_${coach.trait}`);
  const rep = coach.reputation ?? 0;
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl bg-gradient-to-br from-emerald-500/15 via-bg-surface to-bg-surface p-3 ring-1 ring-emerald-300/30" data-testid="coach-profile">
      <div className="flex items-center gap-3">
        <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-bg-raised ring-2 ring-emerald-300/50">
          {art ? <img src={art} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center text-3xl">{coach.emoji}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-micro font-bold uppercase tracking-[0.16em] text-emerald-200">
            🧢 {coach.source === "interim" ? "И. о. главного тренера" : coach.terms?.auto ? "Назначен клубом" : "Главный тренер"} · {coach.nation}
          </span>
          <span className="block truncate font-display text-base font-bold text-ink-chalk">{coach.name}</span>
          <span className="flex items-center gap-2 text-micro text-ink-mist">
            «{coach.title}»{coach.stars ? <Stars n={coach.stars} /> : null}
            {coach.kind === "user" && <span className="rounded bg-sky-400/20 px-1 font-bold text-sky-200">игрок · {coach.licence}</span>}
          </span>
        </span>
      </div>
      {!compact && <p className="text-caption italic leading-snug text-ink-chalk/90">“{coach.quote}”</p>}
      <div className="grid grid-cols-2 gap-1.5 text-micro">
        <span className="rounded-lg bg-black/25 px-2 py-1.5"><b className="block text-ink-chalk">Схема</b>{coach.formation}</span>
        <span className="rounded-lg bg-black/25 px-2 py-1.5"><b className="block text-ink-chalk">Стиль</b>{coach.style}</span>
        <span className="col-span-2 rounded-lg bg-black/25 px-2 py-1.5">
          <b className="block text-ink-chalk">Установка на матч</b>{coach.plan ? PLAN_TEXT[coach.plan] ?? "свой план" : "играет от схемы"}
        </span>
        <span className="rounded-lg bg-black/25 px-2 py-1.5"><b className="block text-ink-chalk">Замены</b>{subsText(coach.subs)}</span>
        <span className="rounded-lg bg-black/25 px-2 py-1.5"><b className="block text-ink-chalk">Просит</b>{coach.wants ? LINE_TEXT[coach.wants] ?? "усиление" : "—"}</span>
      </div>
      <p className="text-micro leading-snug text-ink-mist">{coach.about}</p>
      {coach.stars != null && coach.source !== "interim" && (
        <div className="flex flex-col gap-1" data-testid="coach-reputation">
          <div className="flex items-baseline justify-between text-micro">
            <span className="font-bold text-ink-chalk">Репутация {rep}/100</span>
            <span className="text-emerald-300">+{coach.pct ?? 0}% ко всем линиям</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300" style={{ width: `${rep}%` }} /></div>
          <p className="text-[10px] text-ink-mist">Сезонов тренером: {coach.seasons_coached ?? 0} · трофеев: {coach.titles ?? 0}</p>
        </div>
      )}
      {coach.club_id && coach.seasons_left != null && !compact && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 rounded-xl bg-black/25 px-2.5 py-2 text-micro text-ink-mist" data-testid="coach-contract">
          <span>💰 {coach.kind === "user" ? `${coach.wage} мон.` : eur(coach.wage_eur ?? 0)}/сезон</span>
          <span>📅 ещё {coach.seasons_left} сез.</span>
          {coach.release_fee != null && <span>🔓 отступные {eur(coach.release_fee)}</span>}
          {!!coach.terms?.title_bonus && <span>🏆 бонус {coach.kind === "user" ? `${coach.terms.title_bonus} мон.` : eur(coach.terms.title_bonus)}</span>}
          {!!coach.terms?.budget && <span>🛒 обещано на трансферы {eur(coach.terms.budget)}</span>}
          {!!coach.terms?.goal && (
            <span className={`w-full font-semibold ${coach.terms.goal_failed ? "text-red-300" : "text-amber-200"}`} data-testid="coach-goal">
              🎯 Цель сезона: {GOALS[coach.terms.goal]}{coach.terms.goal_failed ? " — провалена, можно уволить без неустойки" : ""}
            </span>
          )}
        </div>
      )}
      {!compact && (coach.history?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-0.5" data-testid="coach-history">
          <p className="text-micro font-bold uppercase tracking-wide text-ink-mist">Карьера</p>
          {[...(coach.history ?? [])].reverse().slice(0, 5).map((h) => (
            <p key={h.key + h.club} className="flex justify-between text-micro text-ink-mist">
              <span className="truncate">{h.key} · {h.club} · Д{h.division}</span>
              <span className={h.rep >= 0 ? "text-emerald-300" : "text-red-300"}>{h.place} место (ждали {h.expected}) {h.rep >= 0 ? "+" : ""}{h.rep}</span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

/** «Тренер» sub-tab of the club: the head coach (he owns the tactics), his
 * plan for the next match, firing, and the coach market with invitations to
 * «Переговоры». */
export default function CoachPanel({ club, onError }: { club: ManagerClub; onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["manager", "coaches"], queryFn: fetchManagerCoaches });
  const [talk, setTalk] = useState<ManagerTalk | null>(null);
  const [fire, setFire] = useState(false);
  const [marketOpen, setMarketOpen] = useState<boolean | null>(null);
  const [onlyUsers, setOnlyUsers] = useState(false);
  const invite = useMutation({
    mutationFn: (c: ManagerMarketCoach) => openManagerTalk({ subject: "coach", ref_id: c.id, terms: c.ask_wage ? { wage: c.ask_wage, seasons: 2 } : {} }),
    onSuccess: (t) => setTalk(t), onError,
  });
  const sack = useMutation({
    mutationFn: fireManagerCoach,
    onSuccess: (v) => { queryClient.setQueryData(["manager", "coaches"], v); void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true }); },
    onError,
  });
  const next = club.next_match;
  const coach = data?.coach ?? club.coach;
  // The market folds away; it opens by itself while the club has no real coach.
  const open = marketOpen ?? (data?.coach?.source === "interim" || !!data?.coach?.terms?.auto);
  const users = (data?.market ?? []).filter((c) => c.kind === "user").length;
  return (
    <div className="flex flex-col gap-3" data-testid="coach-panel" data-focus="coach">
      {(data?.coach?.source === "interim" || data?.coach?.terms?.auto) && (
        <section className="flex items-start gap-2 rounded-2xl bg-amber-400/15 p-3 ring-1 ring-amber-300/50" data-testid="coach-required">
          <span className="text-2xl">⚠️</span>
          <span className="text-micro leading-snug text-amber-100">
            {data.coach.terms?.auto
              ? <><b className="block text-xs text-amber-200">Тренера назначил совет директоров</b>Он слабый: штраф ко всем линиям весь сезон. В трансферное окно найми своего — назначенный уйдёт без неустойки.</>
              : <><b className="block text-xs text-amber-200">Без главного тренера сезон не начнётся</b>Найми тренера с рынка до старта сезона. Не успеешь — клуб сам назначит случайного слабого тренера со штрафом ко всем линиям.</>}
          </span>
        </section>
      )}
      {coach && <CoachProfile coach={coach} />}
      {next && (
        <section className="flex items-center gap-2 rounded-2xl bg-bg-surface p-3" data-testid="coach-next">
          <MIcon code="coach_career" emoji="📋" className="h-8 w-8" emojiClass="text-2xl" />
          <span className="min-w-0 flex-1 text-micro text-ink-mist">
            <b className="block text-xs text-ink-chalk">На «{next.opponent}»: {next.my_formation ?? club.squad.formation} · {STYLE_LABEL[next.my_style ?? ""] ?? ""}</b>
            Тактику ставит {next.coach_name ?? coach?.name}. Президент отвечает за клуб: состав, деньги, тренера.
          </span>
        </section>
      )}
      {data?.coach?.source && ["npc", "user"].includes(data.coach.source) && !data.coach.terms?.auto && (
        <button disabled={sack.isPending} onClick={() => setFire(true)} data-testid="coach-fire"
          className="rounded-xl bg-bg-surface py-2 text-xs font-semibold text-red-300 ring-1 ring-red-400/30">
          Уволить тренера · неустойка {eur(data.coach.fire_cost)}
        </button>
      )}
      {data?.enabled && (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3" data-testid="coach-market">
          <button type="button" onClick={() => setMarketOpen(!open)} className="flex items-center gap-2 text-left" data-testid="coach-market-toggle">
            <MIcon code="coach_market" emoji="🧢" className="h-8 w-8" emojiClass="text-2xl" />
            <span className="min-w-0 flex-1">
              <h3 className="font-display text-body font-bold text-ink-chalk">Тренерский рынок</h3>
              <p className="text-[10px] leading-tight text-ink-mist">
                {data.market.length} тренеров{users > 0 ? ` · ${users} — игроки` : ""}
                {" · "}{data.window_open ? "пригласи на переговоры" : "нанять можно в трансферное окно"}
              </p>
            </span>
            <span className="shrink-0 text-ink-mist">{open ? "▴" : "▾"}</span>
          </button>
          {open && users > 0 && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-bg-raised p-0.5">
              {([[false, "Все"], [true, "🧢 Игроки"]] as const).map(([v, label]) => (
                <button key={label} onClick={() => setOnlyUsers(v)} data-testid={v ? "coach-market-users" : "coach-market-all"}
                  className={`rounded-lg py-1 text-[11px] font-bold ${onlyUsers === v ? "bg-sky-400/25 text-ink-chalk" : "text-ink-mist"}`}>{label}</button>
              ))}
            </div>
          )}
          {open && data.market.filter((c) => !onlyUsers || c.kind === "user").map((c) => (
            <div key={c.id} className="flex items-center gap-2 rounded-xl bg-bg-raised px-2.5 py-2" data-testid={`market-coach-${c.id}`}>
              <span className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-black/30">
                {staffArt(`coach_${c.trait}`) ? <img src={staffArt(`coach_${c.trait}`)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xl">{c.emoji}</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-caption font-bold text-ink-chalk">
                  <span className="truncate">{c.name}</span>{c.kind === "user" && <span className="shrink-0 rounded bg-sky-400/20 px-1 text-[9px] text-sky-200">игрок</span>}
                </span>
                <span className="flex items-center gap-1 text-[10px] text-ink-mist"><Stars n={c.stars} /> «{c.title}» · {c.formation}</span>
                <span className="block text-[10px] text-ink-mist">
                  {c.club_name ? `тренирует «${c.club_name}» · отступные ${eur(c.release_fee ?? 0)}` : `просит ${c.kind === "user" ? `${c.ask_wage} мон.` : eur(c.ask_wage ?? 0)}/сезон`}
                </span>
                {c.blocked && <span className="block text-[10px] text-amber-300">{c.blocked}</span>}
              </span>
              <button disabled={!data.window_open || !!c.blocked || invite.isPending} onClick={() => invite.mutate(c)}
                className="shrink-0 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[10px] font-bold text-bg-base disabled:opacity-40">
                {c.club_name ? "Переманить" : "Пригласить"}
              </button>
            </div>
          ))}
        </section>
      )}
      <ConfirmDialog open={fire} danger title="Уволить тренера?"
        description={data ? `Неустойка ${eur(data.coach.fire_cost)} из бюджета. Пока не наймёшь нового, командой руководит помощник.` : ""}
        confirmLabel="Уволить" onConfirm={() => { sack.mutate(); setFire(false); }} onCancel={() => setFire(false)} />
      {talk && (
        <NegotiationScene talkId={talk.id} initial={talk} division={club.division}
          onClose={() => { setTalk(null); void queryClient.invalidateQueries({ queryKey: ["manager", "coaches"] }); }} />
      )}
    </div>
  );
}
