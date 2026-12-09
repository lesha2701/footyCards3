import AnimatedNumber from "@/components/common/AnimatedNumber";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { fetchMyPlayer } from "@/api/myPlayer";
import HelpModal from "@/components/common/HelpModal";
import { IconChevronLeft, IconCoin, IconHelp, IconProfile } from "@/components/icons";
import PlayerAvatar from "@/components/myPlayer/PlayerAvatar";
import { isMusicRoute } from "@/lib/music";
import { useMusic } from "@/lib/useMusic";
import { isRoot, useGoBack } from "@/lib/useTelegramBackButton";
import { useAuthStore } from "@/store/authStore";
import { useMatchGuardStore } from "@/store/matchGuardStore";
import { useUiStore } from "@/store/uiStore";

export default function TopBar() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const goBack = useGoBack();
  const [helpOpen, setHelpOpen] = useState(false);
  const music = useMusic();
  const musicOpen = useUiStore((s) => s.musicOpen);
  const setMusicOpen = useUiStore((s) => s.setMusicOpen);
  const guardActive = useMatchGuardStore((s) => s.active);
  const requestNavigate = useMatchGuardStore((s) => s.requestNavigate);
  const { data: myPlayer } = useQuery({ queryKey: ["my-player"], queryFn: fetchMyPlayer, enabled: !!user, staleTime: 60_000 });
  const mine = myPlayer?.player;
  // Something waits in «Мой игрок»: points, a free training, a level-up, income, club offers…
  const attention = !!myPlayer?.attention && Object.values(myPlayer.attention).some(Boolean);

  return (
    <header className="safe-top sticky top-0 z-30 border-b border-white/5 bg-bg-base/85 backdrop-blur">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1">
          {/* Inner screens: back to where the player came from (Telegram's
              header arrow does the same, but not every client shows it). */}
          {!isRoot(pathname) && (
            <button
              onClick={goBack}
              aria-label="Назад"
              className="-ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-mist active:scale-95 active:bg-white/5"
            >
              <IconChevronLeft size={20} />
            </button>
          )}
          <button
            onClick={() => (guardActive ? requestNavigate("/") : navigate("/"))}
            className="flex shrink-0 items-center gap-1.5"
          >
            <img decoding="async" src="/brand/victor-fc-crest.jpg" alt="" className="h-7 w-7 rounded-full ring-1 ring-white/10" />
            {/* Two lines, so the back arrow, the music disc and the balance
                all fit one 375 px row. */}
            <span className="flex flex-col font-display text-[11px] font-bold leading-[1.05] tracking-wide text-ink-chalk">
              <span>VICTOR</span>
              <span className="text-accent-lime">FC</span>
            </span>
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {myPlayer?.enabled && (
            <button
              onClick={() => (guardActive ? requestNavigate("/my-player") : navigate("/my-player"))}
              aria-label="Мой игрок"
              className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white/5 text-ink-mist ring-1 ring-white/10"
            >
              {mine ? (
                <PlayerAvatar appearance={mine.appearance} accessory={mine.accessory} backdrop={mine.background} className="h-full w-full" />
              ) : (
                <IconProfile size={17} />
              )}
              {attention && (
                <span
                  data-testid="my-player-dot"
                  className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-bg-base"
                />
              )}
            </button>
          )}
          {isMusicRoute(pathname) && (
            <button
              onClick={() => setMusicOpen(!musicOpen)}
              aria-label="Музыка"
              data-testid="music-disc"
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm active:scale-90 ${musicOpen ? "bg-accent-lime/20 ring-1 ring-accent-lime/50" : "bg-white/5"}`}
            >
              <span className={music.enabled && music.playing ? "animate-spin [animation-duration:4s]" : "opacity-60"}>
                {music.enabled ? "💿" : "🔇"}
              </span>
            </button>
          )}
          <button
            onClick={() => setHelpOpen(true)}
            aria-label="Помощь"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-ink-mist"
          >
            <IconHelp size={17} />
          </button>
          {/* The balance opens the shop's "Монеты" tab — the obvious place to tap
              when it runs low. */}
          <button
            onClick={() => (guardActive ? requestNavigate("/packs?tab=buy-coins") : navigate("/packs?tab=buy-coins"))}
            aria-label="Баланс — купить монеты"
            className="flex items-center gap-1.5 rounded-full border border-white/5 bg-bg-raised px-2.5 py-1.5 active:scale-95"
          >
            <IconCoin size={15} className="text-accent-lime" />
            <AnimatedNumber value={user?.balance ?? 0} className="font-mono text-[13px] font-semibold text-ink-chalk" />
          </button>
        </div>
      </div>
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </header>
  );
}
