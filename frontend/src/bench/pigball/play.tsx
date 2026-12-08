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
createRoot(document.getElementById("root")!).render(<PigballGame arena={arena} breed={breed} demo={demo} auto={auto} flat={flat} lockedBreeds={shop ? { wolves: 9, girls: 99, penaldo: 199, blondes: 49, paras: 99 } : undefined} onBuyBreed={(b) => alert(`Покупка: ${b}`)} onExit={() => location.reload()} onGame={(g) => { (window as unknown as { __g: unknown }).__g = g; }} />);
