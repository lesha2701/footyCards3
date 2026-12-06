/** «Аркада 4 на 4» on screen, the phone upright: the loading, the controls
 * and the HUD over the canvas, the final whistle. A dev prototype: no server,
 * no rewards. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { enterImmersive } from "@/lib/immersive";

import { loadMatchAssets } from "./assets";
import { musicEnabled, setMusicEnabled, startMusic, stopMusic } from "./sfx";
import Controls from "./Controls";
import { AWAY, HOME, MatchGame, type GameEnd, type Hud } from "./game";
import VictoryChoir from "@/components/common/VictoryChoir";

const SETUP = { home: "VICTOR FC", away: "Гости", homeRating: 0.78, awayRating: 0.76 };

const LEVELS = ["Лёгкий", "Обычный", "Сложный"];
const LEVEL_KEY = "arcade3.level";
const savedLevel = (): 0 | 1 | 2 => {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return v === "0" ? 0 : v === "2" ? 2 : 1;
  } catch { return 1; }
};

type Box = { w: number; h: number };

/** The screen as it is: the game is played upright. */
const measure = (): Box => ({ w: window.innerWidth, h: window.innerHeight });

const toBox = (_box: Box, x: number, y: number) => ({ x, y });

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

function Final({ end, reward, rewards, onAgain, onExit }: { end: GameEnd; reward?: string | null; rewards?: Rewards; onAgain: () => void; onExit: () => void }) {
  const t = end.s.teams;
  const won = end.g0 > end.g1, draw = end.g0 === end.g1;
  const row = (name: string, a: string | number, b: string | number) => (
    <div key={name} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "3px 0", fontSize: 13 }}>
      <b>{a}</b><span style={{ opacity: 0.75 }}>{name}</span><b>{b}</b>
    </div>
  );
  const poss = t[0].possTicks + t[1].possTicks || 1;
  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(4,14,26,.6)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
      <div style={{ width: 340, maxWidth: "90%", padding: 16, borderRadius: 18, background: "linear-gradient(160deg, rgba(212,32,47,.95), rgba(18,40,90,.95))", textAlign: "center", boxShadow: "0 8px 30px rgba(0,0,0,.4)" }}>
        {won && <VictoryChoir />}
        <div style={{ fontSize: 15, fontWeight: 800, color: won ? "#ffd23f" : draw ? "#fff" : "#ffb3c6" }}>{won ? "Победа!" : draw ? "Ничья" : "Поражение"}</div>
        <div style={{ fontSize: 30, fontWeight: 900, margin: "4px 0 8px" }}>{end.g0} : {end.g1}</div>
        {row("Удары", t[0].shots, t[1].shots)}
        {row("В створ", t[0].onTarget, t[1].onTarget)}
        {row("Пасы", t[0].passesOk, t[1].passesOk)}
        {row("Суперудары ⚡", t[0].supers, t[1].supers)}
        {row("Владение", `${Math.round((t[0].possTicks / poss) * 100)}%`, `${Math.round((t[1].possTicks / poss) * 100)}%`)}
        {row("Отборы", t[0].tackles, t[1].tackles)}
        {reward && <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: "#ffd23f" }}>{reward}</div>}
        <RewardsLine rewards={rewards} dark />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" onClick={onExit} style={{ flex: 1, padding: 11, borderRadius: 10, border: 0, background: "rgba(255,255,255,.18)", color: "#fff", fontWeight: 700 }}>Выйти</button>
          <button type="button" onClick={onAgain} style={{ flex: 1, padding: 11, borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё матч</button>
        </div>
      </div>
    </div>
  );
}

type Props = { onExit: () => void; demo?: boolean; onGame?: (g: MatchGame) => void; onKickOff?: () => void; onFullTime?: () => void; reward?: string | null; rewards?: Rewards };

export default function ArcadeGame({ onExit, demo = false, onGame, onKickOff, onFullTime, reward, rewards }: Props) {
  const [box, setBox] = useState<Box>(measure);
  const [stage, setStage] = useState<"intro" | "loading" | "play" | "end">(demo ? "loading" : "intro");
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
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
  const pickLevel = (v: 0 | 1 | 2) => {
    setLevel(v);
    try { localStorage.setItem(LEVEL_KEY, String(v)); } catch { /* the choice just isn't remembered */ }
  };
  const canvas = useRef<HTMLCanvasElement>(null);
  const leave = useRef<() => void>(() => {});
  const gameRef = useRef<MatchGame | null>(null);

  useEffect(() => {
    const on = () => setBox(measure());
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("orientationchange", on); };
  }, []);
  useLayoutEffect(() => { gameRef.current?.resize(box.w, box.h); }, [box]);

  useEffect(() => {
    if (stage !== "loading") return undefined;
    let gone = false;
    setFailed(null);
    loadMatchAssets(setShare).then((assets) => {
      if (gone) return;
      const g = new MatchGame(canvas.current!, assets, { ...SETUP, seed, level }, {
        onHud: setHud,
        onMessage: (text, big = false) => setMessage({ text, big, id: performance.now() }),
        onEnd: (e) => { setEnd(e); setStage("end"); onFullTime?.(); },
      }, demo);
      g.resize(box.w, box.h);
      gameRef.current = g;
      onGame?.(g);
      setGame(g);
      setStage("play");
      onKickOff?.();
    }).catch((e: unknown) => {
      console.error("arcade: the match didn't load", e);
      if (!gone) setFailed(e instanceof Error ? e.message : String(e));
    });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per match
  }, [stage === "loading", seed]);

  useEffect(() => () => { gameRef.current?.dispose(); gameRef.current = null; leave.current(); }, []);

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
  const live = stage === "play" && hud && !hud.replay && !hud.ended;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0b2a3a", overflow: "hidden", zIndex: 60 }}>
      <div style={{
        position: "absolute", left: 0, top: 0, width: box.w, height: box.h, overflow: "hidden",
        font: "13px system-ui, -apple-system, sans-serif", color: "#fff", userSelect: "none", WebkitUserSelect: "none",
      }}>
        <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", touchAction: "none" }} />

        {hud && (
          <div style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", borderRadius: 9, overflow: "hidden", fontWeight: 800, fontSize: 13, pointerEvents: "none", boxShadow: "0 1px 6px rgba(0,0,0,.35)", whiteSpace: "nowrap" }}>
            <span style={{ padding: "4px 9px", background: HOME.shirt, color: "#fff" }}>{SETUP.home}</span>
            <span style={{ padding: "4px 10px", background: "#123c6e", fontVariantNumeric: "tabular-nums" }}>{hud.g0} : {hud.g1}</span>
            <span style={{ padding: "4px 9px", background: AWAY.shirt, color: "#1c3f94" }}>{SETUP.away}</span>
            <span style={{ padding: "4px 9px", background: hud.clock.startsWith("0:") && hud.clock < "0:11" ? "#d6283a" : "rgba(18,40,70,.85)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{hud.clock}</span>
          </div>
        )}
        {hud?.replay && <div style={{ position: "absolute", top: 40, left: 14, padding: "3px 9px", borderRadius: 5, background: "#d4202f", fontWeight: 800, letterSpacing: 1, fontSize: 12 }}>ПОВТОР</div>}
        {message && !hud?.replay && (
          <div key={message.id} style={{ position: "absolute", top: message.big ? "28%" : 40, left: "50%", transform: "translateX(-50%)", padding: message.big ? "8px 22px" : "4px 12px", borderRadius: 10, background: message.big ? "linear-gradient(90deg, #d4202f, #ff9f1c)" : "rgba(10,30,50,.6)", fontWeight: message.big ? 900 : 600, fontSize: message.big ? 26 : 13, whiteSpace: "nowrap", pointerEvents: "none", textShadow: message.big ? "0 2px 0 rgba(0,0,0,.25)" : undefined }}>
            {message.text}
          </div>
        )}
        {hud?.replay && (
          <button type="button" onClick={() => game?.skipReplay()} style={{ position: "absolute", inset: 0, background: "transparent", border: 0 }} aria-label="Пропустить повтор" />
        )}

        {live && !demo && (
          <>
            <Controls game={game!} hud={hud!} w={box.w} h={box.h} toBox={(x, y) => toBox(box, x, y)} />
            <button type="button" onClick={() => pause(true)} aria-label="Пауза" style={{ position: "absolute", left: 8, top: 6, width: 34, height: 30, borderRadius: 8, border: 0, background: "rgba(10,30,50,.55)", color: "#fff", fontSize: 13, fontWeight: 800 }}>II</button>
          </>
        )}

        {stage === "intro" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", overflowY: "auto", padding: 16, background: "linear-gradient(180deg, #0f2740 0%, #1d4a6e 45%, #2f7a3a 46%, #24612e 100%)", color: "#1b2a3a" }}>
            <div style={{ margin: "auto", maxWidth: 440, textAlign: "center", padding: "14px 18px", borderRadius: 18, background: "rgba(255,255,255,.78)", boxShadow: "0 6px 24px rgba(0,0,0,.18)" }}>
              <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.7 }}>{SETUP.home} — {SETUP.away} · 4 на 4 с вратарями · 1 минута</div>
              <div style={{ fontSize: 26, fontWeight: 900, margin: "4px 0" }}>Аркада 4 на 4</div>
              <div style={{ fontSize: 13, lineHeight: 1.4, textAlign: "left" }}>
                Без аутов и офсайдов — мяч отскакивает от бортов. Стик слева: чуть наклонил — шаг, дальше — бег, до края — рывок. <b>Пас</b> и <b>Разрез</b> идут тому, кто в стороне стика. <b>Удар</b>: держи — сильнее. В обороне — <b>Подкат</b>: попал — соперник оглушён, промахнулся — лежишь сам. Пасы, отборы и удары в створ копят <b>суперудар ⚡</b> — «Молнию», которую вратарю почти не взять. Ничья — золотой гол.
              </div>
              <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 12 }}>
                {LEVELS.map((name, i) => (
                  <button key={name} type="button" onClick={() => pickLevel(i as 0 | 1 | 2)} style={{ padding: "8px 12px", borderRadius: 10, border: 0, fontSize: 13, fontWeight: 700, background: level === i ? "#d4202f" : "rgba(0,0,0,.08)", color: level === i ? "#fff" : "#1b2a3a" }}>{name}</button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12 }}>
                <button type="button" onClick={onExit} style={{ padding: "11px 18px", borderRadius: 10, border: 0, background: "rgba(0,0,0,.08)", color: "#1b2a3a", fontWeight: 700 }}>Назад</button>
                <button type="button" onClick={start} style={{ padding: "11px 26px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>На поле!</button>
              </div>
              <RewardsLine rewards={rewards} />
            </div>
          </div>
        )}
        {stage === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "#0b2a3a" }}>
            {failed !== null ? (
              <>
                <div>Не удалось загрузить матч</div>
                <div style={{ maxWidth: 300, fontSize: 11, opacity: 0.6, textAlign: "center", wordBreak: "break-word" }}>{failed}</div>
                <button type="button" onClick={() => { setFailed(null); setSeed((s) => s + 1); }} style={{ padding: "9px 18px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Ещё раз</button>
              </>
            ) : (
              <>
                <div>Команды выходят на поле…</div>
                <div style={{ width: 200, height: 6, borderRadius: 4, background: "rgba(255,255,255,.14)", overflow: "hidden" }}>
                  <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: "#ffd23f" }} />
                </div>
              </>
            )}
          </div>
        )}
        {paused && (
          <div style={{ position: "absolute", inset: 0, background: "rgba(5,20,34,.6)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <button type="button" onClick={toggleMusic} style={{ padding: "12px 16px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>{music ? "🎵 Музыка: вкл" : "🔇 Музыка: выкл"}</button>
            <button type="button" onClick={onExit} style={{ padding: "12px 22px", borderRadius: 10, border: 0, background: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700 }}>Выйти из матча</button>
            <button type="button" onClick={() => pause(false)} style={{ padding: "12px 26px", borderRadius: 10, border: 0, background: "#ffd23f", color: "#3a2200", fontWeight: 800 }}>Продолжить</button>
          </div>
        )}
        {stage === "end" && end && <Final end={end} reward={reward} rewards={rewards} onAgain={again} onExit={onExit} />}
      </div>
    </div>
  );
}
