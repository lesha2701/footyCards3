/** Dev only: «Мульт-аркада» on its own page (`/arcade-toon.html`), without the
 * app around it — no Telegram, no backend, no login. Not part of the build. */
import { createRoot } from "react-dom/client";

import ToonArcade from "@/components/arcadeToon/ToonArcade";
import "@/index.css";

/** `?demo`: the AI plays both sides, nobody touches anything. */
const demo = new URLSearchParams(window.location.search).has("demo");

// The running match on `window.__arcade`, for driving it from a console.
const expose = (g: unknown) => { (window as unknown as { __arcade: unknown }).__arcade = g; };

createRoot(document.getElementById("root")!).render(<ToonArcade onExit={() => window.location.reload()} onGame={expose} demo={demo} />);
