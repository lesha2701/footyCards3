import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import CoachCareerPanel from "./CoachCareerPanel";
import CoachPanel from "./CoachPanel";
import { injuryCall } from "@/lib/managerInjury";

const hurt = { key: "npc:3", name: "Морозов", rounds_left: 2, cost: 75_000, decision: "rest" as const, pending: true, by: "Тренер", rush_cost: 50_000, can_rush: true };
const career = {
  enabled: true, licences: ["C", "B"], traits: [], can_start: false, talks: [],
  career: { id: 10, name: "Тренер", trait: "mentor", licence: "C", top_division: 9, seeking: false, stats: { rounds: 1, set: 1 }, orders: {} },
  club: {
    id: 2, name: "Северный Ветер", division: 9, rating: 74, xi: [], bench: [], formation: "4-3-3", next: null,
    plans: [], plan: null, formations: ["4-3-3"], styles: ["attacking"], orders: {}, in_career: false, injuries: [hurt],
  },
};
const setInjury = vi.fn(async (_k: string, _d: string) => career);
const coachMarket = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: i + 1, name: i === 0 ? "Игрок Вася" : `Тренер ${i}`, kind: i === 0 ? "user" : "npc", trait: "mentor", emoji: "🌱",
  stars: 3, title: "Отец команды", formation: "4-3-3", ask_wage: 100, club_name: null, blocked: null,
}));
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchCoachCareer: async () => career,
  setCoachInjury: (k: string, d: string) => setInjury(k, d),
  fetchManagerCoaches: async () => ({ enabled: true, window_open: true, coach: { name: "Наставник", source: "npc", fire_cost: 0 }, market: coachMarket(5) }),
}));

const wrap = (node: ReactNode) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>,
);

describe("injuries are the coach's call", () => {
  it("the user-coach picks rest / rush / through the pain", async () => {
    wrap(<CoachCareerPanel onError={() => {}} />);
    expect(await screen.findByTestId("coach-injuries")).toHaveTextContent("Морозов");
    fireEvent.click(screen.getByTestId("injury-play"));
    await waitFor(() => expect(setInjury).toHaveBeenCalledWith("npc:3", "play"));
  });

  it("the president only reads the call", () => {
    expect(injuryCall(hurt)).toBe("🧢 Решает тренер Тренер");
    expect(injuryCall({ ...hurt, pending: false, decision: "rush" })).toContain("ускоренное лечение");
    expect(injuryCall({ ...hurt, pending: false, decision: "rest", worse: true })).toContain("усугубилась");
  });
});

describe("coach market", () => {
  it("is folded with a count and opens on a tap, with a players-only filter", async () => {
    const club = { id: 1, name: "Victor FC", division: 10, next_match: null, coach: null, squad: { formation: "4-3-3" } };
    wrap(<CoachPanel club={club as never} onError={() => {}} />);
    expect(await screen.findByTestId("coach-market-toggle")).toHaveTextContent("5 тренеров · 1 — игроки");
    expect(screen.queryByTestId("market-coach-1")).toBeNull();
    fireEvent.click(screen.getByTestId("coach-market-toggle"));
    expect(screen.getByTestId("market-coach-2")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("coach-market-users"));
    expect(screen.getByTestId("market-coach-1")).toBeInTheDocument();
    expect(screen.queryByTestId("market-coach-2")).toBeNull();
  });
});
