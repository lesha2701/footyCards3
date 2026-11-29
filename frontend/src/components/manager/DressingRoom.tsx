import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchManagerDressing, setManagerCaptain, type ManagerDressingView } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";
import { hapticNotify } from "@/lib/telegram";

const KEY = ["manager", "dressing"];
const MOOD: Record<string, { emoji: string; label: string; cls: string }> = {
  ok: { emoji: "🙂", label: "доволен", cls: "text-emerald-300" },
  doubt: { emoji: "😐", label: "засиделся", cls: "text-amber-200" },
  unhappy: { emoji: "😤", label: "просит трансфер", cls: "text-rose-300" },
};
const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")}%`;

/** «Раздевалка» under the squad: the captain's armband, who sulks on the
 * bench and what it costs the team, the fans' favourite and their boycott. */
export default function DressingRoom({ onError }: { onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchManagerDressing });
  const [picking, setPicking] = useState(false);
  const pick = useMutation({
    mutationFn: (key: string | null) => setManagerCaptain(key),
    onSuccess: (v: ManagerDressingView) => { hapticNotify("success"); queryClient.setQueryData(KEY, v); setPicking(false); },
    onError,
  });
  if (!data || !data.enabled) return null;
  const r = data.rules;
  const moody = data.players.filter((p) => p.moody && p.mood !== "ok");
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl bg-bg-surface p-4 ring-1 ring-white/10" data-testid="dressing-room">
      <div className="flex items-center gap-2">
        <MIcon code="dressing_room" emoji="🚪" className="h-9 w-9" emojiClass="text-2xl" />
        <h2 className="font-display text-base font-bold text-ink-chalk">Раздевалка</h2>
        {data.unrest_pct > 0
          ? <span className="ml-auto rounded-full bg-rose-400/15 px-2 py-0.5 text-micro font-bold text-rose-200">брожение −{pct(data.unrest_pct)}</span>
          : <span className="ml-auto rounded-full bg-emerald-400/15 px-2 py-0.5 text-micro font-bold text-emerald-200">атмосфера в порядке</span>}
      </div>

      <div className="flex items-center gap-2 rounded-xl bg-bg-raised px-3 py-2" data-testid="dressing-captain">
        <MIcon code="dressing_captain" emoji="©️" className="h-8 w-8" emojiClass="text-xl" />
        <div className="min-w-0 flex-1">
          {data.captain ? (
            <>
              <p className="truncate text-caption font-bold text-ink-chalk">Капитан: {data.captain.name}</p>
              <p className="text-micro text-ink-mist">
                {data.captain.starter
                  ? `в старте: +${pct(data.captain_pct)} всем линиям, брожение тише на ${pct(r.captain_calm_pct)}`
                  : "сейчас не в старте — повязка не работает"}
              </p>
            </>
          ) : (
            <>
              <p className="text-caption font-bold text-ink-chalk">Капитана нет</p>
              <p className="text-micro text-ink-mist">Капитан в старте даёт +{pct(data.captain_pct)} всем линиям и гасит брожение на {pct(r.captain_calm_pct)}.</p>
            </>
          )}
        </div>
        <button onClick={() => setPicking((x) => !x)} className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1.5 text-micro font-bold text-bg-base">
          {data.captain ? "Сменить" : "Назначить"}
        </button>
      </div>
      {picking && (
        <div className="flex flex-col gap-1 rounded-xl bg-bg-raised p-2" data-testid="captain-picker">
          {data.players.map((p) => (
            <button key={p.key} disabled={pick.isPending} onClick={() => pick.mutate(p.key)}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-micro ${data.captain?.key === p.key ? "bg-amber-400/20 text-amber-100" : "text-ink-chalk"}`}>
              <span className="w-8 shrink-0 font-bold text-ink-mist">{p.position}</span>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="text-ink-mist">{p.rating}{p.starter ? " · старт" : ""}</span>
            </button>
          ))}
          {data.captain && (
            <button disabled={pick.isPending} onClick={() => pick.mutate(null)} className="pt-1 text-micro text-ink-mist underline">снять повязку</button>
          )}
        </div>
      )}

      {moody.length > 0 ? (
        <div className="flex flex-col gap-1" data-testid="dressing-moods">
          {moody.map((p) => (
            <p key={p.key} className="flex items-center gap-1.5 text-micro">
              <span>{MOOD[p.mood].emoji}</span>
              <span className="min-w-0 flex-1 truncate text-ink-chalk">{p.name} · {p.position}</span>
              <span className={MOOD[p.mood].cls}>{MOOD[p.mood].label} · {p.bench_streak} тур. вне заявки</span>
            </p>
          ))}
          <p className="text-[10px] leading-tight text-ink-mist">
            Кто {r.bench_rounds} тура подряд не попадает в заявку — недоволен: −{pct(r.unrest_pct)} всем линиям за каждого
            (до −{pct(r.unrest_max_pct)}). Дай ему играть или продай в межсезонье.
          </p>
        </div>
      ) : (
        <p className="text-micro text-ink-mist">
          {data.season_running ? "Все довольны своим местом." : `В сезоне: кто ${r.bench_rounds} тура подряд вне заявки — начнёт просить трансфер.`}
        </p>
      )}

      <div className="flex items-center gap-2 rounded-xl bg-bg-raised px-3 py-2" data-testid="dressing-favourite">
        <MIcon code="dressing_favourite" emoji="📣" className="h-8 w-8" emojiClass="text-xl" />
        <div className="min-w-0 flex-1">
          {data.favourite ? (
            <>
              <p className="truncate text-caption font-bold text-ink-chalk">Любимец трибун: {data.favourite.name}</p>
              <p className="text-micro text-ink-mist">
                ⚽ {data.favourite.goals} за клуб. Продашь — первые {r.boycott_rounds} домашних матча билеты принесут на {r.boycott_pct}% меньше.
              </p>
            </>
          ) : (
            <>
              <p className="text-caption font-bold text-ink-chalk">Любимца пока нет</p>
              <p className="text-micro text-ink-mist">В начале сезона им становится лучший бомбардир клуба (от {r.fav_goals} голов).</p>
            </>
          )}
        </div>
      </div>
      {data.boycott_left > 0 && (
        <p className="rounded-lg bg-rose-400/10 px-3 py-2 text-micro text-rose-200">📢 Бойкот болельщиков: ещё {data.boycott_left} домашн. матча с полупустыми трибунами.</p>
      )}
    </section>
  );
}
