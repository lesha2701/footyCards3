import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import CoachLicence from "@/components/manager/CoachLicence";

const RULES = [
  { code: "C", seasons: 0, reputation: 0, top_division: 4, have: true, stars: null },
  { code: "B", seasons: 2, reputation: 25, top_division: 3, have: false, stars: 149 },
  { code: "A", seasons: 4, reputation: 45, top_division: 2, have: false, stars: null },
];

describe("CoachLicence", () => {
  it("shows how licences are earned and buys the next one", () => {
    const onBuy = vi.fn();
    render(<CoachLicence licence="C" topDivision={4} rules={RULES} paying={false} onBuy={onBuy} />);
    expect(screen.getByTestId("licence-buy").textContent).toContain("149");
    fireEvent.click(screen.getByText(/Лицензия/));
    expect(screen.getByTestId("licence-rules").textContent).toContain("2 сез. и репутация 25");
    fireEvent.click(screen.getByTestId("licence-buy"));
    expect(onBuy).toHaveBeenCalledWith("coach_licence:1");
  });
});
