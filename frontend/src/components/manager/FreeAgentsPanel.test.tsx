import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import FreeAgentsPanel from "./FreeAgentsPanel";

const agent = (index: number, line: string, signed = false) => ({
  index, name: `Ветеран ${index}`, country: "Бразилия", flag: "🇧🇷", position: line === "GK" ? "GK" : "CB", line,
  age: 31, rating: 64, fee: 400_000, wage: 300_000, seasons: 2, signed,
});
const view = (signed = false) => ({
  enabled: true, window_open: true, kid_rating: 60, division_rating: 70, lines: {},
  agents: [agent(0, "GK", signed), agent(1, "GK"), agent(2, "DEF")],
});
let signed = false;
const sign = vi.fn(async (_i: number) => { signed = true; return view(true); });
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerFreeAgents: async () => view(signed),
  signManagerFreeAgent: (i: number) => sign(i),
}));

describe("FreeAgentsPanel", () => {
  it("lists the line's veterans and signs one", async () => {
    render(<QueryClientProvider client={new QueryClient()}><FreeAgentsPanel onError={() => {}} /></QueryClientProvider>);
    expect(await screen.findAllByTestId("free-agent")).toHaveLength(2);
    expect(screen.getByTestId("free-agents")).toHaveTextContent("сильнее мальчишек из академии (60)");
    fireEvent.click(screen.getAllByTestId("free-agent-sign")[0]);
    await waitFor(() => expect(sign).toHaveBeenCalledWith(0));
    expect(await screen.findByText("✓ в клубе")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("free-line-DEF"));
    expect(screen.getAllByTestId("free-agent")).toHaveLength(1);
  });
});
