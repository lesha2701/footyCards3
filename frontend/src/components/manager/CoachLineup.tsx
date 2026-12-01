import { useState } from "react";

import type { ManagerSquadPlayer } from "@/api/manager";
import ManagerPitch from "@/components/manager/ManagerPitch";
import { lineOf } from "@/lib/careerSubs";

/** The starting XI with one starter swapped for a bench player — the keys a
 * user-coach sends as `lineup` (a kid filler has none: his slot just opens). */
export function swapLineup(xi: ManagerSquadPlayer[], out: number, inKey: string): string[] {
  return xi.map((p, i) => (i === out ? inKey : p.kind === "kid" ? undefined : p.key)).filter((k): k is string => !!k);
}

/** «Состав на матч»: a user-coach picks the starters of the club he coaches —
 * tap a starter, then the one from the bench who replaces him. The choice
 * stays till he changes it; a chosen one hurt or sold is replaced by rating. */
export default function CoachLineup({ xi, bench, formation, chosen, busy, onSave }: {
  xi: ManagerSquadPlayer[];
  bench: ManagerSquadPlayer[];
  formation: string;
  chosen: boolean;
  busy: boolean;
  onSave: (lineup: string[]) => void;
}) {
  const [out, setOut] = useState<number | null>(null);
  const line = out !== null ? lineOf(xi[out]?.position ?? null) : null;
  const options = out === null ? [] : [...bench].filter((p) => p.key)
    .sort((a, b) => Number(lineOf(b.position) === line) - Number(lineOf(a.position) === line) || b.rating - a.rating);
  return (
    <div className="flex flex-col gap-2" data-testid="coach-lineup">
      <div className="flex items-center justify-between">
        <p className="text-micro font-bold text-ink-chalk">📋 Состав на матч {chosen ? "· твой выбор" : "· по рейтингу"}</p>
        {chosen && (
          <button disabled={busy} onClick={() => { setOut(null); onSave([]); }} data-testid="lineup-reset"
            className="text-[10px] text-ink-mist underline disabled:opacity-40">сбросить</button>
        )}
      </div>
      <ManagerPitch xi={xi} formation={formation} />
      <div className="grid grid-cols-2 gap-1">
        {xi.map((p, i) => (
          <button key={`${p.slot}-${p.key ?? i}`} disabled={busy} onClick={() => setOut(out === i ? null : i)} data-testid={`lineup-xi-${i}`}
            className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 text-left text-[10px] ${out === i ? "bg-sky-400/25 ring-1 ring-sky-300" : "bg-bg-surface"}`}>
            <span className="min-w-0 truncate text-ink-chalk"><b className="text-ink-mist">{p.slot}</b> {p.name}</span>
            <span className="shrink-0 font-bold text-ink-mist">{p.rating}</span>
          </button>
        ))}
      </div>
      {out !== null && (
        <div className="flex flex-col gap-1 rounded-lg bg-bg-surface p-2" data-testid="lineup-bench">
          <p className="text-[10px] text-ink-mist">Кто выйдет вместо «{xi[out]?.name}»?</p>
          {options.length === 0 && <p className="text-[10px] text-ink-mist">На скамейке никого нет</p>}
          {options.map((p) => (
            <button key={p.key} disabled={busy} data-testid={`lineup-in-${p.key}`}
              onClick={() => { onSave(swapLineup(xi, out, p.key!)); setOut(null); }}
              className="flex items-center justify-between rounded-md bg-bg-raised px-2 py-1 text-left text-[10px]">
              <span className="truncate text-ink-chalk">{p.position} · {p.name}{lineOf(p.position) !== line ? " · другая линия" : ""}</span>
              <span className="font-bold text-ink-mist">{p.rating}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
