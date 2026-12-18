import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

import arcadeIcon from "@/assets/games/arcade.webp";
import arenaIcon from "@/assets/games/arena.webp";
import freeKickIcon from "@/assets/games/free-kick.webp";
import clubIcon from "@/assets/games/home-club.webp";
import townIcon from "@/assets/games/home-town.webp";
import kontraIcon from "@/assets/games/kontra.webp";
import magicIcon from "@/assets/games/magic.webp";
import managerIcon from "@/assets/games/manager.webp";
import oneOnOneIcon from "@/assets/games/one-on-one.webp";
import otvetkaIcon from "@/assets/games/otvetka.webp";
import penaltyIcon from "@/assets/games/penalty.webp";
import pigballIcon from "@/assets/games/pigball.webp";
import strategoIcon from "@/assets/games/stratego.webp";
import zverobolIcon from "@/assets/games/zverobol.webp";
import stadium from "@/assets/newbie/welcome-stadium.webp";
import { staticUrl } from "@/lib/api";

/** The pieces of the welcome shop window shared by the first screens
 * (OnboardingScreen, NewbieWelcome): the warm backdrop with the modes'
 * icons drifting by, the advert ribbon and the legend cards. */

export const LEGENDS = ["beast_yamal", "beast_haaland", "beast_mbappe"].map((n) => staticUrl(`players/legendary/${n}.webp`)!);
const TICKER_A = [pigballIcon, arenaIcon, penaltyIcon, magicIcon, zverobolIcon, managerIcon, freeKickIcon];
const TICKER_B = [otvetkaIcon, strategoIcon, oneOnOneIcon, kontraIcon, arcadeIcon, clubIcon, townIcon];

/** The night stadium, warmed by amber and lime glows, with two slow rows of
 * the modes' icons drifting across the top — the game lives behind the text. */
export function WarmBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <img src={stadium} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
      <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-amber-500/35 blur-3xl" />
      <div className="absolute -right-24 top-1/3 h-80 w-80 rounded-full bg-orange-500/25 blur-3xl" />
      <div className="absolute -bottom-20 left-1/4 h-80 w-80 rounded-full bg-accent-lime/20 blur-3xl" />
      <div className="absolute inset-x-0 top-12 -rotate-6 space-y-3 opacity-45 [mask-image:linear-gradient(to_bottom,black,transparent)]">
        <Ticker icons={TICKER_A} reverse={false} />
        <Ticker icons={TICKER_B} reverse />
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/45 to-bg-base" />
    </div>
  );
}

function Ticker({ icons, reverse }: { icons: string[]; reverse: boolean }) {
  const reduce = useReducedMotion();
  const row = [...icons, ...icons];
  return (
    <motion.div
      className="flex w-max gap-3"
      animate={reduce ? undefined : { x: reverse ? ["-50%", "0%"] : ["0%", "-50%"] }}
      transition={{ duration: 38, repeat: Infinity, ease: "linear" }}
    >
      {row.map((src, i) => (
        <img key={i} src={src} alt="" className="h-20 w-20 rounded-2xl object-cover shadow-lg ring-1 ring-white/10" />
      ))}
    </motion.div>
  );
}

/** An advert ribbon: a slanted amber banner with a shine. */
export function Ribbon({ children }: { children: ReactNode }) {
  return (
    <motion.span
      initial={{ scale: 0.6, rotate: -8, opacity: 0 }}
      animate={{ scale: 1, rotate: -3, opacity: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 16, delay: 0.12 }}
      className="relative -mb-1 overflow-hidden whitespace-nowrap rounded-md bg-gradient-to-r from-amber-300 via-orange-400 to-amber-300 px-4 py-1.5 font-display text-xs font-black uppercase tracking-[0.12em] text-[#2a1300] shadow-[0_6px_20px_rgba(251,146,60,0.45)]"
    >
      {children}
      <span className="absolute inset-y-0 -left-1/2 w-1/3 animate-ribbon-shine bg-white/45" />
    </motion.span>
  );
}

/** A card of the game: the art in a gold legendary frame. */
export function ShowCard({ src, className = "" }: { src: string; className?: string }) {
  return (
    <div
      className={`overflow-hidden rounded-2xl bg-gradient-to-b from-amber-200 via-amber-500 to-amber-800 p-[3px] shadow-[0_14px_40px_rgba(0,0,0,0.65),0_0_30px_rgba(251,191,36,0.35)] ${className}`}
    >
      <div className="relative h-full w-full overflow-hidden rounded-[13px] bg-black">
        <img src={src} alt="" className="h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2 pb-1.5 pt-6">
          <span className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-amber-300">Легенда</span>
        </div>
      </div>
    </div>
  );
}

export function Floating({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    // The outer box holds the placement (position, rotation): framer's
    // transform on the inner one would overwrite it.
    <div className={className}>
      <motion.div
        animate={reduce ? undefined : { y: [0, -7, 0] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut", delay }}
      >
        {children}
      </motion.div>
    </div>
  );
}
