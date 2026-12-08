import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import {
  installMusic,
  isMusicRoute,
  nextMusicTrack,
  playMusicTrack,
  prevMusicTrack,
  setMusicEnabled,
  setMusicRoute,
  toggleMusicPause,
  TRACKS,
} from "@/lib/music";
import { useMusic } from "@/lib/useMusic";
import { useUiStore } from "@/store/uiStore";

const round = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-base text-ink-chalk active:scale-90";

/** Keeps the soundtrack in step with the screen (see `lib/music.ts`) and is
 * its player: «Сейчас играет» for a few seconds when a new track starts; the
 * disc in the header (`TopBar`, `uiStore.musicOpen`) or a tap on that toast
 * opens the full player — ⏮ ⏯ ⏭, any track from the list, the music on /
 * off — which folds back up. */
export default function MenuMusic() {
  const { pathname } = useLocation();
  const { track, playing, enabled } = useMusic();
  const [toast, setToast] = useState<string | null>(null);
  const open = useUiStore((st) => st.musicOpen);
  const setOpen = useUiStore((st) => st.setMusicOpen);
  const announced = useRef<string | null>(null);
  const nowRow = useRef<HTMLButtonElement | null>(null);
  useEffect(() => installMusic(), []);
  useEffect(() => setMusicRoute(isMusicRoute(pathname)), [pathname]);
  useEffect(() => setOpen(false), [pathname, setOpen]);
  useEffect(() => {
    if (open) nowRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [open, track, enabled]);
  useEffect(() => {
    if (!track || !playing || announced.current === track.key + track.url) return;
    announced.current = track.key + track.url;
    setToast(track.title);
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [track, playing]);

  if (!isMusicRoute(pathname) || TRACKS.length === 0) return null;
  const expand = () => {
    setToast(null);
    setOpen(true);
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-[59]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          />
        )}
        {open ? (
          <motion.div
            key="player"
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.96 }}
            className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-[60] mx-auto max-w-sm rounded-2xl border border-white/10 bg-bg-surface/95 p-3 shadow-2xl backdrop-blur"
            data-testid="music-player"
          >
            <div className="flex items-center gap-2">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-lime/15 text-lg ${enabled && playing ? "animate-spin [animation-duration:4s]" : ""}`}>
                {enabled ? "💿" : "🔇"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-ink-chalk">{enabled ? track?.title ?? "Саундтрек VICTOR FC" : "Музыка выключена"}</span>
                <span className="block text-[11px] text-ink-mist">{enabled ? (playing ? "Играет" : "На паузе") : "Включи, чтобы слушать саундтрек"}</span>
              </span>
              <button onClick={() => setOpen(false)} className={round} aria-label="Свернуть плеер">
                ⌄
              </button>
            </div>

            {enabled && (
              <div className="mt-3 flex items-center justify-center gap-3">
                <button onClick={prevMusicTrack} className={round} aria-label="Предыдущий трек">⏮</button>
                <button
                  onClick={toggleMusicPause}
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-lime text-lg text-bg-base active:scale-90"
                  aria-label={playing ? "Пауза" : "Играть"}
                >
                  {playing ? "⏸" : "▶"}
                </button>
                <button onClick={nextMusicTrack} className={round} aria-label="Следующий трек">⏭</button>
              </div>
            )}

            {enabled && (
              <div className="no-scrollbar mt-3 max-h-44 overflow-y-auto rounded-xl bg-black/20 p-1">
                {TRACKS.map((t) => {
                  const now = t.key === track?.key;
                  return (
                    <button
                      key={t.key}
                      ref={now ? nowRow : undefined}
                      onClick={() => playMusicTrack(t.key)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs active:scale-[0.98] ${now ? "bg-accent-lime/15 font-bold text-accent-lime" : "text-ink-chalk"}`}
                    >
                      <span className="w-4 text-center">{now ? (playing ? "♪" : "‖") : ""}</span>
                      <span className="truncate">{t.title}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              onClick={() => setMusicEnabled(!enabled)}
              className={`mt-3 w-full rounded-xl px-3 py-2 text-xs font-bold active:scale-[0.98] ${enabled ? "bg-white/10 text-ink-mist" : "bg-accent-lime text-bg-base"}`}
            >
              {enabled ? "🔇 Выключить музыку" : "🎵 Включить музыку"}
            </button>
          </motion.div>
        ) : toast && enabled ? (
          <motion.div
            key={`toast-${toast}`}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed inset-x-0 bottom-24 z-[60] mx-auto flex w-max max-w-[calc(100%-32px)] items-center gap-2 rounded-full border border-white/10 bg-bg-surface/95 py-1.5 pl-3 pr-1.5 text-xs shadow-lg backdrop-blur"
            data-testid="now-playing"
          >
            <button onClick={expand} className="flex min-w-0 items-center gap-2" aria-label="Открыть плеер">
              <span className="animate-pulse">🎵</span>
              <span className="truncate text-ink-mist">
                Сейчас играет: <b className="text-ink-chalk">{toast}</b>
              </span>
            </button>
            <button
              onClick={() => nextMusicTrack()}
              className="rounded-full bg-white/10 px-2 py-1 font-bold text-ink-chalk active:scale-95"
              aria-label="Следующий трек"
            >
              ⏭
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
