import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import AddToNotesButton from "@/components/notes/AddToNotesButton";

import { artOf } from "@/lib/gameArt";

/** A game page header: the game's picture large, on a blurred copy of itself, with the
 * title (an <h1>) and an optional line under it; `children` go on the right. Falls back to
 * a plain title when the game has no picture. `compact` = one slim row (small picture,
 * no card) — the default for game modes; `compact={false}` keeps the big card
 * (the club base and the town). */
export default function GameHero({ game, title, subtitle, children, compact = true }: {
  game: string; title: ReactNode; subtitle?: ReactNode; children?: ReactNode; compact?: boolean;
}) {
  const art = artOf(game);
  const { pathname } = useLocation();
  // «📌» — a reminder to come back to this game, on the home screen's notes.
  const pin = typeof title === "string" && pathname.startsWith("/play/")
    ? <AddToNotesButton compact note={{ text: `Сыграть «${title}»`, route: pathname }} />
    : null;
  if (compact) {
    return (
      <header className="flex items-center gap-2">
        {art && <img src={art} alt="" className="h-8 w-8 shrink-0 rounded-xl object-cover ring-1 ring-white/15" />}
        <h1 className="min-w-0 flex-1 truncate font-display text-base font-bold text-ink-chalk">{title}</h1>
        {pin}
        {children}
      </header>
    );
  }
  if (!art) {
    return (
      <div className="flex items-center gap-2">
        <h1 className="min-w-0 flex-1 font-display text-xl font-bold text-ink-chalk">{title}</h1>
        {pin}
        {children}
      </div>
    );
  }
  return (
    <header className="relative overflow-hidden rounded-3xl bg-bg-surface ring-1 ring-white/10">
      {/* A soft glow of the picture's own colours behind it — the card itself stays the app's surface. */}
      <img src={art} alt="" aria-hidden className="absolute -left-6 top-1/2 h-32 w-32 -translate-y-1/2 rounded-full object-cover opacity-45 blur-2xl" />
      <div className="relative flex items-center gap-3 p-3">
        <img
          src={art}
          alt=""
          className="h-16 w-16 shrink-0 rounded-2xl object-cover shadow-[0_10px_24px_-8px_rgba(0,0,0,0.8)] ring-1 ring-white/20"
        />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl font-bold leading-tight text-ink-chalk">{title}</h1>
          {subtitle && <p className="mt-0.5 text-caption text-ink-mist">{subtitle}</p>}
        </div>
        {pin}
        {children}
      </div>
    </header>
  );
}
