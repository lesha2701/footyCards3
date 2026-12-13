/** The full-screen 3D training: the scene, the finger on top of it and the
 * HUD (attempts, what to do, each attempt's verdict). It reports the three
 * results; the caller sends them to the server and shows the coach. */
import { AnimatePresence, motion } from "framer-motion";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import ErrorBoundary from "@/components/common/ErrorBoundary";
import { swipeFromPoints, type SwipePoint } from "@/lib/freeKick3d/swipe";
import { haptic } from "@/lib/telegram";
import { clampPassAim, ATTEMPTS, DRIBBLE_DRILLS, isDribbleDrill, type Drill3D, type TrainingDrill } from "@/lib/training3d/drills";
import { clampLanding } from "@/lib/training3d/goalKick";
import {
  aimOnSwitch,
  canCurl,
  clampAim,
  heightOf,
  isCurled,
  powerAt,
  styleFor,
  sweetZone,
  type Foot,
  type FootPart,
  type KickHeight,
} from "@/lib/training3d/freeKick";

import type { Act, Input3D, Prompt } from "./TrainingScene3D";

const Scene = lazy(() => import("./TrainingScene3D"));

/** The strike's height and pace; the curl is its own switch (its way
 * follows the aim). */
/** The curl: none, the inside of the foot or its outside. */
type Spin = "none" | FootPart;
const SPINS: { code: Spin; label: string }[] = [
  { code: "none", label: "Прямой" },
  { code: "inside", label: "Щёчкой" },
  { code: "outside", label: "Внешней" },
];
const STYLES: { code: KickHeight; label: string }[] = [
  { code: "high", label: "Верхом" },
  { code: "dip", label: "Парашют" },
  { code: "low", label: "Низом" },
  { code: "power", label: "Пушка" },
];

const PROMPTS: Record<Prompt, string> = {
  aim: "Веди пальцем — наведи прицел на мишень, бей в зелёной зоне",
  drive: "Держи палец и веди игрока — через все ворота по порядку",
  cross: "Навес! Свайп к светящемуся кругу — сила свайпа = дальность",
  through: "Пас низом между манекенами — на ход в светящуюся зону",
  freekick: "Веди пальцем — двигай прицел, выбери удар и бей в зелёной зоне",
  goalkick: "Веди пальцем — куда выбить, и бей в зелёной зоне",
  pass: "Веди пальцем — наведи на светящиеся ворота, пасуй в зелёной зоне",
  tackle: "Когда круг загорится — свайп в сторону мяча",
  save: "Прыгай свайпом: вбок — в нижний угол, вбок и вверх — в верхний",
  watch: "",
};

interface Props {
  drill: TrainingDrill;
  name: string;
  zonePct?: number;
  intensityLabel?: string;
  ball?: string | null;
  /** The attempts, and how many slalom gates he went past outside the cones. */
  onFinish: (results: boolean[], gatesMissed: number) => void;
  onClose: () => void;
  /** The scene failed (no WebGL, a crash): play the 2D drill instead. */
  onFallback: () => void;
}

export default function Training3D({ drill: asked, name, zonePct = 0, intensityLabel, ball, onFinish, onClose, onFallback }: Props) {
  // A dribbling drill is the dribble scene with its one situation.
  const situation = isDribbleDrill(asked) ? DRIBBLE_DRILLS[asked] : undefined;
  const drill: Drill3D = isDribbleDrill(asked) ? "dribble" : asked;
  const input = useRef<Input3D>({ stick: null, swipe: null });
  const points = useRef<SwipePoint[]>([]);
  const downAt = useRef(0);
  const [ready, setReady] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>("watch");
  const [load, setLoad] = useState(0);
  // The floating stick under the finger in the slalom, and its clock.
  const [pad, setPad] = useState<{ x: number; y: number; kx: number; ky: number } | null>(null);
  const [clock, setClock] = useState<number | null>(null);
  // The free kick: the strike picked and the swinging power marker.
  const [fkStyle, setFkStyle] = useState<KickHeight>("high");
  const [spin, setSpin] = useState<Spin>("inside");
  const [foot, setFoot] = useState<Foot>("right");
  const [power, setPower] = useState(0);
  const [struck, setStruck] = useState<number | null>(null);
  const aimingFk = drill === "freekick" && prompt === "freekick";
  // The goal kick shares the free kick's power marker and «Бей».
  const aimingGk = drill === "goalkick" && prompt === "goalkick";
  // «Удар по мишеням» (the crosshair on the goal) and the mini-goal pass
  // (a spot on the grass): the same marker and «Бей».
  const aimingShot = drill === "shot" && prompt === "aim";
  const aimingPass = drill === "pass" && prompt === "pass";
  const aimingPower = aimingFk || aimingGk || aimingShot || aimingPass;
  useEffect(() => {
    if (!aimingPower) return;
    setStruck(null);
    const fk = input.current.fk;
    if (fk) {
      setFkStyle(heightOf(fk.style));
      setSpin(isCurled(fk.style) || !canCurl(heightOf(fk.style)) ? fk.part : "none");
      setFoot(fk.foot);
    }
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      setPower(powerAt((performance.now() - start) / 1000));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [aimingPower]);
  // Either way of a curl will do: the scene turns it by the foot and part.
  const applyStrike = (h: KickHeight, sp: Spin) => {
    const fk = input.current.fk;
    if (!fk) return;
    const next = styleFor(h, sp !== "none" && canCurl(h));
    if (sp !== "none") fk.part = sp;
    fk.aim = aimOnSwitch(fk.style, next, fk.aim);
    fk.style = next;
  };
  const pickStyle = (code: KickHeight) => {
    setFkStyle(code);
    applyStrike(code, spin);
  };
  const pickSpin = (sp: Spin) => {
    if (!canCurl(fkStyle)) return;
    setSpin(sp);
    applyStrike(fkStyle, sp);
  };
  const pickFoot = (f: Foot) => {
    setFoot(f);
    if (input.current.fk) input.current.fk.foot = f;
  };
  const strikeFk = () => {
    const fk = aimingGk ? input.current.gk : aimingPass ? input.current.pass : input.current.fk;
    if (!fk || struck !== null) return;
    fk.fire = power;
    setStruck(power);
    haptic("medium");
  };
  const [results, setResults] = useState<boolean[]>([]);
  const [flash, setFlash] = useState<{ key: number; hit: boolean; text: string; small?: boolean } | null>(null);
  // A fresh draw each time (`?seed=` pins one: the lab's demos).
  const seed = useMemo(() => Number(new URLSearchParams(window.location.search).get("seed")) || Math.floor(Math.random() * 2 ** 31), []);
  const done = useRef<boolean[]>([]);
  const gatesMissed = useRef(0);

  // The slalom past its gates: the buttons fire on the run.
  const finishing = drill === "dribble" && (prompt === "aim" || prompt === "cross" || prompt === "through");
  const shownPrompt =
    drill === "dribble"
      ? prompt === "drive"
        ? "Веди джойстиком — через ворота и мимо защитников"
        : finishing
          ? { aim: "Бей! Джойстик — куда, держи кнопку — сила", cross: "Навес на партнёра! Джойстик — куда, держи — сила", through: "Пас между манекенами в зону!" }[prompt as "aim" | "cross" | "through"]
          : PROMPTS[prompt]
      : PROMPTS[prompt];

  const onResult = useCallback((hit: boolean, text: string) => {
    haptic(hit ? "medium" : "light");
    done.current = [...done.current, hit];
    setResults(done.current);
    setFlash({ key: done.current.length, hit, text });
  }, []);
  const onGateMiss = useCallback(() => {
    haptic("light");
    gatesMissed.current += 1;
    setFlash({ key: 100 + gatesMissed.current, hit: false, text: "Мимо ворот — меньше опыта", small: true });
  }, []);
  const onEnd = useCallback(() => onFinish(done.current, gatesMissed.current), [onFinish]);

  /** The finger in the scene's screen coordinates (−1…1, y up). */
  const pointAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    input.current.passPointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (aimingPass && struck === null) pointAt(e);
    try {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // Not a live pointer (some webviews): the moves still come to this layer.
    }
    points.current = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    downAt.current = performance.now();
    stick(e);
  };
  /** The drag from where the finger went down, in viewport heights. */
  const stick = (e: ReactPointerEvent<HTMLDivElement>) => {
    const first = points.current[0];
    if (!first) return;
    const h = e.currentTarget.getBoundingClientRect().height || window.innerHeight;
    input.current.stick = { dx: (e.clientX - first.x) / h, dy: (e.clientY - first.y) / h };
    if (prompt === "drive" || finishing) {
      // The knob goes no further than the ring.
      const ddx = e.clientX - first.x;
      const ddy = e.clientY - first.y;
      const len = Math.hypot(ddx, ddy);
      const k = len > 44 ? 44 / len : 1;
      setPad({ x: first.x, y: first.y, kx: ddx * k, ky: ddy * k });
    }
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!points.current.length) return;
    const prev = points.current[points.current.length - 1];
    points.current.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    // The free kick: the finger moves the crosshair on the goal.
    // The goal kick: the finger moves the landing spot up the pitch (the
    // camera looks +z from behind the keeper: screen right is −x).
    const gk = input.current.gk;
    if (aimingGk && gk && struck === null) {
      const h = e.currentTarget.getBoundingClientRect().height || window.innerHeight;
      gk.aim = clampLanding({ x: gk.aim.x - ((e.clientX - prev.x) / h) * 30, z: gk.aim.z - ((e.clientY - prev.y) / h) * 40 });
      return;
    }
    // The pass: the target is the grass under the finger (the scene puts it there).
    if (aimingPass && struck === null) {
      pointAt(e);
      return;
    }
    const fk = input.current.fk;
    if ((aimingFk || aimingShot) && fk && struck === null) {
      const h = e.currentTarget.getBoundingClientRect().height || window.innerHeight;
      fk.aim = clampAim({ x: fk.aim.x + ((e.clientX - prev.x) / h) * 9, y: fk.aim.y - ((e.clientY - prev.y) / h) * 6 }, fk.style);
      return;
    }
    stick(e);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pts = points.current;
    points.current = [];
    input.current.stick = null;
    setPad(null);
    if (!pts.length || drill === "freekick" || drill === "goalkick") return;
    pts.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    const r = e.currentTarget.getBoundingClientRect();
    const h = r.height || window.innerHeight;
    const first = pts[0];
    const last = pts[pts.length - 1];
    let dx = (last.x - first.x) / h;
    const dy = (last.y - first.y) / h;
    // A tap in the tackle: the half of the screen it's on is the side.
    if (drill === "tackle" && Math.hypot(dx, dy) < 0.03) dx = first.x - r.left < r.width / 2 ? -0.1 : 0.1;
    if (drill === "save" && Math.hypot(dx, dy) < 0.03) return;
    input.current.swipe = {
      dx,
      dy,
      durationMs: Math.max(40, last.t - first.t),
      shot: swipeFromPoints(pts, h),
      startedAt: downAt.current,
    };
  };

  // ---- The keyboard (playing on a computer) ------------------------------
  // EA FC's classic keyboard: arrows — move / aim; D — shot, S — pass,
  // A — cross (lob), W — through ball; held = power. Space / Enter strike too.
  // The keeper's dive (no EA key for it): Q W E / A S D or the arrows.
  const keys = useRef(new Set<string>());
  const kb = useRef({ drill, prompt, finishing, aimingFk, aimingGk, aimingShot, aimingPass, struck, strikeFk });
  kb.current = { drill, prompt, finishing, aimingFk, aimingGk, aimingShot, aimingPass, struck, strikeFk };
  useEffect(() => {
    const dir = () => {
      const k = keys.current;
      const x = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0);
      const y = (k.has("ArrowDown") ? 1 : 0) - (k.has("ArrowUp") ? 1 : 0);
      return { x, y };
    };
    const swipe = (dx: number, dy: number, ms: number) => {
      const h = window.innerHeight;
      const now = performance.now();
      const pts = Array.from({ length: 8 }, (_, i) => ({ x: (dx * h * i) / 7, y: (dy * h * i) / 7, t: now + (ms * i) / 7 }));
      input.current.swipe = { dx, dy, durationMs: ms, shot: swipeFromPoints(pts, h), startedAt: now };
    };
    const DIVES: Record<string, [number, number]> = {
      KeyQ: [-0.3, -0.2], KeyW: [0, -0.2], ArrowUp: [0, -0.2], KeyE: [0.3, -0.2],
      KeyA: [-0.3, 0.08], ArrowLeft: [-0.3, 0.08], KeyD: [0.3, 0.08], ArrowRight: [0.3, 0.08], KeyS: [0, 0.1], ArrowDown: [0, 0.1],
    };
    const MOVE = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

    const onDown = (e: KeyboardEvent) => {
      const c = kb.current;
      if (MOVE.has(e.code) || e.code === "Space") e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat) return;
      keys.current.add(e.code);
      if (c.drill === "save" && DIVES[e.code]) {
        swipe(DIVES[e.code][0], DIVES[e.code][1], 160);
        return;
      }
      if (c.drill === "tackle" && (e.code === "ArrowLeft" || e.code === "ArrowRight")) {
        swipe(e.code === "ArrowLeft" ? -0.1 : 0.1, 0, 120);
        return;
      }
      // Free kick / target shot: D (shot); goal kick: A (lob); pass: S — or Space / Enter.
      const fkKey = c.aimingGk ? "KeyA" : c.aimingPass ? "KeyS" : "KeyD";
      if ((c.aimingFk || c.aimingGk || c.aimingShot || c.aimingPass) && (e.code === "Space" || e.code === "Enter" || e.code === fkKey) && c.struck === null) {
        c.strikeFk();
        return;
      }
    };
    const onUp = (e: KeyboardEvent) => {
      keys.current.delete(e.code);

    };
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const c = kb.current;
      const d = dir();
      if (c.drill === "dribble" && (c.prompt === "drive" || c.finishing)) {
        if (d.x || d.y) input.current.stick = { dx: d.x * 0.11, dy: d.y * 0.11 };
      }
      if (d.x || d.y) {
        const fk = input.current.fk;
        const gk = input.current.gk;
        const pa = input.current.pass;
        if (c.aimingPass && pa && c.struck === null) input.current.passPointer = null;
        if (c.aimingPass && pa && c.struck === null) pa.aim = clampPassAim({ x: pa.aim.x + d.x * 6 * dt, z: pa.aim.z + d.y * 7 * dt });
        if ((c.aimingFk || c.aimingShot) && fk && c.struck === null) fk.aim = clampAim({ x: fk.aim.x + d.x * 3 * dt, y: fk.aim.y - d.y * 2 * dt }, fk.style);
        if (c.aimingGk && gk && c.struck === null) gk.aim = clampLanding({ x: gk.aim.x - d.x * 14 * dt, z: gk.aim.z - d.y * 18 * dt });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Let go of a direction: the stick centres.
    const release = (e: KeyboardEvent) => {
      if (MOVE.has(e.code) && kb.current.drill === "dribble" && !points.current.length) {
        const d = dir();
        input.current.stick = d.x || d.y ? { dx: d.x * 0.11, dy: d.y * 0.11 } : null;
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("keyup", release);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("keyup", release);
    };
  }, []);
  const desktop = useMemo(() => typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches, []);
  const KEY_HINTS: Record<Drill3D, string> = {
    dribble: "Клавиатура как в EA FC: стрелки — вести, D — удар, S — пас, W — пас в разрез, A — навес (держи — сильнее)",
    freekick: "Клавиатура как в EA FC: стрелки — прицел, D — удар",
    goalkick: "Клавиатура как в EA FC: стрелки — куда выбить, A — выбить",
    shot: "Клавиатура как в EA FC: стрелки — прицел, D — удар (в зелёной зоне)",
    pass: "Клавиатура как в EA FC: стрелки — куда, S — пас (в зелёной зоне)",
    tackle: "Клавиатура: ← / → — подкат в эту сторону",
    save: "Клавиатура: Q W E — верх, A S D — низ (или стрелки) — прыжок",
  };

  return (
    <div className="fixed inset-0 z-[60] select-none bg-[#0b1a10]" data-testid="training-3d">
      <ErrorBoundary fallback={() => <Crash onFallback={onFallback} />}>
        <Suspense fallback={null}>
          <Scene
            drill={drill}
            situation={situation}
            seed={seed}
            zonePct={zonePct}
            input={input}
            ball={ball}
            onReady={() => setReady(true)}
            onProgress={setLoad}
            onClock={setClock}
            onPrompt={setPrompt}
            onResult={onResult}
            onGateMiss={onGateMiss}
            onFinish={onEnd}
          />
        </Suspense>
      </ErrorBoundary>

      {/* The finger. */}
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          points.current = [];
          input.current.stick = null;
          setPad(null);
        }}
      />

      {/* Top: what and how far. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-4 pb-8 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-micro font-semibold uppercase tracking-wider text-accent-lime">
              Тренировка{intensityLabel ? ` · ${intensityLabel}` : ""}
            </p>
            <p className="font-display text-base font-bold leading-tight text-white">{name}</p>
          </div>
          <div className="flex gap-1.5">
            {Array.from({ length: ATTEMPTS }).map((_, i) => (
              <span
                key={i}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  results[i] === true
                    ? "bg-accent-lime text-bg-base"
                    : results[i] === false
                      ? "bg-red-500/80 text-white"
                      : i === results.length
                        ? "bg-white/25 text-white ring-2 ring-white/70"
                        : "bg-white/10 text-white/60"
                }`}
              >
                {results[i] === true ? "✓" : results[i] === false ? "✕" : i + 1}
              </span>
            ))}
          </div>
          <button
            onClick={onClose}
            aria-label="Закрыть"
            className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-lg text-white"
          >
            ✕
          </button>
        </div>
      </div>

      {drill === "dribble" && ready && (prompt === "drive" || finishing) && (
        <ActionButtons
          live={finishing}
          want={prompt === "cross" ? "cross" : prompt === "through" ? "pass" : "shot"}
          onFire={(kind, power) => {
            input.current.charge = null;
            input.current.act = { kind, power };
          }}
          onCharge={(c) => {
            input.current.charge = c;
          }}
        />
      )}

      {/* The slalom: the stick under the finger and the clock. */}
      {pad && (
        <div className="pointer-events-none absolute" style={{ left: pad.x - 44, top: pad.y - 44 }}>
          <div className="h-[88px] w-[88px] rounded-full border-2 border-white/40 bg-black/20 backdrop-blur-[2px]" />
          <div
            className="absolute h-10 w-10 rounded-full bg-accent-lime/90 shadow-lg"
            style={{ left: 24 + pad.kx, top: 24 + pad.ky }}
          />
        </div>
      )}
      {clock !== null && ready && (
        <div className="pointer-events-none absolute inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] flex justify-center">
          <span
            className={`rounded-full px-4 py-1 font-display text-2xl font-bold tabular-nums ${
              clock <= 3 ? "bg-red-500/80 text-white" : "bg-black/45 text-white"
            }`}
            data-testid="training-3d-clock"
          >
            {clock.toFixed(1)}
          </span>
        </div>
      )}

      {/* The verdict of an attempt. */}
      <AnimatePresence>
        {flash && (
          <motion.div
            key={flash.key}
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ type: "spring", stiffness: 380, damping: 20 }}
            onAnimationComplete={() => setTimeout(() => setFlash((f) => (f?.key === flash.key ? null : f)), 900)}
            className={`pointer-events-none absolute inset-x-0 flex justify-center ${flash.small ? "top-[58%]" : "top-[30%]"}`}
          >
            <span
              className={`rounded-2xl font-display font-bold shadow-2xl ${flash.small ? "px-4 py-2 text-base" : "px-6 py-3 text-3xl"} ${
                flash.hit ? "bg-accent-lime text-bg-base" : "bg-black/60 text-white"
              }`}
            >
              {flash.text}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {aimingFk && ready && (
        <FreeKickSide
          style={fkStyle}
          onStyle={pickStyle}
          spin={canCurl(fkStyle) ? spin : "none"}
          curlable={canCurl(fkStyle)}
          onSpin={pickSpin}
          foot={foot}
          onFoot={pickFoot}
        />
      )}

      {/* Bottom: what to do now. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-10 text-center">
        {aimingPower && ready && (
          <FreeKickPower power={struck ?? power} zone={sweetZone(results.length, zonePct)} struck={struck !== null} onStrike={strikeFk} />
        )}
        {shownPrompt && ready && (!aimingPower || aimingShot || aimingPass) && (
          // The aim drills keep their one line of help above the marker.
          <p className="mx-auto max-w-xs rounded-2xl bg-black/40 px-4 py-2 text-sm font-semibold text-white backdrop-blur" data-testid="training-3d-prompt">
            {shownPrompt}
          </p>
        )}
        {desktop && ready && (
          <p className="mx-auto mt-2 max-w-sm text-[11px] font-medium text-white/60" data-testid="training-3d-keys">
            {KEY_HINTS[drill]}
          </p>
        )}
      </div>

      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0b1a10]">
          <span className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-accent-lime" />
          <p className="text-sm text-white/70">Выходим на поле… {Math.round(load * 100)}%</p>
        </div>
      )}
    </div>
  );
}

function Crash({ onFallback }: { onFallback: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0b1a10] p-6 text-center">
      <p className="text-sm text-white/80">3D не запустилось на этом устройстве.</p>
      <button onClick={onFallback} className="rounded-xl bg-floodlight px-4 py-2 text-sm font-bold text-bg-base">
        Тренироваться в 2D
      </button>
    </div>
  );
}

/** The free kick's choice, a glass strip under the header: the strike
 * (tiles drawing its flight), then the foot and the curl. */
function FreeKickSide({
  style, onStyle, spin, curlable, onSpin, foot, onFoot,
}: {
  style: KickHeight;
  onStyle: (s: KickHeight) => void;
  spin: Spin;
  curlable: boolean;
  onSpin: (s: Spin) => void;
  foot: Foot;
  onFoot: (f: Foot) => void;
}) {
  const seg = "flex rounded-full bg-white/[0.07] p-0.5 ring-1 ring-white/10";
  return (
    <div
      className="pointer-events-auto absolute inset-x-2 top-[64px] mx-auto max-w-sm rounded-[22px] bg-[#07120b]/65 p-1.5 ring-1 ring-white/10 backdrop-blur-md"
      data-testid="free-kick-panel"
    >
      <div className="grid grid-cols-4 gap-1">
        {STYLES.map((s) => {
          const on = style === s.code;
          return (
            <button
              key={s.code}
              onClick={() => onStyle(s.code)}
              className={`flex items-center justify-center gap-1 rounded-[14px] py-1 transition-all ${
                on ? "bg-accent-lime/15 text-accent-lime ring-2 ring-accent-lime" : "text-white/70"
              }`}
            >
              <StrikeIcon kind={s.code} curl={spin !== "none" && canCurl(s.code)} />
              <span className="text-[10px] font-bold leading-none">{s.label}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <div className={seg} data-testid="free-kick-foot">
          {(["left", "right"] as const).map((f) => (
            <button
              key={f}
              onClick={() => onFoot(f)}
              aria-label={f === "left" ? "Левая нога" : "Правая нога"}
              className={`flex items-center gap-1 rounded-full px-2 py-1 text-[10.5px] font-bold transition-colors ${
                foot === f ? "bg-white text-[#07120b]" : "text-white/60"
              }`}
            >
              <BootIcon left={f === "left"} />
              {f === "left" ? "Левая" : "Правая"}
            </button>
          ))}
        </div>
        <div className={`${seg} flex-1 transition-opacity ${curlable ? "" : "opacity-35"}`} data-testid="free-kick-curl">
          {SPINS.map((o) => (
            <button
              key={o.code}
              disabled={!curlable}
              onClick={() => onSpin(o.code)}
              className={`flex-1 rounded-full py-1 text-[10.5px] font-bold transition-colors ${
                spin === o.code ? "bg-accent-lime text-[#07120b]" : "text-white/60"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The power gauge with its green zone and the round strike button that
 * glows while the needle is in the zone. */
function FreeKickPower({
  power, zone, struck, onStrike,
}: {
  power: number;
  zone: { from: number; to: number };
  struck: boolean;
  onStrike: () => void;
}) {
  const inZone = power >= zone.from && power <= zone.to;
  const mid = (zone.from + zone.to) / 2;
  return (
    <div className="pointer-events-auto mx-auto mb-1 flex max-w-sm items-center gap-3 rounded-[24px] bg-[#07120b]/65 py-2.5 pl-4 pr-2.5 text-left ring-1 ring-white/10 backdrop-blur-md">
      <div className="flex-1">
        <div className="mb-1 flex justify-between text-[9px] font-bold uppercase tracking-[0.14em] text-white/40">
          <span>Сила</span>
          <span className={inZone ? "text-accent-lime" : ""}>{inZone ? "в зоне" : struck ? "" : "лови зону"}</span>
        </div>
        <div className="relative h-5">
          <div className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/10">
            <div className="absolute inset-0 bg-gradient-to-r from-sky-400/40 via-amber-300/45 to-rose-500/60" />
            {[0.2, 0.4, 0.6, 0.8].map((t) => (
              <div key={t} className="absolute inset-y-0 w-px bg-black/35" style={{ left: `${t * 100}%` }} />
            ))}
          </div>
          <div
            className="absolute top-1/2 h-3.5 -translate-y-1/2 rounded-full bg-accent-lime shadow-[0_0_14px_rgba(190,242,100,0.75)]"
            style={{ left: `${zone.from * 100}%`, width: `${(zone.to - zone.from) * 100}%` }}
          />
          <div className="absolute top-1/2 h-2 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-[#07120b]/70" style={{ left: `${mid * 100}%` }} />
          <div className="absolute inset-y-0 -translate-x-1/2" style={{ left: `${power * 100}%` }}>
            <div className="mx-auto h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-white" />
            <div className="mx-auto h-[14px] w-[3px] rounded-b-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]" />
          </div>
        </div>
        <p className="mt-1 text-[9.5px] font-semibold text-white/40">Веди пальцем по экрану — прицел</p>
      </div>
      <button
        onClick={onStrike}
        disabled={struck}
        className={`relative grid h-[58px] w-[58px] shrink-0 place-items-center rounded-full bg-accent-lime font-display text-[15px] font-black uppercase text-[#07120b] shadow-[0_6px_20px_rgba(190,242,100,0.4)] transition-transform active:scale-95 disabled:opacity-50 ${
          inZone && !struck ? "scale-105" : ""
        }`}
        data-testid="free-kick-strike"
      >
        {inZone && !struck && <span className="absolute inset-0 animate-ping rounded-full bg-accent-lime/50" />}
        <span className="relative">Бей</span>
      </button>
    </div>
  );
}

/** The slalom's buttons on the right: hold to charge (the ring fills),
 * release to play it. Locked until the gates and sleds are behind him; the
 * one the situation wants glows. */
function ActionButtons({
  live,
  want,
  onFire,
  onCharge,
}: {
  live: boolean;
  want: Act;
  onFire: (kind: Act, power: number) => void;
  /** The button held down and its power so far (the shot's ring on the goal). */
  onCharge?: (c: { kind: Act; power: number } | null) => void;
}) {
  const [held, setHeld] = useState<{ kind: Act; from: number } | null>(null);
  const [power, setPower] = useState(0);
  // The keyboard as in EA FC: D — shot, S — pass, W — through ball,
  // A — cross; Space shoots too; held = power.
  const live$ = useRef(live);
  live$.current = live;
  const fire$ = useRef(onFire);
  fire$.current = onFire;
  const kbHeld = useRef<{ kind: Act; from: number; code: string } | null>(null);
  useEffect(() => {
    const KEYS: Record<string, Act> = { KeyD: "shot", Space: "shot", KeyS: "pass", KeyW: "pass", KeyA: "cross" };
    const down = (e: KeyboardEvent) => {
      const kind = KEYS[e.code];
      if (!kind || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !live$.current || kbHeld.current) return;
      kbHeld.current = { kind, from: performance.now(), code: e.code };
      setPower(0);
      setHeld({ kind, from: kbHeld.current.from });
    };
    const up = (e: KeyboardEvent) => {
      const h = kbHeld.current;
      if (!h || h.code !== e.code) return;
      kbHeld.current = null;
      fire$.current(h.kind, Math.min(1, (performance.now() - h.from) / 900));
      setHeld(null);
      setPower(0);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);
  useEffect(() => {
    if (!held) return;
    let raf = 0;
    const tick = () => {
      setPower(Math.min(1, (performance.now() - held.from) / 900));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [held]);
  const charge$ = useRef(onCharge);
  charge$.current = onCharge;
  useEffect(() => {
    charge$.current?.(held ? { kind: held.kind, power } : null);
  }, [held, power]);
  const press = (kind: Act) => (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (!live) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // not a live pointer
    }
    setPower(0);
    setHeld({ kind, from: performance.now() });
  };
  const release = (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (!held) return;
    onFire(held.kind, Math.min(1, (performance.now() - held.from) / 900));
    setHeld(null);
    setPower(0);
  };
  const BUTTONS: { kind: Act; label: string; size: number; at: { right: number; bottom: number } }[] = [
    { kind: "shot", label: "Удар", size: 78, at: { right: 18, bottom: 30 } },
    { kind: "cross", label: "Навес", size: 58, at: { right: 108, bottom: 22 } },
    { kind: "pass", label: "Пас", size: 58, at: { right: 30, bottom: 122 } },
  ];
  return (
    <div className="pointer-events-none absolute bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-0 h-[210px] w-[200px]" data-testid="dribble-actions">
      {BUTTONS.map((b) => {
        const on = held?.kind === b.kind;
        const hot = live && b.kind === want;
        const r = b.size / 2 - 3;
        const c = 2 * Math.PI * r;
        return (
          <button
            key={b.kind}
            onPointerDown={press(b.kind)}
            onPointerUp={release}
            onPointerCancel={release}
            data-testid={`dribble-${b.kind}`}
            className={`pointer-events-auto absolute grid touch-none place-items-center rounded-full font-display font-black uppercase transition-[opacity,transform] ${
              live ? "opacity-100" : "opacity-35"
            } ${on ? "scale-95" : ""} ${
              hot ? "bg-accent-lime text-[#07120b] shadow-[0_0_22px_rgba(190,242,100,0.55)]" : "bg-[#07120b]/70 text-white ring-1 ring-white/25 backdrop-blur-md"
            }`}
            style={{ width: b.size, height: b.size, right: b.at.right, bottom: b.at.bottom, fontSize: b.size > 70 ? 15 : 12 }}
          >
            {on && (
              <svg className="absolute inset-0 -rotate-90" viewBox={`0 0 ${b.size} ${b.size}`} aria-hidden>
                <circle cx={b.size / 2} cy={b.size / 2} r={r} fill="none" stroke={hot ? "#07120b" : "#c6e63a"} strokeOpacity={0.25} strokeWidth="5" />
                <circle
                  cx={b.size / 2}
                  cy={b.size / 2}
                  r={r}
                  fill="none"
                  stroke={power > 0.85 ? "#ef4444" : hot ? "#07120b" : "#c6e63a"}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={c}
                  strokeDashoffset={c * (1 - power)}
                />
              </svg>
            )}
            <span className="relative">{b.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A boot, toe pointing out to its side. */
function BootIcon({ left }: { left: boolean }) {
  return (
    <svg viewBox="0 0 16 12" className="h-3 w-3.5" style={{ transform: left ? "scaleX(-1)" : undefined }} aria-hidden>
      <path d="M3 1h4v4.5c0 .6.4 1 1 1.2l5 1.6c.9.3 1.5 1.1 1.5 2V11H2.2c-.7 0-1.2-.5-1.2-1.2V3c0-1.1.9-2 2-2z" fill="currentColor" />
    </svg>
  );
}

/** The strike drawn as its flight: from the ball (bottom) to the goal (top),
 * past the wall (the bar in the middle). */
function StrikeIcon({ kind, curl }: { kind: KickHeight; curl: boolean }) {
  const low = kind === "low";
  const path = {
    high: curl ? "M10 34 C 2 22, 8 10, 26 6" : "M10 34 C 12 18, 20 8, 24 6",
    dip: "M10 34 C 12 4, 22 2, 26 12",
    low: curl ? "M8 35 C 26 37, 34 30, 30 14" : "M8 35 L 30 33",
    power: "M10 34 L 26 6",
  }[kind];
  return (
    <svg viewBox="0 0 36 40" className="h-6 w-6 shrink-0" aria-hidden>
      <rect x="6" y="3" width="24" height="9" rx="1" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.5" />
      <rect x="13" y="19" width="10" height="7" rx="2" fill="currentColor" fillOpacity=".22" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      {kind === "power" && <path d="M14 30 l-3 -1 M17 25 l-3 -1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeOpacity=".6" />}
      <circle cx={low ? 8 : 10} cy={low ? 35 : 34} r="3" fill="currentColor" />
    </svg>
  );
}
