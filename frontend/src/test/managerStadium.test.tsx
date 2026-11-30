import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ManagerStadiumView } from "@/api/manager";
import StadiumPanel from "@/components/manager/StadiumPanel";

const fetchManagerStadium = vi.fn<() => Promise<ManagerStadiumView>>();
const buildManagerStadium = vi.fn();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerStadium: () => fetchManagerStadium(),
  buildManagerStadium: (...a: unknown[]) => buildManagerStadium(...a),
}));

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const base: ManagerStadiumView = {
  enabled: true, window_open: true, free_budget: 1_000_000, effects: { ticket_pct: 12, support_pct: 0 }, build: null,
  sections: [
    { code: "vip", emoji: "🥂", name: "VIP-ложи", about: "", built: true, cost: 300_000, seasons: 2, ticket_pct: 12, support_pct: 0 },
    { code: "fan", emoji: "📣", name: "Фан-сектор", about: "", built: false, cost: 200_000, seasons: 1, ticket_pct: 0, support_pct: 2 },
    { code: "roof", emoji: "⛱", name: "Крыша", about: "", built: false, cost: 5_000_000, seasons: 3, ticket_pct: 8, support_pct: 1 },
  ],
};

describe("StadiumPanel", () => {
  it("shows the built sections and orders a new one", async () => {
    fetchManagerStadium.mockResolvedValue(base);
    buildManagerStadium.mockResolvedValue(base);
    wrap(<StadiumPanel onError={() => {}} />);
    expect(await screen.findByText("Сейчас: билеты +12%")).toBeInTheDocument();
    expect(screen.getByTestId("stadium-vip")).toHaveTextContent("✓ построено");
    // Too expensive for the free budget.
    expect(within(screen.getByTestId("stadium-roof")).getByRole("button")).toBeDisabled();
    fireEvent.click(within(screen.getByTestId("stadium-fan")).getByRole("button"));
    fireEvent.click(await screen.findByText("Строить"));
    await waitFor(() => expect(buildManagerStadium).toHaveBeenCalledWith("fan"));
  });

  it("shows the build in progress and locks the others", async () => {
    fetchManagerStadium.mockResolvedValue({ ...base, build: { code: "fan", ready: "2026-W50", cost: 200_000, emoji: "📣", name: "Фан-сектор", seasons_left: 1 } });
    wrap(<StadiumPanel onError={() => {}} />);
    expect(await screen.findByTestId("stadium-build")).toHaveTextContent("через 1 сез.");
    expect(within(screen.getByTestId("stadium-fan")).getByRole("button")).toBeDisabled();
  });
});
