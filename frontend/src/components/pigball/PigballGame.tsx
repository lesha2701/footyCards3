/** «Хрюкбол» on the screen: the landscape box (a real rotation when the phone
 * can do it, a CSS one when it can't), the loading, the controls and the HUD
 * over the canvas, the final whistle. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { enterImmersive } from "@/lib/immersive";

import { loadMatchAssets } from "./assets";
import { DuelLink, type DuelState } from "./duel";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "./sfx";
import Controls from "./Controls";
import Scoreboard from "./Scoreboard";
import { HUD_SKIN } from "./hudSkin";
import { AWAY, CHARGE_FULL_MS as CHARGE_MS, HOME, MatchGame, type GameEnd, type Hud } from "./game";
import { BREEDS, type Breed } from "./squad";
import { drawShareCard, featsLine, shareCard } from "./shareCard";
import type { PigTask } from "@/api/games";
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
    return v === "0" ? 0 : v === "2" ? 2 : 1;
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
      <span style={{ opacity: 0.85 }}>{rewards.text}</span>
      {rewards.buy && (
        <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ padding: "6px 10px", borderRadius: 9, border: 0, fontSize: 12, fontWeight: 800, background: dark ? "rgba(255,255,255,.2)" : "#ff5c8a", color: "#fff", opacity: rewards.busy ? 0.6 : 1 }}>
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
          <span key={k} title={LEAGUE_RIVALS[k]} style={{ width: 22, height: 22, borderRadius: 6, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, background: k < stage ? "#2bb673" : k === stage ? "#ff5c8a" : "rgba(0,0,0,.08)", color: k <= stage ? "#fff" : "#1b2a3a" }}>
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

const FEAT_NAMES: [string, string][] = [["bicycle", "🚲 Через себя"], ["fish", "🐟 Рыбкой"], ["rainbow", "🌈 Радуга"], ["heel", "👠 Пяткой"], ["barge", "💪 Плечом"]];

/** «Задания»: a task a player («Забей N голов суперударом …»), and the counters of the feats. */
function TasksPanel({ progress, onClose }: { progress: ProgressHooks; onClose: () => void }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 10, background: "rgba(8,20,40,.55)", color: "#1b2a3a" }}>
      <div style={{ width: "100%", maxWidth: 680, maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: "10px 12px", borderRadius: 16, background: "#fff", boxShadow: "0 8px 30px rgba(0,0,0,.35)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <b style={{ fontSize: 15 }}>🎯 Задания и рекорды</b>
          <button type="button" onClick={onClose} style={{ padding: "4px 12px", borderRadius: 9, border: 0, background: "rgba(0,0,0,.08)", fontWeight: 800 }}>Готово</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, margin: "6px 0" }}>
          {FEAT_NAMES.map(([k, name]) => (
            <span key={k} style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(0,0,0,.06)", fontSize: 11, fontWeight: 800 }}>{name}: {progress.feats[k] ?? 0}</span>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 6 }}>
          {progress.tasks.map((t) => {
            const b = t.breed as Breed;
            const share = Math.min(1, t.goals / t.target);
            return (
              <div key={t.breed} style={{ padding: "6px 8px", borderRadius: 11, background: t.claimable ? "#fff6cf" : "rgba(0,0,0,.04)", fontSize: 11.5 }}>
                <div style={{ fontWeight: 800 }}>{ICON[b] ?? "⚽"} «{t.super}» {t.done ? "✅" : `· ступень ${t.tier}/${t.tiers}`}</div>
                <div style={{ opacity: 0.8 }}>{t.done ? `Все ступени пройдены · голов: ${t.goals}` : `Забей ${t.target} голов суперударом «${t.super}»`}</div>
                {!t.done && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
                    <div style={{ flex: 1, height: 6, borderRadius: 3, background: "rgba(0,0,0,.1)", overflow: "hidden" }}>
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
function KicksChip({ kicks }: { kicks?: Kicks }) {
  if (!kicks || (!kicks.buy && kicks.have === 0)) return null;
  const have = kicks.have > 0 ? ` · у тебя ${kicks.have}` : "";
  return kicks.buy ? (
    <button type="button" disabled={kicks.busy} onClick={kicks.onBuy} title={`В матч берётся до ${kicks.perMatch}`} style={{ padding: "3px 8px", borderRadius: 9, border: 0, fontSize: 11, fontWeight: 900, background: "#ff7a00", color: "#fff", opacity: kicks.busy ? 0.6 : 1 }}>
      {kicks.busy ? "Покупка…" : `🦵 Удар с ноги ${kicks.buy}${have}`}
    </button>
  ) : <span style={{ fontSize: 11, fontWeight: 800 }}>🦵 ×{kicks.have}</span>;
}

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
};

/** The league's rivals, one a stage, sharper and sharper. */
const LEAGUE_RIVALS = ["Дворовые хрюши", "Бородавочники", "Хряки из Хрюкино", "Пятачок-Сити", "Кабаны-гвардейцы", "Королевские вепри", "Легенды Хрюкбола"];
const leagueLevel = (stage: number): 0 | 1 | 2 => (stage < 2 ? 0 : stage < 5 ? 1 : 2);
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
              : { top: 40, padding: "4px 12px", background: "rgba(10,30,50,.6)", fontWeight: 600, fontSize: 13 }), textShadow: message.big ? "0 2px 0 rgba(0,0,0,.25)" : undefined }}>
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
          // Landscape: two columns (the match and the start on the left, who plays and where on
          // the right), the controls folded away; scrolls if a screen is shorter still.
          <div style={{ position: "absolute", inset: 0, display: "flex", padding: 8, background: place.bg, color: "#1b2a3a", overflowY: "auto" }}>
            <div style={{ margin: "auto", width: "100%", maxWidth: 760, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.15fr)", gap: 12, alignItems: "start", textAlign: "center", padding: "10px 12px", borderRadius: 18, background: "rgba(255,255,255,.78)", boxShadow: "0 6px 24px rgba(0,0,0,.18)" }}>
              <div>
                {progress && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4, marginBottom: 6 }}>
                    {([["⚽ Матч", !league, () => setLeague(false)], [`🏆 Лига ${lgStage + 1}/${progress.league.size}`, league, () => setLeague(true)], [`🎯 Задания${progress.tasks.some((t) => t.claimable) ? " •" : ""}`, false, () => setTasksOpen(true)]] as const).map(([label, on, go]) => (
                      <button key={label} type="button" onClick={go} style={{ padding: "5px 4px", borderRadius: 9, border: 0, fontSize: 11.5, fontWeight: 800, background: on ? "#1b2a3a" : "rgba(0,0,0,.08)", color: on ? "#fff" : "#1b2a3a", whiteSpace: "nowrap" }}>{label}</button>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.7 }}>{SETUP.homeIcon} {SETUP.home} — {SETUP.away} {SETUP.awayIcon} · 4 на 4 · 1 минута</div>
                <div style={{ fontSize: 22, fontWeight: 900, margin: "1px 0" }}>Хрюкбол</div>
                <button type="button" onClick={() => setHelp((v) => !v)} style={{ marginTop: 4, padding: "3px 10px", borderRadius: 8, border: 0, background: "rgba(0,0,0,.07)", color: "#1b2a3a", fontSize: 11.5, fontWeight: 700 }}>
                  {help ? "Скрыть управление" : "Как играть? ▾"}
                </button>
                {help && (
                  <div style={{ fontSize: 11, lineHeight: 1.35, marginTop: 4, opacity: 0.85, textAlign: "left" }}>
                    {"Суперудары: 🐷 «Таран» · ⚽ «Сухой лист» · 🐺 «Зигзаг» · 🦈 «Торпеда» · 🐝 «Жало» · 🌴 «Банан» · 🐐 «Ножницы» · 👱‍♀️ «Молния» · 🪂 «Десант» · 🐻‍❄️ «Холодильник» (падает на вратаря: 2 секунды пустые ворота — добей сам или отдай пас) · 🥷 «Цепь» (с мячом — выдёргивает вратаря из ворот, без мяча — тянет к себе соперника с мячом; вратарь или соперник секунду оглушён). "}
                    {KEYBOARD
                      ? "Стрелки — бег (Shift — рывок). С мячом: D — удар (подержи — сильнее), S — пас, A — навес, Q — финт, W — супер, когда накопится. Пас летит к тебе — жми D заранее: удар с лёта. Без мяча: D — отбор (издали — подкат), S — сменить игрока, A — прессинг (держи — игрок сам бежит к мячу и отбирает), E — в морду 👊, R — помидор 🍅 (их мало), T — снежок ❄️ (на снегу), F — удар с ноги 🦵 (покупается). Сбей курицу — подзарядишь супер, а краба обходи. Отпустил стрелки — игрок сам бежит к мячу. Мяч у вратаря: D — выбить, S — бросить."
                      : "Слева — джойстик (до упора — рывок). С мячом: «Удар» (подержи — сильнее), «Пас», «Навес», «Финт», «Супер» — когда накопится. Пас летит к тебе — жми «Удар» заранее: с лёта или головой. Без мяча: «Отбор» (издали — подкат), «Сменить», «Прессинг» (держи — игрок сам бежит к мячу и отбирает), 👊 — в морду, 🍅 — помидор (их мало), ❄️ — снежок (на снегу), 🦵 — удар с ноги (покупается). Сбей курицу — подзарядишь супер, а краба обходи. Мяч у вратаря — нажми на игрока, и вратарь бросит ему."}
                  </div>
                )}
                {inLeague && progress ? (
                  <LeagueLine {...progress.league} />
                ) : (
                  <>
                    <Streak n={streak} pigs={breed === "pigs"} />
                    <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 6 }}>
                      {LEVELS.map((name, i) => (
                        <button key={name} type="button" onClick={() => pickLevel(i as 0 | 1 | 2)} style={{ padding: "6px 10px", borderRadius: 10, border: 0, fontSize: 12, fontWeight: 700, background: level === i ? "#ff5c8a" : "rgba(0,0,0,.08)", color: level === i ? "#fff" : "#1b2a3a" }}>{name}</button>
                      ))}
                    </div>
                  </>
                )}
                <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 8 }}>
                  <button type="button" onClick={onExit} style={{ padding: "9px 16px", borderRadius: 10, border: 0, background: "rgba(0,0,0,.08)", color: "#1b2a3a", fontWeight: 700 }}>Назад</button>
                  <button type="button" onClick={start} style={{ padding: "9px 22px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>{place.go}</button>
                  {duel && !inLeague && <button type="button" onClick={() => void hostDuel()} style={{ padding: "9px 12px", borderRadius: 10, border: 0, background: "#1fb6d6", color: "#fff", fontWeight: 800 }}>👥 С другом</button>}
                </div>
                {duelError && <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: "#c2410c" }}>{duelError}</div>}
                <RewardsLine rewards={rewards} />
                {reward && <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: "#c2410c" }}>{reward}</div>}
              </div>
              <div>
                {/* Man by man, ours and theirs: a tap changes who he is (and his super strike). */}
                {([["Мы", mine, cycleMan, false], ["Они", theirs, cycleRival, !rivals]] as const).map(([side, list, cycle, drawn]) => (
                  <div key={side} style={{ display: "grid", gridTemplateColumns: "34px repeat(4, 1fr) 34px", gap: 4, marginTop: side === "Мы" ? 0 : 5, alignItems: "center" }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, textAlign: "left" }}>{side}</span>
                    {list.map((b, k) => (
                      <button key={ROLES[k]} type="button" onClick={() => cycle(k)} title={ROLES[k]} style={{ padding: "2px 0", borderRadius: 9, border: "2px solid transparent", background: "rgba(255,255,255,.75)", opacity: drawn ? 0.6 : 1, color: "#1b2a3a", display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.1 }}>
                        <span style={{ fontSize: 17 }}>{ICON[b]}</span>
                        <span style={{ fontSize: 9.5, fontWeight: 700 }}>{ROLES[k]}</span>
                      </button>
                    ))}
                    {side === "Они" ? (
                      <button type="button" onClick={() => pickRivals(null)} title="Случайно" style={{ height: 34, borderRadius: 9, border: drawn ? "2px solid #ff5c8a" : "2px solid transparent", background: drawn ? "#fff" : "rgba(0,0,0,.08)", fontSize: 16 }}>🎲</button>
                    ) : <span />}
                  </div>
                ))}
                {progress?.trial && (
                  <div style={{ marginTop: 5, fontSize: 11, fontWeight: 800, color: "#7a3cff" }}>
                    🎁 Сегодня бесплатно: {ICON[progress.trial]} {NAME[progress.trial]} — один матч. Поставь в состав и играй!
                  </div>
                )}
                {((lockedBreeds && Object.keys(lockedBreeds).length > 0) || progress?.gang || progress?.hats || kicks) && (
                  <div style={{ display: "flex", gap: 4, marginTop: 5, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, fontWeight: 800 }}>Купить:</span>
                    <KicksChip kicks={kicks} />
                    {progress?.gang && (
                      <button type="button" disabled={breedBusy} onClick={progress.gang.onBuy} style={{ padding: "3px 8px", borderRadius: 9, border: 0, fontSize: 11, fontWeight: 900, background: "linear-gradient(90deg, #ff5c8a, #7a3cff)", color: "#fff", opacity: breedBusy ? 0.6 : 1 }}>
                        🎉 Вся банда {progress.gang.stars} ⭐
                      </button>
                    )}
                    {(Object.entries(lockedBreeds ?? {}) as [Breed, number][]).map(([b, stars]) => (
                      <button key={b} type="button" disabled={breedBusy || !stars} onClick={() => onBuyBreed?.(b)} style={{ padding: "3px 7px", borderRadius: 9, border: 0, fontSize: 11, fontWeight: 800, background: "#7a3cff", color: "#fff", opacity: breedBusy ? 0.6 : 1 }}>
                        {ICON[b]} {NAME[b]} {stars ? `${stars} ⭐` : "🔒"}
                      </button>
                    ))}
                    {progress?.hats && !progress.hats.owned && (
                      <button type="button" disabled={breedBusy} onClick={progress.hats.onBuy} style={{ padding: "3px 7px", borderRadius: 9, border: 0, fontSize: 11, fontWeight: 800, background: "#d61f2c", color: "#fff", opacity: breedBusy ? 0.6 : 1 }}>
                        🎅 Колпаки {progress.hats.stars} ⭐
                      </button>
                    )}
                    {progress?.hats?.owned && (
                      <button type="button" onClick={toggleHats} style={{ padding: "3px 7px", borderRadius: 9, border: 0, fontSize: 11, fontWeight: 800, background: hatsOn ? "#d61f2c" : "rgba(0,0,0,.1)", color: hatsOn ? "#fff" : "#1b2a3a" }}>
                        🎅 Колпаки: {hatsOn ? "вкл" : "выкл"}
                      </button>
                    )}
                  </div>
                )}
                <div style={{ fontSize: 10.5, marginTop: 3, opacity: 0.75 }}>Нажми на игрока — сменить, 🎲 — соперник случайный</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 6 }}>
                  {ARENAS.map((a) => (
                    <button key={a.id} type="button" disabled={locked?.[a.id] !== undefined && arenaBusy} onClick={() => pickArena(a.id)} style={{ position: "relative", padding: "4px 4px", borderRadius: 10, border: played === a.id ? "2px solid #ff5c8a" : "2px solid transparent", fontSize: 12, fontWeight: 700, background: played === a.id ? "#fff" : "rgba(0,0,0,.08)", color: "#1b2a3a", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                      <span style={{ fontSize: 18, lineHeight: 1, opacity: locked?.[a.id] !== undefined ? 0.55 : 1 }}>{a.icon}</span>{a.name}
                      {locked?.[a.id] !== undefined && (
                        <span style={{ fontSize: 10.5, fontWeight: 800, color: "#fff", background: "#ff9f1c", borderRadius: 6, padding: "1px 5px" }}>
                          {arenaBusy ? "Покупка…" : locked[a.id] ? `🔒 ${locked[a.id]} ⭐` : "🔒"}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        {stage === "intro" && tasksOpen && progress && <TasksPanel progress={progress} onClose={() => setTasksOpen(false)} />}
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
