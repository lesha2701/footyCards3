/** «Пляжный ЧМ» on the phone: the national teams' flags and kits (the draw, the ratings and the results
 * come from the server, `beach_cup_service`). */
import type { Kit } from "@/components/beach/game";

type TeamLook = { flag: string; home: Kit; alt: Kit };

const k = (shirt: string, shorts: string): Kit => ({ shirt, shorts, socks: shirt });

export const TEAM_LOOKS: Record<string, TeamLook> = {
  JPN: { flag: "🇯🇵", home: k("#123a9c", "#ffffff"), alt: k("#f4f4f4", "#123a9c") },
  GUA: { flag: "🇬🇹", home: k("#4997d0", "#ffffff"), alt: k("#f4f4f4", "#4997d0") },
  BLR: { flag: "🇧🇾", home: k("#c8202f", "#ffffff"), alt: k("#f4f4f4", "#2e7d32") },
  SEY: { flag: "🇸🇨", home: k("#0b3f87", "#d62828"), alt: k("#f4f4f4", "#0b3f87") },
  IRN: { flag: "🇮🇷", home: k("#f4f4f4", "#da0000"), alt: k("#da0000", "#f4f4f4") },
  PAR: { flag: "🇵🇾", home: k("#d52b1e", "#0038a8"), alt: k("#f4f4f4", "#0038a8") },
  UKR: { flag: "🇺🇦", home: k("#ffd500", "#0057b7"), alt: k("#0057b7", "#ffd500") },
  POR: { flag: "🇵🇹", home: k("#b5122b", "#046a38"), alt: k("#f4f4f4", "#b5122b") },
  SEN: { flag: "🇸🇳", home: k("#00853f", "#ffd200"), alt: k("#f4f4f4", "#00853f") },
  CHI: { flag: "🇨🇱", home: k("#d52b1e", "#0039a6"), alt: k("#f4f4f4", "#0039a6") },
  RUS: { flag: "🇷🇺", home: k("#f4f4f4", "#1c3f94"), alt: k("#d52b1e", "#f4f4f4") },
  ESP: { flag: "🇪🇸", home: k("#c60b1e", "#1b2a6b"), alt: k("#ffc400", "#c60b1e") },
  BRA: { flag: "🇧🇷", home: k("#ffd400", "#1f4fbf"), alt: k("#1f4fbf", "#f4f4f4") },
  ITA: { flag: "🇮🇹", home: k("#1f62c9", "#f4f4f4"), alt: k("#f4f4f4", "#1f62c9") },
  UZB: { flag: "🇺🇿", home: k("#0099b5", "#f4f4f4"), alt: k("#f4f4f4", "#1eb53a") },
  OMA: { flag: "🇴🇲", home: k("#db161b", "#008000"), alt: k("#f4f4f4", "#db161b") },
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** How far two colours are apart (0..~441). */
function apart(a: string, b: string): number {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2);
}

/** Both sides' kits: the player's team at home in its own, the other in its own unless the shirts clash. */
export function kitsFor(team: string, opp: string): { home: Kit; away: Kit } {
  const home = TEAM_LOOKS[team]?.home ?? k("#ff7a1a", "#1b2a4a");
  const o = TEAM_LOOKS[opp];
  if (!o) return { home, away: k("#16b3c9", "#ffffff") };
  return { home, away: apart(home.shirt, o.home.shirt) < 150 ? o.alt : o.home };
}

export const flagOf = (code: string) => TEAM_LOOKS[code]?.flag ?? "🏳️";

/** The rating as stars of five (0.5..0.85 → 1..5). */
export const starsOf = (rating: number) => Math.max(1, Math.min(5, Math.round((rating - 0.48) / 0.07)));
