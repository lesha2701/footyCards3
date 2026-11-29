import { useQuery } from "@tanstack/react-query";

import { fetchManagerRivals, type ManagerTotwPlayer } from "@/api/manager";
import { MIcon } from "@/lib/managerIcons";

const LINE_NAME: Record<string, string> = { GK: "Вратарь", DEF: "Защита", MID: "Полузащита", FWD: "Атака" };

/** «🔥 Дерби» and «⭐ Сборная недели» in the league tab: the club's sworn
 * rival and the head-to-heads with other presidents, the derby trophies,
 * the best «Мои игроки» of the last settled season. */
export default function RivalsPanel() {
  const { data } = useQuery({ queryKey: ["manager", "rivals"], queryFn: fetchManagerRivals });
  if (!data || !data.enabled) return null;
  const r = data.rules;
  const rival = data.rival;
  const totw = data.team_of_week;
  const byLine = (line: string) => (totw?.players ?? []).filter((p) => p.line === line);
  return (
    <>
      <section className="flex flex-col gap-2 rounded-2xl bg-gradient-to-br from-rose-900/40 via-bg-surface to-bg-surface p-4 ring-1 ring-rose-300/20"
        data-testid="rivals-panel">
        <div className="flex items-center gap-2">
          <MIcon code="derby" emoji="🔥" className="h-9 w-9" emojiClass="text-2xl" />
          <h2 className="font-display text-base font-bold text-ink-chalk">Дерби</h2>
        </div>
        {rival ? (
          <div className="flex items-center gap-2 rounded-xl bg-black/25 px-3 py-2" data-testid="rival">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-rose-200">Заклятый враг</p>
              <p className="truncate text-caption font-bold text-ink-chalk">«{rival.name}»</p>
              <p className="text-micro text-ink-mist">
                встреч {rival.p} · {rival.w}-{rival.d}-{rival.l} · мячи {rival.gf}:{rival.ga}
                {rival.streak > 1 && <span className="text-emerald-300"> · {rival.streak} победы подряд</span>}
                {rival.streak < -1 && <span className="text-rose-300"> · {-rival.streak} поражения подряд</span>}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-micro text-ink-mist">
            Клуб другого президента, с которым сыграешь {r.min_meetings}+ раз чаще всех, станет заклятым врагом.
          </p>
        )}
        <p className="text-[10px] leading-tight text-ink-mist">
          В дерби билеты хозяина приносят {r.ticket_pct}%, а {r.streak} победы подряд над врагом — трофей в музей клуба.
        </p>
        {data.rows.length > 1 && (
          <div className="flex flex-col gap-0.5">
            {data.rows.filter((x) => x.club_id !== rival?.club_id).map((x) => (
              <p key={x.club_id} className="flex justify-between gap-2 text-micro text-ink-mist">
                <span className="min-w-0 truncate">«{x.name}»</span>
                <span>{x.w}-{x.d}-{x.l}</span>
              </p>
            ))}
          </div>
        )}
        {data.trophies.length > 0 && (
          <div className="flex flex-wrap gap-1" data-testid="derby-trophies">
            {data.trophies.map((t, i) => (
              <span key={i} className="rounded-lg bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">🏆 {t.streak} над «{t.vs}»</span>
            ))}
          </div>
        )}
      </section>

      {totw && totw.players.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4 ring-1 ring-amber-300/20" data-testid="team-of-week">
          <div className="flex items-center gap-2">
            <MIcon code="team_of_week" emoji="⭐" className="h-9 w-9" emojiClass="text-2xl" />
            <div>
              <h2 className="font-display text-base font-bold text-ink-chalk">Сборная недели</h2>
              <p className="text-micro text-ink-mist">Лучшие «Мои игроки» прошлого сезона по средней оценке · +{r.totw_xp} опыта каждому</p>
            </div>
          </div>
          {(["FWD", "MID", "DEF", "GK"] as const).map((line) => byLine(line).length > 0 && (
            <div key={line} className="flex flex-col gap-0.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-ink-mist">{LINE_NAME[line]}</p>
              {byLine(line).map((p: ManagerTotwPlayer) => (
                <p key={p.user_id} className="flex items-center gap-1.5 text-micro text-ink-chalk">
                  <span className="min-w-0 flex-1 truncate">{p.name} <span className="text-ink-mist">· {p.club}</span></span>
                  {p.goals > 0 && <span className="text-ink-mist">⚽ {p.goals}</span>}
                  <b className="w-8 text-right text-amber-300">{p.avg.toFixed(1)}</b>
                </p>
              ))}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
