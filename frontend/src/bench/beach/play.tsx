/** «Пляжный футбол» by itself, for the local stand: no login, the game object on `window.__g`. */
import { createRoot } from "react-dom/client";

import BeachGame from "@/components/beach/BeachGame";
import { callSet } from "@/lib/beach/sim";
import type { MatchState } from "@/lib/beach/core";

const q = new URLSearchParams(location.search);
// `?mute`: not a sound out of the stand (the Web Audio graph never reaches the speakers, no <audio> plays).
if (q.has("mute")) {
  localStorage.setItem("pigball.music", "off");
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) { return a[0] instanceof AudioDestinationNode ? a[0] : connect.apply(this, a); } as typeof AudioNode.prototype.connect;
  HTMLMediaElement.prototype.play = () => Promise.resolve();
}
// `?demo`: AI against AI; `?auto`: the controls on screen, the computer playing our side (a touch takes over).
const demo = q.has("demo");
const auto = q.has("auto");
// Always on its side here: the stand is watched in a narrow pane.
const flat = !q.has("turn");
createRoot(document.getElementById("root")!).render(
  <BeachGame demo={demo} auto={auto} flat={flat} onExit={() => location.reload()}
    rewards={{ text: "Награда за матч до конца: 30 монет", buy: "+1 матч за 25 ⭐", onBuy: () => alert("Купить матч"), busy: false }}
    onGame={(g) => { (window as unknown as { __g: unknown }).__g = g; }} />,
);
// Keys: P — our penalty, F — our free kick, O — their penalty, G — their free kick.
addEventListener("keydown", (e) => {
  const g = (window as unknown as { __g?: { s: MatchState } }).__g;
  if (!g) return;
  const k = e.key.toLowerCase();
  if (k === "p") callSet(g.s, "penalty", 0);
  if (k === "f") callSet(g.s, "free", 0);
  if (k === "o") callSet(g.s, "penalty", 1);
  if (k === "g") callSet(g.s, "free", 1);
});
