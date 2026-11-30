import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { buildManagerStadium, fetchManagerStadium, type ManagerStadiumSection } from "@/api/manager";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { hapticNotify } from "@/lib/telegram";

const KEY = ["manager", "stadium"];

function effect(s: { ticket_pct: number; support_pct: number }): string {
  return [s.ticket_pct > 0 && `билеты +${s.ticket_pct}%`, s.support_pct > 0 && `дома +${s.support_pct}% всем линиям`].filter(Boolean).join(" · ");
}

/** «🏟 Стадион по секциям» in «Матчдей»: VIP-ложи, фан-сектор and крыша —
 * paid in the window, built for seasons, then working every home match. */
export default function StadiumPanel({ onError }: { onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchManagerStadium });
  const [ask, setAsk] = useState<ManagerStadiumSection | null>(null);
  const build = useMutation({
    mutationFn: (code: ManagerStadiumSection["code"]) => buildManagerStadium(code),
    onSuccess: (v) => {
      hapticNotify("success");
      queryClient.setQueryData(KEY, v);
      void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true });
    },
    onError,
  });
  if (!data || !data.enabled) return null;
  const now = effect(data.effects);
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3 ring-1 ring-emerald-300/15" data-testid="stadium-panel">
      <div className="flex items-center gap-2">
        <MIcon code="stadium_sections" emoji="🏟" className="h-9 w-9" emojiClass="text-2xl" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Стадион по секциям</h3>
          <p className="text-[10px] leading-tight text-ink-mist">{now ? `Сейчас: ${now}` : "Строй трибуны — они работают каждый домашний матч."}</p>
        </div>
      </div>
      {data.build && (
        <p className="rounded-xl bg-amber-400/10 px-3 py-1.5 text-micro text-amber-200" data-testid="stadium-build">
          🏗 Строится {data.build.emoji} {data.build.name} — откроется через {data.build.seasons_left} сез.
        </p>
      )}
      {data.sections.map((s) => (
        <div key={s.code} className="flex items-center gap-2 rounded-xl bg-bg-raised px-2.5 py-2" data-testid={`stadium-${s.code}`}>
          <span className="text-2xl">{s.emoji}</span>
          <div className="min-w-0 flex-1">
            <p className="text-caption font-bold text-ink-chalk">{s.name}</p>
            <p className="text-[10px] text-ink-mist">{s.about}</p>
            <p className="text-[10px] text-emerald-300">{effect(s)}</p>
          </div>
          {s.built ? (
            <span className="shrink-0 rounded-lg bg-emerald-400/15 px-2 py-1 text-[10px] font-bold text-emerald-300">✓ построено</span>
          ) : (
            <button disabled={build.isPending || !!data.build || !data.window_open || s.cost > data.free_budget}
              onClick={() => setAsk(s)}
              className="shrink-0 rounded-lg bg-emerald-400 px-2 py-1 text-[10px] font-bold leading-tight text-bg-base disabled:opacity-40">
              {eur(s.cost)}<br />{s.seasons} сез.
            </button>
          )}
        </div>
      ))}
      {!data.window_open && <p className="text-[10px] text-ink-mist">Стройку заказывают в трансферное окно.</p>}
      <ConfirmDialog open={!!ask} title={`Строить «${ask?.name ?? ""}»?`}
        description={ask ? `${eur(ask.cost)} из бюджета сейчас, стройка ${ask.seasons} сез. Потом навсегда: ${effect(ask)}.` : ""}
        confirmLabel="Строить" onConfirm={() => { if (ask) build.mutate(ask.code); setAsk(null); }} onCancel={() => setAsk(null)} />
    </section>
  );
}
