import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { fetchManagerDepth, type ManagerDepthPlayer } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";

const STATUS: Record<ManagerDepthPlayer["status"], { label: string; cls: string }> = {
  xi: { label: "старт", cls: "bg-emerald-400/20 text-emerald-200" },
  bench: { label: "запас", cls: "bg-sky-400/15 text-sky-200" },
  out: { label: "вне заявки", cls: "bg-white/10 text-ink-mist" },
};
const KIND_CLS: Record<string, string> = {
  own: "text-amber-300", academy: "text-violet-300", prospect: "text-lime-300", graduate: "text-lime-300",
  live: "text-sky-300", npc_buy: "text-emerald-300", npc_loan: "text-orange-300", alum: "text-teal-300", kid: "text-ink-mist",
};

/** «Глубина состава»: every line with who starts, who is on the bench and
 * who is out, each player's deal (kind, wage, seasons left, value), and the
 * wage bill / owned vs loaned value. */
export default function SquadDepth() {
  const { data } = useQuery({ queryKey: ["manager", "depth"], queryFn: fetchManagerDepth });
  const [open, setOpen] = useState<string | null>("GK");
  if (!data) return null;
  const t = data.totals;
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3" data-testid="squad-depth">
      <div className="flex items-center gap-2">
        <MIcon code="squad_depth" emoji="📊" className="h-8 w-8" emojiClass="text-2xl" />
        <span className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Глубина состава · {data.formation}</h3>
          <p className="text-[10px] leading-tight text-ink-mist">Схему выбирает {data.coach}. Игроков {t.count}/{t.squad_max}{t.loans ? `, в аренде ${t.loans}` : ""}.</p>
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center" data-testid="depth-totals">
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-ink-chalk">{eur(t.wages)}</b><span className="text-[10px] text-ink-mist">зарплаты/сезон{t.coins ? ` + ${t.coins} мон.` : ""}</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-emerald-300">{eur(t.owned_value)}</b><span className="text-[10px] text-ink-mist">свои игроки</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-orange-300">{eur(t.loaned_value)}</b><span className="text-[10px] text-ink-mist">арендованные</span></span>
      </div>
      {data.lines.map((l) => {
        const ps = data.players.filter((p) => p.line === l.line);
        const on = open === l.line;
        return (
          <div key={l.line} className="rounded-xl bg-bg-raised" data-testid={`depth-${l.line}`}>
            <button onClick={() => setOpen(on ? null : l.line)} className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
              <span className="w-9 shrink-0 font-mono text-micro font-bold text-ink-mist">{l.line}</span>
              <span className="min-w-0 flex-1 text-caption font-bold text-ink-chalk">{l.name}</span>
              <span className={`text-[10px] font-bold ${l.thin ? "text-amber-300" : "text-emerald-300"}`}>{l.count} / нужно {l.need}{l.thin ? " · мало" : ""}</span>
              <span className="w-8 text-right text-[10px] text-ink-mist">~{l.avg}</span>
              <span className="text-ink-mist">{on ? "▾" : "▸"}</span>
            </button>
            {on && (
              <div className="flex flex-col gap-1 px-2 pb-2">
                {ps.map((p) => (
                  <div key={p.key} className="flex items-center gap-2 rounded-lg bg-bg-surface px-2 py-1.5">
                    <b className="w-6 shrink-0 text-center text-xs text-ink-chalk">{p.rating}</b>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-micro text-ink-chalk">
                        <span className="truncate font-semibold">{p.flag ? `${p.flag} ` : ""}{p.name}</span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-mist">{p.position}</span>
                        {p.role === 2 && <span className="shrink-0 rounded bg-amber-400/20 px-1 text-[9px] text-amber-200">обещана основа</span>}
                      </span>
                      <span className="block text-[10px] text-ink-mist">
                        <span className={KIND_CLS[p.kind] ?? ""}>{p.label}{p.auto ? " (авто)" : ""}</span>
                        {p.wage > 0 && ` · ${eur(p.wage)}/с`}{p.coins > 0 && ` (${p.coins} мон.)`}
                        {p.seasons_left != null && ` · ${p.seasons_left <= 0 ? "последний сезон" : `ещё ${p.seasons_left} сез.`}`}
                        {p.age ? ` · ${p.age} лет` : ""}
                        {p.value > 0 && ` · ${eur(p.value)}`}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
                  </div>
                ))}
                {ps.length === 0 && <p className="px-1 text-[10px] text-amber-300">Никого — играет дубль. Возьми игрока в «Трансферах».</p>}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
