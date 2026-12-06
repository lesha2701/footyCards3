/** Dev only: «Аркада 4 на 4» on its own page (`/arcade-lab.html`), without the
 * app around it — no Telegram, no backend, no login. Not part of the build. */
import { createRoot } from "react-dom/client";

import ArcadeGame from "@/components/arcade/ArcadeGame";
import "@/index.css";

/** `?demo`: the AI plays both sides, nobody touches anything. */
const demo = new URLSearchParams(window.location.search).has("demo");

// The running match on `window.__arcade`, for driving it from a console.
const expose = (g: unknown) => { (window as unknown as { __arcade: unknown }).__arcade = g; };

createRoot(document.getElementById("root")!).render(<ArcadeGame onExit={() => window.location.reload()} onGame={expose} demo={demo} />);
