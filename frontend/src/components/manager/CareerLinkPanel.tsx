import { useState } from "react";

import type { ManagerCareerLink } from "@/api/manager";

const OUTCOME = { W: "bg-accent-lime text-bg-base", D: "bg-white/20 text-ink-chalk", L: "bg-red-400/80 text-bg-base" } as const;
const KIND: Record<string, string> = {
  npc: "трансфер", alum: "выпускник", academy: "Академия", own: "Мой игрок", live: "контракт", kid: "юниор",
  prospect: "воспитанник", graduate: "выпускник",
};

/** «Карьера тренера» for the president: his coach plays the club in his
 * career league — no match to watch here, only the table, the results, the
 * form and who plays well (for judging the coach and the transfers). */
export default function CareerLinkPanel({ career, compact = false }: { career: ManagerCareerLink; compact?: boolean }) {
  const [full, setFull] = useState(false);
  const me = career.table.find((r) => r.mine);
  const pts = career.results.reduce((s, r) => s + (r.outcome === "W" ? 3 : r.outcome === "D" ? 1 : 0), 0);
  const form = career.form.slice(-5);
  const header = (
    <div className="flex items-center gap-2">
      <span className="text-2xl">🧢</span>
      <span className="min-w-0 flex-1">
        <span className="block text-micro font-bold uppercase tracking-[0.16em] text-sky-200">Сезон в «Карьере тренера»</span>
        <span className="block text-[11px] text-ink-mist">
          {career.status === "finished" ? "Сезон сыгран" : `Сыграно ${career.played} из ${career.rounds} туров`}
          {me ? ` · ${me.place} место из ${career.table.length}` : ""} · {pts} очк.
        </span>
      </span>
      <span className="flex shrink-0 gap-0.5">
        {form.map((f, i) => <span key={i} className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-black ${OUTCOME[f]}`}>{f === "W" ? "В" : f === "D" ? "Н" : "П"}</span>)}
      </span>
    </div>
  );
  if (compact) {
    const last = career.results[0];
    return (
      <div className="flex flex-col gap-1.5 rounded-2xl bg-bg-base/50 p-3" data-testid="matchday-career">
        {header}
        <p className="text-[11px] text-ink-mist">
          {last ? <>Последний: {last.home ? "дома" : "в гостях"} с «{last.opponent}» <b className="text-ink-chalk">{last.own}:{last.opp}</b></> : "Матчи играет тренер — итоги появятся здесь после первого тура"}
        </p>
      </div>
    );
  }
  const rows = full ? career.table : career.table.filter((r, i) => r.mine || i < 3 || i === career.table.length - 1);
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-bg-surface p-4 ring-1 ring-sky-300/25" data-testid="career-link">
      {header}
      <p className="text-caption text-ink-mist">Матчи ведёт тренер в своей карьере, ты видишь итоги: место в его лиге определит твоё место в дивизионе, деньги за матчи и призы идут в бюджет.</p>
      <table className="w-full text-xs">
        <thead><tr className="text-micro text-ink-mist"><th className="w-6 text-left">#</th><th className="text-left">Клуб</th><th>И</th><th>Р</th><th>О</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.place} className={r.mine ? "font-bold text-accent-lime" : "text-ink-chalk"}>
              <td>{r.place}</td><td className="max-w-0 truncate">{r.name}</td>
              <td className="text-center">{r.played}</td><td className="text-center">{r.gf - r.ga}</td><td className="text-center">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {career.table.length > rows.length || full ? (
        <button onClick={() => setFull(!full)} className="self-start text-micro text-ink-mist underline">{full ? "Свернуть" : `Вся таблица · ${career.table.length}`}</button>
      ) : null}
      {career.results.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-micro font-bold uppercase tracking-wider text-ink-mist">Результаты</p>
          {career.results.slice(0, full ? undefined : 5).map((r) => (
            <div key={r.round} className="flex items-center gap-2 text-xs">
              <span className="w-8 text-micro text-ink-mist">{r.round} т.</span>
              <span className="min-w-0 flex-1 truncate text-ink-chalk">{r.home ? "🏠" : "✈️"} {r.opponent}</span>
              <span className={`rounded px-1.5 font-bold ${OUTCOME[r.outcome]}`}>{r.own}:{r.opp}</span>
            </div>
          ))}
        </div>
      )}
      {career.players.length > 0 && (
        <div className="flex flex-col gap-1" data-testid="career-link-players">
          <p className="text-micro font-bold uppercase tracking-wider text-ink-mist">Кто тащит · для оценки трансферов</p>
          {career.players.map((p, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-ink-chalk">{p.name}{p.kind && <span className="ml-1 text-micro text-ink-mist">· {KIND[p.kind] ?? p.kind}</span>}</span>
              <span className="w-12 text-right text-ink-mist">{p.matches} м</span>
              <span className="w-14 text-right text-ink-chalk">⚽{p.goals} 🅰️{p.assists}</span>
              <span className="w-8 text-right font-bold text-accent-cyan">{p.rating ?? "—"}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
