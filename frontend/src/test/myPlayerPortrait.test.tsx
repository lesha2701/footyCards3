import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MyPlayer, MyPlayerPortraitView } from "@/api/myPlayer";
import MyPlayerCard from "@/components/myPlayer/MyPlayerCard";
import MyPlayerPortrait from "@/components/myPlayer/MyPlayerPortrait";

const fetchMyPlayerPortrait = vi.fn();
const saveMyPlayerPortraitDraft = vi.fn();
const payMyPlayerWithStars = vi.fn();
vi.mock("@/api/myPlayer", async (orig) => ({
  ...(await orig<typeof import("@/api/myPlayer")>()),
  fetchMyPlayerPortrait: () => fetchMyPlayerPortrait(),
  saveMyPlayerPortraitDraft: (...args: unknown[]) => saveMyPlayerPortraitDraft(...args),
}));
vi.mock("@/lib/myPlayerStars", () => ({ payMyPlayerWithStars: (...args: unknown[]) => payMyPlayerWithStars(...args) }));

const view: MyPlayerPortraitView = { stars: 500, slots_left: 7, portrait_path: null, order: null };

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("«Портрет на заказ»", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks the player to confirm his own photo, then pays for the order", async () => {
    fetchMyPlayerPortrait.mockResolvedValue(view);
    saveMyPlayerPortraitDraft.mockResolvedValue({ order_id: 12, stars: 500 });
    payMyPlayerWithStars.mockResolvedValue("paid");
    wrap(<MyPlayerPortrait />);
    const buy = await screen.findByRole("button", { name: "Заказать за 500 ⭐" });
    expect(screen.getByText(/Осталось заказов на этой неделе: 7/)).toBeInTheDocument();

    fireEvent.click(buy);
    expect(await screen.findByText("Опиши пожелания или приложи фото")).toBeInTheDocument();

    const photo = new File(["x"], "me.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("portrait-photo"), { target: { files: [photo] } });
    fireEvent.click(buy);
    expect(await screen.findByText("Подтверди, что на фото ты сам")).toBeInTheDocument();
    expect(saveMyPlayerPortraitDraft).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText(/празднует гол/), { target: { value: "под дождём" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(buy);
    await waitFor(() => expect(payMyPlayerWithStars).toHaveBeenCalledWith({ purchase: "portrait", orderId: 12 }));
    expect(saveMyPlayerPortraitDraft).toHaveBeenCalledWith("под дождём", photo);
  });

  it("shows an order being drawn instead of the form", async () => {
    fetchMyPlayerPortrait.mockResolvedValue({
      ...view, order: { id: 3, status: "paid", wishes: "ночной стадион", has_photo: false, stars: 500, image_path: null, paid_at: null },
    });
    wrap(<MyPlayerPortrait />);
    expect(await screen.findByTestId("portrait-drawing")).toHaveTextContent("ночной стадион");
    expect(screen.queryByRole("button", { name: /Заказать/ })).not.toBeInTheDocument();
  });

  it("puts the portrait on the card instead of the avatar", () => {
    const player: MyPlayer = {
      name: "Тест", number: 9, position: "ST", category: "FWD",
      appearance: { skin: 1, hair: 2, hair_color: 0, beard: 1, eye_color: 2, kit: 3, kit_pattern: 1 },
      attributes: { atk: 68, def: 36 }, rating: 52, attack_rating: 68, defense_rating: 36,
      tier: "bronze", tier_label: "Бронза", key_attr: "atk", portrait: "my_player_portraits/uploads/p.webp",
    };
    render(<MyPlayerCard player={player} />);
    expect(screen.getByTestId("my-player-portrait").getAttribute("src")).toContain("my_player_portraits/uploads/p.webp");
  });
});
