/** The thumbs of «Пляжный футбол»: a floating stick on the left half (pushed to its
 * rim: a sprint), buttons on the right.
 * - With the ball: «Удар» (held: harder; pressed as the ball drops: a volley, over the head),
 *   «Пас» (held: lofted), «Навес», «Финт», «Подброс» (flick it up off the sand; again: a juggle).
 * - Without it: «Отбор» (from further: a slide), «Сменить», «Прессинг» (held).
 * - Our keeper with it in his hands: a tap on a team-mate throws it to him.
 * - A penalty / direct free kick close up: a swipe at the goal strikes it (ours) or dives (theirs). */
import { useEffect, useMemo, useRef, type CSSProperties, type PointerEvent } from "react";

import { STICK_SPRINT, Stick } from "@/lib/oneOnOne/gesture";
import { haptic } from "@/lib/telegram";

import { CHARGE_FULL_MS, LOFT_MS, type Hud, type MatchGame } from "./game";

/** Maps a touch to the landscape box, whichever way the screen really is. */
export type ToBox = (x: number, y: number) => { x: number; y: number };

const DEAD = 0.18;
const BIG = 64;
const SMALL = 46;
const LIME = "#c6e63a";
/** Holding «Удар» this long (ms) is the hardest shot. */
const CHARGE_MS = CHARGE_FULL_MS;

type Slot = "big" | "small" | "trick" | "lift" | "cross";
const PLACE: Record<Slot, { right: number; bottom: number; size: number }> = {
  big: { right: 18, bottom: 24, size: BIG },
  small: { right: 18 + BIG + 10, bottom: 18, size: SMALL },
  trick: { right: 27, bottom: 24 + BIG + 12, size: SMALL },
  // «Подброс»: the beach's own button, right beside the shot (lift, then strike in the air).
  lift: { right: 18 + BIG + 14, bottom: 18 + SMALL + 14, size: SMALL },
  cross: { right: 18 + BIG + 10 + SMALL + 10, bottom: 18, size: SMALL },
};

const face = (bg: string, dim = false): CSSProperties => ({
  position: "absolute", borderRadius: "50%", border: "2px solid rgba(255,255,255,.35)", background: bg, opacity: dim ? 0.55 : 1,
  color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", whiteSpace: "pre-line", fontSize: 10.5, fontWeight: 800, textAlign: "center", lineHeight: 1.1,
  boxShadow: "0 2px 10px rgba(0,0,0,.45)", textShadow: "0 1px 2px rgba(0,0,0,.9)", pointerEvents: "none",
});
const DARK = "rgba(0,0,0,.55)";
const CORAL = "rgba(255,96,64,.88)";

export default function Controls({ game, hud, w, h, toBox }: { game: MatchGame; hud: Hud; w: number; h: number; toBox: ToBox }) {
  const stick = useMemo(() => new Stick(w, h), []); // eslint-disable-line react-hooks/exhaustive-deps -- resized below
  useEffect(() => { stick.resize(w, h); }, [stick, w, h]);
  const fingers = useRef(new Map<number, "stick" | "tap" | Slot>());
  const swipe = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const trail = useRef<HTMLDivElement>(null);
  const held = useRef<{ slot: Slot; at: number } | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const now = useRef(hud);
  now.current = hud;
  const keeper = hud.keeper;
  const attack = hud.attack && !keeper;
  const shown = (k: Slot) => k === "big" || k === "small" || (!keeper && k === "trick") || ((attack || hud.lift) && !hud.direct && k === "lift") || (attack && !hud.set && k === "cross");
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

  const drawCharge = () => {
    const p = held.current;
    const k = p ? Math.min(1, (performance.now() - p.at) / (p.slot === "big" ? CHARGE_MS : LOFT_MS)) : 0;
    game.charge = p?.slot === "big" ? k : 0;
    if (bar.current) {
      bar.current.style.transform = `scaleX(${k})`;
      bar.current.style.background = p?.slot === "small" ? "#7fd3f0" : "#ffd23f";
    }
    if (p) requestAnimationFrame(drawCharge);
  };

  const fire = (slot: Slot, heldMs: number) => {
    game.charge = 0;
    const a = now.current.attack && !now.current.keeper;
    haptic("light");
    if (now.current.keeper) game.act(slot === "big" ? { k: "shot", power: 1 } : { k: "pass" });
    else if (slot === "big") game.act(a ? { k: "shot", power: Math.min(1, heldMs / CHARGE_MS) } : { k: "tackle" });
    else if (slot === "small") game.act(a ? { k: "pass", loft: heldMs > LOFT_MS } : { k: "switch" });
    else if (slot === "trick") { if (a) game.act({ k: "feint" }); else game.chase = true; }
    else if (slot === "lift") game.act({ k: "lift" });
    else if (slot === "cross") game.act({ k: "pass", loft: true });
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    // Playing by itself: a touch hands the match back.
    if (game.auto) game.auto = false;
    const p = toBox(e.clientX, e.clientY);
    // A pointer the browser no longer counts as down throws here: the touch still counts.
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
    // The close-up: the whole screen is one swipe.
    if (now.current.close) { swipe.current = { id: e.pointerId, x: p.x, y: p.y, at: performance.now() }; drawTrail(p.x, p.y, p.x, p.y); return; }
    const slot = slotAt(p.x, p.y);
    if (slot) {
      fingers.current.set(e.pointerId, slot);
      // The shot and the pass go when let go (held: harder / lofted); the rest at once.
      const a = now.current.attack && !now.current.keeper;
      if (a && (slot === "big" || slot === "small")) { held.current = { slot, at: performance.now() }; requestAnimationFrame(drawCharge); }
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
  const drawTrail = (x0: number, y0: number, x1: number, y1: number) => {
    const t = trail.current;
    if (!t) return;
    const d = Math.hypot(x1 - x0, y1 - y0);
    t.style.opacity = d > 4 ? "1" : "0";
    t.style.width = `${d}px`;
    t.style.transform = `translate(${x0}px, ${y0 - 3}px) rotate(${Math.atan2(y1 - y0, x1 - x0)}rad)`;
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const sw = swipe.current;
    if (sw && sw.id === e.pointerId) { const p = toBox(e.clientX, e.clientY); drawTrail(sw.x, sw.y, p.x, p.y); return; }
    if (fingers.current.get(e.pointerId) !== "stick") return;
    stick.move(toBox(e.clientX, e.clientY));
    syncStick();
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const sw = swipe.current;
    if (sw && sw.id === e.pointerId) {
      swipe.current = null;
      drawTrail(0, 0, 0, 0);
      const p = toBox(e.clientX, e.clientY);
      if (game.swipe(sw.x, sw.y, p.x, p.y, performance.now() - sw.at)) haptic("medium");
      return;
    }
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
  const btn = (slot: Slot, label: string, bg = DARK, dim = false) => {
    const p = PLACE[slot];
    return <div style={{ ...face(bg, dim), right: p.right, bottom: p.bottom, width: p.size, height: p.size, ...lit(slot) }}>{label}</div>;
  };

  return (
    <div style={{ position: "absolute", inset: 0, touchAction: "none" }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={anchor} style={{ position: "absolute", left: 0, top: 0, borderRadius: "50%", border: "2px solid rgba(255,255,255,.85)", opacity: 0, pointerEvents: "none" }} />
      <div ref={knob} style={{ position: "absolute", left: 0, top: 0, width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,.85)", opacity: 0, pointerEvents: "none" }} />
      <div ref={trail} style={{ position: "absolute", left: 0, top: 0, height: 6, borderRadius: 3, background: "linear-gradient(90deg, rgba(255,255,255,.2), #ffd23f)", transformOrigin: "0 50%", opacity: 0, pointerEvents: "none" }} />
      {hud.close ? (
        <div style={{ position: "absolute", left: "50%", top: 44, transform: "translateX(-50%)", padding: "5px 12px", borderRadius: 10, background: "rgba(10,30,50,.7)", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", pointerEvents: "none" }}>
          {hud.close === "shoot" ? (hud.set ?? "Свайп в точку ворот — чем быстрее, тем сильнее") : "Бьют по нам: свайп — куда прыгнет вратарь"}
        </div>
      ) : <>
      {btn("big", keeper ? "Выбить" : attack ? "Удар" : "Отбор", CORAL)}
      {btn("small", keeper ? "Бросок" : attack ? "Пас" : "Сменить")}
      {!keeper && btn("trick", attack ? "Финт" : "Прес-\nсинг", attack ? DARK : "rgba(30,110,220,.8)")}
      {(attack || hud.lift) && !hud.direct && btn("lift", "Под-\nброс", "linear-gradient(135deg, #ffb33a, #ff6a2a)")}
      {attack && !hud.set && btn("cross", "Навес", "rgba(40,150,190,.8)")}
      {game.auto && (
        <div style={{ position: "absolute", left: 8, bottom: 8, padding: "4px 10px", borderRadius: 8, background: "rgba(10,30,50,.6)", fontSize: 11, fontWeight: 700, pointerEvents: "none" }}>
          🤖 Играет компьютер · коснись экрана — играешь ты
        </div>
      )}
      </>}
      {hud.set && !keeper && !game.auto && !hud.close && (
        <div style={{ position: "absolute", left: "50%", top: 44, transform: "translateX(-50%)", padding: "5px 12px", borderRadius: 10, background: "rgba(10,30,50,.7)", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", pointerEvents: "none" }}>
          {hud.set}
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
