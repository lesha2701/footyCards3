/** Dev only: «Мой игрок»'s 3D training on its own page
 * (`/training-lab.html?drill=<code>`), without the
 * app around it — no Telegram, no backend, nothing is paid. Not part of the build. */
import { useState } from "react";
import { createRoot } from "react-dom/client";

import Training3D from "@/components/training3d/Training3D";
import PoseLab from "@/dev/poseLab";
import type { TrainingDrill } from "@/lib/training3d/drills";
import "@/index.css";

const NAMES: Record<TrainingDrill, string> = {
  shot: "Удар по мишеням",
  dribble: "Слалом и удар",
  dribble_beat: "Обыграй защитников",
  dribble_keeper: "Выход 1 на 1",
  dribble_cross: "Фланг и навес",
  dribble_through: "Пас в разрез",
  pass: "Пас в мини-ворота",
  tackle: "Отбор мяча",
  save: "Реакция вратаря",
  freekick: "Штрафной",
  goalkick: "Выбивание от ворот",
};

function Lab() {
  const param = new URLSearchParams(window.location.search).get("drill") as TrainingDrill | null;
  const [drill, setDrill] = useState<TrainingDrill | null>(param && param in NAMES ? param : null);
  const [run, setRun] = useState(0);
  const [last, setLast] = useState<boolean[] | null>(null);
  if (drill) {
    return (
      <Training3D
        key={run}
        drill={drill}
        name={NAMES[drill]}
        zonePct={Number(new URLSearchParams(window.location.search).get("zone") ?? 0)}
        onFinish={(r) => {
          setLast(r);
          setDrill(null);
        }}
        onClose={() => setDrill(null)}
        onFallback={() => setDrill(null)}
      />
    );
  }
  return (
    <div className="flex min-h-screen flex-col gap-3 p-5 text-white">
      <h1 className="font-display text-xl font-bold">Тренировка 3D</h1>
      {last && <p className="text-sm">Попаданий: {last.filter(Boolean).length} из {last.length}</p>}
      {(Object.keys(NAMES) as TrainingDrill[]).map((d) => (
        <button
          key={d}
          onClick={() => {
            setRun((r) => r + 1);
            setDrill(d);
          }}
          className="rounded-xl bg-white/10 px-4 py-3 text-left font-semibold"
        >
          {NAMES[d]}
        </button>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(new URLSearchParams(window.location.search).has("pose") ? <PoseLab /> : <Lab />);
