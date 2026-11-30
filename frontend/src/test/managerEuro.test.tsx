import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ManagerEuroRow, ManagerEuroView } from "@/api/manager";
import EuroPanel from "@/components/manager/EuroPanel";

const fetchManagerEuro = vi.fn<() => Promise<ManagerEuroView>>();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerEuro: () => fetchManagerEuro(),
}));

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const row = (club_id: number, name: string, pts: number, mine = false): ManagerEuroRow =>
  ({ club_id, name, p: 1, w: pts ? 1 : 0, d: 0, l: pts ? 0 : 1, gf: 1, ga: 0, pts, mine });

describe("EuroPanel", () => {
  it("shows the groups and my next match", async () => {
    fetchManagerEuro.mockResolvedValue({
      enabled: true, clubs: 8, titles: 0, prizes: [{ stage: "победитель", amount: 1_000_000 }], history: [],
      euro: {
        season_key: "2026-W49", status: "active", played: 1, total: 5, next_at: "2026-12-03T18:00:00Z", in: true, winner: null,
        groups: [
          { name: "A", table: [row(1, "Орлы", 3, true), row(2, "Совы", 0), row(3, "Ястребы", 3), row(4, "Грачи", 0)] },
          { name: "B", table: [row(5, "Львы", 3), row(6, "Тигры", 0), row(7, "Волки", 3), row(8, "Лисы", 0)] },
        ],
        results: [[]],
        next: [{ a: "Орлы", b: "Ястребы", hs: null, as: null, pens: null, winner: null, mine: true, bye: false, group: 0, ko: false }],
      },
    });
    wrap(<EuroPanel />);
    expect(await screen.findByTestId("euro-next")).toHaveTextContent("2-й тур группы");
    expect(screen.getAllByTestId("euro-group")).toHaveLength(2);
    expect(screen.getAllByTestId("euro-group")[0]).toHaveTextContent("Орлы");
  });

  it("shows the champion and the final", async () => {
    fetchManagerEuro.mockResolvedValue({
      enabled: true, clubs: 8, titles: 1, prizes: [], history: [{ season_key: "2026-W48", winner: "Орлы" }],
      euro: {
        season_key: "2026-W48", status: "finished", played: 5, total: 5, next_at: null, in: true, winner: "Орлы", groups: [], next: [],
        results: [[], [], [],
          [{ a: "Орлы", b: "Тигры", hs: 2, as: 1, pens: null, winner: "Орлы", mine: true, bye: false, group: null, ko: true }],
          [{ a: "Орлы", b: "Львы", hs: 1, as: 1, pens: [4, 3], winner: "Орлы", mine: true, bye: false, group: null, ko: true }]],
      },
    });
    wrap(<EuroPanel />);
    expect(await screen.findByTestId("euro-winner")).toHaveTextContent("«Орлы»");
    expect(screen.getByText("Финал")).toBeInTheDocument();
    expect(screen.getByText("(4:3)")).toBeInTheDocument();
  });
});
