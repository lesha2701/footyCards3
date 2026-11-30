import { useQuery } from "@tanstack/react-query";

import { fetchManagerMuseum } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";

/** «🏛 Музей клуба» in the club's «Стиль» tab: the titles, the legends who
 * ended their careers here and the derby trophies. */
export default function MuseumPanel() {
  const { data } = useQuery({ queryKey: ["manager", "museum"], queryFn: fetchManagerMuseum });
  if (!data) return null;
  const r = data.rules;
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-gradient-to-b from-amber-900/30 to-bg-surface p-4 ring-1 ring-amber-300/20"
      data-testid="museum-panel">
      <div className="flex items-center gap-2">
        <MIcon code="museum" emoji="🏛" className="h-9 w-9" emojiClass="text-2xl" />
        <h2 className="font-display text-base font-bold text-ink-chalk">Музей клуба</h2>
        {data.legend_pct > 0 && <span className="ml-auto rounded-full bg-amber-400/15 px-2 py-0.5 text-micro font-bold text-amber-200">билеты +{data.legend_pct}%</span>}
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-xl bg-black/25 py-1.5"><p className="text-body font-bold text-ink-chalk">🏆 {data.titles}{data.euro_titles > 0 && <span className="text-sky-300"> · 🌍 {data.euro_titles}</span>}</p><p className="text-[10px] text-ink-mist">титулов</p></div>
        <div className="rounded-xl bg-black/25 py-1.5"><p className="text-body font-bold text-ink-chalk">{data.seasons_played}</p><p className="text-[10px] text-ink-mist">сезонов</p></div>
        <div className="rounded-xl bg-black/25 py-1.5"><p className="truncate px-1 text-caption font-bold text-ink-chalk">{data.best_division ?? "—"}</p><p className="text-[10px] text-ink-mist">лучший дивизион</p></div>
      </div>
      {data.legends.length > 0 ? (
        <div className="flex flex-col gap-1" data-testid="museum-legends">
          <p className="text-[10px] font-bold uppercase tracking-wide text-amber-200">Легенды</p>
          {data.legends.map((l) => (
            <p key={l.id} className="flex items-center gap-1.5 text-micro text-ink-chalk">
              <MIcon code="legend" emoji="🌟" className="h-5 w-5" emojiClass="text-sm" />
              <span className="min-w-0 flex-1 truncate">{l.flag} {l.name} · {l.position}</span>
              <span className="text-ink-mist">{l.seasons} сез. · пик {l.peak}{l.goals > 0 && ` · ⚽ ${l.goals}`}</span>
            </p>
          ))}
        </div>
      ) : (
        <p className="text-micro text-ink-mist">
          Выпускник филиала или находка скаута, отыгравший в клубе {r.seasons}+ сезонов до пенсии, становится легендой: +{r.ticket_pct}% к билетам (до +{r.max_pct}%).
        </p>
      )}
      {data.derby_trophies.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {data.derby_trophies.map((t, i) => (
            <span key={i} className="rounded-lg bg-rose-400/15 px-2 py-0.5 text-[10px] font-bold text-rose-200">🔥 {t.streak} над «{t.vs}»</span>
          ))}
        </div>
      )}
    </section>
  );
}
