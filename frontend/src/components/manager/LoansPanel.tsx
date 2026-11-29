import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { answerManagerLoan, fetchManagerLoans, offerManagerLoan, type ManagerLoansView } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { hapticNotify } from "@/lib/telegram";

const KEY = ["manager", "loans"];
const stars = (n: number) => "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n));

/** «🔄 Аренда молодых» in «Трансферы» → «Сделки»: a young alumnus goes for
 * a season to a president's club the owner knows and comes back better;
 * the offers of other presidents to accept or decline. */
export default function LoansPanel({ onError }: { onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchManagerLoans });
  const [pick, setPick] = useState<Record<number, number>>({});
  const act = useMutation({
    mutationFn: (run: () => Promise<ManagerLoansView>) => run(),
    onSuccess: (v) => {
      hapticNotify("success");
      queryClient.setQueryData(KEY, v);
      void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true });
      void queryClient.invalidateQueries({ queryKey: ["manager", "moves"] });
    },
    onError,
  });
  if (!data || !data.enabled) return null;
  if (!data.young.length && !data.offers.length && !data.out.length && !data.in.length) return null;
  const busy = act.isPending || !data.window_open;
  const r = data.rules;
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3 ring-1 ring-teal-300/15" data-testid="loans-panel">
      <div className="flex items-center gap-2">
        <MIcon code="loan" emoji="🔄" className="h-8 w-8" emojiClass="text-xl" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Аренда молодых</h3>
          <p className="text-[10px] leading-tight text-ink-mist">
            Выпускник до {r.max_age} лет уходит на сезон в знакомый клуб и возвращается с практикой: пик +{r.peak_bonus}, пока растёт. Место за ним сохраняется.
          </p>
        </div>
      </div>
      {!data.window_open && <p className="text-[10px] text-amber-300">Аренда — только в трансферное окно.</p>}

      {data.offers.map((o) => (
        <div key={o.id} className="flex items-center gap-2 rounded-xl bg-teal-400/10 px-2.5 py-1.5" data-testid="loan-offer">
          <span className="text-lg">{o.flag}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-micro font-bold text-ink-chalk">{o.name} · {o.position} · {o.age} лет · {o.rating}</p>
            <p className="text-[10px] text-ink-mist">от «{o.from_name}» · <span className="text-amber-300">{stars(o.stars)}</span> · платишь только зарплату</p>
          </div>
          <button disabled={busy} onClick={() => act.mutate(() => answerManagerLoan(o.id, true))}
            className="rounded-lg bg-teal-400 px-2 py-1 text-micro font-bold text-bg-base disabled:opacity-40">Взять</button>
          <button disabled={act.isPending} onClick={() => act.mutate(() => answerManagerLoan(o.id, false))}
            className="text-[10px] text-ink-mist underline disabled:opacity-40">нет</button>
        </div>
      ))}

      {[...data.out.map((x) => ({ ...x, text: `в аренде в «${x.to_name}»` })), ...data.in.map((x) => ({ ...x, text: `в аренде из «${x.from_name}»` }))].map((x) => (
        <p key={x.id} className="rounded-xl bg-bg-raised px-2.5 py-1.5 text-micro text-ink-chalk" data-testid="loan-row">
          🔄 {x.name} · {x.position} <span className="text-ink-mist">— {x.text} до конца сезона</span>
        </p>
      ))}

      {data.young.length > 0 && data.targets.length > 0 && data.young.map((a) => (
        <div key={a.id} className="flex flex-col gap-1 rounded-xl bg-bg-raised px-2.5 py-1.5" data-testid="loan-young">
          <p className="truncate text-micro font-bold text-ink-chalk">{a.flag} {a.name} · {a.position} · {a.age} лет · {a.rating}</p>
          <div className="flex items-center gap-1">
            <select value={pick[a.id] ?? ""} onChange={(e) => setPick({ ...pick, [a.id]: Number(e.target.value) })}
              aria-label={`Клуб для ${a.name}`}
              className="min-w-0 flex-1 rounded-lg bg-bg-surface px-2 py-1 text-[11px] text-ink-chalk">
              <option value="">клуб…</option>
              {data.targets.map((t) => <option key={t.club_id} value={t.club_id}>{t.name} · див. {t.division}</option>)}
            </select>
            <button disabled={busy || !pick[a.id]} onClick={() => act.mutate(() => offerManagerLoan(a.id, pick[a.id]))}
              className="shrink-0 rounded-lg bg-teal-400 px-2.5 py-1 text-micro font-bold text-bg-base disabled:opacity-40">Предложить</button>
          </div>
        </div>
      ))}
      {data.young.length > 0 && data.targets.length === 0 && (
        <p className="text-[10px] text-ink-mist">Сыграй с клубами других президентов — им можно будет отдать игрока в аренду.</p>
      )}
    </section>
  );
}
