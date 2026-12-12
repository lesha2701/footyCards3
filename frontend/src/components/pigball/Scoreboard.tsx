/** The scoreboard in the new looks (`hudSkin.ts`), all of them small (the play matters more):
 * «Телетрансляция» — a slim dark broadcast bar with team-colour edges; «Мультик» — outlined blocks
 * on their shadow, tipped a little; «VICTOR FC» — the app's night glass under the floodlight line; its «эмблемы» twin — team crests
 * instead of names; «Призрак» — crests and figures floating over the pitch. */
import type { CSSProperties } from "react";

import { AWAY, HOME } from "./game";
import { BRAND_DISPLAY, BRAND_FONT, FLOODLIGHT, HUD_SKIN, TOON_FONT } from "./hudSkin";

type Labels = { home: string; away: string; homeIcon: string; awayIcon: string };

const bar: CSSProperties = {
  position: "absolute", top: 6, left: 48, height: 30, boxSizing: "border-box", display: "flex", alignItems: "center", whiteSpace: "nowrap",
  pointerEvents: "none", fontVariantNumeric: "tabular-nums",
};

/** A side's badge: its icon in a ring of its shirt colour (`clear`: no fill behind it). */
function Crest({ icon, colour, clear = false }: { icon: string; colour: string; clear?: boolean }) {
  return (
    <span style={{ width: 22, height: 22, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13,
      border: `2px solid ${colour}`, background: clear ? "transparent" : "rgba(255,255,255,.08)", boxShadow: clear ? "0 1px 4px rgba(0,0,0,.5)" : "none", textShadow: "none" }}>{icon}</span>
  );
}

export default function Scoreboard({ g0, g1, clock, labels }: { g0: number; g1: number; clock: string; labels: Labels }) {
  const late = clock.startsWith("0:") && clock < "0:11";
  switch (HUD_SKIN) {
    case "tv": {
      const cell: CSSProperties = { padding: "3px 7px", display: "flex", alignItems: "center" };
      return (
        <div style={{ ...bar, alignItems: "stretch", borderRadius: 5, overflow: "hidden", background: "rgba(8,18,32,.7)", border: "1px solid rgba(255,255,255,.15)",
          fontSize: 10, fontWeight: 600, letterSpacing: ".05em", textTransform: "uppercase" }}>
          <span style={{ ...cell, borderLeft: `3px solid ${HOME.shirt}` }}>{labels.home}</span>
          <span style={{ ...cell, background: "#fff", color: "#0b1a2c", fontSize: 12, fontWeight: 800, letterSpacing: 0 }}>{g0}:{g1}</span>
          <span style={{ ...cell, borderRight: `3px solid ${AWAY.shirt}` }}>{labels.away}</span>
          <span style={{ ...cell, background: late ? "#d6283a" : "rgba(255,255,255,.1)", letterSpacing: 0 }}>{clock}</span>
        </div>
      );
    }
    case "brand":
      // The app's look: a dark night card, the floodlight line under it, the score in Benzin.
      return (
        <div style={{ ...bar, gap: 8, padding: "3px 10px 4px", borderRadius: 10, background: "rgba(11,11,20,.72)", border: "1px solid rgba(255,255,255,.08)",
          color: "#fff", fontFamily: BRAND_FONT, fontSize: 11, fontWeight: 700, overflow: "hidden" }}>
          <span>{labels.homeIcon} {labels.home}</span>
          <span style={{ fontFamily: BRAND_DISPLAY, fontSize: 13, fontWeight: 800, backgroundImage: FLOODLIGHT, WebkitBackgroundClip: "text", color: "transparent" }}>{g0}:{g1}</span>
          <span>{labels.away} {labels.awayIcon}</span>
          <span style={{ color: late ? "#ef4444" : "#8fe3b8", fontSize: 10 }}>{clock}</span>
          <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2, backgroundImage: FLOODLIGHT }} />
        </div>
      );
    case "emblem":
    case "orb":
      // The app's look with crests: each side's badge (its icon in a ring of its shirt colour) instead
      // of its name, the score between them in Benzin under the floodlight line.
      return (
        <div style={{ ...bar, gap: 7, padding: "2px 8px 3px", borderRadius: 12, background: "rgba(11,11,20,.55)", border: "1px solid rgba(255,255,255,.08)",
          color: "#fff", fontFamily: BRAND_FONT, fontSize: 11, fontWeight: 700, overflow: "hidden" }}>
          <Crest icon={labels.homeIcon} colour={HOME.shirt} />
          <span style={{ fontFamily: BRAND_DISPLAY, fontSize: 14, fontWeight: 800, backgroundImage: FLOODLIGHT, WebkitBackgroundClip: "text", color: "transparent" }}>{g0}:{g1}</span>
          <Crest icon={labels.awayIcon} colour={AWAY.shirt} />
          <span style={{ color: late ? "#ef4444" : "#8fe3b8", fontSize: 10, minWidth: 26, textAlign: "right" }}>{clock}</span>
          <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2, backgroundImage: FLOODLIGHT }} />
        </div>
      );
    case "ghost":
      // Nothing but crests and figures floating over the pitch, a soft shadow to read them.
      return (
        <div style={{ ...bar, gap: 8, color: "#fff", fontSize: 13, fontWeight: 800, textShadow: "0 1px 4px rgba(0,0,0,.9)" }}>
          <Crest icon={labels.homeIcon} colour={HOME.shirt} clear />
          <span style={{ fontSize: 16 }}>{g0} : {g1}</span>
          <Crest icon={labels.awayIcon} colour={AWAY.shirt} clear />
          <span style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, border: "1.5px solid rgba(255,255,255,.75)", background: late ? "rgba(214,40,58,.75)" : "transparent" }}>{clock}</span>
        </div>
      );
    default: {
      const ink = "#2b1a00";
      const block: CSSProperties = { padding: "2px 8px", border: `2px solid ${ink}`, boxShadow: `0 3px 0 ${ink}` };
      return (
        <div style={{ ...bar, transform: "translateX(-50%) rotate(-1deg)", fontFamily: TOON_FONT, fontWeight: 800, fontSize: 11 }}>
          <span style={{ ...block, background: HOME.shirt, color: "#5a3a00", borderRight: 0, borderRadius: "10px 0 0 10px" }}>{labels.home}</span>
          <span style={{ ...block, background: "#1d2b4f", color: "#fff", fontSize: 13, padding: "1px 8px" }}>{g0}:{g1}</span>
          <span style={{ ...block, background: AWAY.shirt, color: "#4a0e26", borderLeft: 0, borderRadius: "0 10px 10px 0" }}>{labels.away}</span>
          <span style={{ ...block, marginLeft: 5, borderRadius: 8, padding: "2px 6px", background: late ? "#ff5d6c" : "#fff", color: late ? "#fff" : "#1d2b4f" }}>{clock}</span>
        </div>
      );
    }
  }
}
