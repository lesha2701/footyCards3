import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ManagerMuseumView } from "@/api/manager";
import MuseumPanel from "@/components/manager/MuseumPanel";

const fetchManagerMuseum = vi.fn<() => Promise<ManagerMuseumView>>();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerMuseum: () => fetchManagerMuseum(),
}));

describe("MuseumPanel", () => {
  it("lists the legends and their ticket bonus", async () => {
    fetchManagerMuseum.mockResolvedValue({
      legends: [{ id: 1, name: "Легенда", flag: "🇧🇷", position: "ST", peak: 82, goals: 40, seasons: 12, source: "scout" }],
      legend_pct: 3, rules: { seasons: 5, ticket_pct: 3, max_pct: 15 }, titles: 2, euro_titles: 1, seasons_played: 20, best_division: "Высшая лига",
      derby_trophies: [{ vs: "Совы", season: "2026-W47", streak: 3 }],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MuseumPanel /></QueryClientProvider>);
    expect(await screen.findByTestId("museum-legends")).toHaveTextContent("Легенда");
    expect(screen.getByText("билеты +3%")).toBeInTheDocument();
    expect(screen.getByText("🔥 3 над «Совы»")).toBeInTheDocument();
  });
});
