import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import CardStoryModal from "@/components/collection/CardStoryModal";
import type { Player } from "@/types";

describe("CardStoryModal («Большое сердце»)", () => {
  const player = {
    id: 1, display_name: "Джермейн Дефо", image_path: null, rarity: "epic", position: "ST",
    story_title: "Настоящий друг", story_text: "Брэдли вывел сборную Англии на поле «Уэмбли».",
  } as unknown as Player;

  it("shows the title on the face and the story on the back; closes", () => {
    const onClose = vi.fn();
    render(<CardStoryModal player={player} onClose={onClose} />);
    expect(screen.getAllByText("«Настоящий друг»").length).toBeGreaterThan(0);
    expect(screen.getByText(/Уэмбли/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Перевернуть и прочитать историю"));
    fireEvent.click(screen.getByText("Закрыть"));
    expect(onClose).toHaveBeenCalled();
  });
});
