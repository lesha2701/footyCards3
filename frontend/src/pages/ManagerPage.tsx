import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  cancelManagerOffer,
  endManagerContract,
  fetchManager,
  fetchManagerCatalog,
  fetchManagerMarket,
  fetchManagerMoves,
  fetchManagerPopular,
  fetchManagerScout,
  fetchManagerSummary,
  foundManagerClub,
  offerManagerContract,
  releaseManagerNpc,
  respondManagerOffer,
  setManagerMarket,
  fetchManagerTalks,
  openManagerTalk,
  seenManagerPresentation,
  type ManagerTalk,
  updateManagerClub,
  type ManagerCatalogFilter,
  type ManagerCatalogPlayer,
  type ManagerClub,
  type ManagerLeague,
  type ManagerLine,
  type ManagerMarketPlayer,
  type ManagerMove,
  type ManagerMoveKind,
  type ManagerSummary,
  type ManagerView,
} from "@/api/manager";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import EmptyState from "@/components/common/EmptyState";
import leagueArt from "@/assets/manager/league.webp";
import squadArt from "@/assets/manager/squad.webp";
import transfersArt from "@/assets/manager/transfers.webp";
import ShareButton from "@/components/common/ShareButton";
import { CupPanel, NewsPanel } from "@/components/manager/CupNewsPanel";
import { ListSkeleton } from "@/components/common/Skeleton";
import { IconCoin, IconProfile, IconSearch, IconTrophy } from "@/components/icons";
import DressingRoom from "@/components/manager/DressingRoom";
import EuroPanel from "@/components/manager/EuroPanel";
import LoansPanel from "@/components/manager/LoansPanel";
import MuseumPanel from "@/components/manager/MuseumPanel";
import RivalsPanel from "@/components/manager/RivalsPanel";
import ClubCardSheet from "@/components/manager/ClubCardSheet";
import { ExtendNpcForm, RenewContractForm } from "@/components/manager/RenewForms";
import AcademyPicker from "@/components/manager/AcademyPicker";
import AnalyticsPanel from "@/components/manager/AnalyticsPanel";
import CoachCareerPanel from "@/components/manager/CoachCareerPanel";
import CoachPanel from "@/components/manager/CoachPanel";
import NegotiationScene from "@/components/manager/NegotiationScene";
import SquadDepth from "@/components/manager/SquadDepth";
import StarPresentation from "@/components/manager/StarPresentation";
import MatchdayCard from "@/components/manager/MatchdayCard";
import MatchPlanPanel from "@/components/manager/MatchPlanPanel";
import SectionTitle from "@/components/manager/SectionTitle";
import Stadium from "@/components/manager/Stadium";
import TodayPanel, { Timeline } from "@/components/manager/TodayPanel";
import Emblem, { KitShirt } from "@/components/manager/Emblem";
import ManagerPitch from "@/components/manager/ManagerPitch";
import PresidentTab from "@/components/manager/PresidentTab";
import { ProspectClubSection, ProspectMeSection } from "@/components/manager/ProspectPanels";
import DealCheck from "@/components/manager/DealCheck";
import StaffTab, { StaffGarage } from "@/components/manager/StaffTab";
import StyleTab from "@/components/manager/StyleTab";
import TransferLight, { windowOpen } from "@/components/manager/TransferLight";
import { MIcon } from "@/lib/managerIcons";
import { artOf } from "@/lib/gameArt";
import { formatGameError } from "@/lib/errors";
import { goTo, parseGo, useFocusTarget } from "@/lib/managerFocus";
import { usePersistentState } from "@/lib/usePersistentState";
import { themeClass } from "@/lib/managerLook";
import { eur, trend } from "@/lib/managerMoney";
import { hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

const LINE_LABEL: Record<ManagerLine, string> = { GK: "Вратари", DEF: "Защита", MID: "Полузащита", FWD: "Атака" };

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" })} в ${d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
}

function Coins({ n, className = "" }: { n: number; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap ${className}`}>{n.toLocaleString("ru-RU")} <IconCoin className="h-3.5 w-3.5 shrink-0" /></span>;
}

function Trend({ pct }: { pct: number | null | undefined }) {
  if (!pct) return null;
  return <span className={`text-micro font-bold ${pct >= 0 ? "text-emerald-400" : "text-red-400"}`}>{trend(pct)}</span>;
}

type Tab = "club" | "transfers" | "office" | "staff";

/** «Персонал» opens once the club has started playing (a round, a season) or the
 * president already took a VIP — a newcomer isn't shown everything at once. */
function staffOpen(view: ManagerView, summary?: ManagerSummary): boolean {
  const club = view.club;
  if (!club) return false;
  const rounds = summary?.league?.status === "active" ? summary.league.rounds_played : summary?.league?.status === "finished" ? 1 : 0;
  return club.seasons_played > 0 || rounds > 0 || (view.shop.passes ?? []).some((p) => p.active);
}

/** «Менеджер»: your own club — your «Мой игрок» and an academy card always
 * start, other users' players (transfers, loans, contracts for seasons) and
 * catalog footballers; club money in euros; a 10-division pyramid with weekly
 * seasons (preseason transfer window + 15 rounds). */
export default function ManagerPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const { data, isLoading } = useQuery({ queryKey: ["manager"], queryFn: fetchManager, refetchInterval: 60_000 });
  const { data: summary } = useQuery({ queryKey: ["manager", "summary"], queryFn: fetchManagerSummary, refetchInterval: 60_000 });
  const [tab, setTabRaw] = useState<Tab>("club");
  const [seen, setSeen] = usePersistentState<string[]>("manager.seenTabs", []);
  // Old tab codes from tips and the home tile: «Я игрок» lives in «Трансферы», «Стиль» and «Лига» in «Клуб».
  const setTab = (t: string) => {
    if (t === "me") { setTabRaw("transfers"); goTo("offers"); return; }
    if (t === "style") { setTabRaw("club"); goTo("style"); return; }
    if (t === "league") { setTabRaw("club"); goTo("table"); return; }
    setTabRaw(t as Tab);
    if (!seen.includes(t)) setSeen([...seen, t]);
  };
  const [error, setError] = useState<string | null>(null);
  const [windowSheet, setWindowSheet] = useState(false);
  const [showSeen, setShowSeen] = useState(false);
  const onView = (v: ManagerView) => {
    setError(null);
    queryClient.setQueryData(["manager"], v);
    queryClient.invalidateQueries({ queryKey: ["manager", "summary"] });
    updateBalance(v.balance);
  };
  const onError = (err: unknown) => setError(formatGameError(err, "Не получилось"));
  const location = useLocation();
  const ready = !!data?.club;
  // The tabs stick right under the app's top bar (its height moves with Telegram's safe area).
  const [stickTop, setStickTop] = useState(0);
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>("header.safe-top");
    if (!bar) return;
    const set = () => setStickTop(bar.getBoundingClientRect().height);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    // `?go=<tab>:<target>` from the home tile: open the tab, then the action.
    const go = parseGo(location.search);
    if (!go || !ready) return;
    if (["club", "office", "staff", "transfers", "league", "me", "style"].includes(go.tab)) setTab(go.tab);
    goTo(go.target);
    navigate(location.pathname, { replace: true });
  }, [location.search, location.pathname, ready, navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !data) return <ListSkeleton />;
  if (!data.enabled) return <EmptyState icon={IconTrophy} title="«Менеджер» скоро вернётся" />;
  if (!data.has_player) {
    return (
      <EmptyState
        icon={IconProfile}
        title="Сначала создай своего игрока"
        description="«Мой игрок» — первый футболист твоего клуба, а ещё его могут купить другие менеджеры."
        action={<button onClick={() => navigate("/my-player")} className="rounded-xl bg-floodlight px-4 py-2 text-sm font-bold text-bg-base">Создать игрока</button>}
      />
    );
  }

  const club = data.club;
  const props = { view: data, onView, onError };
  const open = windowOpen(data.season, club);
  const art = artOf("manager");
  // The mode's avatar: its ring is the transfer window's light.
  const avatar = (
    <span className="relative flex w-[52px] shrink-0 items-center justify-center">
      <span className={`relative block h-12 w-12 overflow-hidden rounded-full ring-[3px] ${open ? "ring-emerald-400 shadow-[0_0_14px_-2px_rgba(52,211,153,0.9)]" : "ring-red-400/90"}`}>
        {art ? <img src={art} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center bg-bg-raised text-2xl">💼</span>}
      </span>
      <span className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 rounded-full px-1 text-[8px] font-black uppercase leading-tight text-bg-base ${open ? "bg-emerald-400" : "bg-red-400"}`}>
        {open ? "live" : "стоп"}
      </span>
    </span>
  );
  const barClass = "sticky z-20 -mx-1 flex items-stretch gap-1 rounded-2xl bg-bg-base p-1 shadow-[0_8px_16px_-8px_rgba(0,0,0,0.9)] ring-1 ring-white/5";
  const errorLine = error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>;
  if (!club) {
    // A newcomer: one screen, one button. The rest opens after the club is founded.
    return (
      <div className="flex flex-col gap-4" data-testid="manager-page">
        {/* The same bar as a club's: the avatar, then the mode's name and the window instead of the tabs. */}
        <div className={`${barClass} items-center`} style={{ top: stickTop }} data-testid="hero-transfers">
          {avatar}
          <span className="min-w-0 flex-1 py-1 pr-2">
            <h1 className="font-display text-base font-black leading-tight text-ink-chalk">Менеджер</h1>
            <TransferLight open={open} until={data.season.preseason_ends_at} />
          </span>
        </div>
        {errorLine}
        <FoundClub {...props} />
        <MeCorner {...props} />
      </div>
    );
  }
  const staff = staffOpen(data, summary);
  const tabs: { id: Tab; icon: string; label: string; dot?: boolean; locked?: boolean }[] = [
    { id: "club", icon: "🏟️", label: "Клуб", dot: club.incoming.length > 0 },
    { id: "transfers", icon: "🔁", label: "Трансферы", dot: data.offers.length > 0 },
    { id: "office", icon: "💼", label: "Кабинет" },
    { id: "staff", icon: "👥", label: "Персонал", locked: !staff, dot: staff && !seen.includes("staff") && club.seasons_played === 0 },
  ];
  return (
    <div className="flex flex-col gap-4" data-testid="manager-page">
      {/* One sticky bar like Card Arena's: the mode's avatar (its ring is the transfer window's light) and the tabs. */}
      <div className={barClass} style={{ top: stickTop }}>
        <h1 className="sr-only">Менеджер</h1>
        <button onClick={() => setWindowSheet(true)} data-testid="hero-transfers"
          aria-label={`Трансферное окно ${open ? "открыто" : "закрыто"}`}
          className="flex shrink-0 active:scale-95">
          {avatar}
        </button>
      <nav className="grid min-w-0 flex-1 grid-cols-4 gap-1" data-testid="manager-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            data-testid={`tab-${t.id}`}
            className={`relative flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[11px] font-bold ${tab === t.id ? "bg-floodlight text-bg-base" : "text-ink-mist"} ${t.locked ? "opacity-50" : ""}`}
          >
            <MIcon code={`tab_${t.id}`} emoji={t.icon} className="h-9 w-9" emojiClass="text-xl" />
            <span className="w-full truncate text-center">{t.locked ? "🔒 " : ""}{t.label}</span>
            {t.dot && tab !== t.id && <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-accent-lime" />}
            {t.id === "transfers" && <span className={`absolute left-1.5 top-1 h-2 w-2 rounded-full ${open ? "animate-pulse bg-emerald-400" : "bg-red-400"}`} />}
          </button>
        ))}
      </nav>
      </div>
      <AnimatePresence>
        {windowSheet && (
          <>
            <motion.div key="shade" className="fixed inset-0 z-[60] bg-black/60" onClick={() => setWindowSheet(false)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.section key="sheet" role="dialog" aria-label="Трансферное окно" data-testid="window-sheet"
              className="fixed inset-x-0 bottom-0 z-[61] mx-auto flex max-h-[86vh] max-w-[480px] flex-col gap-3 overflow-y-auto rounded-t-3xl bg-bg-surface p-4 pb-8 ring-1 ring-white/10"
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 30, stiffness: 320 }}>
              <div className="mx-auto h-1 w-10 rounded-full bg-white/20" />
              <div className="flex items-center justify-between gap-2">
                <TransferLight open={open} until={data.season.preseason_ends_at} />
                <button onClick={() => setWindowSheet(false)} aria-label="Закрыть" className="rounded-full bg-bg-raised px-2.5 py-1 text-sm text-ink-mist">✕</button>
              </div>
              <SeasonBanner view={data} summary={summary} />
              <button onClick={() => { setWindowSheet(false); setTab("transfers"); }} className="rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base">🔁 К трансферам</button>
            </motion.section>
          </>
        )}
      </AnimatePresence>
      {club.presentation && !showSeen && (
        <StarPresentation show={club.presentation} look={club.look}
          onClose={() => { setShowSeen(true); void seenManagerPresentation().then(() => queryClient.invalidateQueries({ queryKey: ["manager"], exact: true })); }} />
      )}
      {/* «Сейчас главное» lives on the club's own tab, under the tabs. */}
      {tab === "club" && <TodayPanel onTab={setTab} onError={onError} />}
      {tab === "club" && <ClubTab {...props} club={club} onTab={setTab} />}
      {tab === "transfers" && <TransfersTab {...props} club={club} />}
      {tab === "office" && <PresidentTab onError={onError} onTab={setTab} />}
      {tab === "staff" && (staff ? <StaffTab onError={onError} /> : (
        <section className="flex flex-col items-center gap-2 rounded-2xl bg-bg-surface p-6 text-center" data-testid="staff-locked">
          <MIcon code="tab_staff" emoji="👥" className="h-14 w-14" emojiClass="text-4xl" />
          <p className="font-display text-base font-bold text-ink-chalk">Персонал откроется после первого тура</p>
          <p className="text-caption text-ink-mist">Главный тренер и отделы клуба за круглым столом, помощница и аналитик. Пока собери состав и найми главного тренера.</p>
          <button onClick={() => setTab("transfers")} className="mt-1 rounded-xl bg-floodlight px-4 py-2 text-sm font-bold text-bg-base">К трансферам</button>
        </section>
      ))}
    </div>
  );
}

interface TabProps {
  view: ManagerView;
  onView: (v: ManagerView) => void;
  onError: (err: unknown) => void;
}

function SeasonBanner({ view, summary }: { view: ManagerView; summary?: ManagerSummary }) {
  const playing = view.club?.playing;
  const { phase } = view.season;
  const pre = phase === "preseason" && !playing;
  const slots = view.season.slots.join(", ");
  return (
    <section className={`flex flex-col gap-2.5 rounded-2xl p-3 ${pre ? "bg-accent-lime/15 ring-1 ring-accent-lime/40" : "bg-bg-surface"}`} data-testid="season-banner">
      <div className="flex items-center gap-3">
      <span className="text-2xl">{pre ? "🔁" : "⚽"}</span>
      <span className="min-w-0 flex-1 text-xs text-ink-mist">
        {pre ? (
          <><b className="block text-sm text-ink-chalk">Трансферное окно открыто</b>Закрывается {when(view.season.preseason_ends_at)}, первый тур — {when(view.season.first_round_at)}. Успей собрать состав</>
        ) : playing ? (
          <><b className="block text-sm text-ink-chalk">Идёт сезон · {view.season.rounds} туров</b>По 3 тура в день ({slots}). Трансферы — в предсезонку</>
        ) : phase === "season" ? (
          <><b className="block text-sm text-ink-chalk">Идёт сезон · {view.season.rounds} туров</b>{view.club ? "Твой клуб сыграет со следующего сезона. " : ""}Трансферное окно у всех откроется после последнего тура, следующий сезон — с {when(view.season.first_round_at)}</>
        ) : (
          <><b className="block text-sm text-ink-chalk">Межсезонье</b>Трансферы открыты до {when(view.season.preseason_ends_at)}, первый тур — {when(view.season.first_round_at)}</>
        )}
      </span>
      </div>
      {summary?.club && <Timeline view={summary} />}
    </section>
  );
}

function FoundClub({ view, onView, onError }: TabProps) {
  const [name, setName] = useState("");
  const [rules, setRules] = useState(false);
  const found = useMutation({ mutationFn: () => foundManagerClub(name), onSuccess: (v) => { hapticNotify("success"); onView(v); }, onError });
  const r = view.rules;
  const canFound = view.level >= r.min_level;
  const bottom = view.pyramid[view.pyramid.length - 1];
  const steps: [string, string, string][] = [
    ["tab_club", "🏟️", "Назови клуб"],
    ["tab_transfers", "🔁", "Собери состав"],
    ["tab_league", "🏆", `Первый тур — ${when(view.season.first_round_at)}`],
  ];
  return (
    <div className="flex flex-col gap-3" data-testid="found-club">
      <section className="flex flex-col gap-3 rounded-3xl bg-gradient-to-br from-accent-lime/20 via-bg-surface to-bg-surface p-4 ring-1 ring-accent-lime/30">
        <div>
          <h2 className="font-display text-xl font-black text-ink-chalk">Свой клуб</h2>
          <p className="text-caption text-ink-mist">Ты президент: собираешь состав, выбираешь тактику и ведёшь клуб наверх. Старт — {bottom?.name ?? "низший дивизион"}.</p>
        </div>
        <ol className="grid grid-cols-3 gap-2">
          {steps.map(([code, emoji, title], i) => (
            <li key={code} className="flex flex-col items-center gap-1.5 rounded-2xl bg-bg-base/40 p-2 text-center">
              <span className="relative">
                <MIcon code={code} emoji={emoji} className="h-11 w-11" emojiClass="text-3xl" />
                <span className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent-lime text-[10px] font-black text-bg-base">{i + 1}</span>
              </span>
              <span className="text-[11px] font-semibold leading-tight text-ink-chalk">{title}</span>
            </li>
          ))}
        </ol>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={32}
          placeholder="Название клуба"
          className="rounded-xl bg-bg-raised px-3 py-3 text-sm text-ink-chalk outline-none placeholder:text-ink-mist-dim"
        />
        {!canFound && <p className="text-caption text-amber-300">Нужен {r.min_level} уровень «Моего игрока» (сейчас {view.level})</p>}
        <button
          disabled={!canFound || name.trim().length < 3 || found.isPending}
          onClick={() => found.mutate()}
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-floodlight py-3.5 text-sm font-bold text-bg-base disabled:opacity-40"
        >
          Основать за <Coins n={r.found_cost} />
        </button>
      </section>
      <button onClick={() => setRules(!rules)} className="flex items-center justify-between rounded-2xl bg-bg-surface px-4 py-3 text-sm font-semibold text-ink-chalk" data-testid="found-rules">
        <span>❓ Как это работает?</span>
        <span className={`text-ink-mist transition ${rules ? "rotate-90" : ""}`}>›</span>
      </button>
      {rules && (
        <ul className="-mt-1 flex flex-col gap-1.5 rounded-2xl bg-bg-surface p-4 text-caption text-ink-mist">
          <li>⭐ Твой «Мой игрок» и игрок академии — всегда в стартовом составе.</li>
          <li>🤝 До {r.max_live} «Моих игроков» других пользователей: подписывай свободных, покупай и бери в аренду у других клубов.</li>
          <li>📋 Остальных ищи среди футболистов игры: покупка на 1–3 сезона или аренда на сезон.</li>
          <li>💶 Бюджет в евро: грант дивизиона + «Клубная база» (стадион, маркетинг, магазин, бухгалтерия).</li>
          <li>🏆 {r.divisions} дивизионов. Старт — {bottom?.name}, за сезон можно подняться на один. Сезон — неделя, {r.rounds} туров.</li>
        </ul>
      )}
    </div>
  );
}

/** Without a club the player still has his «Мой игрок» on the market: offers and his value, folded. */
function MeCorner(props: TabProps) {
  const [open, setOpen] = useState(false);
  const n = props.view.offers.length;
  return (
    <>
      <button onClick={() => setOpen(!open)} className="flex items-center justify-between rounded-2xl bg-bg-surface px-4 py-3 text-sm font-semibold text-ink-chalk" data-testid="me-corner">
        <span className="flex items-center gap-2"><MIcon code="tab_me" emoji="⚽" className="h-6 w-6" /> Я игрок{n > 0 && <span className="rounded-full bg-accent-lime px-1.5 text-micro font-black text-bg-base">{n}</span>}</span>
        <span className={`text-ink-mist transition ${open ? "rotate-90" : ""}`}>›</span>
      </button>
      {open && <MeTab {...props} />}
    </>
  );
}

// --- club ---------------------------------------------------------------------------

type ClubSub = "squad" | "coach" | "league" | "style";

function ClubTab({ view, club, onView, onError, onTab }: TabProps & { club: ManagerClub; onTab: (t: string) => void }) {
  const [sub, setSub] = useState<ClubSub>("squad");
  useFocusTarget((t) => {
    if (t === "incoming") setSub("squad");
    if (t === "tactics" || t === "events" || t === "coach") setSub("coach");
    if (t === "style") setSub("style");
    if (t === "table") setSub("league");
  });
  const [confirm, setConfirm] = useState<{ title: string; text: string; run: () => void } | null>(null);
  const patch = useMutation({ mutationFn: updateManagerClub, onSuccess: onView, onError });
  const release = useMutation({ mutationFn: (id: number) => endManagerContract(id), onSuccess: onView, onError });
  const cancel = useMutation({ mutationFn: (id: number) => cancelManagerOffer(id), onSuccess: onView, onError });
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: number; accept: boolean }) => respondManagerOffer(id, accept), onSuccess: onView, onError,
  });
  const sellNpc = useMutation({ mutationFn: (id: number) => releaseManagerNpc(id), onSuccess: onView, onError });
  const [renewing, setRenewing] = useState<string | null>(null);
  const done = (v: ManagerView) => { onView(v); setRenewing(null); };
  const locked = club.trade_locked;
  const rules = view.rules;
  return (
    <div className="flex flex-col gap-4" data-testid="manager-club">
      {sub !== "style" && <MatchdayCard view={view} club={club} onTactics={() => setSub("coach")} onLeague={() => setSub("league")} />}

      <div className="grid grid-cols-4 gap-1 rounded-xl bg-bg-surface p-1" data-testid="club-subtabs">
        {([["squad", "Состав"], ["coach", "Тренер"], ["league", "Лига"], ["style", "Стиль"]] as [ClubSub, string][]).map(([id, label]) => (
          <button key={id} onClick={() => setSub(id)}
            className={`rounded-lg py-2 text-xs font-semibold ${sub === id ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}>{label}</button>
        ))}
      </div>

      {sub === "league" && <LeagueTab view={view} onError={onError} />}
      {sub === "style" && <>
      <section className={`rounded-2xl bg-gradient-to-br ${themeClass(club.look.theme)} p-4`}>
        <div className="flex items-center gap-3">
          <Emblem look={club.look} size={56} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-display text-lg font-bold text-ink-chalk">{club.name}</span>
              {club.pro && <span className="rounded bg-amber-400 px-1.5 py-0.5 text-micro font-black text-bg-base">PRO</span>}
            </span>
            <span className="block text-xs text-ink-mist">
              {club.division_name} · сезонов {club.seasons_played}{club.titles > 0 && <> · 🏆 {club.titles}</>}
            </span>
            {club.stadium_name && <span className="block truncate text-xs text-ink-mist">🏟 {club.stadium_name}</span>}
          </span>
          <KitShirt look={club.look} size={44} sponsor={club.kit_sponsor} />
        </div>
        <div className="mt-3"><Stadium look={club.look} label={club.stadium_name ?? "Стадион клуба"} /></div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Stat label="бюджет" value={<span className="text-accent-lime">{eur(club.budget)}</span>} />
          <Stat label="рейтинг состава" value={club.squad.rating} />
          <Stat label="стоимость состава" value={eur(club.squad_value)} />
        </div>
      </section>
      <MuseumPanel />
      <StyleTab view={view} onView={onView} onError={onError} club={club} />
      <StaffGarage onError={onError} />
      </>}


      {sub === "squad" && <>
      <div className="-mb-2 flex items-center justify-between gap-2 px-1">
        <h2><SectionTitle art={squadArt}>Состав · {club.squad.formation}</SectionTitle></h2>
        <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-micro font-bold text-ink-chalk">рейтинг {club.squad.rating}</span>
      </div>
      <ManagerPitch xi={club.squad.xi} formation={club.squad.formation} />
      {(club.squad.kids > 0 || club.live_count < rules.max_live) && (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4 ring-1 ring-amber-300/25" data-testid="refill">
          <h2 className="font-display text-base font-bold text-ink-chalk">➕ Пополнить состав</h2>
          <p className="-mt-1 text-caption text-ink-mist">
            {club.squad.kids > 0
              ? <><b className="text-amber-300">{club.squad.kids} мест пустует.</b> Не успеешь — при старте сезона система сама возьмёт в аренду средних футболистов.</>
              : `Ещё ${rules.max_live - club.live_count} мест для «Моих игроков» других пользователей.`}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => { onTab("transfers"); goTo("users"); }} className="rounded-xl bg-floodlight py-2.5 text-xs font-bold text-bg-base">🤝 Игроки ({club.live_count}/{rules.max_live})</button>
            <button onClick={() => { onTab("transfers"); goTo("market"); }} className="rounded-xl bg-bg-raised py-2.5 text-xs font-bold text-ink-chalk">📋 Футболисты</button>
          </div>
          {club.academy_options.length === 0 && <p className="text-micro text-ink-mist">🎓 Игрок академии выпадает в паке «Академия» — он всегда в старте.</p>}
        </section>
      )}
      <Bench squad={club.squad} />
      <SquadDepth />
      <DressingRoom onError={onError} />

      {club.incoming.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4 ring-1 ring-accent-lime/50" data-focus="incoming">
          <h2 className="font-display text-base font-bold text-ink-chalk">💰 Запросы на твоих игроков</h2>
          {club.incoming.map((o) => (
            <div key={o.id} className="flex flex-col gap-2 rounded-xl bg-bg-raised p-3">
              <p className="text-sm text-ink-chalk">
                «{o.club_name}» хочет <b>{o.player_name}</b> {o.kind === "loan" ? "в аренду на сезон" : "насовсем"} за <b>{eur(o.fee)}</b>
              </p>
              <p className="text-micro text-ink-mist">
                Стоимость игрока {eur(o.value ?? 0)} · {o.player_agreed ? "игрок уже согласен" : "игрок ещё не ответил"}
              </p>
              {o.club_agreed ? (
                <p className="text-micro text-accent-lime">Ты согласился — ждём игрока</p>
              ) : locked ? (
                <p className="text-micro text-amber-300">Ответить можно в предсезонку</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, accept: true })} className="rounded-lg bg-floodlight py-2 text-xs font-bold text-bg-base">Отпустить</button>
                  <button disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, accept: false })} className="rounded-lg bg-bg-surface py-2 text-xs text-ink-mist">Отказать</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {club.academy_options.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4">
          <h2 className="font-display text-base font-bold text-ink-chalk">🎓 Игроки академии</h2>
          <p className="-mt-1 text-micro text-ink-mist">Всегда в стартовом составе, как и твой «Мой игрок».</p>
          {(club.academy_card_ids ?? [club.academy_card_id]).map((selected, i, all) => (
            <div key={i} className="flex flex-col gap-1">
              {all.length > 1 && <p className="text-micro font-bold uppercase tracking-wide text-violet-300">Место {i + 1}</p>}
              <AcademyPicker options={club.academy_options.filter((o) => o.card_id === selected || !all.includes(o.card_id))}
                selected={selected} locked={locked} busy={patch.isPending}
                onPick={(id) => patch.mutate({ academy_card_id: id, academy_slot: i + 1 })}
                onClear={() => patch.mutate({ clear_academy: true, academy_slot: i + 1 })} />
            </div>
          ))}
        </section>
      )}

      <ProspectClubSection view={view} club={club} busy={patch.isPending} onStarts={(on) => patch.mutate({ prospect_starts: on })} />

      {(club.contracts.length > 0 || club.offers_sent.length > 0) && (
      <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4">
        <h2 className="font-display text-base font-bold text-ink-chalk">🤝 Игроки пользователей · {club.live_count}/{rules.max_live}</h2>
        {club.contracts.map((c) => (
          <div key={c.id} className="flex flex-col gap-2 rounded-xl bg-bg-raised p-2.5">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <NameLine name={c.player_name} position={c.position} rating={c.rating} tags={<>
                  {c.kind === "loan" && <span className="shrink-0 rounded bg-white/10 px-1 text-micro font-normal text-ink-mist">аренда</span>}
                  {c.status === "on_loan" && <span className="shrink-0 rounded bg-white/10 px-1 text-micro font-normal text-ink-mist">в аренде</span>}
                </>} />
                <span className="block text-micro text-ink-mist">
                  <span className="break-words">{c.owner_name}</span> · {eur(c.value ?? 0)} · {c.wage} мон./сезон ·{" "}
                  <span className={c.seasons_left <= 0 ? "text-amber-300" : undefined}>{c.seasons_left <= 0 ? "последний сезон" : `сезонов ${c.seasons_left}`}</span>
                  {" "}· ⚽ {c.goals} 🅰️ {c.assists}
                </span>
              </span>
              {!locked && c.status === "active" && (
                <button onClick={() => setConfirm({ title: `Отпустить ${c.player_name}?`, text: "Контракт будет расторгнут, игрок станет свободным.", run: () => release.mutate(c.id) })}
                  className="shrink-0 rounded-lg bg-bg-surface px-2.5 py-1.5 text-micro text-ink-mist">Отпустить</button>
              )}
            </div>
            {c.status === "active" && c.kind !== "loan" && (
              club.offers_sent.some((o) => o.kind === "renew" && o.user_id === c.user_id && (o.subject ?? "player") === (c.subject ?? "player")) ? (
                <p className="text-micro text-ink-mist">✉️ Новый контракт предложен — ждём ответа игрока</p>
              ) : (
                <button onClick={() => setRenewing(renewing === `c${c.id}` ? null : `c${c.id}`)}
                  className="rounded-lg bg-bg-surface py-1.5 text-xs font-semibold text-ink-chalk">
                  ✍️ {c.seasons_left <= 0 ? "Продлить контракт" : "Новый контракт"}
                </button>
              )
            )}
            {renewing === `c${c.id}` && <RenewContractForm contract={c} view={view} club={club} onDone={done} onError={onError} />}
            {c.status === "active" && <ShareButton kind="manager_transfer" id={c.id} label="Here we go! — поделиться" compact />}
          </div>
        ))}
        {club.offers_sent.map((c) => (
          <div key={c.id} className="flex items-center gap-2 rounded-xl border border-dashed border-white/10 p-2.5">
            <span className="min-w-0 flex-1 text-micro text-ink-mist">
              ✉️ <b className="break-words text-ink-chalk">{c.player_name}</b> · {c.kind === "sign" ? "контракт" : c.kind === "renew" ? "новый контракт" : c.kind === "loan" ? "аренда" : "трансфер"}
              {c.fee > 0 && <> за {eur(c.fee)}</>} · {c.wage} мон./сезон × {c.seasons_total}
              <span className="block">
                {c.kind !== "sign" && c.kind !== "renew" && (c.club_agreed ? "клуб согласен ✓" : "ждём клуб")}{c.kind !== "sign" && c.kind !== "renew" && " · "}{c.player_agreed ? "игрок согласен ✓" : "ждём игрока"}
              </span>
            </span>
            <button onClick={() => cancel.mutate(c.id)} className="shrink-0 text-micro text-ink-mist underline">Отозвать</button>
          </div>
        ))}
      </section>

      )}

      {club.npcs.length > 0 && (
      <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4">
        <h2 className="font-display text-base font-bold text-ink-chalk">📋 Футболисты</h2>
        {club.npcs.map((n) => {
          const ends = n.seasons_left <= 0;
          const canExtend = !locked && (n.kind === "loan" ? ends : n.seasons_left < 3);
          return (
            <div key={n.id} className="flex flex-col gap-2 rounded-xl bg-bg-raised p-2.5">
              <div className="flex items-center gap-2">
                <span className="w-9 shrink-0 font-mono text-micro text-ink-mist">{n.position}</span>
                <span className="min-w-0 flex-1">
                  <NameLine name={n.name} className="text-sm" tags={
                    <span className={`shrink-0 rounded px-1 text-micro ${ends ? "bg-amber-400/15 text-amber-300" : "bg-white/10 text-ink-mist"}`}>
                      {n.kind === "loan" ? (n.auto ? "авто-аренда" : "аренда") : ends ? "последний сезон" : `контракт ${n.seasons_left} сез.`}
                    </span>
                  } />
                  <span className="block text-micro text-ink-mist">{eur(n.value)} · зарплата {eur(n.wage)}/сезон{n.goals > 0 && ` · ⚽ ${n.goals}`}</span>
                </span>
                <b className="shrink-0 text-sm text-ink-chalk">{n.rating}</b>
                {canExtend && (
                  <button onClick={() => setRenewing(renewing === `n${n.id}` ? null : `n${n.id}`)}
                    className="shrink-0 rounded-lg bg-bg-surface px-2 py-1.5 text-micro font-semibold text-ink-chalk">Продлить</button>
                )}
                {!locked && (
              <button
                onClick={() => setConfirm({
                  title: n.kind === "buy" ? `Продать ${n.name}?` : `Вернуть ${n.name} из аренды?`,
                  text: n.kind === "buy" ? `В бюджет вернётся ${eur(n.sell_back)}.` : "Деньги за аренду не возвращаются.",
                  run: () => sellNpc.mutate(n.id),
                })}
                className="shrink-0 rounded-lg bg-bg-surface px-2 py-1.5 text-micro text-ink-mist"
              >
                {n.kind === "buy" ? "Продать" : "Вернуть"}
              </button>
                )}
              </div>
              {renewing === `n${n.id}` && <ExtendNpcForm npc={n} club={club} onDone={done} onError={onError} />}
            </div>
          );
        })}
      </section>
      )}
      </>}

      {sub === "coach" && <>
      <CoachPanel club={club} onError={onError} />
      <AnalyticsPanel pass={view.shop.passes?.find((p) => p.code === "analytics")} onError={onError} />
      <MatchPlanPanel onError={onError} />
      </>}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ""}
        description={confirm?.text}
        confirmLabel="Да"
        danger
        onConfirm={() => { confirm?.run(); setConfirm(null); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

/** A player's name with his position and tags: a long name is cut, the
 * position and tags always stay visible (phones). */
/** The matchday bench (they come on for tired starters after the hour)
 * and, under it, the players left out of the squad. */
function Bench({ squad }: { squad: ManagerClub["squad"] }) {
  const subs = squad.bench.filter((p) => p.sub);
  const rest = squad.bench.filter((p) => !p.sub);
  const size = squad.bench_size ?? subs.length;
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3" data-testid="bench">
      <div className="flex items-baseline justify-between">
        <p className="text-micro font-bold uppercase tracking-wide text-ink-mist">🔄 Скамейка · {subs.length}/{size}</p>
        <p className="text-[10px] text-ink-mist">в заявке {squad.xi.length + subs.length}</p>
      </div>
      {subs.length > 0 ? (
        <div className="grid grid-cols-2 gap-1.5">
          {subs.map((p) => (
            <span key={p.key} className="flex items-center gap-1.5 rounded-lg bg-bg-raised px-2 py-1.5 text-micro text-ink-chalk">
              <span className="w-8 shrink-0 font-mono text-ink-mist">{p.position}</span>
              <span className="min-w-0 flex-1 truncate">
                {(p.kind === "prospect" || p.subject === "prospect") && "🧒 "}{(p.kind === "graduate" || p.subject === "graduate") && "🎓 "}{p.kind === "alum" && `${p.flag ?? "🌍"} `}{p.name}
              </span>
              <b>{p.rating}</b>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-caption text-ink-mist">Запасных нет — после {squad.sub_from ?? 60}-й минуты уставших некем заменить. Возьми ещё игроков в «Трансферах».</p>
      )}
      <p className="text-[10px] leading-snug text-ink-mist">После {squad.sub_from ?? 60}-й минуты основа устаёт, и тренер выпускает свежих: замен за матч до {squad.subs_max ?? 3}.</p>
      {rest.length > 0 && (
        <p className="text-[10px] text-ink-mist">Вне заявки: {rest.map((p) => `${p.name} ${p.rating}`).join(", ")}</p>
      )}
    </section>
  );
}

function NameLine({ name, position, rating, tags, className = "text-sm font-semibold" }: {
  name: string; position?: string | null; rating?: number | null; tags?: ReactNode; className?: string;
}) {
  const meta = [position, rating].filter((v) => v != null && v !== "").join(" · ");
  return (
    <span className={`flex min-w-0 items-center gap-1 text-ink-chalk ${className}`}>
      <span className="min-w-0 truncate">{name}</span>
      {meta && <span className="shrink-0 font-normal text-ink-mist">· {meta}</span>}
      {tags}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="rounded-xl bg-bg-base/40 p-2">
      <span className="flex items-center justify-center whitespace-nowrap font-display text-sm font-bold text-ink-chalk">{value}</span>
      <span className="block text-micro text-ink-mist">{label}</span>
    </span>
  );
}

// --- transfers ------------------------------------------------------------------------

function TransfersTab({ view, club, onView, onError }: TabProps & { club: ManagerClub }) {
  const [section, setSection] = useState<"users" | "catalog" | "scout" | "moves" | "me">("users");
  useFocusTarget((t) => {
    if (t === "market") setSection("catalog");
    if (t === "users") setSection("users");
    if (t === "offers") setSection("me");
  });
  const sections: [typeof section, string][] = [
    ["users", `🤝 Игроки (${club.live_count}/${view.rules.max_live})`], ["catalog", "📋 Футболисты"], ["moves", "📜 Сделки"], ["scout", "🔭 Скаут"],
    ["me", `⚽ Я игрок${view.offers.length > 0 ? ` · предложений ${view.offers.length}` : ""}`],
  ];
  return (
    <div className="flex flex-col gap-3" data-testid="manager-transfers">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2><SectionTitle art={transfersArt}>Трансферы</SectionTitle></h2>
        <TransferLight compact open={windowOpen(view.season, club)} />
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-bg-surface p-1">
        {sections.map(([id, label]) => (
          <button key={id} onClick={() => setSection(id)}
            className={`rounded-lg py-2 text-xs font-semibold ${id === "me" ? "col-span-2" : ""} ${section === id ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}>{label}</button>
        ))}
      </div>
      {section !== "me" && <BudgetBar club={club} />}
      {club.trade_locked && section !== "me" && <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-caption text-amber-300">Идёт сезон — сделки откроются после последнего тура.</p>}
      {section === "users" && <UsersMarket view={view} club={club} onView={onView} onError={onError} />}
      {section === "catalog" && <Catalog club={club} analyst={!!view.shop.passes?.find((x) => x.code === "analytics")?.active} onError={onError} />}
      {section === "scout" && <Scout club={club} />}
      {section === "moves" && <><LoansPanel onError={onError} /><Moves /></>}
      {section === "me" && <MeTab view={view} onView={onView} onError={onError} />}
    </div>
  );
}

/** The budget, the squad's wages the season start takes (set aside) and
 * what is left for the window's deals. */
function BudgetBar({ club }: { club: ManagerClub }) {
  const reserved = Math.min(club.budget, club.wages_per_season + club.loan_due);
  const pct = club.budget > 0 ? Math.round((reserved / club.budget) * 100) : 100;
  return (
    <div className="rounded-xl bg-bg-surface px-3 py-2.5" data-testid="budget-bar">
      <div className="flex items-baseline justify-between text-xs text-ink-mist">
        <span>Свободно на трансферы</span>
        <b className="font-display text-base text-accent-lime">{eur(club.free_budget)}</b>
      </div>
      <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-accent-lime/80">
        <span className="h-full bg-amber-400" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-micro text-ink-mist">
        <span>Бюджет {eur(club.budget)}</span>
        <span className="text-amber-300">
          🔒 зарплаты состава {eur(club.wages_per_season)}{club.loan_due > 0 && ` · кредит ${eur(club.loan_due)}`}
        </span>
      </div>
      {club.wages_per_season + club.loan_due > club.budget && (
        <p className="mt-1 text-micro text-red-400">На зарплаты не хватает — на старте сезона уйдут те, кому не заплатят. Продай кого-нибудь.</p>
      )}
    </div>
  );
}

const MOVE_LABEL: Record<ManagerMoveKind, (m: ManagerMove) => string> = {
  sign: () => "контракт свободного агента",
  transfer: (m) => `трансфер из «${m.other_club}»`,
  loan: (m) => (m.other_club ? `аренда из «${m.other_club}»` : "аренда на сезон"),
  buy: () => "куплен в каталоге",
  auto: () => "аренда системой на пустое место",
  loan_back: (m) => (m.direction === "in" ? `вернулся из аренды в «${m.other_club}»` : `аренда закончилась → «${m.other_club}»`),
  sold: (m) => (m.other_club ? `продан в «${m.other_club}»` : "продан обратно в каталог"),
  loaned_out: (m) => `в аренде в «${m.other_club}»`,
  release: () => "контракт расторгнут",
  expired: () => "контракт истёк",
  unpaid: (m) => (m.fee ? "не хватило на зарплату — выкуплен" : "не хватило на зарплату"),
  extend: (m) => (m.fee ? "аренда продлена ещё на сезон" : "контракт продлён"),
};

function Moves() {
  const { data, isLoading } = useQuery({ queryKey: ["manager", "moves"], queryFn: fetchManagerMoves });
  if (isLoading || !data) return <ListSkeleton />;
  const week = Number(data.season_key.split("-W")[1]);
  return (
    <div className="flex flex-col gap-2" data-testid="manager-moves">
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-gradient-to-br from-accent-cyan/15 to-accent-lime/10 p-3">
        <p className="col-span-2 text-micro uppercase tracking-wide text-ink-mist">Окно сезона недели {week}</p>
        <span className="rounded-xl bg-bg-base/40 p-2 text-center">
          <span className="block font-display text-lg font-black text-accent-lime">{data.came ? `+${data.came}` : 0}</span>
          <span className="block text-micro text-ink-mist">пришли · потрачено {eur(data.spent)}</span>
        </span>
        <span className="rounded-xl bg-bg-base/40 p-2 text-center">
          <span className="block font-display text-lg font-black text-red-300">{data.left ? `−${data.left}` : 0}</span>
          <span className="block text-micro text-ink-mist">ушли · получено {eur(data.earned)}</span>
        </span>
      </div>
      {data.moves.length === 0 ? (
        <EmptyState icon={IconProfile} title="Сделок пока нет" description="Здесь будет видно, кто пришёл и кто ушёл, за сколько и почему." />
      ) : data.moves.map((m) => (
        <div key={m.id} className="flex items-center gap-2 rounded-2xl bg-bg-surface p-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-black ${m.direction === "in" ? "bg-accent-lime/20 text-accent-lime" : "bg-red-400/15 text-red-300"}`}>
            {m.direction === "in" ? "↘" : "↗"}
          </span>
          <span className="min-w-0 flex-1">
            <NameLine name={m.who} position={m.position} rating={m.position ? m.rating : null} />
            <span className="block text-micro text-ink-mist">
              {MOVE_LABEL[m.kind]?.(m) ?? m.kind} · {new Date(m.at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
            </span>
          </span>
          {m.fee > 0 && (
            <span className={`shrink-0 font-display text-sm font-bold ${m.direction === "in" ? "text-red-300" : "text-accent-lime"}`}>
              {m.direction === "in" ? "−" : "+"}{eur(m.fee)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function MarketRow({ p, children }: { p: ManagerMarketPlayer; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-cyan font-display text-sm font-black text-bg-base">{p.rating}</span>
        <span className="min-w-0 flex-1">
          <NameLine name={p.player_name} position={p.position} />
          <span className="block text-micro text-ink-mist">
            <span className="break-words">{p.owner_name}</span> · {p.subject === "prospect" ? `🧒 воспитанник, ${p.age} лет` : p.subject === "graduate" ? "🎓 выпускник Академии" : `ур. ${p.level}`}{p.is_friend && " · 🤝"}{" · "}
            {p.club ? `${p.club.on_loan ? "в аренде в " : ""}«${p.club.name}», ${p.club.seasons_left} сез.` : p.looking ? "ищет клуб" : "без клуба"}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-display text-sm font-bold text-accent-lime">{eur(p.value)}</span>
          <Trend pct={p.trend_pct} />
        </span>
      </div>
      {children}
    </div>
  );
}

/** A user has two market entries at most: his «Мой игрок» and his prospect. */
const marketKey = (p: ManagerMarketPlayer) => `${p.user_id}:${p.subject ?? "player"}`;

function UsersMarket({ view, club, onView, onError }: TabProps & { club: ManagerClub }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["manager", "market"], queryFn: fetchManagerMarket });
  const [open, setOpen] = useState<string | null>(null);
  if (isLoading || !data) return <ListSkeleton />;
  if (data.players.length === 0) {
    return <EmptyState icon={IconProfile} title="На рынке пока пусто" description="Позови друзей: их «Мои игроки» появятся здесь." />;
  }
  return (
    <div className="flex flex-col gap-2">
      {data.players.map((p) => (
        <MarketRow key={marketKey(p)} p={p}>
          {p.offered ? (
            <p className="text-micro text-ink-mist">Предложение отправлено</p>
          ) : !p.club?.on_loan && !club.trade_locked && (
            <button onClick={() => setOpen(open === marketKey(p) ? null : marketKey(p))} className="rounded-lg bg-bg-raised py-1.5 text-xs font-semibold text-ink-chalk">
              {p.club ? "Купить или арендовать" : "Предложить контракт"}
            </button>
          )}
          {open === marketKey(p) && (
            <OfferForm player={p} view={view} club={club}
              onDone={(v) => { onView(v); setOpen(null); void queryClient.invalidateQueries({ queryKey: ["manager", "market"] }); }}
              onError={onError} />
          )}
        </MarketRow>
      ))}
    </div>
  );
}

function OfferForm({ player, view, club, onDone, onError }: {
  player: ManagerMarketPlayer; view: ManagerView; club: ManagerClub; onDone: (v: ManagerView) => void; onError: (e: unknown) => void;
}) {
  const inClub = !!player.club;
  const [kind, setKind] = useState<"sign" | "transfer" | "loan">(inClub ? "transfer" : "sign");
  const low = kind === "transfer" ? Math.floor(player.value / 2) : 0;
  const high = kind === "transfer" ? player.value * 3 : kind === "loan" ? player.value : 0;
  const step = Math.max(1000, Math.round(player.value / 100 / 1000) * 1000);
  const [fee, setFee] = useState(kind === "sign" ? 0 : player.value);
  const wageMax = (player.subject ?? "player") === "player" ? view.rules.live_wage_max : (view.youth_wage_max ?? view.rules.live_wage_max);
  const [wage, setWage] = useState(Math.round(wageMax / 3 / 50) * 50);
  const [seasons, setSeasons] = useState(view.rules.contract_seasons[0]);
  useEffect(() => { setFee(kind === "transfer" ? player.value : kind === "loan" ? Math.floor(player.value / 5) : 0); }, [kind, player.value]);
  const offer = useMutation({
    mutationFn: () => offerManagerContract({ user_id: player.user_id, subject: player.subject ?? "player", wage, seasons: kind === "loan" ? 1 : seasons, fee, kind }),
    onSuccess: (v) => { hapticNotify("success"); onDone(v); },
    onError,
  });
  const total = fee + wage * view.rules.wage_eur_per_coin;
  const analyst = !!view.shop.passes?.find((p) => p.code === "analytics")?.active;
  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-bg-raised p-3">
      <DealCheck key={`${kind}-${fee}-${wage}`} enabled={analyst} kind="live" targetId={player.user_id} fee={fee} wage={wage} onError={onError} />
      {inClub && (
        <div className="grid grid-cols-2 gap-1.5">
          {(["transfer", "loan"] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)}
              className={`rounded-lg py-1.5 text-xs font-semibold ${kind === k ? "bg-accent-lime text-bg-base" : "bg-bg-surface text-ink-mist"}`}>
              {k === "transfer" ? "Трансфер" : "Аренда на сезон"}
            </button>
          ))}
        </div>
      )}
      {kind !== "sign" && (
        <label className="flex flex-col gap-1 text-xs text-ink-mist">
          <span className="flex justify-between">Клубу «{player.club?.name}» <b className="text-ink-chalk">{eur(fee)}</b></span>
          <input type="range" min={low} max={high} step={step} value={fee} onChange={(e) => setFee(Number(e.target.value))} />
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs text-ink-mist">
        <span className="flex justify-between">Зарплата игроку за сезон <b className="text-ink-chalk"><Coins n={wage} /></b></span>
        <input type="range" min={0} max={wageMax} step={50} value={wage} onChange={(e) => setWage(Number(e.target.value))} />
      </label>
      {kind !== "loan" && (
        <div className="flex gap-1.5">
          {view.rules.contract_seasons.map((n) => (
            <button key={n} onClick={() => setSeasons(n)}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${seasons === n ? "bg-accent-cyan text-bg-base" : "bg-bg-surface text-ink-mist"}`}>
              {n} {n === 1 ? "сезон" : "сезона"}
            </button>
          ))}
        </div>
      )}
      <p className={`text-micro ${total > club.free_budget ? "text-red-400" : "text-ink-mist"}`}>
        Из бюджета {eur(total)} (сумма + зарплата за сезон, 1 монета = {eur(view.rules.wage_eur_per_coin)}), свободно {eur(club.free_budget)}.{" "}
        {kind === "sign" ? "Игрок решает сам." : "Сделка — когда согласятся и клуб, и игрок."}
      </p>
      <button disabled={offer.isPending || total > club.free_budget} onClick={() => offer.mutate()}
        className="rounded-xl bg-floodlight py-2.5 text-sm font-bold text-bg-base disabled:opacity-40">
        Отправить предложение
      </button>
    </div>
  );
}

function Scout({ club }: { club: ManagerClub }) {
  const { data, isLoading } = useQuery({ queryKey: ["manager", "scout"], queryFn: fetchManagerScout, enabled: club.pro, retry: false });
  if (!club.pro) {
    return <EmptyState icon={IconSearch} title="Скаут — в «Менеджер Pro»" description="Покажет, кто на рынке дорожает быстрее всех. Подключить можно во вкладке «Стиль»." />;
  }
  if (isLoading || !data) return <ListSkeleton />;
  if (data.players.length === 0) return <EmptyState icon={IconSearch} title="Пока нет данных" description="Тренд стоимости появится после первого сезона." />;
  return <div className="flex flex-col gap-2">{data.players.map((p) => <MarketRow key={marketKey(p)} p={p} />)}</div>;
}

const AFFORD: [ManagerCatalogFilter["afford"], string][] = [["loan", "💶 По карману: аренда"], ["buy", "💶 По карману: покупка"], [null, "Все цены"]];

function Catalog({ club, analyst = false, onError }: { club: ManagerClub; analyst?: boolean; onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const [line, setLine] = useState<ManagerLine | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [afford, setAfford] = useState<ManagerCatalogFilter["afford"]>("loan");
  const [sort, setSort] = useState<ManagerCatalogFilter["sort"]>("rating");
  const [freeOnly, setFreeOnly] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [seasons, setSeasons] = useState(1);
  useEffect(() => { const t = setTimeout(() => setQuery(q), 350); return () => clearTimeout(t); }, [q]);
  const filter: ManagerCatalogFilter = { line, q: query, afford, sort, freeOnly };
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["manager", "catalog", filter, club.free_budget],
    queryFn: ({ pageParam }) => fetchManagerCatalog(filter, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((n, p) => n + p.players.length, 0) : undefined),
    placeholderData: keepPreviousData,
  });
  const [talk, setTalk] = useState<ManagerTalk | null>(null);
  // «Переговоры» with the footballer's agent: wage, length, his fee.
  const sign = useMutation({
    mutationFn: ({ id, kind }: { id: number; kind: "buy" | "loan" }) => openManagerTalk({ subject: "npc", ref_id: id, kind, terms: { seasons } }),
    onSuccess: (t) => setTalk(t),
    onError,
  });
  const closeTalk = () => {
    setTalk(null); setOpen(null);
    void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true });
    void queryClient.invalidateQueries({ queryKey: ["manager", "catalog"] });
  };
  const players = data?.pages.flatMap((p) => p.players) ?? [];
  const maxRating = data?.pages[0]?.max_rating;
  const chip = (on: boolean) => `shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${on ? "bg-accent-cyan text-bg-base" : "bg-bg-surface text-ink-mist"}`;
  return (
    <div className="flex flex-col gap-2" data-testid="catalog" data-focus="market">
      <label className="flex items-center gap-2 rounded-xl bg-bg-surface px-3 py-2">
        <IconSearch className="h-4 w-4 text-ink-mist" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя футболиста"
          className="min-w-0 flex-1 bg-transparent text-sm text-ink-chalk outline-none placeholder:text-ink-mist-dim" />
      </label>
      <div className="flex gap-1.5 overflow-x-auto">
        {([null, "GK", "DEF", "MID", "FWD"] as const).map((l) => (
          <button key={l ?? "all"} onClick={() => setLine(l)} className={chip(line === l)}>{l ? LINE_LABEL[l] : "Все"}</button>
        ))}
      </div>
      <div className="flex gap-1.5 overflow-x-auto">
        {AFFORD.map(([value, label]) => (
          <button key={value ?? "any"} onClick={() => setAfford(value)} className={chip(afford === value)}>{label}</button>
        ))}
      </div>
      <div className="flex gap-1.5 overflow-x-auto">
        <button onClick={() => setSort("rating")} className={chip(sort === "rating")}>Сильнейшие</button>
        <button onClick={() => setSort("cheap")} className={chip(sort === "cheap")}>Дешёвые</button>
        <button onClick={() => setFreeOnly(!freeOnly)} className={chip(freeOnly)}>{freeOnly ? "✓ " : ""}Только свободные</button>
      </div>
      {afford && maxRating != null && (
        <p className="px-1 text-micro text-ink-mist">
          {maxRating > 0
            ? <>Свободно {eur(club.free_budget)} — {afford === "loan" ? "аренда" : "покупка"} с зарплатой за сезон до рейтинга <b className="text-ink-chalk">{maxRating}</b></>
            : <>Свободных {eur(club.free_budget)} не хватает ни на кого — зарплаты состава уже отложены. Дождись бюджета нового сезона или продай игрока.</>}
        </p>
      )}
      {isLoading || !data ? <ListSkeleton /> : players.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-mist">Никого не нашлось — смени фильтры</p>
      ) : players.map((p) => (
        <CatalogRow key={p.player_id} p={p} club={club} open={open === p.player_id} seasons={seasons} busy={sign.isPending}
          analyst={analyst} onError={onError}
          onToggle={() => setOpen(open === p.player_id ? null : p.player_id)} onSeasons={setSeasons}
          onSign={(kind) => sign.mutate({ id: p.player_id, kind })} />
      ))}
      {talk && <NegotiationScene talkId={talk.id} initial={talk} division={club.division} onClose={closeTalk} />}
      {hasNextPage && (
        <button disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}
          className="rounded-xl bg-bg-surface py-2.5 text-sm font-semibold text-ink-chalk disabled:opacity-50">
          {isFetchingNextPage ? "Загрузка…" : "Показать ещё"}
        </button>
      )}
    </div>
  );
}

function CatalogRow({ p, club, open, seasons, busy, analyst, onError, onToggle, onSeasons, onSign }: {
  p: ManagerCatalogPlayer; club: ManagerClub; open: boolean; seasons: number; busy: boolean; analyst: boolean; onError: (e: unknown) => void;
  onToggle: () => void; onSeasons: (n: number) => void; onSign: (kind: "buy" | "loan") => void;
}) {
  const free = !p.taken_by;
  return (
    <div className={`flex flex-col gap-2 rounded-2xl p-3 ${free ? "bg-bg-surface" : "bg-bg-surface/50"}`}>
      <button onClick={onToggle} disabled={!free || club.trade_locked} className="flex items-center gap-2 text-left disabled:cursor-default">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/90 font-display text-sm font-black text-bg-base">{p.rating}</span>
        <span className="min-w-0 flex-1">
          <NameLine name={p.name} position={p.position} />
          <span className="block truncate text-micro text-ink-mist">
            {p.taken_by ? (p.mine ? "уже в твоём клубе" : `играет за «${p.taken_by}»`) : `${p.club} · зарплата ${eur(p.wage_now)}/сезон`}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-display text-sm font-bold text-accent-lime">{eur(p.value)}</span>
          <span className="block text-[9px] text-ink-mist">аренда {eur(p.loan_fee)}</span>
        </span>
      </button>
      {open && free && (
        <div className="flex flex-col gap-2 rounded-xl bg-bg-raised p-3">
          <div className="flex gap-1.5">
            {[1, 2, 3].map((n) => (
              <button key={n} onClick={() => onSeasons(n)}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${seasons === n ? "bg-accent-cyan text-bg-base" : "bg-bg-surface text-ink-mist"}`}>
                {n} сез.
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button disabled={busy || p.value + p.wage_now > club.free_budget} onClick={() => onSign("buy")}
              className="rounded-lg bg-floodlight py-2 text-xs font-bold text-bg-base disabled:opacity-40">
              🤝 Купить · {eur(p.value)}
            </button>
            <button disabled={busy || p.loan_fee + (p.loan_wage_now ?? p.wage_now) > club.free_budget} onClick={() => onSign("loan")}
              className="rounded-lg bg-bg-surface py-2 text-xs font-bold text-ink-chalk disabled:opacity-40">
              🤝 Аренда · {eur(p.loan_fee)}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px] leading-snug text-ink-mist" data-testid="buy-vs-loan">
            <p><b className="text-emerald-300">Покупка:</b> зарплата {eur(p.wage_now)}/сезон, продлевается бесплатно, после сезона в клубе продашь за {eur(Math.round(p.value * 0.7))}; звезду встречает стадион.</p>
            <p><b className="text-orange-300">Аренда:</b> на сезон, зарплата {eur(p.loan_wage_now ?? p.wage_now)}/сезон (наценка клуба-владельца), в стоимость клуба почти не идёт.</p>
          </div>
          <p className="text-micro text-ink-mist">Условия обсудите с агентом: зарплата, срок, его комиссия.</p>
          <DealCheck enabled={analyst} kind="npc" targetId={p.player_id} onError={onError} />
        </div>
      )}
    </div>
  );
}

// --- league --------------------------------------------------------------------------

function LeagueTab({ view, onError }: { view: ManagerView; onError: (e: unknown) => void }) {
  const [clubId, setClubId] = useState<number | null>(null);
  const league = view.league;
  const { data: popular } = useQuery({ queryKey: ["manager", "popular"], queryFn: fetchManagerPopular });
  return (
    <div className="flex flex-col gap-3">
      <NewsPanel />
      <CupPanel />
      <EuroPanel />
      <RivalsPanel />
      {league ? <div data-focus="table" className="rounded-2xl"><LeagueTable league={league} onClub={setClubId} /></div> : (
        <EmptyState icon={IconTrophy} title="Лиги пока нет" description="Лиги собираются, когда закрывается трансферное окно." />
      )}
      <section className="flex flex-col gap-1.5 rounded-2xl bg-bg-surface p-4" data-testid="pyramid">
        <h2 className="mb-1 font-display text-sm font-bold text-ink-chalk">Пирамида дивизионов</h2>
        {view.pyramid.map((d) => {
          const mine = view.club?.division === d.division;
          const fill = d.capacity ? Math.min(100, Math.round((d.clubs * 100) / d.capacity)) : 100;
          return (
            <div key={d.division} className={`flex items-center gap-2 text-xs ${mine ? "text-accent-lime" : "text-ink-mist"}`}>
              <span className="w-24 shrink-0 font-semibold">{d.name}{mine && " · ты"}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-bg-raised">
                <span className="block h-full rounded-full bg-accent-cyan/70" style={{ width: `${fill}%` }} />
              </span>
              <span className="w-20 shrink-0 text-right">{d.clubs}{d.capacity ? `/${d.capacity}` : ""}</span>
              <span className="w-16 shrink-0 text-right text-micro">{eur(d.grant)}</span>
            </div>
          );
        })}
        <p className="mt-1 text-micro text-ink-mist">
          Из каждой лиги вверх уходят {view.rules.promote}, вниз — {view.rules.promote * 2}; пока выше есть места — поднимается больше.
          За повышение +{view.rules.promotion_bonus_pct}% гранта, за вылет компенсация.
        </p>
      </section>
      {popular && popular.clubs.length > 0 && (
        <section className="flex flex-col gap-1.5 rounded-2xl bg-bg-surface p-4">
          <h2 className="mb-1 font-display text-sm font-bold text-ink-chalk">❤️ Клубы с самыми большими фанатами</h2>
          {popular.clubs.slice(0, 10).map((c, i) => (
            <button key={c.id} onClick={() => setClubId(c.id)} className="flex items-center gap-2 text-left text-xs text-ink-chalk">
              <span className="w-5 text-ink-mist">{i + 1}</span>
              <Emblem look={c.look} size={22} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="text-ink-mist">{c.fans} фанатов</span>
            </button>
          ))}
        </section>
      )}
      <ClubCardSheet clubId={clubId} onClose={() => setClubId(null)} onError={onError} />
    </div>
  );
}

/** Rows worth a glance: the top 3, two around my club, the bottom 2. */
function compactRows(league: ManagerLeague): Set<number> {
  const n = league.table.length;
  const me = league.table.findIndex((r) => r.is_mine);
  const keep = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (i < 3 || i >= n - 2 || (me >= 0 && Math.abs(i - me) <= 2)) keep.add(i);
  }
  return keep;
}

function LeagueTable({ league, onClub }: { league: ManagerLeague; onClub: (id: number) => void }) {
  const [full, setFull] = useState(false);
  const keep = compactRows(league);
  const compact = !full && keep.size < league.table.length;
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-bg-surface p-4" data-testid="manager-league">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0">
          <SectionTitle art={leagueArt}>
            {league.status === "finished" ? `Сезон завершён${league.champion ? ` · 🏆 ${league.champion}` : ""}` : `Тур ${league.rounds_played + 1} из ${league.total_rounds}`}
          </SectionTitle>
        </h2>
        <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-micro font-bold text-ink-chalk">{league.division_name}</span>
      </div>
      {league.status === "active" && league.next_round_at && (
        <p className="text-sm text-ink-mist">Следующий тур: <b className="text-ink-chalk">{when(league.next_round_at)}</b></p>
      )}
      <table className="w-full text-left text-xs">
        <thead className="text-ink-mist">
          <tr><th className="py-1">#</th><th>Клуб</th><th className="text-center">И</th><th className="text-center">Р</th><th className="text-center">О</th></tr>
        </thead>
        <tbody>
          {league.table.map((row, i) => (compact && !keep.has(i) ? (
            keep.has(i - 1) ? <tr key={`gap-${i}`}><td colSpan={5} className="py-0.5 text-center text-ink-mist-dim">⋯</td></tr> : null
          ) : (
            <tr key={row.team_index}
              onClick={() => row.club_id && onClub(row.club_id)}
              className={`${row.club_id ? "cursor-pointer" : ""} ${row.is_mine ? "font-bold text-accent-lime" : row.is_live ? "text-ink-chalk" : "text-ink-mist"} ${row.zone === "up" ? "bg-emerald-500/10" : row.zone === "down" ? "bg-red-500/10" : ""}`}>
              <td className="py-1.5 pl-1">{i + 1}{row.zone === "up" ? " ⬆" : row.zone === "down" ? " ⬇" : ""}</td>
              <td className="max-w-[11rem] truncate">{row.is_live && "👤 "}{row.name}{row.owner_name && <span className="font-normal text-ink-mist-dim"> · {row.owner_name}</span>}</td>
              <td className="text-center">{row.played}</td>
              <td className="text-center">{row.gf - row.ga}</td>
              <td className="text-center">{row.points}</td>
            </tr>
          )))}
        </tbody>
      </table>
      {keep.size < league.table.length && (
        <button onClick={() => setFull(!full)} className="-mt-1 self-center rounded-full bg-white/5 px-3 py-1 text-micro font-semibold text-ink-mist">
          {full ? "Свернуть таблицу" : `Вся таблица · ${league.table.length} клубов`}
        </button>
      )}
      <p className="-mt-1 text-micro text-ink-mist">Нажми на клуб с 👤 — откроется его карточка и мерч.</p>
      <div className="flex flex-col gap-2">
        {league.rounds.map((r) => {
          const mine = r.matches.find((m) => m.mine);
          if (!mine) return null;
          return (
            <div key={r.index} className={`rounded-xl p-2 text-xs ${mine.live ? "bg-fuchsia-500/15" : "bg-bg-raised"}`}>
              <div className="flex items-center gap-2">
                <span className="w-8 font-mono text-ink-mist">Т{r.index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-ink-chalk">{mine.home} — {mine.away}{mine.live && " · 👤 менеджеры"}</span>
                <span className="font-mono font-bold text-ink-chalk">{mine.hs != null ? `${mine.hs}:${mine.away_score}` : when(r.at)}</span>
              </div>
              {mine.goals && mine.goals.length > 0 && (
                <div className="mt-1 flex flex-col gap-0.5 pl-10 text-micro text-ink-mist">
                  {([[true, mine.home], [false, mine.away]] as const).map(([home, team]) => {
                    const goals = mine.goals!.filter((g) => g.home === home);
                    return goals.length > 0 && (
                      <p key={team} className="truncate">
                        <span className="text-ink-chalk">{team}:</span> {goals.map((g) => `${g.minute ?? ""}' ${g.name || "гол"}`).join(", ")}
                      </p>
                    );
                  })}
                </div>
              )}
              {(() => {
                // My side's substitutions: who the coach brought on and when.
                const myName = league.table.find((t) => t.is_mine)?.name;
                const subs = (mine.subs ?? []).filter((s) => (s.home ? mine.home : mine.away) === myName);
                return subs.length > 0 && (
                  <p className="mt-1 pl-10 text-micro leading-snug text-ink-mist" data-testid="match-subs">
                    🔄 {subs.map((s) => `${s.minute}′ ${s.in} ← ${s.out}`).join(", ")}
                  </p>
                );
              })()}
            </div>
          );
        })}
      </div>
      {league.players.length > 0 && (
        <div className="rounded-xl bg-bg-raised p-3">
          <p className="mb-1 text-xs font-bold text-ink-chalk">«Мои игроки» в лиге</p>
          {league.players.map((p) => (
            <p key={`${p.name}-${p.team}`} className="flex justify-between gap-2 text-xs text-ink-chalk">
              <span className="truncate">{p.name} · <span className="text-ink-mist">{p.team}</span></span>
              <span className="shrink-0">⚽ {p.goals} · 🅰️ {p.assists}{p.avg_rating != null ? ` · ${p.avg_rating}` : ""}</span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

// --- me as a player ------------------------------------------------------------------------

function MeTab({ view, onView, onError }: TabProps) {
  const [leaving, setLeaving] = useState(false);
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: number; accept: boolean }) => respondManagerOffer(id, accept),
    onSuccess: (v) => { hapticNotify("success"); onView(v); }, onError,
  });
  const market = useMutation({ mutationFn: (open: boolean) => setManagerMarket(open), onSuccess: onView, onError });
  const leave = useMutation({ mutationFn: (id: number) => endManagerContract(id), onSuccess: onView, onError });
  const c = view.contract;
  const { data: talks } = useQuery({ queryKey: ["manager", "talks"], queryFn: fetchManagerTalks, enabled: view.offers.length > 0 });
  const [talk, setTalk] = useState<ManagerTalk | null>(null);
  const talkOf = (offerId: number) => talks?.talks.find((t) => t.subject === "player" && t.status === "open" && t.side === "other" && t.ref_id === offerId);
  return (
    <div className="flex flex-col gap-3" data-testid="manager-me">
      {view.my_value != null && (
        <section className="flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-accent-lime/20 to-bg-surface p-4" data-testid="my-value">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-lime font-display text-lg font-black text-bg-base">
              {view.my_rating}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-micro uppercase tracking-wide text-ink-mist">Трансферная стоимость</span>
              <span className="flex items-baseline gap-2">
                <span className="font-display text-2xl font-bold text-ink-chalk">{eur(view.my_value)}</span>
                <Trend pct={view.my_trend_pct} />
              </span>
              <span className="block text-micro text-ink-mist">Растёт с рейтингом и за голы и передачи в клубе</span>
            </span>
          </div>
          <ShareButton kind="manager_player" id={0} label="Поделиться стоимостью" />
        </section>
      )}
      {c ? (
        <section className="rounded-2xl bg-gradient-to-br from-accent-cyan/20 to-bg-surface p-4">
          <p className="text-micro uppercase tracking-wide text-ink-mist">{c.kind === "loan" ? "Я в аренде" : "Мой клуб"}</p>
          <p className="font-display text-lg font-bold text-ink-chalk">{c.club_name}</p>
          <p className="text-xs text-ink-mist">Менеджер {c.club_owner}</p>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <Stat label="за сезон" value={<Coins n={c.wage} />} />
            <Stat label="сезонов" value={c.seasons_left} />
            <Stat label="заработано" value={<Coins n={c.earned} />} />
          </div>
          <p className="mt-2 text-xs text-ink-mist">⚽ {c.goals} · 🅰️ {c.assists} · сыграно {c.matches_played}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <ShareButton kind="manager_transfer" id={c.id} label="Here we go!" compact />
            <button onClick={() => setLeaving(true)} className="rounded-xl bg-bg-raised px-3 py-2 text-xs text-ink-mist">Уйти из клуба</button>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4">
          <p className="font-display text-base font-bold text-ink-chalk">Ты свободный агент</p>
          <p className="text-caption text-ink-mist">
            Твой «Мой игрок» играет за твой клуб, если он есть. Включи «Ищу клуб» — тебя увидят менеджеры, пришлют контракт с зарплатой
            (до {view.rules.live_wage_max} монет за сезон), а ты решишь.
          </p>
          <label className="flex items-center justify-between rounded-xl bg-bg-raised p-3 text-sm text-ink-chalk">
            Ищу клуб
            <input type="checkbox" checked={view.market_open} disabled={market.isPending} onChange={(e) => market.mutate(e.target.checked)} />
          </label>
        </section>
      )}
      <ProspectMeSection view={view} onView={onView} onError={onError} />
      <ProspectMeSection view={view} onView={onView} onError={onError} subject="graduate" />
      {view.offers.map((o, i) => (
        <section key={o.id} data-focus={i === 0 ? "offers" : undefined} className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4 ring-1 ring-accent-lime/40">
          <p className="text-sm text-ink-chalk">
            {o.subject === "prospect" && <>🧒 Воспитанник <b>{o.player_name}</b>: </>}
            {o.subject === "graduate" && <>🎓 Выпускник <b>{o.player_name}</b>: </>}
            ✍️ <b>{o.club_name}</b> ({o.club_owner}) — {o.kind === "sign" ? "контракт" : o.kind === "renew" ? "новый контракт с твоим клубом" : o.kind === "loan" ? "аренда на сезон" : "переход"}
          </p>
          <p className="text-xs text-ink-mist">
            {o.wage} монет за сезон · {o.seasons_total} {o.seasons_total === 1 ? "сезон" : "сезона"}
            {o.fee > 0 && <> · клубу {eur(o.fee)}</>}
            {o.kind !== "sign" && o.kind !== "renew" && <> · {o.club_agreed ? "твой клуб согласен" : "ждём ответ твоего клуба"}</>}
          </p>
          {!o.player_agreed && talkOf(o.id) && (
            <button onClick={() => setTalk(talkOf(o.id) ?? null)} data-testid={`offer-talk-${o.id}`}
              className="rounded-xl bg-amber-400/15 py-2.5 text-sm font-bold text-amber-200 ring-1 ring-amber-300/40">
              🤝 Переговоры: обсудить условия{talkOf(o.id)?.my_turn ? " — твой ход" : ""}
            </button>
          )}
          {o.player_agreed ? (
            <p className="text-micro text-accent-lime">Ты согласился — ждём твой клуб</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, accept: true })} className="rounded-xl bg-floodlight py-2.5 text-sm font-bold text-bg-base">Согласен</button>
              <button disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, accept: false })} className="rounded-xl bg-bg-raised py-2.5 text-sm text-ink-mist">Отказать</button>
            </div>
          )}
        </section>
      ))}
      <CoachCareerPanel onError={onError} />
      {talk && <NegotiationScene talkId={talk.id} initial={talk} onClose={() => setTalk(null)} onDone={() => setTalk(null)} />}
      <ConfirmDialog
        open={leaving}
        title="Уйти из клуба?"
        description="Контракт будет расторгнут. Во время сезона уйти нельзя."
        confirmLabel="Уйти"
        danger
        onConfirm={() => { if (c) leave.mutate(c.id); setLeaving(false); }}
        onCancel={() => setLeaving(false)}
      />
    </div>
  );
}
