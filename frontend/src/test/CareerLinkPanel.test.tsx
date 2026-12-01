import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ManagerCareerLink } from "@/api/manager";
import CareerLinkPanel from "@/components/manager/CareerLinkPanel";

const CAREER: ManagerCareerLink = {
  key: "2026-W49", season_id: 7, status: "active", rounds: 14, played: 2,
  table: [
    { place: 1, name: "Северный Ветер", mine: true, played: 2, won: 2, drawn: 0, lost: 0, gf: 5, ga: 1, points: 6 },
    { place: 2, name: "Бот ФК", mine: false, played: 2, won: 1, drawn: 0, lost: 1, gf: 2, ga: 2, points: 3 },
  ],
  results: [
    { round: 2, opponent: "Бот ФК", home: false, own: 2, opp: 1, outcome: "W" },
    { round: 1, opponent: "Другой", home: true, own: 3, opp: 0, outcome: "W" },
  ],
  players: [{ name: "Иванов", kind: "npc", line: "ATT", matches: 2, goals: 3, assists: 1, rating: 7.8 }],
  form: ["W", "W"],
};

describe("CareerLinkPanel", () => {
  it("shows the president the career table, results and who plays well — no match", () => {
    render(<CareerLinkPanel career={CAREER} />);
    expect(screen.getByText(/Сыграно 2 из 14 туров · 1 место из 2 · 6 очк/)).toBeInTheDocument();
    expect(screen.getByTestId("career-link-players")).toHaveTextContent("Иванов");
    expect(screen.getByTestId("career-link-players")).toHaveTextContent("трансфер");
    expect(screen.getAllByText("2:1").length).toBeGreaterThan(0);
  });

  it("compact: the last result on the matchday card", () => {
    render(<CareerLinkPanel career={CAREER} compact />);
    expect(screen.getByTestId("matchday-career")).toHaveTextContent("«Бот ФК» 2:1");
  });
});
