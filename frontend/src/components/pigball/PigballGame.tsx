/** «Хрюкбол» on the screen: the landscape box (a real rotation when the phone
 * can do it, a CSS one when it can't), the loading, the controls and the HUD
 * over the canvas, the final whistle. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { enterImmersive } from "@/lib/immersive";

import { loadMatchAssets } from "./assets";
import { DuelLink, type DuelState } from "./duel";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "./sfx";
import Controls from "./Controls";
import Scoreboard from "./Scoreboard";
import { BRAND_DISPLAY, BRAND_FONT, FLOODLIGHT, HUD_SKIN } from "./hudSkin";
import { AWAY, CHARGE_FULL_MS as CHARGE_MS, HOME, MatchGame, type GameEnd, type Hud } from "./game";
import { BREEDS, type Breed } from "./squad";
import { drawShareCard, featsLine, shareCard } from "./shareCard";
import type { PigLeague, PigTask } from "@/api/games";
import { ARENAS, saveArena, savedArena, type Arena } from "./stadium";
import VictoryChoir from "@/components/common/VictoryChoir";
import { useMatchGuardStore } from "@/store/matchGuardStore";

/** The sides, by who plays: piglets and boars, or footballers. */
const SIDES: Record<Breed, { home: string; away: string; homeIcon: string; awayIcon: string }> = {
  pigs: { home: "Пятачки", away: "Кабаны", homeIcon: "🐷", awayIcon: "🐗" },
  people: { home: "VICTOR FC", away: "Соперник", homeIcon: "⚽", awayIcon: "⚽" },
  wolves: { home: "Волчата", away: "Серые", homeIcon: "🐺", awayIcon: "🐺" },
  sharks: { home: "Акулы", away: "Барракуды", homeIcon: "🦈", awayIcon: "🦈" },
  bees: { home: "Пчёлки", away: "Осы", homeIcon: "🐝", awayIcon: "🐝" },
  girls: { home: "Лючии", away: "Сирены", homeIcon: "🌴", awayIcon: "🌴" },
  penaldo: { home: "Пеналду", away: "Двойники", homeIcon: "🐐", awayIcon: "🐐" },
  blondes: { home: "Блондинки", away: "Звёздочки", homeIcon: "👱‍♀️", awayIcon: "👱‍♀️" },
  paras: { home: "Десант", away: "Спецназ", homeIcon: "🪂", awayIcon: "🪂" },
  bears: { home: "Мишки", away: "Умки", homeIcon: "🐻‍❄️", awayIcon: "🐻‍❄️" },
  ninjas: { home: "Ниндзя", away: "Тени", homeIcon: "🥷", awayIcon: "🥷" },
};
/** A mixed side (ours picked man by man; theirs drawn by the seed). */
const MIXED = { home: "Сборная", away: "Соперник", homeIcon: "⭐", awayIcon: "⚽" };
const ICON: Record<Breed, string> = { pigs: "🐷", people: "⚽", wolves: "🐺", sharks: "🦈", bees: "🐝", girls: "🌴", penaldo: "🐐", blondes: "👱‍♀️", paras: "🪂", bears: "🐻‍❄️", ninjas: "🥷" };
const NAME: Record<Breed, string> = { pigs: "Поросята", people: "Футболисты", wolves: "Волчата", sharks: "Акулы", bees: "Пчёлки", girls: "Лючия", penaldo: "Пеналду", blondes: "Блондинки", paras: "Десантники", bears: "Мишки", ninjas: "Ниндзя" };
const ROLES = ["Вратарь", "Защитник", "Левый", "Правый"];
/** Our four, keeper first: each a pig, a footballer or a wolf cub. */
const LINEUP_KEY = "pigball.lineup";
const BREED_KEY = "pigball.breed";
const asBreed = (b: string | null): Breed => (b === "people" || b === "wolves" || b === "sharks" || b === "bees" || b === "girls" || b === "penaldo" || b === "blondes" || b === "paras" || b === "bears" || b === "ninjas" ? b : "pigs");
/** Theirs picked by hand (absent: drawn, see `theirLineup`). */
const RIVALS_KEY = "pigball.rivals";
/** The New Year hats on or off (when bought). */
const HATS_KEY = "pigball.hats";
const savedRivals = (): Breed[] | null => {
  try {
    const l = localStorage.getItem(RIVALS_KEY)?.split(",");
    return l?.length === 4 ? l.map(asBreed) : null;
  } catch { return null; }
};
const savedLineup = (): Breed[] => {
  try {
    const l = localStorage.getItem(LINEUP_KEY)?.split(",");
    if (l?.length === 4) return l.map(asBreed);
    // Before the lineup: the one breed picked for the whole side.
    const b = asBreed(localStorage.getItem(BREED_KEY));
    return [b, b, b, b];
  } catch { return ["pigs", "pigs", "pigs", "pigs"]; }
};
/** All of one breed: that breed, else null (mixed). */
const oneBreed = (l: Breed[]): Breed | null => (l.every((b) => b === l[0]) ? l[0] : null);
/** Theirs: the same breed as ours when ours are all one (piglets meet boars), else a mix by the seed. */
const theirLineup = (mine: Breed[], seed: number): Breed[] => {
  const one = oneBreed(mine);
  return [0, 1, 2, 3].map((k) => one ?? BREEDS[((seed * 7 + k * 13) >>> 0) % BREEDS.length]);
};

const LEVELS = ["Лёгкий", "Обычный", "Сложный"];
const LEVEL_KEY = "pigball.level";
const savedLevel = (): 0 | 1 | 2 => {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    // «Лёгкий» is gone: a saved one plays «Обычный».
    return v === "2" ? 2 : 1;
  } catch { return 1; }
};

/** Wins in a row: each one makes the boars a little angrier (up to five). */
const STREAK_KEY = "pigball.streak";
const savedStreak = (): number => {
  try {
    const v = Number(localStorage.getItem(STREAK_KEY));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch { return 0; }
};
const MAX_ANGER = 5;

function Streak({ n, pigs = true }: { n: number; pigs?: boolean }) {
  if (n <= 0) return null;
  return (
    <div style={{ marginTop: 8, fontSize: 13, fontWeight: 800, color: "#ff5c2a" }}>
      Серия побед: {n} 🔥 {n >= 1 && <span style={{ fontWeight: 600, opacity: 0.8 }}>· {pigs ? "кабаны злее" : "соперник злее"} (+{Math.min(n, MAX_ANGER)})</span>}
    </div>
  );
}

type Box = { w: number; h: number; rotated: boolean; top?: number };

const measure = (flat = false): Box => {
  const vw = window.innerWidth, vh = window.innerHeight;
  // The local stand in a narrow pane: a phone on its side, as wide as the pane.
  if (flat && vh > vw) {
    const h = Math.round((vw * 390) / 844);
    return { w: vw, h, rotated: false, top: Math.round((vh - h) / 2) };
  }
  return vh > vw ? { w: vh, h: vw, rotated: true } : { w: vw, h: vh, rotated: false };
};

/** A touch in the box's own axes: rotated 90° clockwise, its x runs down the screen. */
const toBox = (box: Box, x: number, y: number) => (box.rotated ? { x: y, y: window.innerWidth - x } : { x, y: y - (box.top ?? 0) });

/** What the rewarded matches look like for the player, and the button to buy one more. */
export type Rewards = { text: string; buy: string | null; onBuy: () => void; busy: boolean };

function RewardsLine({ rewards, dark }: { rewards?: Rewards; dark?: boolean }) {
  if (!rewards) return null;
  return (
    <div style={{ marginTop: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, flexWrap: "wrap", fontSize: 11.5, fontWeight: 700 }}>
      {rewards.buy && (
        <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ padding: "6px 10px", borderRadius: 9, border: 0, fontSize: 12, fontWeight: 800, background: dark ? "rgba(255,255,255,.2)" : "rgba(62,209,126,.14)", color: dark ? "#fff" : "#3ed17e", boxShadow: dark ? "none" : "inset 0 0 0 1px rgba(62,209,126,.5)", opacity: rewards.busy ? 0.6 : 1 }}>
          {rewards.busy ? "Покупка…" : rewards.buy}
        </button>
      )}
    </div>
  );
}

/** The league in one line: this stage's rival, the ladder, the cup. */
function LeagueLine({ stage, size, cups, cupCoins, cupPaid }: { stage: number; size: number; cups: number; cupCoins: number; cupPaid: boolean }) {
  const level = LEVELS[leagueLevel(stage)];
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: "flex", gap: 3, justifyContent: "center" }}>
        {Array.from({ length: size }, (_, k) => (
          <span key={k} title={LEAGUE_RIVALS[k]} style={{ width: 22, height: 22, borderRadius: 6, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, background: k < stage ? "#2bb673" : k === stage ? UI_GREEN : UI_RAISED, color: k === stage ? UI_BASE : UI_INK }}>
            {k === size - 1 ? "🏆" : k < stage ? "✓" : k + 1}
          </span>
        ))}
      </div>
      <div style={{ fontSize: 11.5, marginTop: 4, lineHeight: 1.3 }}>
        Матч {stage + 1} из {size}: <b>«{LEAGUE_RIVALS[stage % LEAGUE_RIVALS.length]}»</b> · {level.toLowerCase()}
        <br />Победа — следующий соперник, после {size}-й — кубок{cupPaid ? " (награда за кубок на этой неделе уже получена)" : ` и +${cupCoins} монет`}{cups ? ` · кубков: ${cups}` : ""}
      </div>
    </div>
  );
}

// The start screen in the app's own look (tailwind `bg-*`, `ink-*`, `accent`, `floodlight`): dark
// surfaces, chalk ink, the pitch green for what is chosen.
const UI_BASE = "#07090a", UI_SURFACE = "#10140f", UI_RAISED = "#1a2119", UI_INK = "#f3f6f2", UI_MIST = "#8a968e", UI_GREEN = "#3ed17e", UI_LINE = "rgba(255,255,255,.08)";
/** The start screen is laid out at this size and scaled to whatever landscape box it gets. */
const INTRO_W = 780, INTRO_H = 360;
const ICON_BTN: CSSProperties = { width: 46, height: 46, flex: "none", borderRadius: 14, border: `1px solid ${UI_LINE}`, background: UI_SURFACE, color: UI_INK, fontSize: 19, fontWeight: 800 };
/** The shop stands out: warm gold among the dark buttons. */
const SHOP_BTN: CSSProperties = { ...ICON_BTN, border: 0, background: "linear-gradient(180deg, #ffd23f, #ff9f1a)", boxShadow: "0 4px 14px rgba(255,170,30,.35)", fontSize: 21 };
const CARD: CSSProperties = { padding: "12px 14px", borderRadius: 18, background: UI_SURFACE, border: `1px solid ${UI_LINE}`, boxShadow: "0 12px 30px rgba(0,0,0,.45)", textAlign: "center", minWidth: 0 };
const ARROW: CSSProperties = { width: 34, height: 34, borderRadius: 17, border: 0, background: "rgba(7,9,10,.45)", color: "#fff", fontSize: 22, fontWeight: 700, lineHeight: 1 };
const PLAY: CSSProperties = { padding: "12px 10px", borderRadius: 14, border: 0, fontSize: 16, letterSpacing: 1, textTransform: "uppercase", fontFamily: "'Benzin', 'Manrope', system-ui, sans-serif", background: "linear-gradient(90deg, #22d3c4 0%, #3ed17e 55%, #c6e63a 100%)", color: "#07090a", boxShadow: "0 8px 24px rgba(62,209,126,.3)" };
const SECOND: CSSProperties = { padding: "8px 8px", borderRadius: 12, border: "1px solid rgba(255,255,255,.08)", fontSize: 12.5, fontWeight: 700, background: "#1a2119", color: "#f3f6f2", whiteSpace: "nowrap" };
const CARD_TITLE: CSSProperties = { fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", color: UI_MIST, textAlign: "left" };

/** A sheet over the start screen (help, the shop): a white card with a title and «Готово». */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 10, background: "rgba(0,0,0,.6)", color: UI_INK, fontFamily: BRAND_FONT }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 640, maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: "12px 14px", borderRadius: 18, background: UI_SURFACE, border: `1px solid ${UI_LINE}`, boxShadow: "0 12px 34px rgba(0,0,0,.5)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <b style={{ fontSize: 15 }}>{title}</b>
          <button type="button" onClick={onClose} style={{ padding: "5px 12px", borderRadius: 9, border: 0, background: UI_RAISED, color: UI_INK, fontWeight: 700 }}>Готово</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ShopItem({ icon, title, note, price, busy, onBuy, tint }: { icon: string; title: string; note: string; price: string | null; busy: boolean; onBuy?: () => void; tint: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 9px", borderRadius: 12, background: UI_RAISED }}>
      <span style={{ fontSize: 24 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
        <div style={{ fontSize: 12.5, fontWeight: 900 }}>{title}</div>
        <div style={{ fontSize: 10.5, color: UI_MIST }}>{note}</div>
      </div>
      {price && (
        <button type="button" disabled={busy || !onBuy} onClick={onBuy} style={{ padding: "6px 10px", borderRadius: 10, border: 0, fontSize: 12, fontWeight: 900, background: tint, color: "#fff", opacity: busy || !onBuy ? 0.55 : 1, whiteSpace: "nowrap" }}>
          {busy ? "…" : price}
        </button>
      )}
    </div>
  );
}

const TIER_ICON = ["🥉", "🥈", "🥇", "💠", "💎"];
const TIER_TINT = ["#c98d4b", "#9aa7b5", "#e3b21a", "#3fb6c9", "#7b6cff"];

function timeLeft(iso: string): string {
  const ms = Math.max(0, new Date(iso).getTime() - Date.now());
  const h = Math.floor(ms / 3_600_000), d = Math.floor(h / 24);
  return d > 0 ? `${d} д ${h % 24} ч` : `${h} ч ${Math.floor((ms % 3_600_000) / 60_000)} мин`;
}

/** «Лиги недели»: his division, this week's group with the zones up and down, last week's result. */
function WeeklyPanel({ weekly, onClose }: { weekly: NonNullable<ProgressHooks["weekly"]>; onClose: () => void }) {
  const lg = weekly.league, res = lg.result;
  const tierName = (t: number) => `${TIER_ICON[t]} ${lg.tiers[t]}`;
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 10, background: "rgba(0,0,0,.6)", color: UI_INK, fontFamily: BRAND_FONT }}>
      <div style={{ width: "100%", maxWidth: 680, maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: "10px 12px", borderRadius: 18, background: UI_SURFACE, border: `1px solid ${UI_LINE}`, boxShadow: "0 12px 34px rgba(0,0,0,.5)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <b style={{ fontSize: 15 }}>Лига недели: <span style={{ color: TIER_TINT[lg.tier] }}>{tierName(lg.tier)}</span></b>
          <button type="button" onClick={onClose} style={{ padding: "5px 12px", borderRadius: 9, border: 0, background: UI_RAISED, color: UI_INK, fontWeight: 700 }}>Готово</button>
        </div>
        <div style={{ display: "flex", gap: 4, margin: "6px 0", flexWrap: "wrap" }}>
          {lg.tiers.map((_, t) => (
            <span key={t} style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 800, background: t === lg.tier ? TIER_TINT[t] : UI_RAISED, color: t === lg.tier ? "#fff" : UI_INK, opacity: t === lg.tier ? 1 : 0.7 }}>{tierName(t)}</span>
          ))}
        </div>
        {res && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 9px", borderRadius: 11, background: res.move > 0 ? "rgba(62,209,126,.14)" : res.move < 0 ? "rgba(255,90,90,.12)" : "rgba(198,230,58,.1)", fontSize: 12, marginBottom: 6 }}>
            <div style={{ flex: 1 }}>
              <b>Итоги прошлой недели: {res.place}-е место</b> · {res.points} очков
              <br />{res.move > 0 ? `⬆️ Повышение: ${tierName(res.tier + 1)}!` : res.move < 0 ? `⬇️ Вылет: ${tierName(res.tier - 1)}` : `Остаёшься: ${tierName(res.tier)}`}
            </div>
            <button type="button" disabled={weekly.claiming} onClick={weekly.onClaim} style={{ padding: "6px 10px", borderRadius: 9, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 900, fontSize: 12, opacity: weekly.claiming ? 0.6 : 1, whiteSpace: "nowrap" }}>
              {res.prize > 0 ? `Забрать +${res.prize} 🪙` : "Понятно"}
            </button>
          </div>
        )}
        <div style={{ fontSize: 11.5, opacity: 0.8, marginBottom: 6, lineHeight: 1.35 }}>
          Каждый матч до конца — +{lg.points_per_match} очков. До конца недели {timeLeft(lg.ends_at)}. Лучшие в группе поднимаются в лигу выше, последние вылетают ниже.
          {" "}Призы: {lg.prizes.map((p, i) => `${i + 1}-е — ${p}`).join(", ")} 🪙
        </div>
        {lg.table.length === 0 ? (
          <div style={{ padding: 14, borderRadius: 11, background: UI_RAISED, fontSize: 12.5, fontWeight: 700 }}>Сыграй матч до конца — и попадёшь в группу этой недели (до {lg.group_size} игроков).</div>
        ) : (
          <div style={{ display: "grid", gap: 2 }}>
            {lg.table.map((r) => (
              <div key={r.place} style={{ display: "grid", gridTemplateColumns: "26px 1fr auto auto", gap: 8, alignItems: "center", padding: "4px 8px", borderRadius: 8, fontSize: 12,
                background: r.me ? "rgba(62,209,126,.22)" : r.zone === "up" ? "rgba(62,209,126,.08)" : r.zone === "down" ? "rgba(255,90,90,.1)" : UI_RAISED, fontWeight: r.me ? 900 : 600 }}>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{r.zone === "up" ? "⬆" : r.zone === "down" ? "⬇" : ""}{r.place}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left" }}>{r.name}{r.me ? " (ты)" : ""}</span>
                <span style={{ opacity: 0.6, fontSize: 11 }}>{r.matches} м.</span>
                <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 900 }}>{r.points}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const FEAT_NAMES: [string, string][] = [["bicycle", "🚲 Через себя"], ["fish", "🐟 Рыбкой"], ["rainbow", "🌈 Радуга"], ["heel", "👠 Пяткой"], ["barge", "💪 Плечом"]];

/** «Задания»: a task a player («Забей N голов суперударом …»), and the counters of the feats. */
function TasksPanel({ progress, onClose }: { progress: ProgressHooks; onClose: () => void }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 10, background: "rgba(0,0,0,.6)", color: UI_INK, fontFamily: BRAND_FONT }}>
      <div style={{ width: "100%", maxWidth: 680, maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: "10px 12px", borderRadius: 18, background: UI_SURFACE, border: `1px solid ${UI_LINE}`, boxShadow: "0 12px 34px rgba(0,0,0,.5)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <b style={{ fontSize: 15 }}>🎯 Задания и рекорды</b>
          <button type="button" onClick={onClose} style={{ padding: "5px 12px", borderRadius: 9, border: 0, background: UI_RAISED, color: UI_INK, fontWeight: 700 }}>Готово</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, margin: "6px 0" }}>
          {FEAT_NAMES.map(([k, name]) => (
            <span key={k} style={{ padding: "3px 8px", borderRadius: 999, background: UI_RAISED, fontSize: 11, fontWeight: 800 }}>{name}: {progress.feats[k] ?? 0}</span>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 6 }}>
          {progress.tasks.map((t) => {
            const b = t.breed as Breed;
            const share = Math.min(1, t.goals / t.target);
            return (
              <div key={t.breed} style={{ padding: "6px 8px", borderRadius: 11, background: t.claimable ? "rgba(198,230,58,.12)" : UI_RAISED, fontSize: 11.5 }}>
                <div style={{ fontWeight: 800 }}>{ICON[b] ?? "⚽"} «{t.super}» {t.done ? "✅" : `· ступень ${t.tier}/${t.tiers}`}</div>
                <div style={{ opacity: 0.8 }}>{t.done ? `Все ступени пройдены · голов: ${t.goals}` : `Забей ${t.target} голов суперударом «${t.super}»`}</div>
                {!t.done && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
                    <div style={{ flex: 1, height: 6, borderRadius: 3, background: "rgba(255,255,255,.1)", overflow: "hidden" }}>
                      <div style={{ width: `${share * 100}%`, height: "100%", background: t.claimable ? "#ffb800" : "#1fb6d6" }} />
                    </div>
                    <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{Math.min(t.goals, t.target)}/{t.target}</span>
                    {t.claimable && (
                      <button type="button" disabled={progress.claiming} onClick={() => progress.onClaim(t.breed)} style={{ padding: "3px 8px", borderRadius: 8, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 900, fontSize: 11, opacity: progress.claiming ? 0.6 : 1 }}>+{t.reward} 🪙</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div style={{ fontSize: 10.5, opacity: 0.65, marginTop: 6 }}>Суперудар заряжается пасами, отборами и курицей. Голы считаются в матчах до конца, кроме игры с другом.</div>
      </div>
    </div>
  );
}

function Final({ end, pigs, reward, rewards, streak, onAgain, onExit, onShare }: { end: GameEnd; pigs: boolean; reward?: string | null; rewards?: Rewards; streak: number; onAgain: () => void; onExit: () => void; onShare?: () => void }) {
  const t = end.me ? [end.s.teams[1], end.s.teams[0]] : end.s.teams;
  const won = end.g0 > end.g1, draw = end.g0 === end.g1;
  const poss = t[0].possTicks + t[1].possTicks || 1;
  // One line a stat: ours, the name, theirs — the better side lit.
  const row = (name: string, a: number, b: number, show = (v: number) => String(v)) => (
    <div key={name} style={{ display: "grid", gridTemplateColumns: "44px 1fr 44px", alignItems: "center", padding: "2px 0", fontSize: 12 }}>
      <b style={{ textAlign: "left", color: a > b ? "#ffd23f" : "#fff" }}>{show(a)}</b>
      <span style={{ opacity: 0.7 }}>{name}</span>
      <b style={{ textAlign: "right", color: b > a ? "#ffd23f" : "#fff" }}>{show(b)}</b>
    </div>
  );
  const feats = featsLine(end.feats);
  const btn = { padding: "10px 8px", borderRadius: 11, border: 0, fontWeight: 800, fontSize: 14 } as const;
  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(8,20,40,.55)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", padding: 8, boxSizing: "border-box" }}>
      <div style={{ width: 560, maxWidth: "100%", maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: 14, borderRadius: 18, background: "linear-gradient(160deg, rgba(31,182,214,.96), rgba(18,60,110,.97))", boxShadow: "0 8px 30px rgba(0,0,0,.45)", display: "flex", flexWrap: "wrap", gap: 14, alignItems: "stretch" }}>
        {won && <VictoryChoir />}
        <div style={{ flex: "1 1 220px", textAlign: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <div style={{ fontSize: 15, fontWeight: 900, color: won ? "#ffd23f" : draw ? "#fff" : "#ffb3c6", letterSpacing: 0.3 }}>{won ? (pigs ? "Хрю-победа!" : "Победа!") : draw ? "Ничья" : pigs ? "Кабаны сильнее" : "Соперник сильнее"}</div>
          <div style={{ fontSize: 40, fontWeight: 900, lineHeight: 1.05, margin: "2px 0" }}>{end.g0} : {end.g1}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11, fontWeight: 700, opacity: 0.85, marginBottom: 6 }}>
            <span style={{ textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{end.home}</span>
            <span style={{ textAlign: "right", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{end.away}</span>
          </div>
          {row("Удары", t[0].shots, t[1].shots)}
          {row("Сейвы", t[0].saves, t[1].saves)}
          {row("Владение", Math.round((t[0].possTicks / poss) * 100), Math.round((t[1].possTicks / poss) * 100), (v) => `${v}%`)}
          {row("Отборы", t[0].tackles, t[1].tackles)}
        </div>
        <div style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 8, textAlign: "center" }}>
          {reward && <div style={{ fontSize: 13, fontWeight: 800, color: "#ffd23f" }}>{reward}</div>}
          {won && streak > 0 && (
            <div style={{ alignSelf: "center", padding: "4px 10px", borderRadius: 999, background: "rgba(8,20,40,.35)", fontSize: 12, fontWeight: 800 }}>
              🔥 Серия побед: {streak} <span style={{ fontWeight: 600, opacity: 0.75 }}>· {pigs ? "кабаны" : "соперник"} злее (+{Math.min(streak, MAX_ANGER)})</span>
            </div>
          )}
          {!won && streak === 0 && <div style={{ fontSize: 12, opacity: 0.8 }}>Серия побед прервана</div>}
          {feats && (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 5 }}>
              {feats.split(" · ").map((f) => <span key={f} style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(8,20,40,.35)", color: "#ffd23f", fontSize: 11, fontWeight: 800 }}>✨ {f}</span>)}
            </div>
          )}
          <RewardsLine rewards={rewards} dark />
          <div style={{ display: "grid", gridTemplateColumns: onShare ? "auto 1fr 1fr" : "1fr 1fr", gap: 8, marginTop: 2 }}>
            {onShare && <button type="button" onClick={onShare} aria-label="Поделиться счётом" title="Поделиться счётом" style={{ ...btn, width: 44, background: "rgba(255,255,255,.2)", color: "#fff" }}>📸</button>}
            <button type="button" onClick={onExit} style={{ ...btn, background: "rgba(255,255,255,.18)", color: "#fff" }}>Выйти</button>
            <button type="button" onClick={onAgain} style={{ ...btn, background: "#ffd23f", color: "#3a2200" }}>Ещё матч</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** «Удар с ноги» bought for Stars: how many the player has, the buy button. */
export type Kicks = { have: number; perMatch: number; buy: string | null; onBuy: () => void; busy: boolean };

/** «Удар с ноги» in the «Купить» row: how many there are, and one more for Stars. */
/** `onKickOff` may resolve to the bought kicks the server gave this match; `onFullTime` gets how many were used
 * and what the phone saw (not in a match with a friend's league: nothing). */
type Props = { onExit: () => void; demo?: boolean; auto?: boolean; flat?: boolean; onGame?: (g: MatchGame) => void;
  onKickOff?: (o: KickOff) => Promise<number> | void; onFullTime?: (kicksUsed: number, report?: MatchReport) => void;
  /** Progress, the league, the trial player and the extras for Stars (from the status). */
  progress?: ProgressHooks; reward?: string | null; rewards?: Rewards; kicks?: Kicks; arena?: Arena; breed?: Breed;
  /** Paid grounds not bought yet: their price in ⭐ (0 while it isn't known); a tap buys. */
  locked?: Partial<Record<Arena, number>>; onBuyArena?: (a: Arena) => void; arenaBusy?: boolean;
  /** Paid players not bought yet: their price in ⭐ (0 while it isn't known); never in our lineup, a chip buys. */
  lockedBreeds?: Partial<Record<Breed, number>>; onBuyBreed?: (b: Breed) => void; breedBusy?: boolean;
  /** «С другом»: a room for two (`create`), a friend's invite (`joinCode` → `join`), sharing the link. */
  duel?: DuelHooks };

export type KickOff = { league: boolean; trial: Breed | null };
export type MatchReport = { won: boolean; supers: Record<string, number>; feats: Record<string, number> };

/** The page's side of the progress (fergie_progress.py). */
export type ProgressHooks = {
  league: { stage: number; size: number; cups: number; cupCoins: number; cupPaid: boolean };
  tasks: PigTask[];
  feats: Record<string, number>;
  onClaim: (breed: string) => void;
  claiming: boolean;
  /** Today's free paid player (its match still to play), or null. */
  trial: Breed | null;
  /** «Вся банда» for Stars (null: not sold). */
  gang: { stars: number; onBuy: () => void } | null;
  /** The New Year hats: owned, or on sale for Stars, or neither (null). */
  hats: { owned: boolean; stars: number; onBuy: () => void } | null;
  /** The weekly league of players (null: still loading or off). */
  weekly?: { league: PigLeague; onClaim: () => void; claiming: boolean } | null;
};

/** The league's rivals, one a stage, sharper and sharper. */
const LEAGUE_RIVALS = ["Дворовые хрюши", "Бородавочники", "Хряки из Хрюкино", "Пятачок-Сити", "Кабаны-гвардейцы", "Королевские вепри", "Легенды Хрюкбола"];
const leagueLevel = (stage: number): 0 | 1 | 2 => (stage < 5 ? 1 : 2);
const leagueAnger = (stage: number) => Math.max(0, stage - 4) * 2;

/** What the page gives for a match with a friend (the server side: `pigball_duel_service.py`). */
export type DuelHooks = {
  name: string;
  create: () => Promise<{ code: string; ticket: string; side: 0 | 1 }>;
  join: (code: string) => Promise<{ code: string; ticket: string; side: 0 | 1; host_name: string }>;
  /** The invite link for this room (t.me/<bot>?startapp=pigball_<code>), or null when unknown. */
  linkOf: (code: string) => string | null;
  share: (link: string) => void;
  /** Opened by a friend's invite: this room's code. */
  joinCode?: string | null;
};

/** A computer (a mouse, no touch screen): the hint speaks of the keys, not the buttons. */
const KEYBOARD = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches && !("ontouchstart" in window);

export default function PigballGame({ onExit, demo = false, auto = false, flat = false, onGame, onKickOff, onFullTime, reward, rewards, kicks, arena: forced, breed: forcedBreed, locked, onBuyArena, arenaBusy, lockedBreeds, onBuyBreed, breedBusy, duel, progress }: Props) {
  const [box, setBox] = useState<Box>(() => measure(flat));
  const [stage, setStage] = useState<"intro" | "loading" | "play" | "end">(demo || auto ? "loading" : "intro");
  // A match on: Telegram's «Назад» (or the edge swipe beside the stick) asks before leaving it.
  useEffect(() => {
    if (stage !== "play" || demo) return;
    useMatchGuardStore.getState().activate("Матч ещё идёт — если выйдешь, он не засчитается.");
    return () => useMatchGuardStore.getState().deactivate();
  }, [stage, demo]);
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState(false);
  const [game, setGame] = useState<MatchGame | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [message, setMessage] = useState<{ text: string; big: boolean; goal?: boolean; id: number } | null>(null);
  // The commentator's last line.
  const [comment, setComment] = useState<{ text: string; id: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [music, setMusic] = useState(musicEnabled);
  const toggleMusic = () => {
    const on = !music;
    setMusic(on);
    setMusicEnabled(on);
    if (on) startMusic(); else stopMusic();
  };
  const [end, setEnd] = useState<GameEnd | null>(null);
  const [seed, setSeed] = useState(() => (Date.now() >>> 3) & 0xffffff);
  const [level, setLevel] = useState(savedLevel);
  const [streak, setStreak] = useState(savedStreak);
  const [arena, setArena] = useState<Arena>(() => forced ?? savedArena());
  const [picked, setMine] = useState<Breed[]>(() => (forcedBreed ? [forcedBreed, forcedBreed, forcedBreed, forcedBreed] : savedLineup()));
  const pickLineup = (l: Breed[]) => { setMine(l); try { localStorage.setItem(LINEUP_KEY, l.join(",")); } catch { /* not remembered */ } };
  const owns = (b: Breed) => lockedBreeds?.[b] === undefined || progress?.trial === b;
  // A paid player not (or no longer) owned plays as a piglet.
  const mine = picked.map((b) => (owns(b) ? b : "pigs"));
  /** A tap on a man: the next breed he owns. */
  const cycleMan = (k: number) => {
    let n = BREEDS.indexOf(mine[k]);
    do n = (n + 1) % BREEDS.length; while (!owns(BREEDS[n]));
    pickLineup(mine.map((b, j) => (j === k ? BREEDS[n] : b)));
  };
  /** Theirs by hand, or null: drawn (the same breed as ours when ours are all one, else a mix). */
  const [rivals, setRivals] = useState<Breed[] | null>(() => (forcedBreed ? null : savedRivals()));
  const pickRivals = (l: Breed[] | null) => {
    setRivals(l);
    try { if (l) localStorage.setItem(RIVALS_KEY, l.join(",")); else localStorage.removeItem(RIVALS_KEY); } catch { /* not remembered */ }
  };
  const theirs = rivals ?? theirLineup(mine, seed);
  const cycleRival = (k: number) => pickRivals(theirs.map((b, j) => (j === k ? BREEDS[(BREEDS.indexOf(b) + 1) % BREEDS.length] : b)));
  const breed = oneBreed(mine);
  const rivalBreed = oneBreed(theirs);
  const [help, setHelp] = useState(false);
  // «Лига»: the next league match instead of a friendly; «Задания» open over the intro.
  const [league, setLeague] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  // Anything to sell on the start screen: the 🛒 button opens it all in one sheet.
  const shopping = !!((lockedBreeds && Object.keys(lockedBreeds).length > 0) || progress?.gang || progress?.hats || (kicks && (kicks.buy || kicks.have > 0)));
  const inLeague = league && !!progress;
  const lgStage = progress?.league.stage ?? 0;
  const [hatsOn, setHatsOn] = useState(() => { try { return localStorage.getItem(HATS_KEY) !== "off"; } catch { return true; } });
  const toggleHats = () => { const on = !hatsOn; setHatsOn(on); try { localStorage.setItem(HATS_KEY, on ? "on" : "off"); } catch { /* not remembered */ } };
  const SETUP = {
    home: breed ? SIDES[breed].home : MIXED.home, homeIcon: breed ? SIDES[breed].homeIcon : MIXED.homeIcon,
    away: inLeague ? LEAGUE_RIVALS[lgStage % LEAGUE_RIVALS.length] : rivalBreed ? SIDES[rivalBreed].away : MIXED.away,
    awayIcon: inLeague ? "🏆" : rivalBreed ? SIDES[rivalBreed].awayIcon : MIXED.awayIcon,
  };
  // A ground being bought is picked as soon as it's ours.
  const wanted = useRef<Arena | null>(null);
  const pickArena = (a: Arena) => {
    if (locked?.[a] !== undefined) { wanted.current = a; onBuyArena?.(a); return; }
    setArena(a); saveArena(a);
  };
  useEffect(() => {
    const a = wanted.current;
    if (a && locked?.[a] === undefined) { wanted.current = null; setArena(a); saveArena(a); }
  }, [locked]);
  // A paid ground picked before and not owned (or not known yet): the beach.
  const played: Arena = locked?.[arena] !== undefined ? "beach" : arena;
  const place = ARENAS.find((a) => a.id === played) ?? ARENAS[0];
  // The start screen's ‹ ›: an open ground is picked at once, a paid one only shown (with its price).
  const [viewing, setViewing] = useState<Arena | null>(null);
  const shown = ARENAS.find((a) => a.id === (viewing ?? played)) ?? place;
  const shownLock = locked?.[shown.id];
  const browse = (step: 1 | -1) => {
    const k = ARENAS.findIndex((a) => a.id === shown.id);
    const next = ARENAS[(k + step + ARENAS.length) % ARENAS.length].id;
    if (locked?.[next] !== undefined) setViewing(next);
    else { setViewing(null); pickArena(next); }
  };
  const streakRef = useRef(streak);
  streakRef.current = streak;
  const pickLevel = (v: 0 | 1 | 2) => {
    setLevel(v);
    try { localStorage.setItem(LEVEL_KEY, String(v)); } catch { /* the choice just isn't remembered */ }
  };
  const canvas = useRef<HTMLCanvasElement>(null);
  const leave = useRef<() => void>(() => {});
  const gameRef = useRef<MatchGame | null>(null);

  // --- «С другом» ---
  const linkRef = useRef<DuelLink | null>(null);
  const [duelState, setDuelState] = useState<DuelState | null>(null);
  const [duelRoom, setDuelRoom] = useState<{ code: string; link: string | null; host?: string } | null>(null);
  const [duelError, setDuelError] = useState<string | null>(null);
  // The names on the scoreboard in a match with a friend: the host's team on the left.
  const [duelNames, setDuelNames] = useState<[string, string] | null>(null);
  const labels = duelNames ? { home: duelNames[0], homeIcon: "👤", away: duelNames[1], awayIcon: "👤" } : SETUP;
  const openLink = (ticket: string, side: 0 | 1) => {
    linkRef.current?.close();
    const l = new DuelLink(ticket, side, { lineup: mine, name: duel?.name ?? "Друг", arena: played, boots: Math.max(0, Math.min(kicks?.have ?? 0, kicks?.perMatch ?? 0)) }, (x) => {
      setDuelState(x.state);
      // Both here and agreed: the match.
      if (x.state === "ready" && x.setup) { leave.current = enterImmersive(); setStage("loading"); }
    });
    linkRef.current = l;
    l.open();
  };
  const hostDuel = async () => {
    if (!duel) return;
    setDuelError(null);
    try {
      const r = await duel.create();
      setDuelRoom({ code: r.code, link: duel.linkOf(r.code) });
      openLink(r.ticket, r.side);
    } catch (e) { setDuelError(e instanceof Error ? e.message : "Не получилось создать игру"); }
  };
  const leaveDuel = () => { linkRef.current?.close(); linkRef.current = null; setDuelState(null); setDuelRoom(null); };
  const joined = useRef(false);
  useEffect(() => {
    if (!duel?.joinCode || joined.current) return;
    joined.current = true;
    duel.join(duel.joinCode).then((r) => { setDuelRoom({ code: r.code, link: duel.linkOf(r.code), host: r.host_name }); openLink(r.ticket, r.side); },
      (e: unknown) => setDuelError(e instanceof Error ? e.message : "Не получилось войти в игру"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the invite it was opened by
  }, [duel?.joinCode]);
  useEffect(() => () => { linkRef.current?.close(); }, []);

  useEffect(() => {
    const on = () => setBox(measure(flat));
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("orientationchange", on); };
  }, [flat]);
  useLayoutEffect(() => { gameRef.current?.resize(box.w, box.h); }, [box]);

  useEffect(() => {
    if (stage !== "loading") return undefined;
    let gone = false;
    setFailed(false);
    const link = linkRef.current?.setup ? linkRef.current : null;
    const ds = link?.setup;
    const lineup = ds ? [...ds.lineups[0], ...ds.lineups[1]] : [...mine, ...theirs];
    loadMatchAssets(setShare, lineup).then((assets) => {
      if (gone) return;
      let granted = 0;
      setDuelNames(ds ? ds.names : null);
      const setup = ds
        ? { home: ds.names[0], away: ds.names[1], seed: ds.seed, level: 1 as const, anger: 0, boots: ds.boots }
        : inLeague
          ? { home: SETUP.home, away: SETUP.away, seed, level: leagueLevel(lgStage), anger: leagueAnger(lgStage) }
          : { home: SETUP.home, away: SETUP.away, seed, level, anger: demo ? 0 : Math.min(streakRef.current, MAX_ANGER) };
      const g = new MatchGame(canvas.current!, assets, setup, {
        onHud: setHud,
        onMessage: (text, big = false, goal = false) => setMessage({ text, big, goal, id: performance.now() }),
        onComment: (text) => setComment({ text, id: performance.now() }),
        onEnd: (e) => {
          pitchShot.current = g.snapshot();
          if (!demo && !g.auto && !link && !inLeague) {
            const next = e.g0 > e.g1 ? streakRef.current + 1 : 0;
            setStreak(next);
            try { localStorage.setItem(STREAK_KEY, String(next)); } catch { /* the run just isn't remembered */ }
          }
          setEnd(e); setStage("end");
          const report: MatchReport = { won: e.g0 > e.g1, supers: Object.fromEntries(Object.entries(e.feats.supers).map(([k, v]) => [k, v])), feats: { bicycle: e.feats.bicycle, fish: e.feats.fish, rainbow: e.feats.rainbow, heel: e.feats.heel, barge: e.feats.barge } };
          // With a friend: ours are what we brought into the match (both phones know it) less what's left.
          const used = link ? Math.max(0, (ds?.boots?.[link.side] ?? 0) - g.s.boots[link.side]) : Math.max(0, granted - g.s.boots[0]);
          onFullTime?.(used, link || g.auto ? undefined : report);
          if (link) { link.close(); linkRef.current = null; setDuelState(null); }
        },
      }, demo, ds ? ds.arena : played, lineup, link);
      g.auto = auto;
      if (progress?.hats?.owned && hatsOn) g.wearHats();
      g.resize(box.w, box.h);
      gameRef.current = g;
      onGame?.(g);
      setGame(g);
      setStage("play");
      link?.started();
      // The bought kicks come with the server's answer, a moment into the match (with a friend they
      // came in the setup: both phones must play the same match). Not `gone`: the stage just flipped
      // to "play", so this effect's cleanup has already run — the game itself still being ours counts.
      const trial = !link && progress?.trial && mine.includes(progress.trial) ? progress.trial : null;
      void onKickOff?.({ league: inLeague && !link, trial })?.then((n) => { if (gameRef.current === g && n > 0 && !link) { granted = n; g.s.boots[0] = n; } });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per match
  }, [stage === "loading", seed]);

  useEffect(() => () => { gameRef.current?.dispose(); gameRef.current = null; leave.current(); }, []);

  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(null), message.big ? 2600 : 1700);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    if (!comment) return undefined;
    const t = setTimeout(() => setComment(null), 3200);
    return () => clearTimeout(t);
  }, [comment]);

  // Keys, for a computer: the arrows run (Shift — the sprint); D «Удар» (held: harder) / «Отбор»,
  // S «Пас» / «Сменить», A «Навес» / «Прессинг» (held), W «Супер», Q «Финт», E 👊, R 🍅, T ❄️.
  useEffect(() => {
    if (!game) return undefined;
    const held = new Set<string>();
    const axes = () => {
      game.stick.x = (held.has("ArrowRight") ? 1 : 0) - (held.has("ArrowLeft") ? 1 : 0);
      game.stick.y = (held.has("ArrowUp") ? 1 : 0) - (held.has("ArrowDown") ? 1 : 0);
      game.sprint = held.has("ShiftLeft") || held.has("ShiftRight") || held.has("Space");
      game.chase = held.has("KeyA") && game.mode() === "defence";
    };
    let shotAt = 0;
    const down = (e: KeyboardEvent) => {
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      held.add(e.code);
      axes();
      if (e.repeat) return;
      game.auto = false;
      const m = game.mode();
      if (e.code === "KeyD") { if (m === "attack" || m === "keeper") shotAt = performance.now(); else game.act({ k: "tackle" }); }
      if (e.code === "KeyS") game.act(m === "defence" ? { k: "switch" } : { k: "pass" });
      if (e.code === "KeyA" && m !== "defence") game.act({ k: "pass", loft: m === "attack" });
      if (e.code === "KeyW") game.act({ k: "super" });
      if (e.code === "KeyQ" && m === "attack") game.act({ k: "feint" });
      if (e.code === "KeyE") game.act({ k: "punch" });
      if (e.code === "KeyR") game.act({ k: "tomato" });
      if (e.code === "KeyT") game.act({ k: "snowball" });
      if (e.code === "KeyF") game.act({ k: "boot" });
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.code);
      axes();
      if (e.code === "KeyD" && shotAt) { game.act({ k: "shot", power: Math.min(1, (performance.now() - shotAt) / CHARGE_MS) }); shotAt = 0; }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [game]);

  const start = useCallback(() => {
    leave.current = enterImmersive();
    setStage("loading");
  }, []);
  // The pitch at the final whistle, for the picture of «Поделиться».
  const pitchShot = useRef<string | null>(null);
  const shareEnd = async (e: GameEnd) => {
    const blob = await drawShareCard(e, [e.home, e.away], pitchShot.current);
    if (blob) await shareCard(blob);
  };
  const again = () => {
    if (duelRoom) {
      // With a friend: back to the start, to call him again.
      gameRef.current?.dispose(); gameRef.current = null;
      setGame(null); setHud(null); setEnd(null); leaveDuel(); setStage("intro");
      return;
    }
    gameRef.current?.dispose();
    gameRef.current = null;
    setGame(null);
    setHud(null);
    setEnd(null);
    setSeed((s) => s + 1);
    setStage("loading");
  };

  const pause = (v: boolean) => {
    setPaused(v);
    // With a friend the match can't stop for one: only the menu shows.
    if (game && !linkRef.current) game.paused = v;
  };
  const live = stage === "play" && hud && !hud.ended;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0b2a3a", overflow: "hidden", zIndex: 60 }}>
      <div style={{
        position: "absolute", left: 0, top: box.top ?? 0, width: box.w, height: box.h, overflow: "hidden",
        transformOrigin: "0 0", transform: box.rotated ? `translateX(${box.h}px) rotate(90deg)` : undefined,
        font: "13px system-ui, -apple-system, sans-serif", color: "#fff", userSelect: "none", WebkitUserSelect: "none",
      }}>
        <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }} />

        {hud && HUD_SKIN === "classic" && (
          <div style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", borderRadius: 9, overflow: "hidden", fontWeight: 800, fontSize: 13, pointerEvents: "none", boxShadow: "0 1px 6px rgba(0,0,0,.35)" }}>
            <span style={{ padding: "4px 9px", background: HOME.shirt, color: "#3a2200" }}>{labels.homeIcon} {labels.home}</span>
            <span style={{ padding: "4px 10px", background: "#123c6e", fontVariantNumeric: "tabular-nums" }}>{hud.g0} : {hud.g1}</span>
            <span style={{ padding: "4px 9px", background: AWAY.shirt, color: "#151515" }}>{labels.away} {labels.awayIcon}</span>
            <span style={{ padding: "4px 9px", background: hud.clock.startsWith("0:") && hud.clock < "0:11" ? "#d6283a" : "rgba(18,40,70,.85)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{hud.clock}</span>
          </div>
        )}
        {hud && HUD_SKIN !== "classic" && <Scoreboard g0={hud.g0} g1={hud.g1} clock={hud.clock} labels={labels} />}
        {hud && stage === "play" && !hud.replay && (hud.double || hud.task) && (
          <div style={{ position: "absolute", top: 40, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 6, alignItems: "center", pointerEvents: "none", whiteSpace: "nowrap" }}>
            {hud.double && (
              <span style={{ padding: "2px 9px", borderRadius: 999, background: "linear-gradient(90deg,#ffb300,#ff5d6c)", color: "#fff", fontWeight: 900, fontSize: 12, letterSpacing: 0.5,
                boxShadow: "0 0 10px rgba(255,179,0,.7)", animation: "pigx2 .6s ease-in-out infinite alternate" }}>⚽ ГОЛ ×2</span>
            )}
            {hud.task && (
              <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 800,
                background: hud.task.done ? "rgba(40,170,90,.85)" : "rgba(10,20,40,.55)", color: hud.task.done ? "#fff" : "#ffe14d" }}>
                {hud.task.done ? "✓ " : "🎯 "}{hud.task.text}
              </span>
            )}
            <style>{"@keyframes pigx2{from{transform:scale(1)}to{transform:scale(1.12)}}"}</style>
          </div>
        )}
        {hud?.replay && stage === "play" && (
          <button type="button" onPointerDown={() => gameRef.current?.skipReplay()} style={{ position: "absolute", inset: 0, border: 0, background: "transparent", padding: 0, zIndex: 5 }} aria-label="Пропустить повтор">
            <span style={{ position: "absolute", top: 40, left: 12, padding: "4px 10px", borderRadius: 8, background: "rgba(214,40,58,.85)", color: "#fff", fontWeight: 900, fontSize: 13, letterSpacing: 1 }}>⏪ ПОВТОР</span>
            <span style={{ position: "absolute", bottom: 34, left: "50%", transform: "translateX(-50%)", fontSize: 11, color: "#fff", opacity: 0.7 }}>нажми, чтобы пропустить</span>
          </button>
        )}
        {comment && stage === "play" && (
          <div key={`c${comment.id}`} style={{ position: "absolute", bottom: 8, left: "50%", transform: "translateX(-50%)", maxWidth: "46%", padding: "3px 10px", borderRadius: 8, background: "rgba(10,20,40,.45)", fontSize: 11, fontStyle: "italic", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", pointerEvents: "none" }}>
            🎙 {comment.text}
          </div>
        )}
        {message && (
          <div key={`m${message.id}`} style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", borderRadius: 10, whiteSpace: "nowrap", pointerEvents: "none",
            // The goal big in the middle; the other shouts (a super, an empty goal, a kick) low and blue, off the play.
            ...(message.goal ? { top: "28%", padding: "8px 22px", background: "linear-gradient(90deg, #ff5c8a, #ff9f1c)", fontWeight: 900, fontSize: 26 }
              : message.big ? { bottom: 34, left: "40%", padding: "5px 16px", background: "linear-gradient(90deg, #1e6fd9, #33c3f0)", fontWeight: 900, fontSize: 17 }
              // (Under the task / «×2» line when it's up.)
              : { top: hud && (hud.task || hud.double) ? 66 : 40, padding: "4px 12px", background: "rgba(10,30,50,.6)", fontWeight: 600, fontSize: 13 }), textShadow: message.big ? "0 2px 0 rgba(0,0,0,.25)" : undefined }}>
            {message.text}
          </div>
        )}

        {live && !demo && (
          <>
            <Controls game={game!} hud={hud!} w={box.w} h={box.h} toBox={(x, y) => toBox(box, x, y)} />
            <button type="button" onClick={() => pause(true)} aria-label="Пауза" style={{ position: "absolute", left: 8, top: 6, width: 34, height: 30, borderRadius: 8, border: 0, background: "rgba(10,30,50,.55)", color: "#fff", fontSize: 13, fontWeight: 800 }}>II</button>
          </>
        )}

        {stage === "intro" && (
          // Landscape: a bar on top (back, the name, the modes, help, the shop), then two cards —
          // the match (its mode, the big start) and the squad (who plays, where). Help and the
          // shop open over it, so nothing piles up on the screen itself.
          <div style={{ position: "absolute", inset: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", background: `radial-gradient(90% 70% at 50% 0%, rgba(62,209,126,.12), rgba(7,9,10,0) 60%), linear-gradient(180deg, rgba(7,9,10,.86), rgba(7,9,10,.94)), ${place.bg}`, color: UI_INK, fontFamily: BRAND_FONT }}>
          {/* Laid out once at INTRO_W × INTRO_H and scaled to the screen: it always fits, never scrolls. */}
          <div style={{ width: INTRO_W, height: INTRO_H, flex: "none", transform: `scale(${Math.min(box.w / INTRO_W, box.h / INTRO_H, 1.35)})`, display: "flex", flexDirection: "column", gap: 10, padding: "10px 12px", boxSizing: "border-box" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" onClick={onExit} aria-label="Назад" style={ICON_BTN}>←</button>
              <div style={{ marginRight: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 22 }}>🐷</span>
                <span style={{ fontFamily: BRAND_DISPLAY, fontSize: 19, letterSpacing: 1, textTransform: "uppercase", background: FLOODLIGHT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>Хрюкбол</span>
              </div>
              {progress && (
                <div style={{ display: "flex", gap: 3, padding: 4, borderRadius: 15, background: UI_SURFACE, border: `1px solid ${UI_LINE}` }}>
                  {([["⚽", "Матч", !league, () => setLeague(false), false], ["🏆", `Кубок ${lgStage + 1}/${progress.league.size}`, league, () => setLeague(true), false],
                    ...(progress.weekly ? [[TIER_ICON[progress.weekly.league.tier], "Лига", false, () => setWeeklyOpen(true), !!progress.weekly.league.result] as const] : []),
                    ["🎯", "Задания", false, () => setTasksOpen(true), progress.tasks.some((t) => t.claimable)]] as const).map(([icon, label, on, go, dot]) => (
                    <button key={label} type="button" onClick={go} style={{ position: "relative", padding: "9px 12px", borderRadius: 11, border: 0, fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", background: on ? UI_GREEN : "transparent", color: on ? UI_BASE : UI_INK }}>
                      {icon} {label}
                      {dot && <span style={{ position: "absolute", top: 2, right: 2, width: 9, height: 9, borderRadius: 5, background: "#ffd23f", boxShadow: `0 0 0 2px ${UI_SURFACE}` }} />}
                    </button>
                  ))}
                </div>
              )}
              {shopping && <button type="button" onClick={() => setShopOpen(true)} aria-label="Магазин" style={SHOP_BTN}>🛒</button>}
              <button type="button" onClick={() => setHelp(true)} aria-label="Как играть" style={ICON_BTN}>?</button>
            </div>

            <div style={{ margin: "auto 0", width: "100%", display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 10, alignItems: "stretch" }}>
              {/* The ground and the start: the ground shown in its own colours, ‹ › to go through them. */}
              <div style={{ ...CARD, padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                <div style={{ position: "relative", flex: 1, minHeight: 150, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 8px", background: `linear-gradient(180deg, rgba(7,9,10,0) 40%, rgba(7,9,10,.75)), ${shown.bg}` }}>
                  <button type="button" onClick={() => browse(-1)} aria-label="Прошлое поле" style={ARROW}>‹</button>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, textShadow: "0 2px 8px rgba(0,0,0,.5)" }}>
                    <span style={{ fontSize: 46, lineHeight: 1, filter: shownLock !== undefined ? "grayscale(.6)" : "none" }}>{shown.icon}</span>
                    <span style={{ fontFamily: BRAND_DISPLAY, fontSize: 15, letterSpacing: 1, textTransform: "uppercase", color: "#fff" }}>{shown.name}</span>
                    <span style={{ display: "flex", gap: 4, marginTop: 4 }}>
                      {ARENAS.map((a) => <span key={a.id} style={{ width: a.id === shown.id ? 14 : 6, height: 6, borderRadius: 3, background: a.id === shown.id ? UI_GREEN : "rgba(255,255,255,.5)", transition: "width .2s" }} />)}
                    </span>
                  </div>
                  <button type="button" onClick={() => browse(1)} aria-label="Следующее поле" style={ARROW}>›</button>
                </div>
                <div style={{ padding: "10px 12px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                  {shownLock !== undefined ? (
                    <button type="button" disabled={arenaBusy} onClick={() => pickArena(shown.id)} style={{ ...PLAY, background: "linear-gradient(90deg, #ffb020, #ff7a00)", opacity: arenaBusy ? 0.6 : 1 }}>
                      {arenaBusy ? "Покупка…" : shownLock ? `🔓 Открыть · ${shownLock} ⭐` : "🔒 Скоро"}
                    </button>
                  ) : (
                    <button type="button" onClick={start} style={PLAY}>▶ Играть</button>
                  )}
                  <div style={{ display: "flex", gap: 6 }}>
                    {duel && !inLeague && (
                      <button type="button" onClick={() => void hostDuel()} style={{ ...SECOND, flex: 1 }}>👥 С другом</button>
                    )}
                    {rewards?.buy && (
                      <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ ...SECOND, flex: 1, color: UI_GREEN, opacity: rewards.busy ? 0.6 : 1 }}>{rewards.busy ? "Покупка…" : rewards.buy}</button>
                    )}
                  </div>
                  {duelError && <div style={{ fontSize: 12, fontWeight: 700, color: "#ff8a5c" }}>{duelError}</div>}
                  {reward && <div style={{ fontSize: 12, fontWeight: 700, color: "#c6e63a" }}>{reward}</div>}
                </div>
              </div>

              {/* Who plays, and how hard it is. */}
              <div style={{ ...CARD, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>
                  <div style={CARD_TITLE}>Состав</div>
                  <div style={{ fontSize: 10, color: UI_MIST, fontWeight: 600 }}>нажми на игрока — сменить</div>
                </div>
                {([["Мы", mine, cycleMan, false], ["Они", theirs, cycleRival, !rivals]] as const).map(([side, list, cycle, drawn]) => (
                  <div key={side} style={{ display: "grid", gridTemplateColumns: "28px repeat(4, 1fr) 34px", gap: 5, alignItems: "center" }}>
                    <span style={{ fontSize: 11, fontWeight: 800, textAlign: "left", color: UI_MIST }}>{side}</span>
                    {list.map((b, k) => (
                      <button key={ROLES[k]} type="button" onClick={() => cycle(k)} title={`${ROLES[k]}: ${NAME[b] ?? ""}`} style={{ padding: "5px 0", borderRadius: 12, border: 0, background: side === "Мы" ? "rgba(62,209,126,.1)" : UI_RAISED, opacity: drawn ? 0.55 : 1, color: UI_INK, display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.1, boxShadow: side === "Мы" ? "inset 0 0 0 1px rgba(62,209,126,.3)" : `inset 0 0 0 1px ${UI_LINE}` }}>
                        <span style={{ fontSize: 22 }}>{ICON[b]}</span>
                        <span style={{ fontSize: 9, fontWeight: 700, color: UI_MIST }}>{ROLES[k]}</span>
                      </button>
                    ))}
                    {side === "Они" ? (
                      <button type="button" onClick={() => pickRivals(null)} title="Соперник случайный" style={{ height: 40, borderRadius: 12, border: 0, background: drawn ? UI_GREEN : UI_RAISED, fontSize: 16 }}>🎲</button>
                    ) : <span />}
                  </div>
                ))}
                {progress?.trial && (
                  <div style={{ padding: "5px 8px", borderRadius: 10, background: "rgba(198,230,58,.1)", fontSize: 11, fontWeight: 700, color: "#c6e63a", textAlign: "left" }}>
                    🎁 Сегодня бесплатно: {ICON[progress.trial]} {NAME[progress.trial]} — один матч
                  </div>
                )}
                <div style={{ marginTop: "auto" }}>
                  {inLeague && progress ? (
                    <LeagueLine {...progress.league} />
                  ) : (
                    <>
                      <div style={{ ...CARD_TITLE, marginBottom: 5 }}>Соперник</div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3, padding: 3, borderRadius: 12, background: UI_RAISED }}>
                        {([1, 2] as const).map((i) => (
                          <button key={i} type="button" onClick={() => pickLevel(i)} style={{ padding: "7px 4px", borderRadius: 9, border: 0, fontSize: 12.5, fontWeight: 800, background: level === i ? UI_GREEN : "transparent", color: level === i ? UI_BASE : UI_INK }}>{LEVELS[i]}</button>
                        ))}
                      </div>
                      <Streak n={streak} pigs={breed === "pigs"} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
          </div>
        )}
        {stage === "intro" && help && (
          <Sheet title="Как играть" onClose={() => setHelp(false)}>
            <div style={{ fontSize: 12, lineHeight: 1.45, textAlign: "left" }}>
              <p style={{ margin: "0 0 6px" }}>{KEYBOARD
                ? "Стрелки — бег (Shift — рывок). С мячом: D — удар (подержи — сильнее), S — пас, A — навес, Q — финт, W — супер, когда накопится. Пас летит к тебе — жми D заранее: удар с лёта. Без мяча: D — отбор (издали — подкат), S — сменить игрока, A — прессинг, E — в морду 👊, R — помидор 🍅, T — снежок ❄️, F — удар с ноги 🦵. Мяч у вратаря: D — выбить, S — бросить."
                : "Слева — джойстик (до упора — рывок). С мячом: «Удар» (подержи — сильнее), «Пас», «Навес», «Финт», «Супер» — когда накопится. Пас летит к тебе — жми «Удар» заранее: с лёта или головой. Без мяча: «Отбор» (издали — подкат), «Сменить», «Прессинг» (держи — игрок сам бежит к мячу), 👊 — в морду, 🍅 — помидор, ❄️ — снежок, 🦵 — удар с ноги. Мяч у вратаря — нажми на игрока, и вратарь бросит ему."}</p>
              <p style={{ margin: "0 0 6px" }}>Сбей курицу — подзарядишь супер, а краба обходи.</p>
              <p style={{ margin: 0 }}><b>Суперудары:</b> 🐷 «Таран» · ⚽ «Сухой лист» · 🐺 «Зигзаг» · 🦈 «Торпеда» · 🐝 «Жало» · 🌴 «Банан» · 🐐 «Ножницы» · 👱‍♀️ «Молния» · 🪂 «Десант» · 🐻‍❄️ «Холодильник» (падает на вратаря: 2 секунды пустые ворота) · 🥷 «Цепь» (выдёргивает вратаря или тянет к себе соперника с мячом).</p>
            </div>
          </Sheet>
        )}
        {stage === "intro" && shopOpen && shopping && (
          <Sheet title="🛒 Магазин" onClose={() => setShopOpen(false)}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 6 }}>
              {kicks && (kicks.buy || kicks.have > 0) && (
                <ShopItem icon="🦵" title="Удар с ноги" note={`В матч берётся до ${kicks.perMatch}${kicks.have > 0 ? ` · у тебя ${kicks.have}` : ""}`} price={kicks.buy} busy={kicks.busy} onBuy={kicks.buy ? kicks.onBuy : undefined} tint="#ff7a00" />
              )}
              {progress?.gang && <ShopItem icon="🎉" title="Вся банда" note="Все платные игроки сразу" price={`${progress.gang.stars} ⭐`} busy={!!breedBusy} onBuy={progress.gang.onBuy} tint="#7a3cff" />}
              {(Object.entries(lockedBreeds ?? {}) as [Breed, number][]).map(([b, stars]) => (
                <ShopItem key={b} icon={ICON[b]} title={NAME[b] ?? b} note="Игрок навсегда" price={stars ? `${stars} ⭐` : "🔒"} busy={!!breedBusy} onBuy={stars ? () => onBuyBreed?.(b) : undefined} tint="#7a3cff" />
              ))}
              {progress?.hats && !progress.hats.owned && <ShopItem icon="🎅" title="Новогодние колпаки" note="Твоя команда выйдет в колпаках" price={`${progress.hats.stars} ⭐`} busy={!!breedBusy} onBuy={progress.hats.onBuy} tint="#d61f2c" />}
              {progress?.hats?.owned && <ShopItem icon="🎅" title="Колпаки" note={hatsOn ? "Надеты" : "Сняты"} price={hatsOn ? "Снять" : "Надеть"} busy={false} onBuy={toggleHats} tint={hatsOn ? "#d61f2c" : "#64748b"} />}
            </div>
          </Sheet>
        )}
        {stage === "intro" && tasksOpen && progress && <TasksPanel progress={progress} onClose={() => setTasksOpen(false)} />}
        {stage === "intro" && weeklyOpen && progress?.weekly && <WeeklyPanel weekly={progress.weekly} onClose={() => setWeeklyOpen(false)} />}
        {stage === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "#0b2a3a" }}>
            {failed ? (
              <>
                <div>Не удалось загрузить матч</div>
                <button type="button" onClick={() => { setFailed(false); setSeed((s) => s + 1); }} style={{ padding: "9px 18px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё раз</button>
              </>
            ) : (
              <>
                <div>{breed === "pigs" ? place.out : place.out.replace("Поросята", breed ? NAME[breed] : "Сборная")} {breed ? ICON[breed] : MIXED.homeIcon}</div>
                <div style={{ width: 200, height: 6, borderRadius: 4, background: "rgba(255,255,255,.14)", overflow: "hidden" }}>
                  <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: "#ffd23f" }} />
                </div>
              </>
            )}
          </div>
        )}
        {stage === "intro" && duelRoom && duelState && (
          <div style={{ position: "absolute", inset: 0, background: "rgba(5,20,34,.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div style={{ background: "#fff", borderRadius: 16, padding: "16px 18px", maxWidth: 360, textAlign: "center", color: "#1b2a3a" }}>
              <div style={{ fontSize: 18, fontWeight: 900 }}>👥 Матч с другом</div>
              {duelRoom.host ? (
                <div style={{ marginTop: 8, fontSize: 13 }}>Игра {duelRoom.host}: {duelState === "failed" ? "не удалось подключиться" : "подключаемся…"}</div>
              ) : (
                <>
                  <div style={{ marginTop: 8, fontSize: 13 }}>Отправь другу ссылку — как только он откроет её, начнётся матч. Ты играешь за свой состав, он — за свой.</div>
                  <div style={{ marginTop: 8, fontSize: 22, fontWeight: 900, letterSpacing: 3 }}>{duelRoom.code}</div>
                  {duelRoom.link && (
                    <button type="button" onClick={() => duel?.share(duelRoom.link!)} style={{ marginTop: 8, padding: "9px 16px", borderRadius: 10, border: 0, background: "#1fb6d6", color: "#fff", fontWeight: 800 }}>Позвать друга в Telegram</button>
                  )}
                  <div style={{ marginTop: 8, fontSize: 12, opacity: 0.75 }}>{duelState === "failed" ? "Нет связи с сервером — попробуй ещё раз" : "Ждём друга…"}</div>
                </>
              )}
              <button type="button" onClick={leaveDuel} style={{ marginTop: 10, padding: "8px 16px", borderRadius: 10, border: 0, background: "rgba(0,0,0,.08)", color: "#1b2a3a", fontWeight: 700 }}>Отмена</button>
            </div>
          </div>
        )}
        {stage === "play" && (duelState === "gone" || (hud?.waiting ?? 0) > 1) && (
          <div style={{ position: "absolute", left: "50%", top: 56, transform: "translateX(-50%)", background: "rgba(5,20,34,.85)", color: "#fff", padding: "8px 14px", borderRadius: 10, fontWeight: 800, fontSize: 13, display: "flex", gap: 10, alignItems: "center" }}>
            {duelState === "gone" || (hud?.waiting ?? 0) > 12 ? "Друг вышел из матча" : "Ждём друга…"}
            {(duelState === "gone" || (hud?.waiting ?? 0) > 12) && (
              <button type="button" onClick={onExit} style={{ padding: "5px 10px", borderRadius: 8, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Выйти</button>
            )}
          </div>
        )}
        {paused && (
          <div style={{ position: "absolute", inset: 0, background: "rgba(5,20,34,.6)", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <button type="button" onClick={toggleMusic} style={{ padding: "12px 16px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>{music ? "🎵 Музыка: вкл" : "🔇 Музыка: выкл"}</button>
            <button type="button" onClick={onExit} style={{ padding: "12px 22px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>Выйти из матча</button>
            <button type="button" onClick={() => pause(false)} style={{ padding: "12px 26px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Продолжить</button>
          </div>
        )}
        {stage === "end" && end && <Final end={end} pigs={breed === "pigs"} reward={reward} rewards={rewards} streak={streak} onAgain={again} onExit={onExit} onShare={() => void shareEnd(end)} />}
      </div>
    </div>
  );
}
