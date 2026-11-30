import { useQuery } from "@tanstack/react-query";

import { fetchWinter } from "@/api/winter";

/** «❄️ Зимняя сказка» art: drop files into src/assets/winter/ with these
 *  names (banner, pack, badge, frame-frost — .webp/.png) and they replace the
 *  drawn placeholders without code changes. */
const ART = import.meta.glob<string>("@/assets/winter/*.{webp,png}", { eager: true, import: "default" });

export function winterArt(name: string): string | undefined {
  return ART[`/src/assets/winter/${name}.webp`] ?? ART[`/src/assets/winter/${name}.png`];
}

export const WINTER_QUERY_KEY = ["winter"] as const;

/** The event state; `live` is true only while it runs (switch on + dates). */
export function useWinter() {
  const query = useQuery({ queryKey: WINTER_QUERY_KEY, queryFn: fetchWinter, staleTime: 60_000, retry: false });
  return { ...query, live: !!query.data?.active };
}

/** «снежинка / снежинки / снежинок». */
export function flakesWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "снежинка";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "снежинки";
  return "снежинок";
}

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

/** "2026-12-01" → «1 декабря». */
export function doorDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m || 1) - 1]}`;
}
