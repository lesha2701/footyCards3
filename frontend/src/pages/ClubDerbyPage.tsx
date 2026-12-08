import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  enterAcademyMatch,
  fetchClubDerby,
  tapClubDerby,
  type ClubDerbyKind,
  type ClubDerbyView,
  type DerbyPlayer,
} from "@/api/clubDerby";
import { claimClubReward } from "@/api/clubFeatures";
import { ClubBackButton } from "@/components/clubs/ClubBackButton";
import { ListSkeleton } from "@/components/common/Skeleton";
import PlayerAvatar from "@/components/myPlayer/PlayerAvatar";
import { RewardBundleChips } from "@/components/rewards/RewardBundleView";
import { staticUrl } from "@/lib/api";
import { formatGameError } from "@/lib/errors";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

const TABS: [ClubDerbyKind, string][] = [["academy", "🧒 Матч Академии"], ["team", "⚽ Матч сборных"]];
const fmt = (n: number) => n.toLocaleString("ru-RU");

function until(iso: string, offsetMs = 0): string {
  const s = Math.max(0, Math.floor((new Date(iso).getTime() - Date.now() + offsetMs) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} д ${h} ч`;
  if (h > 0) return `${h} ч ${m} мин`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl bg-bg-surface p-4 ${className}`}>{children}</section>;
}

function Bar({ value, max, tone = "bg-accent-lime" }: { value: number; max: number; tone?: string }) {
  const pct = Math.min(100, Math.round((value / Math.max(1, max)) * 100));
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-black/40">
      <motion.div className={`h-full rounded-full ${tone}`} initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.3 }} />
    </div>
  );
}

/** Server time minus the device clock, so countdowns don't drift on a wrong phone clock. */
function serverOffset(data: ClubDerbyView): number {
  return data.now ? new Date(data.now).getTime() - Date.now() : 0;
}

const serverNow = (offset: number) => Date.now() + offset;

/** «Клубные матчи»: «Матч Академии» (each member's academy player /
 * diamond / «Воспитанник» in a duel) and «Матч сборных» (the members' «Мои
 * игроки» as one XI) against another club, once a week each, with live
 * support taps. */
export default function ClubDerbyPage() {
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const [tab, setTab] = useState<ClubDerbyKind>("academy");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, isLoading, error: loadError } = useQuery({
    queryKey: ["club-derby", tab],
    queryFn: () => fetchClubDerby(tab),
    refetchInterval: (q) => {
      const v = q.state.data as ClubDerbyView | undefined;
      if (!v?.exists || v.status !== "scheduled") return 60_000;
      return new Date(v.kickoff_at).getTime() - serverNow(serverOffset(v)) < 90_000 ? 2_000 : 30_000;
    },
  });
  const fail = (err: unknown) => setError(formatGameError(err, "Не получилось"));
  const claim = useMutation({
    mutationFn: claimClubReward,
    onSuccess: (granted) => {
      hapticNotify("success");
      updateBalance(granted.new_balance);
      setNotice("Награда получена 🎁");
      for (const key of [["club-derby"], ["clubs"], ["profile", "me"], ["collection"]]) queryClient.invalidateQueries({ queryKey: key });
    },
    onError: fail,
  });
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <ClubBackButton />
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl font-bold text-ink-chalk">Матчи недели</h1>
          <p className="text-caption text-ink-mist">Клуб против клуба · приходи к началу и тапай за своих</p>
        </div>
      </div>

      {(data?.rewards.length ?? 0) > 0 && (
        <Card className="border border-accent-lime/30">
          <p className="mb-2 font-display text-sm font-bold text-accent-lime">🎁 Награды за матчи</p>
          <div className="flex flex-col gap-2">
            {data?.rewards.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink-chalk">{r.title}</p>
                  <RewardBundleChips bundle={r.reward} compact />
                </div>
                <button
                  onClick={() => claim.mutate(r.id)}
                  disabled={claim.isPending}
                  className="shrink-0 rounded-xl bg-accent-lime px-3 py-1.5 text-xs font-bold text-bg-base active:scale-95 disabled:opacity-50"
                >
                  Забрать
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => { setTab(key); setError(null); setNotice(null); }}
            className={`rounded-full px-3 py-2 text-xs font-semibold ${tab === key ? "bg-accent-lime text-bg-base" : "bg-bg-surface text-ink-mist"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}
      {notice && <p className="rounded-lg bg-accent-lime/10 px-3 py-2 text-xs text-accent-lime">{notice}</p>}

      {isLoading || (!data && !loadError) ? (
        <ListSkeleton />
      ) : !data ? (
        <p className="rounded-xl bg-white/5 p-4 text-sm text-ink-mist">{formatGameError(loadError, "Матчи недоступны")}</p>
      ) : data.kind !== tab ? (
        <ListSkeleton />
      ) : (
        <Match data={data} onError={fail} />
      )}
    </div>
  );
}

function Match({ data, onError }: { data: ClubDerbyView; onError: (e: unknown) => void }) {
  const offset = serverOffset(data);
  if (!data.exists) {
    return (
      <Card>
        <p className="font-display text-sm font-bold text-ink-chalk">⚔️ {data.title}</p>
        <p className="mt-1 text-xs text-ink-mist">
          {data.enabled === false
            ? "Этот матч сейчас выключен."
            : `Для матча нужно не меньше ${data.min_members ?? 2} участников в клубе. Ближайший — через ${until(data.kickoff_at, offset)}.`}
        </p>
      </Card>
    );
  }
  const started = serverNow(offset) >= new Date(data.kickoff_at).getTime();
  const live = data.status === "scheduled" && started;
  const forWhom = data.kind === "academy" ? "каждому заявившемуся" : "каждому, кто играл или болел";

  return (
    <>
      <Card className="bg-gradient-to-b from-red-900/30 to-bg-surface text-center">
        <p className="text-caption text-ink-mist">
          {data.status === "finished" ? "Финальный свисток" : data.status === "cancelled" ? "Матч не состоялся" : live ? "🔴 Идёт матч" : `Старт через ${until(data.kickoff_at, offset)}`}
        </p>
        <div className="mt-1 flex items-center justify-center gap-3">
          <span className="min-w-0 flex-1 truncate text-right font-display text-sm font-bold text-ink-chalk">{data.me.club}</span>
          <motion.span key={`${data.score_mine}:${data.score_rival}`} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="font-mono text-3xl font-bold text-accent-lime">
            {data.score_mine ?? 0}:{data.score_rival ?? 0}
          </motion.span>
          <span className="min-w-0 flex-1 truncate text-left font-display text-sm font-bold text-ink-chalk">
            {data.rival?.name ?? "Соперник ?"}{data.rival?.is_npc ? " 🤖" : ""}
          </span>
        </div>
        {!data.rival?.name && data.pair_at && <p className="mt-1 text-micro text-ink-mist">Соперника назовут через {until(data.pair_at, offset)}</p>}
        {data.status === "scheduled" && (
          <p className="mt-1 text-micro text-ink-mist">Победа 🪙 {fmt(data.prizes.win)} · ничья {fmt(data.prizes.draw)} · поражение {fmt(data.prizes.lose)} — {forWhom}</p>
        )}
      </Card>
      {data.kind === "academy" ? <Academy data={data} live={live} started={started} offset={offset} onError={onError} /> : <Team data={data} live={live} offset={offset} />}
    </>
  );
}

// --- «Матч Академии» ------------------------------------------------------------------------------------

function PlayerChip({ p, mine }: { p: DerbyPlayer; mine: boolean }) {
  return (
    <div className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl p-2 ${mine ? "bg-accent-lime/20" : "bg-red-500/20"}`}>
      {p.image ? <img src={staticUrl(p.image)} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="text-3xl">{p.label === "Воспитанник" ? "🧒" : p.user_id ? "⭐" : "🤖"}</span>}
      <span className="w-full truncate text-center text-micro font-bold text-ink-chalk">{p.name}</span>
      <span className="text-micro text-ink-mist">{p.rating} · {p.label}</span>
      {p.owner && p.owner !== p.name && <span className="w-full truncate text-center text-[9px] text-ink-mist-dim">{p.owner}</span>}
    </div>
  );
}

function Academy({ data, live, started, offset, onError }: {
  data: ClubDerbyView; live: boolean; started: boolean; offset: number; onError: (e: unknown) => void;
}) {
  const queryClient = useQueryClient();
  const enter = useMutation({
    mutationFn: ({ kind, id }: { kind: string; id: number }) => enterAcademyMatch(kind, id),
    onSuccess: (v) => { queryClient.setQueryData(["club-derby", "academy"], v); hapticNotify("success"); },
    onError,
  });
  const current = data.current;
  const pair = current ? data.pairs?.[current.i] : undefined;
  const mineOnPitch = !!pair && pair.mine.user_id === data.my_user_id;
  return (
    <>
      {live && (
        <LiveCard data={data} offset={offset} canTap={mineOnPitch} tappers={1}
          tug={pair ? { mine: pair.mine.rating, rival: pair.rival.rating } : undefined}
          xp={mineOnPitch && pair?.mine.label === "Воспитанник" ? data.prospect_xp : null}
          title={current ? `Дуэль ${current.i + 1} из ${data.pairs?.length}` : ""}
          hint={mineOnPitch ? "Тапай — поддержи своего!" : `Сейчас играет ${pair?.mine.owner || pair?.mine.name || "наш игрок"}. Болей — твоя дуэль впереди!`}>
          {pair && (
            <div className="mt-2 flex items-stretch gap-2">
              <PlayerChip p={pair.mine} mine />
              <span className="self-center font-display text-sm font-bold text-ink-mist">VS</span>
              <PlayerChip p={pair.rival} mine={false} />
            </div>
          )}
        </LiveCard>
      )}

      {data.status === "scheduled" && !started && (
        <Card>
          <p className="font-display text-sm font-bold text-ink-chalk">Твой игрок на матч</p>
          <p className="mt-0.5 text-micro text-ink-mist">Воспитанник, карта Академии или бриллиант. Приходи к началу — в его дуэли тапы поддержки сделают его сильнее, а воспитанник за дуэль получит опыт: чем больше тапаешь, тем больше.</p>
          {data.my_entry && <p className="mt-2 text-xs text-accent-lime">Заявлен: {data.my_entry.name} ({data.my_entry.rating})</p>}
          <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1">
            {(data.candidates ?? []).map((c) => {
              const chosen = data.my_entry?.kind === c.kind && data.my_entry?.id === c.id;
              return (
                <button
                  key={`${c.kind}-${c.id}`}
                  onClick={() => enter.mutate({ kind: c.kind, id: c.id })}
                  disabled={enter.isPending || chosen}
                  className={`flex w-20 shrink-0 flex-col items-center gap-1 rounded-xl p-1.5 active:scale-95 ${chosen ? "bg-accent-lime/25 ring-1 ring-accent-lime" : "bg-black/25"}`}
                >
                  {c.image ? <img src={staticUrl(c.image)} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <span className="flex h-14 w-14 items-center justify-center text-3xl">{c.kind === "prospect" ? "🧒" : "💎"}</span>}
                  <span className="w-full truncate text-center text-micro text-ink-chalk">{c.name}</span>
                  <span className="font-mono text-micro text-accent-lime">{c.rating} · {c.label}</span>
                </button>
              );
            })}
            {(data.candidates ?? []).length === 0 && <p className="text-xs text-ink-mist-dim">Нет подходящих игроков: нужен воспитанник, карта Академии или бриллиант.</p>}
          </div>
          {(data.my_lineup?.length ?? 0) > 0 && (
            <p className="mt-2 text-micro text-ink-mist">
              Наш состав ({data.my_lineup?.length}): {data.my_lineup?.map((p) => `${p.name} ${p.rating}`).join(", ")}
              {data.rival?.name ? ` · у соперника заявлено ${data.rival_entries}` : ""}
            </p>
          )}
        </Card>
      )}

      {(data.episodes?.length ?? 0) > 0 && (
        <Card>
          <p className="mb-2 font-display text-sm font-bold text-ink-chalk">Дуэли</p>
          <div className="flex flex-col gap-1.5">
            {data.episodes?.map((ep) => {
              const p = data.pairs?.[ep.i];
              if (!p) return null;
              return (
                <div key={ep.i} className="flex items-center gap-2 text-xs">
                  <span className={`min-w-0 flex-1 truncate text-right ${ep.winner === "mine" ? "font-bold text-accent-lime" : "text-ink-mist"}`}>
                    {ep.xp_mine ? <span className="font-normal text-accent-lime">🧒+{ep.xp_mine} </span> : null}
                    {p.mine.name}{ep.bonus_mine ? ` 📣${ep.bonus_mine}%` : ""}
                  </span>
                  <span className="w-8 text-center">{ep.goal ? "⚽" : "·"}</span>
                  <span className={`min-w-0 flex-1 truncate ${ep.winner === "rival" ? "font-bold text-red-400" : "text-ink-mist"}`}>
                    {p.rival.name}{ep.bonus_rival ? ` +${ep.bonus_rival}%` : ""}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </>
  );
}

// --- «Матч сборных» ---------------------------------------------------------------------------------------

function Face({ p }: { p: DerbyPlayer }) {
  if (p.appearance) {
    return (
      <div className="h-11 w-11 overflow-hidden rounded-full bg-black/30">
        <PlayerAvatar appearance={p.appearance} number={p.number} accessory={p.accessory ?? undefined} backdrop={p.background ?? undefined} className="h-full w-full" />
      </div>
    );
  }
  return <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/30 text-xl">🤖</span>;
}

function Lineup({ players, me, title }: { players: DerbyPlayer[]; me: number; title: string }) {
  return (
    <div>
      <p className="mb-1.5 text-micro font-semibold uppercase tracking-wide text-ink-mist">{title}</p>
      <div className="grid grid-cols-4 gap-2">
        {players.map((p, i) => (
          <div key={`${p.user_id ?? "bot"}-${i}`} className={`flex flex-col items-center gap-0.5 rounded-xl p-1 ${p.user_id === me ? "bg-accent-lime/20 ring-1 ring-accent-lime" : ""}`}>
            <Face p={p} />
            <span className="w-full truncate text-center text-[10px] font-semibold text-ink-chalk">{p.name}</span>
            <span className="font-mono text-[10px] text-accent-lime">{p.rating}{p.position ? ` · ${p.position}` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Team({ data, live, offset }: { data: ClubDerbyView; live: boolean; offset: number }) {
  const navigate = useNavigate();
  const lineup = data.lineup ?? [];
  const real = lineup.filter((p) => p.user_id).length;
  const fixed = (data.rival_lineup?.length ?? 0) > 0;
  const goals = (data.episodes ?? []).filter((e) => e.goal);
  return (
    <>
      {live && (
        <LiveCard data={data} offset={offset} canTap tappers={data.full_tappers}
          title={data.current ? `Момент ${data.current.i + 1} из ${data.episodes_total}` : ""}
          hint="Тапай за всю сборную — тапы всего клуба складываются!"
          tug={data.strength_mine != null && data.strength_rival != null ? { mine: data.strength_mine, rival: data.strength_rival } : undefined}
        />
      )}

      {goals.length > 0 && (
        <Card>
          <p className="mb-2 font-display text-sm font-bold text-ink-chalk">Голы</p>
          <div className="flex flex-col gap-1.5">
            {goals.map((ep) => (
              <div key={ep.i} className={`flex items-center gap-2 text-xs ${ep.winner === "mine" ? "text-accent-lime" : "text-red-400"}`}>
                <span className="w-14 shrink-0 font-mono text-ink-mist">{Math.round(((ep.i + 1) / Math.max(1, data.episodes_total ?? 10)) * 90)}′</span>
                <span>⚽</span>
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {ep.scorer?.name ?? "Гол"}{ep.scorer?.owner && ep.scorer.owner !== ep.scorer.name ? <span className="font-normal text-ink-mist"> · {ep.scorer.owner}</span> : null}
                </span>
                {ep.winner === "mine" && ep.bonus_mine > 0 && <span className="shrink-0 text-micro text-ink-mist">📣 +{ep.bonus_mine}%</span>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {data.status === "scheduled" && !live && (
        <Card>
          <p className="font-display text-sm font-bold text-ink-chalk">Сборная клуба</p>
          <p className="mt-0.5 text-micro text-ink-mist">
            Играют «Мои игроки» участников — {lineup.length} лучших по рейтингу, пустые места займут запасные. Заявлять никого не нужно: просто приходи к началу и тапай.
          </p>
          {!data.in_xi && (
            <button onClick={() => navigate("/my-player")} className="mt-2 w-full rounded-xl bg-accent-lime/15 px-3 py-2 text-left text-xs text-accent-lime active:scale-[0.98]">
              Твоего игрока нет в сборной — прокачай «Моего игрока», чтобы попасть в состав →
            </button>
          )}
        </Card>
      )}

      {lineup.length > 0 && (
        <Card>
          <Lineup players={lineup} me={data.my_user_id} title={fixed ? `Наш состав · сила ${data.strength_mine}` : `Наш состав сейчас · ${real} из ${lineup.length}`} />
          {fixed && <div className="mt-3"><Lineup players={data.rival_lineup ?? []} me={data.my_user_id} title={`${data.rival?.name ?? "Соперник"} · сила ${data.strength_rival}`} /></div>}
        </Card>
      )}
    </>
  );
}

// --- live taps ------------------------------------------------------------------------------------------

/** The running episode / moment: a countdown and, if allowed, the support
 * button. Taps are sent in batches; the server caps them. */
function LiveCard({ data, offset, canTap, tappers, title, hint, tug, xp, children }: {
  data: ClubDerbyView; offset: number; canTap: boolean; tappers: number; title: string; hint: string;
  tug?: { mine: number; rival: number }; xp?: { play: number; win: number; taps: number } | null; children?: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  const current = data.current;
  const cap = data.tap_cap;
  const [taps, setTaps] = useState(0);
  const [clubTaps, setClubTaps] = useState(0);
  const pending = useRef(0);
  const episodeRef = useRef<number | null>(null);

  useEffect(() => {
    const i = current?.i ?? null;
    const mine = i == null ? 0 : data.my_taps?.[String(i)] ?? 0;
    const club = i == null ? 0 : data.club_taps?.[String(i)] ?? mine;
    if (i !== episodeRef.current) {
      episodeRef.current = i;
      pending.current = 0;
      setTaps(mine);
    }
    setClubTaps((n) => Math.max(club, i === episodeRef.current ? n : 0));
  }, [current, data.my_taps, data.club_taps]);

  useEffect(() => {
    if (!canTap || !current) return;
    const t = setInterval(() => {
      const n = pending.current;
      if (n <= 0) return;
      pending.current = 0;
      tapClubDerby(data.kind, current.i, n)
        .then((r) => { if (r.club_total != null) setClubTaps((x) => Math.max(x, r.club_total ?? 0)); })
        .catch(() => undefined);
    }, 700);
    return () => clearInterval(t);
  }, [canTap, current, data.kind]);

  useEffect(() => {
    if (!current) return;
    const ms = new Date(current.ends_at).getTime() - serverNow(offset) + 600;
    const t = setTimeout(() => queryClient.invalidateQueries({ queryKey: ["club-derby", data.kind] }), Math.max(300, ms));
    return () => clearTimeout(t);
  }, [current, offset, queryClient, data.kind]);

  if (!current) return <Card><p className="text-center text-xs text-ink-mist">Подводим итоги…</p></Card>;
  const total = data.episode_seconds * 1000;
  const left = Math.max(0, new Date(current.ends_at).getTime() - serverNow(offset));
  const pool = data.kind === "team" ? clubTaps : taps;
  const full = cap * Math.max(1, tappers);
  const bonus = (Math.min(pool, full) / full) * data.tap_bonus_pct;

  const tap = () => {
    if (taps >= cap) return false;
    setTaps((n) => n + 1);
    if (data.kind === "team") setClubTaps((n) => n + 1);
    pending.current += 1;
    return true;
  };

  return (
    <Card className="border border-red-500/30">
      <p className="text-center text-caption text-ink-mist">{title}</p>
      {children}
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/40">
        <div className="h-full bg-red-500 transition-all" style={{ width: `${(left / total) * 100}%` }} />
      </div>
      {tug && <Tug mine={tug.mine * (1 + bonus / 100)} rival={tug.rival} />}
      {canTap ? (
        <TapPad
          onTap={tap}
          fill={Math.min(1, pool / full)}
          bonus={bonus}
          hint={hint}
          footer={
            <>
              {data.kind === "team" && <p className="text-micro text-ink-mist">Твои тапы: {Math.min(taps, cap)} из {cap}</p>}
              {xp && <p className="text-micro text-accent-lime">🧒 Воспитаннику: +{xp.play + Math.floor((xp.taps * Math.min(taps, cap)) / cap)} опыта{xp.win ? `, за победу ещё +${xp.win}` : ""}</p>}
            </>
          }
          done={taps >= cap}
        />
      ) : (
        <p className="mt-3 text-center text-xs text-ink-mist">{hint}</p>
      )}
    </Card>
  );
}

/** Who is on top right now: our strength with the support bonus against the rival's. */
function Tug({ mine, rival }: { mine: number; rival: number }) {
  const share = mine + rival > 0 ? (mine / (mine + rival)) * 100 : 50;
  return (
    <div className="mt-3">
      <div className="mb-1 flex justify-between text-micro">
        <span className="text-ink-chalk">Мы <b className="text-accent-lime">{mine.toFixed(1)}</b></span>
        <span className="text-ink-chalk"><b className="text-red-400">{rival.toFixed(1)}</b> соперник</span>
      </div>
      <div className="relative h-3 overflow-hidden rounded-full bg-red-500/70">
        <motion.div className="h-full bg-accent-lime" initial={false} animate={{ width: `${share}%` }} transition={{ type: "spring", stiffness: 160, damping: 20 }} />
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/60" />
      </div>
    </div>
  );
}

const CROWD = [
  [0, "🤫 Тишина на трибунах"],
  [0.25, "🗣 Гул трибун"],
  [0.5, "🎶 Трибуны поют"],
  [0.85, "📯 Стадион гудит!"],
  [1, "🔥 Рёв! Максимум поддержки"],
] as const;

type Burst = { id: number; x: number; y: number };

/** The tap game: instant pointer taps, «+1» bursts where the finger hit, a
 * streak counter and the crowd meter. The server caps what counts. */
function TapPad({ onTap, fill, bonus, hint, footer, done }: {
  onTap: () => boolean; fill: number; bonus: number; hint: string; footer: React.ReactNode; done: boolean;
}) {
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [streak, setStreak] = useState(0);
  const last = useRef(0);
  const seq = useRef(0);
  const crowd = [...CROWD].reverse().find(([at]) => fill >= at)?.[1] ?? CROWD[0][1];

  useEffect(() => {
    if (streak === 0) return;
    const t = setTimeout(() => setStreak(0), 700);
    return () => clearTimeout(t);
  }, [streak]);

  const press = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!onTap()) return;
    const now = Date.now();
    setStreak((n) => (now - last.current < 450 ? n + 1 : 1));
    last.current = now;
    haptic(fill >= 0.85 ? "medium" : "light");
    const rect = e.currentTarget.getBoundingClientRect();
    const id = ++seq.current;
    const x = Number.isFinite(e.clientX) && e.clientX ? e.clientX - rect.left : rect.width / 2;
    const y = Number.isFinite(e.clientY) && e.clientY ? e.clientY - rect.top : rect.height / 2;
    setBursts((b) => [...b.slice(-10), { id, x: x || 56, y: y || 56 }]);
    setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 650);
  };

  return (
    <div className="mt-3 flex flex-col items-center gap-2">
      <p className="text-xs font-semibold text-ink-chalk">{crowd}</p>
      <div className="relative">
        <motion.div
          className="absolute inset-0 rounded-full bg-accent-lime/30"
          animate={{ scale: 1 + fill * 0.35, opacity: 0.25 + fill * 0.5 }}
          transition={{ duration: 0.25 }}
        />
        <motion.button
          whileTap={{ scale: 0.86 }}
          onPointerDown={press}
          disabled={done}
          className={`relative flex h-28 w-28 touch-none select-none items-center justify-center rounded-full text-5xl shadow-lg ${done ? "bg-gradient-to-b from-orange-400 to-red-600" : "bg-gradient-to-b from-accent-lime to-green-600"}`}
          aria-label="Поддержать"
        >
          {done ? "🔥" : "📣"}
          <AnimatePresence>
            {bursts.map((b) => (
              <motion.span
                key={b.id}
                className="pointer-events-none absolute font-display text-lg font-bold text-white drop-shadow"
                style={{ left: b.x - 10, top: b.y - 14 }}
                initial={{ opacity: 1, y: 0, scale: 0.8 }}
                animate={{ opacity: 0, y: -48, scale: 1.2 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6 }}
              >
                +1
              </motion.span>
            ))}
          </AnimatePresence>
        </motion.button>
        {streak >= 5 && (
          <motion.span
            key={streak}
            initial={{ scale: 1.4 }}
            animate={{ scale: 1 }}
            className="absolute -right-12 top-1 rounded-full bg-orange-500 px-2 py-0.5 font-mono text-micro font-bold text-white"
          >
            ×{streak}
          </motion.span>
        )}
      </div>
      <p className="text-center text-xs text-ink-chalk">
        {done ? "Максимум поддержки — болей дальше!" : hint} <b className="text-accent-lime">+{bonus.toFixed(1)}%</b> к силе
      </p>
      <div className="w-48"><Bar value={Math.round(fill * 100)} max={100} tone={fill >= 1 ? "bg-orange-500" : "bg-accent-lime"} /></div>
      {footer}
    </div>
  );
}
