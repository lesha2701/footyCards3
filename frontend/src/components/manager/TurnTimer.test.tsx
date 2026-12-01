import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TurnTimer } from "./NegotiationScene";

describe("TurnTimer", () => {
  afterEach(() => vi.useRealTimers());

  it("ticks down, turns red in the last half hour and reads the talks again at zero", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    const onEnd = vi.fn();
    render(<TurnTimer deadline="2026-12-01T12:20:02Z" mine who="ты" onEnd={onEnd} />);
    expect(screen.getByTestId("talk-timer")).toHaveTextContent("0:20:02");
    expect(screen.getByTestId("talk-timer").className).toContain("red");
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByTestId("talk-timer")).toHaveTextContent("0:20:00");
    act(() => { vi.advanceTimersByTime(20 * 60_000); });
    expect(screen.getByTestId("talk-timer")).toHaveTextContent("0:00:00");
    expect(onEnd).toHaveBeenCalled();
  });
});
