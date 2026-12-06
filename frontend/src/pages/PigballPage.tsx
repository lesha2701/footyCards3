import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { createFergieArenaInvoice, createFergieStarsInvoice, fetchFergieStatus, finishFergieTime, startFergieTime, type FergieStatus } from "@/api/games";
import PigballGame, { type Rewards } from "@/components/pigball/PigballGame";
import type { Arena } from "@/components/pigball/stadium";
import { payShopWithStars } from "@/lib/shopStars";
import { useAuthStore } from "@/store/authStore";

const STATUS_KEY = ["pigball-status"];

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
  const [reward, setReward] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchFergieStatus });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: STATUS_KEY });

  const kickOff = () => {
    setReward(null);
    session.current = startFergieTime().then((r) => r.session_id, () => null);
    void session.current.then(refresh);
  };
  const fullTime = () => {
    void session.current.then(async (id) => {
      if (id === null) {
        setReward("Этот матч без награды");
        return;
      }
      try {
        const done = await finishFergieTime(id);
        updateBalance(done.new_balance);
        setReward(done.reward_coins > 0 ? `+${done.reward_coins} монет` : done.daily_cap_reached ? "Наградные матчи на сегодня закончились" : null);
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

  return (
    <PigballGame onExit={() => navigate("/play")} onKickOff={kickOff} onFullTime={fullTime} reward={reward}
      rewards={status.data ? rewardsOf(status.data, buy, buying) : undefined}
      locked={locked} onBuyArena={(a) => void buyArena(a)} arenaBusy={buyingArena} />
  );
}

function rewardsOf(st: FergieStatus, onBuy: () => void, busy: boolean): Rewards {
  const bought = st.bonus_matches > 0 ? ` · куплено: ${st.bonus_matches}` : "";
  let text: string;
  if (st.daily_left === 0) text = `Наградные на сегодня закончились${bought}`;
  else if (st.hourly_left === 0) text = `Наградные в этот час закончились — ещё через ${Math.ceil(st.retry_after_seconds / 60)} мин${bought}`;
  else text = `Наградных матчей: ${st.daily_left} из ${st.daily_limit} сегодня (${st.hourly_left} в этот час) · ${st.match_coins} монет${bought}`;
  return { text, buy: st.extra_stars > 0 ? `+1 матч за ${st.extra_stars} ⭐` : null, onBuy, busy };
}
