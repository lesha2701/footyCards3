import { animate, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

import {
  finishMyPlayerTraining, startMyPlayerTraining,
  type MyPlayerDrill, type MyPlayerIntensity, type MyPlayerTrainingReport, type MyPlayerView,
} from "@/api/myPlayer";
import Training3D from "@/components/training3d/Training3D";
import { formatGameError } from "@/lib/errors";
import { canRun3D } from "@/lib/training3d/webgl";
import { haptic, hapticNotify } from "@/lib/telegram";

interface Props {
  drill: MyPlayerDrill;
  name: string;
  hint: string;
  maxHits: number;
  /** The profile setting: "2d" opens the light view (less XP). */
  view?: "3d" | "2d";
  xp2dPct?: number;
  xpBase: number;
  xpPerHit: number;
  /** The load chosen before the run (sent to the server at the start). */
  intensity?: MyPlayerIntensity;
  /** «Личный штаб»: the technique coach widens the target by this %. */
  zonePct?: number;
  /** «Мой игрок»'s ball skin for the 3D drills. */
  ball?: string | null;
  onDone: (view: MyPlayerView) => void;
  onClose: () => void;
}

interface BarSpec {
  kind: "bar";
  /** What moves: the marker (ball) or the target (an opponent). */
  moving: "marker" | "target";
  marker: string;
  target: string;
  shots: { width: number; speed: number }[];
  hit: string;
  miss: string;
  button: string;
  bar: string;
}

interface PickSpec {
  kind: "pick";
  /** Three lanes; one lights up — tap it before the window closes. */
  lanes: [string, string, string];
  lit: string;
  windows: number[];
  hit: string;
  miss: string;
  prompt: string;
}

// Each attempt is harder: a narrower target and faster movement, or a shorter window.
const DRILLS: Record<MyPlayerDrill, BarSpec | PickSpec> = {
  shot: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🥅", button: "Удар!", hit: "Гол!", miss: "Мимо",
    shots: [{ width: 26, speed: 0.9 }, { width: 20, speed: 1.15 }, { width: 14, speed: 1.4 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  dribble: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🚧", button: "Проход!", hit: "Прошёл!", miss: "Сбил фишку",
    shots: [{ width: 24, speed: 0.95 }, { width: 18, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  dribble_beat: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🚧", button: "Проход!", hit: "Прошёл!", miss: "Сбил фишку",
    shots: [{ width: 24, speed: 0.95 }, { width: 18, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  dribble_keeper: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🚧", button: "Проход!", hit: "Прошёл!", miss: "Сбил фишку",
    shots: [{ width: 24, speed: 0.95 }, { width: 18, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  dribble_cross: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🚧", button: "Проход!", hit: "Прошёл!", miss: "Сбил фишку",
    shots: [{ width: 24, speed: 0.95 }, { width: 18, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  dribble_through: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🚧", button: "Проход!", hit: "Прошёл!", miss: "Сбил фишку",
    shots: [{ width: 24, speed: 0.95 }, { width: 18, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  tackle: {
    kind: "bar", moving: "target", marker: "🦵", target: "🏃", button: "Подкат!", hit: "Отбор!", miss: "Обыграл",
    shots: [{ width: 22, speed: 0.85 }, { width: 17, speed: 1.1 }, { width: 13, speed: 1.35 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  freekick: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🥅", button: "Удар!", hit: "Гол!", miss: "В стенку",
    shots: [{ width: 22, speed: 0.95 }, { width: 17, speed: 1.2 }, { width: 13, speed: 1.45 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  goalkick: {
    kind: "bar", moving: "marker", marker: "⚽", target: "🙋", button: "Выбить!", hit: "В зону!", miss: "Мимо зоны",
    shots: [{ width: 24, speed: 0.9 }, { width: 18, speed: 1.15 }, { width: 14, speed: 1.4 }],
    bar: "bg-gradient-to-r from-emerald-900/60 via-emerald-800/40 to-emerald-900/60",
  },
  pass: {
    kind: "pick", lanes: ["🧍", "🧍", "🧍"], lit: "🙋", windows: [1300, 1000, 800],
    hit: "Точно в ноги!", miss: "Перехват", prompt: "Пас тому, кто откроется!",
  },
  save: {
    kind: "pick", lanes: ["↖️", "⬆️", "↗️"], lit: "⚽", windows: [1100, 850, 650],
    hit: "Сейв!", miss: "Пропустил", prompt: "Прыгай в угол, куда летит мяч!",
  },
};

const randomStart = (width: number) => 8 + Math.random() * (84 - width);
const INTENSITY_LABEL: Record<MyPlayerIntensity, string> = { recovery: "восстановление", normal: "обычная", intense: "интенсивная" };

/** Daily training, three attempts, each harder. The mechanic follows the
 * drill: stop the ball on the target (shot), tackle the runner as he
 * passes (tackle), or react to the open teammate / the corner the ball
 * flies to (pass / save). The run is opened on the server first (with the
 * chosen load), the hit count is sent at the end; the server pays. */
export default function TrainingGame({
  drill: shownDrill, name: shownName, hint: shownHint, view: chosenView = "3d", xp2dPct = 70, maxHits, xpBase, xpPerHit, intensity = "normal", zonePct = 0, ball = null, onDone, onClose,
}: Props) {
  // 3D when the device can draw it; the 2D drill otherwise (and on a crash).
  // 3D unless 2D was chosen in the settings (or the device can't draw it).
  const [in3d, setIn3d] = useState(() => chosenView !== "2d" && canRun3D());
  const in3dAtStart = useRef(in3d);
  // The server's word on this run's drill (the page's view may be a run behind).
  const [run, setRun] = useState<{ drill: MyPlayerDrill; name: string; hint: string } | null>(null);
  const drill = run?.drill ?? shownDrill;
  const name = run?.name || shownName;
  const hint = run?.hint || shownHint;
  const spec = DRILLS[drill] ?? DRILLS.shot;
  const [phase, setPhase] = useState<"loading" | "aim" | "result" | "sending" | "done">("loading");
  const [results, setResults] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<MyPlayerView | null>(null);
  const startedAt = useRef(0);
  const shots = Math.min(maxHits, 3);
  const widen = 1 + zonePct / 100;

  useEffect(() => {
    startMyPlayerTraining(intensity, in3dAtStart.current ? "3d" : "2d")
      .then((started) => {
        if (started.drill) setRun({ drill: started.drill, name: started.name, hint: started.hint });
        startedAt.current = Date.now();
        setPhase("aim");
      })
      .catch((err) => setError(formatGameError(err, "Не получилось начать тренировку")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (all: boolean[], gatesMissed = 0) => {
    setPhase("sending");
    // The server wants a plausible duration; three attempts normally take longer.
    const wait = 4500 - (Date.now() - startedAt.current);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      // Fell back to 2D on the way: it counts (and pays) as 2D.
      const next = await finishMyPlayerTraining(all.filter(Boolean).length, in3d ? undefined : "2d", gatesMissed);
      hapticNotify("success");
      setView(next);
      setPhase("done");
      onDone(next);
    } catch (err) {
      setError(formatGameError(err, "Не получилось засчитать тренировку"));
    }
  };

  const record = (hit: boolean) => {
    haptic(hit ? "medium" : "light");
    const next = [...results, hit];
    setResults(next);
    setPhase("result");
    setTimeout(() => {
      if (next.length >= shots) void finish(next);
      else setPhase("aim");
    }, 900);
  };

  if (phase === "done" && view) {
    return <CoachReport view={view} results={results} shots={shots} onClose={onClose} />;
  }

  if (in3d && !error) {
    if (phase === "sending") {
      return (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-[#0b1a10]">
          <span className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-accent-lime" />
          <p className="text-sm text-white/70">Тренер подводит итоги…</p>
        </div>
      );
    }
    if (phase === "aim" || phase === "result") {
      return (
        <Training3D
          drill={drill}
          name={name}
          zonePct={zonePct}
          intensityLabel={INTENSITY_LABEL[intensity]}
          ball={ball}
          onFinish={(all, gatesMissed) => {
            const run = all.slice(0, shots);
            setResults(run);
            void finish(run, gatesMissed);
          }}
          onClose={onClose}
          onFallback={() => setIn3d(false)}
        />
      );
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70" onClick={error ? onClose : undefined}>
      <div
        className="w-full max-w-lg rounded-t-3xl bg-bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="font-display text-lg font-bold text-ink-chalk">Тренировка: {name.toLowerCase()}</p>
          <span className="shrink-0 rounded-full bg-bg-raised px-2 py-0.5 text-micro font-semibold text-ink-mist">
            {INTENSITY_LABEL[intensity]}
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-mist">
          {hint}. {shots} попытки, каждая сложнее. Опыт: {xpBase} + {xpPerHit} за каждое попадание.
          <span className="text-amber-300/90"> В 2D опыта −{100 - xp2dPct}%.</span>
          {zonePct > 0 && <span className="text-accent-lime"> 🎯 Тренер по технике: зона шире на {zonePct}%.</span>}
        </p>

        <div className="mt-4 flex justify-center gap-2">
          {Array.from({ length: shots }).map((_, i) => (
            <span
              key={i}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                results[i] === undefined ? "bg-bg-raised text-ink-mist" : results[i] ? "bg-accent-lime text-bg-base" : "bg-red-500/20 text-red-400"
              }`}
            >
              {results[i] === undefined ? i + 1 : results[i] ? "✓" : "✗"}
            </span>
          ))}
        </div>

        {spec.kind === "bar" ? (
          <BarDrill
            key={results.length}
            spec={spec}
            drill={drill}
            attempt={Math.min(results.length, spec.shots.length - 1)}
            widen={widen}
            active={phase === "aim"}
            label={phase === "loading" ? "Готовимся…" : phase === "sending" ? "Считаем…" : phase === "result" ? (results[results.length - 1] ? spec.hit : spec.miss) : spec.button}
            onShot={record}
          />
        ) : (
          <PickDrill
            key={results.length}
            spec={spec}
            drill={drill}
            attempt={Math.min(results.length, spec.windows.length - 1)}
            widen={widen}
            active={phase === "aim"}
            status={phase === "loading" ? "Готовимся…" : phase === "sending" ? "Считаем…" : phase === "result" ? (results[results.length - 1] ? spec.hit : spec.miss) : spec.prompt}
            onShot={record}
          />
        )}

        {error && <p className="mt-4 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
      </div>
    </div>
  );
}

function BarDrill({
  spec, drill, attempt, widen, active, label, onShot,
}: { spec: BarSpec; drill: MyPlayerDrill; attempt: number; widen: number; active: boolean; label: string; onShot: (hit: boolean) => void }) {
  const width = Math.min(40, spec.shots[attempt].width * widen);
  const [zone, setZone] = useState(() => randomStart(width));
  const [pos, setPos] = useState(0);
  const frame = useRef(0);
  const [shot, setShot] = useState(false);

  useEffect(() => {
    if (!active || shot) return;
    const begin = performance.now();
    const { speed } = spec.shots[attempt];
    const tick = (now: number) => {
      const t = ((now - begin) / 1000) * speed * 100;
      const v = t % 200;
      const wave = v <= 100 ? v : 200 - v; // triangle 0..100..0
      if (spec.moving === "marker") setPos(wave);
      else setZone((wave / 100) * (100 - width));
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [active, shot, spec, attempt, width]);

  const markerAt = spec.moving === "marker" ? pos : 50;
  const kick = () => {
    if (!active || shot) return;
    cancelAnimationFrame(frame.current);
    setShot(true);
    onShot(markerAt >= zone && markerAt <= zone + width);
  };

  return (
    <>
      <div className={`relative mt-5 h-16 overflow-hidden rounded-2xl ${spec.bar}`} data-testid="training-bar" data-drill={drill}>
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/10" />
        <div
          className="absolute inset-y-1 flex items-center justify-center rounded-xl bg-accent-lime/30 text-xl ring-2 ring-accent-lime"
          style={{ left: `${zone}%`, width: `${width}%` }}
        >
          {spec.target}
        </div>
        <div
          className="absolute top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white text-center text-2xl leading-10 shadow-lg"
          style={{ left: `${markerAt}%` }}
        >
          {spec.marker}
        </div>
      </div>
      <button
        onClick={kick}
        disabled={!active || shot}
        className="mt-4 w-full rounded-2xl bg-floodlight py-4 font-display text-lg font-bold text-bg-base disabled:opacity-50 active:scale-[0.98]"
      >
        {label}
      </button>
    </>
  );
}

function PickDrill({
  spec, drill, attempt, widen, active, status, onShot,
}: { spec: PickSpec; drill: MyPlayerDrill; attempt: number; widen: number; active: boolean; status: string; onShot: (hit: boolean) => void }) {
  const [lit, setLit] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [left, setLeft] = useState(1);
  const span = spec.windows[attempt] * widen;
  const raf = useRef(0);
  const late = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!active) return;
    // A short random wait, then one lane lights up for `span` ms.
    const wait = setTimeout(() => {
      setLit(Math.floor(Math.random() * 3));
      const begin = performance.now();
      const tick = () => {
        const rest = 1 - (performance.now() - begin) / span;
        setLeft(Math.max(0, rest));
        if (rest > 0) raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
      late.current = setTimeout(() => { setPicked(-1); onShot(false); }, span);
    }, 500 + Math.random() * 900);
    return () => { clearTimeout(wait); clearTimeout(late.current); cancelAnimationFrame(raf.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const pick = (i: number) => {
    if (!active || picked !== null) return;
    clearTimeout(late.current);
    cancelAnimationFrame(raf.current);
    setPicked(i);
    onShot(lit !== null && i === lit); // a tap before the lane lights up is a miss
  };
  const done = picked !== null;

  return (
    <>
      <div className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-800/50 to-emerald-950/60 p-3" data-testid="training-pick" data-drill={drill}>
        {drill === "save" && <div className="mx-auto h-1.5 w-[92%] rounded-full bg-white/70" />}
        <div className="mt-2 grid grid-cols-3 gap-2">
          {spec.lanes.map((icon, i) => {
            const on = lit === i;
            return (
              <motion.button
                key={i}
                onClick={() => pick(i)}
                animate={on && !done ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                transition={{ repeat: on && !done ? Infinity : 0, duration: 0.5 }}
                className={`flex h-20 items-center justify-center rounded-xl text-3xl ${
                  done && i === picked ? (i === lit ? "bg-accent-lime/40 ring-2 ring-accent-lime" : "bg-red-500/30 ring-2 ring-red-400")
                    : on ? "bg-amber-300/30 ring-2 ring-amber-300" : "bg-black/20"
                }`}
                aria-label={`Вариант ${i + 1}`}
              >
                {on ? spec.lit : icon}
              </motion.button>
            );
          })}
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/30">
          <div className="h-full rounded-full bg-amber-300" style={{ width: `${lit !== null && !done ? left * 100 : 0}%` }} />
        </div>
      </div>
      <p className="mt-4 rounded-2xl bg-bg-raised py-4 text-center font-display text-lg font-bold text-ink-chalk">{status}</p>
    </>
  );
}

/** «Отчёт тренера»: XP counting up, stars for the hits, freshness before →
 * after, the streak and «Пик формы». */
function CoachReport({ view, results, shots, onClose }: { view: MyPlayerView; results: boolean[]; shots: number; onClose: () => void }) {
  const report: MyPlayerTrainingReport | null | undefined = view.training_report;
  const xp = view.training_xp ?? report?.xp ?? 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const c = animate(0, xp, { duration: 1, ease: "easeOut", onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [xp]);
  const hits = results.filter(Boolean).length;
  const verdict = hits === shots ? "Идеально! Тренер доволен." : hits >= 2 ? "Хорошая работа." : hits === 1 ? "Есть над чем поработать." : "Сегодня не пошло — завтра лучше.";
  const fresh = report ? report.fresh_after - report.fresh_before : 0;
  const peak = report?.peak;
  const streak = view.streak_reward;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70" onClick={onClose}>
      <motion.div
        initial={{ y: 80 }} animate={{ y: 0 }}
        className="w-full max-w-lg rounded-t-3xl bg-bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
        data-testid="coach-report"
      >
        <p className="text-micro font-semibold uppercase tracking-wider text-accent-lime">Отчёт тренера</p>
        <div className="mt-2 flex justify-center gap-1 text-4xl">
          {Array.from({ length: shots }).map((_, i) => (
            <motion.span key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 + i * 0.2 }}>
              {i < hits ? "⭐" : "☆"}
            </motion.span>
          ))}
        </div>
        <p className="mt-1 text-center text-sm text-ink-mist">{verdict}</p>
        <p className="mt-3 text-center font-display text-4xl font-bold text-accent-lime">+{shown}</p>
        <p className="text-center text-caption text-ink-mist">опыта · попаданий {hits} из {shots}</p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-bg-raised p-3">
            <p className="text-micro text-ink-mist">Свежесть</p>
            <p className="font-mono text-sm font-bold text-ink-chalk">
              {report?.fresh_before ?? "—"} → {report?.fresh_after ?? "—"}
              <span className={fresh >= 0 ? "text-accent-lime" : "text-red-400"}> {fresh >= 0 ? `+${fresh}` : fresh}</span>
            </p>
          </div>
          <div className="rounded-xl bg-bg-raised p-3">
            <p className="text-micro text-ink-mist">Серия</p>
            <p className="font-mono text-sm font-bold text-ink-chalk">🔥 {report?.streak ?? 0}</p>
          </div>
        </div>
        {report?.micro_injury && (
          <p className="mt-2 rounded-xl bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-300">
            🤕 Микротравма на интенсивной — свежесть просела. Фитнес-тренер снижает риск.
          </p>
        )}
        {peak && (
          <p className={`mt-2 rounded-xl px-3 py-2 text-sm font-semibold ${peak.active ? "bg-accent-lime/15 text-accent-lime" : "bg-bg-raised text-ink-mist"}`} data-testid="report-peak">
            {peak.active ? `⚡ Пик формы: +${peak.rating} к рейтингу в матчах, пока держишь серию` : `До пика формы: ещё ${peak.left} ${peak.left === 1 ? "день" : "дня"} подряд`}
          </p>
        )}
        {streak && (
          <p className="mt-2 rounded-xl bg-amber-400/15 px-3 py-2 text-sm font-semibold text-amber-300">
            🔥 Серия {streak.streak} дней! +{streak.tokens} жетон «{streak.skill_icon} {streak.skill_name}»
          </p>
        )}
        <button onClick={onClose} className="mt-4 w-full rounded-2xl bg-floodlight py-3 text-sm font-bold text-bg-base">
          Готово
        </button>
      </motion.div>
    </div>
  );
}
