import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchManagerFreeAgents, signManagerFreeAgent, type ManagerLine } from "@/api/manager";
import { eur } from "@/lib/managerMoney";
import { hapticNotify } from "@/lib/telegram";

const KEY = ["manager", "free-agents"];
const LINES: ManagerLine[] = ["GK", "DEF", "MID", "FWD"];
const SHORT: Record<ManagerLine, string> = { GK: "🧤 ВРТ", DEF: "🛡 ЗАЩ", MID: "⚙️ ПЗ", FWD: "⚡ НАП" };

/** «🆓 Свободные агенты»: the club's own seeded list of veterans for the
 * season — a bit under the division, above the academy kids, cheap; nobody
 * else can take them, so a newcomer always finds someone for a gap. */
export default function FreeAgentsPanel({ onError }: { onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchManagerFreeAgents });
  const [line, setLine] = useState<ManagerLine>("GK");
  const sign = useMutation({
    mutationFn: signManagerFreeAgent,
    onSuccess: (v) => {
      hapticNotify("success");
      queryClient.setQueryData(KEY, v);
      void queryClient.invalidateQueries({ queryKey: ["manager"] });
    },
    onError,
  });
  if (!data || !data.enabled) return null;
  const list = data.agents.filter((a) => a.line === line);
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3 ring-1 ring-sky-300/15" data-testid="free-agents">
      <div>
        <h3 className="font-display text-body font-bold text-ink-chalk">🆓 Свободные агенты</h3>
        <p className="text-[10px] leading-tight text-ink-mist">
          Ветераны без клуба — только для тебя на этот сезон. Слабее уровня дивизиона ({data.division_rating}), но сильнее
          мальчишек из академии ({data.kid_rating}). Закроют дыру, пока нет денег на звёзд. Продать нельзя — только отпустить.
        </p>
      </div>
      {!data.window_open && <p className="text-[10px] text-amber-300">Подписать — только в трансферное окно.</p>}
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-bg-raised p-1">
        {LINES.map((l) => (
          <button key={l} onClick={() => setLine(l)} data-testid={`free-line-${l}`}
            className={`rounded-lg py-1.5 text-[11px] font-semibold ${line === l ? "bg-floodlight text-bg-base" : "text-ink-mist"}`}>{SHORT[l]}</button>
        ))}
      </div>
      {list.map((a) => (
        <div key={a.index} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 ${a.signed ? "bg-emerald-400/10" : "bg-bg-raised"}`} data-testid="free-agent">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-base font-display text-sm font-bold text-ink-chalk">{a.rating}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-micro font-bold text-ink-chalk">{a.flag} {a.name} · {a.position}</p>
            <p className="text-[10px] text-ink-mist">{a.age} лет · контракт {a.seasons} сез. · {eur(a.fee)} + зп {eur(a.wage)}</p>
          </div>
          {a.signed ? (
            <span className="text-micro font-bold text-emerald-300">✓ в клубе</span>
          ) : (
            <button disabled={!data.window_open || sign.isPending} onClick={() => sign.mutate(a.index)} data-testid="free-agent-sign"
              className="rounded-lg bg-sky-400 px-2.5 py-1 text-micro font-bold text-bg-base disabled:opacity-40">Подписать</button>
          )}
        </div>
      ))}
    </section>
  );
}
