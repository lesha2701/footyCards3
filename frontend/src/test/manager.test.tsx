import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagerClub, ManagerContract, ManagerLeague, ManagerView } from "@/api/manager";
import { eur } from "@/lib/managerMoney";
import ManagerPage from "@/pages/ManagerPage";

const fetchManager = vi.fn<() => Promise<ManagerView>>();
const fetchManagerMarket = vi.fn();
const fetchManagerCatalog = vi.fn();
const fetchManagerPopular = vi.fn();
const fetchManagerClubCard = vi.fn();
const foundManagerClub = vi.fn();
const offerManagerContract = vi.fn();
const respondManagerOffer = vi.fn();
const signManagerNpc = vi.fn();
const openManagerTalk = vi.fn();
const buyManagerCosmetic = vi.fn();
const buyManagerMerch = vi.fn();
const updateManagerClub = vi.fn();
const renewManagerContract = vi.fn();
const extendManagerNpc = vi.fn();
const DEPTH_TOTALS = { count: 3, squad_max: 18, loans: 0, wages: 0, coins: 0, owned_value: 0, loaned_value: 0 };
const depthOf = (players: Record<string, unknown>[]) => ({ formation: "4-3-3", coach: "тренер", lines: [], slots: [], players, totals: DEPTH_TOTALS });
const row = (p: Record<string, unknown>) => ({
  line: "MID", label: "", loan: false, status: "xi", wage: 0, coins: 0, seasons_left: null, value: 0, role: null, auto: false, ...p,
});
/** «Состав» = the depth chart: the club's own, the academy, a user's player on a contract. */
const DEPTH_PLAYERS = [
  row({ key: "own:1", kind: "own", label: "Мой игрок", name: "Виктор", position: "ST", line: "FWD", rating: 74, value: 9_800_000 }),
  row({ key: "academy:1", kind: "academy", label: "Академия", name: "Свой Воспитанник", position: "CM", rating: 64, photo: "players/kid.webp" }),
  row({ key: "live:5", kind: "live", label: "Контракт", name: "Мария Гол", position: "CB", line: "DEF", rating: 71, ref: 5, seasons_left: 2, coins: 600 }),
];
const fetchManagerDepth = vi.fn(async () => depthOf(DEPTH_PLAYERS));
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManager: () => fetchManager(),
  fetchManagerEvents: async () => ({ plans: [], plan: "normal", can_plan: false, form_pct: 0, events: [], recent: [] }),
  fetchManagerSummary: async () => ({ enabled: true, season: { rounds: 15, transfers_open: true }, club: null, league: null, today: [] }),
  fetchManagerCup: async () => ({ enabled: true, prizes: [], history: [], cup: null }),
  fetchManagerNews: async () => { throw new Error("404"); },
  fetchManagerH2H: async () => ({ h2h: { wins: 0, draws: 0, losses: 0, last: [] }, left_today: 3 }),
  playManagerFriendly: vi.fn(),
  fetchManagerAnalytics: async () => ({ opponent: null }),
  fetchManagerGifts: async () => ({ club_id: 0, club_name: "", look: {}, items: [] }),
  fetchManagerChampion: async () => { throw new Error("404"); },
  fetchManagerMarket: () => fetchManagerMarket(),
  fetchManagerCatalog: (...args: unknown[]) => fetchManagerCatalog(...args),
  fetchManagerPopular: () => fetchManagerPopular(),
  fetchManagerClubCard: (...args: unknown[]) => fetchManagerClubCard(...args),
  foundManagerClub: (...args: unknown[]) => foundManagerClub(...args),
  offerManagerContract: (...args: unknown[]) => offerManagerContract(...args),
  respondManagerOffer: (...args: unknown[]) => respondManagerOffer(...args),
  signManagerNpc: (...args: unknown[]) => signManagerNpc(...args),
  openManagerTalk: (...args: unknown[]) => openManagerTalk(...args),
  fetchManagerCoaches: async () => ({ enabled: true, window_open: true, coach: null, market: [] }),
  fetchManagerDepth: () => fetchManagerDepth(),
  fetchCoachCareer: async () => ({ enabled: false }),
  fetchManagerTalks: async () => ({ talks: [] }),
  fetchManagerTalk: (...args: unknown[]) => openManagerTalk(...args),
  buyManagerCosmetic: (...args: unknown[]) => buyManagerCosmetic(...args),
  buyManagerMerch: (...args: unknown[]) => buyManagerMerch(...args),
  updateManagerClub: (...args: unknown[]) => updateManagerClub(...args),
  renewManagerContract: (...args: unknown[]) => renewManagerContract(...args),
  extendManagerNpc: (...args: unknown[]) => extendManagerNpc(...args),
}));

const LOOK = {
  shape: "shield", symbol: "⚽", color: "#1f8a4c", color2: "#f5f5f5", kit: "plain", kit_color: "#1f8a4c", kit_color2: "#f5f5f5",
  frame: "classic", theme: "night",
};
const TACTICS = {
  edge_pct: 4,
  styles: [
    { value: "attacking" as const, label: "Атака", about: "Нападение +6%", beats: "defensive" as const, beats_label: "Оборона", reason: "штурм" },
    { value: "possession" as const, label: "Владение", about: "Полузащита +6%", beats: "counter" as const, beats_label: "Контратака", reason: "мяч" },
    { value: "defensive" as const, label: "Оборона", about: "Защита +6%", beats: "possession" as const, beats_label: "Владение", reason: "блок" },
    { value: "counter" as const, label: "Контратака", about: "Атака и защита +3%", beats: "attacking" as const, beats_label: "Атака", reason: "пространство" },
  ],
  formations: [{ value: "4-3-3", label: "4-3-3", attack: 0, defense: 0 }, { value: "3-4-3", label: "3-4-3", attack: 4, defense: -4 }],
};

const base: ManagerView = {
  enabled: true, has_player: true, balance: 5000, level: 4, market_open: false, my_value: 3_500_000, my_rating: 70, my_trend_pct: 12,
  season: { key: "2026-W43", phase: "preseason", transfers_open: true, preseason_ends_at: "2026-10-21T21:00:00Z", first_round_at: "2026-10-22T10:00:00Z", slots: ["13:00", "17:00", "21:00"], rounds: 15 },
  pyramid: [
    { division: 1, name: "Дивизион 1", clubs: 0, capacity: 16, grant: 120_000_000, rating: 80 },
    { division: 2, name: "Дивизион 2", clubs: 3, capacity: null, grant: 70_000_000, rating: 77 },
  ],
  rules: {
    found_cost: 1500, min_level: 3, max_live: 5, squad_max: 22, live_wage_max: 3000, wage_eur_per_coin: 1000, contract_seasons: [1, 2, 3],
    league_size: 16, promote: 2, place_rewards: [1000, 600, 300], place_budget: [3_000_000, 2_000_000, 1_000_000], rounds: 15, divisions: 2,
    promotion_bonus_pct: 50, parachute_pct: 33, tactics: TACTICS,
  },
  club: null, contract: null, offers: [], league: null,
  shop: {
    cosmetics: [
      { code: "symbol_ball", kind: "symbol", name: "Мяч", value: "⚽", coins: 0, stars: 0, owned: false, usable: true },
      { code: "symbol_lion", kind: "symbol", name: "Лев", value: "🦁", coins: 1500, stars: 20, owned: false, usable: false },
    ],
    palette: ["#1f8a4c", "#c62828"], merch_items: [], my_merch: [], pro_stars: 149, pro_days: 30, passes: [],
  },
};

const contract: ManagerContract = {
  id: 5, user_id: 2, kind: "sign", status: "active", fee: 0, wage: 600, wage_eur: 600_000, seasons_total: 2, seasons_left: 2, club_agreed: true,
  player_agreed: true, matches_played: 0, goals: 0, assists: 0, earned: 0, player_name: "Мария Гол", owner_name: "Маша",
  position: "CB", rating: 71, value: 4_500_000, club_name: "Ночные Совы", club_owner: "Dev",
};

const club: ManagerClub = {
  id: 1, name: "Ночные Совы", formation: "4-3-3", style: "possession", budget: 2_500_000, division: 2, division_name: "Дивизион 2",
  playing: false, trade_locked: false, seasons_played: 0, titles: 0, best_division: 2,
  base: { level: 5, stadium: 3, marketing: 2, shop: 0, matchday_pct: 4, discount_pct: 0, capacity: 9000 },
  next_grant: { grant: 2_000_000, bonus: 300_000, bonus_raw: 300_000, total: 2_300_000 }, ticket_per_home_match: 62_000,
  squad: {
    rating: 60, kids: 8, bench: [], formation: "4-3-3",
    xi: [
      { slot: "GK", kind: "kid", name: "А. Новиков", position: "GK", rating: 54 },
      { slot: "DEF2", kind: "live", name: "Мария Гол", position: "CB", rating: 71, user_id: 2, owner_name: "Маша", value: 4_500_000 },
      { slot: "MID2", kind: "academy", name: "Свой Воспитанник", position: "CM", rating: 64, value: 1_000_000, photo: "players/kid.webp" },
      { slot: "FWD2", kind: "own", name: "Виктор", position: "ST", rating: 74, user_id: 1, value: 9_800_000 },
    ],
  },
  contracts: [contract], offers_sent: [], incoming: [], npcs: [], wages_per_season: 600_000, loan_due: 0, free_budget: 3_900_000, squad_value: 15_300_000, live_count: 1,
  next_match: null,
  academy_card_id: null, kit_sponsor: null, academy_options: [{ card_id: 9, name: "Свой Воспитанник", position: "CM", rating: 64 }],
  look: LOOK, owned_cosmetics: [], stadium_name: null, pro: false, pro_until: null, merch: { sold: 0, eur_season: 0, cap_eur: 15_000_000 },
};

const league: ManagerLeague = {
  id: 3, season_key: "2026-W43", division: 2, division_name: "Дивизион 2", status: "active", rounds_played: 3, total_rounds: 15,
  next_round_at: "2026-10-22T10:00:00Z", rounds: [], players: [], champion: null,
  table: [
    { team_index: 0, played: 3, won: 3, drawn: 0, lost: 0, gf: 6, ga: 1, points: 9, name: "Ястребы", owner_name: "Коля", club_id: 7,
      is_mine: false, is_live: true, zone: "up" },
    { team_index: 1, played: 3, won: 2, drawn: 0, lost: 1, gf: 4, ga: 2, points: 6, name: "Ночные Совы", owner_name: "Dev", club_id: 1,
      is_mine: true, is_live: true, zone: "up" },
  ],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ManagerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("eur", () => {
  it("formats club money like Transfermarkt", () => {
    expect(eur(3_500_000)).toBe("€3,5 млн");
    expect(eur(160_000_000)).toBe("€160 млн");
    expect(eur(12_000_000)).toBe("€12 млн");
    expect(eur(150_000)).toBe("€150 тыс");
  });
});

describe("ManagerPage", () => {
  beforeEach(() => {
    fetchManagerDepth.mockImplementation(async () => depthOf(DEPTH_PLAYERS));
    [fetchManager, fetchManagerMarket, fetchManagerCatalog, fetchManagerPopular, fetchManagerClubCard, foundManagerClub, offerManagerContract,
      respondManagerOffer, signManagerNpc, buyManagerCosmetic, buyManagerMerch, updateManagerClub, renewManagerContract, extendManagerNpc]
      .forEach((f) => f.mockReset());
    fetchManagerPopular.mockResolvedValue({ clubs: [] });
  });

  it("founds a club for the configured price", async () => {
    fetchManager.mockResolvedValue(base);
    foundManagerClub.mockResolvedValue({ ...base, club });
    renderPage();
    // The window lives in the hero as a light; its details are on «Трансферы».
    expect(await screen.findByLabelText("Трансферное окно открыто")).toBeInTheDocument();
    expect(screen.queryByTestId("season-banner")).toBeNull();
    const button = await screen.findByRole("button", { name: /Основать за 1/ });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Название клуба"), { target: { value: "Ночные Совы" } });
    fireEvent.click(button);
    await waitFor(() => expect(foundManagerClub).toHaveBeenCalledWith("Ночные Совы"));
    expect(await screen.findByTestId("squad-depth")).toBeInTheDocument();
  });

  it("shows the squad once — the depth pitch and every contract — and the budget breakdown", async () => {
    fetchManager.mockResolvedValue({ ...base, club });
    renderPage();
    const deals = await screen.findByTestId("depth-deals");
    expect(deals).toHaveTextContent("Мой игрок");
    expect(deals).toHaveTextContent("Академия");
    // No second pitch: the depth chart is the squad.
    expect(screen.getByTestId("depth-pitch")).toBeInTheDocument();
    expect(screen.queryByTestId("pitch")).toBeNull();
    fireEvent.click(within(screen.getByTestId("contract-own:1")).getByRole("button"));
    expect(await screen.findByTestId("contract-open")).toHaveTextContent("€9,8 млн");
    expect(screen.getByText(/8 мест пустует/)).toBeInTheDocument();
    // The top is the match day: the club in one line with its budget, then what comes next.
    expect(screen.getByTestId("matchday")).toHaveTextContent(club.name);
    expect(screen.getByTestId("matchday-budget")).toHaveTextContent("€");
    expect(screen.getByTestId("matchday-next")).toHaveTextContent(/Первый тур/);
    // «Клуб»: Состав · Тренер · Лига · Стиль (no «Финансы» — the budget is in «Кабинет»).
    const subs = screen.getByTestId("club-subtabs");
    expect([...subs.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Состав", "Тренер", "Лига", "Стиль"]);
    fireEvent.click(screen.getByRole("button", { name: "Лига" }));
    expect(screen.getByTestId("pyramid")).toBeInTheDocument();
  });

  it("a newcomer sees one screen: no tabs, the steps and the rules folded", async () => {
    fetchManager.mockResolvedValue(base);
    renderPage();
    expect(await screen.findByTestId("found-club")).toBeInTheDocument();
    expect(screen.queryByTestId("manager-tabs")).toBeNull();
    // The same bar as a club's: the avatar with the window light and the mode's name.
    expect(screen.getByTestId("hero-transfers")).toHaveTextContent("Менеджер");
    expect(screen.queryByText(/До 5 «Моих игроков»|«Моих игроков» других пользователей/)).toBeNull();
    fireEvent.click(screen.getByTestId("found-rules"));
    expect(screen.getByText(/«Моих игроков» других пользователей/)).toBeInTheDocument();
  });

  it("four tabs; «Персонал» stays shut until the club has played, «Я игрок» is in «Трансферы»", async () => {
    fetchManager.mockResolvedValue({ ...base, club });
    renderPage();
    const tabs = await screen.findByTestId("manager-tabs");
    expect([...tabs.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Клуб", "Трансферы", "Кабинет", "🔒 Персонал"]);
    fireEvent.click(screen.getByTestId("tab-staff"));
    expect(screen.getByTestId("staff-locked")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tab-transfers"));
    expect(screen.getByRole("button", { name: /Я игрок/ })).toBeInTheDocument();
  });

  it("a club with seasons behind it has «Персонал» open", async () => {
    fetchManager.mockResolvedValue({ ...base, club: { ...club, seasons_played: 2 } });
    renderPage();
    fireEvent.click(await screen.findByTestId("tab-staff"));
    expect(screen.queryByTestId("staff-locked")).toBeNull();
  });

  it("a club out of this season's leagues still waits for the common window", async () => {
    fetchManager.mockResolvedValue({
      ...base, season: { ...base.season, phase: "season", transfers_open: false }, club: { ...club, playing: false, trade_locked: true },
    });
    renderPage();
    expect(await screen.findByLabelText("Трансферное окно закрыто")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("hero-transfers"));
    // The avatar in the tabs' bar opens the window's sheet.
    expect(await screen.findByTestId("window-sheet")).toBeInTheDocument();
    expect(await screen.findByText(/Твой клуб сыграет со следующего сезона/)).toBeInTheDocument();
    expect(screen.queryByText("Межсезонье")).toBeNull();
    expect(screen.queryByText("Трансферное окно открыто")).toBeNull();
  });

  it("buys a player of another club with a transfer fee", async () => {
    fetchManager.mockResolvedValue({ ...base, club: { ...club, budget: 30_000_000 } });
    fetchManagerMarket.mockResolvedValue({
      players: [{
        user_id: 9, player_name: "Пётр Сейв", owner_name: "Петя", position: "GK", rating: 70, level: 5, value: 16_000, trend_pct: 5,
        is_friend: false, looking: false, offered: false, club: { name: "Ястребы", seasons_left: 2, on_loan: false, division: 2 },
      }],
    });
    offerManagerContract.mockResolvedValue({ ...base, club });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Трансферы" }));
    expect(await screen.findByText("▲ +5%")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Купить или арендовать" }));
    fireEvent.click(screen.getByRole("button", { name: "2 сезона" }));
    fireEvent.click(screen.getByRole("button", { name: "Отправить предложение" }));
    await waitFor(() => expect(offerManagerContract).toHaveBeenCalledWith({ user_id: 9, subject: "player", wage: 1000, seasons: 2, fee: 16_000, kind: "transfer" }));
  });

  it("loans a catalog footballer", async () => {
    fetchManager.mockResolvedValue({ ...base, club });
    fetchManagerCatalog.mockResolvedValue({
      players: [{
        player_id: 77, name: "Каталожный Форвард", position: "ST", rating: 68, club: "ФК", country: "", value: 2_400_000, wage: 240_000,
        wage_now: 240_000, loan_fee: 480_000, sell_back: 1_200_000, taken_by: null, mine: false,
      }],
      max_rating: 70, more: true,
    });
    openManagerTalk.mockResolvedValue({
      id: 5, subject: "npc", ref_id: 77, status: "open", turn: "club", round: 1, rounds: 5, terms: { kind: "loan", seasons: 1, wage: 360_000 },
      ask: { wage: 360_000 }, mood: 60, patience: 4, history: [], clauses: [], version: 1, deadline: null, side: "club", my_turn: true,
      club: null, who: { name: "Агент", kind: "agent", user: false }, coins: false, last_word: false,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Трансферы" }));
    fireEvent.click(screen.getByRole("button", { name: /Футболисты/ }));
    // By default: what the budget pays for on loan, free ones, the strongest first.
    await waitFor(() => expect(fetchManagerCatalog).toHaveBeenCalledWith(
      { line: null, q: "", afford: "loan", sort: "rating", freeOnly: true }, 0,
    ));
    expect(await screen.findByTestId("catalog")).toHaveTextContent("до рейтинга 70");
    fireEvent.click(screen.getByRole("button", { name: "Показать ещё" }));
    await waitFor(() => expect(fetchManagerCatalog).toHaveBeenCalledWith(expect.objectContaining({ afford: "loan" }), 1));
    fireEvent.click(screen.getByRole("button", { name: "Дешёвые" }));
    await waitFor(() => expect(fetchManagerCatalog).toHaveBeenCalledWith(expect.objectContaining({ sort: "cheap" }), 0));
    fireEvent.click((await screen.findAllByText("Каталожный Форвард"))[0]);
    fireEvent.click(screen.getByRole("button", { name: /Аренда · €480 тыс/ }));
    // A deal opens «Переговоры» with the footballer's agent instead of signing at once.
    await waitFor(() => expect(openManagerTalk).toHaveBeenCalledWith({ subject: "npc", ref_id: 77, kind: "loan", terms: { seasons: 1 } }));
    expect(signManagerNpc).not.toHaveBeenCalled();
  });

  it("shows the league with zones and the pyramid, opens a club card and buys its merch", async () => {
    fetchManager.mockResolvedValue({ ...base, club, league });
    const card = {
      id: 7, name: "Ястребы", owner_name: "Коля", division: 2, division_name: "Дивизион 2", titles: 1, seasons_played: 3, look: LOOK,
      stadium_name: "Ястреб Арена", pro: true, rating: 66, fans: 4, is_mine: false, xi: [],
      merch: [{ code: "scarf", name: "Шарф", emoji: "🧣", coins: 200, eur: 300_000, bought: false }],
    };
    fetchManagerClubCard.mockResolvedValue(card);
    buyManagerMerch.mockResolvedValue({ ...card, fans: 5, merch: [{ ...card.merch[0], bought: true }] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Лига" }));
    expect(screen.getByTestId("pyramid")).toHaveTextContent("Дивизион 2 · ты");
    fireEvent.click(screen.getByText(/👤 Ястребы/));
    expect(await screen.findByText("🏟 Ястреб Арена")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Шарф/ }));
    await waitFor(() => expect(buyManagerMerch).toHaveBeenCalledWith(7, "scarf"));
  });

  it("shows my club's substitutions under a played match", async () => {
    const played = {
      ...league,
      rounds: [{ index: 0, at: "2026-10-22T10:00:00Z", matches: [{
        home: "Ночные Совы", away: "Ястребы", mine: true, live: true, hs: 2, away_score: 1, goals: [],
        subs: [
          { minute: 60, in: "Свежий Пётр", out: "Уставший Иван", home: true },
          { minute: 65, in: "Чужой Запасной", out: "Чужой Игрок", home: false },
        ],
      }] }],
    };
    fetchManager.mockResolvedValue({ ...base, club, league: played });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Лига" }));
    const subs = screen.getByTestId("match-subs");
    expect(subs).toHaveTextContent("60′ Свежий Пётр ← Уставший Иван");
    expect(subs).not.toHaveTextContent("Чужой");
  });

  it("buys a style item for coins", async () => {
    fetchManager.mockResolvedValue({ ...base, club });
    buyManagerCosmetic.mockResolvedValue({ ...base, club });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Стиль" }));
    expect(screen.getByTestId("manager-style")).toHaveTextContent("Менеджер Pro");
    fireEvent.click(screen.getByRole("button", { name: /1500/ }));
    await waitFor(() => expect(buyManagerCosmetic).toHaveBeenCalledWith("symbol_lion"));
  });

  it("offers its player a new contract and extends a loan that ends", async () => {
    const npc = {
      id: 31, player_id: 77, name: "Очень Длинное Имя Арендованного Вратаря", position: "GK", rating: 66, kind: "loan" as const, auto: true,
      seasons_left: 0, wage: 200_000, goals: 0, value: 2_000_000, sell_back: 1_000_000, loan_fee: 400_000,
    };
    const view = { ...base, club: { ...club, npcs: [npc] } };
    fetchManager.mockResolvedValue(view);
    renewManagerContract.mockResolvedValue(view);
    extendManagerNpc.mockResolvedValue(view);
    fetchManagerDepth.mockResolvedValue(depthOf([...DEPTH_PLAYERS,
      row({ key: "npc:31", kind: "npc_loan", label: "Аренда", name: npc.name, position: "GK", line: "GK", rating: 66, ref: 31, seasons_left: 0, loan: true })]));
    renderPage();
    // Every contract is a row of «Контракты»: tap it for its buttons.
    fireEvent.click(within(await screen.findByTestId("contract-live:5")).getByRole("button"));
    fireEvent.click(await screen.findByRole("button", { name: /Новый контракт/ }));
    // Not shorter than the 2 seasons left.
    expect(within(screen.getByTestId("renew-form")).getByRole("button", { name: "1 сезон" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Предложить новый контракт" }));
    await waitFor(() => expect(renewManagerContract).toHaveBeenCalledWith(5, 600, 3));
    // The position stays visible next to a long name.
    expect(screen.getByText("Очень Длинное Имя Арендованного Вратаря")).toHaveClass("truncate");
    fireEvent.click(within(screen.getByTestId("contract-npc:31")).getAllByRole("button")[0]);
    fireEvent.click(await screen.findByRole("button", { name: /Продлить/ }));
    fireEvent.click(screen.getByRole("button", { name: /Продлить аренду · €400 тыс/ }));
    await waitFor(() => expect(extendManagerNpc).toHaveBeenCalledWith(31, 1));
  });

  it("answers its club's new contract as a player", async () => {
    const offer: ManagerContract = { ...contract, id: 8, kind: "renew", status: "offered", player_agreed: false, seasons_total: 3, seasons_left: 3 };
    fetchManager.mockResolvedValue({ ...base, offers: [offer] });
    respondManagerOffer.mockResolvedValue({ ...base });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Я игрок/ }));
    expect(screen.getByText(/новый контракт с твоим клубом/)).toBeInTheDocument();
    expect(screen.queryByText(/ждём ответ твоего клуба/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Согласен" }));
    await waitFor(() => expect(respondManagerOffer).toHaveBeenCalledWith(8, true));
  });

  it("shows my value with the trend and accepts an incoming offer as a player", async () => {
    const offer: ManagerContract = { ...contract, id: 7, status: "offered", player_agreed: false, club_name: "Ястребы", club_owner: "Коля" };
    fetchManager.mockResolvedValue({ ...base, offers: [offer] });
    respondManagerOffer.mockResolvedValue({ ...base, contract: { ...offer, status: "active" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Я игрок/ }));
    expect(screen.getByTestId("my-value")).toHaveTextContent("€3,5 млн");
    expect(screen.getByTestId("my-value")).toHaveTextContent("▲ +12%");
    fireEvent.click(screen.getByRole("button", { name: "Согласен" }));
    await waitFor(() => expect(respondManagerOffer).toHaveBeenCalledWith(7, true));
    expect(await screen.findByText("Менеджер Коля")).toBeInTheDocument();
  });

  it("the head coach owns the tactics: the president sees them read-only", async () => {
    const coach = {
      trait: "iron", name: "Петрович", nation: "Железный", title: "Дисциплина", emoji: "🛡️", about: "Сначала не пропустить.",
      quote: "Ноль в своих воротах — уже половина победы.", auto: true, formation: "4-1-4-1", style: "Оборона",
      ask: { line: "FWD", text: "Нужен нападающий: в старте играет воспитанник" },
    };
    fetchManager.mockResolvedValue({
      ...base,
      club: {
        ...club, coach,
        next_match: {
          opponent: "Ястребы", owner_name: "Коля", rating: 66, home: true, at: null, style: "defensive", formation: "5-3-2",
          edge: "win", mods: { FWD: 10, MID: 6, DEF: 0, GK: 0 },
        },
      },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Тренер" }));
    const panel = await screen.findByTestId("coach-panel");
    expect(panel).toHaveTextContent("Петрович");
    expect(screen.queryByTestId("tactics")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ставлю сам" })).not.toBeInTheDocument();
    expect(updateManagerClub).not.toHaveBeenCalled();
  });

  it("two academy places, each with its own pick", async () => {
    const options = [{ card_id: 11, name: "Воспитанник А", position: "CB", rating: 55 }, { card_id: 12, name: "Воспитанник Б", position: "CM", rating: 54 }];
    fetchManager.mockResolvedValue({ ...base, club: { ...club, academy_options: options, academy_card_id: 11, academy_card_ids: [11, null] } });
    updateManagerClub.mockResolvedValue({ ...base, club });
    renderPage();
    expect(await screen.findByText("Место 2")).toBeInTheDocument();
    // The empty second place stays folded; opened, it lists only the card not taken by the first.
    expect(screen.queryByText("Воспитанник Б")).toBeNull();
    fireEvent.click(screen.getByText("Выбрать"));
    fireEvent.click(screen.getByText("Воспитанник Б"));
    await waitFor(() => expect(updateManagerClub.mock.calls.map((c) => c[0])).toContainEqual({ academy_card_id: 12, academy_slot: 2 }));
  });

  it("draws card photos on the squad's cards", async () => {
    fetchManager.mockResolvedValue({ ...base, club });
    const { container } = renderPage();
    await screen.findByTestId("depth-deals");
    expect(container.querySelector('img[src$="players/kid.webp"]')).not.toBeNull();
  });
});
