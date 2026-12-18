import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "framer-motion";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { claimFreePack } from "@/api/freePack";
import albumCover from "@/assets/album/cover.webp";
import arcadeIcon from "@/assets/games/arcade.webp";
import arenaIcon from "@/assets/games/arena.webp";
import freeKickIcon from "@/assets/games/free-kick.webp";
import clubIcon from "@/assets/games/home-club.webp";
import playerIcon from "@/assets/games/home-player.webp";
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
import { formatGameError } from "@/lib/errors";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

/** The welcome of a player outside the «Путь дебютанта»: a warm shop window
 * of the game — the real card art, the album, the modes' icons — under
 * advert ribbons, swiped like stories, ending on the free pack. */

const LEGENDS = ["beast_yamal", "beast_haaland", "beast_mbappe"].map((n) => staticUrl(`players/legendary/${n}.webp`)!);
const ALBUM_CARDS = ["gent_beckham", "com_zidane", "beast_haaland"].map((n) => staticUrl(`players/legendary/${n}.webp`)!);
const TICKER_A = [pigballIcon, arenaIcon, penaltyIcon, magicIcon, zverobolIcon, managerIcon, freeKickIcon];
const TICKER_B = [otvetkaIcon, strategoIcon, oneOnOneIcon, kontraIcon, arcadeIcon, clubIcon, townIcon];

type Slide = { ribbon: string; title: string; text: string; Visual: () => JSX.Element };

const SLIDES: Slide[] = [
  {
    ribbon: "★ Легендарные карты",
    title: "Собирай легенд футбола",
    text: "Открывай паки — внутри звёзды всех эпох в авторском арте.",
    Visual: LegendsVisual,
  },
  {
    ribbon: "Коллекции с наградами",
    title: "Заполни свой альбом",
    text: "Собери коллекцию целиком и забери награду. Лишние карты — продай или обменяй.",
    Visual: AlbumVisual,
  },
  {
    ribbon: "Играй — получай монеты",
    title: "Десятки мини-игр",
    text: "Хрюкбол, Пенальти, Штрафной, Мяч и Магия, Card Arena — каждая игра приносит монеты.",
    Visual: GamesVisual,
  },
  {
    ribbon: "Свой клуб",
    title: "Построй футбольную империю",
    text: "Свой игрок, свой клуб, свой город и место в лиге менеджеров.",
    Visual: ClubVisual,
  },
];

export default function OnboardingScreen({ onFinish }: { onFinish: () => void }) {
  const navigate = useNavigate();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const queryClient = useQueryClient();

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const isLastSlide = step === SLIDES.length;

  const claimMutation = useMutation({
    mutationFn: claimFreePack,
    onSuccess: (data) => {
      updateBalance(data.new_balance);
      hapticNotify("success");
      queryClient.invalidateQueries({ queryKey: ["free-pack-status"] });
      queryClient.invalidateQueries({ queryKey: ["collection"] });
      onFinish();
      navigate(`/packs/${data.pack.id}/open`, { state: { result: data } });
    },
  });

  const go = (delta: number) => {
    const next = Math.max(0, Math.min(step + delta, SLIDES.length));
    if (next === step) return;
    haptic("light");
    setDir(delta);
    setStep(next);
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x < -50) go(1);
    else if (info.offset.x > 50) go(-1);
  };

  const skip = () => {
    onFinish();
    navigate("/packs");
  };

  const slide = isLastSlide ? null : SLIDES[step];
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-bg-base">
      <WarmBackdrop />

      <div className="safe-top relative z-10 flex items-center justify-between px-4 pt-4">
        <div className="flex items-center gap-2">
          <img src="/brand/victor-fc-crest.jpg" alt="" className="h-8 w-8 rounded-full ring-1 ring-white/25" />
          <span className="font-display text-sm font-bold tracking-wide text-ink-chalk drop-shadow">
            VICTOR <span className="text-accent-lime">FC</span>
          </span>
        </div>
        <button
          onClick={skip}
          className="rounded-full bg-black/35 px-4 py-2 text-xs font-semibold text-ink-chalk ring-1 ring-white/15 backdrop-blur"
        >
          Пропустить
        </button>
      </div>

      <motion.div
        className="relative z-10 flex flex-1 touch-pan-y flex-col"
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={onDragEnd}
      >
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: 40 * dir }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 * dir }}
            transition={{ duration: 0.28 }}
            className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center [@media(max-height:760px)]:gap-3"
          >
            <div className="flex h-[300px] w-full items-center justify-center [@media(max-height:760px)]:h-[220px] [@media(max-height:760px)]:scale-[0.74]">
              {slide ? <slide.Visual /> : <FreePackVisual opening={claimMutation.isPending} />}
            </div>
            <Ribbon>{slide ? slide.ribbon : "Бесплатно"}</Ribbon>
            <div className="space-y-2">
              <p className="font-display text-[26px] font-black leading-tight [@media(max-height:760px)]:text-[22px] text-ink-chalk drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">
                {slide ? slide.title : "Первый пак — в подарок"}
              </p>
              <p className="mx-auto max-w-[320px] text-[15px] leading-snug text-ink-chalk/80">
                {slide ? slide.text : "Забирай его и начинай собирать свою коллекцию прямо сейчас!"}
              </p>
            </div>
            {isLastSlide && claimMutation.isError && (
              <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">
                {formatGameError(claimMutation.error, "Не удалось получить пак")}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>

      <div className="safe-bottom relative z-10 flex flex-col items-center gap-4 px-6 pb-6 pt-2">
        <div className="flex items-center gap-1.5">
          {[...SLIDES, null].map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${i === step ? "w-6 bg-amber-300" : "w-1.5 bg-white/25"}`}
            />
          ))}
        </div>

        {!isLastSlide ? (
          <button
            onClick={() => go(1)}
            className="w-full rounded-2xl bg-floodlight py-4 font-display text-lg font-bold text-bg-base shadow-[0_8px_30px_rgba(198,230,58,0.25)] active:scale-95"
          >
            Далее
          </button>
        ) : (
          <button
            onClick={() => claimMutation.mutate()}
            disabled={claimMutation.isPending}
            className="animate-claim-glow w-full rounded-2xl bg-floodlight py-4 font-display text-lg font-bold text-bg-base active:scale-95 disabled:opacity-50"
          >
            {claimMutation.isPending ? "Открываем..." : "Открыть бесплатный пак"}
          </button>
        )}
      </div>
    </div>
  );
}

/** The night stadium, warmed by amber and lime glows, with two slow rows of
 * the modes' icons drifting across the top — the game lives behind the text. */
function WarmBackdrop() {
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
function Ribbon({ children }: { children: ReactNode }) {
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
function ShowCard({ src, className = "" }: { src: string; className?: string }) {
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

function Floating({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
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

function LegendsVisual() {
  return (
    <div className="relative h-[280px] w-[320px]">
      <div className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400/30 blur-3xl" />
      <Floating delay={0.4} className="absolute left-2 top-12 -rotate-12">
        <ShowCard src={LEGENDS[0]} className="h-48 w-36" />
      </Floating>
      <Floating delay={0.9} className="absolute right-2 top-12 rotate-12">
        <ShowCard src={LEGENDS[2]} className="h-48 w-36" />
      </Floating>
      <Floating className="absolute left-1/2 top-2 z-10 -translate-x-1/2">
        <ShowCard src={LEGENDS[1]} className="h-60 w-44" />
      </Floating>
    </div>
  );
}

function AlbumVisual() {
  return (
    <div className="relative w-[320px]">
      <div className="absolute inset-0 rounded-3xl bg-emerald-400/20 blur-3xl" />
      <div className="relative -rotate-2 overflow-hidden rounded-2xl shadow-[0_18px_50px_rgba(0,0,0,0.7)] ring-1 ring-amber-300/40">
        <img src={albumCover} alt="" className="h-[230px] w-full object-cover" />
        <div className="absolute inset-0 flex items-center justify-center gap-3 px-4">
          {ALBUM_CARDS.map((src, i) => (
            <ShowCard key={src} src={src} className={`h-36 w-[88px] ${i === 1 ? "-translate-y-2" : "translate-y-2"}`} />
          ))}
        </div>
        <div className="absolute inset-x-4 bottom-3">
          <div className="h-2 overflow-hidden rounded-full bg-black/50">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-accent-lime"
              initial={{ width: "8%" }}
              animate={{ width: "78%" }}
              transition={{ duration: 1.6, ease: "easeOut", delay: 0.3 }}
            />
          </div>
        </div>
      </div>
      <motion.div
        initial={{ scale: 0, rotate: -30 }}
        animate={{ scale: 1, rotate: 12 }}
        transition={{ type: "spring", stiffness: 260, damping: 12, delay: 0.9 }}
        className="absolute -right-2 -top-4 flex h-20 w-20 flex-col items-center justify-center rounded-full bg-gradient-to-br from-amber-200 to-amber-600 text-center font-display text-[10px] font-black uppercase leading-tight text-[#2a1300] shadow-[0_8px_24px_rgba(251,191,36,0.55)] ring-4 ring-amber-200/40"
      >
        <span className="text-xl">🏆</span>
        Награда
      </motion.div>
    </div>
  );
}

function GamesVisual() {
  const grid = [penaltyIcon, magicIcon, freeKickIcon, arenaIcon, pigballIcon, zverobolIcon, otvetkaIcon, oneOnOneIcon, strategoIcon];
  return (
    <div className="relative">
      <div className="absolute inset-4 rounded-full bg-orange-500/30 blur-3xl" />
      <div className="relative grid rotate-[-6deg] grid-cols-3 gap-2.5">
        {grid.map((src, i) => (
          <motion.img
            key={src}
            src={src}
            alt=""
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: i === 4 ? 1.18 : 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.04 * i }}
            className={`h-[84px] w-[84px] rounded-2xl object-cover shadow-[0_10px_26px_rgba(0,0,0,0.6)] ${
              i === 4 ? "z-10 ring-4 ring-amber-300" : "ring-1 ring-white/15"
            }`}
          />
        ))}
      </div>
      <CoinBadge className="-left-3 top-6" delay={0.6} />
      <CoinBadge className="-right-4 bottom-10" delay={1.4} />
    </div>
  );
}

function CoinBadge({ className, delay }: { className: string; delay: number }) {
  return (
    <Floating delay={delay} className={`absolute z-20 ${className}`}>
      <span className="flex items-center gap-1 rounded-full bg-black/70 px-3 py-1.5 font-display text-sm font-black text-amber-300 shadow-lg ring-1 ring-amber-300/50">
        🪙 +монеты
      </span>
    </Floating>
  );
}

function ClubVisual() {
  const tiles = [
    { src: playerIcon, label: "Мой игрок", tilt: "-rotate-6" },
    { src: clubIcon, label: "Клуб", tilt: "rotate-6 translate-y-3" },
    { src: townIcon, label: "Город", tilt: "rotate-3 -translate-y-1" },
    { src: managerIcon, label: "Менеджер", tilt: "-rotate-3 translate-y-2" },
  ];
  return (
    <div className="relative">
      <div className="absolute inset-6 rounded-full bg-sky-400/25 blur-3xl" />
      <div className="relative grid grid-cols-2 gap-x-6 gap-y-3">
        {tiles.map((t, i) => (
          <Floating key={t.label} delay={i * 0.5} className={t.tilt}>
            <div className="flex flex-col items-center gap-1.5">
              <img src={t.src} alt="" className="h-[104px] w-[104px] rounded-3xl object-cover shadow-[0_12px_30px_rgba(0,0,0,0.6)] ring-2 ring-white/20" />
              <span className="rounded-full bg-black/65 px-2.5 py-0.5 font-display text-xs font-bold text-ink-chalk ring-1 ring-white/15">
                {t.label}
              </span>
            </div>
          </Floating>
        ))}
      </div>
    </div>
  );
}

/** The free pack in the light: slow rays, a warm glow, a gentle hover — and a shake while it opens. */
function FreePackVisual({ opening }: { opening: boolean }) {
  const reduce = useReducedMotion();
  return (
    <div className="relative flex h-72 w-72 items-center justify-center">
      <motion.div
        aria-hidden="true"
        className="absolute inset-[-30%] rounded-full opacity-70"
        style={{
          background: "repeating-conic-gradient(from 0deg, rgba(251,191,36,0.25) 0deg 6deg, transparent 6deg 22deg)",
          maskImage: "radial-gradient(circle, black 20%, transparent 68%)",
          WebkitMaskImage: "radial-gradient(circle, black 20%, transparent 68%)",
        }}
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
      />
      <div aria-hidden="true" className="absolute h-48 w-48 rounded-full bg-amber-400/35 blur-3xl" />
      <motion.img
        src={staticUrl("packs/daily-legend.webp")}
        alt="Бесплатный пак"
        className="relative h-64 w-auto drop-shadow-[0_18px_30px_rgba(0,0,0,0.7)]"
        initial={{ scale: 0.6, opacity: 0, y: 30 }}
        animate={
          opening
            ? { scale: 1.06, opacity: 1, y: 0, rotate: [0, -4, 4, -4, 4, 0] }
            : reduce
              ? { scale: 1, opacity: 1, y: 0 }
              : { scale: 1, opacity: 1, y: [0, -8, 0] }
        }
        transition={
          opening
            ? { duration: 0.5, repeat: Infinity }
            : { scale: { duration: 0.6 }, opacity: { duration: 0.6 }, y: { duration: 3.2, repeat: Infinity, ease: "easeInOut" } }
        }
      />
    </div>
  );
}
