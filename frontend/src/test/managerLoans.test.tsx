import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagerAlumnus, ManagerLoansView } from "@/api/manager";
import LoansPanel from "@/components/manager/LoansPanel";

const fetchManagerLoans = vi.fn<() => Promise<ManagerLoansView>>();
const offerManagerLoan = vi.fn();
const answerManagerLoan = vi.fn();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerLoans: () => fetchManagerLoans(),
  offerManagerLoan: (...a: unknown[]) => offerManagerLoan(...a),
  answerManagerLoan: (...a: unknown[]) => answerManagerLoan(...a),
}));

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const young = {
  id: 7, name: "Юнец", country: "Бразилия", flag: "🇧🇷", position: "ST", age: 18, rating: 55, value: 100_000, stars: 4, status: "club",
  peak_age: 26, retire_in: 17, phase: "рост", price: null, goals: 0, sell_back: 50_000, price_min: 80_000, price_max: 150_000,
} as unknown as ManagerAlumnus;

const base: ManagerLoansView = {
  enabled: true, rules: { max_age: 21, peak_bonus: 2 }, window_open: true, young: [young],
  targets: [{ club_id: 2, name: "Совы", division: 3 }], out: [], in: [], offers: [],
};

describe("LoansPanel", () => {
  beforeEach(() => { [fetchManagerLoans, offerManagerLoan, answerManagerLoan].forEach((f) => f.mockReset()); });

  it("offers a young alumnus to a known club", async () => {
    fetchManagerLoans.mockResolvedValue(base);
    offerManagerLoan.mockResolvedValue(base);
    wrap(<LoansPanel onError={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Клуб для Юнец"), { target: { value: "2" } });
    fireEvent.click(screen.getByText("Предложить"));
    await waitFor(() => expect(offerManagerLoan).toHaveBeenCalledWith(7, 2));
  });

  it("accepts an incoming offer and shows the running loans", async () => {
    fetchManagerLoans.mockResolvedValue({
      ...base, young: [],
      offers: [{ id: 9, from_name: "Орлы", name: "Талант", position: "CM", flag: "🇪🇸", age: 17, rating: 50, stars: 5 }],
      out: [{ id: 3, name: "Ушёл", position: "CB", key: "2026-W49", to_name: "Ястребы" }],
    });
    answerManagerLoan.mockResolvedValue(base);
    wrap(<LoansPanel onError={() => {}} />);
    expect(await screen.findByTestId("loan-offer")).toHaveTextContent("от «Орлы»");
    expect(screen.getByTestId("loan-row")).toHaveTextContent("в аренде в «Ястребы»");
    fireEvent.click(screen.getByText("Взять"));
    await waitFor(() => expect(answerManagerLoan).toHaveBeenCalledWith(9, true));
  });
});
