import { useState } from "react";

import type { ManagerLicenceRule } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";

/** «Лицензия тренера»: C → B → A → Pro, each lets him coach higher. Earned
 * by seasons coached and reputation — or the next one bought for Stars. */
export default function CoachLicence({ licence, topDivision, rules, paying, onBuy }: {
  licence: string;
  topDivision: number;
  rules: ManagerLicenceRule[];
  paying: boolean;
  onBuy: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const next = rules.findIndex((r) => r.stars);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-bg-raised px-3 py-2" data-testid="coach-licence">
      <button onClick={() => setOpen(!open)} className="flex items-center justify-between gap-2 text-left text-micro">
        <span className="flex items-center gap-1.5 text-ink-mist">
          <MIcon code="coach_licence" emoji="🎫" className="h-7 w-7" emojiClass="text-base" />
          Лицензия <b className="text-ink-chalk">{licence}</b> · до дивизиона {topDivision}
        </span>
        <span className="flex items-center gap-1">
          {rules.map((r) => (
            <span key={r.code} className={`rounded px-1.5 font-bold ${r.have ? "bg-amber-300 text-bg-base" : "bg-white/10 text-ink-mist"}`}>{r.code}</span>
          ))}
          <span className={`text-ink-mist transition ${open ? "rotate-90" : ""}`}>›</span>
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-1" data-testid="licence-rules">
          {rules.map((r) => (
            <p key={r.code} className={`flex justify-between text-[10px] ${r.have ? "text-ink-chalk" : "text-ink-mist"}`}>
              <span><b>{r.code}</b> · до Д{r.top_division}</span>
              <span>{r.seasons === 0 && r.reputation === 0 ? "с начала карьеры" : `${r.seasons} сез. и репутация ${r.reputation}`}{r.have ? " ✓" : ""}</span>
            </p>
          ))}
          <p className="text-[10px] italic text-ink-mist">Репутация растёт за места в таблице, повышение и титулы.</p>
        </div>
      )}
      {next >= 0 && (
        <button disabled={paying} onClick={() => onBuy(`coach_licence:${next}`)} data-testid="licence-buy"
          className="rounded-lg bg-amber-300 py-1.5 text-xs font-bold text-bg-base disabled:opacity-50">
          {paying ? "Оплата…" : `Купить лицензию ${rules[next].code} · ⭐ ${rules[next].stars} — до Д${rules[next].top_division}`}
        </button>
      )}
    </div>
  );
}
