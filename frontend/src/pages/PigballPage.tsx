import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { fetchMyProfile } from "@/api/profile";
import { claimPigLeague, claimPigballTask, fetchPigLeague, createFergieArenaInvoice, createFergieBreedInvoice, createFergieSkinInvoice, createPigballDuel, joinPigballDuel, createFergieKickInvoice, createFergieStarsInvoice, fetchFergieStatus, finishFergieTime, startFergieTime, type FergieStatus } from "@/api/games";
import PigballGame, { type DuelHooks, type KickOff, type MatchReport, type ProgressHooks, type Rewards } from "@/components/pigball/PigballGame";
import type { Breed } from "@/components/pigball/squad";
import type { Arena } from "@/components/pigball/stadium";
import { payShopWithStars } from "@/lib/shopStars";
import { openTelegramLink } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

const STATUS_KEY = ["pigball-status"];
const LEAGUE_KEY = ["pigball-league"];

/** «Хрюкбол»: beach football four a side, in landscape. It took «Ферги
 * Тайм»'s place and its server side (`/games/fergie-time`): the server records
 * a match played to the end and pays its flat fee, a few rewarded matches a
 * day and an hour, more for Stars; those calls never get in the way of the
 * match itself. */
export default function PigballPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const session = useRef<Promise<number | null>>(Promise.resolve(null));
  const [buyingKick, setBuyingKick] = useState(false);
  const [reward, setReward] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchFergieStatus });

  const weeklyQ = useQuery({ queryKey: LEAGUE_KEY, queryFn: fetchPigLeague });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    void queryClient.invalidateQueries({ queryKey: LEAGUE_KEY });
  };
  const [claimingWeekly, setClaimingWeekly] = useState(false);
  const claimWeekly = async () => {
    setClaimingWeekly(true);
    try {
      const out = await claimPigLeague();
      updateBalance(out.new_balance);
      if (out.reward_coins > 0) setReward(`🏅 Приз лиги: +${out.reward_coins} монет`);
    } catch { /* nothing to take: the view refreshes */ } finally {
      setClaimingWeekly(false);
      refresh();
    }
  };

  const league = useRef(false);
  const kickOff = (o: KickOff) => {
    setReward(null);
    league.current = o.league;
    // Today's trial already played (another tab): the match is played all the same, without it.
    const started = startFergieTime({ league: o.league, trial: o.trial })
      .catch(() => (o.trial ? startFergieTime({ league: o.league }) : Promise.reject(new Error("no start"))))
      .then((r) => r, () => null);
    session.current = started.then((r) => r?.session_id ?? null);
    void session.current.then(refresh);
    return started.then((r) => r?.kicks ?? 0);
  };
  const fullTime = (kicksUsed: number, report?: MatchReport) => {
    void session.current.then(async (id) => {
      if (id === null) {
        setReward("Этот матч без награды");
        return;
      }
      try {
        const done = await finishFergieTime(id, kicksUsed, report);
        updateBalance(done.new_balance);
        const coins = done.reward_coins > 0 ? `+${done.reward_coins} монет` : done.daily_cap_reached ? "Наградные матчи на сегодня закончились" : null;
        const weekly = done.league_points ? `🏅 +${done.league_points} очков лиги недели` : null;
        let lg: string | null = null;
        if (done.cup) lg = done.cup_coins ? `🏆 Кубок! +${done.cup_coins} монет` : "🏆 Кубок! (награда за кубок на этой неделе уже была)";
        else if (league.current && done.league_stage != null) lg = report?.won ? `Кубок: победа! Дальше матч ${done.league_stage + 1}` : "Кубок: соперник прошёл дальше — попробуй ещё раз";
        setReward([lg, coins, weekly].filter(Boolean).join(" · ") || null);
      } catch {
        setReward("Награду за матч получить не удалось");
        return;
      }
      refresh();
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["newbie"] });
    });
  };

  const buy = async () => {
    setBuying(true);
    try {
      if ((await payShopWithStars(createFergieStarsInvoice)) === "paid") setReward("Куплен ещё матч с наградой — играй!");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuying(false);
      refresh();
    }
  };

  const buyKick = async () => {
    setBuyingKick(true);
    try {
      if ((await payShopWithStars(createFergieKickInvoice)) === "paid") setReward("Удар с ноги куплен — в матче кнопка 🦵");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuyingKick(false);
      refresh();
    }
  };
  const st = status.data;
  const kicks = st && (st.kick_stars ?? 0) > 0
    ? { have: st.kicks ?? 0, perMatch: st.kicks_per_match ?? 0, buy: `+1 за ${st.kick_stars} ⭐`, onBuy: () => void buyKick(), busy: buyingKick }
    : st && (st.kicks ?? 0) > 0 ? { have: st.kicks ?? 0, perMatch: st.kicks_per_match ?? 0, buy: null, onBuy: () => undefined, busy: false } : undefined;

  // Paid grounds (the snow): locked until bought; while the status loads, locked with no price.
  const [buyingArena, setBuyingArena] = useState(false);
  const locked: Partial<Record<Arena, number>> = status.data
    ? Object.fromEntries(Object.entries(status.data.arena_stars).filter(([a]) => !status.data.arenas.includes(a)))
    : { snow: 0 };
  const buyArena = async (arena: Arena) => {
    if (!status.data || !(arena in status.data.arena_stars)) return;
    setBuyingArena(true);
    try {
      if ((await payShopWithStars(() => createFergieArenaInvoice(arena))) === "paid") setReward("Арена «Снег» твоя — выбирай и играй!");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuyingArena(false);
      refresh();
    }
  };

  // Paid players (wolf cubs, «Лючия», «Пеналду»): locked until bought; while the status loads, locked with no price.
  const [buyingBreed, setBuyingBreed] = useState(false);
  const lockedBreeds: Partial<Record<Breed, number>> = status.data
    ? Object.fromEntries(Object.entries(status.data.breed_stars ?? {}).filter(([b]) => !(status.data.breeds ?? []).includes(b)))
    : { wolves: 0, girls: 0, penaldo: 0, blondes: 0, paras: 0, bears: 0, ninjas: 0, hippos: 0 };
  const buyBreed = async (breed: Breed) => {
    if (!status.data || !(breed in (status.data.breed_stars ?? {}))) return;
    setBuyingBreed(true);
    try {
      if ((await payShopWithStars(() => createFergieBreedInvoice(breed))) === "paid") setReward(`${BREED_NAMES[breed] ?? "Игрок"} теперь в твоём составе — нажми на игрока, чтобы поставить!`);
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuyingBreed(false);
      refresh();
    }
  };

  // Progress: tasks claimed here; «Вся банда» and the hats bought here.
  const [claiming, setClaiming] = useState(false);
  const claim = async (breed: string) => {
    setClaiming(true);
    try {
      const r = await claimPigballTask(breed);
      updateBalance(r.new_balance);
      setReward(`Задание выполнено: +${r.reward_coins} монет`);
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Не удалось забрать награду");
    } finally {
      setClaiming(false);
      refresh();
    }
  };
  const buyGang = async () => {
    setBuyingBreed(true);
    try {
      if ((await payShopWithStars(() => createFergieBreedInvoice("gang"))) === "paid") setReward("🎉 Вся банда в твоём составе — нажимай на игроков и выбирай!");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuyingBreed(false);
      refresh();
    }
  };
  const buyHats = async () => {
    setBuyingBreed(true);
    try {
      if ((await payShopWithStars(() => createFergieSkinInvoice("xmas"))) === "paid") setReward("🎅 Колпаки твои — твоя команда выйдет в них!");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuyingBreed(false);
      refresh();
    }
  };
  const progress: ProgressHooks | undefined = st?.league && st.tasks ? {
    league: { stage: st.league.stage, size: st.league.size, cups: st.league.cups, cupCoins: st.cup_coins ?? 0, cupPaid: st.league.cup_paid_this_week },
    tasks: st.tasks, feats: st.feats ?? {}, onClaim: (b) => void claim(b), claiming,
    weekly: weeklyQ.data && weeklyQ.data.points_per_match > 0 ? { league: weeklyQ.data, onClaim: () => void claimWeekly(), claiming: claimingWeekly } : null,
    trial: st.trial_left && st.trial_breed ? (st.trial_breed as Breed) : null,
    gang: st.gang_stars ? { stars: st.gang_stars, onBuy: () => void buyGang() } : null,
    hats: (st.skins ?? []).includes("xmas") ? { owned: true, stars: 0, onBuy: () => undefined }
      : st.skin_stars?.xmas ? { owned: false, stars: st.skin_stars.xmas, onBuy: () => void buyHats() } : null,
  } : undefined;

  // «С другом»: the invite link opens this page with ?duel=<code>.
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const profile = useQuery({ queryKey: ["profile", "me"], queryFn: fetchMyProfile, staleTime: 5 * 60_000 });
  const bot = profile.data?.telegram_bot_username;
  const duel: DuelHooks = {
    name: user?.first_name || user?.username || "Игрок",
    create: createPigballDuel,
    join: joinPigballDuel,
    linkOf: (code) => (bot ? `https://t.me/${bot}?startapp=pigball_${code}` : null),
    share: (link) => openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("🐷⚽ Сыграем в Хрюкбол? Жду тебя на поле!")}`),
    joinCode: params.get("duel"),
  };

  return (
    <PigballGame onExit={() => navigate("/play")} onKickOff={kickOff} onFullTime={fullTime} reward={reward}
      rewards={status.data ? rewardsOf(status.data, buy, buying) : undefined} kicks={kicks}
      locked={locked} onBuyArena={(a) => void buyArena(a)} arenaBusy={buyingArena}
      lockedBreeds={lockedBreeds} onBuyBreed={(b) => void buyBreed(b)} breedBusy={buyingBreed} duel={duel} progress={progress} />
  );
}

const BREED_NAMES: Partial<Record<Breed, string>> = { wolves: "Волчата", girls: "Лючия", penaldo: "Пеналду", blondes: "Блондинки", paras: "Десантники", bears: "Мишки", ninjas: "Ниндзя", hippos: "Бегемоты" };

function rewardsOf(st: FergieStatus, onBuy: () => void, busy: boolean): Rewards {
  const bought = st.bonus_matches > 0 ? ` · куплено: ${st.bonus_matches}` : "";
  let text: string;
  if (st.daily_left === 0) text = `Наградные на сегодня закончились${bought}`;
  else if (st.hourly_left === 0) text = `Наградные в этот час закончились — ещё через ${Math.ceil(st.retry_after_seconds / 60)} мин${bought}`;
  else text = `Наградных матчей: ${st.daily_left} из ${st.daily_limit} сегодня (${st.hourly_left} в этот час) · ${st.match_coins} монет${bought}`;
  return { text, buy: st.extra_stars > 0 ? `+1 попытка за ${st.extra_stars} ⭐` : null, onBuy, busy };
}
