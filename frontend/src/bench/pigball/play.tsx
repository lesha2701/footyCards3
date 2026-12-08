/** «Хрюкбол» by itself, for the local stand: no login, the game object on `window.__g`. */
import { createRoot } from "react-dom/client";

import PigballGame from "@/components/pigball/PigballGame";
import { ARENAS, type Arena } from "@/components/pigball/stadium";

const q = new URLSearchParams(location.search);
const demo = q.has("demo");
// The match with the controls on screen, the computer playing our side (a touch takes over).
const auto = q.has("auto");
// Always on its side here: the stand is watched in a narrow pane.
const flat = !q.has("turn");
// ?arena=mountains — that ground instead of the one picked last.
const arena = ARENAS.find((a) => a.id === q.get("arena"))?.id as Arena | undefined;
// ?breed=people — footballers instead of the piglets (else the one picked last).
const asked = q.get("breed");
const breed = asked === "people" || asked === "wolves" || asked === "sharks" || asked === "bees" || asked === "girls" || asked === "penaldo" || asked === "blondes" || asked === "paras" || asked === "pigs" ? asked : undefined;
// `?shop`: the paid players locked, as for a new player.
const shop = q.has("shop");
// `?relay=8010&duel=h3` hosts, `?relay=8010&join=g3` joins: tickets seeded into a test relay on that port.
const relay = q.get("relay");
if (relay) (window as unknown as { __pigballApi?: string }).__pigballApi = `http://127.0.0.1:${relay}/api/v1`;
const seat = (t: string) => ({ code: `TEST${t.slice(1).padStart(2, "0")}`, ticket: t, side: (t[0] === "g" ? 1 : 0) as 0 | 1 });
const duel = relay ? {
  name: q.has("join") ? "Петя" : "Вася",
  create: async () => seat(q.get("duel") ?? "h0"),
  join: async () => ({ ...seat(q.get("join") ?? "g0"), host_name: "Вася" }),
  linkOf: (code: string) => `https://t.me/bot?startapp=pigball_${code}`,
  share: (link: string) => console.log("share", link),
  joinCode: q.get("join") ?? undefined,
} : undefined;
createRoot(document.getElementById("root")!).render(<PigballGame arena={arena} breed={breed} demo={demo} auto={auto} flat={flat} lockedBreeds={shop ? { wolves: 9, girls: 99, penaldo: 199, blondes: 49, paras: 99 } : undefined} onBuyBreed={(b) => alert(`Покупка: ${b}`)} onExit={() => location.reload()} duel={duel} onGame={(g) => { (window as unknown as { __g: unknown }).__g = g; }} />);
