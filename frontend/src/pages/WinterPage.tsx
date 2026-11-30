import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import { fetchPacks } from "@/api/packs";
import { buyWinterItem, openWinterDoor } from "@/api/winter";
import RewardModal, { RewardCard, RewardCoins, RewardPack } from "@/components/common/RewardModal";
import { UserBadge } from "@/components/common/UserBadge";
import { IconChevronLeft, IconClock } from "@/components/icons";
import ScoutPicker from "@/components/shop/ScoutPicker";
import StarsBuyButton from "@/components/shop/StarsBuyButton";
import { WinterSnow } from "@/components/winter/WinterBanner";
import { staticUrl } from "@/lib/api";
import { CARD_SKIN_STYLES, FRAME_STYLES, backgroundArt } from "@/lib/cosmetics";
import { bundleEmoji, bundleLabel } from "@/lib/anniversary";
import { skillByCode, useSkillCatalog } from "@/lib/cardSkills";
import { formatGameError } from "@/lib/errors";
import { timeLeft, useMinuteTick } from "@/lib/halloween";
import { WINTER_QUERY_KEY, doorDate, flakesWord, useWinter, winterArt } from "@/lib/winter";
import type { Pack, PackOpenResult, WinterDoor, WinterDoorResult, WinterShopItem } from "@/types";

const fmt = (n: number) => n.toLocaleString("ru-RU");

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "");
  return `${Date.now()}${Math.random().toString(36).slice(2)}`;
}

const SHOP_EMOJI: Record<WinterShopItem["kind"], string> = {
  pack: "🎁", scout: "🔭", stars_pack: "⭐", coins: "💰", skill_tokens: "🔮", badge: "☃️", cosmetic: "🎨",
};

interface Reward {
  title: string;
  subtitle?: string;
  hero?: ReactNode;
  items: ReactNode[];
}

/** What a door holds, in words: the bundle plus its snowflakes. */
function doorLabel(d: WinterDoor): string {
  const bundle = bundleLabel(d.reward);
  const flakes = d.flakes ? `${d.flakes} ❄️` : "";
  if (bundle === "сюрприз") return flakes || bundle;
  return flakes ? `${bundle} + ${flakes}` : bundle;
}

function doorEmoji(d: WinterDoor): string {
  const empty = !d.reward.coins && !d.reward.pack_name && !d.reward.card_rarity && !d.reward.badge;
  return empty && d.flakes ? "❄️" : bundleEmoji(d.reward);
}

/** «❄️ Зимняя сказка»: snowflakes, «Новогодний календарь» (a door a day),
 *  «Лавка Деда Мороза» and the collection «Легенды в свитерах». */
export default function WinterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useMinuteTick();
  const { data, isLoading } = useWinter();
  const { data: skills } = useSkillCatalog();
  const [error, setError] = useState<string | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [opening, setOpening] = useState<number | null>(null);

  // Today's door (or the first missed one) is picked when the page opens.
  useEffect(() => {
    if (!data || selected !== null) return;
    const pick = data.calendar.find((d) => d.status === "today") ?? data.calendar.find((d) => d.status === "missed");
    if (pick) setSelected(pick.n);
  }, [data, selected]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: WINTER_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: ["profile", "me"] });
  };

  const door = useMutation({
    mutationFn: (n: number) => openWinterDoor(n),
    onMutate: (n) => {
      setError(null);
      setOpening(n);
    },
    onSuccess: (result) => {
      window.setTimeout(() => {
        setReward(doorReward(result));
        refresh();
      }, 650);
    },
    onError: (err) => {
      setOpening(null);
      setError(formatGameError(err, "Дверца не открылась"));
    },
  });

  // The scout pack and the Stars twin are ordinary packs of the shop.
  const { data: packs } = useQuery({ queryKey: ["packs"], queryFn: fetchPacks });
  const packOf = (item: WinterShopItem): Pack | undefined => packs?.find((p) => p.id === item.pack_id);
  const [scouting, setScouting] = useState<WinterShopItem | null>(null);
  const scoutPack = scouting ? packOf(scouting) : undefined;
  const starsDone = (pack: Pack, result: PackOpenResult) => {
    refresh();
    navigate(`/packs/${pack.id}/open`, { state: { result } });
  };

  const buy = useMutation({
    mutationFn: ({ item, focus }: { item: WinterShopItem; focus?: number }) => buyWinterItem(item.code, newKey(), focus ?? null),
    onMutate: () => setError(null),
    onSuccess: (result, { item }) => {
      const items: ReactNode[] = [];
      if (result.coins) items.push(<RewardCoins key="c" amount={result.coins} />);
      if (result.pack_name) items.push(<RewardPack key="p" name={result.pack_name} />);
      result.cards.forEach((c) => items.push(<RewardCard key={`card-${c.id}`} card={c} />));
      if (result.skill_code)
        items.push(
          <p key="t" className="text-sm font-semibold text-sky-200">
            🔮 Жетоны «{skillByCode(skills?.skills, result.skill_code)?.name ?? result.skill_code}» × {result.skill_tokens}
          </p>,
        );
      if (result.badge)
        items.push(
          <p key="b" className="flex items-center gap-1.5 text-sm font-semibold text-sky-100">
            <UserBadge badge={result.badge} /> Значок «{result.badge.name}» — теперь он у твоего имени
          </p>,
        );
      if (result.cosmetic)
        items.push(
          <p key="cos" className="text-sm font-semibold text-sky-100">
            🎨 «{result.cosmetic.name}» — теперь твоё, надень в профиле
          </p>,
        );
      setReward({ title: "Подарок из лавки!", subtitle: `${item.title} — твоё. Осталось ${fmt(result.flakes)} ❄️`, items });
      refresh();
    },
    onError: (err) => setError(formatGameError(err, "Не удалось обменять снежинки")),
  });

  if (isLoading) return null;
  if (!data?.enabled) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="text-5xl">❄️</span>
        <p className="font-display text-base font-bold text-ink-chalk">Зимняя сказка ещё не началась</p>
        <button onClick={() => navigate("/")} className="text-sm text-accent-lime">На главную</button>
      </div>
    );
  }
  const live = data.active;
  const current = data.calendar.find((d) => d.n === selected) ?? null;
  const canAffordLate = data.flakes >= data.late_price;

  return (
    <div className="flex flex-col gap-4 pb-6">
      <button onClick={() => navigate(-1)} className="flex items-center gap-1 self-start text-xs text-ink-mist">
        <IconChevronLeft size={16} /> Назад
      </button>

      {/* Header */}
      <section className="winter-sky winter-glow relative overflow-hidden rounded-3xl p-4">
        {winterArt("banner") && (
          <img src={winterArt("banner")} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-60" />
        )}
        <WinterSnow dense />
        <div className="relative">
          <h1 className="font-display text-2xl font-black uppercase leading-none tracking-wide text-sky-100 drop-shadow">
            ❄️ Зимняя сказка
          </h1>
          <p className="mt-1 flex items-center gap-1 font-mono text-caption text-sky-200/80">
            <IconClock size={12} /> {live ? `до конца ${timeLeft(data.ends_at, now)}` : "ивент закончился"}
          </p>
          <div className="mt-4 flex items-end gap-2">
            <span className="text-5xl leading-none">❄️</span>
            <span>
              <span className="block font-display text-4xl font-black leading-none text-white">{fmt(data.flakes)}</span>
              <span className="text-xs text-sky-200">
                {flakesWord(data.flakes)} в мешке · всего собрано {fmt(data.earned_total)}
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* How to earn */}
      <section className="grid grid-cols-2 gap-2">
        <EarnChip
          emoji="🎮"
          title={`+${data.flakes_per_game} за игру`}
          text={data.games_daily_cap > 0 ? `сегодня ${data.games_flakes_today}/${data.games_daily_cap}` : "в любом режиме"}
          onClick={() => navigate("/play")}
        />
        <EarnChip emoji="📜" title={`+${data.flakes_per_task} за задание`} text="и ещё за сундуки" onClick={() => navigate("/tasks")} />
        {data.boss_name && (
          <EarnChip
            emoji="🧊"
            wide
            title={`${data.boss_name}: снежинки ×${data.boss_multiplier}`}
            text="Выстой до свистка в «Контратаке» — получишь двойные снежинки"
            onClick={() => navigate("/play/kontra/boss")}
          />
        )}
      </section>

      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}

      {/* «Новогодний календарь» */}
      <section
        className="relative overflow-hidden rounded-3xl bg-[#0b1d3a] bg-cover bg-center p-4 ring-1 ring-sky-400/25"
        style={
          winterArt("calendar-bg")
            ? { backgroundImage: `linear-gradient(rgba(11,29,58,0.35), rgba(11,29,58,0.55)), url(${winterArt("calendar-bg")})` }
            : undefined
        }
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-bold text-sky-100 drop-shadow">🎄 Новогодний календарь</h2>
          <span className="font-mono text-micro text-sky-300">
            {data.calendar_opened}/{data.calendar.length}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-sky-200/70">
          Каждый день открывается новая дверца. Пропустил день — открой её позже за {data.late_price} ❄️.
        </p>
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {data.calendar.map((d) => (
            <DoorTile
              key={d.n}
              door={d}
              last={d.n === data.calendar.length}
              latePrice={data.late_price}
              selected={selected === d.n}
              opening={opening === d.n && (door.isPending || door.isSuccess)}
              onClick={() => setSelected(d.n)}
            />
          ))}
        </div>

        {current && (
          <div className="mt-3 flex items-center gap-3 rounded-2xl bg-black/30 p-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-400/15 text-2xl">
              {current.status === "opened" ? doorEmoji(current) : current.big ? "🎁" : "❄️"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xs font-bold text-sky-100">
                Дверца {current.n} · {doorDate(current.date)}
              </span>
              <span className="block text-micro text-sky-200/80">
                {current.status === "locked" && !current.big ? "Что внутри — узнаешь в свой день" : `Внутри: ${doorLabel(current)}`}
              </span>
            </span>
            <DoorAction
              door={current}
              live={live}
              latePrice={data.late_price}
              canAffordLate={canAffordLate}
              busy={door.isPending}
              onOpen={() => door.mutate(current.n)}
            />
          </div>
        )}
        {!data.door_ready && live && (
          <p className="mt-2 text-center font-mono text-micro text-sky-300/80">
            следующая дверца через {timeLeft(data.day_resets_at, now)}
          </p>
        )}
      </section>

      {/* «Лавка Деда Мороза» */}
      <section className="flex flex-col gap-2">
        <h2 className="px-1 font-display text-base font-bold text-ink-chalk">🎅 Лавка Деда Мороза</h2>
        <div className="grid grid-cols-2 gap-2">
          {data.shop.map((item) => (
            <ShopTile
              key={item.code}
              item={item}
              canAfford={data.flakes >= item.price}
              busy={buy.isPending && buy.variables?.item.code === item.code}
              onBuy={() => (item.kind === "scout" ? setScouting(item) : buy.mutate({ item }))}
              pack={item.kind === "stars_pack" ? packOf(item) : undefined}
              onStarsPurchased={starsDone}
            />
          ))}
        </div>
      </section>

      {/* Collection + pack */}
      {data.collection && (
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-900/60 via-[#0b1d3a] to-red-950/60 p-4 ring-1 ring-sky-400/30">
          <div className="flex items-center gap-3">
            {winterArt("pack") ? (
              <img src={winterArt("pack")} alt="" className="h-20 w-16 rounded-xl object-cover" />
            ) : (
              <span className="flex h-20 w-16 items-center justify-center rounded-xl bg-gradient-to-b from-sky-300 to-blue-800 text-3xl shadow-[0_0_18px_rgba(125,211,252,0.45)]">
                🧣
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-sky-100">«{data.collection.name}»</p>
              <p className="text-xs text-ink-mist">
                {data.collection.total === 0
                  ? "Скоро: новогодняя коллекция уже в пути"
                  : data.collection.completed
                    ? "Коллекция собрана — награда твоя!"
                    : `Собрано ${data.collection.owned} из ${data.collection.total}${
                        data.collection.reward_coins ? ` · награда ${fmt(data.collection.reward_coins)} монет` : ""
                      }`}
              </p>
              {data.collection.total > 0 && (
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/10">
                  <span
                    className="block h-full rounded-full bg-gradient-to-r from-sky-300 to-red-400"
                    style={{ width: `${Math.min(100, (data.collection.owned * 100) / data.collection.total)}%` }}
                  />
                </span>
              )}
            </div>
          </div>
          {data.collection.total > 0 && (
            <div className="mt-3 flex gap-2">
              <button onClick={() => navigate("/collection")} className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-semibold text-ink-chalk">
                Альбом
              </button>
            </div>
          )}
        </section>
      )}

      {scouting &&
        scoutPack &&
        createPortal(
          <ScoutPicker
            pack={scoutPack}
            onPick={(focus) => {
              setScouting(null);
              buy.mutate({ item: scouting, focus });
            }}
            onCancel={() => setScouting(null)}
          />,
          document.body,
        )}

      {reward && (
        <RewardModal
          title={reward.title}
          subtitle={reward.subtitle}
          hero={reward.hero}
          items={reward.items}
          buttonLabel="С Новым годом!"
          onClose={() => {
            setReward(null);
            setOpening(null);
          }}
        />
      )}
    </div>
  );
}

function doorReward(result: WinterDoorResult): Reward {
  const r = result.rewards;
  const items: ReactNode[] = [];
  if (r.coins) items.push(<RewardCoins key="c" amount={r.coins} />);
  if (result.flakes)
    items.push(
      <p key="f" className="font-display text-lg font-bold text-sky-200">
        +{result.flakes} ❄️
      </p>,
    );
  if (r.pack_name) items.push(<RewardPack key="p" name={r.pack_name} />);
  r.cards.forEach((card) => items.push(<RewardCard key={`card-${card.id}`} card={card} />));
  if (r.badge)
    items.push(
      <p key="b" className="flex items-center gap-1.5 text-sm font-semibold text-sky-100">
        <UserBadge badge={r.badge} /> Значок «{r.badge.name}»
      </p>,
    );
  return {
    title: `Дверца ${result.n}`,
    subtitle: result.late ? `Пропущенная дверца — за ${result.flakes_spent} ❄️` : "Подарок дня!",
    hero: <span className="text-6xl">🎁</span>,
    items,
  };
}

function EarnChip({ emoji, title, text, onClick, wide }: { emoji: string; title: string; text: string; onClick: () => void; wide?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-2xl bg-bg-surface px-3 py-2.5 text-left ring-1 ring-sky-400/20 active:scale-[0.98] ${wide ? "col-span-2" : ""}`}
    >
      <span className="text-xl">{emoji}</span>
      <span className="min-w-0">
        <span className="block font-display text-xs font-bold leading-tight text-sky-100">{title}</span>
        <span className="block text-micro text-ink-mist">{text}</span>
      </span>
    </button>
  );
}

const TILE: Record<WinterDoor["status"], string> = {
  today: "bg-gradient-to-b from-red-500 to-red-800 text-white winter-today",
  missed: "bg-gradient-to-b from-slate-500 to-slate-800 text-slate-100",
  locked: "bg-gradient-to-b from-[#3b6fb0] to-[#132a55] text-sky-100/90",
  opened: "bg-black/40 text-sky-100/60",
};

function DoorTile({
  door, last, latePrice, selected, opening, onClick,
}: {
  door: WinterDoor;
  latePrice: number;
  last: boolean;
  selected: boolean;
  opening: boolean;
  onClick: () => void;
}) {
  const big = door.big || last;
  // Drawn leaves (assets/winter/door*.webp) replace the gradient when present;
  // a missed door keeps its picture under a coat of frost.
  const leafArt = door.status === "opened" ? undefined : winterArt(last ? "door-wide" : big ? "door-big" : "door");
  const frosted = door.status === "missed" && !!leafArt;
  return (
    <button
      onClick={onClick}
      aria-label={`Дверца ${door.n}`}
      className={`relative overflow-hidden rounded-xl ${last ? "col-span-5 h-16" : "aspect-square"} ${
        selected ? "ring-2 ring-white" : big && door.status !== "opened" ? "ring-1 ring-amber-300/70" : ""
      }`}
    >
      {/* What's behind */}
      {(door.status === "opened" || opening) && (
        <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-amber-200/30 to-black/60 text-xl">
          {doorEmoji(door)}
        </span>
      )}
      {/* The leaf swings open around its left hinge */}
      <motion.span
        className={`absolute inset-0 flex origin-left flex-col items-center justify-center bg-cover bg-center ${TILE[door.status]}`}
        style={{ transformPerspective: 500, ...(leafArt ? { backgroundImage: `url(${leafArt})` } : {}) }}
        initial={false}
        animate={door.status === "opened" || opening ? { rotateY: -100, opacity: door.status === "opened" ? 0 : 1 } : { rotateY: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: "easeIn" }}
      >
        {frosted && (
          <span
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.75),rgba(224,242,254,0.55)_45%,rgba(148,163,184,0.6)_100%)] backdrop-grayscale"
            aria-hidden
          />
        )}
        {big && !leafArt && door.status !== "opened" && (
          <span className="pointer-events-none absolute inset-y-0 left-1/2 w-1.5 -translate-x-1/2 bg-amber-300/70" aria-hidden />
        )}
        <span
          className={`relative font-display font-black leading-none ${last ? "text-2xl" : "text-lg"} ${
            leafArt ? "[text-shadow:0_1px_3px_rgba(0,0,0,0.9),0_0_8px_rgba(0,0,0,0.6)]" : "drop-shadow"
          }`}
        >
          {door.n}
        </span>
        <span
          className={`relative mt-0.5 text-[9px] font-semibold leading-none ${
            frosted ? "rounded bg-slate-900/75 px-1 py-0.5 text-sky-100" : ""
          }`}
        >
          {door.status === "today" ? "открой!" : door.status === "missed" ? `❄${latePrice}` : big ? "🎁" : ""}
        </span>
      </motion.span>
    </button>
  );
}

function DoorAction({
  door, live, latePrice, canAffordLate, busy, onOpen,
}: {
  door: WinterDoor;
  live: boolean;
  latePrice: number;
  canAffordLate: boolean;
  busy: boolean;
  onOpen: () => void;
}) {
  const base = "shrink-0 rounded-xl px-3 py-2 font-display text-xs font-bold";
  if (door.status === "opened") return <span className={`${base} bg-white/10 text-sky-200`}>Открыта ✓</span>;
  if (door.status === "locked") return <span className={`${base} bg-white/5 text-sky-300/80`}>{doorDate(door.date)}</span>;
  if (!live) return <span className={`${base} bg-white/5 text-ink-mist`}>Закрыто</span>;
  if (door.status === "today")
    return (
      <button onClick={onOpen} disabled={busy} className={`${base} bg-gradient-to-r from-red-500 to-amber-400 text-black disabled:opacity-60`}>
        {busy ? "…" : "Открыть"}
      </button>
    );
  return (
    <button
      onClick={onOpen}
      disabled={busy || !canAffordLate}
      className={`${base} bg-sky-300 text-black disabled:bg-white/10 disabled:text-ink-mist`}
    >
      {busy ? "…" : `За ${latePrice} ❄️`}
    </button>
  );
}

function ShopArt({ item }: { item: WinterShopItem }) {
  const box = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl";
  const c = item.cosmetic;
  const picture =
    item.kind === "pack" || item.kind === "stars_pack"
      ? winterArt("pack")
      : item.kind === "badge"
        ? winterArt("badge")
        : item.kind === "scout"
          ? staticUrl("packs/scout.webp")
          : c?.kind === "profile_background"
            ? backgroundArt(c.style_key) ?? undefined
            : undefined;
  if (picture) return <img src={picture} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />;
  if (c?.kind === "profile_frame")
    return (
      <span className={`${box} p-[3px] ${FRAME_STYLES[c.style_key] ?? ""}`} style={{ borderRadius: 9999 }}>
        <span className="flex h-full w-full items-center justify-center rounded-full bg-bg-base text-lg">🙂</span>
      </span>
    );
  if (c?.kind === "card_skin")
    return <span className={`${box} bg-sky-950 text-xl ${CARD_SKIN_STYLES[c.style_key] ?? ""}`}>🃏</span>;
  return (
    <span className={`${box} bg-gradient-to-br from-sky-300/30 to-red-600/30 text-2xl`}>
      {item.kind === "badge" && item.badge ? item.badge.icon : SHOP_EMOJI[item.kind]}
    </span>
  );
}

function ShopTile({
  item, canAfford, busy, onBuy, pack, onStarsPurchased,
}: {
  item: WinterShopItem;
  canAfford: boolean;
  busy: boolean;
  onBuy: () => void;
  pack?: Pack;
  onStarsPurchased: (pack: Pack, result: PackOpenResult) => void;
}) {
  const soldOut = item.limit > 0 && item.bought >= item.limit;
  const doneToday = item.daily_limit > 0 && item.bought_today >= item.daily_limit;
  const label = item.owned
    ? "Уже твоё"
    : soldOut
      ? "Разобрали"
      : doneToday
        ? "Завтра снова"
        : !item.available
          ? "Скоро"
          : null;
  const sub =
    item.kind === "coins"
      ? `${fmt(item.amount)} монет`
      : item.kind === "skill_tokens"
        ? `${item.amount} жет. случайного навыка`
        : item.kind === "pack"
          ? "1 карточка в ледяной рамке"
          : item.kind === "stars_pack"
            ? "Та же карточка — за Stars"
            : item.kind === "scout"
              ? "1 карта, скаут ищет в твоей коллекции"
              : item.kind === "cosmetic"
                ? item.cosmetic?.description ?? "Только в лавке"
                : "Лимитированный, только этой зимой";
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3 ring-1 ring-sky-400/15">
      <div className="flex items-center gap-2">
        <ShopArt item={item} />
        <span className="min-w-0">
          <span className="block font-display text-xs font-bold leading-tight text-ink-chalk">{item.title}</span>
          <span className="block text-micro text-ink-mist">{sub}</span>
        </span>
      </div>
      {item.daily_limit > 0 ? (
        <span className="text-micro text-ink-mist-dim">сегодня {item.bought_today}/{item.daily_limit}</span>
      ) : (
        item.limit > 1 && <span className="text-micro text-ink-mist-dim">куплено {item.bought}/{item.limit}</span>
      )}
      {item.kind === "stars_pack" && pack && !label ? (
        <div className="mt-auto">
          <StarsBuyButton compact pack={pack} onPurchased={(r) => onStarsPurchased(pack, r)} />
        </div>
      ) : (
        <button
          onClick={onBuy}
          disabled={!!label || !canAfford || busy || item.kind === "stars_pack"}
          className="mt-auto rounded-xl bg-gradient-to-r from-sky-300 to-sky-100 py-2 font-display text-xs font-bold text-black disabled:from-white/10 disabled:to-white/10 disabled:text-ink-mist"
        >
          {busy ? "…" : label ?? (item.kind === "stars_pack" ? `${item.stars_price ?? "?"} ⭐` : `${fmt(item.price)} ❄️`)}
        </button>
      )}
    </div>
  );
}
