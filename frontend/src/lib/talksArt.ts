// Art of «Переговоры» and «Презентация звезды» by code: assets/manager/talks/<code>.webp
// (talks_room_1..3, agent_1..3, president, talks_contract, talks_pen, talks_handshake,
// talks_cup_full / _half / _empty, talks_refused, star_presentation). A code without a
// file falls back to a gradient / an emoji, so pictures can land one by one.
const files = import.meta.glob("../assets/manager/talks/*.webp", { eager: true, import: "default" }) as Record<string, string>;

const BY_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".webp".length), url]),
);

export function talksArt(code: string | null | undefined): string | undefined {
  return code ? BY_CODE[code] : undefined;
}

/** The meeting room by the club's division: the top divisions meet in the boardroom. */
export function roomFor(division: number | null | undefined): string | undefined {
  const d = division ?? 9;
  return talksArt(d <= 2 ? "talks_room_3" : d <= 5 ? "talks_room_2" : "talks_room_1") ?? talksArt("talks_room_1");
}

/** A stable agent picture for a footballer. */
export function agentFor(seed: number): string | undefined {
  return talksArt(`agent_${(Math.abs(seed) % 3) + 1}`);
}
