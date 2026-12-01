import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";

import { fetchManagerDepth, type ManagerDepth, type ManagerDepthPlayer, type ManagerDepthSlot } from "@/api/manager";
import PlayerAvatar from "@/components/myPlayer/PlayerAvatar";
import { staticUrl } from "@/lib/api";
import { POSITION_LABELS } from "@/lib/rarity";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";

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

const ROW_Y: Record<string, number> = { FWD: 13, MID: 39, DEF: 65, GK: 88 };
/** The shape inside a row: a holding midfielder deeper, a playmaker higher,
 * wingers a little behind the striker, full-backs pushed up. */
const POS_DY: Record<string, number> = { CDM: 7, CAM: -9, LW: 4, RW: 4, LM: 2, RM: 2, LB: -3, RB: -3, LWB: -6, RWB: -6 };
const slotY = (s: { line: string; ideal: string }) => ROW_Y[s.line] + (POS_DY[s.ideal] ?? 0);
const SHORT_POS: Record<string, string> = {
  GK: "ВРТ", LB: "ЛЗ", CB: "ЦЗ", RB: "ПЗ", LWB: "ЛВБ", RWB: "ПВБ", CDM: "ОП", CM: "ЦП", CAM: "АП",
  LM: "ЛП", RM: "ПП", LW: "ЛН", RW: "ПН", ST: "ФРВ",
};
const LINE_TITLE: Record<string, string> = { GK: "Вратарь", DEF: "Защита", MID: "Полузащита", FWD: "Атака" };

/** How bad a drop is: ≤3 fine, ≤8 noticeable, more — a cliff. */
const dropTone = (d: number) => (d <= 3 ? "text-emerald-300" : d <= 8 ? "text-amber-300" : "text-red-300");

type Placed = ManagerDepthSlot & { x: number };

/** The slots spread over their rows left to right. */
function placed(slots: ManagerDepthSlot[]): Placed[] {
  return slots.map((s) => {
    const row = slots.filter((o) => o.line === s.line);
    const i = row.indexOf(s);
    return { ...s, x: row.length === 1 ? 50 : 12 + (76 * i) / (row.length - 1) };
  });
}

/** The picture of a player: a «Мой игрок» avatar, a card photo, or initials. */
export function Photo({ p }: { p: ManagerDepthPlayer }) {
  if (p.appearance && (p.kind === "own" || p.kind === "live" || p.kind === "prospect" || p.kind === "graduate")) {
    return <PlayerAvatar appearance={p.appearance} number={p.number ?? undefined} className="h-full w-full" />;
  }
  if (p.photo) return <img src={staticUrl(p.photo)} alt="" loading="lazy" className="h-full w-full object-cover object-top" />;
  const initials = p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
  return <span className="flex h-full w-full items-center justify-center text-[10px] font-bold text-white/70">{p.flag ?? initials}</span>;
}

/** A card face: the picture in a frame of its rarity colour, the rating on a
 * strip (an academy kid grey and hatched). */
function Face({ p, size = "md", dim = false }: { p: ManagerDepthPlayer | undefined; size?: "sm" | "md" | "lg"; dim?: boolean }) {
  const box = size === "lg" ? "h-[66px] w-[50px]" : size === "sm" ? "h-11 w-8" : "h-[60px] w-[46px]";
  if (!p) {
    return <span className={`${box} flex items-center justify-center rounded-md border-[1.5px] border-dashed border-red-300/70 bg-red-500/10 font-black text-red-200`}>+</span>;
  }
  const t = tone(p.rating);
  const kid = p.kind === "kid";
  return (
    <span className={`${box} relative flex shrink-0 flex-col overflow-hidden rounded-md shadow-md ring-1 ${
      kid ? "bg-[repeating-linear-gradient(45deg,#475569_0_4px,#334155_4px_8px)] ring-white/20" : `${t.bg} ${t.ring}`} ${dim ? "grayscale brightness-50" : ""}`}>
      <span className="absolute inset-x-0 top-0 z-10 h-[3px]" style={{ background: kindOf(p).color }} />
      <span className="relative min-h-0 flex-1 overflow-hidden bg-black/20">{!kid && <Photo p={p} />}</span>
      <span className={`text-center font-display text-[10px] font-black leading-[13px] ${kid ? "text-white/80" : t.text}`}>{p.rating}</span>
    </span>
  );
}

/** One slot of the formation as a deck: the starter on top, his reserves as
 * the cards behind (a thicker deck — a deeper position), a red «!» when
 * nobody backs him up. In the injury check the deck shows what losing him costs. */
function Deck({ slot, by, on, check, onTap }: {
  slot: Placed; by: Map<string, ManagerDepthPlayer>; on: boolean; check: boolean; onTap: () => void;
}) {
  const starter = slot.starter ? by.get(slot.starter) : undefined;
  const behind = slot.backups.map((b) => by.get(b.key)).filter((p): p is ManagerDepthPlayer => !!p);
  const loss = slot.injury ? slot.injury.xi_before - slot.injury.xi_after : 0;
  const pos = SHORT_POS[slot.ideal] ?? slot.ideal;
  return (
    <button onClick={onTap} data-testid={`deck-${slot.code}`} aria-label={`${pos}: ${starter?.name ?? "пусто"}, замен ${behind.length}`}
      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center transition active:scale-95 ${on ? "z-40 scale-110" : "z-10"}`}
      style={{ left: `${slot.x}%`, top: `${slotY(slot)}%` }}>
      <span className="relative" style={{ width: 46 + behind.length * 5, height: 60 + behind.length * 2 }}>
        {behind.map((b, i) => (
          <span key={b.key} className="absolute" style={{ left: (behind.length - i) * 5, top: 0, zIndex: i }}>
            <Face p={b} />
          </span>
        )).reverse()}
        <span className="absolute left-0" style={{ top: behind.length * 2, zIndex: 9 }}>
          <Face p={starter} dim={check && !!slot.injury} />
        </span>
        {check && slot.injury && (
          <span className={`absolute -right-2 -top-2 z-10 rounded-full px-1 text-[9px] font-black ring-1 ring-black/40 ${
            loss <= 1 ? "bg-emerald-400 text-bg-base" : loss <= 3 ? "bg-amber-400 text-bg-base" : "bg-red-500 text-white"}`}>
            {loss > 0 ? `−${loss}` : "0"}
          </span>
        )}
        {!check && behind.length === 0 && starter && starter.kind !== "kid" && (
          <span className="absolute -right-1.5 -top-1.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-black text-white ring-1 ring-black/40" title="нет замены">!</span>
        )}
      </span>
      <span className={`mt-0.5 max-w-[64px] truncate rounded px-1 text-[9px] font-bold leading-tight ${on ? "bg-white text-bg-base" : "bg-black/45 text-white"}`}>
        {starter ? surname(starter.name) : "нет"}
      </span>
      <span className="text-[8px] font-semibold leading-none text-white/60">{pos} · ×{behind.length + (starter ? 1 : 0)}</span>
    </button>
  );
}

/** The opened deck as a fan: the starter, then the queue with how much the
 * rating drops at each step; a card opens its deal. */
function Fan({ slot, by }: { slot: Placed; by: Map<string, ManagerDepthPlayer> }) {
  const starter = slot.starter ? by.get(slot.starter) : undefined;
  const queue = slot.backups
    .map((b) => ({ ...b, p: by.get(b.key) }))
    .filter((b): b is { key: string; drop: number; p: ManagerDepthPlayer } => !!b.p);
  const cards = [...(starter ? [{ key: starter.key, drop: 0, p: starter }] : []), ...queue];
  const [pick, setPick] = useState<string | null>(null);
  const picked = cards.find((c) => c.key === pick)?.p;
  const mid = (cards.length + (queue.length ? 0 : 1) - 1) / 2;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
      className="rounded-xl bg-black/40 p-2.5" data-testid="depth-fan">
      <p className="text-[10px] font-bold text-white">
        {POSITION_LABELS[slot.ideal] ?? slot.ideal} <span className="font-normal text-white/60">· очередь на позицию</span>
      </p>
      <div className="mt-2 flex items-end justify-center gap-1.5">
        {cards.map((c, i) => (
          <motion.button key={c.key} onClick={() => setPick(pick === c.key ? null : c.key)} data-testid={`fan-${c.key}`}
            initial={{ rotate: 0, x: -i * 40, opacity: 0 }} animate={{ rotate: (i - mid) * 6, x: 0, opacity: 1, y: Math.abs(i - mid) * 3 }}
            transition={{ type: "spring", stiffness: 260, damping: 22, delay: i * 0.05 }}
            className={`flex flex-col items-center gap-0.5 rounded-lg p-0.5 ${pick === c.key ? "bg-white/20 ring-1 ring-white" : ""}`}>
            <Face p={c.p} size="lg" />
            <span className="max-w-[60px] truncate text-[9px] font-bold text-white">{surname(c.p.name)}</span>
            <span className={`text-[9px] font-black ${i === 0 && starter ? "text-white/60" : dropTone(c.drop)}`}>
              {i === 0 && starter ? "основа" : c.drop > 0 ? `−${c.drop}` : c.drop < 0 ? `+${-c.drop} сильнее` : "≈ равен"}
            </span>
          </motion.button>
        ))}
        {queue.length === 0 && (
          <span className="flex flex-col items-center gap-0.5 p-0.5">
            <Face p={undefined} size="lg" />
            <span className="text-[9px] font-bold text-red-200">нет замены</span>
          </span>
        )}
      </div>
      {queue.length === 0 && starter && starter.kind !== "kid" && (
        <p className="mt-1.5 text-center text-[10px] text-red-200">Выпадет {surname(starter.name)} — выйдет дубль. Нужен игрок на эту позицию.</p>
      )}
      <AnimatePresence>{picked && <Detail key={picked.key} p={picked} />}</AnimatePresence>
    </motion.div>
  );
}

/** «Что если травма» for one starter: who comes in and what the XI and the line lose. */
function Injury({ slot, by }: { slot: Placed; by: Map<string, ManagerDepthPlayer> }) {
  const starter = slot.starter ? by.get(slot.starter) : undefined;
  const inj = slot.injury;
  if (!starter || !inj) {
    return <p className="rounded-xl bg-black/40 p-2.5 text-[10px] text-white/70" data-testid="depth-injury">Здесь играет дубль — терять нечего. Лучше найди сюда игрока.</p>;
  }
  const came = (inj.in_key ? by.get(inj.in_key) : undefined) ?? { ...starter, key: "in", kind: "kid", rating: inj.in_rating, name: inj.in_name };
  const xi = inj.xi_before - inj.xi_after;
  const line = inj.line_before - inj.line_after;
  const verdict = inj.kid
    ? { cls: "bg-red-500/15 text-red-200 ring-red-400/40", text: `Замены нет — выйдет дубль. ${surname(starter.name)} незаменим: подстрахуй позицию до старта.` }
    : xi <= 1 && line <= 3
      ? { cls: "bg-emerald-500/15 text-emerald-200 ring-emerald-400/40", text: "Удар держим: замена почти не просаживает состав." }
      : xi <= 3
        ? { cls: "bg-amber-400/15 text-amber-100 ring-amber-300/40", text: "Заметно, но не смертельно: линия ослабнет." }
        : { cls: "bg-red-500/15 text-red-200 ring-red-400/40", text: "Обрыв: такая травма сильно ударит по команде." };
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
      className="flex flex-col gap-2 rounded-xl bg-black/40 p-2.5" data-testid="depth-injury">
      <div className="flex items-center gap-2.5">
        <span className="relative">
          <Face p={starter} size="lg" dim />
          <span className="absolute inset-0 flex items-center justify-center text-2xl">🩹</span>
        </span>
        <span className="min-w-0 flex-1 text-[10px] text-white/70">
          <b className="block truncate text-xs text-white line-through decoration-red-400">{starter.name}</b>
          выбыл — вместо него выйдет
        </span>
        <span className="text-lg text-white/60">→</span>
        <span className="flex flex-col items-center gap-0.5">
          <Face p={came} size="lg" />
          <span className="max-w-[64px] truncate text-[9px] font-bold text-white">{surname(inj.in_name)}</span>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-center">
        <span className="rounded-lg bg-white/5 p-1.5">
          <span className="block text-[9px] text-white/60">Рейтинг XI</span>
          <b className="text-sm text-white">{inj.xi_before} → <span className={dropTone(xi * 3)}>{inj.xi_after}</span></b>
        </span>
        <span className="rounded-lg bg-white/5 p-1.5">
          <span className="block text-[9px] text-white/60">{LINE_TITLE[slot.line]}</span>
          <b className="text-sm text-white">{inj.line_before} → <span className={dropTone(line)}>{inj.line_after}</span></b>
        </span>
      </div>
      <p className={`rounded-lg px-2 py-1.5 text-[10px] ring-1 ${verdict.cls}`}>{verdict.text}</p>
    </motion.div>
  );
}

/** «Расстановка»: the formation on the pitch, every slot a deck of cards
 * (starter on top, reserves behind); a tap fans the deck out with the
 * rating drop at each step, «Проверить на травмы» shows what losing each
 * starter costs. */
function Pitch({ data }: { data: ManagerDepth }) {
  const [open, setOpen] = useState<string | null>(null);
  const [check, setCheck] = useState(false);
  const by = new Map(data.players.map((p) => [p.key, p]));
  const slots = placed(data.slots ?? []);
  const slot = slots.find((s) => s.code === open);
  const named = (s: ManagerDepthSlot) => SHORT_POS[s.ideal] ?? s.ideal;
  const lossOf = (s: ManagerDepthSlot) => (s.injury ? s.injury.xi_before - s.injury.xi_after : 0);
  // the weak spots: a starter nobody backs up, the largest first drop, the costliest injury
  const empty = slots.filter((s) => s.starter && s.backups.length === 0 && by.get(s.starter)?.kind !== "kid");
  const cliff = [...slots].filter((s) => s.backups.length).sort((a, b) => b.backups[0].drop - a.backups[0].drop)[0];
  const worst = [...slots].filter((s) => s.injury).sort((a, b) => lossOf(b) - lossOf(a))[0];
  const bad = check ? !!worst && lossOf(worst) > 3 : empty.length > 0 || (!!cliff && cliff.backups[0].drop > 8);
  return (
    <div className="flex flex-col gap-2">
      <button onClick={() => { setCheck(!check); setOpen(null); }} data-testid="depth-injury-check" aria-pressed={check}
        className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-bold transition active:scale-[0.98] ${
          check ? "bg-red-500 text-white shadow" : "bg-bg-raised text-ink-chalk ring-1 ring-white/10"}`}>
        🩹 {check ? "Режим травм: нажми на карту · выйти" : "Проверить на травмы"}
      </button>
      <div className="relative h-[430px] overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 via-emerald-800 to-emerald-900 shadow-inner" data-testid="depth-pitch">
        <div className="pointer-events-none absolute inset-2 rounded-xl border border-white/15" />
        <div className="pointer-events-none absolute inset-x-2 top-1/2 border-t border-white/10" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute left-1/2 top-2 h-10 w-28 -translate-x-1/2 rounded-b-xl border border-t-0 border-white/15" />
        <div className="pointer-events-none absolute bottom-2 left-1/2 h-10 w-28 -translate-x-1/2 rounded-t-xl border border-b-0 border-white/15" />
        <div className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,transparent_0_38px,rgba(255,255,255,0.035)_38px_76px)]" />
        {check && <div className="pointer-events-none absolute inset-0 bg-red-950/25" />}
        {slots.map((s) => (
          <Deck key={s.code} slot={s} by={by} on={open === s.code} check={check} onTap={() => setOpen(open === s.code ? null : s.code)} />
        ))}
        {/* the opened deck fans out right on the pitch, on the half away from it */}
        <AnimatePresence>
          {slot && (
            <motion.button key="shade" aria-label="Закрыть" onClick={() => setOpen(null)} data-testid="depth-shade"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 z-30 bg-black/55" />
          )}
        </AnimatePresence>
        <AnimatePresence mode="wait">
          {slot && (
            <div key={`${check ? "i" : "f"}${slot.code}`}
              className={`absolute inset-x-2 z-40 max-h-[62%] overflow-y-auto rounded-xl bg-[#07140d]/95 shadow-2xl ring-1 ring-white/15 ${slotY(slot) >= 50 ? "top-2" : "bottom-2"}`}>
              {check ? <Injury slot={slot} by={by} /> : <Fan slot={slot} by={by} />}
            </div>
          )}
        </AnimatePresence>
      </div>
      {!slot && (
        <p className={`rounded-xl px-2.5 py-1.5 text-[10px] ring-1 ${bad ? "bg-red-500/10 text-red-200 ring-red-400/30" : "bg-emerald-500/10 text-emerald-200 ring-emerald-400/30"}`}
          data-testid="depth-summary">
          {check
            ? worst
              ? `Больнее всего потерять: ${by.get(worst.starter ?? "")?.name ?? ""} (${named(worst)}) — рейтинг XI ${worst.injury!.xi_before} → ${worst.injury!.xi_after}. Нажми на игрока.`
              : "В старте пока только дубль."
            : empty.length
              ? `Нет замены у ${empty.length} из ${slots.length}: ${empty.slice(0, 3).map((s) => `${named(s)} (${surname(by.get(s.starter ?? "")?.name ?? "")})`).join(", ")}${empty.length > 3 ? ` и ещё ${empty.length - 3}` : ""} — они с «!». Нажми на колоду — увидишь очередь.`
              : cliff
                ? `Самый большой обрыв: ${named(cliff)} −${cliff.backups[0].drop}. Нажми на колоду — увидишь очередь.`
                : "Нажми на колоду — увидишь очередь на позицию."}
        </p>
      )}
    </div>
  );
}

const STATUS: Record<ManagerDepthPlayer["status"], { name: string; cls: string }> = {
  xi: { name: "основа", cls: "bg-emerald-400/15 text-emerald-300" },
  bench: { name: "скамейка", cls: "bg-sky-400/15 text-sky-300" },
  out: { name: "вне заявки", cls: "bg-white/10 text-ink-mist" },
};

/** «Контракты»: everyone in the squad by lines — the picture, the deal
 * (wage, seasons left, value) and, on a tap, the actions the page passes in
 * (renew, sell, loan, release); the reserve kids folded at the bottom. */
function Contracts({ data, actions }: { data: ManagerDepth; actions?: (p: ManagerDepthPlayer) => ReactNode }) {
  const [kidsOpen, setKidsOpen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const paid = data.players.filter((p) => p.kind !== "kid");
  const kids = data.players.filter((p) => p.kind === "kid");
  const ending = paid.filter((p) => p.seasons_left != null && p.seasons_left <= 0 && p.kind !== "alum");
  return (
    <div className="flex flex-col gap-1.5" data-testid="depth-deals">
      <div className="flex items-baseline justify-between gap-2 px-0.5">
        <h4 className="font-display text-sm font-bold text-ink-chalk">📄 Контракты</h4>
        <span className="truncate text-[10px] text-ink-mist">нажми — продлить, продать, аренда</span>
      </div>
      {ending.length > 0 && (
        <p className="rounded-xl bg-amber-400/10 px-2.5 py-1.5 text-[10px] text-amber-200 ring-1 ring-amber-300/30">
          ⏳ Последний сезон: {ending.map((p) => surname(p.name)).join(", ")} — продли или ищи замену.
        </p>
      )}
      {(["GK", "DEF", "MID", "FWD"] as const).map((line) => {
        const ps = paid.filter((p) => p.line === line);
        if (!ps.length) return null;
        return (
          <div key={line} className="flex flex-col gap-1">
            <p className="px-0.5 pt-1 text-[9px] font-bold uppercase tracking-wide text-ink-mist">{LINE_TITLE[line]} · {ps.length}</p>
            {ps.map((p) => {
              const k = kindOf(p);
              const st = STATUS[p.status];
              const on = open === p.key;
              return (
                <div key={p.key} className={`rounded-xl bg-bg-raised ${on ? "ring-1 ring-white/25" : ""}`} data-testid={`contract-${p.key}`}>
                  <button onClick={() => setOpen(on ? null : p.key)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left">
                    <Face p={p} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1">
                        <span className="truncate text-[11px] font-bold text-ink-chalk">{p.flag && p.kind === "alum" ? `${p.flag} ` : ""}{p.name}</span>
                        {p.role === 2 && <span className="text-[9px]" title="обещана основа">⭐</span>}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[9px]">
                        <span className="font-mono text-ink-mist">{p.position}</span>
                        <span className="rounded px-1 font-bold" style={{ background: `${k.color}26`, color: k.color }}>
                          {p.source === "free" ? "Свободный агент" : p.label}{p.auto ? " · авто" : ""}
                        </span>
                        <span className={`rounded px-1 font-semibold ${st.cls}`}>{st.name}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      <b className="text-[10px] text-ink-chalk">{p.wage > 0 ? eur(p.wage) : p.coins > 0 ? `${p.coins} мон.` : "—"}</b>
                      {p.seasons_left == null ? <span className="text-[9px] text-ink-mist">свой</span> : <Pips left={p.seasons_left} />}
                    </span>
                  </button>
                  <AnimatePresence>
                    {on && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                        <div className="flex flex-col gap-1.5 border-t border-white/5 px-2 pb-2 pt-1.5" data-testid="contract-open">
                          <p className="text-[10px] text-ink-mist">
                            {p.age ? `${p.age} лет · ` : ""}стоимость <b className="text-ink-chalk">{p.value > 0 ? eur(p.value) : "—"}</b>
                            {p.seasons_left != null && <> · {p.kind === "alum" ? `карьера ещё ${p.seasons_left} сез.` : p.seasons_left <= 0 ? "последний сезон" : `контракт ещё ${p.seasons_left} сез.`}</>}
                            {!!p.bonus?.goal_bonus && <> · ⚽ за гол/пас {p.kind === "live" ? `${p.bonus.goal_bonus} мон.` : eur(p.bonus.goal_bonus)}</>}
                            {!!p.bonus?.promo_bonus && <> · 🚀 за повышение {p.kind === "live" ? `${p.bonus.promo_bonus} мон.` : eur(p.bonus.promo_bonus)}</>}
                          </p>
                          {p.role === 2 && <p className="text-[10px] text-amber-200">⭐ Обещано место в основе — без старта он быстро обидится.</p>}
                          {actions?.(p)}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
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

/** «Состав»: the squad as a depth chart on the pitch (who starts, who backs
 * up, the injury check) and under it every contract with its actions; the
 * wage bill and owned vs loaned value between them. `actions` renders a
 * player's buttons (the page owns the mutations and the forms). */
export default function SquadDepth({ rating, actions }: { rating?: number; actions?: (p: ManagerDepthPlayer) => ReactNode }) {
  const { data } = useQuery({ queryKey: ["manager", "depth"], queryFn: fetchManagerDepth });
  if (!data) return null;
  const t = data.totals;
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl bg-bg-surface p-3" data-testid="squad-depth">
      <div className="flex items-center gap-2">
        <MIcon code="squad_depth" emoji="📊" className="h-9 w-9" emojiClass="text-2xl" />
        <span className="min-w-0 flex-1">
          <h3 className="font-display text-body font-bold text-ink-chalk">Состав · {data.formation}</h3>
          <p className="truncate text-[10px] leading-tight text-ink-mist">Схему выбирает {data.coach}</p>
        </span>
        {rating != null && <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-ink-chalk">рейтинг {rating}</span>}
        <span className="shrink-0 rounded-full bg-bg-raised px-2 py-0.5 text-[10px] font-bold text-ink-chalk" title="игроков в заявке">{t.count}/{t.squad_max}</span>
      </div>

      <Pitch data={data} />

      <div className="grid grid-cols-3 gap-1.5 text-center" data-testid="depth-totals">
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-ink-chalk">{eur(t.wages)}</b><span className="text-[9px] text-ink-mist">зарплаты/сезон{t.coins ? ` + ${t.coins} мон.` : ""}</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-emerald-300">{eur(t.owned_value)}</b><span className="text-[9px] text-ink-mist">свои игроки</span></span>
        <span className="rounded-xl bg-black/25 p-1.5"><b className="block text-xs text-orange-300">{eur(t.loaned_value)}</b><span className="text-[9px] text-ink-mist">в аренде{t.loans ? ` · ${t.loans}` : ""}</span></span>
      </div>

      <Contracts data={data} actions={actions} />
    </section>
  );
}
