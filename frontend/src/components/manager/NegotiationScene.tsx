import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";

import {
  acceptManagerTalk, fetchManagerTalk, offerManagerTalk, walkManagerTalk,
  type ManagerTalk, type ManagerTalkClause, type ManagerTalkTerms,
} from "@/api/manager";
import { staticUrl } from "@/lib/api";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { staffArt } from "@/lib/staffArt";
import { signature } from "@/lib/signature";
import { agentFor, roomFor, talksArt } from "@/lib/talksArt";
import { hapticNotify, hapticSelection } from "@/lib/telegram";

const ROLES = ["Без обещаний", "Ротация", "Игрок основы"];
export const GOALS = ["Без цели", "Верхняя половина", "Повышение", "Чемпионство"];

export function clauseText(c: Pick<ManagerTalkClause, "kind" | "key">, v: number | undefined): string {
  const n = Number(v ?? 0);
  if (c.kind === "seasons") return `${n} сез.`;
  if (c.kind === "role") return ROLES[n] ?? "";
  if (c.kind === "goal") return `${["—", "🎯", "🚀", "🏆"][n] ?? ""} ${GOALS[n] ?? ""}`;
  if (c.kind === "coins") return `${n} мон.`;
  if (c.key === "release" && n === 0) return "нет";
  return eur(n);
}

function moodFace(mood: number): string {
  return mood >= 75 ? "😊" : mood >= 55 ? "🙂" : mood >= 35 ? "🤔" : mood >= 20 ? "😒" : "😤";
}

function Portrait({ talk }: { talk: ManagerTalk }) {
  const w = talk.who;
  const art = w.kind === "coach" ? staffArt(`coach_${w.trait}`) : w.kind === "agent" ? agentFor(talk.id) : undefined;
  return (
    <span className="relative block h-28 w-24 shrink-0 overflow-hidden rounded-3xl bg-gradient-to-b from-white/15 to-black/40 ring-2 ring-white/20 shadow-xl">
      {art
        ? <img src={art} alt="" className="h-full w-full object-cover object-top" />
        : w.photo && w.kind === "agent"
          ? <img src={staticUrl(w.photo)} alt="" className="h-full w-full object-cover object-top opacity-90" />
          : <span className="flex h-full w-full items-center justify-center text-5xl">{w.emoji ?? "👤"}</span>}
    </span>
  );
}

function Cups({ left }: { left: number }) {
  const full = talksArt("talks_cup_full"), half = talksArt("talks_cup_half"), empty = talksArt("talks_cup_empty");
  const cups = Array.from({ length: Math.max(left, 0) + 1 }, (_, i) => i < left);
  return (
    <span className="flex items-center gap-0.5" data-testid="talk-patience" title="Терпение собеседника">
      {cups.map((on, i) => {
        const src = !on ? empty : i === left - 1 && left <= 2 ? half : full;
        return src
          ? <img key={i} src={src} alt="" className={`h-7 w-7 object-contain drop-shadow ${on ? "" : "opacity-60"}`} />
          : <span key={i} className={`text-base ${on ? "" : "opacity-30 grayscale"}`}>☕</span>;
      })}
    </span>
  );
}

/** A signer's autograph written stroke by stroke, the pen gliding along. */
function Signature({ name, delay = 0, label }: { name: string; delay?: number; label: string }) {
  const pen = talksArt("talks_pen");
  const sig = useMemo(() => signature(name), [name]);
  const per = 0.45;
  const total = sig.strokes.length * per;
  return (
    <span className="relative flex min-w-0 flex-1 flex-col items-center">
      <svg viewBox={`0 0 ${sig.width} ${sig.height}`} className="h-12 w-full max-w-[9.5rem]" aria-label={`Подпись: ${name}`}>
        {sig.strokes.map((d, i) => (
          <motion.path key={i} d={d} fill="none" stroke="#1e3a8a" strokeWidth={i === sig.strokes.length - 1 ? 1.6 : 2.2}
            strokeLinecap="round" strokeLinejoin="round"
            initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }}
            transition={{ delay: delay + i * per, duration: per, ease: "easeInOut" }} />
        ))}
      </svg>
      {pen && (
        <motion.img src={pen} alt="" className="pointer-events-none absolute -top-7 h-10 w-10 object-contain drop-shadow-lg"
          initial={{ left: "0%", opacity: 0 }} animate={{ left: ["0%", "25%", "50%", "75%", "88%"], y: [4, -4, 3, -3, 0], opacity: [1, 1, 1, 1, 0] }}
          transition={{ delay, duration: total, ease: "easeInOut" }} />
      )}
      <span className="w-full border-t border-stone-400 pt-0.5 text-center text-[9px] text-stone-500">{label}</span>
    </span>
  );
}

/** «⏱» the turn's time left, ticking; at zero the talks are read again (they expire). */
export function TurnTimer({ deadline, mine, who, onEnd }: { deadline: string; mine: boolean; who: string; onEnd: () => void }) {
  const end = useMemo(() => new Date(deadline).getTime(), [deadline]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = Math.max(0, end - now);
  useEffect(() => {
    if (left === 0) onEnd();
  }, [left === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = Math.floor(left / 1000);
  const text = `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const hot = left < 30 * 60_000;
  return (
    <div className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-micro ${hot ? "bg-red-500/20 ring-1 ring-red-400/50" : "bg-black/40"}`} data-testid="talk-timer">
      <span className="text-ink-mist">{mine ? "⏱ Твой ход — ответь, иначе переговоры закроются" : `⏱ Ход: ${who}`}</span>
      <b className={`font-mono text-sm tabular-nums ${hot ? "text-red-200" : "text-ink-chalk"}`}>{text}</b>
    </div>
  );
}

/** The president on the club's side of the table. */
function President() {
  const art = talksArt("president");
  return art ? (
    <span className="relative block h-20 w-16 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-b from-white/10 to-black/40 ring-1 ring-white/15" title="Президент клуба">
      {/* The art looks right — mirrored, he faces the person across the table. */}
      <img src={art} alt="" className="h-full w-full -scale-x-100 object-cover object-top" />
    </span>
  ) : null;
}

/** «Переговоры»: a meeting in the president's office — the person across the
 * table, his mood and patience, the contract on the desk with every clause
 * on a slider, and the deal sealed with a signature (or a slammed door). */
export default function NegotiationScene({ talkId, initial, division, onClose, onDone }: {
  talkId: number;
  initial?: ManagerTalk;
  /** The club's division picks the room. */
  division?: number | null;
  onClose: () => void;
  /** The talks ended with a deal. */
  onDone?: (t: ManagerTalk) => void;
}) {
  const queryClient = useQueryClient();
  const key = ["manager", "talk", talkId];
  const { data: talk } = useQuery({
    queryKey: key, queryFn: () => fetchManagerTalk(talkId), initialData: initial,
    refetchInterval: (q) => (q.state.data && q.state.data.status === "open" && !q.state.data.my_turn ? 20_000 : false),
  });
  const [draft, setDraft] = useState<ManagerTalkTerms>({});
  useEffect(() => {
    if (!talk) return;
    // My next offer starts from the terms on the table.
    setDraft({ ...talk.terms });
  }, [talk?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const onData = (t: ManagerTalk) => {
    queryClient.setQueryData(key, t);
    void queryClient.invalidateQueries({ queryKey: ["manager"] });
    if (t.status === "agreed") { hapticNotify("success"); onDone?.(t); }
    else if (t.status === "walked") hapticNotify("error");
    else hapticSelection();
  };
  const [err, setErr] = useState<string | null>(null);
  const onError = (e: unknown) => setErr(e instanceof Error ? e.message : "Не получилось");
  const offer = useMutation({ mutationFn: () => offerManagerTalk(talkId, draft, talk!.version), onSuccess: onData, onError });
  const accept = useMutation({ mutationFn: () => acceptManagerTalk(talkId, talk!.version), onSuccess: onData, onError });
  const walk = useMutation({ mutationFn: () => walkManagerTalk(talkId), onSuccess: onData, onError });
  const busy = offer.isPending || accept.isPending || walk.isPending;
  const said = useMemo(() => {
    const last = [...(talk?.history ?? [])].reverse().find((h) => h.who === "other");
    // A deal: the person across the table is happy, whatever he said before.
    return talk?.status === "agreed" && last ? { ...last, text: "Договорились! Here we go — до встречи на тренировке." } : last;
  }, [talk?.history, talk?.status]);
  if (!talk) return null;
  const room = roomFor(division);
  const open = talk.status === "open";
  const theirs = talk.side === "club" ? talk.ask : talk.terms;  // what the other side wants / the club offers
  const canAccept = open && talk.my_turn && (talk.side === "other" || Object.keys(talk.ask ?? {}).length > 0);
  const changed = (k: ManagerTalkClause["key"]) => Number(draft[k] ?? 0) !== Number(talk.terms[k] ?? 0);
  const who = talk.who;
  return (
    <motion.div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-bg-base" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      data-testid="negotiation-scene" role="dialog" aria-label="Переговоры">
      <div className="pointer-events-none absolute inset-0">
        {room
          ? <img src={room} alt="" className="h-full w-full object-cover" />
          : <div className="h-full w-full bg-gradient-to-b from-amber-900/40 via-stone-900 to-bg-base" />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/5 via-40% to-bg-base/95" />
      </div>
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 pb-6 pt-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 rounded-full bg-black/50 py-0.5 pl-1 pr-2.5 text-micro font-bold text-ink-chalk">
            <MIcon code="negotiation" emoji="🤝" className="h-6 w-6" emojiClass="text-sm" />
            {talk.subject === "coach" ? "Тренер" : talk.subject === "npc" ? (talk.terms.kind === "loan" ? "Аренда" : "Трансфер") : "Контракт"} · раунд {Math.min(talk.round, talk.rounds)}/{talk.rounds}
          </span>
          <button onClick={onClose} className="rounded-full bg-black/40 px-3 py-1 text-sm text-ink-chalk" aria-label="Закрыть">✕</button>
        </div>

        {/* The person across the table */}
        <div className="flex items-end gap-3">
          <Portrait talk={talk} />
          <div className="min-w-0 flex-1 pb-1">
            <p className="truncate font-display text-lg font-bold text-ink-chalk">{who.name}</p>
            <p className="truncate text-micro text-ink-mist">
              {who.kind === "coach" ? `${who.nation} · «${who.title}» · ${"★".repeat(who.stars ?? 1)}` : who.kind === "agent" ? `${who.player} · ${who.position} · ${who.rating}` : `${who.position ?? ""} · ${who.rating ?? ""} · ${who.owner ?? ""}`}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-2xl" data-testid="talk-mood">{talk.status === "agreed" ? "😄" : moodFace(talk.mood)}</span>
              {talk.patience != null && open && <Cups left={talk.patience} />}
              {who.user && <span className="rounded bg-white/10 px-1.5 text-micro text-ink-mist">живой игрок</span>}
            </div>
          </div>
          {talk.side === "club" && <President />}
        </div>

        {open && talk.deadline && (
          <TurnTimer deadline={talk.deadline} mine={talk.my_turn} who={talk.my_turn ? "ты" : who.name}
            onEnd={() => void queryClient.invalidateQueries({ queryKey: key })} />
        )}
        <AnimatePresence mode="wait">
          {said && (
            <motion.div key={said.at + said.text} initial={{ y: 10, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }}
              className="relative rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-sm font-medium text-stone-900 shadow-lg" data-testid="talk-says">
              {said.text}
            </motion.div>
          )}
        </AnimatePresence>
        {talk.side === "club" && open && !talk.my_turn && (
          <div className="flex items-center gap-2 rounded-2xl bg-sky-400/15 p-3 ring-1 ring-sky-300/40" data-testid="talk-waiting">
            <span className="text-2xl">⏳</span>
            <span className="min-w-0 flex-1 text-micro text-ink-mist">
              <b className="block text-xs text-ink-chalk">Ход {who.name} — {who.user ? "живой игрок, ответит сам" : "думает"}</b>
              Предложение отправлено, контракт можно менять, когда придёт ответ. Не ответит вовремя — переговоры закроются.
            </span>
            <button disabled={busy} onClick={() => { setErr(null); walk.mutate(); }} data-testid="talk-withdraw"
              className="shrink-0 rounded-xl bg-black/40 px-2.5 py-1.5 text-[11px] font-bold text-ink-chalk disabled:opacity-50">Отозвать</button>
          </div>
        )}

        {/* The contract on the desk */}
        <motion.div layout className="relative rounded-2xl bg-[#f6efe0] p-3.5 text-stone-900 shadow-2xl ring-1 ring-black/10" data-testid="talk-contract">
          <div className="mb-2 flex items-center justify-between border-b border-stone-300 pb-1.5">
            <span className="flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wider">
              {talksArt("talks_contract") && <img src={talksArt("talks_contract")} alt="" className="-my-2 h-9 w-9 object-contain" />}
              Контракт
            </span>
            <span className="text-micro text-stone-500">«{talk.club?.name}» × {who.kind === "agent" ? who.player : who.name}</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {talk.clauses.map((c) => {
              const v = Number(draft[c.key] ?? c.min);
              const want = theirs?.[c.key];
              return (
                <label key={c.key} className="flex flex-col gap-1" data-testid={`clause-${c.key}`}>
                  <span className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold">{c.label}</span>
                    <motion.b key={v} initial={{ scale: 1.2, color: "#b45309" }} animate={{ scale: 1, color: changed(c.key) ? "#b45309" : "#1c1917" }}>
                      {clauseText(c, v)}
                    </motion.b>
                  </span>
                  {open && talk.my_turn ? (
                    <input type="range" min={c.min} max={c.max} step={c.step} value={v} disabled={busy}
                      onChange={(e) => setDraft((d) => ({ ...d, [c.key]: Number(e.target.value) }))}
                      className="h-1.5 w-full accent-amber-700" aria-label={c.label} />
                  ) : null}
                  {want != null && talk.side === "club" && Object.keys(talk.ask ?? {}).length > 0 && (
                    <span className="text-[10px] text-stone-500">хочет: {clauseText(c, Number(want))}</span>
                  )}
                </label>
              );
            })}
          </div>
          <AnimatePresence>
            {talk.status === "agreed" && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3 flex flex-col items-center gap-1 border-t border-stone-300 pt-2" data-testid="talk-signed">
                <div className="flex w-full items-end gap-4">
                  <Signature name={talk.club?.name ?? "Клуб"} label={`за «${talk.club?.name ?? "клуб"}»`} />
                  <Signature name={who.kind === "agent" ? who.name.replace(/^Агент\s+/, "").split(" · ")[0] : who.name} delay={1.6}
                    label={who.kind === "agent" ? "агент игрока" : who.kind === "coach" ? "главный тренер" : "игрок"} />
                </div>
                <span className="text-micro font-bold uppercase tracking-widest text-emerald-700">Подписано</span>
              </motion.div>
            )}
            {(talk.status === "walked" || talk.status === "expired" || talk.status === "cancelled") && (
              <motion.div initial={{ scale: 2.4, opacity: 0, rotate: -25 }} animate={{ scale: 1, opacity: 1, rotate: -12 }}
                transition={{ type: "spring", stiffness: 260, damping: 14 }}
                className="pointer-events-none absolute inset-0 flex items-center justify-center" data-testid="talk-refused">
                {talksArt("talks_refused")
                  ? <img src={talksArt("talks_refused")} alt="" className="h-32 w-32 object-contain opacity-90 drop-shadow-xl" />
                  : <span className="rounded-lg border-4 border-red-600 px-4 py-1 font-display text-2xl font-black uppercase text-red-600">{talk.status === "expired" ? "Время вышло" : "Отказ"}</span>}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {err && <p className="rounded-xl bg-red-500/15 px-3 py-2 text-xs text-red-200">{err}</p>}

        {talk.status === "agreed" && (
          <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 3.2 }}
            className="flex flex-col items-center gap-2 rounded-2xl bg-emerald-500/15 p-4 text-center ring-1 ring-emerald-300/40">
            {talksArt("talks_handshake") ? <motion.img src={talksArt("talks_handshake")} alt="" className="h-24 w-24 object-contain" initial={{ scale: 0.5, rotate: -10 }} animate={{ scale: [0.5, 1.15, 1], rotate: 0 }} transition={{ delay: 3.4, duration: 0.6 }} /> : <span className="text-5xl">🤝</span>}
            <p className="font-display text-lg font-bold text-ink-chalk">Here we go!</p>
            <button onClick={onClose} className="rounded-xl bg-floodlight px-6 py-2 text-sm font-bold text-bg-base">Отлично</button>
          </motion.div>
        )}

        {open && talk.my_turn && (
          <div className="sticky bottom-0 grid grid-cols-2 gap-2 pt-1">
            {!talk.last_word && (
              <button disabled={busy} onClick={() => { setErr(null); offer.mutate(); }} data-testid="talk-offer"
                className="col-span-2 rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base shadow-lg active:scale-[0.98] disabled:opacity-50">
                {talk.side === "club" ? "📄 Предложить условия" : "✍️ Встречное предложение"}
              </button>
            )}
            {canAccept && (
              <button disabled={busy} onClick={() => { setErr(null); accept.mutate(); }} data-testid="talk-accept"
                className="rounded-2xl bg-emerald-400 py-2.5 text-xs font-bold text-bg-base disabled:opacity-50">
                {talk.side === "club" ? "Принять их условия" : "Принять"}
              </button>
            )}
            <button disabled={busy} onClick={() => { setErr(null); walk.mutate(); }} data-testid="talk-walk"
              className={`${canAccept ? "" : "col-span-2"} rounded-2xl bg-black/50 py-2.5 text-xs font-bold text-ink-mist disabled:opacity-50`}>
              🚪 Встать из-за стола
            </button>
          </div>
        )}
        {!open && talk.status !== "agreed" && (
          <button onClick={onClose} className="rounded-2xl bg-black/50 py-3 text-sm font-bold text-ink-chalk">Закрыть</button>
        )}
      </div>
    </motion.div>
  );
}
