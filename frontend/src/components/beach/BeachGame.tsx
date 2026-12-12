/** «Пляжный футбол» on the screen: the landscape box (a real rotation when the phone
 * can do it, a CSS one when it can't), the loading, the controls and the HUD over the
 * canvas, the final whistle. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import VictoryChoir from "@/components/common/VictoryChoir";
import { loadMatchAssets, loadMeshyPlayers } from "@/components/pigball/assets";
// The beach footballer: barefoot, in a T-shirt and shorts (Meshy, put on the footballer's skeleton).
import beachmanUrl from "@/assets/3d/footballer-beachman.glb?url";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "@/components/pigball/sfx";
import { artOf } from "@/lib/gameArt";
import { enterImmersive } from "@/lib/immersive";
import { useMatchGuardStore } from "@/store/matchGuardStore";

import Controls from "./Controls";
import { AWAY, CHARGE_FULL_MS as CHARGE_MS, HOME, MatchGame, type Feats, type GameEnd, type Hud, type Kit } from "./game";

/** A match of «Пляжный ЧМ»: the national teams, their kits and strengths, the seed — all from the server. */
export type CupMatch = { home: string; away: string; kits: { home: Kit; away: Kit }; seed: number; skill: [number, number]; title: string };

const LEVELS = ["Лёгкий", "Обычный", "Сложный"];
const LEVEL_KEY = "beach.level";
const savedLevel = (): 0 | 1 | 2 => {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return v === "0" ? 0 : v === "2" ? 2 : 1;
  } catch { return 1; }
};
const HOME_NAME = "VICTOR FC";
const RIVALS = ["Копакабана", "Барракуды", "Песчаные лисы", "Прибой", "Солнечный берег", "Бриз", "Лагуна"];

/** A light shirt (white, yellow): its name on it in dark ink. */
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 170;
};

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
    <div style={{ marginTop: dark ? 6 : 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, flexWrap: "wrap", fontSize: dark ? 11.5 : 10.5, fontWeight: 700, textAlign: "center" }}>
      <span style={{ opacity: 0.85 }}>{rewards.text}</span>
      {rewards.buy && (
        <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ padding: "6px 10px", borderRadius: 9, border: 0, fontSize: 12, fontWeight: 800, background: dark ? "rgba(255,255,255,.2)" : "#ff6a3d", color: "#fff", opacity: rewards.busy ? 0.6 : 1 }}>
          {rewards.busy ? "Покупка…" : rewards.buy}
        </button>
      )}
    </div>
  );
}

/** The feats of the match, for the final screen. */
const featsLine = (f: Feats) => [
  f.bicycle && `🚲 через себя ×${f.bicycle}`, f.scissors && `✂️ ножницы ×${f.scissors}`, f.volley && `💥 с лёта ×${f.volley}`,
  f.header && `🗣 головой ×${f.header}`, f.free && `🎯 штрафной ×${f.free}`, f.juggle >= 3 && `🤹 набивал ×${f.juggle}`,
].filter(Boolean) as string[];

/** One side's shoot-out kicks: a dot each, green scored, red missed. */
function PenDots({ kicks }: { kicks: boolean[] }) {
  const n = Math.max(3, kicks.length);
  return (
    <span style={{ display: "inline-flex", gap: 3 }}>
      {Array.from({ length: n }, (_, k) => (
        <span key={k} style={{ width: 8, height: 8, borderRadius: "50%", background: k >= kicks.length ? "rgba(255,255,255,.3)" : kicks[k] ? "#3fd17a" : "#ff3b4e" }} />
      ))}
    </span>
  );
}

function Final({ end, reward, rewards, onAgain, onExit }: { end: GameEnd; reward?: string | null; rewards?: Rewards; onAgain: (() => void) | null; onExit: () => void }) {
  const t = end.s.teams;
  const won = end.pens ? end.pens[0] > end.pens[1] : end.g0 > end.g1;
  const poss = t[0].possTicks + t[1].possTicks || 1;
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
    <div style={{ position: "absolute", inset: 0, background: "rgba(30,14,8,.5)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", padding: 8, boxSizing: "border-box" }}>
      <div style={{ width: 560, maxWidth: "100%", maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: 14, borderRadius: 18, background: "linear-gradient(160deg, rgba(255,122,58,.96), rgba(31,95,214,.96))", boxShadow: "0 8px 30px rgba(0,0,0,.45)", display: "flex", flexWrap: "wrap", gap: 14, alignItems: "stretch" }}>
        {won && <VictoryChoir />}
        <div style={{ flex: "1 1 220px", textAlign: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <div style={{ fontSize: 15, fontWeight: 900, color: won ? "#ffd23f" : "#ffd9cc", letterSpacing: 0.3 }}>{won ? "Победа на песке!" : "Соперник сильнее"}</div>
          <div style={{ fontSize: 40, fontWeight: 900, lineHeight: 1.05, margin: "2px 0" }}>{end.g0} : {end.g1}</div>
          {end.pens && <div style={{ fontSize: 13, fontWeight: 800, opacity: 0.9 }}>пенальти {end.pens[0]} : {end.pens[1]}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11, fontWeight: 700, opacity: 0.85, margin: "2px 0 6px" }}>
            <span style={{ textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{end.home}</span>
            <span style={{ textAlign: "right", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{end.away}</span>
          </div>
          {row("Удары", t[0].shots, t[1].shots)}
          {row("Сейвы", t[0].saves, t[1].saves)}
          {row("Владение", Math.round((t[0].possTicks / poss) * 100), Math.round((t[1].possTicks / poss) * 100), (v) => `${v}%`)}
          {row("Набивания", t[0].juggles, t[1].juggles)}
          {row("Фолы", t[0].fouls, t[1].fouls)}
        </div>
        <div style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 8, textAlign: "center" }}>
          {reward && <div style={{ fontSize: 13, fontWeight: 800, color: "#ffd23f" }}>{reward}</div>}
          {feats.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 5 }}>
              {feats.map((f) => <span key={f} style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(20,10,40,.3)", color: "#ffd23f", fontSize: 11, fontWeight: 800 }}>{f}</span>)}
            </div>
          )}
          <RewardsLine rewards={rewards} dark />
          {onAgain ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 2 }}>
              <button type="button" onClick={onExit} style={{ ...btn, background: "rgba(255,255,255,.18)", color: "#fff" }}>Выйти</button>
              <button type="button" onClick={onAgain} style={{ ...btn, background: "#ffd23f", color: "#3a2200" }}>Ещё матч</button>
            </div>
          ) : (
            <button type="button" onClick={onExit} style={{ ...btn, marginTop: 2, background: "#ffd23f", color: "#3a2200" }}>К турниру</button>
          )}
        </div>
      </div>
    </div>
  );
}

const KEYBOARD = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches && !("ontouchstart" in window);

/** `onFullTime`: a match played to the end (the page records it with the server). */
type Props = { onExit: () => void; demo?: boolean; auto?: boolean; flat?: boolean; onGame?: (g: MatchGame) => void;
  onKickOff?: () => void; onFullTime?: (e: GameEnd) => void; reward?: string | null; rewards?: Rewards;
  /** A «Пляжный ЧМ» match: no level to pick, no «Ещё матч», walking out loses it. */
  match?: CupMatch;
  /** The way to «Пляжный ЧМ» from the friendly's intro. */
  onCup?: () => void };

/** A desktop stand can ask for the flat view (localStorage fc.flat = 1): never rotated in a tall window. */
const standFlat = () => { try { return localStorage.getItem("fc.flat") === "1"; } catch { return false; } };

export default function BeachGame({ onExit, demo = false, auto = false, flat = standFlat(), onGame, onKickOff, onFullTime, reward, rewards, match, onCup }: Props) {
  const [box, setBox] = useState<Box>(() => measure(flat));
  const [stage, setStage] = useState<"intro" | "loading" | "play" | "end">(demo || auto ? "loading" : "intro");
  useEffect(() => {
    if (stage !== "play" || demo) return;
    useMatchGuardStore.getState().activate(match ? "Матч чемпионата ещё идёт — если выйдешь, засчитают поражение 0:3." : "Матч ещё идёт — если выйдешь, он не засчитается.");
    return () => useMatchGuardStore.getState().deactivate();
  }, [stage, demo, match]);
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState(false);
  const [game, setGame] = useState<MatchGame | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [message, setMessage] = useState<{ text: string; big: boolean; goal?: boolean; id: number } | null>(null);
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
  const [seed, setSeed] = useState(() => match?.seed ?? (Date.now() >>> 3) & 0xffffff);
  const [level, setLevel] = useState(savedLevel);
  const [help, setHelp] = useState(false);
  const cover = artOf(match ? "beach-cup" : "beach");
  const homeName = match?.home ?? HOME_NAME;
  const rival = match?.away ?? RIVALS[seed % RIVALS.length];
  const homeShirt = match?.kits.home.shirt ?? HOME.shirt, awayShirt = match?.kits.away.shirt ?? AWAY.shirt;
  const ink = (shirt: string) => (light(shirt) ? "#1b2a4a" : "#fff");
  const pickLevel = (v: 0 | 1 | 2) => {
    setLevel(v);
    try { localStorage.setItem(LEVEL_KEY, String(v)); } catch { /* not remembered */ }
  };
  const canvas = useRef<HTMLCanvasElement>(null);
  const leave = useRef<() => void>(() => {});
  const gameRef = useRef<MatchGame | null>(null);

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
    loadMatchAssets(setShare, []).then(async (base) => {
      const own = await loadMeshyPlayers(beachmanUrl);
      const assets = own ? { ...base, people: own } : base;
      if (gone) return;
      const g = new MatchGame(canvas.current!, assets, { home: homeName, away: rival, seed, level, skill: match?.skill, kits: match?.kits }, {
        onHud: setHud,
        onMessage: (text, big = false, goal = false) => setMessage({ text, big, goal, id: performance.now() }),
        onComment: (text) => setComment({ text, id: performance.now() }),
        onEnd: (e) => {
          setEnd(e); setStage("end");
          if (!g.auto) onFullTime?.(e);
        },
      }, demo);
      g.auto = auto;
      g.resize(box.w, box.h);
      gameRef.current = g;
      onGame?.(g);
      setGame(g);
      setStage("play");
      if (!demo && !auto) onKickOff?.();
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
  // S «Пас» / «Сменить», A «Навес» / «Прессинг» (held), W «Подброс», Q «Финт».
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
      // Any key skips the goal's replay.
      if (game.replaying) { game.skipReplay(); return; }
      game.auto = false;
      const m = game.mode();
      if (e.code === "KeyD") { if (m === "attack") shotAt = performance.now(); else game.act(m === "keeper" ? { k: "shot", power: 1 } : { k: "tackle" }); }
      if (e.code === "KeyS") game.act(m === "defence" ? { k: "switch" } : { k: "pass" });
      if (e.code === "KeyA" && m !== "defence") game.act({ k: "pass", loft: m === "attack" });
      if (e.code === "KeyW") game.act({ k: "lift" });
      if (e.code === "KeyQ" && m === "attack") game.act({ k: "feint" });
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
  const again = () => {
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
    if (game) game.paused = v;
  };
  const live = stage === "play" && hud && !hud.ended;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#2a1408", overflow: "hidden", zIndex: 60 }}>
      <div style={{
        position: "absolute", left: 0, top: box.top ?? 0, width: box.w, height: box.h, overflow: "hidden",
        transformOrigin: "0 0", transform: box.rotated ? `translateX(${box.h}px) rotate(90deg)` : undefined,
        font: "13px system-ui, -apple-system, sans-serif", color: "#fff", userSelect: "none", WebkitUserSelect: "none",
      }}>
        <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }} />

        {hud && (
          <div style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, pointerEvents: "none" }}>
            <div style={{ display: "flex", alignItems: "center", borderRadius: 9, overflow: "hidden", fontWeight: 800, fontSize: 12.5, whiteSpace: "nowrap", boxShadow: "0 1px 6px rgba(0,0,0,.35)" }}>
              <span style={{ padding: "4px 9px", background: homeShirt, color: ink(homeShirt), textShadow: light(homeShirt) ? undefined : "0 1px 2px rgba(0,0,0,.6)" }}>{homeName}</span>
              <span style={{ padding: "4px 10px", background: "#1b2a4a", fontVariantNumeric: "tabular-nums" }}>{hud.g0} : {hud.g1}</span>
              <span style={{ padding: "4px 9px", background: awayShirt, color: ink(awayShirt), textShadow: light(awayShirt) ? undefined : "0 1px 2px rgba(0,0,0,.6)" }}>{rival}</span>
              {!hud.pens && <span style={{ padding: "4px 9px", background: hud.clock.startsWith("0:") && hud.clock < "0:31" ? "#d6283a" : "rgba(27,42,74,.88)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{hud.clock}</span>}
            </div>
            <div style={{ padding: "1px 8px", borderRadius: 6, background: "rgba(27,42,74,.7)", fontSize: 10.5, fontWeight: 800, letterSpacing: 0.3, display: "flex", alignItems: "center", gap: 6 }}>
              {hud.pens ? <><PenDots kicks={hud.pens[0]} /> {hud.period} <PenDots kicks={hud.pens[1]} /></> : hud.period}
            </div>
          </div>
        )}
        {hud?.replay && stage === "play" && (
          <button type="button" onPointerDown={() => gameRef.current?.skipReplay()} style={{ position: "absolute", inset: 0, border: 0, background: "transparent", padding: 0, zIndex: 5 }} aria-label="Пропустить повтор">
            <span style={{ position: "absolute", top: 40, left: 12, padding: "4px 10px", borderRadius: 8, background: "rgba(214,40,58,.85)", color: "#fff", fontWeight: 900, fontSize: 13, letterSpacing: 1 }}>⏪ ПОВТОР</span>
            <span style={{ position: "absolute", bottom: 34, left: "50%", transform: "translateX(-50%)", fontSize: 11, color: "#fff", opacity: 0.7 }}>нажми, чтобы пропустить</span>
          </button>
        )}
        {comment && stage === "play" && (
          <div key={`c${comment.id}`} style={{ position: "absolute", bottom: 8, left: "50%", transform: "translateX(-50%)", maxWidth: "46%", padding: "3px 10px", borderRadius: 8, background: "rgba(40,20,10,.45)", fontSize: 11, fontStyle: "italic", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", pointerEvents: "none" }}>
            🎙 {comment.text}
          </div>
        )}
        {message && (
          <div key={`m${message.id}`} style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", borderRadius: 10, whiteSpace: "nowrap", pointerEvents: "none",
            ...(message.goal ? { top: "28%", padding: "8px 22px", background: "linear-gradient(90deg, #ff6a3d, #ffb020)", fontWeight: 900, fontSize: 26 }
              : message.big ? { bottom: 34, left: "40%", padding: "5px 16px", background: "linear-gradient(90deg, #1f5fd6, #16b3c9)", fontWeight: 900, fontSize: 17 }
              : { top: 52, padding: "4px 12px", background: "rgba(40,20,10,.55)", fontWeight: 600, fontSize: 13 }), textShadow: message.big ? "0 2px 0 rgba(0,0,0,.25)" : undefined }}>
            {message.text}
          </div>
        )}

        {live && !demo && (
          <>
            <Controls game={game!} hud={hud!} w={box.w} h={box.h} toBox={(x, y) => toBox(box, x, y)} />
            <button type="button" onClick={() => pause(true)} aria-label="Пауза" style={{ position: "absolute", left: 8, top: 6, width: 34, height: 30, borderRadius: 8, border: 0, background: "rgba(27,42,74,.55)", color: "#fff", fontSize: 13, fontWeight: 800 }}>II</button>
          </>
        )}

        {stage === "intro" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", padding: 8, background: "linear-gradient(180deg, #4f6fae 0%, #f1b48e 40%, #ffd29a 50%, #e9c58a 51%, #d9ad70 100%)", color: "#2a1a10", overflowY: "auto" }}>
            <div style={{ margin: "auto", width: "100%", maxWidth: 680, display: "flex", gap: 12, alignItems: "stretch", padding: 10, borderRadius: 18, background: "rgba(255,250,242,.88)", boxShadow: "0 6px 24px rgba(0,0,0,.18)" }}>
              {/* Left: what the match is. */}
              <div style={{ flex: "1 1 55%", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {cover && <img src={cover} alt="" style={{ width: 54, height: 54, borderRadius: 12, flex: "none", boxShadow: "0 2px 8px rgba(0,0,0,.2)" }} />}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 20, fontWeight: 900, lineHeight: 1.1 }}>{match ? match.title : "Пляжный футбол"}</div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.7, marginTop: 2 }}>{homeName} — {rival}</div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.55 }}>5 на 5 · 90 секунд · ничья — овертайм и пенальти</div>
                  </div>
                </div>
                {help ? (
                  <div style={{ fontSize: 10.5, lineHeight: 1.35, opacity: 0.85 }}>
                    {KEYBOARD
                      ? "Стрелки — бег (Shift — рывок). С мячом: D — удар (подержи — сильнее), S — пас, A — навес, W — подброс (ещё раз — набить), Q — финт. Подбросил — жми D, пока мяч в воздухе: удар с лёта, а спиной к воротам — через себя. Без мяча: D — отбор (издали — подкат, но сзади и в игрока — фол), S — сменить игрока, A — прессинг."
                      : "Слева — джойстик (до упора — рывок). С мячом: «Удар» (подержи — сильнее), «Пас», «Навес», «Подброс» (ещё раз — набить), «Финт». Подбросил — жми «Удар», пока мяч в воздухе: с лёта, а спиной к воротам — через себя. Без мяча: «Отбор» (издали — подкат; сзади и в игрока — фол), «Сменить», «Прессинг». Мяч у вратаря — нажми на игрока, и вратарь бросит ему. Пенальти и штрафные — свайпом."}
                  </div>
                ) : (
                  <div style={{ fontSize: 11.5, lineHeight: 1.35, opacity: 0.8 }}>Мяч вязнет в песке — подбрасывай и бей с лёта, через себя и ножницами. Пенальти и штрафные — крупным планом, свайпом.</div>
                )}
                <button type="button" onClick={() => setHelp((v) => !v)} style={{ alignSelf: "flex-start", padding: "3px 10px", borderRadius: 8, border: 0, background: "rgba(0,0,0,.07)", color: "#2a1a10", fontSize: 11, fontWeight: 700 }}>
                  {help ? "Скрыть управление ▴" : "Как играть? ▾"}
                </button>
                {match && <div style={{ fontSize: 10.5, fontWeight: 800, color: "#c2410c", lineHeight: 1.3 }}>Между матчами выходить можно, а бросишь начатый матч — поражение 0:3.</div>}
              </div>
              {/* Right: the choices and the kick-off. */}
              <div style={{ flex: "1 1 45%", minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 7, paddingLeft: 12, borderLeft: "1px solid rgba(42,26,16,.12)" }}>
                {!match && <div style={{ display: "flex", gap: 4, padding: 3, borderRadius: 11, background: "rgba(0,0,0,.06)" }}>
                  {LEVELS.map((name, i) => (
                    <button key={name} type="button" onClick={() => pickLevel(i as 0 | 1 | 2)} style={{ flex: 1, padding: "6px 4px", borderRadius: 8, border: 0, fontSize: 11.5, fontWeight: 800, background: level === i ? "#ff6a3d" : "transparent", color: level === i ? "#fff" : "#2a1a10" }}>{name}</button>
                  ))}
                </div>}
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" onClick={onExit} style={{ padding: "10px 12px", borderRadius: 11, border: 0, background: "rgba(0,0,0,.08)", color: "#2a1a10", fontWeight: 700, fontSize: 13 }}>Назад</button>
                  <button type="button" onClick={start} style={{ flex: 1, padding: "10px 12px", borderRadius: 11, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 900, fontSize: 15, boxShadow: "0 3px 0 #d9a514" }}>На песок!</button>
                </div>
                <RewardsLine rewards={rewards} />
                {onCup && <button type="button" onClick={onCup} style={{ padding: "7px 10px", borderRadius: 10, border: 0, background: "linear-gradient(90deg, #1f5fd6, #16b3c9)", color: "#fff", fontWeight: 800, fontSize: 12 }}>🏆 Пляжный ЧМ — раз в неделю</button>}
                {reward && <div style={{ fontSize: 11.5, fontWeight: 800, color: "#c2410c", textAlign: "center" }}>{reward}</div>}
              </div>
            </div>
          </div>
        )}
        {stage === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "linear-gradient(180deg, #4f6fae, #f1b48e 55%, #d9ad70)" }}>
            {failed ? (
              <>
                <div>Не удалось загрузить матч</div>
                <button type="button" onClick={() => { setFailed(false); setSeed((s) => s + 1); }} style={{ padding: "9px 18px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё раз</button>
              </>
            ) : (
              <>
                <div style={{ fontWeight: 800, textShadow: "0 1px 2px rgba(0,0,0,.4)" }}>Команды выходят на песок… 🏖️</div>
                <div style={{ width: 200, height: 6, borderRadius: 4, background: "rgba(255,255,255,.3)", overflow: "hidden" }}>
                  <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: "#ffd23f" }} />
                </div>
              </>
            )}
          </div>
        )}
        {paused && (
          <div style={{ position: "absolute", inset: 0, background: "rgba(30,14,8,.6)", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <button type="button" onClick={toggleMusic} style={{ padding: "12px 16px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>{music ? "🎵 Музыка: вкл" : "🔇 Музыка: выкл"}</button>
            <button type="button" onClick={onExit} style={{ padding: "12px 22px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>Выйти из матча</button>
            <button type="button" onClick={() => pause(false)} style={{ padding: "12px 26px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Продолжить</button>
          </div>
        )}
        {stage === "end" && end && <Final end={end} reward={reward} rewards={match ? undefined : rewards} onAgain={match ? null : again} onExit={onExit} />}
      </div>
    </div>
  );
}
