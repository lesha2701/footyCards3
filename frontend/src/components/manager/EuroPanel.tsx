import { useQuery } from "@tanstack/react-query";

import { fetchManagerEuro, type ManagerEuroMatch } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";

const ROUND = ["1-й тур группы", "2-й тур группы", "3-й тур группы", "Полуфиналы", "Финал"];

function when(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU", { weekday: "short", hour: "2-digit", minute: "2-digit" });
}

function Score({ m }: { m: ManagerEuroMatch }) {
  return (
    <p className={`flex items-center gap-1.5 text-micro ${m.mine ? "font-bold text-ink-chalk" : "text-ink-mist"}`}>
      <span className="min-w-0 flex-1 truncate text-right">{m.a}</span>
      <b className="w-12 shrink-0 text-center text-sky-200">
        {m.hs != null ? `${m.hs}:${m.as}` : "—"}{m.pens && <span className="text-[9px]"> ({m.pens[0]}:{m.pens[1]})</span>}
      </b>
      <span className="min-w-0 flex-1 truncate">{m.b}</span>
    </p>
  );
}

/** «🌍 Еврокубок» in the league tab: the strongest clubs of the season across
 * the divisions — two groups of four, the semi-finals and the final. */
export default function EuroPanel() {
  const { data } = useQuery({ queryKey: ["manager", "euro"], queryFn: fetchManagerEuro });
  if (!data || !data.enabled) return null;
  const e = data.euro;
  const results = e?.results ?? [];
  const ko = results.slice(3);
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-gradient-to-br from-sky-900/40 via-bg-surface to-bg-surface p-4 ring-1 ring-sky-300/20"
      data-testid="euro-panel">
      <div className="flex items-center gap-2">
        <MIcon code="eurocup" emoji="🌍" className="h-9 w-9" emojiClass="text-2xl" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold text-ink-chalk">Еврокубок</h2>
          <p className="text-micro text-ink-mist">{data.clubs} сильнейших клубов сезона из всех дивизионов</p>
        </div>
        {data.titles > 0 && <span className="rounded-full bg-sky-400/15 px-2 py-0.5 text-micro font-bold text-sky-200">🏆 {data.titles}</span>}
      </div>

      {!e ? (
        <p className="text-micro text-ink-mist">Еврокубок разыграют, когда в сезоне сыграют хотя бы {data.clubs} клубов.</p>
      ) : (
        <>
          {e.winner && <p className="rounded-xl bg-amber-400/15 px-3 py-1.5 text-caption font-bold text-amber-200" data-testid="euro-winner">🏆 Победитель: «{e.winner}»</p>}
          {!e.in && e.status === "active" && <p className="text-micro text-ink-mist">Твой клуб в этот раз не попал — поднимайся в дивизионах и усиливай состав.</p>}
          {e.next.length > 0 && e.next_at && (
            <div className="rounded-xl bg-black/25 px-3 py-1.5" data-testid="euro-next">
              <p className="text-[10px] font-bold uppercase tracking-wide text-sky-200">{ROUND[e.played] ?? "Матч"} · {when(e.next_at)}</p>
              {e.next.map((m, i) => <Score key={i} m={m} />)}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            {e.groups.map((g) => (
              <div key={g.name} className="rounded-xl bg-black/25 p-2" data-testid="euro-group">
                <p className="mb-0.5 text-[10px] font-bold uppercase text-sky-200">Группа {g.name}</p>
                {g.table.map((t, i) => (
                  <p key={t.club_id} className={`flex gap-1 text-[10px] ${t.mine ? "font-bold text-ink-chalk" : "text-ink-mist"} ${i < 2 ? "" : "opacity-70"}`}>
                    <span className="w-3">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    <b className="text-ink-chalk">{t.pts}</b>
                  </p>
                ))}
              </div>
            ))}
          </div>
          {ko.map((round, r) => (
            <div key={r} className="flex flex-col gap-0.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-ink-mist">{ROUND[3 + r]}</p>
              {round.map((m, i) => <Score key={i} m={m} />)}
            </div>
          ))}
        </>
      )}

      {data.prizes.length > 0 && (
        <p className="text-[10px] leading-tight text-ink-mist">
          Призовые: {data.prizes.map((p) => `${p.stage} ${eur(p.amount)}`).join(" · ")}
        </p>
      )}
      {data.history.length > 0 && (
        <p className="text-[10px] text-ink-mist">Прошлые победители: {data.history.map((h) => `«${h.winner}»`).join(", ")}</p>
      )}
    </section>
  );
}
