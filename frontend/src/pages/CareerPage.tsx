import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import {
  createCareerSeason,
  fetchCareer,
  leaveCareer,
  respondCareerInvite,
  setCareerLineup,
  startCareerWithoutFriend,
  type CareerSeason,
  type CareerSlot,
  type CareerSquadCard,
  type CareerRoundReport,
  type CareerDivision,
  type CareerView,
  type TacticsCatalog,
} from "@/api/career";
import { fetchFriends } from "@/api/friends";
import CareerSquad from "@/components/career/CareerSquad";
import { PlanEditor, ScoutingCard, TacticsBoard } from "@/components/career/CareerTactics";
import { SetPiecesCard, SquadWarnings } from "@/components/career/SetPiecesCard";
import { CoachProfileCard, ObjectiveCard, ProgramCard, TrainingCard } from "@/components/career/CareerManagement";
import CupCard from "@/components/career/CupCard";
import { FlankDuelsCard } from "@/components/career/FlankDuels";
import { CoachSpecCard, MoraleCard } from "@/components/career/Morale";
import { LiveBar, LiveMatchCenter } from "@/components/career/CareerLive";
import { FansCard, HotSeatBanner, LegendsCard, MomentCard, NewsFeed } from "@/components/career/CareerClub";
import { FoldCard } from "@/components/career/FoldCard";
import { AwaySummaryCard, PostMatchCard, PreMatchCard, useAwaySummary } from "@/components/career/MatchScreens";
import { PrepTabs, type PrepTab } from "@/components/career/PrepTabs";
import { CoachExtras } from "@/components/career/CoachExtras";
import { MarkingCard, PlanHints, RolesCard } from "@/components/career/RolesMarking";
import { OffseasonPanel, SeasonSummaryView } from "@/components/career/Offseason";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import EmptyState from "@/components/common/EmptyState";
import { ListSkeleton } from "@/components/common/Skeleton";
import {
  IconCalendar, IconChart, IconChevronRight, IconClock, IconCoin, IconProfile, IconTactics, IconTarget, IconTrophy, IconUsers, IconWhistle,
} from "@/components/icons";
import GameHero from "@/components/common/GameHero";
import { EnergyBar } from "@/components/career/EnergyBar";
import { FORMATIONS, MENTALITIES, PLAYSTYLES } from "@/lib/clubTactics";
import { formatGameError } from "@/lib/errors";
import { CATEGORY_POSITIONS } from "@/lib/formation";
import { haptic } from "@/lib/telegram";
import { CareerCrest } from "@/components/career/CareerCrest";
import { careerArt } from "@/lib/careerArt";

type Tab = "prep" | "calendar" | "club" | "profile";
type CalendarTab = "table" | "rounds" | "scorers" | "cup";

/** Round times in the viewer's own time zone (the server schedules them in
 * its own one, e.g. 12:00/19:00 Moscow). */
function localSlots(view: CareerView): string[] {
  if (!view.slot_times?.length) return view.slots;
  return view.slot_times.map((t) => new Date(t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
}

function formatWhen(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const time = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `сегодня в ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `завтра в ${time}`;
  return `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })} в ${time}`;
}

/** "Карьера тренера": a weekly 8-team league (14 rounds, 12:00 and 19:00
 * daily) with the player's own cards, solo or together with a friend. */
export default function CareerPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["career"], queryFn: fetchCareer,
    // Faster while a live match is at half-time: the second half follows the break.
    refetchInterval: (query) => (query.state.data?.season?.live || query.state.data?.season?.second_half ? 15_000 : 60_000),
  });
  const [error, setError] = useState<string | null>(null);
  const onView = (view: CareerView) => {
    setError(null);
    queryClient.setQueryData(["career"], view);
    queryClient.invalidateQueries({ queryKey: ["attention"] });
  };
  const onError = (err: unknown) => setError(formatGameError(err, "Не получилось"));

  if (isLoading || !data) return <ListSkeleton count={4} />;

  return (
    <div className="flex flex-col gap-4">
      <GameHero game="career" title="Карьера тренера" />
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}

      {data.invite && <InviteCard view={data} onView={onView} onError={onError} />}

      {!data.season || data.season.status === "finished" || data.season.my_status === "left" ? (
        <>
          {data.profile && <CoachProfileCard profile={data.profile} />}
          {data.profile?.coach && <CoachSpecCard coach={data.profile.coach} onView={onView} onError={onError} />}
          {data.profile && <CoachExtras achievements={data.profile.achievements} />}
          {data.season?.status === "finished" && <FinishedCard season={data.season} catalog={data.tactics_catalog ?? null} />}
          {data.season?.my_status === "left" && data.season.status !== "finished" && (
            <p className="rounded-2xl bg-bg-surface p-4 text-sm text-ink-mist">Ты покинул сезон. Можно начать новый.</p>
          )}
          {!data.invite && <NewSeason view={data} onView={onView} onError={onError} />}
        </>
      ) : data.season.status === "pending" ? (
        <>
          {data.profile && <CoachProfileCard profile={data.profile} />}
          <PendingCard season={data.season} onView={onView} onError={onError} />
        </>
      ) : (
        <ActiveSeason
          season={data.season} catalog={data.tactics_catalog ?? null} onView={onView} onError={onError}
          coach={data.profile && (
            <>
              <CoachProfileCard profile={data.profile} />
              {data.profile.coach && <CoachSpecCard coach={data.profile.coach} onView={onView} onError={onError} />}
              <CoachExtras achievements={data.profile.achievements} />
            </>
          )}
        />
      )}
    </div>
  );
}

type Handlers = { onView: (v: CareerView) => void; onError: (e: unknown) => void };

function NewSeason({ view, onView, onError }: { view: CareerView } & Handlers) {
  const [params] = useSearchParams();
  const presetFriend = Number(params.get("friend")) || null;
  const [withFriend, setWithFriend] = useState<boolean>(!!presetFriend);
  const [friendId, setFriendId] = useState<number | null>(presetFriend);
  const { data: friends } = useQuery({ queryKey: ["friends"], queryFn: fetchFriends, enabled: withFriend });
  const create = useMutation({
    mutationFn: () => createCareerSeason(withFriend ? friendId ?? undefined : undefined),
    onSuccess: (v) => { haptic("medium"); onView(v); },
    onError,
  });

  if (!view.enabled) {
    return <p className="rounded-2xl bg-bg-surface p-4 text-sm text-ink-mist">Карьера сейчас недоступна — загляни позже.</p>;
  }
  const division = view.division;
  const pct = division?.reward_pct ?? 100;
  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-bg-surface p-4">
      <div className="text-sm text-ink-mist">
        <div className="flex items-center gap-3">
          {careerArt("scenes", "new_season") && <img src={careerArt("scenes", "new_season")} alt="" decoding="async" className="h-16 w-16 shrink-0 object-contain" />}
          <p className="font-display text-base font-bold text-ink-chalk">Сезон на неделю</p>
        </div>
        <p className="mt-1">
          8 команд, 14 туров — по два в день, в {localSlots(view).join(" и ")}. {view.coached_club
            ? <>Играешь составом «<b className="text-ink-chalk">{view.coached_club.name}</b>» — клуба, который тренируешь в «Менеджере»: </>
            : "Играешь своими карточками: "}заявка из 22
          игроков, следи за усталостью и травмами. Вход бесплатный.
        </p>
      </div>

      <div>
        {division && <DivisionCard division={division} divisions={view.divisions ?? []} />}
        <p className="mt-1.5 flex items-center gap-1 text-caption text-ink-mist">
          Чемпиону: {Math.round(((view.place_rewards[0] ?? 0) * pct) / 100)} <IconCoin size={11} className="text-accent-lime" /> и трофей
        </p>
      </div>

      <label className="flex items-center justify-between gap-3 text-sm text-ink-chalk">
        <span className="flex items-center gap-2"><IconUsers size={16} className="text-accent-lime" /> Сезон с другом</span>
        <input type="checkbox" checked={withFriend} onChange={(e) => setWithFriend(e.target.checked)} className="h-5 w-5 accent-accent-lime" />
      </label>
      {withFriend && (
        <div className="flex flex-col gap-1.5">
          {!friends?.friends.length ? (
            <EmptyState compact icon={IconUsers} title="Пока нет друзей"
              description="Добавь друга — и сыграйте сезон вместе."
              action={<Link to="/friends" className="rounded-xl bg-white/10 px-4 py-2 text-caption font-bold text-ink-chalk active:scale-95">Найти друзей</Link>} />
          ) : (
            friends.friends.map(({ user }) => (
              <button
                key={user.id}
                onClick={() => setFriendId(user.id)}
                className={`rounded-xl px-3 py-2 text-left text-sm ${friendId === user.id ? "bg-accent-lime/15 text-accent-lime" : "bg-bg-raised text-ink-chalk"}`}
              >
                {user.first_name || user.username || "Игрок"}
              </button>
            ))
          )}
          <p className="text-caption text-ink-mist-dim">Друг будет в той же лиге: два личных матча, общая таблица. Если не ответит за сутки — его место займёт бот.</p>
        </div>
      )}

      <button
        onClick={() => create.mutate()}
        disabled={create.isPending || (withFriend && !friendId)}
        className="rounded-2xl bg-floodlight py-3 font-display text-base font-bold text-bg-base active:scale-95 disabled:opacity-40"
      >
        {create.isPending ? "Собираем лигу..." : withFriend ? "Пригласить и начать" : "Начать сезон"}
      </button>
    </section>
  );
}

function DivisionCard({ division, divisions }: { division: CareerDivision; divisions: CareerDivision[] }) {
  return (
    <div className="rounded-2xl bg-bg-raised p-3">
      <div className="flex items-center gap-3">
        <DivisionBadge division={division.division} size="h-14 w-14" />
        <div className="min-w-0">
          <p className="text-micro uppercase tracking-wider text-ink-mist">Твой дивизион</p>
          <p className="font-display text-base font-bold text-ink-chalk">{division.name}</p>
        </div>
      </div>
      <p className="mt-1 text-caption text-ink-mist">
        Соперники: {division.bot_level_label} · награды ×{division.reward_pct / 100}.
        {division.promote > 0 && division.division > 1 && ` Места 1–${division.promote} — повышение.`}
        {division.relegate > 0 && division.division < division.count && ` Последние ${division.relegate} — вылет.`}
        {" "}Сложность растёт вместе с дивизионом.
      </p>
      {divisions.length > 1 && (
        <div className="mt-2 flex items-end justify-between gap-1" aria-label="Лестница дивизионов">
          {[...divisions].reverse().map((d) => {
            const here = d.division === division.division;
            return careerArt("divisions", d.division) ? (
              <img key={d.division} src={careerArt("divisions", d.division)} alt={d.name} title={d.name} decoding="async"
                className={`object-contain ${here ? "h-10 w-10" : d.division > division.division ? "h-7 w-7 opacity-60" : "h-7 w-7 opacity-30 grayscale"}`} />
            ) : (
              <span key={d.division} title={d.name}
                className={`h-1.5 flex-1 rounded-full ${here ? "bg-accent-lime" : d.division > division.division ? "bg-white/25" : "bg-white/10"}`} />
            );
          })}
        </div>
      )}
    </div>
  );
}

function InviteCard({ view, onView, onError }: { view: CareerView } & Handlers) {
  const invite = view.invite!;
  const respond = useMutation({ mutationFn: (accept: boolean) => respondCareerInvite(invite.season_id, accept), onSuccess: onView, onError });
  return (
    <section className="rounded-3xl bg-accent-lime/10 p-4 ring-1 ring-accent-lime/30">
      <p className="font-display text-base font-bold text-ink-chalk">{invite.from_name} зовёт в общий сезон</p>
      <p className="mt-1 text-xs text-ink-mist">
        {invite.difficulty_label}. Ответить до {formatWhen(invite.expires_at)}.
      </p>
      <div className="mt-3 flex gap-2">
        <button onClick={() => respond.mutate(true)} disabled={respond.isPending} className="flex-1 rounded-xl bg-floodlight py-2.5 text-sm font-bold text-bg-base disabled:opacity-50">
          Принять
        </button>
        <button onClick={() => respond.mutate(false)} disabled={respond.isPending} className="flex-1 rounded-xl bg-white/5 py-2.5 text-sm font-semibold text-ink-mist disabled:opacity-50">
          Отказаться
        </button>
      </div>
    </section>
  );
}

function PendingCard({ season, onView, onError }: { season: CareerSeason } & Handlers) {
  const queryClient = useQueryClient();
  const start = useMutation({ mutationFn: () => startCareerWithoutFriend(season.id), onSuccess: onView, onError });
  const cancel = useMutation({
    mutationFn: leaveCareer,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["career"] }),
    onError,
  });
  const friend = season.participants.find((p) => p.status === "invited");
  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-bg-surface p-4">
      <p className="font-display text-base font-bold text-ink-chalk">Ждём ответа {friend?.name ?? "друга"}</p>
      <p className="flex items-center gap-1.5 text-xs text-ink-mist">
        <IconClock size={13} /> Если не ответит до {formatWhen(season.invite_expires_at)}, сезон начнётся с ботом вместо него.
      </p>
      {season.is_creator && (
        <div className="flex gap-2">
          <button onClick={() => start.mutate()} disabled={start.isPending} className="flex-1 rounded-xl bg-floodlight py-2.5 text-sm font-bold text-bg-base disabled:opacity-50">
            Начать без друга
          </button>
          <button onClick={() => cancel.mutate()} disabled={cancel.isPending} className="rounded-xl bg-white/5 px-4 py-2.5 text-sm font-semibold text-ink-mist disabled:opacity-50">
            Отменить
          </button>
        </div>
      )}
    </section>
  );
}

function FinishedCard({ season, catalog }: { season: CareerSeason; catalog: TacticsCatalog | null }) {
  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-bg-surface p-4">
      <div className="flex items-center gap-3">
        {season.final_place === 1 && careerArt("achievements", "title")
          ? <img src={careerArt("achievements", "title")} alt="" decoding="async" className="h-14 w-14 shrink-0 object-contain" />
          : careerArt("divisions", season.division?.division)
            ? <DivisionBadge division={season.division?.division} size="h-12 w-12" />
            : <IconTrophy size={28} className={season.final_place === 1 ? "text-rarity-legendary" : "text-ink-mist"} />}
        <div>
          <p className="font-display text-base font-bold text-ink-chalk">
            {season.final_place ? `Сезон завершён: ${season.final_place} место` : "Сезон завершён"}
          </p>
          <p className="flex items-center gap-1 text-xs text-ink-mist">
            Заработано: {season.coins_earned} <IconCoin size={11} className="text-accent-lime" />
          </p>
        </div>
      </div>
      {season.next_division && season.division && <DivisionMove from={season.division} to={season.next_division} />}
      {season.summary && <SeasonSummaryView summary={season.summary} catalog={catalog} />}
      <StandingsTable season={season} />
    </section>
  );
}

function DivisionMove({ from, to }: { from: CareerDivision; to: CareerDivision }) {
  const up = to.division < from.division;
  const down = to.division > from.division;
  const tone = up ? "bg-accent-lime/15 text-accent-lime" : down ? "bg-red-500/10 text-red-400" : "bg-white/5 text-ink-mist";
  const text = up ? `Повышение! Следующий сезон — ${to.name}`
    : down ? `Вылет. Следующий сезон — ${to.name}`
      : `Остаёшься в дивизионе «${from.name}»`;
  return (
    <p className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${tone}`}>
      <DivisionBadge division={to.division} size="h-8 w-8" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

/** The division's league badge (assets/career/divisions/<n>.webp); nothing without the art. */
function DivisionBadge({ division, size }: { division: number | null | undefined; size: string }) {
  const art = careerArt("divisions", division);
  return art ? <img src={art} alt="" decoding="async" className={`${size} shrink-0 object-contain`} /> : null;
}

/** The season in three sections: «Подготовка» (tactic, squad, training),
 * «Календарь» (table, rounds, cup) and «Профиль» (the coach); the next
 * match stays on top of all of them. */
function ActiveSeason({ season, catalog, coach, onView, onError }: {
  season: CareerSeason; catalog: TacticsCatalog | null; coach: ReactNode;
} & Handlers) {
  const hasTactics = (season.tactics_version ?? 0) > 0;
  const [tab, setTab] = useState<Tab>("prep");
  const [prep, setPrep] = useState<PrepTab>(season.scouting && hasTactics ? "tactic" : "squad");
  const [cal, setCal] = useState<CalendarTab>("table");
  // Off «Подготовка» the match at the break is a one-row bar until opened.
  const [liveOpen, setLiveOpen] = useState(false);
  const prepTabs = useRef<HTMLDivElement>(null);
  // The section opens below the tiles: bring it into view.
  const openPrep = (next: PrepTab) => {
    setPrep(next);
    haptic("light");
    prepTabs.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const leave = useMutation({
    mutationFn: leaveCareer,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["career"] }),
    onError,
  });
  const away = useAwaySummary(season);
  const nextRound = season.rounds[season.rounds_played];
  const myMatch = nextRound?.matches.find((m) => m.home === season.my_team_index || m.away === season.my_team_index);
  const opponent = myMatch ? season.teams[myMatch.home === season.my_team_index ? myMatch.away : myMatch.home] : null;
  const myRow = season.table.findIndex((r) => r.team_index === season.my_team_index);
  const league = `${season.division?.name ?? season.difficulty_label} · тур ${Math.min(season.rounds_played + 1, season.total_rounds)} из ${season.total_rounds}${myRow >= 0 ? ` · ${myRow + 1} место` : ""}`;
  const rolesSet = Object.keys(season.roles ?? {}).length;
  const planRules = (season.match_plan?.rules ?? []).length;

  return (
    <>
      {season.manager_club && (
        <button type="button" onClick={() => navigate("/play/manager")} data-testid="career-manager-club"
          className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-sky-500/20 to-bg-surface p-3 text-left ring-1 ring-sky-300/30 active:scale-[0.99]">
          <span className="text-2xl">🧢</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-ink-chalk">Тренируешь «{season.manager_club.name}»</span>
            <span className="block text-micro text-ink-mist">Состав клуба президента · итоги сезона, деньги и статистика идут в «Менеджер»</span>
          </span>
          <span className="text-ink-mist">›</span>
        </button>
      )}
      {season.live && (tab === "prep" || liveOpen ? (
        <>
          <LiveMatchCenter live={season.live} catalog={catalog} seasonId={season.id} talks={season.morale?.talks}
            onView={onView} onError={onError} />
          {tab !== "prep" && (
            <button type="button" onClick={() => setLiveOpen(false)} className="-mt-1 self-center text-micro font-semibold text-ink-mist underline underline-offset-2">
              Свернуть матч
            </button>
          )}
        </>
      ) : <LiveBar live={season.live} onOpen={() => setLiveOpen(true)} />)}
      {season.second_half && (
        <button
          type="button"
          onClick={() => navigate(`/play/career/seasons/${season.id}/rounds/${season.second_half!.round}/matches/${season.second_half!.match_index}`)}
          className="flex items-center gap-3 rounded-3xl bg-gradient-to-br from-bg-surface to-bg-raised p-4 text-left ring-1 ring-red-400/40 active:scale-[0.99]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/15">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-caption font-bold uppercase tracking-wider text-red-300">Live · тур {season.second_half.round + 1}</span>
            <span className="block font-display text-base font-bold text-ink-chalk">Второй тайм в эфире</span>
            <span className="block text-caption text-ink-mist">Смотреть вживую — счёт узнаешь вместе со всеми</span>
          </span>
          <span className="text-lg text-ink-mist">›</span>
        </button>
      )}
      {season.scouting && !season.live ? (
        <PreMatchCard season={season} when={formatWhen(nextRound?.at ?? null)} league={league} onSquad={() => openPrep("squad")} />
      ) : (
        <section className="rounded-3xl bg-bg-surface p-4">
          <p className="text-xs text-ink-mist">{league}</p>
          {opponent && myMatch && (
            <>
              <p className="mt-3 text-micro uppercase tracking-wider text-ink-mist">Следующий матч · {formatWhen(nextRound.at)}</p>
              <p className="flex items-center gap-2 break-words font-display text-base font-bold text-ink-chalk">
                <CareerCrest name={opponent.name} size={28} />
                <span className="min-w-0">{myMatch.home === season.my_team_index ? "Дома" : "В гостях"}: {opponent.name}</span>
              </p>
              <p className="text-xs text-ink-mist">
                {opponent.is_bot ? `Сила соперника ~${opponent.strength ?? "?"}` : "Матч с другом"}
              </p>
            </>
          )}
        </section>
      )}

      {!season.live && !season.second_half && (away.count > 0
        ? <AwaySummaryCard season={season} from={away.from} onClose={away.close} />
        : <PostMatchCard key={`${season.id}:${season.rounds_played}`} season={season} />)}

      {!season.live && <MomentCard season={season} onView={onView} onError={onError} />}

      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-bg-surface p-1" role="tablist" aria-label="Разделы карьеры">
        {([
          ["prep", "Подготовка", IconTactics], ["calendar", "Календарь", IconCalendar], ["club", "Клуб", IconUsers], ["profile", "Профиль", IconProfile],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-micro font-semibold ${tab === id ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}
          >
            <Icon size={15} aria-hidden="true" />{label}
          </button>
        ))}
      </div>

      {tab === "prep" && (
        <>
          {season.scouting && !season.live && <OffseasonPanel season={season} catalog={catalog} onView={onView} onError={onError} />}
          <div ref={prepTabs} className="scroll-mt-20">
            <PrepTabs season={season} value={prep} onChange={openPrep} />
          </div>
          {prep !== "squad" && season.live && (
            <EmptyState compact icon={IconWhistle} title={`Идёт тур ${season.live.round + 1}`}
              description="Указания на второй тайм — в матч-центре выше. Подготовка к следующему туру откроется после финального свистка." />
          )}
          {prep !== "squad" && !season.live && (!season.scouting || !hasTactics || !catalog) && (
            hasTactics ? (
              <EmptyState compact icon={IconClock} title="Соперник ещё не известен"
                description="Подготовка к туру откроется, когда определится следующий соперник." />
            ) : (
              <EmptyState compact icon={IconTactics} title="Этот сезон — по прежним правилам"
                description="Сыгранность и план на матч появятся в следующем сезоне." />
            )
          )}
          {prep === "tactic" && season.scouting && !season.live && hasTactics && catalog && (
            <>
              <SquadWarnings warnings={season.squad_warnings} />
              <MoraleCard season={season} onView={onView} onError={onError} />
              <ScoutingCard scouting={season.scouting} catalog={catalog} difficultyLabel={season.difficulty_label} />
              <TacticsBoard season={season} catalog={catalog} onView={onView} onError={onError} />
              {season.squad.some((e) => e.duel_style) && (
                <FoldCard title="Дуэли на флангах" status="Кто кого обыгрывает">
                  <FlankDuelsCard season={season} onView={onView} onError={onError} onSquad={() => openPrep("squad")} />
                </FoldCard>
              )}
              <FoldCard title="План на матч" status={planRules ? `Правил: ${planRules}` : season.plan_hints?.length ? "Есть подсказки" : "Не задан"}>
                <PlanHints season={season} />
                <PlanEditor season={season} catalog={catalog} onView={onView} onError={onError} />
              </FoldCard>
              <FoldCard title="Опека" status={season.scouting.marking?.target_name ?? "Не назначена"}>
                <MarkingCard season={season} onView={onView} onError={onError} />
              </FoldCard>
              <FoldCard title="Роли игроков" status={rolesSet ? `Назначено: ${rolesSet}` : "По умолчанию"}>
                <RolesCard season={season} catalog={catalog} onView={onView} onError={onError} />
              </FoldCard>
              <FoldCard title="Стандарты" status="Угловые и штрафные">
                <SetPiecesCard season={season} catalog={catalog} onView={onView} onError={onError} />
              </FoldCard>
            </>
          )}
          {prep === "training" && season.scouting && !season.live && hasTactics && catalog && (
            <>
              <TrainingCard season={season} onView={onView} onError={onError} />
              <ProgramCard season={season} onView={onView} onError={onError} />
            </>
          )}
          {prep === "squad" && hasTactics && (
            <>
              <SquadWarnings warnings={season.squad_warnings} />
              <CareerSquad season={season} catalog={catalog} onView={onView} onError={onError} />
            </>
          )}
          {prep === "squad" && !hasTactics && <LineupEditor season={season} onView={onView} onError={onError} />}
        </>
      )}

      {tab === "calendar" && (
        <>
          <div className={`grid ${season.cup ? "grid-cols-4" : "grid-cols-3"} gap-1 rounded-2xl bg-bg-base/40 p-1`} role="tablist" aria-label="Календарь">
            {([
              ["table", "Таблица", IconChart], ["rounds", "Расписание", IconCalendar], ["scorers", "Бомбардиры", IconTarget],
              ...(season.cup ? [["cup", "Кубок", IconTrophy] as const] : []),
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                role="tab"
                aria-selected={cal === id}
                onClick={() => setCal(id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-micro font-semibold ${cal === id ? "bg-bg-raised text-ink-chalk" : "text-ink-mist"}`}
              >
                <Icon size={14} aria-hidden="true" />{label}
              </button>
            ))}
          </div>
          {cal === "table" && <section className="rounded-3xl bg-bg-surface p-4"><StandingsTable season={season} /></section>}
          {cal === "rounds" && <Calendar season={season} />}
          {cal === "scorers" && <TopScorers season={season} />}
          {cal === "cup" && season.cup && <CupCard season={season} onView={onView} onError={onError} />}
        </>
      )}

      {tab === "club" && (
        <>
          <NewsFeed season={season} />
          <FansCard season={season} />
          <LegendsCard season={season} />
        </>
      )}

      {tab === "profile" && (
        <>
          {coach}
          <HotSeatBanner season={season} />
          {hasTactics && <ObjectiveCard season={season} onView={onView} onError={onError} />}
        </>
      )}

      {tab === "profile" && (
        <button onClick={() => setConfirmLeave(true)} className="self-center text-xs text-ink-mist-dim underline underline-offset-2">
          Покинуть сезон
        </button>
      )}
      <ConfirmDialog
        open={confirmLeave}
        title="Покинуть сезон?"
        description="Оставшиеся матчи будут засчитаны поражениями 0:3, награда за место не начислится."
        danger
        confirmLabel="Покинуть"
        onConfirm={() => { setConfirmLeave(false); leave.mutate(); }}
        onCancel={() => setConfirmLeave(false)}
      />
    </>
  );
}

function StandingsTable({ season }: { season: CareerSeason }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-ink-mist-dim">
          <th className="pb-1 text-left font-normal">#</th>
          <th className="pb-1 text-left font-normal">Команда</th>
          <th className="pb-1 text-right font-normal">И</th>
          <th className="pb-1 text-right font-normal">Р</th>
          <th className="pb-1 text-right font-normal">О</th>
        </tr>
      </thead>
      <tbody>
        {season.table.map((row, i) => {
          const team = season.teams[row.team_index];
          const me = row.team_index === season.my_team_index;
          const div = season.division;
          const zone = !div ? "" : i < div.promote && div.division > 1 ? "border-l-2 border-accent-lime"
            : i >= season.table.length - div.relegate && div.division < div.count ? "border-l-2 border-red-400" : "";
          return (
            <tr key={row.team_index} className={me ? "font-bold text-accent-lime" : !team.is_bot ? "text-accent-cyan" : "text-ink-chalk"}>
              <td className={`py-1 pl-1 ${zone}`}>{i + 1}</td>
              <td className="max-w-[10rem] py-1"><span className="flex min-w-0 items-center gap-1.5"><CareerCrest name={team.name} size={18} /><span className="truncate">{team.name}</span></span></td>
              <td className="py-1 text-right font-mono">{row.played}</td>
              <td className="py-1 text-right font-mono">{row.gf - row.ga > 0 ? "+" : ""}{row.gf - row.ga}</td>
              <td className="py-1 text-right font-mono">{row.points}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Calendar({ season }: { season: CareerSeason }) {
  const navigate = useNavigate();
  return (
    <section className="flex flex-col gap-2">
      {season.rounds.map((round) => {
        const index = round.matches.findIndex((m) => m.home === season.my_team_index || m.away === season.my_team_index);
        const m = round.matches[index];
        if (!m) return null;
        const home = m.home === season.my_team_index;
        const opp = season.teams[home ? m.away : m.home];
        const played = m.hs !== null && m.as !== null;
        const own = played ? (home ? m.hs! : m.as!) : 0;
        const theirs = played ? (home ? m.as! : m.hs!) : 0;
        const tone = !played ? "text-ink-mist" : own > theirs ? "text-accent-lime" : own < theirs ? "text-red-400" : "text-ink-chalk";
        return (
          <button
            key={round.index}
            disabled={!m.has_events}
            onClick={() => navigate(`/play/career/seasons/${season.id}/rounds/${round.index}/matches/${index}`)}
            className="flex items-center gap-3 rounded-2xl bg-bg-surface px-3 py-2.5 text-left disabled:cursor-default"
          >
            <span className="w-10 shrink-0 font-mono text-caption text-ink-mist">Тур {round.index + 1}</span>
            <CareerCrest name={opp.name} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-ink-chalk">{home ? "vs" : "@"} {opp.name}</span>
              <span className="block text-micro text-ink-mist-dim">{formatWhen(round.at)}</span>
              {round.report && <RoundReport report={round.report} />}
            </span>
            <span className={`font-mono text-sm font-bold ${tone}`}>{played ? `${own}:${theirs}` : "—"}</span>
            {m.has_events && <IconChevronRight size={14} className="text-ink-mist-dim" />}
          </button>
        );
      })}
    </section>
  );
}

function TopScorers({ season }: { season: CareerSeason }) {
  const rows = season.top_scorers ?? [];
  if (!rows.length) {
    return <EmptyState compact icon={IconTarget} title="Голов пока нет" description="Список появится после первых сыгранных туров." />;
  }
  return (
    <ol className="flex flex-col gap-1 rounded-3xl bg-bg-surface p-4">
      {rows.map((r, i) => (
        <li key={`${r.team_index}:${r.name}`} className={`flex items-center gap-3 rounded-xl px-2 py-1.5 ${r.team_index === season.my_team_index ? "bg-accent-lime/10" : ""}`}>
          <span className="w-4 text-right font-mono text-caption text-ink-mist">{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink-chalk">{r.name}</span>
            <span className="block truncate text-micro text-ink-mist">{r.team}</span>
          </span>
          <span className="font-mono text-base font-bold text-ink-chalk">{r.goals}</span>
        </li>
      ))}
    </ol>
  );
}

function RoundReport({ report }: { report: CareerRoundReport }) {
  const parts: { text: string; tone: string }[] = [];
  if (report.red.length) parts.push({ text: `красная: ${report.red.join(", ")}`, tone: "text-red-400" });
  if (report.suspended.length) parts.push({ text: `дисквал.: ${report.suspended.join(", ")}`, tone: "text-red-400" });
  if (report.yellow.length) parts.push({ text: `жёлтые: ${report.yellow.join(", ")}`, tone: "text-yellow-300" });
  if (report.injured.length) parts.push({ text: `травма: ${report.injured.join(", ")}`, tone: "text-red-400" });
  if (report.auto_subs?.length) parts.push({ text: `автозамена: ${report.auto_subs.join(", ")}`, tone: "text-ink-mist" });
  if (report.form_up.length) parts.push({ text: `в форме: ${report.form_up.join(", ")}`, tone: "text-accent-lime" });
  if (!parts.length) return null;
  return (
    <span className="mt-0.5 block text-micro leading-snug">
      {parts.map((p, i) => (
        <span key={i} className={`${p.tone} block truncate`}>{p.text}</span>
      ))}
    </span>
  );
}

function LineupEditor({ season, onView, onError }: { season: CareerSeason } & Handlers) {
  const [slots, setSlots] = useState<Record<string, number>>(season.lineup);
  const [mentality, setMentality] = useState(season.mentality);
  const [playstyle, setPlaystyle] = useState(season.playstyle);
  const [picking, setPicking] = useState<CareerSlot | null>(null);
  // Tactics seasons edit formation/mentality/tactic on the prep tab; here
  // the saved tactic is just sent back unchanged with the players.
  const tacticsSeason = (season.tactics_version ?? 0) > 0;
  // Reset the local edit only when the saved lineup itself changes — not on
  // every background refetch, which would wipe unsaved changes each minute.
  const savedKey = JSON.stringify(season.lineup);
  useEffect(() => setSlots(JSON.parse(savedKey)), [savedKey]);
  const byId = useMemo(() => new Map(season.squad.map((s) => [s.card_id, s])), [season.squad]);
  const save = useMutation({
    mutationFn: (payload: { formation?: string; slots?: Record<string, number> }) =>
      setCareerLineup({
        slots: payload.slots ?? slots, formation: payload.formation ?? season.formation, mentality, playstyle,
        round_index: season.rounds_played,
        ...(tacticsSeason && season.tactic ? { tactic: season.tactic } : {}),
      }),
    onSuccess: (v) => { haptic("light"); onView(v); },
    onError,
  });
  const dirty = JSON.stringify(slots) !== JSON.stringify(season.lineup) || mentality !== season.mentality || playstyle !== season.playstyle;
  const inLineup = new Set(Object.values(slots));
  const bench = season.squad.filter((s) => !inLineup.has(s.card_id));

  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-bg-surface p-4">
      {tacticsSeason ? (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-ink-mist">Схема {season.formation} · заявка {season.squad.length} игроков</span>
          <span className="text-caption text-ink-mist-dim">тактика — во вкладке «Подготовка»</span>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <Select value={season.formation} options={FORMATIONS} onChange={(f) => save.mutate({ formation: f, slots: {} })} />
          <Select value={mentality} options={MENTALITIES} onChange={setMentality} />
          <Select value={playstyle} options={PLAYSTYLES} onChange={setPlaystyle} />
        </div>
      )}
      <p className="text-caption text-ink-mist">
        Пустые места, травмированных и дисквалифицированных автоматически заменит лучший свежий игрок заявки.
        Усталость снижает рейтинг, форма ▲ после победы добавляет. Три жёлтые или красная — пропуск тура.
      </p>
      <div className="flex flex-col divide-y divide-white/5">
        {season.slots.map((slot) => (
          <SquadRow key={slot.code} label={slot.code} entry={byId.get(slots[slot.code])} onClick={() => setPicking(slot)} />
        ))}
      </div>
      {bench.length > 0 && (
        <div>
          <p className="mb-1 text-caption font-semibold text-ink-mist">Запас</p>
          <div className="flex flex-col divide-y divide-white/5">
            {bench.map((entry) => <SquadRow key={entry.card_id} label="—" entry={entry} />)}
          </div>
        </div>
      )}
      <button
        onClick={() => save.mutate({})}
        disabled={!dirty || save.isPending}
        className="rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base active:scale-95 disabled:opacity-40"
      >
        {save.isPending ? "Сохраняем..." : dirty ? "Сохранить состав" : "Состав сохранён"}
      </button>

      {picking && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={() => setPicking(null)}>
          <div
            className="max-h-[75vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-2 font-display text-base font-bold text-ink-chalk">Позиция {picking.code}</p>
            {season.squad
              .filter((s) => {
                const position = s.card?.player.position ?? s.my_player?.position;
                return !!position && CATEGORY_POSITIONS[picking.category].includes(position);
              })
              .map((entry) => (
                <SquadRow
                  key={entry.card_id}
                  label={slots[picking.code] === entry.card_id ? "✓" : ""}
                  entry={entry}
                  onClick={() => {
                    const next = { ...slots };
                    for (const [code, id] of Object.entries(next)) if (id === entry.card_id) delete next[code];
                    next[picking.code] = entry.card_id;
                    setSlots(next);
                    setPicking(null);
                  }}
                />
              ))}
          </div>
        </div>
      )}
    </section>
  );
}

function SquadRow({ label, entry, onClick }: { label: string; entry?: CareerSquadCard; onClick?: () => void }) {
  const card = entry?.card;
  const mine = entry?.my_player;
  return (
    <button onClick={onClick} disabled={!onClick} className="flex w-full items-center gap-3 py-2 text-left">
      <span className="w-10 shrink-0 font-mono text-micro text-ink-mist">{label}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-ink-chalk">
          {mine ? (
            <>
              {mine.name} <span className="rounded bg-accent-lime/15 px-1 text-micro font-bold text-accent-lime">МОЙ ИГРОК</span>
            </>
          ) : card ? card.player.display_name : entry ? "Карточка продана" : "Авто"}
        </span>
        {card && <span className="text-micro text-ink-mist">{card.player.position} · {card.player.rating}</span>}
        {mine && <span className="text-micro text-ink-mist">{mine.position} · {mine.rating}</span>}
      </span>
      {entry && entry.form !== 0 && entry.injured_rounds === 0 && entry.suspended_rounds === 0 && (
        <span
          className={`font-mono text-micro font-bold ${entry.form > 0 ? "text-accent-lime" : "text-red-400"}`}
          title="Форма на следующий матч"
        >
          {entry.form > 0 ? `▲+${entry.form}` : `▼${entry.form}`}
        </span>
      )}
      {entry && entry.yellows > 0 && entry.suspended_rounds === 0 && (
        <span className="flex items-center gap-0.5" title={`Жёлтых карточек: ${entry.yellows}`}>
          {Array.from({ length: entry.yellows }).map((_, i) => (
            <span key={i} className="h-3 w-2 rounded-[2px] bg-yellow-400" />
          ))}
        </span>
      )}
      {entry && entry.suspended_rounds > 0 ? (
        <span className="flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-micro font-semibold text-red-400">
          <span className="h-3 w-2 rounded-[2px] bg-red-500" /> дисквал. · {entry.suspended_rounds} т.
        </span>
      ) : entry && entry.injured_rounds > 0 ? (
        <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-micro font-semibold text-red-400">
          травма · {entry.injured_rounds} т.
        </span>
      ) : entry ? (
        <EnergyBar fatigue={entry.fatigue} />
      ) : null}
    </button>
  );
}

function Select({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-w-0 rounded-xl bg-bg-raised px-2 py-2 text-xs text-ink-chalk outline-none"
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
