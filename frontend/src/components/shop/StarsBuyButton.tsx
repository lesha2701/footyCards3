import { useState } from "react";
import { createPortal } from "react-dom";

import ScoutPicker from "@/components/shop/ScoutPicker";
import { useStarsPackPurchase } from "@/hooks/useStarsPackPurchase";
import { packBlocked } from "@/lib/packOdds";
import type { Pack, PackOpenResult } from "@/types";

/** «Купить за ⭐» for a Stars pack: invoice → payment → delivery states. */
export default function StarsBuyButton({
  pack, onPurchased, compact,
}: {
  pack: Pack;
  onPurchased: (result: PackOpenResult) => void;
  compact?: boolean;
}) {
  const { phase, error, buy, busy } = useStarsPackPurchase(pack.id, onPurchased);
  // «Скаутский пак ⭐»: the collection is picked before the invoice.
  const [picking, setPicking] = useState(false);
  const scout = (pack.focus_chance ?? 0) > 0;
  const blocked = packBlocked(pack);
  const doneToday = !!pack.daily_limit_per_user && (pack.user_today_count ?? 0) >= pack.daily_limit_per_user;
  const label = blocked
    ? "Сейчас недоступен"
    : doneToday
      ? "Сегодня уже открыт — завтра снова"
    : phase === "invoicing"
      ? "Готовим счёт..."
      : phase === "waiting"
        ? "Ждём оплату..."
        : phase === "delivering"
          ? "Начисляем пак..."
          : `Купить за ${pack.stars_price} ⭐`;
  return (
    <>
      <button
        onClick={() => (scout ? setPicking(true) : void buy())}
        disabled={blocked || busy || doneToday}
        className={`w-full bg-amber-400 font-bold text-bg-base active:scale-95 disabled:opacity-40 ${
          compact ? "rounded-full py-1.5 text-xs" : "rounded-2xl py-3 font-display text-sm"
        }`}
      >
        {label}
      </button>
      {!!pack.bonus_coins && !compact && (
        <p className="mt-1.5 text-center text-caption text-accent-lime">+{pack.bonus_coins} монет в подарок</p>
      )}
      {error && <p className="mt-1.5 text-center text-caption text-red-400">{error}</p>}
      {picking &&
        createPortal(
          <ScoutPicker
            pack={pack}
            onCancel={() => setPicking(false)}
            onPick={(focus) => {
              setPicking(false);
              void buy(focus);
            }}
          />,
          document.body,
        )}
    </>
  );
}
