import { useNavigate } from "react-router-dom";

import { IconChevronRight, IconClock } from "@/components/icons";
import { timeLeft, useMinuteTick } from "@/lib/halloween";
import { flakesWord, useWinter, winterArt } from "@/lib/winter";

const FLAKES = [
  { left: "6%", size: "text-xs", dur: "7s", delay: "0s", drift: "14px" },
  { left: "18%", size: "text-sm", dur: "9s", delay: "2.4s", drift: "-10px" },
  { left: "31%", size: "text-[10px]", dur: "6.5s", delay: "1.1s", drift: "8px" },
  { left: "47%", size: "text-xs", dur: "8s", delay: "3.6s", drift: "-14px" },
  { left: "62%", size: "text-sm", dur: "10s", delay: "0.6s", drift: "12px" },
  { left: "76%", size: "text-[10px]", dur: "7.5s", delay: "4.2s", drift: "-8px" },
  { left: "88%", size: "text-xs", dur: "8.5s", delay: "1.8s", drift: "10px" },
];

/** Snow drifting down over a block (absolute, behind the content). */
export function WinterSnow({ dense = false }: { dense?: boolean }) {
  const flakes = dense ? FLAKES : FLAKES.filter((_, i) => i % 2 === 0);
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className={`winter-flake absolute -top-3 select-none text-sky-100/80 ${f.size}`}
          style={{ left: f.left, animationDuration: f.dur, animationDelay: f.delay, ["--drift" as string]: f.drift }}
        >
          ❄
        </span>
      ))}
    </span>
  );
}

/** «❄️ Зимняя сказка» on the home screen: snowflakes, the time left, today's
 *  door and the way into the event. Rendered only while the event runs. */
export default function WinterBanner() {
  const navigate = useNavigate();
  const now = useMinuteTick();
  const { data, live } = useWinter();
  if (!live || !data) return null;
  const art = winterArt("banner");

  return (
    <button
      onClick={() => navigate("/winter")}
      className="winter-sky winter-glow relative flex min-h-[112px] items-stretch overflow-hidden rounded-3xl text-left active:scale-[0.98]"
    >
      {art && <img src={art} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-90" />}
      <WinterSnow dense />
      <span className="relative flex flex-1 flex-col justify-between gap-2 p-4">
        <span>
          <span className="block font-display text-[17px] font-black uppercase leading-tight tracking-wide text-sky-100 drop-shadow">
            ❄️ Зимняя сказка
          </span>
          <span className="mt-0.5 flex items-center gap-1 font-mono text-micro text-sky-200/80">
            <IconClock size={11} /> до конца {timeLeft(data.ends_at, now)}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-black/40 px-3 py-1 font-display text-sm font-bold text-sky-100 ring-1 ring-sky-300/50">
            {data.flakes.toLocaleString("ru-RU")} {flakesWord(data.flakes)}
          </span>
          {data.door_ready && (
            <span className="winter-today rounded-full bg-red-600 px-2.5 py-1 text-micro font-bold text-white">
              🎁 Открой дверцу дня
            </span>
          )}
        </span>
      </span>
      <span className="relative flex items-center pr-3 text-sky-100">
        <IconChevronRight size={18} />
      </span>
    </button>
  );
}
