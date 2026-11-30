import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagerDressingView } from "@/api/manager";
import DressingRoom from "@/components/manager/DressingRoom";

const fetchManagerDressing = vi.fn<() => Promise<ManagerDressingView>>();
const setManagerCaptain = vi.fn();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerDressing: () => fetchManagerDressing(),
  setManagerCaptain: (...a: unknown[]) => setManagerCaptain(...a),
}));

const base: ManagerDressingView = {
  enabled: true, captain: null, unhappy: 1, unrest_pct: 1, captain_pct: 2, boycott_left: 2, season_running: true,
  rules: { bench_rounds: 3, unrest_pct: 1, unrest_max_pct: 4, captain_calm_pct: 50, fav_goals: 3, boycott_rounds: 3, boycott_pct: 50 },
  players: [
    { key: "npc:1", kind: "npc", name: "Кэп Иванов", position: "CB", rating: 66, starter: true, moody: true, bench_streak: 0, mood: "ok" },
    { key: "npc:2", kind: "npc", name: "Запасной Петров", position: "ST", rating: 58, starter: false, moody: true, bench_streak: 3, mood: "unhappy" },
  ],
  favourite: { key: "npc:1", name: "Кэп Иванов", goals: 7, since: "2026-W47", here: true },
};

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("DressingRoom", () => {
  beforeEach(() => { fetchManagerDressing.mockReset(); setManagerCaptain.mockReset(); });

  it("shows the unrest, the unhappy one, the favourite and the boycott", async () => {
    fetchManagerDressing.mockResolvedValue(base);
    wrap(<DressingRoom onError={() => {}} />);
    expect(await screen.findByText("брожение −1%")).toBeInTheDocument();
    expect(screen.getByTestId("dressing-moods")).toHaveTextContent("Запасной Петров");
    expect(screen.getByTestId("dressing-moods")).toHaveTextContent("просит трансфер");
    expect(screen.getByTestId("dressing-favourite")).toHaveTextContent("Любимец трибун: Кэп Иванов");
    expect(screen.getByText(/Бойкот болельщиков: ещё 2/)).toBeInTheDocument();
  });

  it("gives the armband to a squad player", async () => {
    fetchManagerDressing.mockResolvedValue(base);
    setManagerCaptain.mockResolvedValue({ ...base, captain: { key: "npc:1", name: "Кэп Иванов", starter: true }, unrest_pct: 0.5 });
    wrap(<DressingRoom onError={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Назначить" }));
    fireEvent.click(screen.getByRole("button", { name: /Кэп Иванов/ }));
    await waitFor(() => expect(setManagerCaptain).toHaveBeenCalledWith("npc:1"));
    expect(await screen.findByText("Капитан: Кэп Иванов")).toBeInTheDocument();
    expect(screen.getByTestId("dressing-captain")).toHaveTextContent("+2% всем линиям");
  });
});
