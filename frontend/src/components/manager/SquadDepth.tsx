import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";

import { fetchManagerDepth, type ManagerDepth, type ManagerDepthPlayer } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";

type View = "pitch" | "deals";

/** Card rarity bands by rating (legendary 90+, epic 85–89, rare 80–84). */
function tone(rating: number): { ring: string; bg: string; text: string } {
  if (rating >= 90) return { ring: "ring-amber-300", bg: "bg-gradient-to-br from-amber-300 to-amber-600", text: "text-bg-base" };
  if (rating >= 85) return { ring: "ring-fuchsia-300", bg: "bg-gradient-to-br from-fuchsia-400 to-violet-700", text: "text-white" };
  if (rating >= 80) return { ring: "ring-sky-300", bg: "bg-gradient-to-br from-sky-400 to-blue-700", text: "text-white" };
  return { ring: "ring-white/30", bg: "bg-gradient-to-br from-slate-400 to-slate-700", text: "text-white" };
}

const KIND: Record<string, { color: string; name: string }> = {
  own: { color: "#fbbf24", name: "Мой игрок" },
  academy: { color: "#a78bfa", name: "Академия" },
  prospect: { color: "#a3e635", name: "Воспитанник" },
  graduate: { color: "#a3e635", name: "Воспитанник" },
  live: { color: "#38bdf8", name: "Игроки" },
  npc_buy: { color: "#34d399", name: "Куплены" },
  npc_loan: { color: "#fb923c", name: "Аренда" },
  alum: { color: "#2dd4bf", name: "Выпускники" },
  kid: { color: "#64748b", name: "Дубль" },
};
const kindOf = (p: ManagerDepthPlayer) => KIND[p.kind] ?? { color: "#94a3b8", name: p.label };
const surname = (name: string) => name.split(" · ")[0].split(" ").slice(-1)[0];
const STATUS_ORDER = { xi: 0, bench: 1, out: 2 } as const;

const SHORT: Record<string, string> = { GK: "ВРТ", DEF: "ЗАЩ", MID: "ПЗЩ", FWD: "НАП" };

function Pips({ left }: { left: number | null }) {
  if (left == null) return null;
  const n = Math.max(1, left);  // 0 = this is the last season
  return (
    <span className="flex gap-0.5" title={`ещё ${n} сез.`}>
      {Array.from({ length: Math.min(n, 5) }, (_, i) => (
        <span key={i} className={`h-1.5 w-1.5 rounded-full ${left <= 0 ? "bg-amber-300" : "bg-emerald-300"}`} />
      ))}
    </span>
  );
}

/** One footballer on the depth chart: a rating disc in his rarity colour,
 * the surname, and the contract's colour stripe on the left. */
function Chip({ p, on, onTap }: { p: ManagerDepthPlayer; on: boolean; onTap: () => void }) {
  const t = tone(p.rating);
  const k = kindOf(p);
  const dim = p.status === "out" ? "opacity-55" : "";
  return (
    <button onClick={onTap} data-testid={`depth-player-${p.key}`}
      className={`relative flex min-w-0 items-center gap-1.5 overflow-hidden rounded-xl py-1 pl-1 pr-2 text-left shadow-md transition active:scale-95 ${dim} ${
        on ? "bg-white/25 ring-2 ring-white" : p.status === "xi" ? "bg-black/45 ring-1 ring-white/15" : "border border-dashed border-white/25 bg-black/25"}`}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: k.color }} />
      <span className={`ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-black ring-2 ${t.bg} ${t.text} ${t.ring}`}>{p.rating}</span>
      <span className="min-w-0">
        <span className="block truncate text-[11px] font-bold leading-tight text-white">{surname(p.name)}</span>
        <span className="block truncate text-[9px] leading-tight text-white/60">
          {p.position}{p.status === "bench" ? " · запас" : p.status === "out" ? " · вне заявки" : ""}
        </span>
      </span>
      {p.role === 2 && <span className="absolute right-0.5 top-0.5 text-[9px]" title="обещана основа">⭐</span>}
    </button>
  );
}

function Detail({ p }: { p: ManagerDepthPlayer }) {
  const k = kindOf(p);
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
      className="overflow-hidden" data-testid="depth-detail">
      <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-black/55 p-2.5 text-[10px] text-white/70 backdrop-blur">
        <span className="col-span-2 flex flex-wrap items-center gap-1.5 text-xs font-bold text-white">
          {p.flag ? `${p.flag} ` : ""}{p.name}
          <span className="rounded px-1 text-[9px] font-bold" style={{ background: `${k.color}33`, color: k.color }}>{p.label}{p.auto ? " · авто" : ""}</span>
        </span>
        <span>Зарплата <b className="text-white">{p.wage > 0 ? `${eur(p.wage)}/сез.` : "—"}</b>{p.coins > 0 && ` · ${p.coins} мон.`}</span>
        <span>Стоимость <b className="text-white">{p.value > 0 ? eur(p.value) : "—"}</b></span>
        <span className="flex items-center gap-1">Контракт <Pips left={p.seasons_left} />
          {p.seasons_left == null
            ? <b className="text-white">бессрочно</b>
            : <b className={p.seasons_left <= 0 ? "text-amber-300" : "text-white"}>{p.seasons_left <= 0 ? "последний сезон" : `ещё ${p.seasons_left} сез.`}</b>}
        </span>
        <span>{p.age ? `${p.age} лет · ` : ""}{p.status === "xi" ? "в старте" : p.status === "bench" ? "в запасе" : "вне заявки"}</span>
        {(p.bonus?.goal_bonus || p.bonus?.promo_bonus) ? (
          <span className="col-span-2 flex flex-wrap gap-x-3 text-amber-100">
            {!!p.bonus.goal_bonus && <span>⚽ за гол или пас <b className="text-white">{p.kind === "live" ? `${p.bonus.goal_bonus} мон.` : eur(p.bonus.goal_bonus)}</b></span>}
            {!!p.bonus.promo_bonus && <span>🚀 за повышение <b className="text-white">{p.kind === "live" ? `${p.bonus.promo_bonus} мон.` : eur(p.bonus.promo_bonus)}</b></span>}
          </span>
        ) : null}
        {p.role === 2 && <span className="col-span-2 text-amber-200">⭐ В контракте обещано место в основе — без старта он быстро обидится.</span>}
      </div>
    </motion.div>
  );
}

/** «Расстановка»: the pitch from the attack down; every line its starters,
 * then the bench and those out of the squad, empty slots for the missing. */
function Pitch({ data }: { data: ManagerDepth }) {
  const [open, setOpen] = useState<string | null>(null);
  const order: ManagerDepth["lines"][number]["line"][] = ["FWD", "MID", "DEF", "GK"];
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 via-emerald-800 to-emerald-900 p-2.5 shadow-inner" data-testid="depth-pitch">
      {/* the markings */}
      <div className="pointer-events-none absolute inset-2 rounded-xl border border-white/15" />
      <div className="pointer-events-none absolute left-1/2 top-2 h-10 w-28 -translate-x-1/2 rounded-b-xl border border-t-0 border-white/15" />
      <div className="pointer-events-none absolute bottom-2 left-1/2 h-10 w-28 -translate-x-1/2 rounded-t-xl border border-b-0 border-white/15" />
      <div className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,transparent_0_36px,rgba(255,255,255,0.035)_36px_72px)]" />
      <div className="relative flex flex-col gap-2">
        {order.map((code) => {
          const l = data.lines.find((x) => x.line === code);
          if (!l) return null;
          const ps = data.players.filter((p) => p.line === code)
            .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.rating - a.rating);
          const missing = Math.max(0, l.need - ps.filter((p) => p.status === "xi").length);
          const picked = ps.find((p) => p.key === open);
          const real = l.count, kids = l.kids ?? 0;
          return (
            <section key={code} data-testid={`depth-${code}`} className="rounded-xl bg-black/20 p-1.5">
              <div className="mb-1 flex items-center gap-2 px-0.5">
                <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">{SHORT[code]}</span>
                <span className="text-[10px] font-semibold text-white/80">{l.name}</span>
                {/* the line's depth: real players vs the need, the reserve kids hatched, the missing red */}
                <span className="flex flex-1 items-center gap-0.5" aria-label={`${real} из ${l.need}`}>
                  {Array.from({ length: Math.max(l.need + 1, real + kids) }, (_, i) => (
                    <span key={i} className={`h-1.5 flex-1 rounded-full ${i < real ? "bg-emerald-300" : i < real + kids ? "bg-[repeating-linear-gradient(45deg,#94a3b8_0_2px,transparent_2px_4px)]" : i < l.need ? "bg-red-400/60" : "bg-white/10"}`} />
                  ))}
                </span>
                <span className={`text-[10px] font-black ${l.thin ? "text-amber-300" : "text-emerald-200"}`}>~{l.avg}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 min-[400px]:grid-cols-3">
                {ps.map((p) => <Chip key={p.key} p={p} on={open === p.key} onTap={() => setOpen(open === p.key ? null : p.key)} />)}
                {Array.from({ length: missing }, (_, i) => (
                  <span key={`m${i}`} className="flex items-center justify-center rounded-xl border border-dashed border-red-300/50 bg-red-500/10 py-2 text-[10px] font-bold text-red-200">
                    + нужен игрок
                  </span>
                ))}
              </div>
              <AnimatePresence>{picked && <Detail key={picked.key} p={picked} />}</AnimatePresence>
              {l.thin && ps.length > 0 && (
                <p className="mt-1 px-0.5 text-[9px] text-amber-200/90">
                  {kids ? `Играет дубль (${kids}). ` : ""}Мало замен: травма или усталость — и линия просядет.
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** «Контракты»: who costs what — wage bars, seasons left; the reserve kids
 * folded at the bottom. */
function Deals({ data }: { data: ManagerDepth }) {
  const [kidsOpen, setKidsOpen] = useState(false);
  const paid = data.players.filter((p) => p.kind !== "kid").sort((a, b) => b.wage - a.wage || b.rating - a.rating);
  const kids = data.players.filter((p) => p.kind === "kid");
  const top = Math.max(1, ...paid.map((p) => p.wage));
  const ending = paid.filter((p) => p.seasons_left != null && p.seasons_left <= 0);
  return (
    <div className="flex flex-col gap-1.5" data-testid="depth-deals">
      {ending.length > 0 && (
        <p className="rounded-xl bg-amber-400/10 px-2.5 py-1.5 text-[10px] text-amber-200 ring-1 ring-amber-300/30">
          ⏳ Последний сезон: {ending.map((p) => surname(p.name)).join(", ")} — продли или ищи замену.
        </p>
      )}
      {paid.map((p) => {
        const k = kindOf(p);
        const t = tone(p.rating);
        return (
          <div key={p.key} className="flex items-center gap-2 rounded-xl bg-bg-raised px-2 py-1.5">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${t.bg} ${t.text}`}>{p.rating}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[11px] font-bold text-ink-chalk">{p.name}</span>
                <span className="shrink-0 rounded px-1 text-[8px] font-bold" style={{ background: `${k.color}26`, color: k.color }}>{p.label}</span>
              </span>
              <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-white/5">
                <motion.span className="block h-full rounded-full" style={{ background: k.color }}
                  initial={{ width: 0 }} animate={{ width: `${Math.max(3, (p.wage / top) * 100)}%` }} transition={{ duration: 0.6 }} />
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <b className="text-[10px] text-ink-chalk">{p.wage > 0 ? eur(p.wage) : p.coins > 0 ? `${p.coins} мон.` : "—"}</b>
              <Pips left={p.seasons_left} />
            </span>
          </div>
        );
      })}
      {kids.length > 0 && (
        <button onClick={() => setKidsOpen(!kidsOpen)} className="rounded-xl bg-bg-raised px-2.5 py-1.5 text-left text-[10px] text-ink-mist">
          {kidsOpen ? "▾" : "▸"} Дубль: {kids.length} — бесплатно, рейтинг ~{Math.round(kids.reduce((s, p) => s + p.rating, 0) / kids.length)}
          {kidsOpen && <span className="mt-1 block text-ink-chalk">{kids.map((p) => `${surname(p.name)} (${p.position}, ${p.rating})`).join(" · ")}</span>}
        </button>
      )}
    </div>
  );
}

/** «Глубина состава»: the squad as a depth chart on the pitch (who starts,
 * who backs up, which line is thin) or as contracts (wages, seasons), with
 * the wage bill, owned vs loaned value and the squad's make-up on top. */
export default function SquadDepth() {
  const { data } = useQuery({ queryKey: ["manager", "depth"], queryFn: fetchManagerDepth });
  const [view, setView] = useState<View>("pitch");
  if (!data) return null;
  const t = data.totals;
  const counts = new Map<string, { n: number; color: string }>();
  for (const p of data.players) {
    const k = kindOf(p);
    counts.set(k.name, { n: (counts.get(k.name)?.n ?? 0) + 1, color: k.color });
  }
  const total = data.players.length || 1;
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl bg-bg-surface p-3" data-testid="squad-depth">
      <div className="flex items-center gap-2">
        <MIcon code="squad_depth" emoji="📊" className="h-9 w-9" emojiClass="text-2xl" />
        <span className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Глубина состава</h3>
          <p className="truncate text-[10px] leading-tight text-ink-mist">Схема {data.formation} — её выбирает {data.coach}</p>
        </span>
        <span className="shrink-0 rounded-full bg-bg-raised px-2 py-0.5 text-[10px] font-bold text-ink-chalk" title="игроков в заявке">{t.count}/{t.squad_max}</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center" data-testid="depth-totals">
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-ink-chalk">{eur(t.wages)}</b><span className="text-[9px] text-ink-mist">зарплаты/сезон{t.coins ? ` + ${t.coins} мон.` : ""}</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-emerald-300">{eur(t.owned_value)}</b><span className="text-[9px] text-ink-mist">свои игроки</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-orange-300">{eur(t.loaned_value)}</b><span className="text-[9px] text-ink-mist">в аренде{t.loans ? ` · ${t.loans}` : ""}</span></span>
      </div>

      {/* what the squad is made of */}
      <div className="flex flex-col gap-1" data-testid="depth-makeup">
        <div className="flex h-2 overflow-hidden rounded-full bg-white/5">
          {[...counts.entries()].map(([name, c]) => (
            <motion.span key={name} style={{ background: c.color }} initial={{ width: 0 }} animate={{ width: `${(c.n / total) * 100}%` }} transition={{ duration: 0.5 }} />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
          {[...counts.entries()].map(([name, c]) => (
            <span key={name} className="flex items-center gap-1 text-[9px] text-ink-mist">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.color }} />{name} {c.n}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-bg-raised p-1" role="tablist">
        {([["pitch", "🏟 Расстановка"], ["deals", "📄 Контракты"]] as [View, string][]).map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`rounded-lg py-1.5 text-[11px] font-bold transition ${view === v ? "bg-floodlight text-bg-base shadow" : "text-ink-mist"}`}>
            {label}
          </button>
        ))}
      </div>
      {view === "pitch" ? <Pitch data={data} /> : <Deals data={data} />}
    </section>
  );
}
