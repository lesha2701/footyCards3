import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ManagerScoutTrip, ManagerScoutView } from "@/api/manager";
import ScoutPanel from "@/components/manager/ScoutPanel";

const fetchManagerScouting = vi.fn<() => Promise<ManagerScoutView>>();
const sendManagerScout = vi.fn();
const signManagerScout = vi.fn();
const realManagerScout = vi.fn();
const hireManagerScoutNet = vi.fn();
const signManagerScoutNet = vi.fn();
vi.mock("@/api/manager", async (orig) => ({
  ...(await orig<typeof import("@/api/manager")>()),
  fetchManagerScouting: () => fetchManagerScouting(),
  sendManagerScout: (...a: unknown[]) => sendManagerScout(...a),
  signManagerScout: (...a: unknown[]) => signManagerScout(...a),
  realManagerScout: (...a: unknown[]) => realManagerScout(...a),
  hireManagerScoutNet: (...a: unknown[]) => hireManagerScoutNet(...a),
  signManagerScoutNet: (...a: unknown[]) => signManagerScoutNet(...a),
}));

const base: ManagerScoutView = {
  enabled: true, scout: { name: null, quality: 0, range: 10 }, home_region: "europe", free: true,
  costs: { short: 0, long: 0 }, hours: { short: 24, long: 72 }, dossiers: { short: 2, long: 3 }, real_pct: { short: 15, long: 40 },
  budget: 2_000_000, balance: 10_000, division_rating: 60, slots: 2, slots_used: 0,
  profiles: [
    { code: "young", name: "Самородок", emoji: "🌱", about: "16–17 лет" },
    { code: "ready", name: "Готовый", emoji: "💪", about: "21–23 года" },
  ],
  lengths: [{ code: "short", name: "Короткая поездка", emoji: "✈️" }, { code: "long", name: "Долгая поездка", emoji: "🧳" }],
  lines: [{ code: "GK", name: "вратарь" }, { code: "DEF", name: "защитник" }, { code: "MID", name: "полузащитник" }, { code: "FWD", name: "нападающий" }],
  regions: [
    { code: "europe", name: "Европа", emoji: "🌍", countries: [{ name: "Испания", flag: "🇪🇸" }] },
    { code: "south_america", name: "Южная Америка", emoji: "🌎", countries: [{ name: "Бразилия", flag: "🇧🇷" }] },
  ],
  trip: null, credits: {},
  stars: {
    rush: { code: "rush", name: "Срочный перелёт", emoji: "🛫", about: "сейчас", stars: 49 },
    check: { code: "check", name: "Проверка досье", emoji: "🔎", about: "точный рейтинг", stars: 39 },
  },
  traits: [], alumni: [], sold_this_season: false, window_open: true, finds: [],
  net: { max: 3, retainer: 40_000, pct: 2, seats: [], inbox: [] },
};

const report: ManagerScoutTrip = {
  id: 1, region: "south_america", region_name: "Южная Америка", country: "Бразилия", flag: "🇧🇷", line: "FWD", line_name: "нападающий",
  profile: "young", length: "short", status: "report", cost: 0, started_at: "2026-11-28T10:00:00Z", ends_at: "2026-11-29T10:00:00Z",
  diary: [], checked: false, signed: null,
  dossiers: [
    { name: "Тиаго Силва", country: "Бразилия", flag: "🇧🇷", position: "ST", age: 16, rating: null, lo: 44, hi: 52, stars: 4,
      trait: { code: "wonderkid", name: "Вундеркинд", emoji: "✨", about: "растёт быстро" } },
    { name: "Лукас Мора", country: "Бразилия", flag: "🇧🇷", position: "LW", age: 17, rating: null, lo: 46, hi: 54, stars: 2,
      trait: { code: "quiet", name: "Тихоня", emoji: "🤫", about: "без сюрпризов" } },
  ],
  real: { status: "offered", coins: 3000, player_id: 5, name: "Юный Бразилец", position: "ST", rating: 58, country: "Бразилия", photo: null, rarity: "diamond" },
};

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("ScoutPanel", () => {
  beforeEach(() => { [fetchManagerScouting, sendManagerScout, signManagerScout, realManagerScout, hireManagerScoutNet, signManagerScoutNet].forEach((f) => f.mockReset()); });

  it("sends the scout by a brief: region, country, line, profile, length", async () => {
    fetchManagerScouting.mockResolvedValue(base);
    sendManagerScout.mockResolvedValue({ ...base, trip: { ...report, status: "travel", dossiers: [], real: null, diary: ["🛫 Вылетел."], ends_at: "2099-01-01T00:00:00Z" } });
    const onTab = vi.fn();
    wrap(<ScoutPanel onError={() => {}} onTab={onTab} />);
    fireEvent.click(await screen.findByRole("button", { name: /Штате/ }));
    expect(onTab).toHaveBeenCalledWith("staff");
    fireEvent.click(screen.getByRole("button", { name: "Южная Америка" }));
    fireEvent.click(screen.getByRole("button", { name: "🇧🇷 Бразилия" }));
    fireEvent.click(screen.getByRole("button", { name: "защитник" }));
    fireEvent.click(screen.getByRole("button", { name: /Готовый/ }));
    fireEvent.click(screen.getByTestId("scout-length-long"));
    expect(screen.getByTestId("scout-length-long")).toHaveTextContent("72 ч");
    fireEvent.click(screen.getByRole("button", { name: /Отправить бесплатно/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Отправить" }));
    await waitFor(() => expect(sendManagerScout).toHaveBeenCalledWith(
      { region: "south_america", country: "Бразилия", line: "DEF", profile: "ready", length: "long" }));
    expect(await screen.findByTestId("scout-diary")).toHaveTextContent("Вылетел");
  });

  it("shows the report with rating ranges and signs one find", async () => {
    fetchManagerScouting.mockResolvedValue({ ...base, trip: report });
    signManagerScout.mockResolvedValue({ ...base, slots_used: 1, trip: { ...report, signed: 0 } });
    wrap(<ScoutPanel onError={() => {}} />);
    expect(await screen.findByText("44–52")).toBeInTheDocument();
    expect(screen.getByText("★★★★☆")).toBeInTheDocument();
    expect(screen.getByTestId("scout-report")).toHaveTextContent("Вундеркинд");
    fireEvent.click(screen.getAllByRole("button", { name: "Взять" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Подписать" }));
    await waitFor(() => expect(signManagerScout).toHaveBeenCalledWith(0));
    await waitFor(() => screen.getAllByRole("button", { name: "Взять" }).forEach((b) => expect(b).toBeDisabled()));
  });

  it("blocks signing when the scout's places are full", async () => {
    fetchManagerScouting.mockResolvedValue({ ...base, slots_used: 2, trip: report });
    wrap(<ScoutPanel onError={() => {}} />);
    expect(await screen.findByText(/Все места скаута заняты/)).toBeInTheDocument();
    screen.getAllByRole("button", { name: "Взять" }).forEach((b) => expect(b).toBeDisabled());
  });

  it("keeps the real «Академия» card on trial for coins", async () => {
    fetchManagerScouting.mockResolvedValue({ ...base, trip: report });
    realManagerScout.mockResolvedValue({ ...base, trip: { ...report, real: { ...report.real!, status: "kept" } } });
    wrap(<ScoutPanel onError={() => {}} />);
    expect(await screen.findByTestId("scout-real")).toHaveTextContent("Юный Бразилец");
    fireEvent.click(screen.getByRole("button", { name: /Оставить за 3/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Оставить" }));
    await waitFor(() => expect(realManagerScout).toHaveBeenCalledWith(true));
    expect(await screen.findByText(/в твоей коллекции/)).toBeInTheDocument();
  });

  it("marks a find signed mid-season: he plays from the next season", async () => {
    const find = {
      id: 9, name: "Рафаэл Гомес", country: "Бразилия", flag: "🇧🇷", position: "ST", age: 17, rating: 47, value: 60_000, stars: 3,
      status: "club", peak_age: 26, retire_in: 17, phase: "рост", price: null, goals: 0, sell_back: 30_000, price_min: 50_000,
      price_max: 150_000, source: "scout", trait: null, tempo: null, tempo_in: 2,
    };
    fetchManagerScouting.mockResolvedValue({ ...base, slots_used: 2, alumni: [{ ...find, waits: true }, { ...find, id: 10, name: "Жуан Сантус" }] });
    wrap(<ScoutPanel onError={() => {}} />);
    expect(await screen.findByTestId("scout-alumni")).toBeInTheDocument();
    expect(screen.getAllByText(/Сыграет со следующего сезона/)).toHaveLength(1);
  });

  it("hires a regional scout and signs his dossier", async () => {
    const dossier = { ...report.dossiers[0], region: "europe" };
    fetchManagerScouting.mockResolvedValue({
      ...base, net: { ...base.net, seats: [{ region: "south_america", region_name: "Южная Америка", emoji: "🌎", country: "Бразилия", flag: "🇧🇷", line: "FWD" }], inbox: [dossier] },
    });
    hireManagerScoutNet.mockResolvedValue(base);
    signManagerScoutNet.mockResolvedValue(base);
    wrap(<ScoutPanel onError={() => {}} />);
    const net = await screen.findByTestId("scout-network");
    expect(within(net).getByTestId("scout-net-seat")).toHaveTextContent("Бразилия");
    fireEvent.click(within(screen.getByTestId("scout-net-inbox")).getByText("Взять"));
    await waitFor(() => expect(signManagerScoutNet).toHaveBeenCalledWith(0));
    const hire = within(net).getByTestId("scout-net-hire");
    fireEvent.click(within(hire).getByText(/Европа/));
    fireEvent.click(within(hire).getByText(/Испания/));
    fireEvent.click(within(hire).getByText("защита"));
    fireEvent.click(within(hire).getByTestId("scout-net-hire-btn"));
    await waitFor(() => expect(hireManagerScoutNet).toHaveBeenCalledWith("europe", "Испания", "DEF"));
  });
});
