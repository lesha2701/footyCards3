/** «Хрюкбол» by itself, for the local stand: no login, the game object on `window.__g`. */
import { createRoot } from "react-dom/client";

import PigballGame from "@/components/pigball/PigballGame";
import { ARENAS, type Arena } from "@/components/pigball/stadium";

const q = new URLSearchParams(location.search);
// `?mute`: not a sound out of the stand (the Web Audio graph never reaches the speakers, no <audio> plays).
if (q.has("mute")) {
  localStorage.setItem("pigball.music", "off");
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) { return a[0] instanceof AudioDestinationNode ? a[0] : connect.apply(this, a); } as typeof AudioNode.prototype.connect;
  HTMLMediaElement.prototype.play = () => Promise.resolve();
}
const demo = q.has("demo");
// The match with the controls on screen, the computer playing our side (a touch takes over).
const auto = q.has("auto");
// Always on its side here: the stand is watched in a narrow pane.
const flat = !q.has("turn");
// ?arena=mountains — that ground instead of the one picked last.
const arena = ARENAS.find((a) => a.id === q.get("arena"))?.id as Arena | undefined;
// ?breed=people — footballers instead of the piglets (else the one picked last).
const asked = q.get("breed");
const breed = asked === "people" || asked === "wolves" || asked === "sharks" || asked === "bees" || asked === "girls" || asked === "penaldo" || asked === "blondes" || asked === "paras" || asked === "bears" || asked === "ninjas" || asked === "hippos" || asked === "pigs" ? asked : undefined;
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
// `?progress`: the league, the tasks, today's trial, «Вся банда» and the hats, made up.
const SUPERS = ["Таран", "Сухой лист", "Зигзаг", "Торпеда", "Жало", "Банан", "Ножницы", "Молния", "Десант", "Холодильник", "Цепь", "Пук"];
const CODES = ["pigs", "people", "wolves", "sharks", "bees", "girls", "penaldo", "blondes", "paras", "bears", "ninjas", "hippos"];
const progress = q.has("progress") ? {
  league: { stage: 3, size: 7, cups: 1, cupCoins: 300, cupPaid: false },
  tasks: CODES.map((breed, k) => ({ breed, super: SUPERS[k], goals: [4, 1, 0, 2, 0, 7, 12, 0, 3, 1, 0, 2][k], target: [3, 3, 3, 3, 3, 10, 25, 3, 3, 3, 3, 3][k], tier: k === 5 ? 2 : k === 6 ? 3 : 1, tiers: 3, done: false, claimable: k === 0 || k === 8, reward: 50 })),
  feats: { bicycle: 3, fish: 1, rainbow: 5, heel: 2, barge: 4 },
  onClaim: (b: string) => alert(`Забрать: ${b}`), claiming: false,
  trial: "penaldo" as const,
  gang: { stars: 319, onBuy: () => alert("Вся банда") },
  hats: { owned: q.has("hats"), stars: 49, onBuy: () => alert("Колпаки") },
  // The weekly league: Серебро, a group of 12, last week's result waiting.
  weekly: {
    league: {
      tier: 1, tiers: ["Бронза", "Серебро", "Золото", "Платина", "Алмаз"], week: "2026-W50",
      ends_at: new Date(Date.now() + 2 * 86_400_000 + 5 * 3_600_000).toISOString(), points_per_match: 10, group_size: 20,
      prizes: [225, 135, 67],
      table: ["Хрюндель", "Вася Пятачок", "Хрюша", "Кабанчик_07", "Lena", "Миша Ш.", "Борис", "Pork King", "Светка", "Аня", "Дед Хряк", "Новичок"].map((name, i) => ({
        place: i + 1, name, points: [180, 150, 140, 120, 110, 90, 80, 60, 50, 30, 20, 10][i], matches: [18, 15, 14, 12, 11, 9, 8, 6, 5, 3, 2, 1][i],
        me: name === "Хрюша", zone: (i < 2 ? "up" : i >= 10 ? "down" : "") as "up" | "down" | "",
      })),
      result: q.has("result") ? { week: "2026-W49", tier: 0, place: 1, move: 1, prize: 150, points: 210 } : null,
    },
    onClaim: () => alert("Забрать приз лиги"), claiming: false,
  },
} : undefined;
createRoot(document.getElementById("root")!).render(<PigballGame arena={arena} breed={breed} demo={demo} auto={auto} flat={flat} lockedBreeds={shop ? { wolves: 9, girls: 99, penaldo: 199, blondes: 49, paras: 99, bears: 149, ninjas: 149, hippos: 149 } : undefined} onBuyBreed={(b) => alert(`Покупка: ${b}`)} onExit={() => location.reload()} duel={duel} progress={progress}
      kicks={progress ? { have: 2, perMatch: 3, buy: "+1 за 25 ⭐", onBuy: () => alert("Удар с ноги"), busy: false } : undefined}
      rewards={progress ? { text: "", buy: "+1 попытка за 25 ⭐", onBuy: () => undefined, busy: false } : undefined} onGame={(g) => { (window as unknown as { __g: unknown }).__g = g; }} />);
