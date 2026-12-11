import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchMyPlayer, setMyPlayerTrainingView, type MyPlayerTrainingView } from "@/api/myPlayer";
import { hapticNotify } from "@/lib/telegram";

/** «Тренировки»: «Мой игрок» trains in 3D (default) or in the light 2D view,
 * which pays less XP (the server's percent). Shown once the player exists. */
export default function TrainingViewSetting() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["my-player"], queryFn: fetchMyPlayer });
  const save = useMutation({
    mutationFn: setMyPlayerTrainingView,
    onSuccess: (next) => {
      hapticNotify("success");
      queryClient.setQueryData(["my-player"], next);
    },
  });
  if (!data?.player) return null;
  const view = data.training.view ?? "3d";
  const cut = 100 - (data.training.xp_2d_pct ?? 70);
  const OPTIONS: { code: MyPlayerTrainingView; label: string; note: string }[] = [
    { code: "3d", label: "3D", note: "Поле, игроки, полный опыт" },
    { code: "2d", label: "2D", note: `Легче для телефона, опыта −${cut}%` },
  ];
  return (
    <section className="rounded-2xl bg-bg-surface p-4" data-testid="training-view-setting">
      <p className="font-display text-base font-bold text-ink-chalk">Тренировки «Моего игрока»</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {OPTIONS.map((o) => {
          const on = view === o.code;
          return (
            <button
              key={o.code}
              disabled={save.isPending || on}
              onClick={() => save.mutate(o.code)}
              className={`rounded-xl px-3 py-2.5 text-left transition ${
                on ? "bg-accent-lime text-bg-base" : "bg-white/5 text-ink-chalk active:scale-[0.98]"
              }`}
              aria-pressed={on}
            >
              <span className="block font-display text-lg font-black leading-none">{o.label}</span>
              <span className={`mt-1 block text-micro ${on ? "text-bg-base/75" : "text-ink-mist"}`}>{o.note}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-caption text-ink-mist-dim">
        По умолчанию 3D. Если телефон не тянет 3D, тренировка сама откроется в 2D.
      </p>
    </section>
  );
}
