import type { CosmeticKind } from "@/types";

/** How each cosmetic `style_key` looks. Purely visual — the backend only
 * stores the key (admin picks it from STYLE_OPTIONS); nothing here touches
 * ratings or matches. Class strings are literal so Tailwind keeps them. */

/** Avatar ring: a gradient behind a 3px padding. */
export const FRAME_STYLES: Record<string, string> = {
  gold: "bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 shadow-[0_0_14px_rgba(251,191,36,0.45)]",
  neon: "bg-gradient-to-br from-cyan-300 via-fuchsia-400 to-violet-500 shadow-[0_0_16px_rgba(217,70,239,0.55)]",
  fire: "bg-gradient-to-t from-red-600 via-orange-500 to-yellow-300 shadow-[0_0_16px_rgba(249,115,22,0.6)]",
  club_pass: "bg-gradient-to-br from-emerald-300 via-lime-300 to-emerald-600 shadow-[0_0_16px_rgba(132,204,22,0.55)]",
  starter: "bg-gradient-to-br from-sky-300 via-blue-400 to-indigo-500 shadow-[0_0_14px_rgba(96,165,250,0.5)]",
  season: "bg-gradient-to-br from-rose-300 via-purple-400 to-indigo-500 shadow-[0_0_14px_rgba(168,85,247,0.5)]",
  diamond: "bg-gradient-to-br from-fuchsia-300 via-cyan-200 to-violet-500 shadow-[0_0_18px_rgba(103,232,249,0.6)]",
  // «Топ недели» (granted to the weekly top places, never sold).
  weekly_champion: "bg-[conic-gradient(from_0deg,#fde68a,#f59e0b,#fff7ed,#d97706,#fde68a)] shadow-[0_0_20px_rgba(245,158,11,0.75)]",
  weekly_top: "bg-gradient-to-br from-slate-100 via-amber-200 to-slate-400 shadow-[0_0_14px_rgba(226,232,240,0.55)]",
  // «Ультрас»: the stands' flare red and smoke.
  ultras: "bg-[conic-gradient(from_90deg,#ef4444,#111827,#f97316,#111827,#ef4444)] shadow-[0_0_18px_rgba(239,68,68,0.65)]",
  // Loyalty keepsakes (loyalty_service), never sold: «Первопроходец» — the first
  // 100 players, «Старожил» — 100 days in the game.
  pioneer: "bg-[conic-gradient(from_45deg,#fff7d6,#f59e0b,#7c2d12,#fbbf24,#fff7d6)] shadow-[0_0_20px_rgba(251,191,36,0.7)]",
  oldtimer: "bg-[conic-gradient(from_0deg,#bbf7d0,#16a34a,#064e3b,#4ade80,#bbf7d0)] shadow-[0_0_18px_rgba(74,222,128,0.6)]",
  // «Табло удачи» prize (lucky_board_service), never sold: stadium lights on the board's green.
  lucky_board: "bg-[conic-gradient(from_0deg,#fde68a,#065f46,#fbbf24,#022c22,#fde68a)] shadow-[0_0_18px_rgba(251,191,36,0.6)]",
  // Picture frames (assets/profile/frame/<key>.webp, see frameArt): the ring is
  // what small places (rankings, chips) show instead of the picture.
  captain: "bg-gradient-to-br from-amber-300 via-blue-700 to-amber-400 shadow-[0_0_14px_rgba(37,99,235,0.55)]",
  golden_boot: "bg-gradient-to-br from-yellow-200 via-amber-500 to-yellow-700 shadow-[0_0_16px_rgba(251,191,36,0.65)]",
  // «❄️ Зимняя сказка» (Лавка Деда Мороза only): ice and a snowy glint.
  ice: "bg-[conic-gradient(from_30deg,#f0f9ff,#7dd3fc,#1e3a8a,#bae6fd,#ffffff,#38bdf8,#f0f9ff)] shadow-[0_0_18px_rgba(125,211,252,0.7)]",
};

/** Frames drawn as a transparent picture over the avatar (the hole in the
 * middle is the avatar): assets/profile/frame/<style_key>.webp. */
const FRAME_ART: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob("../assets/profile/frame/*.webp", { eager: true, import: "default" }) as Record<string, string>).map(
    ([path, url]) => [path.split("/").pop()!.replace(/\.webp$/, ""), url],
  ),
);

export function frameArt(styleKey: string | null | undefined): string | null {
  return styleKey ? FRAME_ART[styleKey] ?? null : null;
}

/** Profile header backgrounds. */
export const BACKGROUND_STYLES: Record<string, string> = {
  stadium_night: "bg-gradient-to-b from-indigo-950 via-slate-900 to-emerald-950",
  pitch: "bg-gradient-to-b from-emerald-700/70 via-emerald-900/70 to-bg-surface",
  sunset: "bg-gradient-to-b from-orange-500/50 via-rose-700/40 to-bg-surface",
  aurora: "bg-gradient-to-br from-teal-600/50 via-indigo-800/50 to-fuchsia-800/40",
  gold_rush: "bg-gradient-to-b from-amber-500/40 via-yellow-900/40 to-bg-surface",
  derby: "bg-gradient-to-r from-red-700/50 via-bg-surface to-sky-700/50",
  legend: "bg-gradient-to-b from-amber-700/40 via-stone-900 to-emerald-950",
  neon_city: "bg-gradient-to-br from-fuchsia-800/50 via-slate-950 to-cyan-800/40",
  tunnel: "bg-gradient-to-b from-slate-700/50 via-slate-950 to-emerald-950",
  locker: "bg-gradient-to-b from-sky-800/40 via-slate-900 to-bg-surface",
  ultras_stands: "bg-gradient-to-b from-red-700/50 via-zinc-950 to-orange-900/40",
  trophy_room: "bg-gradient-to-b from-amber-600/40 via-stone-950 to-amber-950",
  winter_night: "bg-gradient-to-b from-sky-800/50 via-[#0b1d3a] to-slate-950",
};

/** Profile backgrounds are pictures (assets/profile/bg/<style_key>.webp);
 * the gradient above is the fallback for a key without one. */
const BACKGROUND_ART: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob("../assets/profile/bg/*.webp", { eager: true, import: "default" }) as Record<string, string>).map(
    ([path, url]) => [path.split("/").pop()!.replace(/\.webp$/, ""), url],
  ),
);

export function backgroundArt(styleKey: string | null | undefined): string | null {
  return styleKey ? BACKGROUND_ART[styleKey] ?? null : null;
}

/** Card frame skins: an extra outline around the player's own cards. */
export const CARD_SKIN_STYLES: Record<string, string> = {
  chrome: "ring-2 ring-slate-200/80 shadow-[0_0_10px_rgba(226,232,240,0.45)]",
  holo: "ring-2 ring-fuchsia-300/80 shadow-[0_0_12px_rgba(232,121,249,0.55)]",
  gold: "ring-2 ring-amber-300/90 shadow-[0_0_10px_rgba(252,211,77,0.5)]",
  emerald: "ring-2 ring-emerald-300/80 shadow-[0_0_10px_rgba(110,231,183,0.5)]",
  ice: "ring-2 ring-sky-200/90 shadow-[0_0_12px_rgba(125,211,252,0.65)]",
};

/** «Бруталити» finishers for «Мордобой» (the joke texts live on the backend,
 * mordoboi_brutality.py; components/mordoboi/brutality.ts animates them). */
export const BRUTALITY_EMOJI: Record<string, string> = {
  flick: "👉",
  fart: "💨",
  underpants: "🩲",
  wet_willy: "👂",
  sock: "🧦",
  armpit: "🤢",
  cake: "🎂",
  diaper: "🍼",
  chicken: "🐔",
  clown: "🤡",
  tickle: "🪶",
  bucket: "🪣",
  lipstick: "💋",
  baby_song: "🎶",
};

/** «Выход на ринг» — gloves recolour the 🥊 with a CSS filter. */
export const GLOVE_FILTERS: Record<string, string> = {
  pink: "hue-rotate(300deg) saturate(1.4)",
  steel: "grayscale(1) brightness(1.3)",
  toxic: "hue-rotate(95deg) saturate(2) drop-shadow(0 0 6px #4ade80)",
  fire: "saturate(1.6) drop-shadow(0 0 8px #f97316)",
  ice: "hue-rotate(185deg) saturate(1.3) drop-shadow(0 0 6px #67e8f9)",
  neon: "hue-rotate(250deg) saturate(2) drop-shadow(0 0 8px #e879f9)",
  gold: "sepia(1) saturate(4) hue-rotate(5deg) brightness(1.15) drop-shadow(0 0 6px #fbbf24)",
};

/** Shorts: a band under the boxer's card. */
export const SHORTS_STYLES: Record<string, string> = {
  red: "bg-gradient-to-r from-red-700 via-red-500 to-red-700",
  black: "bg-gradient-to-r from-zinc-900 via-zinc-700 to-zinc-900",
  white: "bg-gradient-to-r from-slate-200 via-white to-slate-200",
  blue: "bg-gradient-to-r from-blue-800 via-blue-500 to-blue-800",
  green: "bg-gradient-to-r from-emerald-800 via-emerald-500 to-emerald-800",
  gold: "bg-gradient-to-r from-amber-600 via-yellow-300 to-amber-600",
  stars: "bg-gradient-to-r from-indigo-800 via-blue-600 to-indigo-800",
};

/** Entrance animations (components/mordoboi/RingEntrance.tsx). */
export const ENTRANCE_EMOJI: Record<string, string> = {
  confetti: "🎊",
  spotlight: "🔦",
  smoke: "🌫️",
  fireworks: "🎆",
  lightning: "⚡",
};

export const STYLE_OPTIONS: Record<CosmeticKind, string[]> = {
  profile_frame: Object.keys(FRAME_STYLES),
  profile_background: Object.keys(BACKGROUND_STYLES),
  card_skin: Object.keys(CARD_SKIN_STYLES),
  brutality: Object.keys(BRUTALITY_EMOJI),
  ring_gloves: Object.keys(GLOVE_FILTERS),
  ring_shorts: Object.keys(SHORTS_STYLES).filter((k) => k !== "red"),
  ring_entrance: Object.keys(ENTRANCE_EMOJI),
  helmet: ["helmet"],
  magic_hero: ["magic_hero_gold", "magic_hero_shadow", "magic_hero_frost", "magic_hero_ember", "magic_hero_grove", "magic_hero_night"],
  magic_castle: ["magic_castle_stadium", "magic_castle_ice", "magic_castle_volcano", "magic_castle_cup"],
  zames_hero: ["ultras", "ded", "mascot", "viking", "gold"],
  // «Зал славы» (assets/hall/niche_<key>, pedestal_<key>, decor/<key>.webp).
  hall_cabinet: ["oak", "marble", "crystal", "neon"],
  hall_pedestal: ["oak", "crystal", "neon"],
  hall_floor: [],
  hall_wall: [],
  hall_front: [],
};

export const KIND_LABELS: Record<CosmeticKind, string> = {
  profile_frame: "Рамки профиля",
  profile_background: "Фоны профиля",
  card_skin: "Скины карточек",
  brutality: "Бруталити",
  ring_gloves: "Перчатки",
  ring_shorts: "Трусы для ринга",
  ring_entrance: "Выход на ринг",
  helmet: "Каска",
  magic_hero: "Герой «Мяч и Магия»",
  magic_castle: "Замок «Мяч и Магия»",
  zames_hero: "Герой «Замеса»",
  hall_cabinet: "Зал славы: ниша",
  hall_pedestal: "Зал славы: постаменты",
  hall_floor: "Зал славы: декор в углу",
  hall_wall: "Зал славы: на стене",
  hall_front: "Зал славы: у входа",
};

export function frameClass(styleKey: string | null | undefined): string | null {
  return styleKey ? FRAME_STYLES[styleKey] ?? null : null;
}

export function backgroundClass(styleKey: string | null | undefined): string | null {
  return styleKey ? BACKGROUND_STYLES[styleKey] ?? null : null;
}

export function cardSkinClass(styleKey: string | null | undefined): string | null {
  return styleKey ? CARD_SKIN_STYLES[styleKey] ?? null : null;
}
