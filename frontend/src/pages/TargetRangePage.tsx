import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState, type PointerEvent } from "react";

import { createRangeStarsInvoice, fetchRangeInfo, shootRange, startRange, type RangeShot, type RangeStart, type RangeTop } from "@/api/targetRange";
import ErrorBoundary from "@/components/common/ErrorBoundary";
import GameHero from "@/components/common/GameHero";
import { IconCoin } from "@/components/icons";
import SceneCrash from "@/components/freeKick3d/SceneCrash";
import TargetRangeScene, { clockNow, type LiveRangeShot, type RunClock } from "@/components/targetRange/TargetRangeScene";
import { formatGameError } from "@/lib/errors";
import { payShopWithStars } from "@/lib/shopStars";
import { swipeFromPoints, type SwipePoint } from "@/lib/freeKick3d/swipe";
import { quantizeSwipe } from "@/lib/freeKick3d/trajectory";
import { audio } from "@/lib/sound";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

/** «Мимолёт» — the football shooting gallery. */

const LEGEND: [string, string, string][] = [
  ["🐥", "Резиновая утка", "в бассейне прямо перед тобой"],
  ["🐔", "Курица", "гуляет по полю: чем дальше улетит, тем больше очков"],
  ["🍉", "Арбуз на фишке", "лопается в брызги"],
  ["☕", "Кофе тренера", "тренер подпрыгнет"],
  ["🔔", "Гонг", "бей сколько хочешь"],
  ["🧍", "Стенка манекенов", "бей крайнего — ляжет домино"],
  ["🍾", "Бутылки-кегли", "собери страйк"],
  ["🗑️", "Бак с крышкой", "только когда открыт"],
  ["🎥", "Спайдер-кэм", "летает над полем"],
  ["🚌", "Автобус", "закати мяч в дверь"],
  ["🦊", "Талисман со щитом", "бегает по бровке"],
  ["🍾", "Бутылки на заборе", "далеко и высоко, по бокам от дома"],
  ["🕊️", "Голубь на крыше", "сбей навесом — за него очки"],
  ["🕷️", "Паук в углу ворот", "сорви паутину или сбей паука — +100"],
  ["🥅", "Штанга и перекладина", "звенят всегда, в крестовину — больше всех"],
];
const ANTI: [string, string][] = [
  ["🪟", "Окно соседа"],
  ["🐈‍⬛", "Кот на заборе"],
  ["🕊️", "Голубь на перекладине — спугни, но не попади"],
];

type Phase =
  | { k: "lobby" }
  | { k: "play"; run: RangeStart; runId: number }
  | { k: "result"; last: RangeShot };

export default function TargetRangePage() {
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const { data: info } = useQuery({ queryKey: ["target-range-info"], queryFn: fetchRangeInfo });
  const [phase, setPhase] = useState<Phase>({ k: "lobby" });
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [buying, setBuying] = useState(false);
  const [bought, setBought] = useState<string | null>(null);
  const runs = useRef(0);

  const buy = async () => {
    setBuying(true);
    setError(null);
    setBought(null);
    try {
      if ((await payShopWithStars(createRangeStarsInvoice)) === "paid") {
        hapticNotify("success");
        setBought("Куплен заход с наградой — играй!");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Покупка не прошла");
    } finally {
      setBuying(false);
      void queryClient.invalidateQueries({ queryKey: ["target-range-info"] });
    }
  };

  const buyButton = info && info.extra_stars > 0 && (
    <button
      type="button"
      disabled={buying}
      onClick={() => void buy()}
      className="rounded-2xl bg-amber-400/15 py-3 font-display text-base font-black text-amber-200 ring-1 ring-amber-300/40 disabled:opacity-60"
    >
      {buying ? "Открываем оплату…" : `+1 заход за ${info.extra_stars} ⭐`}
    </button>
  );
  const boughtNote = info && info.bonus_runs > 0 && (
    <p className="-mt-2 text-center text-caption text-amber-200">Куплено заходов: <b>{info.bonus_runs}</b> — сыграются вне лимитов</p>
  );

  const start = async () => {
    setStarting(true);
    setError(null);
    setBought(null);
    audio();
    try {
      const run = await startRange();
      runs.current += 1;
      setPhase({ k: "play", run, runId: runs.current });
    } catch (err) {
      setError(formatGameError(err, "Не удалось начать"));
    } finally {
      setStarting(false);
    }
  };

  const finished = (last: RangeShot) => {
    setPhase({ k: "result", last });
    if (last.new_balance !== null) updateBalance(last.new_balance);
    hapticNotify(last.reward_coins > 0 ? "success" : "warning");
    void queryClient.invalidateQueries({ queryKey: ["target-range-info"] });
    void queryClient.invalidateQueries({ queryKey: ["game-limits"] });
    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
  };

  if (phase.k === "play") {
    return <RangeRun key={phase.runId} run={phase.run} onExit={() => setPhase({ k: "lobby" })} onFinish={finished} />;
  }

  if (phase.k === "result") {
    const r = phase.last;
    return (
      <div className="flex min-h-full flex-col gap-4 px-4 pb-8 pt-4">
        <div className="rounded-3xl bg-gradient-to-br from-sky-600 to-emerald-600 p-5 text-center ring-1 ring-white/10">
          <p className="text-5xl">{r.perfect ? "🏆" : r.score >= 400 ? "🎯" : "⚽"}</p>
          <h1 className="mt-1 font-display text-3xl font-black text-white">{r.score} очков</h1>
          {r.perfect && <p className="mt-1 text-sm font-bold text-yellow-200">Каждый мяч в цель! +100</p>}
          {r.new_record && <p className="mt-1 text-sm font-bold text-yellow-200">Новый личный рекорд!</p>}
          <div className="mt-3 min-h-[2rem] text-body font-bold">
            {r.reward_coins > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-lime-200">
                +{r.reward_coins} <IconCoin size={18} />
              </span>
            ) : (
              <span className="text-white/75">{r.daily_cap_reached ? "Наградные заходы на сегодня кончились — рекорд всё равно идёт в таблицу" : "Без награды"}</span>
            )}
          </div>
        </div>
        {r.top && r.top.length > 0 && <Leaderboard top={r.top} />}
        <button type="button" onClick={() => void start()} disabled={starting} className="rounded-2xl bg-lime-400 py-3.5 font-display text-lg font-black text-black disabled:opacity-60">
          Ещё заход
        </button>
        {buyButton}
        {boughtNote}
        {bought && <p className="text-center text-caption font-bold text-lime-300">{bought}</p>}
        <button type="button" onClick={() => setPhase({ k: "lobby" })} className="rounded-2xl bg-white/10 py-3 font-bold text-ink-chalk ring-1 ring-white/15">
          В меню
        </button>
        {error && <p className="text-center text-caption text-red-300">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-3">
      <GameHero game="target-range" title="Мимолёт">
        {info && info.best_score > 0 && (
          <span className="rounded-full bg-white/5 px-2.5 py-1 text-caption text-ink-mist ring-1 ring-white/10">
            Рекорд: <b className="text-yellow-300">{info.best_score}</b>
          </span>
        )}
      </GameHero>

      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-500 via-sky-600 to-emerald-600 p-4 ring-1 ring-white/10">
        <p className="font-display text-2xl font-black leading-tight text-white">Сноси всё во дворе 🐔</p>
        <p className="mt-1 text-caption text-white/85">
          {info?.balls ?? 10} мячей, двор полон мишеней. Свайпом бей по ним: быстрее — сильнее, длиннее — выше, дугой — закрутка.
          Каждый день новая расстановка.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5 text-caption font-semibold text-white">
          <span className="rounded-full bg-black/25 px-2 py-0.5">🔥 подряд ×1.5 → ×2</span>
          <span className="rounded-full bg-black/25 px-2 py-0.5">🎱 две мишени одним мячом +25</span>
          <span className="rounded-full bg-black/25 px-2 py-0.5">🦆 редкая золотая утка</span>
          <span className="rounded-full bg-black/25 px-2 py-0.5">🛸 дрон на один мяч</span>
        </div>
      </div>

      <button
        type="button"
        disabled={starting}
        onClick={() => void start()}
        className="rounded-3xl bg-lime-400 py-4 font-display text-xl font-black text-black shadow-[0_12px_30px_-12px_rgba(198,230,58,0.8)] disabled:opacity-60"
      >
        {starting ? "Расставляем мишени…" : "Играть"}
      </button>
      {info && (
        <p className="-mt-2 text-center text-caption text-ink-mist">
          Наградных заходов сегодня: <b className="text-ink-chalk">{info.rewarded_left}</b> из {info.daily_limit} · до {info.max_coins}{" "}
          <IconCoin size={11} className="inline" /> за заход
          {info.hourly_left === 0 && (
            <>
              <br />
              <span className="text-amber-200">
                Заходы в этот час кончились — ещё через {Math.max(1, Math.ceil(info.retry_after_seconds / 60))} мин
              </span>
            </>
          )}
          {info.shooter.name && (
            <>
              <br />
              Бьёт {info.shooter.name} ({info.shooter.rating}) — твоя лучшая карточка
            </>
          )}
        </p>
      )}
      {buyButton}
      {boughtNote}
      {bought && <p className="-mt-2 text-center text-caption font-bold text-lime-300">{bought}</p>}
      {error && <p className="text-center text-caption text-red-300">{error}</p>}

      <section className="rounded-3xl bg-bg-surface p-4 ring-1 ring-white/10">
        <h2 className="font-display text-base font-bold text-ink-chalk">Мишени</h2>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
          {LEGEND.map(([e, name, hint]) => (
            <div key={name} className="flex items-start gap-2">
              <span className="text-xl leading-none">{e}</span>
              <div className="min-w-0">
                <p className="text-caption font-semibold text-ink-chalk">{name}</p>
                <p className="text-[11px] leading-tight text-ink-mist">{hint}</p>
              </div>
            </div>
          ))}
        </div>
        <h3 className="mt-3 text-caption font-bold text-red-300">Не попади! Минус очки и комбо</h3>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {ANTI.map(([e, name]) => (
            <span key={name} className="rounded-full bg-red-500/15 px-2 py-0.5 text-caption text-red-200">
              {e} {name}
            </span>
          ))}
        </div>
      </section>

      {info && info.top.length > 0 && <Leaderboard top={info.top} />}
    </div>
  );
}

function Leaderboard({ top }: { top: RangeTop[] }) {
  return (
    <section className="rounded-3xl bg-bg-surface p-4 ring-1 ring-white/10">
      <h2 className="font-display text-base font-bold text-ink-chalk">Лучшие сегодня</h2>
      <ol className="mt-2 flex flex-col gap-1">
        {top.slice(0, 10).map((row) => (
          <li key={row.rank} className={`flex items-center gap-2 rounded-xl px-2 py-1 text-sm ${row.is_me ? "bg-lime-400/15 text-lime-200" : "text-ink-chalk"}`}>
            <span className="w-6 text-right font-mono text-ink-mist">{row.rank}</span>
            <span className="min-w-0 flex-1 truncate">{row.name}</span>
            <b className="font-mono">{row.score}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* -------------------------------------------------------------------- run */

function RangeRun({ run, onExit, onFinish }: { run: RangeStart; onExit: () => void; onFinish: (last: RangeShot) => void }) {
  const clockRef = useRef<RunClock>({ base: 0, at: performance.now() });
  const [shot, setShot] = useState<LiveRangeShot | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState({ score: 0, ball: 0, balls: run.balls, streak: 0, barX2: false });
  const [toast, setToast] = useState<RangeShot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trail, setTrail] = useState<SwipePoint[]>([]);
  const points = useRef<SwipePoint[]>([]);
  const shots = useRef(0);
  const last = useRef<RangeShot | null>(null);

  const aiming = shot === null && !pending;

  const onShotDone = useCallback(
    (id: number) => {
      const r = last.current;
      if (!r || id !== shots.current) return;
      setState({ score: r.score, ball: r.ball, balls: r.balls, streak: r.streak, barX2: r.bar_x2 });
      setToast(r);
      if (r.points > 0) hapticNotify("success");
      else if (r.anti) hapticNotify("error");
      window.setTimeout(() => setToast((t) => (t === r ? null : t)), 1400);
      if (r.finished) {
        window.setTimeout(() => onFinish(r), 1200);
      } else {
        setShot(null);
      }
    },
    [onFinish],
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!aiming) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Not every WebView lets a pointer be captured; the swipe still works.
    }
    points.current = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    setTrail(points.current);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!aiming || points.current.length === 0) return;
    points.current = [...points.current, { x: e.clientX, y: e.clientY, t: e.timeStamp }];
    setTrail(points.current);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!aiming || points.current.length === 0) return;
    const pts = [...points.current, { x: e.clientX, y: e.clientY, t: e.timeStamp }];
    points.current = [];
    setTrail([]);
    const swipe = swipeFromPoints(pts, window.innerHeight);
    const q = swipe ? quantizeSwipe(swipe) : null;
    if (!q || q.dy >= 0) return;
    haptic("medium");
    audio();
    // The moving targets wait while the server flies the ball.
    const now = performance.now();
    const clock = clockNow(clockRef.current, now);
    clockRef.current = { base: clock, at: null };
    setPending(true);
    setErrorMsg(null);
    shootRange(run.session_id, q, clock * 1000)
      .then((r) => {
        last.current = r;
        shots.current += 1;
        clockRef.current = { base: r.clock, at: performance.now() };
        setShot({ id: shots.current, data: r });
      })
      .catch((err) => {
        clockRef.current = { base: clock, at: performance.now() };
        setErrorMsg(formatGameError(err, "Удар не засчитан — попробуй ещё"));
      })
      .finally(() => setPending(false));
  };

  const mult = state.streak >= 3 ? 2 : state.streak === 2 ? 1.5 : 1;
  const nextMult = state.streak >= 2 ? 2 : state.streak === 1 ? 1.5 : 1;
  const droneNow = run.drone_ball !== null && state.ball === run.drone_ball;

  return (
    <div className="fixed inset-0 z-50 select-none overflow-hidden bg-[#8ec9f0] text-ink-chalk">
      <ErrorBoundary fallback={(error, retry) => <SceneCrash error={error} retry={retry} log={[]} />}>
        <TargetRangeScene
          targets={run.targets}
          initiallyDown={[]}
          windowRect={run.window}
          clockRef={clockRef}
          shot={shot}
          droneActive={droneNow}
          onShotDone={onShotDone}
        />
      </ErrorBoundary>

      <div
        className="absolute inset-0"
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          points.current = [];
          setTrail([]);
        }}
      >
        {trail.length > 1 && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full">
            <polyline
              points={trail.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke="rgba(198,230,58,0.9)"
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <button type="button" onClick={onExit} className="pointer-events-auto rounded-full bg-black/45 px-3 py-1.5 text-sm font-semibold text-white">
          ← Выйти
        </button>
        <div className="flex flex-col items-end gap-1">
          <div className="rounded-2xl bg-black/45 px-3 py-1.5 text-right text-white">
            <div className="font-display text-xl font-black leading-none">{state.score}</div>
            <div className="text-[11px] text-white/80">очков</div>
          </div>
          <div className="rounded-full bg-black/45 px-2.5 py-1 text-xs font-bold text-white">
            ⚽ {Math.max(0, state.balls - state.ball)} из {state.balls}
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            {mult > 1 && <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white">🔥 ×{mult}</span>}
            {state.barX2 && <span className="rounded-full bg-sky-500 px-2 py-0.5 text-[11px] font-bold text-white">Перекладина ×2</span>}
            {droneNow && <span className="animate-pulse rounded-full bg-lime-400 px-2 py-0.5 text-[11px] font-bold text-black">🛸 Дрон в воздухе!</span>}
          </div>
        </div>
      </div>

      {aiming && state.ball === 0 && !errorMsg && (
        <div className="pointer-events-none absolute inset-x-0 top-28 px-8 text-center text-sm font-semibold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
          Свайпни от мяча к мишени. Быстрее — сильнее, длиннее — выше, дугой — закрутка.
        </div>
      )}
      {aiming && state.ball > 0 && nextMult > 1 && !toast && (
        <div className="pointer-events-none absolute inset-x-0 top-28 text-center text-sm font-bold text-orange-200 drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
          Попади — и очки ×{nextMult}
        </div>
      )}
      {errorMsg && <div className="absolute inset-x-0 bottom-28 px-6 text-center text-sm font-semibold text-red-200 drop-shadow">{errorMsg}</div>}

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 flex flex-col items-center gap-1">
          <div
            className={`rounded-2xl px-4 py-2 font-display text-3xl font-black shadow-xl ${
              toast.points > 0 ? "bg-accent-lime text-black" : toast.points < 0 ? "bg-red-500 text-white" : "bg-black/60 text-white"
            }`}
          >
            {toast.points > 0 ? `+${toast.points}` : toast.points < 0 ? toast.points : "Мимо"}
          </div>
          <div className="flex gap-1">
            {toast.ricochet > 0 && <span className="rounded-full bg-violet-500 px-2 py-0.5 text-xs font-bold text-white">Рикошет +{toast.ricochet}</span>}
            {toast.mult > 1 && toast.points > 0 && <span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white">×{toast.mult}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
