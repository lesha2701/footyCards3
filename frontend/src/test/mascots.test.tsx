import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Mascot, MascotAnchors, MascotBackground, MascotQuest, MascotSpecies, MascotView } from "@/api/mascots";
import MatchMascot from "@/components/mascots/MatchMascot";
import ProfileMascot, { PublicMascot } from "@/components/mascots/ProfileMascot";
import MascotsPage from "@/pages/MascotsPage";

const anchors: MascotAnchors = { head: [50, 17, 32], eyes: [50, 30, 26], neck: [50, 44, 20], back: [50, 42, 44], feet: [50, 95, 26] };

const scene = (patch: Partial<MascotBackground>): MascotBackground => ({
  id: 1, name: "Поляна у стадиона", emoji: "🌳", image_path: null, gradient: "#4ade80,#14532d", description: "",
  rarity: "common", coins_price: 0, stars_price: 0, free: true, max_supply: null, sold_count: 0, sold_out: false,
  owned: true, serial_number: null, ...patch,
});

const species = (patch: Partial<MascotSpecies>): MascotSpecies => ({
  id: 1, name: "Лисёнок", description: "", emoji: "🦊", image_path: null, rarity: "common", is_starter: true, anchors,
  coins_price: 2500, stars_price: 0, bonus_pct: 0, max_supply: null, sold_count: 0, sold_out: false, owned: false,
  ...patch,
});

const mascot: Mascot = {
  id: 7, species_id: 1, name: "Рыжик", nickname: "Рыжик", species_name: "Лисёнок", emoji: "🦊", image_path: null,
  rarity: "common", bonus_pct: 0, level: 3, max_level: 30, is_max_level: false, xp: 50, xp_to_next: 300, total_xp: 350,
  mood: "sad", mood_label: "Грустит", is_active: true, serial_number: null, max_supply: null,
  outfit: [{ slot: "head", id: 3, name: "Кепка", emoji: "🧢", image_path: null }], care_coins: 35,
  anchors, background: scene({}),
};

const base: MascotView = {
  enabled: true, active: null, mascots: [], can_pick_starter: true,
  species: [species({}), species({ id: 2, name: "Щенок", emoji: "🐶" }),
    species({ id: 3, name: "Грифон", emoji: "🪽", rarity: "legendary", is_starter: false, coins_price: 0, stars_price: 399, max_supply: 300, sold_count: 12 })],
  foods: [{ id: 1, name: "Косточка", description: "", emoji: "🦴", image_path: null, xp: 30, coins_price: 300, stars_price: 0 }],
  outfits: [],
  backgrounds: [scene({}), scene({ id: 2, name: "Раздевалка", coins_price: 3000, free: false, owned: false })],
  slots: [{ code: "head", label: "Голова" }],
  care: { cared_today: false, xp: 40, coins: 35 },
  growth: { login_xp: 30, game_xp: 10, games_daily_cap: 10, games_today: 2 },
  coin_feeds_left: 5, balance: 1000,
};

const api = vi.hoisted(() => ({
  view: null as unknown as MascotView,
  pickStarterMascot: vi.fn(),
  careForMascot: vi.fn(),
  feedMascot: vi.fn(),
  buyMascotBackground: vi.fn(),
  setMascotBackground: vi.fn(),
}));
vi.mock("@/api/mascots", () => ({
  fetchMascots: async () => api.view,
  fetchPublicMascot: async () => ({ enabled: true, active: mascot, count: 1 }),
  pickStarterMascot: api.pickStarterMascot,
  careForMascot: api.careForMascot,
  feedMascot: api.feedMascot,
  buyMascotBackground: api.buyMascotBackground,
  setMascotBackground: api.setMascotBackground,
  buyMascotSpecies: vi.fn(),
  buyMascotOutfit: vi.fn(),
  setActiveMascot: vi.fn(),
  renameMascot: vi.fn(),
  equipMascotOutfit: vi.fn(),
  createMascotStarsInvoice: vi.fn(),
}));

function wrap(node: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("mascots page", () => {
  beforeEach(() => {
    api.pickStarterMascot.mockReset();
    api.careForMascot.mockReset();
    api.feedMascot.mockReset();
    api.buyMascotBackground.mockReset();
    api.setMascotBackground.mockReset();
  });

  it("offers only the free starters first and picks one", async () => {
    api.view = base;
    api.pickStarterMascot.mockResolvedValue({ ...base, can_pick_starter: false, active: mascot, mascots: [mascot] });
    wrap(<MascotsPage />);
    expect(await screen.findByText("Выбери первого талисмана")).toBeInTheDocument();
    expect(screen.queryByText("Грифон")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Щенок"));
    await waitFor(() => expect(api.pickStarterMascot).toHaveBeenCalledWith(2));
  });

  it("shows the active mascot, its mood and care; feeding sends a key", async () => {
    api.view = { ...base, can_pick_starter: false, active: mascot, mascots: [mascot] };
    api.careForMascot.mockResolvedValue({ ...api.view, care: { ...base.care, cared_today: true }, cared_xp: 40, cared_coins: 35 });
    api.feedMascot.mockResolvedValue({ ...api.view, fed_xp: 30 });
    wrap(<MascotsPage />);
    expect(await screen.findByText("Грустит — давно не было заботы")).toBeInTheDocument();
    expect(screen.getByText("50 / 300 опыта")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Кепка" })).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Позаботиться: \+40 опыта/));
    expect(await screen.findByText("+40 опыта и +35 монет")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /300/ }));
    await waitFor(() => expect(api.feedMascot).toHaveBeenCalledWith(1, expect.any(String)));
  });

  it("lists rare species with the limited edition left", async () => {
    api.view = { ...base, can_pick_starter: false, active: mascot, mascots: [mascot] };
    wrap(<MascotsPage />);
    fireEvent.click(await screen.findByRole("tab", { name: /Виды/ }));
    expect(screen.getByText("Осталось 288 из 300")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "399 ⭐" })).toBeInTheDocument();
  });

  it("sells backgrounds: the free one is on, a bought one can be put on", async () => {
    api.view = { ...base, can_pick_starter: false, active: mascot, mascots: [mascot] };
    const bought = scene({ id: 2, name: "Раздевалка", coins_price: 3000, free: false, owned: true });
    api.buyMascotBackground.mockResolvedValue({
      ...api.view, backgrounds: [scene({}), bought], active: { ...mascot, background: bought }, new_balance: 0,
    });
    wrap(<MascotsPage />);
    fireEvent.click(await screen.findByRole("tab", { name: /Фоны/ }));
    expect(screen.getByRole("button", { name: "Стоит сейчас" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /3\s?000/ }));
    await waitFor(() => expect(api.buyMascotBackground).toHaveBeenCalledWith(2));
    expect(await screen.findByText("Фон «Раздевалка» куплен")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Поставить" }));
    await waitFor(() => expect(api.setMascotBackground).toHaveBeenCalledWith(7, 1));
  });

  it("shows someone's mascot on their profile", async () => {
    wrap(<PublicMascot userId={5} />);
    expect(await screen.findByText("Рыжик")).toBeInTheDocument();
    expect(screen.getByText(/Лисёнок · Обычная · Грустит/)).toBeInTheDocument();
  });
});

describe("match mascot", () => {
  it("shows the mascot with its outfit and level by a name, nothing for a bot", () => {
    const { container, rerender } = render(
      <MatchMascot label="Ты" mascot={{ name: "Рыжик", emoji: "🦊", image_path: null, rarity: "epic", level: 12, outfit: mascot.outfit, anchors }} />,
    );
    expect(screen.getByText("Ты")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Рыжик" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Кепка" })).toBeInTheDocument();
    expect(screen.getByLabelText("Талисман Рыжик, уровень 12")).toHaveTextContent("12");
    rerender(<MatchMascot mascot={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("mascot quest", () => {
  const quest: MascotQuest = {
    kind: "play_mode", mode: "stratego", title: "Сыграй в «Футбольное Стратего»", hint: "Давно мы туда не заглядывали!",
    route: "/play/stratego", done: false, xp: 80, coins: 100, xp_multiplier: 2,
  };

  it("asks above the mascot on the profile and «Перейти» opens the mode", async () => {
    api.view = { ...base, can_pick_starter: false, active: mascot, mascots: [mascot], quest };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/profile"]}>
          <Routes>
            <Route path="/profile" element={<ProfileMascot />} />
            <Route path="/play/stratego" element={<p>stratego page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Сыграй в «Футбольное Стратего»")).toBeInTheDocument();
    expect(screen.getByText("Талисман просит")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Перейти" }));
    expect(await screen.findByText("stratego page")).toBeInTheDocument();
  });

  it("shows a done quest on the mascot page folded into a cloud, opens it, no «Перейти»", async () => {
    api.view = { ...base, can_pick_starter: false, active: mascot, mascots: [mascot], quest: { ...quest, done: true } };
    wrap(<MascotsPage />);
    fireEvent.click(await screen.findByTestId("mascot-quest-cloud"));
    expect(await screen.findByText("Задание выполнено!")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Перейти" })).not.toBeInTheDocument();
  });
});
