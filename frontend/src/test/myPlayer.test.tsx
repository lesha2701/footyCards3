import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MyPlayer, MyPlayerView } from "@/api/myPlayer";
import MyPlayerPage from "@/pages/MyPlayerPage";

const fetchMyPlayer = vi.fn<() => Promise<MyPlayerView>>();
const createMyPlayer = vi.fn();
const trainMyPlayer = vi.fn();
const buyMyPlayerCosmetic = vi.fn();
const setMyPlayerSkill = vi.fn();
const ackMyPlayerLevelUp = vi.fn();
const fetchMyPlayerDuels = vi.fn();
const playMyPlayerDuel = vi.fn();
const fetchStaffCandidates = vi.fn();
const hireStaff = vi.fn();
const startMyPlayerTraining = vi.fn();
const finishMyPlayerTraining = vi.fn();
vi.mock("@/api/myPlayer", async (orig) => ({
  ...(await orig<typeof import("@/api/myPlayer")>()),
  fetchMyPlayer: () => fetchMyPlayer(),
  createMyPlayer: (...args: unknown[]) => createMyPlayer(...args),
  trainMyPlayer: (...args: unknown[]) => trainMyPlayer(...args),
  buyMyPlayerCosmetic: (...args: unknown[]) => buyMyPlayerCosmetic(...args),
  setMyPlayerSkill: (...args: unknown[]) => setMyPlayerSkill(...args),
  ackMyPlayerLevelUp: () => ackMyPlayerLevelUp(),
  fetchMyPlayerDuels: () => fetchMyPlayerDuels(),
  playMyPlayerDuel: (...args: unknown[]) => playMyPlayerDuel(...args),
  fetchStaffCandidates: (...args: unknown[]) => fetchStaffCandidates(...args),
  hireStaff: (...args: unknown[]) => hireStaff(...args),
  startMyPlayerTraining: (...args: unknown[]) => startMyPlayerTraining(...args),
  finishMyPlayerTraining: (...args: unknown[]) => finishMyPlayerTraining(...args),
}));

const staff: NonNullable<MyPlayerView["staff"]> = {
  enabled: true, week: "2026-W50", unpaid_wages: 0, offpro_pct: 50, massage_ready: false,
  posts: [
    { code: "fitness", name: "Фитнес-тренер", emoji: "🏋️", about: "Свежесть быстрее", member: null },
    { code: "massage", name: "Массажист", emoji: "💆", about: "Массаж раз в день", member: null },
    { code: "nutrition", name: "Диетолог", emoji: "🥗", about: "Больше опыта", member: null },
    { code: "technique", name: "Тренер по технике", emoji: "🎯", about: "Шире зона", member: null },
  ],
  intensities: [
    { code: "recovery", name: "Восстановление", hint: "" }, { code: "normal", name: "Обычная", hint: "" },
    { code: "intense", name: "Интенсивная", hint: "" },
  ],
  intensity: { recovery_xp_pct: 50, intense_xp_pct: 160, recovery_fresh_pct: 250, intense_fresh: 15, intense_risk_pct: 12, micro_injury_fresh: 20 },
  peak: { days: 5, rating: 1, active: false, left: 2 },
};

const player: MyPlayer = {
  name: "Тест Игрок", number: 9, position: "ST", category: "FWD",
  appearance: { skin: 1, hair: 2, hair_color: 0, beard: 1, eye_color: 2, kit: 3, kit_pattern: 1 },
  attributes: { atk: 68, def: 36 },
  rating: 52, attack_rating: 68, defense_rating: 36, tier: "bronze", tier_label: "Бронза", key_attr: "atk",
};

const baseView: MyPlayerView = {
  enabled: true, balance: 5000, player: null, xp: 0, level: 1, xp_into_level: 0, xp_for_next: 100, xp_today: 0,
  xp_daily_cap: 200, xp_per_reward: 10, xp_career_match: 15, xp_stratego_match: 15, xp_player_career_match: 15, xp_bonus_pct: 0,
  points_available: 0, points_per_level: 4, level_seen: 1, level_up: null,
  rating_cap: 88, at_rating_cap: false, tier_thresholds: [65, 75, 85],
  appearance_options: { skin: 6, hair: 14, hair_color: 7, beard: 5, eye_color: 6, kit: 10, kit_pattern: 4 },
  attr_labels: { atk: "Атака", def: "Защита" },
  next_tier_at: null,
  skill: null,
  training: {
    done_today: false, can_train: true, extra_credits: 0, extra_bought_today: 0, extra_max: 3, extra_left_today: 3,
    extra_coins_price: 300, extra_stars_price: 15, xp_base: 20, xp_per_hit: 15, max_hits: 3,
    drill: { code: "tackle", name: "Отбор мяча", hint: "Подкат вовремя" },
    streak: 3, streak_days: 7, streak_tokens: 1, streak_left: 4, freshness_bonus: 20,
  },
  cosmetics: {
    owned: [], accessory: null, background: null, effect: null, hair: null, celebration: null,
    catalog: [
      { code: "headband", kind: "accessory", name: "Повязка на голову", price: 300, stars_price: 0, owned: false },
      { code: "fx_fire", kind: "effect", name: "Эффект «Пламя»", price: 0, stars_price: 75, owned: false },
    ],
  },
  freshness: { value: 64, penalty: 2, max_penalty: 5, regen_per_hour: 2, regen_bonus: 0, per_match: 12, training: 20 },
  role_change: { coins_price: 25000, stars_price: 300 },
  trophies: [],
  attention: { create: false, level_up: false, points: false, training: true, income: false, career_offers: false },
  countries: ["Испания", "Россия"],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MyPlayerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("MyPlayerPage", () => {
  beforeEach(() => {
    fetchMyPlayer.mockReset();
    createMyPlayer.mockReset();
    trainMyPlayer.mockReset();
    buyMyPlayerCosmetic.mockReset();
    setMyPlayerSkill.mockReset();
  });

  it("walks through the constructor and creates the player", async () => {
    fetchMyPlayer.mockResolvedValue(baseView);
    createMyPlayer.mockResolvedValue({ ...baseView, player });
    renderPage();
    expect(await screen.findByText("Создай своего игрока")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Дреды" }));
    fireEvent.click(screen.getByRole("button", { name: "Зелёные" }));
    fireEvent.click(screen.getByRole("button", { name: "Дальше" }));
    fireEvent.click(screen.getByRole("button", { name: "Дальше" }));
    const create = screen.getByRole("button", { name: "Создать игрока" });
    expect(create).toBeDisabled(); // no name yet
    fireEvent.change(screen.getByPlaceholderText("Например, А. Иванов"), { target: { value: "Тест Игрок" } });
    fireEvent.click(screen.getByRole("button", { name: "CAM" }));
    fireEvent.click(create);
    await waitFor(() => expect(createMyPlayer).toHaveBeenCalled());
    expect(createMyPlayer.mock.calls[0][0]).toMatchObject({ name: "Тест Игрок", position: "CAM", appearance: { hair: 9, eye_color: 3 } });
    expect(await screen.findByTestId("my-player-card")).toBeInTheDocument();
  });

  it("spends attribute points and shows the new frame on a tier change", async () => {
    fetchMyPlayer.mockResolvedValue({
      ...baseView, player, level: 3, points_available: 8, next_tier_at: 65,
    });
    trainMyPlayer.mockResolvedValue({
      ...baseView, level: 3, points_available: 3,
      player: { ...player, rating: 65, tier: "silver", tier_label: "Серебро", attributes: { atk: 73, def: 36 } },
    });
    renderPage();
    expect(await screen.findByText("Уровень 3")).toBeInTheDocument();
    expect(screen.getByText("★ главная для ST")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+5 Атака" }));
    await waitFor(() => expect(trainMyPlayer).toHaveBeenCalledWith("atk", 5));
    expect(await screen.findByText("Нажми, чтобы продолжить")).toBeInTheDocument();
  });

  it("buys a cosmetic in the style tab and assigns a skill like a card", async () => {
    const skill = {
      enabled: true, code: null, name: null, icon: null, level: 0, level_label: null, upgrade: null,
      assign_token_cost: 1, assign_coin_cost: 0, replace_token_cost: 1, replace_coin_cost: 300,
      tokens: { sniper: 1 },
      options: [{ code: "sniper", name: "Снайпер", icon: "🎯", effect: "Точнее бьёт", bonus_phrase: "" }],
    };
    fetchMyPlayer.mockResolvedValue({ ...baseView, player, level: 10, skill });
    buyMyPlayerCosmetic.mockResolvedValue({ ...baseView, player: { ...player, accessory: "headband" }, level: 10, skill });
    setMyPlayerSkill.mockResolvedValue({
      ...baseView, player, level: 10, skill: { ...skill, code: "sniper", name: "Снайпер", level: 1, level_label: "I" },
    });
    renderPage();
    // Only «Назначить навык» until it is pressed; then the list.
    expect(screen.queryByRole("button", { name: "Назначить" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Назначить навык" }));
    fireEvent.click(screen.getByRole("button", { name: "Назначить" }));
    await waitFor(() => expect(setMyPlayerSkill).toHaveBeenCalled());
    expect(setMyPlayerSkill.mock.calls[0][0]).toBe("sniper");
    // Assigned: just the chosen skill.
    expect(await screen.findByTestId("skill-current")).toHaveTextContent("Снайпер");
    expect(screen.queryByRole("button", { name: "Заменить" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Стиль/ }));
    fireEvent.click(await screen.findByRole("button", { name: /300/ }));
    await waitFor(() => expect(buyMyPlayerCosmetic).toHaveBeenCalled());
    expect(buyMyPlayerCosmetic.mock.calls[0][0]).toBe("headband");
  });

  it("offers extra trainings for coins and Stars after the free one", async () => {
    fetchMyPlayer.mockResolvedValue({
      ...baseView, player, training: { ...baseView.training, done_today: true, can_train: false, extra_left_today: 2 },
    });
    renderPage();
    expect(await screen.findByTestId("extra-training")).toHaveTextContent("2/3");
    expect(screen.getByRole("button", { name: /300/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "⭐ 15" })).toBeEnabled();
  });

  it("shows the drill of the day, the streak and freshness", async () => {
    fetchMyPlayer.mockResolvedValue({ ...baseView, player });
    renderPage();
    expect(await screen.findByText("Отбор мяча")).toBeInTheDocument();
    expect(screen.getByTestId("training-streak")).toHaveTextContent(/🔥 3\s*дня подряд/);
    expect(screen.getByTestId("training-streak")).toHaveTextContent("ещё 4 → +1 жетон навыка");
    expect(screen.getByTestId("freshness")).toHaveTextContent("−2 к рейтингу");
    // Details of the XP sources hide behind «?».
    expect(screen.queryByTestId("level-info")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Как получать опыт" }));
    expect(screen.getByTestId("level-info")).toBeInTheDocument();
  });

  it("hires a resident into the staff and shows today's list", async () => {
    fetchMyPlayer.mockResolvedValue({ ...baseView, player, staff, points_available: 2, attention: { ...baseView.attention, points: true } });
    fetchStaffCandidates.mockResolvedValue([{
      resident_id: 5, name: "Ольга", title: "массажист", icon: "💆‍♀️", image_path: null, rarity: "epic", fits: true, wage: 600,
      effects: { massage_fresh: 20, massage_injury_cut: 30 }, busy_post: null,
    }]);
    const member = {
      resident_id: 5, gone: false, working: true, name: "Ольга", title: "массажист", icon: "💆‍♀️", image_path: null,
      rarity: "epic" as const, fits: true, paid: true, wage: 600, effects: { massage_fresh: 20, massage_injury_cut: 30 },
    };
    hireStaff.mockResolvedValue({
      ...baseView, player, balance: 4400, staff: {
        ...staff, massage_ready: true, posts: staff.posts.map((p) => (p.code === "massage" ? { ...p, member } : p)),
      },
    });
    renderPage();
    expect(await screen.findByTestId("today-panel")).toHaveTextContent("Очков не распределено: 2");
    expect(screen.getByTestId("match-rating")).toHaveTextContent("50"); // 52 − 2 fatigue
    expect(screen.getByTestId("today-hire")).toBeInTheDocument();
    expect(screen.getByTestId("attr-hint-atk")).toHaveTextContent("чаще забиваешь");
    fireEvent.click(screen.getByTestId("staff-post-massage"));
    fireEvent.click(await screen.findByRole("button", { name: /600/ }));
    await waitFor(() => expect(hireStaff).toHaveBeenCalledWith("massage", 5));
    expect(await screen.findByTestId("staff-massage")).toBeInTheDocument();
    expect(screen.getByTestId("staff-circle")).toHaveTextContent("работают 1/4");
    expect(screen.getByTestId("today-massage")).toBeInTheDocument();
  });

  it("celebrates a new level once and acknowledges it", async () => {
    fetchMyPlayer.mockResolvedValue({
      ...baseView, player, level: 4, points_available: 6, level_up: { from_level: 2, to_level: 4, points: 8 },
    });
    ackMyPlayerLevelUp.mockResolvedValue({ ...baseView, player, level: 4, level_seen: 4, points_available: 6 });
    renderPage();
    expect(await screen.findByRole("dialog", { name: "Новый уровень" })).toHaveTextContent(/\+8\s*очков характеристик/);
    fireEvent.click(screen.getByRole("button", { name: "Распределить" }));
    await waitFor(() => expect(ackMyPlayerLevelUp).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Новый уровень" })).not.toBeInTheDocument());
  });

  it("tries an item on the hero card in the wardrobe and sells effects for Stars", async () => {
    fetchMyPlayer.mockResolvedValue({ ...baseView, player });
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: /Стиль/ }));
    expect(screen.getByRole("button", { name: "⭐ 75" })).toBeInTheDocument();
    const hero = screen.getAllByTestId("my-player-card")[0];
    expect(hero.querySelector("[data-testid='card-effect-fx_fire']")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Примерить: Эффект «Пламя»" }));
    expect(hero.querySelector("[data-testid='card-effect-fx_fire']")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Сбросить" }));
    expect(hero.querySelector("[data-testid='card-effect-fx_fire']")).toBeNull();
  });

  it("challenges a friend to a duel and replays it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const friend = { ...player, name: "Друг", position: "CB", category: "DEF" as const };
    const duels = {
      enabled: true, left_today: 5, per_day: 5, reward_win: 30, reward_draw: 10, xp: 10, attacks: 1,
      friends: [{ user_id: 7, user_name: "Петя", level: 3, player: friend }], recent: [],
    };
    fetchMyPlayer.mockResolvedValue({ ...baseView, player });
    fetchMyPlayerDuels.mockResolvedValue(duels);
    playMyPlayerDuel.mockResolvedValue({
      balance: 5030,
      duels: { ...duels, left_today: 4 },
      duel: {
        id: 1, created_at: "2026-10-16T10:00:00Z", as_challenger: true, opponent_user_id: 7, opponent_name: "Петя",
        my_goals: 1, opp_goals: 0, result: "win", reward_coins: 30,
        events: [{ n: 1, side: "me", outcome: "goal" }, { n: 1, side: "opp", outcome: "save" }],
        me: { ...player, match_rating: 52 }, opp: { ...friend, match_rating: 52 },
      },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: /Карьера/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Вызвать" }));
    await waitFor(() => expect(playMyPlayerDuel).toHaveBeenCalledWith(7));
    await vi.advanceTimersByTimeAsync(1500);
    expect(await screen.findByText("Победа")).toBeInTheDocument();
    expect(screen.getByTestId("duel-score")).toHaveTextContent("1:0");
    expect(screen.getByText("+30 монет")).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("premium hairstyles", () => {
  it("draws the Neymar, Ronaldo and Pogba styles instead of the free hair", async () => {
    const { default: PlayerAvatar } = await import("@/components/myPlayer/PlayerAvatar");
    const base = { skin: 0, hair: 1, hair_color: 0, beard: 0, eye_color: 0, kit: 0, kit_pattern: 0 };
    const { container, rerender } = render(<PlayerAvatar appearance={base} />);
    expect(container.querySelector("[id^='ney']")).not.toBeNull();  // gradients always defined
    for (const hair of [14, 15, 16]) {
      rerender(<PlayerAvatar appearance={{ ...base, hair }} accessory="aviators" />);
      expect(container.innerHTML).toContain(hair === 15 ? "#241811" : hair === 14 ? "url(#ney" : "url(#pog");
    }
  });
  it("trains on the chosen load and shows the coach's report", async () => {
    fetchMyPlayer.mockResolvedValue({ ...baseView, player, staff });
    startMyPlayerTraining.mockResolvedValue({ max_hits: 3, min_seconds: 4, drill: "tackle" });
    finishMyPlayerTraining.mockResolvedValue({
      ...baseView, player, staff, training_xp: 104,
      training_report: {
        intensity: "intense", hits: 0, xp: 104, fresh_before: 64, fresh_after: 29, micro_injury: true, streak: 4,
        peak: { days: 5, rating: 1, active: false, left: 1 },
      },
    });
    renderPage();
    expect(await screen.findByTestId("peak-form")).toHaveTextContent("пик через 2 дн.");
    fireEvent.click(screen.getByRole("button", { name: /Интенсивная/ }));
    expect(screen.getByTestId("training-load")).toHaveTextContent("риск микротравмы 12%");
    fireEvent.click(screen.getByRole("button", { name: "Начать" }));
    await waitFor(() => expect(startMyPlayerTraining).toHaveBeenCalledWith("intense", "2d"));
    // Last in the file: fake timers leave framer-motion's frame loop behind.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    for (let i = 0; i < 3; i++) {
      fireEvent.click(await screen.findByRole("button", { name: "Подкат!" }));
      await vi.advanceTimersByTimeAsync(1000);
    }
    await vi.advanceTimersByTimeAsync(5000);
    const report = await screen.findByTestId("coach-report");
    expect(report).toHaveTextContent("Микротравма");
    expect(report).toHaveTextContent("64 → 29");
    expect(screen.getByTestId("report-peak")).toHaveTextContent("До пика формы: ещё 1 день");
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
  });
});
