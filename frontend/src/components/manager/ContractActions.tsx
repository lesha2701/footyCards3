import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  endManagerContract,
  fetchManagerLoans,
  offerManagerLoan,
  releaseManagerAlumnus,
  releaseManagerNpc,
  sellManagerAlumnus,
  type ManagerClub,
  type ManagerDepthPlayer,
  type ManagerView,
} from "@/api/manager";
import { ExtendNpcForm, RenewContractForm } from "@/components/manager/RenewForms";
import { eur } from "@/lib/managerMoney";
import { hapticNotify } from "@/lib/telegram";

export type Ask = (q: { title: string; text: string; run: () => void }) => void;

const btn = "rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition active:scale-95 disabled:opacity-40";

/** The buttons of one contract row in «Состав» → «Контракты»: renew, sell,
 * loan out, release — whatever this kind of deal allows. */
export default function ContractActions({ p, view, club, onView, onError, ask }: {
  p: ManagerDepthPlayer; view: ManagerView; club: ManagerClub;
  onView: (v: ManagerView) => void; onError: (e: unknown) => void; ask: Ask;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<"renew" | "loan" | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["manager"] });
  };
  const done = (v: ManagerView) => { hapticNotify("success"); onView(v); setForm(null); refresh(); };
  const live = useMutation({ mutationFn: endManagerContract, onSuccess: done, onError });
  const npc = useMutation({ mutationFn: releaseManagerNpc, onSuccess: done, onError });
  const alum = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => { hapticNotify("success"); setForm(null); refresh(); },
    onError,
  });
  const locked = club.trade_locked;
  const note = (text: string) => <p className="text-[10px] text-ink-mist">{text}</p>;

  if (p.kind === "kid") return null;
  if (p.kind === "own") return note("Твой «Мой игрок» — без контракта и всегда в старте.");
  if (p.kind === "academy") return note("Игрок «Академии» — всегда в старте. Сменить его можно ниже, в «Игроки академии».");
  if (p.kind === "prospect" || p.kind === "graduate") return note("Твой воспитанник — без контракта.");
  if (locked) return note("Идёт сезон — продлить, продать или отдать в аренду можно в предсезонку.");

  if (p.kind === "live") {
    const c = club.contracts.find((x) => x.id === p.ref);
    if (!c) return null;
    const pending = club.offers_sent.some((o) => o.kind === "renew" && o.user_id === c.user_id && (o.subject ?? "player") === (c.subject ?? "player"));
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1.5">
          {c.status === "active" && c.kind !== "loan" && (pending
            ? <span className="text-[10px] text-ink-mist">✉️ Новый контракт предложен — ждём ответа</span>
            : <button onClick={() => setForm(form === "renew" ? null : "renew")} className={`${btn} bg-floodlight text-bg-base`} data-testid="contract-renew">
                ✍️ {c.seasons_left <= 0 ? "Продлить" : "Новый контракт"}
              </button>)}
          {c.status === "active" && (
            <button disabled={live.isPending} className={`${btn} bg-bg-surface text-ink-mist`}
              onClick={() => ask({ title: `Отпустить ${c.player_name}?`, text: "Контракт будет расторгнут, игрок станет свободным.", run: () => live.mutate(c.id) })}>
              Отпустить
            </button>
          )}
        </div>
        {c.kind !== "loan" && note("Продать или отдать в аренду игрока пользователя можно только по запросу другого клуба — он придёт в «Запросы на твоих игроков».")}
        {form === "renew" && <RenewContractForm contract={c} view={view} club={club} onDone={done} onError={onError} />}
      </div>
    );
  }

  if (p.kind === "npc_buy" || p.kind === "npc_loan") {
    const n = club.npcs.find((x) => x.id === p.ref);
    if (!n) return null;
    const ends = n.seasons_left <= 0;
    const canExtend = n.kind === "loan" ? ends : n.seasons_left < 3;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1.5">
          {canExtend && (
            <button onClick={() => setForm(form === "renew" ? null : "renew")} className={`${btn} bg-floodlight text-bg-base`} data-testid="contract-renew">
              ✍️ Продлить
            </button>
          )}
          <button disabled={npc.isPending} data-testid="contract-sell"
            className={`${btn} ${n.kind === "buy" ? "bg-emerald-400 text-bg-base" : "bg-bg-surface text-ink-chalk"}`}
            onClick={() => ask({
              title: n.kind === "buy" ? `Продать ${n.name}?` : `Вернуть ${n.name} из аренды?`,
              text: n.kind === "buy" ? `В бюджет вернётся ${eur(n.sell_back)}.` : "Деньги за аренду не возвращаются.",
              run: () => npc.mutate(n.id),
            })}>
            {n.kind === "buy" ? `💰 Продать · ${eur(n.sell_back)}` : "↩️ Вернуть из аренды"}
          </button>
        </div>
        {form === "renew" && <ExtendNpcForm npc={n} club={club} onDone={done} onError={onError} />}
      </div>
    );
  }

  if (p.kind === "alum" && p.ref) {
    const id = p.ref;
    const free = p.source === "free";
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-1.5">
          {!free && p.sell_back != null && (
            <button disabled={alum.isPending} data-testid="contract-sell" className={`${btn} bg-emerald-400 text-bg-base`}
              onClick={() => ask({ title: `Продать ${p.name}?`, text: `Рынок заплатит ${eur(p.sell_back!)}. Рынку — один свой игрок за сезон.`,
                run: () => alum.mutate(() => sellManagerAlumnus(id)) })}>
              💰 Продать · {eur(p.sell_back)}
            </button>
          )}
          {p.loanable && (
            <button onClick={() => setForm(form === "loan" ? null : "loan")} className={`${btn} bg-teal-400 text-bg-base`} data-testid="contract-loan">
              🔄 В аренду
            </button>
          )}
          <button disabled={alum.isPending} className={`${btn} bg-bg-surface text-ink-mist`}
            onClick={() => ask({ title: `Отпустить ${p.name}?`, text: "Он уйдёт бесплатно, место освободится.", run: () => alum.mutate(() => releaseManagerAlumnus(id)) })}>
            Отпустить
          </button>
        </div>
        {free && note("Свободного агента не продать — только отпустить.")}
        {form === "loan" && <LoanOut id={id} busy={alum.isPending} onSend={(club) => alum.mutate(() => offerManagerLoan(id, club))} />}
      </div>
    );
  }
  return null;
}

/** «Аренда молодых» right in the row: pick a club the owner knows. */
function LoanOut({ id, busy, onSend }: { id: number; busy: boolean; onSend: (clubId: number) => void }) {
  const { data } = useQuery({ queryKey: ["manager", "loans"], queryFn: fetchManagerLoans });
  const [to, setTo] = useState<number | null>(null);
  if (!data) return null;
  if (!data.window_open) return <p className="text-[10px] text-amber-300">Аренда — только в трансферное окно.</p>;
  if (data.out.some((x) => x.id === id)) return <p className="text-[10px] text-ink-mist">Уже предложен в аренду.</p>;
  if (!data.targets.length) return <p className="text-[10px] text-ink-mist">Пока некому: сыграй с клубами других президентов — они станут знакомыми.</p>;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-teal-400/10 p-2" data-testid="contract-loan-form">
      <p className="text-[10px] text-ink-mist">На сезон в знакомый клуб — вернётся с практикой (пик +{data.rules.peak_bonus}). Место за ним сохраняется.</p>
      <select value={to ?? ""} onChange={(e) => setTo(e.target.value ? Number(e.target.value) : null)}
        className="rounded-lg bg-bg-surface px-2 py-1.5 text-[11px] text-ink-chalk">
        <option value="">Куда отдать…</option>
        {data.targets.map((t) => <option key={t.club_id} value={t.club_id}>{t.name} · дивизион {t.division}</option>)}
      </select>
      <button disabled={busy || to == null} onClick={() => to != null && onSend(to)} className={`${btn} bg-teal-400 text-bg-base`}>Предложить аренду</button>
    </div>
  );
}
