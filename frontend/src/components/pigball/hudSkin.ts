/** The look of the match's buttons and scoreboard. Candidates beside the classic one, picked on the
 * dev stand with `?ui=tv` («Телетрансляция»), `toon` («Мультик»), `brand` («VICTOR FC», the app's own look), `emblem` (the same see-through, team crests
 * instead of names) `ghost` («Призрак»: buttons with no fill at all) or `orb` («Объём»: half-3D see-through beads). */
export type HudSkin = "classic" | "tv" | "toon" | "brand" | "emblem" | "ghost" | "orb";
const SKINS: readonly HudSkin[] = ["tv", "toon", "brand", "emblem", "ghost", "orb"];

export const HUD_SKIN: HudSkin = (() => {
  if (typeof location === "undefined") return "classic";
  const q = new URLSearchParams(location.search).get("ui");
  return (SKINS as readonly string[]).includes(q ?? "") ? (q as HudSkin) : "classic";
})();

/** Each button's colour in the two new looks (the classic keeps its own). */
export const SLOT_TINT: Record<string, { fill: string; edge: string; ink?: string }> = {
  big: { fill: "#ff5d6c", edge: "#4a0c14" },
  small: { fill: "#59c96a", edge: "#123d18" },
  trick: { fill: "#b27cf0", edge: "#2e1150" },
  press: { fill: "#4f8cf0", edge: "#0f2a5c" },
  cross: { fill: "#43b8e6", edge: "#0b3a4d" },
  punch: { fill: "#d0814a", edge: "#4a2208" },
  tomato: { fill: "#e8413a", edge: "#4d0f0c" },
  snowball: { fill: "#8fd0f5", edge: "#16425c", ink: "#0e3550" },
  boot: { fill: "#8a5cff", edge: "#22105a" },
  fart: { fill: "#7cb342", edge: "#2f4a12" },
  super: { fill: "#ffd23f", edge: "#4a3500", ink: "#4a3500" },
};
export const TOON_FONT = "'Trebuchet MS', 'Arial Rounded MT Bold', system-ui, sans-serif";
export const BRAND_FONT = "'Manrope', system-ui, sans-serif";
export const BRAND_DISPLAY = "'Benzin', 'Manrope', system-ui, sans-serif";
/** The app's floodlight gradient (tailwind `bg-floodlight`). */
export const FLOODLIGHT = "linear-gradient(90deg, #22d3c4 0%, #3ed17e 55%, #c6e63a 100%)";
