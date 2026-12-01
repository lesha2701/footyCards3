import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import {
  fetchCoachCareer, resignCoach, setCoachInjury, setCoachOrders, setCoachSeeking, startCoachCareer,
  type ManagerCoachCareer, type ManagerTalk,
} from "@/api/manager";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { CoachProfile } from "@/components/manager/CoachPanel";
import NegotiationScene from "@/components/manager/NegotiationScene";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { staffArt } from "@/lib/staffArt";
import { hapticNotify, hapticSelection } from "@/lib/telegram";

const KEY = ["manager", "coach-career"];
const STYLE_LABEL: Record<string, string> = { attacking: "Атака", possession: "Владение", defensive: "Оборона", counter: "Контратака" };

/** «Карьера тренера»: a user coaches another president's club — his own
 * tactics for every match (formation, style, «Установка на матч»), a
 * reputation and licences C → Pro, contract offers through «Переговоры». */
export default function CoachCareerPanel({ onError }: { onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchCoachCareer });
  const [pick, setPick] = useState<string | null>(null);
  const [talk, setTalk] = useState<ManagerTalk | null>(null);
  const [resign, setResign] = useState(false);
  const onData = (v: ManagerCoachCareer) => { hapticSelection(); queryClient.setQueryData(KEY, v); };
  const start = useMutation({ mutationFn: startCoachCareer, onSuccess: (v) => { hapticNotify("success"); onData(v); }, onError });
  const seeking = useMutation({ mutationFn: setCoachSeeking, onSuccess: onData, onError });
  const orders = useMutation({ mutationFn: setCoachOrders, onSuccess: onData, onError });
  const injury = useMutation({ mutationFn: (v: { key: string; decision: "rest" | "rush" | "play" }) => setCoachInjury(v.key, v.decision), onSuccess: onData, onError });
  const quit = useMutation({ mutationFn: resignCoach, onSuccess: onData, onError });
  if (!data || !data.enabled) return null;
  const career = data.career;
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-bg-surface p-4 ring-1 ring-sky-300/25" data-testid="coach-career">
      <div className="flex items-center gap-2">
        <MIcon code="coach_career" emoji="🧢" className="h-9 w-9" emojiClass="text-2xl" />
        <span className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold text-ink-chalk">Карьера тренера</h2>
          <p className="text-[10px] leading-tight text-ink-mist">Тренируй клуб другого президента: тактика на каждый матч — твоя.</p>
        </span>
      </div>

      {!career && (
        <>
          <p className="text-caption text-ink-mist">Выбери философию — так твоя команда будет играть, если ты не успеешь поставить тактику сам.</p>
          <div className="grid grid-cols-2 gap-1.5">
            {data.traits.map((t) => (
              <button key={t.code} onClick={() => setPick(t.code)} data-testid={`trait-${t.code}`}
                className={`flex items-center gap-2 rounded-xl p-2 text-left ${pick === t.code ? "bg-sky-400/20 ring-2 ring-sky-300" : "bg-bg-raised"}`}>
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-black/30">
                  {staffArt(`coach_${t.code}`) ? <img src={staffArt(`coach_${t.code}`)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center">{t.emoji}</span>}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-micro font-bold text-ink-chalk">{t.nation}</span>
                  <span className="block truncate text-[10px] text-ink-mist">«{t.title}» · {t.formation}</span>
                </span>
              </button>
            ))}
          </div>
          {pick && <p className="text-micro italic text-ink-mist">{data.traits.find((t) => t.code === pick)?.about}</p>}
          <button disabled={!pick || !data.can_start || start.isPending} onClick={() => pick && start.mutate(pick)}
            className="rounded-xl bg-sky-400 py-2.5 text-sm font-bold text-bg-base disabled:opacity-40" data-testid="coach-start">
            Начать карьеру · лицензия C
          </button>
        </>
      )}

      {career && (
        <>
          <CoachProfile coach={career} />
          <div className="flex items-center justify-between gap-2 rounded-xl bg-bg-raised px-3 py-2 text-micro" data-testid="coach-licence">
            <span className="flex items-center gap-1.5 text-ink-mist">
              <MIcon code="coach_licence" emoji="🎫" className="h-7 w-7" emojiClass="text-base" />
              Лицензия <b className="text-ink-chalk">{career.licence}</b> · до дивизиона {career.top_division}
            </span>
            <span className="flex gap-1">
              {data.licences.map((l) => (
                <span key={l} className={`rounded px-1.5 font-bold ${data.licences.indexOf(l) <= data.licences.indexOf(career.licence) ? "bg-amber-300 text-bg-base" : "bg-white/10 text-ink-mist"}`}>{l}</span>
              ))}
            </span>
          </div>
          {!data.club && (
            <button disabled={seeking.isPending} onClick={() => seeking.mutate(!career.seeking)} data-testid="coach-seeking"
              className={`rounded-xl py-2 text-xs font-bold ${career.seeking ? "bg-sky-400 text-bg-base" : "bg-bg-raised text-ink-chalk"}`}>
              {career.seeking ? "🔎 Ищу клуб — президенты видят меня на рынке" : "Не ищу клуб — включить поиск"}
            </button>
          )}
          {data.talks.filter((t) => t.status === "open").map((t) => (
            <button key={t.id} onClick={() => setTalk(t)} data-testid={`coach-offer-${t.id}`}
              className="flex items-center gap-2 rounded-xl bg-amber-400/15 px-3 py-2 text-left ring-1 ring-amber-300/40">
              <span className="text-xl">🤝</span>
              <span className="min-w-0 flex-1 text-xs text-ink-chalk">
                «{t.club?.name}» зовёт тренером{t.my_turn ? " — твой ход" : " — ждём ответа клуба"}
              </span>
              <span className="text-ink-mist">›</span>
            </button>
          ))}
          {data.club && (
            <div className="flex flex-col gap-2 rounded-xl bg-bg-raised p-3" data-testid="coached-club">
              <p className="text-xs font-bold text-ink-chalk">🧢 Тренирую «{data.club.name}» · Д{data.club.division} · рейтинг {data.club.rating}</p>
              {data.club.next ? (
                <p className="text-micro text-ink-mist">Следующий матч: «{data.club.next.opponent}» {data.club.next.home ? "дома" : "в гостях"} · у соперника {STYLE_LABEL[data.club.next.style] ?? ""}, {data.club.next.formation}</p>
              ) : <p className="text-micro text-ink-mist">Сезон ещё не начался — тактика сохранится к первому туру.</p>}
              {data.club.in_career ? (
                <Link to="/play/career" data-testid="coach-in-career"
                  className="rounded-lg bg-sky-400/20 px-3 py-2 text-xs font-bold text-ink-chalk ring-1 ring-sky-300/40">
                  ⚽ Клуб играет в твоей «Карьере тренера» — состав, тактика и матчи там ›
                </Link>
              ) : (
                <p className="text-micro text-ink-mist">Начни сезон в «Карьере тренера» — и будешь тренировать «{data.club.name}» там, с его составом.</p>
              )}
              {!data.club.in_career && (data.club.injuries ?? []).length > 0 && (
                <div className="flex flex-col gap-1.5" data-testid="coach-injuries">
                  <p className="text-micro font-bold text-ink-chalk">🩺 Травмы — решаешь ты</p>
                  {(data.club.injuries ?? []).map((i) => (
                    <div key={i.key} className={`flex flex-col gap-1 rounded-lg p-2 ${i.pending ? "bg-amber-400/10 ring-1 ring-amber-300/40" : "bg-bg-surface"}`}>
                      <span className="flex justify-between text-[11px]">
                        <b className="text-ink-chalk">🤕 {i.name}</b>
                        <span className="text-red-200">ещё {i.rounds_left} тур.</span>
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {([["rest", "🛌 Отдых", "пропустит"], ["rush", "⚡ Ускорить", i.can_rush ? eur(i.rush_cost ?? 0) : "нечего"], ["play", "💢 Через боль", "слабее, риск"]] as const).map(([code, label, note]) => (
                          <button key={code} data-testid={`injury-${code}`}
                            disabled={injury.isPending || i.decision === "rush" || (code === "rush" && !i.can_rush)}
                            onClick={() => i.key && injury.mutate({ key: i.key, decision: code })}
                            className={`rounded-md px-1 py-1 text-[10px] font-bold leading-tight disabled:opacity-40 ${!i.pending && i.decision === code ? "bg-sky-400/25 text-ink-chalk ring-1 ring-sky-300" : "bg-bg-raised text-ink-mist"}`}>
                            {label}<span className="block text-[9px] font-normal">{note}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!data.club.in_career && <>
              <label className="flex flex-col gap-1 text-micro text-ink-mist">Схема
                <select value={data.club.orders.formation ?? ""} disabled={orders.isPending} data-testid="coach-formation"
                  onChange={(e) => e.target.value && orders.mutate({ formation: e.target.value })}
                  className="rounded-lg bg-bg-surface px-2 py-1.5 text-xs text-ink-chalk">
                  <option value="">по философии</option>
                  {data.club.formations.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-4 gap-1" data-testid="coach-style">
                {data.club.styles.map((s) => (
                  <button key={s} disabled={orders.isPending} onClick={() => orders.mutate({ style: s })}
                    className={`rounded-lg py-1.5 text-[10px] font-bold ${data.club!.orders.style === s ? "bg-floodlight text-bg-base" : "bg-bg-surface text-ink-mist"}`}>
                    {STYLE_LABEL[s]}
                  </button>
                ))}
              </div>
              {data.club.next && (
                <div className="grid grid-cols-2 gap-1" data-testid="coach-plan">
                  {[{ code: "normal", name: "Обычная игра", emoji: "⚖️" }, ...data.club.plans].map((p) => (
                    <button key={p.code} disabled={orders.isPending} onClick={() => orders.mutate({ plan: p.code })}
                      className={`rounded-lg px-2 py-1.5 text-left text-[10px] font-bold ${(data.club!.plan ?? "normal") === p.code ? "bg-sky-400/25 text-ink-chalk ring-1 ring-sky-300" : "bg-bg-surface text-ink-mist"}`}>
                      {p.emoji} {p.name}
                    </button>
                  ))}
                </div>
              )}
              </>}
              <p className="text-[10px] text-ink-mist">Сыграно {career.stats.rounds ?? 0} туров, тактику ставил в {career.stats.set ?? 0}. Меньше половины — без зарплаты.</p>
              <button onClick={() => setResign(true)} className="text-micro text-red-300 underline">Уйти в отставку</button>
            </div>
          )}
        </>
      )}
      <ConfirmDialog open={resign} danger title="Уйти в отставку?" description="Уйти можно в трансферное окно. Зарплата за сезон не выплачивается."
        confirmLabel="Уйти" onConfirm={() => { quit.mutate(); setResign(false); }} onCancel={() => setResign(false)} />
      {talk && (
        <NegotiationScene talkId={talk.id} initial={talk} onClose={() => { setTalk(null); void queryClient.invalidateQueries({ queryKey: KEY }); }} />
      )}
    </section>
  );
}
