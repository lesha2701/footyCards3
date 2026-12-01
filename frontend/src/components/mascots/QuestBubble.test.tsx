import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import type { MascotQuest } from "@/api/mascots";

import QuestBubble from "./QuestBubble";

const quest = (done = false) => ({ title: "Сыграй в Пенальти", hint: "Один матч", coins: 50, xp: 10, route: "/play/penalty", done }) as unknown as MascotQuest;
const show = (q: MascotQuest) => render(<MemoryRouter><QuestBubble quest={q} /></MemoryRouter>);

describe("QuestBubble", () => {
  beforeEach(() => window.localStorage.clear());

  it("folds into a cloud, remembers it, and opens again on a tap", async () => {
    const first = show(quest());
    expect(screen.getByTestId("mascot-quest")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mascot-quest-fold"));
    expect(await screen.findByTestId("mascot-quest-cloud")).toBeInTheDocument();
    first.unmount();
    show(quest());
    fireEvent.click(screen.getByTestId("mascot-quest-cloud"));
    expect(await screen.findByText("Сыграй в Пенальти")).toBeInTheDocument();
  });

  it("a done quest starts folded", () => {
    show(quest(true));
    expect(screen.getByTestId("mascot-quest-cloud").textContent).toContain("выполнено");
  });
});
