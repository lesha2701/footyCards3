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
createRoot(document.getElementById("root")!).render(<PigballGame arena={arena} demo={demo} auto={auto} flat={flat} onExit={() => location.reload()} onGame={(g) => { (window as unknown as { __g: unknown }).__g = g; }} />);
