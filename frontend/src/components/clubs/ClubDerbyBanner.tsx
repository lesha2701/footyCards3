import { useQuery } from "@tanstack/react-query";

import { fetchClubDerbyOverview, type ClubDerbyOverview } from "@/api/clubDerby";
import { useOpenClubSheet } from "@/lib/clubSheet";

const ICONS: Record<string, string> = { academy: "🧒", team: "⚽" };

function line(m: ClubDerbyOverview["matches"][number]): string {
  if (!m.exists) return "нужно больше участников";
  if (m.status === "finished") return `сыграно ${m.score_mine}:${m.score_rival}${m.rival ? ` · ${m.rival}` : ""}`;
  if (m.status === "cancelled") return "не состоялся";
  const when = new Date(m.kickoff_at).toLocaleString("ru-RU", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  const live = Date.now() >= new Date(m.kickoff_at).getTime();
  return `${live ? "🔴 идёт" : when}${m.rival ? ` · ${m.rival}` : ""}${m.kind === "academy" && !live && !m.my_entry ? " · заяви игрока!" : ""}`;
}

/** «Клубные матчи» on the club home: both weekly matches at a glance; a tap
 * opens their sheet. */
export function ClubDerbyBanner() {
  const openSheet = useOpenClubSheet();
  const { data } = useQuery({ queryKey: ["club-derby"], queryFn: fetchClubDerbyOverview, staleTime: 30_000 });
  if (!data || data.matches.length === 0) return null;
  return (
    <button
      onClick={() => openSheet("derby")}
      className="flex w-full flex-col gap-2 rounded-3xl bg-gradient-to-br from-red-500/15 via-bg-surface to-bg-surface p-4 text-left active:scale-[0.98]"
    >
      <div className="flex items-center gap-2">
        <span className="text-2xl">⚔️</span>
        <p className="min-w-0 flex-1 font-display text-base font-bold text-ink-chalk">Матчи недели</p>
        {data.rewards.length > 0 && <span className="rounded-full bg-accent-lime px-2 py-0.5 text-micro font-bold text-bg-base">🎁 {data.rewards.length}</span>}
      </div>
      {data.matches.map((m) => (
        <div key={m.kind} className="flex items-center gap-2 text-xs">
          <span>{ICONS[m.kind]}</span>
          <span className="shrink-0 font-semibold text-ink-chalk">{m.title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-ink-mist">{line(m)}</span>
        </div>
      ))}
    </button>
  );
}
