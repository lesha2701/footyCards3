import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { ClubDerbyKind, ClubDerbyView } from "@/api/clubDerby";
import ClubDerbyPage from "@/pages/ClubDerbyPage";

const now = new Date();
const base = {
  my_user_id: 1, now: now.toISOString(), episode_seconds: 20, tap_cap: 60, tap_bonus_pct: 15, full_tappers: 5,
  prizes: { win: 1500, draw: 700, lose: 300 }, me: { club: "Северяне", rating: 1000 },
  rewards: [{ id: 5, source: "derby_acad", title: "Матч Академии: Победа 2:1 — Ястребы", reward: { coins: 1500 } as never, created_at: "", expires_at: "" }],
};

const academy: ClubDerbyView = {
  ...base, kind: "academy", title: "Матч Академии", exists: true, id: 3, status: "scheduled",
  kickoff_at: new Date(now.getTime() + 86_400_000).toISOString(),
  rival: { name: "Ястребы", is_npc: false, rating: 1010 },
  score_mine: 0, score_rival: 0, my_entry: null, my_lineup: [], rival_entries: 3, pairs: [], episodes: [],
  current: null, my_taps: {},
  candidates: [{ kind: "prospect", id: 9, name: "Ваня Гром", position: "ST", rating: 71, image: null, label: "Воспитанник" }],
};

const kickoff = new Date(now.getTime() - 5_000).toISOString();
const team: ClubDerbyView = {
  ...base, kind: "team", title: "Матч сборных", exists: true, id: 4, status: "scheduled", kickoff_at: kickoff,
  rival: { name: "Портовые Волки", is_npc: true, rating: null }, score_mine: 1, score_rival: 0,
  episodes: [{ i: 0, winner: "mine", goal: true, scorer: { name: "Бомбардир", owner: "Дима", user_id: 2 }, taps_mine: 80, taps_rival: 0, bonus_mine: 4, bonus_rival: 0 }],
  episodes_total: 10, current: { i: 1, starts_at: kickoff, ends_at: new Date(now.getTime() + 20_000).toISOString() },
  my_taps: {}, club_taps: {},
  lineup: [{ user_id: 1, name: "Мой", rating: 70, position: "ST", label: "Мой игрок" }, { user_id: null, name: "Запасной", rating: 50, position: "GK", label: "Запасной" }],
  rival_lineup: [{ user_id: null, name: "Гром", rating: 55, position: "GK", label: "Запасной" }],
  strength_mine: 60, strength_rival: 55, in_xi: true,
};

const enterAcademyMatch = vi.fn(async () => ({ ...academy, my_entry: { name: "Ваня Гром", rating: 71, kind: "prospect", id: 9, position: "ST", image: null, label: "Воспитанник" } }));
const tapClubDerby = vi.fn(async () => ({ accepted: 3, total: 3, club_total: 83, bonus_pct: 4.2 }));

vi.mock("@/api/clubDerby", () => ({
  fetchClubDerby: vi.fn(async (kind: ClubDerbyKind) => (kind === "academy" ? academy : team)),
  enterAcademyMatch: (...args: unknown[]) => enterAcademyMatch(...(args as [])),
  tapClubDerby: (...args: unknown[]) => tapClubDerby(...(args as [])),
}));
vi.mock("@/api/clubFeatures", () => ({ claimClubReward: vi.fn(async () => ({ coins: 1500, new_balance: 1500 })) }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ClubDerbyPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ClubDerbyPage", () => {
  it("fields the prospect for «Матч Академии» and shows the reward to claim", async () => {
    renderPage();
    expect(await screen.findByText("Ястребы")).toBeInTheDocument();
    expect(screen.getByText("Матч Академии: Победа 2:1 — Ястребы")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ваня Гром/ }));
    await waitFor(() => expect(enterAcademyMatch).toHaveBeenCalledWith("prospect", 9));
    expect(await screen.findByText(/Заявлен: Ваня Гром/)).toBeInTheDocument();
  });

  it("shows the live team match with the scorer and lets every member tap", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Матч сборных/ }));
    expect(await screen.findByText(/Момент 2 из 10/)).toBeInTheDocument();
    expect(screen.getByText("Бомбардир")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Поддержать" });
    fireEvent.pointerDown(button);
    fireEvent.pointerDown(button);
    fireEvent.pointerDown(button);
    expect(screen.getByText(/Твои тапы: 3 из 60/)).toBeInTheDocument();
    expect(screen.getAllByText("+1").length).toBeGreaterThan(0); // the tap bursts
    expect(screen.getByText(/соперник/)).toBeInTheDocument(); // the tug of strengths
    await waitFor(() => expect(tapClubDerby).toHaveBeenCalledWith("team", 1, 3), { timeout: 2000 });
  });

  it("live academy duel: the owner taps and sees his «Воспитанник»'s XP grow", async () => {
    const fetchClubDerby = (await import("@/api/clubDerby")).fetchClubDerby as unknown as ReturnType<typeof vi.fn>;
    const kid = { user_id: 1, name: "Ваня Гром", rating: 71, position: "ST", label: "Воспитанник" };
    fetchClubDerby.mockImplementationOnce(async () => ({
      ...academy, kickoff_at: kickoff, my_entry: { ...kid, kind: "prospect", id: 9, image: null },
      pairs: [{ mine: kid, rival: { user_id: null, name: "Запасной", rating: 58, position: null, label: "Запасной" } }],
      current: { i: 0, starts_at: kickoff, ends_at: new Date(now.getTime() + 20_000).toISOString() },
      prospect_xp: { play: 30, win: 30, taps: 40 },
    }));
    renderPage();
    expect(await screen.findByText(/Воспитаннику: \+30 опыта/)).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Поддержать" });
    for (let i = 0; i < 30; i++) fireEvent.pointerDown(button);
    expect(screen.getByText(/Воспитаннику: \+50 опыта/)).toBeInTheDocument(); // 30 + 40 × 30/60
  });
});
