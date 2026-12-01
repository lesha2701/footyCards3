import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagerSummary } from "@/api/manager";

const fetchSummary = vi.fn();
vi.mock("@/api/manager", () => ({
  fetchManagerSummary: () => fetchSummary(),
  claimManagerOnboarding: vi.fn(),
}));

import TodayPanel from "./TodayPanel";

const summary = (texts: string[]) => ({
  enabled: true, league: null,
  season: { phase: "preseason", transfers_open: true, preseason_ends_at: "", first_round_at: "", rounds: 15 },
  club: { id: 1, name: "Клуб", look: {}, division: 10, division_name: "Дивизион 10", budget: 1, trade_locked: false, seasons_played: 0, next_match: null, checklist: null },
  today: texts.map((text, i) => ({ code: `c${i}`, icon: "⚽", text, tab: "club", urgent: i === 0 })),
}) as unknown as ManagerSummary;

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><TodayPanel onTab={() => {}} onError={() => {}} /></QueryClientProvider>);
}

describe("TodayPanel", () => {
  beforeEach(() => window.localStorage.clear());

  it("hides «Сейчас главное» and the next tip takes its place, then shows them back", async () => {
    fetchSummary.mockResolvedValue(summary(["Нужен вратарь", "Продли контракт"]));
    wrap();
    expect(await screen.findByText("Нужен вратарь")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("today-hide"));
    expect(screen.queryByText("Нужен вратарь")).toBeNull();
    expect(screen.getByText("Продли контракт")).toBeInTheDocument();
    expect(screen.getByTestId("today-unhide").textContent).toContain("Скрыто: 1");
    fireEvent.click(screen.getByTestId("today-unhide"));
    expect(screen.getByText("Нужен вратарь")).toBeInTheDocument();
  });

  it("«Скрыть все» folds every tip and remembers it", async () => {
    fetchSummary.mockResolvedValue(summary(["Нужен вратарь", "Продли контракт"]));
    const first = wrap();
    await screen.findByText("Нужен вратарь");
    fireEvent.click(screen.getByTestId("today-hide-all"));
    expect(screen.queryByTestId("today-top")).toBeNull();
    first.unmount();
    wrap();
    expect(await screen.findByText(/Скрыто: 2/)).toBeInTheDocument();
    expect(screen.queryByTestId("today-top")).toBeNull();
  });

  it("a changed tip comes back on its own", async () => {
    window.localStorage.setItem("manager:today:hidden", JSON.stringify(["c0|Нужен вратарь"]));
    fetchSummary.mockResolvedValue(summary(["Нужен защитник"]));
    wrap();
    expect(await screen.findByText("Нужен защитник")).toBeInTheDocument();
  });
});
