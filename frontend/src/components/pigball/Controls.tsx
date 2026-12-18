/** The thumbs of «Хрюкбол»: a floating stick on the left half (pushed to its
 * rim: a sprint), buttons on the right.
 * - With the ball (or ours on its way): «Удар» (held: harder; pressed as the ball comes: first
 *   time — a volley, a header), «Пас» (held: a cross / a lob), «Навес», «Финт», «Супер» (when charged).
 * - Without it: «Отбор» (from further: a slide), «Сменить» (the man nearest the ball),
 *   «Прессинг» (held: our man runs at the ball by himself and pokes at it), «👊» and «🍅»
 *   (a few a match), «❄️» snowballs in the snow.
 * - Our keeper with it in his hands: a tap on a team-mate throws it to him;
 *   «Бросок» to the man the stick points at (or ours), «Выбить» long. */
import { useEffect, useMemo, useRef, type CSSProperties, type PointerEvent } from "react";

import { STICK_SPRINT, Stick } from "@/lib/oneOnOne/gesture";
import { haptic } from "@/lib/telegram";

import { CHARGE_FULL_MS, LOFT_MS, type Hud, type MatchGame } from "./game";
import { BRAND_FONT, FLOODLIGHT, HUD_SKIN, SLOT_TINT, TOON_FONT } from "./hudSkin";

/** Maps a touch to the landscape box, whichever way the screen really is. */
export type ToBox = (x: number, y: number) => { x: number; y: number };

const DEAD = 0.18;
const BIG = 64;
const SMALL = 46;
const LIME = "#c6e63a";
/** Holding «Удар» this long (ms) is the hardest shot. */
const CHARGE_MS = CHARGE_FULL_MS;

type Slot = "big" | "small" | "trick" | "super" | "cross" | "punch" | "tomato" | "snowball" | "boot" | "fart";
const SIDE_SLOT = { right: 18 + BIG + 14, bottom: 18 + SMALL + 14, size: SMALL };
const FAR_SLOT = { right: 18 + BIG + 10 + SMALL + 10, bottom: 18, size: SMALL };
const PLACE: Record<Slot, { right: number; bottom: number; size: number }> = {
  big: { right: 18, bottom: 24, size: BIG },
  small: { right: 18 + BIG + 10, bottom: 18, size: SMALL },
  trick: { right: 27, bottom: 24 + BIG + 12, size: SMALL },
  super: SIDE_SLOT,
  cross: FAR_SLOT,
  // Without the ball the super's and the cross's places are free.
  punch: SIDE_SLOT,
  tomato: FAR_SLOT,
  // Snowballs (the snow arena): beside the tomato.
  snowball: { right: 18 + BIG + 10 + (SMALL + 10) * 2, bottom: 18, size: SMALL },
  // «Удар с ноги», bought: beside the punch.
  boot: { right: 18 + BIG + 10 + SMALL + 14, bottom: 18 + SMALL + 14, size: SMALL },
  // «Пук»: the hippo's super-to-be, no button of its own for now (too many buttons).
  fart: { right: 27, bottom: 24 + BIG + 12 + SMALL + 10, size: SMALL },
};

const face = (bg: string, dim = false): CSSProperties => ({
  position: "absolute", borderRadius: "50%", border: "2px solid rgba(255,255,255,.35)", background: bg, opacity: dim ? 0.55 : 1,
  color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", whiteSpace: "pre-line", fontSize: 10.5, fontWeight: 800, textAlign: "center", lineHeight: 1.1,
  boxShadow: "0 2px 10px rgba(0,0,0,.45)", textShadow: "0 1px 2px rgba(0,0,0,.9)", pointerEvents: "none",
});
/** A button in the chosen look (`?ui=` on the dev stand, `hudSkin.ts`). Every one see-through, so
 * the play shows under the thumbs; the colour fills `backgroundColor` (the super's charge draws over
 * it as a `backgroundImage`). */
const skinFace = (tint: string, dim = false): CSSProperties => {
  const t = SLOT_TINT[tint] ?? SLOT_TINT.small;
  const base: CSSProperties = {
    position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", whiteSpace: "pre-line", textAlign: "center",
    lineHeight: 1.05, pointerEvents: "none", opacity: dim ? 0.5 : 1, borderRadius: "50%",
  };
  switch (HUD_SKIN) {
    // «Телетрансляция»: dark glass ringed in its colour.
    case "tv": return { ...base, border: `2px solid ${t.fill}`, backgroundColor: "rgba(8,18,32,.45)", color: "#fff",
      fontSize: 10, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", boxShadow: "0 2px 8px rgba(0,0,0,.25)" };
    // «VICTOR FC»: the app's own look — night-dark discs, the floodlight rim (cyan → green → lime), Manrope.
    case "brand": return { ...base, border: "2px solid transparent", color: "#fff", fontFamily: BRAND_FONT, fontSize: 10.5, fontWeight: 800,
      backgroundColor: "transparent", backgroundImage: `linear-gradient(rgba(11,11,20,.55), rgba(11,11,20,.55)), ${tint === "big" ? FLOODLIGHT : `linear-gradient(${t.fill}, ${t.fill})`}`,
      backgroundOrigin: "border-box", backgroundClip: "padding-box, border-box", boxShadow: tint === "big" ? "0 0 12px rgba(62,209,126,.45)" : "0 2px 8px rgba(0,0,0,.3)" };
    // «VICTOR FC · эмблемы»: the app's look gone see-through — a faint night tint, a thin
    // floodlight rim, the label in Manrope.
    case "emblem": return { ...base, border: "1.5px solid transparent", color: "#fff", fontFamily: BRAND_FONT, fontSize: 10.5, fontWeight: 800,
      backgroundColor: "transparent", backgroundImage: `linear-gradient(rgba(11,11,20,.22), rgba(11,11,20,.22)), ${tint === "big" ? FLOODLIGHT : `linear-gradient(${t.fill}cc, ${t.fill}cc)`}`,
      backgroundOrigin: "border-box", backgroundClip: "padding-box, border-box", textShadow: "0 1px 3px rgba(0,0,0,.85)" };
    // «Призрак»: no fill at all — a white ring, a short coloured arc of the button's colour
    // underneath, the word in white with a shadow; the pitch shows straight through.
    case "ghost": return { ...base, border: "2px solid rgba(255,255,255,.75)", backgroundColor: "rgba(255,255,255,.06)", color: "#fff",
      fontSize: 10.5, fontWeight: 800, letterSpacing: ".03em", textShadow: "0 1px 3px rgba(0,0,0,.9)",
      boxShadow: `inset 0 -4px 0 ${t.fill}b3, 0 0 6px rgba(0,0,0,.25)` };
    // «Объём»: half-3D beads — the colour see-through, deeper towards the edge, a shade underneath
    // inside, a see-through rim, a shadow on the pitch (no white glare).
    case "orb": return { ...base, border: "2px solid rgba(255,255,255,.3)", color: "#fff", fontSize: 10.5, fontWeight: 800,
      textShadow: "0 1px 3px rgba(0,0,0,.85)", backgroundColor: "transparent",
      backgroundImage: `radial-gradient(circle at 50% 35%, ${t.fill}59 0, ${t.fill}73 60%, ${t.fill}8c 100%)`,
      boxShadow: "inset 0 -6px 10px rgba(0,0,0,.3), 0 5px 12px rgba(0,0,0,.3)" };
    // «Мультик»: chunky outlined buttons on their own shadow, the colour see-through.
    default: return { ...base, border: `3px solid ${t.edge}`, backgroundColor: t.fill + "a6", color: t.ink ?? "#fff",
      fontFamily: TOON_FONT, fontSize: 12, fontWeight: 800, boxShadow: `0 4px 0 ${t.edge}`, textShadow: t.ink ? "none" : `0 1px 0 ${t.edge}` };
  }
};
const DARK = "rgba(0,0,0,.55)";
const PINK = "rgba(255,92,138,.85)";

export default function Controls({ game, hud, w, h, toBox }: { game: MatchGame; hud: Hud; w: number; h: number; toBox: ToBox }) {
  const stick = useMemo(() => new Stick(w, h), []); // eslint-disable-line react-hooks/exhaustive-deps -- resized below
  useEffect(() => { stick.resize(w, h); }, [stick, w, h]);
  const fingers = useRef(new Map<number, "stick" | "tap" | Slot>());
  const held = useRef<{ slot: Slot; at: number } | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const now = useRef(hud);
  now.current = hud;
  const keeper = hud.keeper;
  const attack = hud.attack && !keeper;
  const ready = hud.power >= 1;

  const defence = !attack && !keeper;
  // The ninja's chain or the hippo's «Пук», ready, without the ball: in the punch's place.
  const chainD = defence && !!(hud.chain || hud.gas) && ready;
  const shown = (k: Slot) => k === "big" || k === "small" || (!keeper && k === "trick") || ((attack || chainD) && k === "super") || (attack && k === "cross")
    || (defence && ((k === "punch" && !chainD) || k === "tomato" || (k === "boot" && hud.boots > 0) || (k === "snowball" && hud.snowballs > 0)));
  const slotAt = (x: number, y: number): Slot | null => {
    for (const k of Object.keys(PLACE) as Slot[]) {
      if (!shown(k)) continue;
      const p = PLACE[k];
      const cx = w - p.right - p.size / 2, cy = h - p.bottom - p.size / 2;
      if (Math.hypot(x - cx, y - cy) < p.size * 0.7) return k;
    }
    return null;
  };

  const syncStick = () => {
    const st = stick.read();
    const r = stick.radius;
    const dx = st.knob.x - st.anchor.x, dy = st.knob.y - st.anchor.y;
    const k = Math.sqrt(dx * dx + dy * dy) / r;
    const on = stick.down && k >= DEAD;
    game.stick.x = on ? Math.max(-1, Math.min(1, dx / r)) : 0;
    game.stick.y = on ? Math.max(-1, Math.min(1, -dy / r)) : 0;
    game.sprint = on && k >= STICK_SPRINT;
    if (anchor.current) {
      anchor.current.style.opacity = stick.down ? "1" : "0";
      anchor.current.style.width = anchor.current.style.height = `${r * 2}px`;
      anchor.current.style.transform = `translate(${st.anchor.x - r}px, ${st.anchor.y - r}px)`;
      anchor.current.style.borderColor = game.sprint ? LIME : "rgba(255,255,255,.85)";
    }
    if (knob.current) {
      knob.current.style.opacity = stick.down ? "1" : "0";
      knob.current.style.transform = `translate(${st.knob.x - 20}px, ${st.knob.y - 20}px)`;
    }
  };

  const raf = useRef(0);
  const drawCharge = () => {
    const p = held.current;
    const k = p ? Math.min(1, (performance.now() - p.at) / (p.slot === "big" ? CHARGE_MS : LOFT_MS)) : 0;
    if (bar.current) {
      bar.current.style.transform = `scaleX(${k})`;
      bar.current.style.background = p?.slot === "small" ? "#7fd3f0" : "#ffd23f";
    }
    if (p) raf.current = requestAnimationFrame(drawCharge);
  };
  // Unmounted with a button held (the final whistle under the thumb): the charge loop stops too.
  useEffect(() => () => { held.current = null; cancelAnimationFrame(raf.current); }, []);

  const fire = (slot: Slot, heldMs: number) => {
    // The game's own state now, not the HUD's (up to a tenth of a second old): won the ball → a shot, not a tackle.
    const mode = game.mode();
    const a = mode === "attack";
    haptic("light");
    if (mode === "keeper") game.act(slot === "big" ? { k: "shot", power: Math.min(1, heldMs / CHARGE_MS) } : { k: "pass" });
    else if (slot === "big") game.act(a ? { k: "shot", power: Math.min(1, heldMs / CHARGE_MS) } : { k: "tackle" });
    else if (slot === "small") game.act(a ? { k: "pass", loft: heldMs > LOFT_MS } : { k: "switch" });
    else if (slot === "trick") { if (a) game.act({ k: "feint" }); else game.chase = true; }
    else if (slot === "super" && now.current.power >= 1) { haptic("heavy"); game.act({ k: "super" }); }
    else if (slot === "cross") game.act({ k: "pass", loft: true });
    else if (slot === "punch" && now.current.fists > 0) game.act({ k: "punch" });
    else if (slot === "tomato" && now.current.ammo > 0) game.act({ k: "tomato" });
    else if (slot === "fart" && now.current.farts > 0) game.act({ k: "fart" });
    else if (slot === "snowball" && now.current.snowballs > 0) game.act({ k: "snowball" });
    else if (slot === "boot" && now.current.boots > 0) { haptic("medium"); game.act({ k: "boot" }); }
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    // Playing by itself: a touch hands the match back.
    if (game.auto) game.auto = false;
    const p = toBox(e.clientX, e.clientY);
    // A pointer the browser no longer counts as down throws here: the touch still counts.
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
    const slot = slotAt(p.x, p.y);
    if (slot) {
      fingers.current.set(e.pointerId, slot);
      // The shot and the pass go when let go (held: harder / lofted); the rest at once.
      const a = now.current.attack && !now.current.keeper;
      // Our keeper's «Выбить» charges too: held longer, kicked further.
      if ((a && (slot === "big" || slot === "small")) || (now.current.keeper && slot === "big")) { held.current = { slot, at: performance.now() }; requestAnimationFrame(drawCharge); }
      else fire(slot, 0);
      return;
    }
    // Our keeper's ball: a tap on a team-mate throws it to him.
    if (now.current.keeper && game.tapAt(p.x, p.y)) { haptic("light"); fingers.current.set(e.pointerId, "tap"); return; }
    if (p.x < w * 0.55 && !stick.down) {
      fingers.current.set(e.pointerId, "stick");
      stick.start(p);
      syncStick();
    }
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (fingers.current.get(e.pointerId) !== "stick") return;
    stick.move(toBox(e.clientX, e.clientY));
    syncStick();
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const role = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    if (role === "stick") { stick.end(); syncStick(); return; }
    if (role === "trick") game.chase = false;
    if ((role === "big" || role === "small") && held.current?.slot === role) {
      const ms = performance.now() - held.current.at;
      held.current = null;
      fire(role, ms);
    }
  };

  // The button the computer just pressed for us (playing by itself): lit up a moment.
  const lit = (slot: Slot): CSSProperties => (hud.flash === slot ? { transform: "scale(1.18)", borderColor: "#fff", boxShadow: "0 0 14px 4px rgba(255,255,255,.75)", transition: "transform .08s" } : { transition: "transform .2s" });
  const btn = (slot: Slot, label: string, bg = DARK, dim = false, tint: string = slot) => {
    const p = PLACE[slot];
    const look = HUD_SKIN === "classic" ? face(bg, dim) : skinFace(tint, dim);
    return <div style={{ ...look, right: p.right, bottom: p.bottom, width: p.size, height: p.size, ...lit(slot) }}>{label}</div>;
  };

  return (
    <div style={{ position: "absolute", inset: 0, touchAction: "none" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={anchor} style={{ position: "absolute", left: 0, top: 0, borderRadius: "50%", border: "2px solid rgba(255,255,255,.85)", opacity: 0, pointerEvents: "none" }} />
      <div ref={knob} style={{ position: "absolute", left: 0, top: 0, width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,.85)", opacity: 0, pointerEvents: "none" }} />
      {btn("big", keeper ? "Выбить" : attack ? "Удар" : "Отбор", PINK)}
      {btn("small", keeper ? "Бросок" : attack ? "Пас" : "Сменить")}
      {!keeper && btn("trick", attack ? "Финт" : "Прес-\nсинг", attack ? DARK : "rgba(30,110,220,.8)", false, attack ? "trick" : "press")}
      {attack && btn("cross", "Навес", "rgba(40,150,190,.8)")}
      {defence && !chainD && btn("punch", `${hud.bat ? "🏏" : "👊"}\n${hud.fists}`, "rgba(150,60,30,.85)", hud.fists === 0)}
      {defence && btn("tomato", `🍅\n${hud.ammo}`, "rgba(190,30,30,.8)", hud.ammo === 0)}
      {defence && hud.snowballs > 0 && btn("snowball", `❄️
${hud.snowballs}`, "rgba(70,140,210,.85)")}
      {defence && hud.boots > 0 && btn("boot", `🦵\n${hud.boots}`, "rgba(122,60,255,.85)")}
      {(attack || chainD) && (
        <div style={HUD_SKIN === "classic" ? { ...face(ready ? "linear-gradient(135deg, #ff9f1c, #ff3d3d)" : DARK, !ready), right: PLACE.super.right, bottom: PLACE.super.bottom, width: SMALL, height: SMALL,
          boxShadow: ready ? "0 0 16px 4px rgba(255,120,30,.8)" : face(DARK).boxShadow,
          backgroundImage: ready ? undefined : `conic-gradient(rgba(255,159,28,.85) ${hud.power * 360}deg, rgba(0,0,0,.55) 0deg)`, ...lit("super") }
          : { ...skinFace("super", !ready), right: PLACE.super.right, bottom: PLACE.super.bottom, width: SMALL, height: SMALL,
            ...(ready ? { backgroundColor: "rgba(255,210,63,.85)", backgroundImage: "none", color: "#3a2a00", opacity: 1 }
              : { backgroundImage: `conic-gradient(rgba(255,210,63,.55) ${hud.power * 360}deg, transparent 0deg)`, opacity: 1 }),
            ...lit("super") }}>
          {ready ? (hud.chain ? "ЦЕПЬ" : hud.gas ? "ПУК" : "СУПЕР") : `${Math.floor(hud.power * 100)}%`}
        </div>
      )}
      {game.auto && (
        <div style={{ position: "absolute", left: 48, top: 8, padding: "4px 10px", borderRadius: 8, background: "rgba(10,30,50,.6)", fontSize: 11, fontWeight: 700, pointerEvents: "none" }}>
          🤖 Играет компьютер · коснись экрана — играешь ты
        </div>
      )}
      {keeper && !game.auto && (
        <div style={{ position: "absolute", left: "50%", top: 44, transform: "translateX(-50%)", padding: "5px 12px", borderRadius: 10, background: "rgba(10,30,50,.7)", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", pointerEvents: "none" }}>
          Нажми на игрока — вратарь бросит ему
        </div>
      )}
      <div style={{ position: "absolute", right: PLACE.big.right, bottom: PLACE.big.bottom - 10, width: BIG, height: 5, borderRadius: 3, background: "rgba(0,0,0,.4)", overflow: "hidden", pointerEvents: "none" }}>
        <div ref={bar} style={{ width: "100%", height: "100%", background: "#ffd23f", transformOrigin: "0 50%", transform: "scaleX(0)" }} />
      </div>
    </div>
  );
}
