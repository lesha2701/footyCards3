import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ManagerSquadPlayer } from "@/api/manager";
import CoachLineup, { swapLineup } from "@/components/manager/CoachLineup";

const p = (key: string, position: string, rating: number, kind: ManagerSquadPlayer["kind"] = "npc", slot?: string): ManagerSquadPlayer =>
  ({ key, kind, name: key, position, rating, slot });

const XI = [p("a", "GK", 70, "npc", "GK"), p("b", "CB", 68, "npc", "CB1"), p("kid:ST", "ST", 50, "kid", "ST")];
const BENCH = [p("c", "ST", 66), p("d", "CB", 72)];

describe("CoachLineup", () => {
  it("swaps a starter and drops the kid fillers", () => {
    expect(swapLineup(XI, 1, "d")).toEqual(["a", "d"]);
    expect(swapLineup(XI, 2, "c")).toEqual(["a", "b", "c"]);
  });

  it("offers the same line first and saves the new XI", () => {
    const onSave = vi.fn();
    render(<CoachLineup xi={XI} bench={BENCH} formation="4-3-3" chosen={false} busy={false} onSave={onSave} />);
    fireEvent.click(screen.getByTestId("lineup-xi-1"));
    const options = screen.getByTestId("lineup-bench").querySelectorAll("button");
    expect(options[0].getAttribute("data-testid")).toBe("lineup-in-d");
    fireEvent.click(screen.getByTestId("lineup-in-d"));
    expect(onSave).toHaveBeenCalledWith(["a", "d"]);
  });
});
