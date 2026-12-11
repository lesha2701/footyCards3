import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  ackMyPlayerLevelUp,
  changeMyPlayerRole,
  createMyPlayer,
  fetchMyPlayer,
  trainMyPlayer,
  updateMyPlayer,
  type MyPlayer,
  type MyPlayerAppearance,
  type MyPlayerAttr,
  type MyPlayerDraft,
  type MyPlayerIntensity,
  type MyPlayerView,
} from "@/api/myPlayer";
import EmptyState from "@/components/common/EmptyState";
import ShareButton from "@/components/common/ShareButton";
import { ListSkeleton } from "@/components/common/Skeleton";
import { IconChevronRight, IconCoin, IconEdit, IconFlag, IconFlagCheckered, IconHelp, IconProfile, IconStar } from "@/components/icons";
import LevelUpModal from "@/components/myPlayer/LevelUpModal";
import LifestyleTab from "@/components/myPlayer/LifestyleTab";
import MyPlayerPortrait from "@/components/myPlayer/MyPlayerPortrait";
import MyPlayerArtifacts from "@/components/artifacts/MyPlayerArtifacts";
import MyPlayerMuse from "@/components/muses/MyPlayerMuse";
import MyPlayerCard from "@/components/myPlayer/MyPlayerCard";
import MyPlayerDuels from "@/components/myPlayer/MyPlayerDuels";
import MyPlayerGifts from "@/components/myPlayer/MyPlayerGifts";
import MyPlayerHallOfFame from "@/components/myPlayer/MyPlayerHallOfFame";
import MyPlayerLeaderboard from "@/components/myPlayer/MyPlayerLeaderboard";
import MyPlayerSponsor from "@/components/myPlayer/MyPlayerSponsor";
import MyPlayerSkillSection from "@/components/myPlayer/MyPlayerSkillSection";
import MyPlayerStyleShop, { type StylePreview } from "@/components/myPlayer/MyPlayerStyleShop";
import PlayerAvatar from "@/components/myPlayer/PlayerAvatar";
import StaffCircle from "@/components/myPlayer/StaffCircle";
import TodayPanel from "@/components/myPlayer/TodayPanel";
import TrainingGame from "@/components/myPlayer/TrainingGame";
import TrainingSection from "@/components/myPlayer/TrainingSection";
import TrophyShowcase from "@/components/myPlayer/TrophyShowcase";
import { formatGameError } from "@/lib/errors";
import {
  ATTR_ORDER,
  BEARD_LABELS,
  EYE_COLORS,
  EYE_LABELS,
  HAIR_COLORS,
  HAIR_LABELS,
  KIT_COLORS,
  KIT_PATTERN_LABELS,
  SKIN_TONES,
  TIER_NAMES,
  TIER_TEXT,
} from "@/lib/myPlayer";
import { payMyPlayerWithStars } from "@/lib/myPlayerStars";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

const LINES: { category: MyPlayer["category"]; label: string; positions: string[] }[] = [
  { category: "GK", label: "Вратарь", positions: ["GK"] },
  { category: "DEF", label: "Защитник", positions: ["LB", "CB", "RB", "LWB", "RWB"] },
  { category: "MID", label: "Полузащитник", positions: ["CDM", "CM", "CAM", "LM", "RM"] },
  { category: "FWD", label: "Нападающий", positions: ["LW", "ST", "RW"] },
];

// Genitive: «до Серебра +6».
const NEXT_TIER = ["Серебра", "Золота", "Легенды"];

type Tab = "today" | "career" | "style" | "rating";
const TABS: [Tab, string, string][] = [
  ["today", "Сегодня", "⚡"], ["career", "Карьера", "🏆"], ["style", "Стиль", "👕"], ["rating", "Рейтинг", "📊"],
];

// What one point of an attribute does in the matches.
const ATTR_HINT: Record<MyPlayerAttr, string> = {
  atk: "чаще забиваешь и отдаёшь голевые в моментах и дуэлях",
  def: "чаще отбираешь и спасаешь в обороне, вратарю — сейвы",
};

type StyleTab = "wardrobe" | "property" | "artifacts" | "portrait";
const STYLE_TABS: [StyleTab, string][] = [
  ["wardrobe", "👕 Гардероб"], ["property", "🏠 Имущество"], ["artifacts", "✨ Муза и артефакты"], ["portrait", "🎨 Портрет"],
];

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-2 px-1 text-micro font-semibold uppercase tracking-wider text-ink-mist">{children}</h2>;
}

const DEFAULT_LOOK: MyPlayerAppearance = { skin: 1, hair: 1, hair_color: 1, beard: 0, eye_color: 0, kit: 0, kit_pattern: 0 };

export default function MyPlayerPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["my-player"], queryFn: fetchMyPlayer });
  const [editing, setEditing] = useState(false);
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const onSaved = (view: MyPlayerView) => {
    queryClient.setQueryData(["my-player"], view);
    updateBalance(view.balance);
    setEditing(false);
  };

  if (isLoading || !data) return <ListSkeleton />;
  if (!data.enabled) {
    return <EmptyState icon={IconProfile} title="«Мой игрок» скоро вернётся" description="Режим временно выключен." />;
  }
  if (!data.player || editing) {
    return <Constructor view={data} onSaved={onSaved} onCancel={data.player ? () => setEditing(false) : undefined} />;
  }
  return <Overview view={data} player={data.player} onEdit={() => setEditing(true)} onSaved={onSaved} />;
}

// --- overview & training -------------------------------------------------------

function Overview({
  view, player, onEdit, onSaved,
}: { view: MyPlayerView; player: MyPlayer; onEdit: () => void; onSaved: (v: MyPlayerView) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [evolved, setEvolved] = useState<MyPlayer | null>(null);
  const [tab, setTab] = useState<Tab>("today");
  const [styleTab, setStyleTab] = useState<StyleTab>("wardrobe");
  const [training, setTraining] = useState<MyPlayerIntensity | null>(null);
  const staffRef = useRef<HTMLDivElement>(null);
  const trainRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<StylePreview>({});
  const [levelInfo, setLevelInfo] = useState(false);
  const [levelUpClosed, setLevelUpClosed] = useState(false);
  const statsRef = useRef<HTMLElement>(null);
  const ackLevel = useMutation({ mutationFn: ackMyPlayerLevelUp, onSuccess: onSaved });
  const closeLevelUp = (spend: boolean) => {
    setLevelUpClosed(true);
    ackLevel.mutate();
    if (spend) {
      setTab("today");
      setTimeout(() => statsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    }
  };
  // The hero card wears what is being tried on in «Раздевалка».
  const shown = useMemo(() => {
    if (tab !== "style") return player;
    const { hair, ...rest } = preview;
    const hairIndex = hair ? view.cosmetics.catalog.find((c) => c.code === hair)?.hair_index : null;
    return {
      ...player, ...rest,
      appearance: hairIndex != null ? { ...player.appearance, hair: hairIndex } : player.appearance,
    };
  }, [player, preview, tab, view.cosmetics.catalog]);
  const train = useMutation({
    mutationFn: ({ attr, points }: { attr: MyPlayerAttr; points: number }) => trainMyPlayer(attr, points),
    onSuccess: (next) => {
      setError(null);
      haptic("light");
      if (next.player && next.player.tier !== player.tier) {
        hapticNotify("success");
        setEvolved(next.player);
      }
      onSaved(next);
    },
    onError: (err) => setError(formatGameError(err, "Не получилось")),
  });
  const xpPct = Math.min(100, Math.round((view.xp_into_level / view.xp_for_next) * 100));
  const nextTierIndex = view.next_tier_at != null ? view.tier_thresholds.indexOf(view.next_tier_at) : -1;
  const tierFrom = nextTierIndex > 0 ? view.tier_thresholds[nextTierIndex - 1] : nextTierIndex === 0 ? 40 : player.rating;
  const tierPct = view.next_tier_at != null
    ? Math.max(4, Math.min(100, Math.round(((player.rating - tierFrom) / (view.next_tier_at - tierFrom)) * 100)))
    : 100;
  const tabDot: Partial<Record<Tab, boolean>> = {
    today: view.attention.points || view.attention.training || !!view.staff?.massage_ready,
    career: !!view.attention.sponsor,
    style: view.attention.income,
  };
  const scrollTo = (ref: React.RefObject<HTMLElement>) =>
    setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 font-display text-xl font-bold text-ink-chalk">
          <IconProfile size={20} className="text-accent-lime" />
          Мой игрок
        </h1>
        <button onClick={onEdit} className="flex items-center gap-1 rounded-full bg-bg-surface px-3 py-1.5 text-xs font-semibold text-ink-mist active:scale-95">
          <IconEdit size={14} /> Изменить
        </button>
      </div>

      <div className="mx-auto w-full max-w-[300px]">
        <MyPlayerCard player={shown} level={view.level} size="lg" sponsor={view.sponsor} />
      </div>

      <div className="-mt-1 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-ink-mist">
            Рамка: <b className={TIER_TEXT[player.tier]}>{TIER_NAMES[player.tier]}</b>
          </span>
          <span className="font-semibold text-ink-chalk">
            {view.next_tier_at != null
              ? `до ${NEXT_TIER[nextTierIndex]} +${view.next_tier_at - player.rating}`
              : view.at_rating_cap ? "максимальная рамка" : "Легенда!"}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-bg-surface" data-testid="tier-progress">
          <div className="h-full rounded-full bg-gradient-to-r from-accent-cyan to-accent-lime" style={{ width: `${tierPct}%` }} />
        </div>
        <ShareButton kind="my_player" id={0} label="Поделиться карточкой" />
      </div>

      <div className="grid grid-cols-4 gap-1" role="tablist">
        {TABS.map(([id, label, icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`relative flex flex-col items-center rounded-xl py-1.5 text-xs font-semibold transition-colors ${tab === id ? "bg-floodlight text-bg-base" : "bg-bg-surface text-ink-mist"}`}
          >
            <span className="text-base leading-none">{icon}</span>
            <span className="mt-0.5">{label}</span>
            {tabDot[id] && tab !== id && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent-lime" />}
          </button>
        ))}
      </div>

      {tab === "style" && (
        <>
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4" role="tablist" aria-label="Стиль">
            {STYLE_TABS.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={styleTab === id}
                onClick={() => setStyleTab(id)}
                className={`relative shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  styleTab === id ? "bg-ink-chalk text-bg-base" : "bg-bg-surface text-ink-mist"
                }`}
              >
                {label}
                {id === "property" && view.attention.income && styleTab !== id && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-lime" />
                )}
              </button>
            ))}
          </div>
          {styleTab === "wardrobe" && (
            <MyPlayerStyleShop view={view} player={player} preview={preview} onPreview={setPreview} onSaved={onSaved} />
          )}
          {styleTab === "property" && <LifestyleTab />}
          {styleTab === "artifacts" && (
            <>
              <MyPlayerMuse />
              <MyPlayerArtifacts />
            </>
          )}
          {styleTab === "portrait" && <MyPlayerPortrait />}
        </>
      )}
      {tab === "career" && (
        <>
          <PlaysWhere player={player} />
          <TrophyShowcase
            trophies={view.trophies}
            cabinet={view.cabinet}
            emptyHint="Выиграй лигу, стань лучшим бомбардиром или игроком сезона в «Карьере игрока» — кубки появятся здесь."
          />
          <Heading>Спонсор</Heading>
          <MyPlayerSponsor />
          <Heading>Дуэли и подарки</Heading>
          <MyPlayerDuels />
          <MyPlayerGifts />
        </>
      )}
      {tab === "rating" && <RatingTab />}

      {tab === "today" && (
        <>
          <TodayPanel
            view={view}
            player={player}
            onTrain={() => (view.training.can_train ? setTraining(view.training.intensity ?? "normal") : scrollTo(trainRef))}
            onStaff={() => scrollTo(staffRef)}
            onStats={() => scrollTo(statsRef)}
            onCareer={() => setTab("career")}
          />
          {view.staff?.enabled && (
            <div ref={staffRef}>
              <StaffCircle view={view} player={player} staff={view.staff} onSaved={onSaved} />
            </div>
          )}
          <div ref={trainRef}>
            <TrainingSection view={view} onSaved={onSaved} onStart={(load) => setTraining(load)} />
          </div>
          {/* Level: a ring of the level's XP, today's XP against the daily cap. */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-floodlight/[0.14] via-bg-surface to-bg-surface p-4 ring-1 ring-white/5">
            <div className="flex items-center gap-4">
              <div className="relative h-[84px] w-[84px] shrink-0">
                <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden>
                  <circle cx="42" cy="42" r="36" fill="none" stroke="currentColor" strokeWidth="7" className="text-white/[0.07]" />
                  <circle
                    cx="42"
                    cy="42"
                    r="36"
                    fill="none"
                    stroke="url(#mp-xp)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 36}
                    strokeDashoffset={2 * Math.PI * 36 * (1 - xpPct / 100)}
                    className="transition-[stroke-dashoffset] duration-700"
                  />
                  <defs>
                    <linearGradient id="mp-xp" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#c6e63a" />
                      <stop offset="100%" stopColor="#38bdf8" />
                    </linearGradient>
                  </defs>
                </svg>
                <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-mist">ур.</span>
                  <span className="font-display text-[28px] font-black text-ink-chalk">{view.level}</span>
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-bold text-ink-chalk">Уровень {view.level}</p>
                    <p className="mt-0.5 font-mono text-xs text-ink-mist">
                      <b className="text-ink-chalk">{view.xp_into_level}</b> / {view.xp_for_next} опыта
                    </p>
                  </div>
                  <button
                    aria-label="Как получать опыт"
                    onClick={() => setLevelInfo((v) => !v)}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${levelInfo ? "bg-floodlight text-bg-base" : "bg-white/[0.07] text-ink-mist"}`}
                  >
                    <IconHelp size={14} />
                  </button>
                </div>
                <p className="mt-1.5 text-caption text-ink-mist">
                  До уровня {view.level + 1}: <b className="text-accent-lime">{Math.max(0, view.xp_for_next - view.xp_into_level)}</b> опыта ·{" "}
                  +{view.points_per_level} очка
                </p>
                <div className="mt-2">
                  <div className="flex items-center justify-between text-micro text-ink-mist">
                    <span>Опыт сегодня</span>
                    <span className="font-mono">
                      <b className="text-ink-chalk">{view.xp_today}</b>/{view.xp_daily_cap}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full rounded-full bg-accent-cyan/80 transition-all"
                      style={{ width: `${Math.min(100, Math.round((view.xp_today / Math.max(1, view.xp_daily_cap)) * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5 text-micro">
              <span className="rounded-full bg-white/[0.06] px-2 py-1 text-ink-mist">🎁 +{view.xp_per_reward} за награду</span>
              <span className="rounded-full bg-white/[0.06] px-2 py-1 text-ink-mist">⚽ +{view.xp_career_match} за матч</span>
              {view.xp_bonus_pct > 0 && (
                <span className="rounded-full bg-accent-lime/15 px-2 py-1 font-semibold text-accent-lime">🏠 +{view.xp_bonus_pct}% от имущества</span>
              )}
            </div>
            {levelInfo && (
              <p className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-relaxed text-ink-mist" data-testid="level-info">
                Опыт идёт за каждую награду в мини-играх, Тактико, Стратего и заданиях (+{view.xp_per_reward}, до {view.xp_daily_cap} в день),
                за матч в «Карьере тренера» (+{view.xp_career_match}), «Футбольном Стратего» (+{view.xp_stratego_match}) и «Карьере игрока»
                (+{view.xp_player_career_match}), если он в составе. Тренировка дня даёт опыт сверх лимита. Каждый уровень — {view.points_per_level}{" "}
                очка характеристик.
              </p>
            )}
          </section>

          {/* Attributes: one card each — value, bar, +1 / +5. */}
          <section ref={statsRef} className="rounded-2xl bg-bg-surface p-4 ring-1 ring-white/5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-ink-chalk">Характеристики</h2>
                <p className="mt-0.5 text-caption text-ink-mist">
                  Рейтинг <b className="font-mono text-ink-chalk">{player.rating}</b> — среднее двух · 2 очка = +1
                </p>
              </div>
              <span
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  view.points_available ? "bg-accent-lime text-bg-base shadow-[0_0_16px_rgba(198,230,58,0.45)]" : "bg-white/[0.07] text-ink-mist"
                }`}
              >
                <span className="font-mono text-sm">{view.points_available}</span> {view.points_available ? "очков свободно" : "очков"}
              </span>
            </div>
            {view.at_rating_cap && (
              <p className="mt-2 rounded-lg bg-white/[0.05] px-3 py-2 text-xs text-ink-mist">Достигнут потолок рейтинга {view.rating_cap}.</p>
            )}
            <div className="mt-3 grid gap-2.5">
              {ATTR_ORDER.map((attr) => {
                const value = player.attributes[attr];
                const canAdd = view.points_available > 0 && !view.at_rating_cap && value < 99 && !train.isPending;
                const key = player.key_attr === attr;
                const tone = attr === "atk" ? "from-orange-400 to-rose-500" : "from-sky-400 to-indigo-500";
                return (
                  <div key={attr} className={`rounded-xl p-3 ${key ? "bg-white/[0.06] ring-1 ring-accent-lime/40" : "bg-white/[0.035]"}`}>
                    <div className="flex items-center gap-3">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-lg ${tone}`}>
                        {attr === "atk" ? "⚔️" : "🛡️"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-ink-chalk">{view.attr_labels[attr]}</span>
                          {key && (
                            <span className="rounded-full bg-accent-lime/15 px-1.5 py-px text-[10px] font-bold text-accent-lime">
                              ★ главная для {player.position}
                            </span>
                          )}
                        </span>
                        <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-black/30">
                          <span className={`block h-full rounded-full bg-gradient-to-r transition-all duration-500 ${tone}`} style={{ width: `${value}%` }} />
                        </span>
                      </span>
                      <span className="w-9 text-right font-display text-2xl font-black leading-none text-ink-chalk">{value}</span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <p className="min-w-0 flex-1 text-micro leading-snug text-ink-mist" data-testid={`attr-hint-${attr}`}>
                        +1 → {ATTR_HINT[attr]}
                      </p>
                      <button
                        aria-label={`+1 ${view.attr_labels[attr]}`}
                        disabled={!canAdd}
                        onClick={() => train.mutate({ attr, points: 1 })}
                        className="h-9 w-11 shrink-0 rounded-xl bg-floodlight font-display text-base font-black text-bg-base disabled:opacity-25 active:scale-95"
                      >
                        +1
                      </button>
                      <button
                        aria-label={`+5 ${view.attr_labels[attr]}`}
                        disabled={!canAdd || view.points_available < 5 || value > 94}
                        onClick={() => train.mutate({ attr, points: 5 })}
                        className="h-9 w-11 shrink-0 rounded-xl bg-white/[0.08] font-display text-base font-black text-ink-chalk ring-1 ring-white/10 disabled:opacity-25 active:scale-95"
                      >
                        +5
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {error && <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
          </section>

          {view.skill && <MyPlayerSkillSection view={view} skill={view.skill} onSaved={onSaved} />}
        </>
      )}

      {training && (
        <TrainingGame
          drill={view.training.drill.code}
          name={view.training.drill.name}
          hint={view.training.drill.hint}
          view={view.training.view}
          xp2dPct={view.training.xp_2d_pct}
          maxHits={view.training.max_hits}
          xpBase={view.training.xp_base}
          xpPerHit={view.training.xp_per_hit}
          intensity={training}
          zonePct={view.training.zone_pct ?? 0}
          ball={view.cosmetics.ball ?? null}
          onDone={onSaved}
          onClose={() => setTraining(null)}
        />
      )}

      <AnimatePresence>
        {view.level_up && !levelUpClosed && !evolved && !training && (
          <LevelUpModal
            fromLevel={view.level_up.from_level}
            toLevel={view.level_up.to_level}
            points={view.level_up.points}
            onSpend={() => closeLevelUp(true)}
            onClose={() => closeLevelUp(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {evolved && (
          <motion.div
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/80 px-8"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setEvolved(null)}
          >
            <motion.p
              className="flex items-center gap-2 font-display text-lg font-bold text-ink-chalk"
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.3 }}
            >
              <IconStar size={20} className={TIER_TEXT[evolved.tier]} />
              Новая рамка: <span className={TIER_TEXT[evolved.tier]}>{evolved.tier_label}</span>
            </motion.p>
            <motion.div
              className="w-60"
              initial={{ rotateY: 180, scale: 0.6 }}
              animate={{ rotateY: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 120, damping: 14 }}
            >
              <MyPlayerCard player={evolved} level={view.level} />
            </motion.div>
            <p className="text-xs text-ink-mist">Нажми, чтобы продолжить</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// --- constructor ------------------------------------------------------------------

type Step = "look" | "kit" | "info";

function Constructor({
  view, onSaved, onCancel,
}: { view: MyPlayerView; onSaved: (v: MyPlayerView) => void; onCancel?: () => void }) {
  const existing = view.player;
  const [step, setStep] = useState<Step>("look");
  const [draft, setDraft] = useState<MyPlayerDraft>(() =>
    existing
      ? { name: existing.name, number: existing.number, position: existing.position, appearance: existing.appearance, country: existing.country ?? null }
      : { name: "", number: 10, position: "ST", appearance: DEFAULT_LOOK, country: null },
  );
  const [error, setError] = useState<string | null>(null);
  const setLook = (patch: Partial<MyPlayerAppearance>) => setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const save = useMutation({
    mutationFn: () => (existing ? updateMyPlayer(draft) : createMyPlayer(draft)),
    onSuccess: (next) => {
      hapticNotify("success");
      onSaved(next);
    },
    onError: (err) => setError(formatGameError(err, "Не получилось сохранить")),
  });
  const lines = existing ? LINES.filter((l) => l.category === existing.category) : LINES;
  const canSave = draft.name.trim().length >= 2 && draft.number >= 1 && draft.number <= 99;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-xl font-bold text-ink-chalk">{existing ? "Изменить игрока" : "Создай своего игрока"}</h1>
      {!existing && (
        <p className="-mt-2 text-sm text-ink-mist">
          Собери внешность, выбери позицию — и прокачивай его, играя в любые режимы. Он будет выходить за твою команду в «Карьере тренера» и в «Футбольном Стратего».
        </p>
      )}

      <div className="mx-auto flex h-48 w-40 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-bg-raised to-bg-surface">
        <PlayerAvatar appearance={draft.appearance} number={draft.number} className="h-full w-full" />
      </div>
      <p className="-mt-2 text-center font-display text-sm font-bold text-ink-chalk">
        {draft.name.trim() || "Без имени"} <span className="text-ink-mist">#{draft.number} · {draft.position}</span>
      </p>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-bg-surface p-1">
        {([["look", "Внешность"], ["kit", "Форма"], ["info", "Данные"]] as [Step, string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setStep(id)}
            className={`rounded-xl py-2 text-xs font-semibold ${step === id ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="flex flex-col gap-4 rounded-2xl bg-bg-surface p-4">
        {step === "look" && (
          <>
            <Swatches label="Кожа" colors={SKIN_TONES} value={draft.appearance.skin} onChange={(skin) => setLook({ skin })} />
            <Chips label="Причёска" options={HAIR_LABELS} value={draft.appearance.hair} onChange={(hair) => setLook({ hair })} />
            <Swatches label="Цвет волос" colors={HAIR_COLORS} value={draft.appearance.hair_color} onChange={(hair_color) => setLook({ hair_color })} />
            <Chips label="Борода" options={BEARD_LABELS} value={draft.appearance.beard} onChange={(beard) => setLook({ beard })} />
            <Swatches
              label="Глаза" colors={EYE_COLORS} names={EYE_LABELS}
              value={draft.appearance.eye_color ?? 0} onChange={(eye_color) => setLook({ eye_color })}
            />
          </>
        )}
        {step === "kit" && (
          <>
            <Swatches label="Цвет формы" colors={KIT_COLORS} value={draft.appearance.kit} onChange={(kit) => setLook({ kit })} />
            <Chips label="Рисунок" options={KIT_PATTERN_LABELS} value={draft.appearance.kit_pattern} onChange={(kit_pattern) => setLook({ kit_pattern })} />
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-mist">Номер</span>
              <input
                type="number" min={1} max={99} inputMode="numeric"
                value={draft.number}
                onChange={(e) => setDraft((d) => ({ ...d, number: Math.max(0, Math.min(99, Number(e.target.value) || 0)) }))}
                className="w-24 rounded-xl bg-bg-raised px-3 py-2 text-sm text-ink-chalk outline-none"
              />
            </label>
          </>
        )}
        {step === "info" && (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-mist">Имя на карточке</span>
              <input
                value={draft.name}
                maxLength={20}
                placeholder="Например, А. Иванов"
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                className="rounded-xl bg-bg-raised px-3 py-2 text-sm text-ink-chalk outline-none"
              />
            </label>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-ink-mist">
                Позиция{existing ? " (только в пределах своей линии)" : ""}
              </span>
              {lines.map((line) => (
                <div key={line.category} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-28 text-xs text-ink-mist">{line.label}</span>
                  {line.positions.map((pos) => (
                    <button
                      key={pos}
                      onClick={() => setDraft((d) => ({ ...d, position: pos }))}
                      className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${draft.position === pos ? "bg-floodlight text-bg-base" : "bg-bg-raised text-ink-chalk"}`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              ))}
              {!existing && (
                <p className="text-caption text-ink-mist-dim">
                  Линию (вратарь / защита / полузащита / атака) потом можно сменить только платно — «Смена амплуа».
                </p>
              )}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-mist">Сборная (страна)</span>
              <select
                value={draft.country ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value || null }))}
                className="rounded-xl bg-bg-raised px-3 py-2 text-sm text-ink-chalk outline-none"
                aria-label="Сборная"
              >
                <option value="">Не выбрана</option>
                {view.countries.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <span className="text-caption text-ink-mist-dim">С высоким престижем тебя вызовут на турнир сборных в «Карьере игрока».</span>
            </label>
            {existing && view.role_change && <RoleChange view={view} player={existing} onSaved={onSaved} />}
          </>
        )}
      </section>

      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <button onClick={onCancel} className="flex-1 rounded-2xl bg-bg-surface py-3 text-sm font-semibold text-ink-mist active:scale-[0.99]">
            Отмена
          </button>
        )}
        {step !== "info" && !existing ? (
          <button
            onClick={() => setStep(step === "look" ? "kit" : "info")}
            className="flex-1 rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base active:scale-[0.99]"
          >
            Дальше
          </button>
        ) : (
          <button
            disabled={!canSave || save.isPending}
            onClick={() => save.mutate()}
            className="flex-1 rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base disabled:opacity-40 active:scale-[0.99]"
          >
            {existing ? "Сохранить" : "Создать игрока"}
          </button>
        )}
      </div>
    </div>
  );
}

function Swatches({
  label, colors, value, onChange, names,
}: { label: string; colors: string[]; value: number; onChange: (i: number) => void; names?: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-ink-mist">{label}</span>
      <div className="flex flex-wrap gap-2">
        {colors.map((color, i) => (
          <button
            key={color}
            aria-label={names?.[i] ?? `${label} ${i + 1}`}
            title={names?.[i]}
            onClick={() => onChange(i)}
            className={`h-8 w-8 rounded-full border-2 ${value === i ? "border-accent-lime" : "border-white/10"}`}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  );
}

function Chips({ label, options, value, onChange }: { label: string; options: string[]; value: number; onChange: (i: number) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-ink-mist">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option, i) => (
          <button
            key={option}
            onClick={() => onChange(i)}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${value === i ? "bg-floodlight text-bg-base" : "bg-bg-raised text-ink-chalk"}`}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

/** «Смена амплуа»: move the player to another line for coins or Stars.
 * If the main attribute changes (forward ↔ defender), attack and defense swap. */
function RoleChange({ view, player, onSaved }: { view: MyPlayerView; player: MyPlayer; onSaved: (v: MyPlayerView) => void }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starsBusy, setStarsBusy] = useState(false);
  const prices = view.role_change!;
  const coins = useMutation({
    mutationFn: (position: string) => changeMyPlayerRole(position),
    onSuccess: (next) => { hapticNotify("success"); setError(null); onSaved(next); },
    onError: (err) => setError(formatGameError(err, "Не получилось сменить амплуа")),
  });
  const stars = async (position: string) => {
    setError(null);
    setStarsBusy(true);
    try {
      if ((await payMyPlayerWithStars({ purchase: "role", position })) === "paid") {
        hapticNotify("success");
        const next = await queryClient.fetchQuery({ queryKey: ["my-player"], queryFn: fetchMyPlayer });
        onSaved(next);
      }
    } catch (err) {
      setError(formatGameError(err, "Не получилось оплатить"));
    } finally {
      setStarsBusy(false);
    }
  };
  const other = LINES.filter((l) => l.category !== player.category);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center justify-between rounded-xl bg-bg-raised p-3 text-left text-sm font-semibold text-ink-chalk"
      >
        Сменить амплуа (другая линия)
        <IconChevronRight size={16} className="text-ink-mist-dim" />
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-bg-raised p-3" data-testid="role-change">
      <p className="text-xs font-semibold text-ink-chalk">Смена амплуа</p>
      <p className="text-caption text-ink-mist">
        Новая линия навсегда (до следующей смены). Если главная характеристика меняется, атака и защита поменяются местами.
      </p>
      {other.map((line) => (
        <div key={line.category} className="flex flex-wrap items-center gap-1.5">
          <span className="w-28 text-xs text-ink-mist">{line.label}</span>
          {line.positions.map((pos) => (
            <button
              key={pos}
              onClick={() => setTarget(pos)}
              className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${target === pos ? "bg-floodlight text-bg-base" : "bg-bg-surface text-ink-chalk"}`}
            >
              {pos}
            </button>
          ))}
        </div>
      ))}
      {target && (
        <div className="grid grid-cols-2 gap-2">
          {prices.coins_price > 0 && (
            <button
              disabled={coins.isPending || starsBusy}
              onClick={() => coins.mutate(target)}
              className="flex items-center justify-center gap-1 rounded-lg bg-floodlight py-2 text-xs font-bold text-bg-base disabled:opacity-40"
            >
              <IconCoin size={12} /> {prices.coins_price}
            </button>
          )}
          {prices.stars_price > 0 && (
            <button
              disabled={coins.isPending || starsBusy}
              onClick={() => stars(target)}
              className="rounded-lg bg-amber-400 py-2 text-xs font-bold text-bg-base disabled:opacity-40"
            >
              ⭐ {prices.stars_price}
            </button>
          )}
        </div>
      )}
      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}
      <button onClick={() => setOpen(false)} className="text-xs text-ink-mist">Отмена</button>
    </div>
  );
}

/** «Рейтинг»: the current one (rating) or the all-time «Зал славы». */
function PlaysWhere({ player }: { player: MyPlayer }) {
  const navigate = useNavigate();
  return (
    <section className="rounded-2xl bg-bg-surface p-4">
      <h2 className="font-display text-base font-bold text-ink-chalk">Где играет</h2>
      <button
        onClick={() => navigate("/play/career")}
        className="mt-3 flex w-full items-center justify-between rounded-xl bg-bg-raised p-3 text-left active:scale-[0.99]"
      >
        <span className="flex items-center gap-2">
          <IconFlagCheckered size={18} className="text-accent-lime" />
          <span>
            <span className="block text-sm font-semibold text-ink-chalk">Карьера тренера</span>
            <span className="block text-caption text-ink-mist">Всегда в заявке — поставь его в старт</span>
          </span>
        </span>
        <IconChevronRight size={16} className="text-ink-mist-dim" />
      </button>
      <button
        onClick={() => navigate("/play/player-career")}
        className="mt-2 flex w-full items-center justify-between rounded-xl bg-bg-raised p-3 text-left active:scale-[0.99]"
      >
        <span className="flex items-center gap-2">
          <IconStar size={18} className="text-accent-lime" />
          <span>
            <span className="block text-sm font-semibold text-ink-chalk">Карьера игрока</span>
            <span className="block text-caption text-ink-mist">Контракт с клубом, сезоны, голы и трансферы</span>
          </span>
        </span>
        <IconChevronRight size={16} className="text-ink-mist-dim" />
      </button>
      <button
        onClick={() => navigate("/play/stratego/squad")}
        className="mt-2 flex w-full items-center justify-between rounded-xl bg-bg-raised p-3 text-left active:scale-[0.99]"
      >
        <span className="flex items-center gap-2">
          <IconFlag size={18} className="text-accent-lime" />
          <span>
            <span className="block text-sm font-semibold text-ink-chalk">Футбольное Стратего</span>
            <span className="block text-caption text-ink-mist">
              Поставь его на любую роль в «Подготовке» — редкость по рамке «{player.tier_label}»
            </span>
          </span>
        </span>
        <IconChevronRight size={16} className="text-ink-mist-dim" />
      </button>
      <p className="mt-2 text-caption text-ink-mist-dim">Карточку нельзя продать или обменять — она только твоя. Её видят друзья в твоём профиле.</p>
    </section>
  );
}

function RatingTab() {
  const [hall, setHall] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-bg-surface p-1">
        {([[false, "Рейтинг"], [true, "🏛️ Зал славы"]] as const).map(([id, label]) => (
          <button key={label} onClick={() => setHall(id)}
            className={`rounded-lg py-1.5 text-xs font-semibold ${hall === id ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}>
            {label}
          </button>
        ))}
      </div>
      {hall ? <MyPlayerHallOfFame /> : <MyPlayerLeaderboard />}
    </div>
  );
}
