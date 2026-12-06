/** «Зверобол» on screen, the phone upright: the cartoon twin of «Аркада 3 на
 * 3» — same engine, same thumbs (`components/arcade/Controls`) and HUD, its own
 * animal heroes, each with his own super strike. The rewards come from the
 * page (`ZverobolPage`): it is told at the kick-off and at the final whistle,
 * and shows what the match paid and how many rewarded ones are left. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import Controls from "@/components/arcade/Controls";
import type { GameEnd, Hud } from "@/components/arcade/game";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "@/components/arcade/sfx";
import VictoryChoir from "@/components/common/VictoryChoir";
import { TRICK_NAME } from "@/lib/arcade/core";
import { enterImmersive } from "@/lib/immersive";

import { castOf } from "./heroes";
import { AWAY_KIT, HOME_KIT, ToonMatch } from "./ToonMatch";

const SETUP = { home: "VICTOR FC", away: "Гости", homeRating: 0.78, awayRating: 0.76 };
const LEVELS = ["Лёгкий", "Обычный", "Сложный"];
const LEVEL_KEY = "zverobol.level";
const savedLevel = (): 0 | 1 | 2 => {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return v === "0" ? 0 : v === "2" ? 2 : 1;
  } catch { return 1; }
};

const INK = "#1b1420";
const comic = { border: `3px solid ${INK}`, boxShadow: `4px 4px 0 ${INK}`, borderRadius: 14 } as const;
const title = { fontWeight: 900, color: "#ffd23f", WebkitTextStroke: `2px ${INK}`, textShadow: `3px 3px 0 ${INK}`, letterSpacing: 1 } as const;

/** What the rewarded matches look like for the player, and the button to buy one more. */
export type Rewards = { text: string; buy: string | null; onBuy: () => void; busy: boolean };

function RewardsLine({ rewards }: { rewards?: Rewards }) {
  if (!rewards) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexWrap: "wrap", marginTop: 8, fontSize: 12, fontWeight: 700, color: INK }}>
      <span style={{ opacity: 0.8 }}>{rewards.text}</span>
      {rewards.buy && (
        <button type="button" disabled={rewards.busy} onClick={rewards.onBuy} style={{ padding: "5px 10px", borderRadius: 9, border: `2px solid ${INK}`, fontSize: 12, fontWeight: 900, background: "#ffd23f", color: INK, opacity: rewards.busy ? 0.6 : 1 }}>
          {rewards.busy ? "Покупка…" : rewards.buy}
        </button>
      )}
    </div>
  );
}

type Box = { w: number; h: number };
const measure = (): Box => ({ w: window.innerWidth, h: window.innerHeight });

function Final({ end, reward, rewards, onAgain, onExit }: { end: GameEnd; reward?: string | null; rewards?: Rewards; onAgain: () => void; onExit: () => void }) {
  const t = end.s.teams;
  const won = end.g0 > end.g1, draw = end.g0 === end.g1;
  const poss = t[0].possTicks + t[1].possTicks || 1;
  const row = (name: string, a: string | number, b: string | number) => (
    <div key={name} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "3px 0", fontSize: 13 }}>
      <b>{a}</b><span style={{ opacity: 0.8 }}>{name}</span><b>{b}</b>
    </div>
  );
  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(27,20,32,.55)", display: "flex", alignItems: "center", justifyContent: "center", color: INK }}>
      <div style={{ ...comic, width: 330, maxWidth: "90%", padding: 16, background: "#fff6e0", textAlign: "center" }}>
        {won && <VictoryChoir />}
        <div style={{ ...title, fontSize: 30, color: won ? "#ffd23f" : draw ? "#ffffff" : "#ff8fa8" }}>{won ? "ПОБЕДА!" : draw ? "НИЧЬЯ" : "ПРОИГРЫШ"}</div>
        <div style={{ fontSize: 34, fontWeight: 900, margin: "2px 0 8px" }}>{end.g0} : {end.g1}</div>
        {row("Удары", t[0].shots, t[1].shots)}
        {row("В створ", t[0].onTarget, t[1].onTarget)}
        {row("Пасы", t[0].passesOk, t[1].passesOk)}
        {row("Суперудары ⚡", t[0].supers, t[1].supers)}
        {row("Владение", `${Math.round((t[0].possTicks / poss) * 100)}%`, `${Math.round((t[1].possTicks / poss) * 100)}%`)}
        {row("Отборы", t[0].tackles, t[1].tackles)}
        {reward && <div style={{ marginTop: 8, fontSize: 15, fontWeight: 900, color: "#e63946" }}>{reward}</div>}
        <RewardsLine rewards={rewards} />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" onClick={onExit} style={{ ...comic, flex: 1, padding: 10, background: "#ffffff", color: INK, fontWeight: 800 }}>Выйти</button>
          <button type="button" onClick={onAgain} style={{ ...comic, flex: 1, padding: 10, background: "#ffd23f", color: INK, fontWeight: 900 }}>Ещё матч!</button>
        </div>
      </div>
    </div>
  );
}

function Roster({ team, seed }: { team: 0 | 1; seed: number }) {
  const kit = team ? AWAY_KIT : HOME_KIT;
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 12, fontWeight: 900, padding: "3px 6px", borderRadius: 8, background: kit.shirt, color: "#fff", border: `2px solid ${INK}` }}>{team ? SETUP.away : SETUP.home}</div>
      {castOf(seed)[team].map((h) => (
        <div key={h.name} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, fontSize: 12, textAlign: "left" }}>
          <span style={{ width: 14, height: 14, flex: "none", borderRadius: "50%", background: h.fur, border: `2px solid ${INK}` }} />
          <span style={{ lineHeight: 1.15 }}><b>{h.name}</b> <span style={{ opacity: 0.7 }}>{h.kind}</span><br />
            {h.trick ? <span style={{ color: h.fire[0], fontWeight: 800, WebkitTextStroke: "0.3px #1b1420" }}>⚡ {TRICK_NAME[h.trick]}</span> : <span style={{ opacity: 0.6 }}>в воротах</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

type Props = {
  onExit: () => void; demo?: boolean; onGame?: (g: ToonMatch) => void;
  /** A match starts / is played to the end (not called in a demo). */
  onKickOff?: () => void; onFullTime?: () => void;
  /** What the last match paid, and the rewarded matches left. */
  reward?: string | null; rewards?: Rewards;
};

export default function ToonArcade({ onExit, demo = false, onGame, onKickOff, onFullTime, reward, rewards }: Props) {
  const [box, setBox] = useState<Box>(measure);
  const [stage, setStage] = useState<"intro" | "play" | "end">(demo ? "play" : "intro");
  const [game, setGame] = useState<ToonMatch | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [message, setMessage] = useState<{ text: string; big: boolean; id: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [music, setMusic] = useState(musicEnabled);
  const [end, setEnd] = useState<GameEnd | null>(null);
  const [seed, setSeed] = useState(() => (Date.now() >>> 3) & 0xffffff);
  const [level, setLevel] = useState(savedLevel);
  const canvas = useRef<HTMLCanvasElement>(null);
  const leave = useRef<() => void>(() => {});
  const gameRef = useRef<ToonMatch | null>(null);

  const pickLevel = (v: 0 | 1 | 2) => {
    setLevel(v);
    try { localStorage.setItem(LEVEL_KEY, String(v)); } catch { /* not remembered */ }
  };
  const toggleMusic = () => {
    const on = !music;
    setMusic(on);
    setMusicEnabled(on);
    if (on) startMusic(); else stopMusic();
  };

  useEffect(() => {
    const on = () => setBox(measure());
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("orientationchange", on); };
  }, []);
  useLayoutEffect(() => { gameRef.current?.resize(box.w, box.h); }, [box]);

  useEffect(() => {
    if (stage !== "play" || !canvas.current) return undefined;
    const g = new ToonMatch(canvas.current, { ...SETUP, seed, level }, {
      onHud: setHud,
      onMessage: (text, big = false) => setMessage({ text, big, id: performance.now() }),
      onEnd: (e) => { setEnd(e); setStage("end"); if (!demo) onFullTime?.(); },
    }, demo);
    g.resize(window.innerWidth, window.innerHeight);
    gameRef.current = g;
    onGame?.(g);
    setGame(g);
    return () => { g.dispose(); gameRef.current = null; setGame(null); setHud(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per match
  }, [stage === "intro", seed]);

  useEffect(() => () => { leave.current(); }, []);

  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(null), message.big ? 2600 : 1700);
    return () => clearTimeout(t);
  }, [message]);

  // Keys, for a computer.
  useEffect(() => {
    if (!game) return undefined;
    const held = new Set<string>();
    const axes = () => {
      game.stick.x = (held.has("KeyD") || held.has("ArrowRight") ? 1 : 0) - (held.has("KeyA") || held.has("ArrowLeft") ? 1 : 0);
      game.stick.y = (held.has("KeyW") || held.has("ArrowUp") ? 1 : 0) - (held.has("KeyS") || held.has("ArrowDown") ? 1 : 0);
      game.sprint = held.has("ShiftLeft") || held.has("Space");
    };
    const down = (e: KeyboardEvent) => {
      held.add(e.code);
      axes();
      if (e.repeat) return;
      if (e.code === "KeyJ") game.act({ k: "shot", power: 0.75, curl: 0, chip: false });
      if (e.code === "KeyK") game.act({ k: "pass", power: 0.4 });
      if (e.code === "KeyL") game.act({ k: "through", power: 0.5 });
      if (e.code === "KeyI") game.act({ k: "super" });
      if (e.code === "KeyU") game.act({ k: "feint" });
      if (e.code === "KeyH") game.act({ k: "tackle" });
      if (e.code === "KeyG") game.act({ k: "slide" });
      if (e.code === "KeyQ") game.act({ k: "switch" });
    };
    const up = (e: KeyboardEvent) => { held.delete(e.code); axes(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [game]);

  const start = useCallback(() => {
    leave.current = enterImmersive();
    onKickOff?.();
    setStage("play");
  }, [onKickOff]);
  const again = () => {
    onKickOff?.();
    setEnd(null);
    setSeed((s) => s + 1);
    setStage("play");
  };
  const pause = (v: boolean) => {
    setPaused(v);
    if (game) game.paused = v;
  };
  const live = stage === "play" && hud && !hud.ended;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#3aa6ff", overflow: "hidden", zIndex: 60 }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: box.w, height: box.h, overflow: "hidden", font: "13px system-ui, -apple-system, sans-serif", color: "#fff", userSelect: "none", WebkitUserSelect: "none" }}>
        <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }} />

        {hud && (
          <div style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", borderRadius: 11, overflow: "hidden", fontWeight: 900, fontSize: 13, pointerEvents: "none", border: `2.5px solid ${INK}`, boxShadow: `3px 3px 0 ${INK}`, whiteSpace: "nowrap" }}>
            <span style={{ padding: "4px 8px", background: HOME_KIT.shirt }}>{SETUP.home}</span>
            <span style={{ padding: "4px 10px", background: "#ffd23f", color: INK, fontVariantNumeric: "tabular-nums" }}>{hud.g0} : {hud.g1}</span>
            <span style={{ padding: "4px 8px", background: AWAY_KIT.shirt }}>{SETUP.away}</span>
            <span style={{ padding: "4px 8px", background: hud.clock.startsWith("0:") && hud.clock < "0:11" ? "#e63946" : INK, fontVariantNumeric: "tabular-nums" }}>{hud.clock}</span>
          </div>
        )}
        {message && (
          <div key={message.id} style={{
            position: "absolute", top: message.big ? "26%" : 44, left: "50%", transform: `translateX(-50%) rotate(${message.big ? -3 : 0}deg)`, padding: message.big ? "6px 18px" : "4px 12px",
            borderRadius: 12, background: message.big ? "#ffd23f" : "rgba(255,246,224,.92)", color: INK, border: `${message.big ? 3 : 2}px solid ${INK}`, boxShadow: `3px 3px 0 ${INK}`,
            fontWeight: 900, fontSize: message.big ? 24 : 13, whiteSpace: "nowrap", pointerEvents: "none",
          }}>
            {message.text}
          </div>
        )}

        {live && !demo && game && (
          <>
            <Controls game={game} hud={hud!} w={box.w} h={box.h} toBox={(x, y) => ({ x, y })} />
            <button type="button" onClick={() => pause(true)} aria-label="Пауза" style={{ position: "absolute", left: 8, top: 6, width: 34, height: 30, borderRadius: 9, border: `2px solid ${INK}`, background: "#fff6e0", color: INK, fontSize: 13, fontWeight: 900 }}>II</button>
          </>
        )}

        {stage === "intro" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 14, background: "linear-gradient(180deg, #3aa6ff 0%, #8fd3ff 48%, #5cc14a 49%, #4fb03f 100%)", color: INK, overflowY: "auto" }}>
            <div style={{ ...comic, maxWidth: 420, width: "100%", textAlign: "center", padding: "12px 14px", background: "#fff6e0" }}>
              <div style={{ fontSize: 12, fontWeight: 800, opacity: 0.7 }}>VICTOR FC · 3 на 3 с вратарями · 1 минута</div>
              <div style={{ ...title, fontSize: 34, transform: "rotate(-2deg)", margin: "2px 0 8px" }}>ЗВЕРОБОЛ</div>
              <div style={{ display: "flex", gap: 10 }}>
                <Roster team={0} seed={seed} />
                <Roster team={1} seed={seed} />
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.35, textAlign: "left", marginTop: 10 }}>
                Мяч отскакивает от бортов, аутов нет. Стик слева: чуть — шаг, дальше — бег, до края — рывок колесом. <b>Пас</b> и <b>Разрез</b> — тому, кто в стороне стика, <b>Удар</b>: держи — сильнее. <b>Подкат</b> попал — соперник видит звёзды, промахнулся — лежишь сам. Пасы, отборы и удары копят <b>⚡</b> — у каждого героя свой суперудар.
              </div>
              <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 10 }}>
                {LEVELS.map((name, i) => (
                  <button key={name} type="button" onClick={() => pickLevel(i as 0 | 1 | 2)} style={{ padding: "7px 11px", borderRadius: 10, border: `2px solid ${INK}`, fontSize: 13, fontWeight: 800, background: level === i ? "#e63946" : "#ffffff", color: level === i ? "#fff" : INK }}>{name}</button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 12 }}>
                <button type="button" onClick={onExit} style={{ ...comic, padding: "10px 16px", background: "#ffffff", color: INK, fontWeight: 800 }}>Назад</button>
                <button type="button" onClick={start} style={{ ...comic, padding: "10px 26px", background: "#ffd23f", color: INK, fontWeight: 900, fontSize: 15 }}>На поле!</button>
              </div>
              <RewardsLine rewards={rewards} />
            </div>
          </div>
        )}
        {paused && (
          <div style={{ position: "absolute", inset: 0, background: "rgba(27,20,32,.55)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12 }}>
            <button type="button" onClick={toggleMusic} style={{ ...comic, padding: "11px 16px", background: "#ffffff", color: INK, fontWeight: 800 }}>{music ? "🎵 Музыка: вкл" : "🔇 Музыка: выкл"}</button>
            <button type="button" onClick={onExit} style={{ ...comic, padding: "11px 22px", background: "#ffffff", color: INK, fontWeight: 800 }}>Выйти из матча</button>
            <button type="button" onClick={() => pause(false)} style={{ ...comic, padding: "11px 26px", background: "#ffd23f", color: INK, fontWeight: 900 }}>Продолжить</button>
          </div>
        )}
        {stage === "end" && end && <Final end={end} reward={reward} rewards={rewards} onAgain={again} onExit={onExit} />}
      </div>
    </div>
  );
}
