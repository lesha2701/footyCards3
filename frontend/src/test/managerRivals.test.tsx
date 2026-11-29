import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ManagerRivalsView } from "@/api/manager";
import RivalsPanel from "@/components/manager/RivalsPanel";

const fetchManagerRivals = vi.fn<() => Promise<ManagerRivalsView>>();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerRivals: () => fetchManagerRivals(),
}));

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const sovy = { club_id: 2, name: "Совы", p: 4, w: 3, d: 0, l: 1, gf: 7, ga: 3, streak: 3 };

describe("RivalsPanel", () => {
  it("shows the sworn rival, the trophies and the team of the week", async () => {
    fetchManagerRivals.mockResolvedValue({
      enabled: true, rival: sovy, rows: [sovy, { ...sovy, club_id: 3, name: "Ястребы", p: 1, w: 0, l: 1, streak: -1 }],
      trophies: [{ vs: "Совы", season: "2026-W47", streak: 3 }],
      rules: { min_meetings: 2, ticket_pct: 200, streak: 3, totw_xp: 50, totw_min_matches: 3 },
      team_of_week: { season: "2026-W47", players: [
        { user_id: 1, name: "Бомбардир", line: "FWD", avg: 8.13, goals: 5, club: "Орлы", division: 1 },
        { user_id: 2, name: "Стена", line: "GK", avg: 7.5, goals: 0, club: "Совы", division: 2 },
      ] },
    });
    wrap(<RivalsPanel />);
    expect(await screen.findByTestId("rival")).toHaveTextContent("«Совы»");
    expect(screen.getByTestId("rival")).toHaveTextContent("3-0-1");
    expect(screen.getByTestId("rival")).toHaveTextContent("3 победы подряд");
    expect(screen.getByText("«Ястребы»")).toBeInTheDocument();
    expect(screen.getByTestId("derby-trophies")).toHaveTextContent("🏆 3 над «Совы»");
    expect(screen.getByTestId("team-of-week")).toHaveTextContent("Бомбардир");
    expect(screen.getByTestId("team-of-week")).toHaveTextContent("8.1");
  });

  it("explains how a rival appears", async () => {
    fetchManagerRivals.mockResolvedValue({
      enabled: true, rival: null, rows: [], trophies: [], team_of_week: null,
      rules: { min_meetings: 2, ticket_pct: 200, streak: 3, totw_xp: 50, totw_min_matches: 3 },
    });
    wrap(<RivalsPanel />);
    expect(await screen.findByText(/станет заклятым врагом/)).toBeInTheDocument();
    expect(screen.queryByTestId("team-of-week")).toBeNull();
  });
});
