import { useState } from "react";

import {
  fireManagerScoutNet,
  hireManagerScoutNet,
  signManagerScoutNet,
  type ManagerScoutNetLine,
  type ManagerScoutView,
} from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";

const LINE: Record<ManagerScoutNetLine, string> = { any: "любая линия", GK: "вратари", DEF: "защита", MID: "полузащита", FWD: "атака" };
const stars = (n: number) => "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n));

/** «🕸 Сеть скаутов» in the scout panel: regional scouts on a retainer,
 * paid at every season start; each sends one dossier a season. */
export default function ScoutNetwork({ view, busy, run }: {
  view: ManagerScoutView; busy: boolean; run: (f: () => Promise<ManagerScoutView>) => void;
}) {
  const net = view.net;
  const taken = new Set(net.seats.map((s) => s.region));
  const free = view.regions.filter((r) => !taken.has(r.code));
  const [region, setRegion] = useState<string>("");
  const [country, setCountry] = useState<string>("");
  const [line, setLine] = useState<ManagerScoutNetLine>("any");
  const r = free.find((x) => x.code === region);
  const full = net.seats.length >= net.max;
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3 ring-1 ring-sky-300/15" data-testid="scout-network">
      <div className="flex items-center gap-2">
        <MIcon code="scout_network" emoji="🕸" className="h-8 w-8" emojiClass="text-xl" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Сеть скаутов · {net.seats.length}/{net.max}</h3>
          <p className="text-[10px] leading-tight text-ink-mist">
            Оклад {eur(net.retainer)} за сезон каждому ({net.pct}% бюджета дивизиона) — на старте сезона каждый присылает досье.
          </p>
        </div>
      </div>

      {net.seats.map((s) => (
        <div key={s.region} className="flex items-center gap-2 rounded-xl bg-bg-raised px-2.5 py-1.5" data-testid="scout-net-seat">
          <span className="text-lg">{s.flag}</span>
          <p className="min-w-0 flex-1 truncate text-micro text-ink-chalk">{s.country} <span className="text-ink-mist">· {s.region_name} · {LINE[s.line]}</span></p>
          <button disabled={busy} onClick={() => run(() => fireManagerScoutNet(s.region))}
            className="text-[10px] text-ink-mist underline disabled:opacity-40">отпустить</button>
        </div>
      ))}

      {net.inbox.length > 0 && (
        <div className="flex flex-col gap-1" data-testid="scout-net-inbox">
          <p className="text-[10px] font-bold uppercase tracking-wide text-sky-200">Досье сезона</p>
          {net.inbox.map((d, i) => (
            <div key={`${d.region}-${d.name}`} className="flex items-center gap-2 rounded-xl bg-bg-raised px-2.5 py-1.5">
              <span className="text-lg">{d.flag}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-micro font-bold text-ink-chalk">{d.name} · {d.position} · {d.age} лет</p>
                <p className="text-[10px] text-ink-mist">
                  рейтинг {d.lo}–{d.hi} · <span className="text-amber-300">{stars(d.stars)}</span> · {d.trait.emoji} {d.trait.name}
                </p>
              </div>
              <button disabled={busy || view.slots_used >= view.slots} onClick={() => run(() => signManagerScoutNet(i))}
                className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 text-micro font-bold text-bg-base disabled:opacity-40">Взять</button>
            </div>
          ))}
        </div>
      )}

      {!full && free.length > 0 && (
        <div className="flex flex-col gap-1.5" data-testid="scout-net-hire">
          <div className="flex flex-wrap gap-1">
            {free.map((x) => (
              <button key={x.code} onClick={() => { setRegion(x.code); setCountry(""); }}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold ${region === x.code ? "bg-sky-400 text-bg-base" : "bg-bg-raised text-ink-mist"}`}>
                {x.emoji} {x.name}
              </button>
            ))}
          </div>
          {r && (
            <div className="flex flex-wrap gap-1">
              {r.countries.map((c) => (
                <button key={c.name} onClick={() => setCountry(c.name)}
                  className={`rounded-lg px-2 py-1 text-[10px] ${country === c.name ? "bg-sky-400/30 text-ink-chalk ring-1 ring-sky-300" : "bg-bg-raised text-ink-mist"}`}>
                  {c.flag} {c.name}
                </button>
              ))}
            </div>
          )}
          {country && (
            <div className="flex flex-wrap items-center gap-1">
              {(Object.keys(LINE) as ManagerScoutNetLine[]).map((l) => (
                <button key={l} onClick={() => setLine(l)}
                  className={`rounded-lg px-2 py-1 text-[10px] ${line === l ? "bg-sky-400/30 text-ink-chalk ring-1 ring-sky-300" : "bg-bg-raised text-ink-mist"}`}>
                  {LINE[l]}
                </button>
              ))}
              <button disabled={busy} onClick={() => run(() => hireManagerScoutNet(region, country, line))} data-testid="scout-net-hire-btn"
                className="ml-auto rounded-lg bg-sky-400 px-3 py-1 text-micro font-bold text-bg-base disabled:opacity-40">Нанять</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
