import { useNavigate } from "react-router-dom";

import { Skeleton } from "@/components/common/Skeleton";
import { UserBadge } from "@/components/common/UserBadge";
import { IconFire, IconTrophy } from "@/components/icons";
import { HeroMusePortrait } from "@/components/muses/HeroMuse";
import type { ProfilePrivate } from "@/types";

/** The top of the home screen: who you are and where you stand. The login
 * streak sits on the photo and the rating chip opens the leaderboard; the
 * league lives in the profile (it left home on 2026-12-03 — its status was
 * the heaviest part of the first screen). The active «Муза» stands on the
 * right (hover / tap — her status and today's date). */
export default function HomeHero({ profile }: { profile?: ProfilePrivate }) {
  const navigate = useNavigate();

  if (!profile) {
    return (
      <section className="flex items-center gap-3 rounded-3xl bg-bg-surface p-5" aria-busy="true">
        <Skeleton className="h-16 w-16 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-5 w-40" />
        </div>
      </section>
    );
  }

  const name = profile.first_name || profile.username || "игрок";
  const streak = profile.daily_login_streak;

  return (
    <section className="relative z-10 rounded-3xl bg-bg-surface p-4">
      {/* Only the glow is clipped — the Muse's card may hang below the hero. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-accent-lime/10 blur-3xl" />
      </div>

      <div className="relative flex items-center gap-3">
        <div className="relative h-16 w-16 shrink-0">
          <img decoding="async"
            src={profile.avatar_url ?? "/brand/victor-fc-crest.jpg"}
            alt=""
            className="absolute inset-[5px] h-[54px] w-[54px] rounded-full object-cover ring-2 ring-accent-lime/60"
          />
          {streak > 0 && (
            <span
              className="absolute -right-2 -top-1 flex items-center gap-0.5 rounded-full border-2 border-bg-surface bg-orange-500 px-1.5 py-px font-mono text-micro font-bold leading-tight text-white"
              title="Дней подряд в игре"
              aria-label={`Дней подряд в игре: ${streak}`}
            >
              <IconFire size={10} />
              {streak}
            </span>
          )}
        </div>
        {/* Greeting, name and the rating stacked — the Muse needs the right side of the row. */}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <p className="max-w-full truncate font-mono text-micro uppercase tracking-wider text-ink-mist">
            {new Date(profile.created_at).toDateString() === new Date().toDateString() ? "Добро пожаловать" : "С возвращением"}
          </p>
          <p className="flex max-w-full items-center gap-1.5 font-display text-lg font-bold leading-tight text-ink-chalk">
            <span className="truncate">{name}</span>
            <UserBadge badge={profile.active_badge} />
          </p>
          {profile.arena_rank > 0 && (
            <button
              type="button"
              onClick={() => navigate("/ranking")}
              className="flex max-w-full items-center gap-1 rounded-full bg-accent-lime/10 px-2 py-0.5 ring-1 ring-accent-lime/25 active:scale-95"
              aria-label={`Место в рейтинге: ${profile.arena_rank}`}
            >
              <IconTrophy size={12} className="shrink-0 text-accent-lime" />
              <span className="font-mono text-xs font-bold text-accent-lime tabular-nums">#{profile.arena_rank}</span>
              <span className="truncate text-micro text-ink-mist">в рейтинге</span>
            </button>
          )}
        </div>
        <HeroMusePortrait />
      </div>
    </section>
  );
}
