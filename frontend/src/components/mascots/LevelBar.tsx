import type { Mascot } from "@/api/mascots";

/** The level and the XP bar to the next one. */
export default function LevelBar({ mascot, className = "mt-2" }: { mascot: Mascot; className?: string }) {
  const pct = mascot.is_max_level ? 100 : Math.min(100, Math.round((mascot.xp / Math.max(1, mascot.xp_to_next)) * 100));
  return (
    <div className={`w-full max-w-xs ${className}`}>
      <div className="flex justify-between text-micro text-ink-mist">
        <span className="font-bold text-ink-chalk">Ур. {mascot.level}</span>
        <span>{mascot.is_max_level ? "Максимальный уровень" : `${mascot.xp} / ${mascot.xp_to_next} опыта`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-gradient-to-r from-accent-lime to-emerald-400" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
