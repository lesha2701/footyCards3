import type { MascotBadge } from "@/api/mascots";
import MascotArt from "@/components/mascots/MascotArt";
import type { Rarity } from "@/types";

/** A player's active mascot (outfits on, level chip) as a small icon by his
 * name on a PvP match screen. Renders nothing for a bot / no mascot. */
export default function MatchMascot({ mascot, size = 36, label }: {
  mascot?: MascotBadge | null;
  size?: number;
  /** Text before the icon, e.g. «Ты». */
  label?: string;
}) {
  if (!mascot) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1" title={`${mascot.name} · ур. ${mascot.level}`} data-testid="match-mascot">
      {label && <span className="text-xs text-ink-mist">{label}</span>}
      <span className="relative inline-block" style={{ width: size, height: size }}>
        <MascotArt mascot={{ ...mascot, rarity: mascot.rarity as Rarity }} size={size} frame="none" animate={false} />
        <span className="absolute -bottom-0.5 -right-1 rounded-full bg-bg-base/90 px-1 text-[9px] font-bold leading-tight text-accent-lime ring-1 ring-white/10"
          aria-label={`Талисман ${mascot.name}, уровень ${mascot.level}`}>
          {mascot.level}
        </span>
      </span>
    </span>
  );
}
