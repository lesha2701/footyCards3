import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { createArcadeStarsInvoice, fetchArcadeStatus, finishArcade, startArcade, type ArcadeStatus } from "@/api/games";
import ArcadeGame, { type Rewards } from "@/components/arcade/ArcadeGame";
import { payShopWithStars } from "@/lib/shopStars";
import { useAuthStore } from "@/store/authStore";

const STATUS_KEY = ["arcade-status"];

/** «Аркада 4 на 4»: a keeper and three a side, the phone upright.
 * The match runs on the phone; the server (`/games/arcade`) records one
 * played to the end and pays its flat fee, a few rewarded matches a day and an
 * hour, more for Stars. Those calls never get in the way of the match. */
export default function ArcadePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const session = useRef<Promise<number | null>>(Promise.resolve(null));
  const [reward, setReward] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchArcadeStatus });

  const refresh = useCallback(() => void queryClient.invalidateQueries({ queryKey: STATUS_KEY }), [queryClient]);

  const kickOff = useCallback(() => {
    setReward(null);
    session.current = startArcade().then((r) => r.session_id, () => null);
    void session.current.then(refresh);
  }, [refresh]);
  const fullTime = () => {
    void session.current.then(async (id) => {
      if (id === null) {
        setReward("Этот матч без награды");
        return;
      }
      try {
        const done = await finishArcade(id);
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
      if ((await payShopWithStars(createArcadeStarsInvoice)) === "paid") setReward("Куплен ещё матч с наградой — играй!");
    } catch (e) {
      setReward(e instanceof Error ? e.message : "Покупка не прошла");
    } finally {
      setBuying(false);
      refresh();
    }
  };

  return (
    <ArcadeGame onExit={() => navigate("/play")} onKickOff={kickOff} onFullTime={fullTime} reward={reward}
      rewards={status.data ? rewardsOf(status.data, buy, buying) : undefined} />
  );
}

function rewardsOf(st: ArcadeStatus, onBuy: () => void, busy: boolean): Rewards {
  const bought = st.bonus_matches > 0 ? ` · куплено: ${st.bonus_matches}` : "";
  let text: string;
  if (st.daily_left === 0) text = `Наградные на сегодня закончились${bought}`;
  else if (st.hourly_left === 0) text = `Наградные в этот час закончились — ещё через ${Math.ceil(st.retry_after_seconds / 60)} мин${bought}`;
  else text = `Наградных матчей: ${st.daily_left} из ${st.daily_limit} сегодня (${st.hourly_left} в этот час) · ${st.match_coins} монет${bought}`;
  return { text, buy: st.extra_stars > 0 ? `+1 матч за ${st.extra_stars} ⭐` : null, onBuy, busy };
}
