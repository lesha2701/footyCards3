/** «Хрюкбол» on the screen: the landscape box (a real rotation when the phone
 * can do it, a CSS one when it can't), the loading, the controls and the HUD
 * over the canvas, the final whistle. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { enterImmersive } from "@/lib/immersive";

import { loadMatchAssets } from "./assets";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "./sfx";
import Controls from "./Controls";
import { AWAY, CHARGE_FULL_MS as CHARGE_MS, HOME, MatchGame, type GameEnd, type Hud } from "./game";
import { ARENAS, saveArena, savedArena, type Arena } from "./stadium";
import VictoryChoir from "@/components/common/VictoryChoir";

const SETUP = { home: "Пятачки", away: "Кабаны" };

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

function Streak({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <div style={{ marginTop: 8, fontSize: 13, fontWeight: 800, color: "#ff5c2a" }}>
      Серия побед: {n} 🔥 {n >= 1 && <span style={{ fontWeight: 600, opacity: 0.8 }}>· кабаны злее (+{Math.min(n, MAX_ANGER)})</span>}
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
    <div style={{ marginTop: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexWrap: "wrap", fontSize: 12, fontWeight: 700 }}>
      <span style={{ opacity: 0.85 }}>{rewards.text}</span>
      {rewards.buy && (
        <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ padding: "6px 10px", borderRadius: 9, border: 0, fontSize: 12, fontWeight: 800, background: dark ? "rgba(255,255,255,.2)" : "#ff5c8a", color: "#fff", opacity: rewards.busy ? 0.6 : 1 }}>
          {rewards.busy ? "Покупка…" : rewards.buy}
        </button>
      )}
    </div>
  );
}

function Final({ end, reward, rewards, streak, onAgain, onExit }: { end: GameEnd; reward?: string | null; rewards?: Rewards; streak: number; onAgain: () => void; onExit: () => void }) {
  const t = end.s.teams;
  const won = end.g0 > end.g1, draw = end.g0 === end.g1;
  const row = (name: string, a: string | number, b: string | number) => (
    <div key={name} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "3px 0", fontSize: 13 }}>
      <b>{a}</b><span style={{ opacity: 0.75 }}>{name}</span><b>{b}</b>
    </div>
  );
  const poss = t[0].possTicks + t[1].possTicks || 1;
  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(40,22,6,.6)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
      <div style={{ width: 340, maxWidth: "90%", padding: 16, borderRadius: 18, background: "linear-gradient(160deg, rgba(31,182,214,.95), rgba(18,60,110,.95))", textAlign: "center", boxShadow: "0 8px 30px rgba(0,0,0,.4)" }}>
        {won && <VictoryChoir />}
        <div style={{ fontSize: 15, fontWeight: 800, color: won ? "#ffd23f" : draw ? "#fff" : "#ffb3c6" }}>{won ? "Хрю-победа!" : draw ? "Ничья" : "Кабаны сильнее"}</div>
        <div style={{ fontSize: 30, fontWeight: 900, margin: "4px 0 8px" }}>{end.g0} : {end.g1}</div>
        {row("Удары", t[0].shots, t[1].shots)}
        {row("Сейвы", t[0].saves, t[1].saves)}
        {row("Владение", `${Math.round((t[0].possTicks / poss) * 100)}%`, `${Math.round((t[1].possTicks / poss) * 100)}%`)}
        {row("Отборы", t[0].tackles, t[1].tackles)}
        {reward && <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: "#ffd23f" }}>{reward}</div>}
        {won ? <Streak n={streak} /> : streak === 0 && <div style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}>Серия побед прервана</div>}
        <RewardsLine rewards={rewards} dark />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" onClick={onExit} style={{ flex: 1, padding: 11, borderRadius: 10, border: 0, background: "rgba(255,255,255,.18)", color: "#fff", fontWeight: 700 }}>Выйти</button>
          <button type="button" onClick={onAgain} style={{ flex: 1, padding: 11, borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё матч</button>
        </div>
      </div>
    </div>
  );
}

type Props = { onExit: () => void; demo?: boolean; auto?: boolean; flat?: boolean; onGame?: (g: MatchGame) => void; onKickOff?: () => void; onFullTime?: () => void; reward?: string | null; rewards?: Rewards; arena?: Arena;
  /** Paid grounds not bought yet: their price in ⭐ (0 while it isn't known); a tap buys. */
  locked?: Partial<Record<Arena, number>>; onBuyArena?: (a: Arena) => void; arenaBusy?: boolean };

/** A computer (a mouse, no touch screen): the hint speaks of the keys, not the buttons. */
const KEYBOARD = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches && !("ontouchstart" in window);

export default function PigballGame({ onExit, demo = false, auto = false, flat = false, onGame, onKickOff, onFullTime, reward, rewards, arena: forced, locked, onBuyArena, arenaBusy }: Props) {
  const [box, setBox] = useState<Box>(() => measure(flat));
  const [stage, setStage] = useState<"intro" | "loading" | "play" | "end">(demo || auto ? "loading" : "intro");
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState(false);
  const [game, setGame] = useState<MatchGame | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [message, setMessage] = useState<{ text: string; big: boolean; id: number } | null>(null);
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
    loadMatchAssets(setShare).then((assets) => {
      if (gone) return;
      const g = new MatchGame(canvas.current!, assets, { ...SETUP, seed, level, anger: demo ? 0 : Math.min(streakRef.current, MAX_ANGER) }, {
        onHud: setHud,
        onMessage: (text, big = false) => setMessage({ text, big, id: performance.now() }),
        onEnd: (e) => {
          if (!demo && !g.auto) {
            const next = e.g0 > e.g1 ? streakRef.current + 1 : 0;
            setStreak(next);
            try { localStorage.setItem(STREAK_KEY, String(next)); } catch { /* the run just isn't remembered */ }
          }
          setEnd(e); setStage("end"); onFullTime?.();
        },
      }, demo, played);
      g.auto = auto;
      g.resize(box.w, box.h);
      gameRef.current = g;
      onGame?.(g);
      setGame(g);
      setStage("play");
      onKickOff?.();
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

  // Keys, for a computer: the arrows run (Shift — the sprint); D «Удар» (held: harder) / «Отбор»,
  // S «Пас» / «Сменить», A «Навес» / «Прессинг» (held), W «Супер», Q «Финт».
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
      if (e.code === "KeyD") { if (m === "attack") shotAt = performance.now(); else game.act(m === "keeper" ? { k: "shot", power: 1 } : { k: "tackle" }); }
      if (e.code === "KeyS") game.act(m === "defence" ? { k: "switch" } : { k: "pass" });
      if (e.code === "KeyA" && m !== "defence") game.act({ k: "pass", loft: m === "attack" });
      if (e.code === "KeyW") game.act({ k: "super" });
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
    <div style={{ position: "fixed", inset: 0, background: "#0b2a3a", overflow: "hidden", zIndex: 60 }}>
      <div style={{
        position: "absolute", left: 0, top: box.top ?? 0, width: box.w, height: box.h, overflow: "hidden",
        transformOrigin: "0 0", transform: box.rotated ? `translateX(${box.h}px) rotate(90deg)` : undefined,
        font: "13px system-ui, -apple-system, sans-serif", color: "#fff", userSelect: "none", WebkitUserSelect: "none",
      }}>
        <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }} />

        {hud && (
          <div style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", borderRadius: 9, overflow: "hidden", fontWeight: 800, fontSize: 13, pointerEvents: "none", boxShadow: "0 1px 6px rgba(0,0,0,.35)" }}>
            <span style={{ padding: "4px 9px", background: HOME.shirt, color: "#3a2200" }}>🐷 {SETUP.home}</span>
            <span style={{ padding: "4px 10px", background: "#123c6e", fontVariantNumeric: "tabular-nums" }}>{hud.g0} : {hud.g1}</span>
            <span style={{ padding: "4px 9px", background: AWAY.shirt, color: "#151515" }}>{SETUP.away} 🐗</span>
            <span style={{ padding: "4px 9px", background: hud.clock.startsWith("0:") && hud.clock < "0:11" ? "#d6283a" : "rgba(18,40,70,.85)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{hud.clock}</span>
          </div>
        )}
        {message && (
          <div key={message.id} style={{ position: "absolute", top: message.big ? "28%" : 40, left: "50%", transform: "translateX(-50%)", padding: message.big ? "8px 22px" : "4px 12px", borderRadius: 10, background: message.big ? "linear-gradient(90deg, #ff5c8a, #ff9f1c)" : "rgba(10,30,50,.6)", fontWeight: message.big ? 900 : 600, fontSize: message.big ? 26 : 13, whiteSpace: "nowrap", pointerEvents: "none", textShadow: message.big ? "0 2px 0 rgba(0,0,0,.25)" : undefined }}>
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
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: place.bg, color: "#1b2a3a" }}>
            <div style={{ maxWidth: 440, textAlign: "center", padding: "14px 18px", borderRadius: 18, background: "rgba(255,255,255,.78)", boxShadow: "0 6px 24px rgba(0,0,0,.18)" }}>
              <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.7 }}>🐷 {SETUP.home} — {SETUP.away} 🐗 · 4 на 4 · 1 минута</div>
              <div style={{ fontSize: 26, fontWeight: 900, margin: "4px 0" }}>Хрюкбол</div>
              <div style={{ fontSize: 13, lineHeight: 1.4 }}>
                Футбол 4 на 4 на поле с бортиками: мяч отскакивает от бортов, аутов нет. Ничья — золотой гол.
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.4, marginTop: 6, opacity: 0.85 }}>
                {KEYBOARD
                  ? "Стрелки — бег (Shift — рывок). С мячом: D — удар (подержи — сильнее), S — пас, A — навес, Q — финт, W — супер, когда накопится. Без мяча: D — отбор (издали — подкат), S — сменить игрока, A — прессинг (держи — игрок сам бежит к мячу и отбирает). Отпустил стрелки — игрок сам бежит к мячу. Мяч у вратаря: D — выбить, S — бросить."
                  : "Слева — джойстик (до упора — рывок). С мячом: «Удар» (подержи — сильнее), «Пас» (подержи — навес), «Финт», «Супер» — когда накопится. Мяч в воздухе: «Удар» — головой, с лёта или через себя. Без мяча: «Отбор» (издали — подкат), «Сменить» и «Прессинг» (держи — игрок сам бежит к мячу и отбирает). Мяч у вратаря — нажми на игрока, и вратарь бросит ему."}
              </div>
              <Streak n={streak} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 12 }}>
                {ARENAS.map((a) => (
                  <button key={a.id} type="button" disabled={locked?.[a.id] !== undefined && arenaBusy} onClick={() => pickArena(a.id)} style={{ position: "relative", padding: "6px 4px", borderRadius: 10, border: played === a.id ? "2px solid #ff5c8a" : "2px solid transparent", fontSize: 12, fontWeight: 700, background: played === a.id ? "#fff" : "rgba(0,0,0,.08)", color: "#1b2a3a", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                    <span style={{ fontSize: 20, lineHeight: 1, opacity: locked?.[a.id] !== undefined ? 0.55 : 1 }}>{a.icon}</span>{a.name}
                    {locked?.[a.id] !== undefined && (
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: "#fff", background: "#ff9f1c", borderRadius: 6, padding: "1px 5px" }}>
                        {arenaBusy ? "Покупка…" : locked[a.id] ? `🔒 ${locked[a.id]} ⭐` : "🔒"}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 8 }}>
                {LEVELS.map((name, i) => (
                  <button key={name} type="button" onClick={() => pickLevel(i as 0 | 1 | 2)} style={{ padding: "8px 12px", borderRadius: 10, border: 0, fontSize: 13, fontWeight: 700, background: level === i ? "#ff5c8a" : "rgba(0,0,0,.08)", color: level === i ? "#fff" : "#1b2a3a" }}>{name}</button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12 }}>
                <button type="button" onClick={onExit} style={{ padding: "11px 18px", borderRadius: 10, border: 0, background: "rgba(0,0,0,.08)", color: "#1b2a3a", fontWeight: 700 }}>Назад</button>
                <button type="button" onClick={start} style={{ padding: "11px 26px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>{place.go}</button>
              </div>
              <RewardsLine rewards={rewards} />
              {reward && <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: "#c2410c" }}>{reward}</div>}
            </div>
          </div>
        )}
        {stage === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "#0b2a3a" }}>
            {failed ? (
              <>
                <div>Не удалось загрузить матч</div>
                <button type="button" onClick={() => { setFailed(false); setSeed((s) => s + 1); }} style={{ padding: "9px 18px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё раз</button>
              </>
            ) : (
              <>
                <div>{place.out} 🐷</div>
                <div style={{ width: 200, height: 6, borderRadius: 4, background: "rgba(255,255,255,.14)", overflow: "hidden" }}>
                  <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: "#ffd23f" }} />
                </div>
              </>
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
        {stage === "end" && end && <Final end={end} reward={reward} rewards={rewards} streak={streak} onAgain={again} onExit={onExit} />}
      </div>
    </div>
  );
}
