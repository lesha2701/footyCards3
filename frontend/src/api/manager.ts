import type { CareerTableRow } from "@/api/career";
import type { MyPlayerAppearance } from "@/api/myPlayer";
import { api } from "@/lib/api";

/** Four styles in a circle: Атака > Оборона > Владение > Контратака > Атака. */
export type ManagerStyle = "attacking" | "possession" | "defensive" | "counter";
export type ManagerLine = "GK" | "DEF" | "MID" | "FWD";

/** Club money is euros (`€`), only inside «Менеджер»; wages of users' players are coins. */
export interface ManagerSquadPlayer {
  slot?: string;
  key?: string;
  /** own = my «Мой игрок», academy = my academy card (both always start),
   * live = another user's «Мой игрок», npc = a catalog footballer, kid = an academy kid in an empty slot. */
  kind: "own" | "academy" | "live" | "npc" | "kid" | "prospect" | "graduate" | "alum";
  /** An alumnus of the «Филиал академии» (kind "alum"): his country and flag. */
  country?: string;
  flag?: string;
  age?: number;
  name: string;
  position: string;
  rating: number;
  value?: number;
  /** Whose footballer a user entry is: «Мой игрок» or a «Воспитанник Академии». */
  subject?: ManagerSubject;
  /** My own prospect (kind "prospect"): always in the XI. */
  starts?: boolean;
  /** On the bench of the match day (comes on for a tired starter). */
  sub?: boolean;
  user_id?: number;
  owner_name?: string;
  player_id?: number;
  loan?: boolean;
  auto?: boolean;
  /** A «Мой игрок» on the pitch. */
  appearance?: MyPlayerAppearance;
  number?: number;
  /** A card's picture (static path). */
  photo?: string | null;
}

/** player = a user's «Мой игрок», prospect = his «Воспитанник Академии»,
 * graduate = that prospect after «Выпускной» (frozen rating). */
export type ManagerSubject = "player" | "prospect" | "graduate";

/** My «Воспитанник Академии» in «Менеджер». */
export interface ManagerProspect {
  name: string;
  position: string;
  rating: number;
  age: number;
  /** Old enough for clubs (from the min_stage stage). */
  eligible: boolean;
  min_stage: string;
  stage: string;
  market_open: boolean;
  value: number;
  /** His contract at another club. */
  contract: ManagerContract | null;
  appearance: MyPlayerAppearance;
  number: number;
  subject?: ManagerSubject;
  /** Value change over the last seasons, %. */
  trend_pct?: number | null;
  generation?: number;
}

export interface ManagerContract {
  id: number;
  user_id: number;
  subject?: ManagerSubject;
  /** renew = the club's new contract for its own player (an offer only). */
  kind: "sign" | "transfer" | "loan" | "renew";
  status: "offered" | "active" | "on_loan" | "ended" | "declined" | "cancelled" | "accepted";
  /** Transfer / loan fee, € to the selling club. */
  fee: number;
  /** Coins per season to the player's wallet. */
  wage: number;
  /** What the wage costs the club, €. */
  wage_eur: number;
  seasons_total: number;
  seasons_left: number;
  club_agreed: boolean;
  player_agreed: boolean;
  matches_played: number;
  goals: number;
  assists: number;
  earned: number;
  player_name: string;
  owner_name: string;
  position: string | null;
  rating: number | null;
  value: number | null;
  club_name: string | null;
  club_owner: string | null;
}

export interface ManagerNpc {
  id: number;
  player_id: number;
  name: string;
  position: string;
  rating: number;
  kind: "buy" | "loan";
  auto: boolean;
  seasons_left: number;
  /** € per season this club pays (division and «Бухгалтерия» applied). */
  wage: number;
  goals: number;
  value: number;
  sell_back: number;
  /** € for one more season of a loan now. */
  loan_fee: number;
}

export interface ManagerLook {
  shape: string;
  symbol: string;
  color: string;
  color2: string;
  kit: string;
  kit_color: string;
  kit_color2: string;
  frame: string;
  theme: string;
  /** Emblem outline and effect from «Стиль» ("none" = without). */
  rim?: string;
  fx?: string;
  /** Stadium skin and champion poster style from «Стиль» ("classic" = default). */
  stands?: string;
  poster?: string;
  /** The symbol's finish: "metal" = polished metal with a glint ("none" = flat). */
  finish?: string;
}

export interface ManagerBase {
  level: number;
  stadium: number;
  marketing: number;
  shop: number;
  matchday_pct: number;
  discount_pct: number;
  capacity: number;
}

export interface ManagerClub {
  id: number;
  name: string;
  formation: string;
  style: ManagerStyle;
  budget: number;
  division: number;
  division_name: string;
  /** Its league is running — no transfers. */
  playing: boolean;
  /** No deals now: its league runs, or the season is on for everybody. */
  trade_locked: boolean;
  seasons_played: number;
  titles: number;
  best_division: number | null;
  base: ManagerBase;
  next_grant: { grant: number; bonus: number; bonus_raw: number; total: number };
  ticket_per_home_match: number;
  /** bench: the matchday substitutes first (`sub`), then the ones left out of the squad. */
  squad: { xi: ManagerSquadPlayer[]; bench: ManagerSquadPlayer[]; rating: number; kids: number; formation: string; bench_size?: number; subs_max?: number; sub_from?: number };
  contracts: ManagerContract[];
  offers_sent: ManagerContract[];
  /** Other clubs asking for my players. */
  incoming: ManagerContract[];
  npcs: ManagerNpc[];
  /** Wages the next season start takes for the squad already signed — set aside. */
  wages_per_season: number;
  /** A bank loan the next season start collects — set aside too. */
  loan_due: number;
  /** The budget above those wages and the loan due: what the window's deals may spend. */
  free_budget: number;
  squad_value: number;
  /** The next league match (during a season). */
  next_match: ManagerNextMatch | null;
  live_count: number;
  academy_card_id: number | null;
  /** My «Воспитанник Академии» is always in the XI. */
  prospect_starts?: boolean;
  /** Every «Академия» slot, the chosen card or null. */
  academy_card_ids?: (number | null)[];
  coach?: ManagerCoach | null;
  /** «Презентация звезды» waiting to be watched. */
  presentation?: ManagerShow | null;
  /** «Карьера тренера»: this season the user-coach plays the club there — results and analytics only. */
  career?: ManagerCareerLink | null;
  /** The brand on the shirt («Кабинет президента», this or the coming season). */
  kit_sponsor: string | null;
  academy_options: { card_id: number; name: string; position: string; rating: number }[];
  look: ManagerLook;
  owned_cosmetics: string[];
  stadium_name: string | null;
  pro: boolean;
  pro_until: string | null;
  merch: { sold: number; eur_season: number; cap_eur: number };
}

export interface ManagerNextMatch {
  opponent: string;
  owner_name: string | null;
  rating: number | null;
  home: boolean;
  at: string | null;
  style: ManagerStyle;
  formation: string;
  /** Does my style beat theirs? */
  edge: "win" | "lose" | "even";
  /** % on my lines' ratings in that match (style + formation + edge). */
  mods: Record<ManagerLine, number>;
  /** The style my side plays it with (the coach's when he sets the tactics). */
  my_style?: ManagerStyle;
  my_formation?: string;
  by_coach?: boolean;
  coach_name?: string;
  /** «Дерби»: the opponent is our sworn rival (or we are theirs). */
  derby?: boolean;
}

/** «Главный тренер» with a character (manager_coach). */
export interface ManagerCoach {
  trait: string;
  name: string;
  /** The character: «Испанец», «Стратег», … */
  nation: string;
  title: string;
  emoji: string;
  about: string;
  quote: string;
  /** Always true: the coach owns the tactics. */
  auto: boolean;
  /** npc / user (coach market), resident («Штат» seat), interim (nobody hired). */
  source?: "npc" | "user" | "resident" | "interim" | null;
  reputation?: number | null;
  formation: string;
  style: string;
  /** The line he asks to strengthen. */
  ask?: { line: string; text: string } | null;
}

export interface ManagerTacticsRules {
  styles: { value: ManagerStyle; label: string; about: string; beats: ManagerStyle; beats_label: string; reason: string }[];
  formations: { value: string; label: string; attack: number; defense: number }[];
  edge_pct: number;
}

export interface ManagerLeagueMatch {
  home: string;
  away: string;
  mine: boolean;
  /** Both teams are manager clubs. */
  live: boolean;
  hs?: number;
  away_score?: number;
  goals?: { team: "a" | "b"; minute: number | null; name: string; home: boolean }[];
  /** Substitutions of both sides (`home` = the home side's). */
  subs?: { minute: number; in: string; out: string; home: boolean }[];
  /** [home, away] styles / formations of a played match. */
  styles?: [ManagerStyle, ManagerStyle] | null;
  formations?: [string, string] | null;
}

export interface ManagerLeague {
  id: number;
  season_key: string;
  division: number;
  division_name: string;
  status: "active" | "finished";
  rounds_played: number;
  total_rounds: number;
  next_round_at: string | null;
  table: (CareerTableRow & {
    name: string; owner_name: string | null; club_id: number | null; is_mine: boolean; is_live: boolean; zone: "up" | "down" | null;
  })[];
  rounds: { index: number; at: string | null; matches: ManagerLeagueMatch[] }[];
  players: { name: string; team: string; matches: number; goals: number; assists: number; avg_rating: number | null }[];
  champion: string | null;
}

export interface ManagerRules {
  found_cost: number;
  min_level: number;
  max_live: number;
  squad_max: number;
  live_wage_max: number;
  wage_eur_per_coin: number;
  contract_seasons: number[];
  league_size: number;
  promote: number;
  place_rewards: number[];
  place_budget: number[];
  rounds: number;
  divisions: number;
  promotion_bonus_pct: number;
  parachute_pct: number;
  tactics: ManagerTacticsRules;
}

export interface ManagerCosmetic {
  code: string;
  kind: "shape" | "symbol" | "rim" | "fx" | "kit" | "frame" | "theme" | "stadium_name" | "stands" | "poster" | "paint" | "finish";
  name: string;
  value: string;
  coins: number;
  stars: number;
  owned: boolean;
  usable: boolean;
  /** A running event's limited symbol: on sale until then («Лимитка»). */
  limited_until?: string | null;
}

export interface ManagerMerchItem {
  code: string;
  name: string;
  emoji: string;
  coins: number;
  eur: number;
}

export interface ManagerShop {
  cosmetics: ManagerCosmetic[];
  palette: string[];
  merch_items: ManagerMerchItem[];
  my_merch: { club_name: string; code: string; emoji: string; name: string }[];
  pro_stars: number;
  pro_days: number;
  /** Stars passes: «Аналитик», «Помощник». */
  passes: ManagerPass[];
}

export interface ManagerPass {
  code: "analytics" | "assistant";
  name: string;
  about: string;
  stars: number;
  days: number;
  active: boolean;
  until: string | null;
}

export interface ManagerView {
  enabled: boolean;
  has_player: boolean;
  balance: number;
  level: number;
  market_open: boolean;
  /** My «Мой игрок»'s transfer value (€), rating and change since the last season start (%). */
  my_value: number | null;
  my_rating: number | null;
  my_trend_pct: number | null;
  season: {
    key: string; phase: "preseason" | "season" | "offseason"; transfers_open: boolean; preseason_ends_at: string; first_round_at: string; slots: string[]; rounds: number;
  };
  pyramid: { division: number; name: string; clubs: number; capacity: number | null; grant: number; rating: number }[];
  rules: ManagerRules;
  club: ManagerClub | null;
  /** My own «Мой игрок» at another club. */
  contract: ManagerContract | null;
  offers: ManagerContract[];
  prospect?: ManagerProspect | null;
  /** My graduate (after «Выпускной»). */
  graduate?: ManagerProspect | null;
  /** Wage cap of a contract with a prospect / graduate, coins a season. */
  youth_wage_max?: number;
  league: ManagerLeague | null;
  shop: ManagerShop;
}

export interface ManagerMarketPlayer {
  user_id: number;
  subject?: ManagerSubject;
  /** A prospect's age (years). */
  age?: number;
  player_name: string;
  owner_name: string;
  position: string;
  rating: number;
  /** null for a prospect. */
  level: number | null;
  value: number;
  trend_pct: number | null;
  is_friend: boolean;
  looking: boolean;
  offered: boolean;
  club: { name: string; seasons_left: number; on_loan: boolean; division: number } | null;
}

export interface ManagerCatalogPlayer {
  player_id: number;
  name: string;
  position: string;
  rating: number;
  club: string;
  country: string;
  value: number;
  /** Base wage per season, €. */
  wage: number;
  /** What my club would pay per season (division, «Бухгалтерия»). */
  wage_now: number;
  /** The loan wage with the owner club's premium. */
  loan_wage_now?: number;
  loan_fee: number;
  sell_back: number;
  taken_by: string | null;
  mine: boolean;
}

export interface ManagerClubCard {
  id: number;
  name: string;
  owner_name: string;
  division: number;
  division_name: string;
  titles: number;
  seasons_played: number;
  look: ManagerLook;
  stadium_name: string | null;
  kit_sponsor: string | null;
  pro: boolean;
  rating: number;
  fans: number;
  is_mine: boolean;
  xi: Pick<ManagerSquadPlayer, "slot" | "kind" | "name" | "position" | "rating">[];
  merch: (ManagerMerchItem & { bought: boolean })[];
  /** What merch can still bring the club this season (0 = sales closed). */
  merch_left_eur?: number;
}

export async function fetchManager(): Promise<ManagerView> {
  const { data } = await api.get<ManagerView>("/manager");
  return data;
}

export type ManagerTodayTab = "club" | "office" | "staff" | "transfers" | "league" | "me";

/** «Сегодня в клубе»: what to do now, most urgent first. */
export interface ManagerTodayItem {
  code: string;
  icon: string;
  text: string;
  tab: ManagerTodayTab;
  /** Where in the tab the action is (`data-focus`), see lib/managerFocus. */
  target?: string;
  urgent: boolean;
}

export interface ManagerChecklist {
  steps: { code: string; title: string; done: boolean; tab: ManagerTodayTab; target?: string }[];
  bonus: number;
  ready: boolean;
}

/** GET /manager/summary — light, read-only: the home tile and the top of the mode. */
export interface ManagerSummary {
  enabled: boolean;
  season: { phase: "preseason" | "season" | "offseason"; transfers_open: boolean; preseason_ends_at: string; first_round_at: string; rounds: number };
  club: {
    id: number; name: string; look: ManagerLook; division: number; division_name: string; budget: number;
    trade_locked: boolean; seasons_played: number;
    next_match: { opponent: string; home: boolean; at: string | null; edge: "win" | "lose" | "even" } | null;
    checklist: ManagerChecklist | null;
  } | null;
  league: { status: "active" | "finished"; rounds_played: number; total_rounds: number; place: number; size: number } | null;
  today: ManagerTodayItem[];
}

export async function fetchManagerSummary(): Promise<ManagerSummary> {
  const { data } = await api.get<ManagerSummary>("/manager/summary");
  return data;
}

export async function claimManagerOnboarding(): Promise<ManagerSummary> {
  const { data } = await api.post<ManagerSummary>("/manager/onboarding/claim");
  return data;
}

export interface ManagerPlan {
  code: string;
  name: string;
  emoji: string;
  about: string;
  mods: Record<ManagerLine, number>;
  injury_x: number;
}

export interface ManagerEventOption {
  code: string;
  label: string;
  money: number;
  fans: number;
  form_pct: number;
  form_rounds: number;
}

export interface ManagerClubEvent {
  id: number;
  code: string;
  title: string;
  text: string;
  emoji: string;
  status: "offered" | "chosen" | "expired";
  choice: string | null;
  options: ManagerEventOption[];
  result: ManagerEventOption | null;
  /** «Пресс-конференция» (an event after its round). */
  press?: boolean;
  /** «Конфликты в штабе»: two of the staff argue. */
  conflict?: boolean;
  /** Who decided: "assistant" = «Помощник» while the president was away. */
  by?: string | null;
}

/** GET /manager/events: «Установка на матч» and «События клуба». */
export interface ManagerEvents {
  plans: ManagerPlan[];
  plan: string;
  can_plan: boolean;
  form_pct: number;
  events: ManagerClubEvent[];
  recent: ManagerClubEvent[];
}

export async function fetchManagerEvents(): Promise<ManagerEvents> {
  const { data } = await api.get<ManagerEvents>("/manager/events");
  return data;
}

export async function setManagerPlan(code: string): Promise<ManagerEvents> {
  const { data } = await api.post<ManagerEvents>("/manager/plan", { code });
  return data;
}

export async function chooseManagerEvent(id: number, option: string): Promise<ManagerEvents> {
  const { data } = await api.post<ManagerEvents>(`/manager/events/${id}`, { option });
  return data;
}

export interface ManagerCupMatch {
  a: string | null;
  b: string | null;
  hs: number | null;
  as: number | null;
  pens: [number, number] | null;
  winner: string | null;
  mine: boolean;
  bye: boolean;
}

/** GET /manager/cup: «Кубок менеджеров». */
export interface ManagerCupView {
  enabled: boolean;
  prizes: { stage: string; amount: number }[];
  history: { season_key: string; winner: string | null }[];
  cup: {
    season_key: string; status: "active" | "finished"; clubs: number; total_rounds: number; played: number; next_at: string | null;
    rounds: { index: number; name: string; at: string | null; matches: ManagerCupMatch[] }[];
    mine: { alive: boolean | null; stage: string | null } | null;
    winner: string | null;
  } | null;
}

export async function fetchManagerCup(): Promise<ManagerCupView> {
  const { data } = await api.get<ManagerCupView>("/manager/cup");
  return data;
}

export interface ManagerH2H {
  h2h: { wins: number; draws: number; losses: number; last: { home: boolean; hs: number; as: number }[] };
  left_today: number;
}

export async function fetchManagerH2H(clubId: number): Promise<ManagerH2H> {
  const { data } = await api.get<ManagerH2H>(`/manager/friendlies/${clubId}`);
  return data;
}

export async function playManagerFriendly(clubId: number): Promise<ManagerH2H & {
  match: { home: string; away: string; hs: number; as: number; goals: { minute: number | null; name: string; home: boolean }[] };
}> {
  const { data } = await api.post(`/manager/friendlies/${clubId}`);
  return data;
}

/** GET /manager/news: «Газета лиги». */
export interface ManagerNews {
  league: string;
  season_key: string;
  date: string | null;
  rounds: number[];
  total_rounds: number;
  headline: string;
  my_place: number | null;
  biggest: { home: string; away: string; hs: number; as: number };
  matches: { round: number; home: string; away: string; hs: number; as: number; mine: boolean }[];
  top: { place: number; name: string; points: number; mine: boolean }[];
  leader: { name: string; points: number } | null;
  scorer: { name: string; team: string; goals: number } | null;
  transfer: { who: string; to: string; from: string | null; fee: number } | null;
  cup: string | null;
}

/** GET /manager/analytics: «Аналитика Pro» — the next opponent. */
export interface ManagerAnalytics {
  opponent: {
    name: string; home: boolean; at: string | null; style: string; formation: string; edge: "win" | "lose" | "even";
    rating: number | null; my_rating: number | null;
    lines: { line: "GK" | "DEF" | "MID" | "FWD"; mine: number | null; theirs: number | null }[];
    record: { form: ("W" | "D" | "L")[]; gf: number; ga: number; played: number };
    my_record: { form: ("W" | "D" | "L")[]; gf: number; ga: number; played: number };
    injuries: number;
  } | null;
  /** «Аналитик»: the plan and the style for the next match. */
  advice?: ManagerAdvice | null;
  /** The club's last match and what decided it. */
  review?: { opponent: string; home: boolean; for: number; against: number; result: "win" | "draw" | "loss"; notes: string[] } | null;
  /** The place the squads' ratings give, of the league size. */
  forecast?: { place: number; of: number } | null;
}

export interface ManagerAdvice {
  plan: "press" | "bus" | "rotate" | null;
  why: string;
  style: string | null;
  style_label: string | null;
  style_why: string | null;
}

export async function fetchManagerAnalytics(): Promise<ManagerAnalytics> {
  const { data } = await api.get<ManagerAnalytics>("/manager/analytics");
  return data;
}

/** GET /manager/gifts/{club_id}: style items for Stars that club lacks. */
export interface ManagerGifts {
  club_id: number;
  club_name: string;
  look: ManagerLook;
  items: Omit<ManagerCosmetic, "owned" | "usable">[];
}

export async function fetchManagerGifts(clubId: number): Promise<ManagerGifts> {
  const { data } = await api.get<ManagerGifts>(`/manager/gifts/${clubId}`);
  return data;
}

/** GET /manager/champion: «Постер чемпиона» (404 without a title). */
export interface ManagerChampion {
  club: string; season_key: string; league: string; points: number; won: number; drawn: number; lost: number;
  gf: number; ga: number; titles: number; scorer: { name: string; goals: number } | null; style: string;
}

export async function fetchManagerChampion(): Promise<ManagerChampion> {
  const { data } = await api.get<ManagerChampion>("/manager/champion");
  return data;
}

export async function fetchManagerNews(): Promise<ManagerNews> {
  const { data } = await api.get<ManagerNews>("/manager/news");
  return data;
}

export async function fetchManagerMarket(): Promise<{ players: ManagerMarketPlayer[] }> {
  const { data } = await api.get<{ players: ManagerMarketPlayer[] }>("/manager/market");
  return data;
}

export type ManagerMoveKind =
  | "sign" | "transfer" | "loan" | "buy" | "auto" | "loan_back"
  | "sold" | "loaned_out" | "release" | "expired" | "unpaid" | "extend";

export interface ManagerMove {
  id: number;
  season_key: string;
  direction: "in" | "out";
  kind: ManagerMoveKind;
  who: string;
  position: string | null;
  rating: number | null;
  fee: number;
  other_club: string | null;
  at: string;
}

export interface ManagerMoves {
  /** The season of the open window (or the running one). */
  season_key: string;
  spent: number;
  earned: number;
  came: number;
  left: number;
  moves: ManagerMove[];
}

export async function fetchManagerMoves(): Promise<ManagerMoves> {
  const { data } = await api.get<ManagerMoves>("/manager/moves");
  return data;
}

export async function fetchManagerScout(): Promise<{ players: ManagerMarketPlayer[] }> {
  const { data } = await api.get<{ players: ManagerMarketPlayer[] }>("/manager/scout");
  return data;
}

export interface ManagerCatalogFilter {
  line: ManagerLine | null;
  q: string;
  /** Only those my budget pays for (the fee + a season's wage). */
  afford: "loan" | "buy" | null;
  sort: "rating" | "cheap";
  freeOnly: boolean;
}

export interface ManagerCatalogPage {
  players: ManagerCatalogPlayer[];
  /** With `afford`: the highest rating the budget pays for (0 = nobody). */
  max_rating: number | null;
  more: boolean;
}

export async function fetchManagerCatalog(filter: ManagerCatalogFilter, offset = 0): Promise<ManagerCatalogPage> {
  const { line, q, afford, sort, freeOnly } = filter;
  const { data } = await api.get<ManagerCatalogPage>("/manager/npc", {
    params: {
      ...(line ? { line } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(afford ? { afford } : {}),
      sort, ...(freeOnly ? { free_only: true } : {}), offset,
    },
  });
  return data;
}

export async function fetchManagerClubCard(clubId: number): Promise<ManagerClubCard> {
  const { data } = await api.get<ManagerClubCard>(`/manager/clubs/${clubId}`);
  return data;
}

export async function fetchManagerPopular(): Promise<{ clubs: { id: number; name: string; division: number; fans: number; look: ManagerLook }[] }> {
  const { data } = await api.get("/manager/popular");
  return data;
}

export async function foundManagerClub(name: string): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>("/manager/club", { name });
  return data;
}

export async function updateManagerClub(patch: {
  name?: string; formation?: string; style?: ManagerStyle; academy_card_id?: number; clear_academy?: boolean; academy_slot?: number; coach_auto?: boolean;
  prospect_starts?: boolean;
}): Promise<ManagerView> {
  const { data } = await api.patch<ManagerView>("/manager/club", patch);
  return data;
}

export async function offerManagerContract(offer: {
  user_id: number; wage: number; seasons: number; fee?: number; kind?: "sign" | "transfer" | "loan"; subject?: ManagerSubject;
}): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>("/manager/offers", offer);
  return data;
}

export async function cancelManagerOffer(contractId: number): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/offers/${contractId}/cancel`);
  return data;
}

export async function respondManagerOffer(contractId: number, accept: boolean): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/offers/${contractId}/respond`, { accept });
  return data;
}

export async function endManagerContract(contractId: number): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/contracts/${contractId}/end`);
  return data;
}

/** The club offers its player new terms: `seasons` from now, `wage` coins a season. */
export async function renewManagerContract(contractId: number, wage: number, seasons: number): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/contracts/${contractId}/renew`, { wage, seasons });
  return data;
}

export async function setManagerMarket(open: boolean, subject: ManagerSubject = "player"): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>("/manager/market", { open, subject });
  return data;
}

export async function signManagerNpc(playerId: number, kind: "buy" | "loan", seasons = 1): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>("/manager/npc", { player_id: playerId, kind, seasons });
  return data;
}

/** A bought footballer: a contract of `seasons` from now; a loan: one more season. */
export async function extendManagerNpc(npcId: number, seasons = 1): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/npc/${npcId}/extend`, { seasons });
  return data;
}

export async function releaseManagerNpc(npcId: number): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/npc/${npcId}/release`);
  return data;
}

export async function buyManagerCosmetic(code: string): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>(`/manager/shop/${code}`);
  return data;
}

export async function setManagerLook(look: Partial<ManagerLook>): Promise<ManagerView> {
  const { data } = await api.patch<ManagerView>("/manager/look", look);
  return data;
}

export async function setManagerStadiumName(name: string): Promise<ManagerView> {
  const { data } = await api.post<ManagerView>("/manager/stadium-name", { name });
  return data;
}

export async function buyManagerMerch(clubId: number, code: string): Promise<ManagerClubCard> {
  const { data } = await api.post<ManagerClubCard>(`/manager/clubs/${clubId}/merch/${code}`);
  return data;
}

// --- «Кабинет президента» (manager_finance) -----------------------------------------------------

export type ManagerDealKind = "sponsor" | "kit" | "tour" | "tv" | "deposit" | "venture" | "farm" | "insurance";

export interface ManagerReportLine {
  kind: string;
  label: string;
  group: "income" | "expense" | "finance";
  amount: number;
}

/** One season of the club's money (key = ISO week, "2026-W45"). */
export interface ManagerReportSeason {
  key: string;
  income: number;
  /** Negative. */
  expense: number;
  /** Loans, deposits, the venture fund — money in and out, not profit. */
  finance: number;
  profit: number;
  lines: ManagerReportLine[];
}

export interface ManagerSponsorOffer {
  code: string;
  name: string;
  emoji: string;
  brand: string;
  upfront: number;
  per_win: number;
  /** By place, index 0 = champion. */
  places: number[];
  rest: number;
  relegated: number;
}

export interface ManagerTourOption {
  code: string;
  name: string;
  emoji: string;
  revenue: number;
  cost: number;
  fans: number;
  fatigue_pct: number;
  fatigue_rounds: number;
}

export interface ManagerDeal {
  id: number;
  kind: ManagerDealKind;
  season_key: string;
  seasons: number;
  option: string | null;
  amount: number;
  result: number;
  status: "active" | "done" | "lost";
  data: Record<string, unknown>;
}

export interface ManagerOffice {
  enabled: boolean;
  club_id: number;
  name: string;
  look: ManagerLook;
  division: number;
  budget: number;
  /** The budget above the next start's wages and loan due — what spending deals may use. */
  free_budget: number;
  grant: number;
  /** Deals are signed while the club does not play (for `season_key`). */
  window_open: boolean;
  season_key: string;
  current_key: string;
  value: { total: number; parts: Record<"squad" | "budget" | "invested" | "base" | "fans" | "titles" | "debt", number> };
  fans: number;
  levels: Record<"stadium" | "hotel" | "media" | "marketing" | "accounting" | "training" | "shop", number>;
  report: ManagerReportSeason[];
  sponsors: { taken: boolean; offers: ManagerSponsorOffer[]; marketing_pct: number };
  loan: {
    open: { id: number; principal: number; debt: number; rate_pct: number; seasons_total: number; seasons_left: number; status: "active" | "overdue" } | null;
    limit: number;
    min: number;
    rate_pct: number;
    base_rate_pct: number;
    seasons_max: number;
    penalty_pct: number;
  };
  offers: {
    /** Shirt sponsor: `worn` = the brand on the shirt now (this or the coming season). */
    kit: { taken: boolean; shop: number; brands: string[]; worn: string | null; prices: number[] };
    tour: { taken: boolean; options: ManagerTourOption[]; hotel_cut_pct: number; media_fans_pct: number; villa_cut_pct?: number };
    tv: { taken: boolean; estimate: number; discount_pct: number; advance: number };
    deposit: { taken: boolean; rate_pct: number; min: number; max: number; blocked: boolean };
    venture: { taken: boolean; win_pct: number; multiplier: number; min: number; max: number; max_pct: number };
    farm: { taken: boolean; fee: number; loan_cut_pct: number; kid_bonus: number };
    /** Injury insurance for the coming season: the premium, the share of treatments it pays. */
    insurance: { taken: boolean; premium: number; cover_pct: number; medical: number; chance_pct: number; treatment_pct: number; rounds: [number, number] };
  };
  deals: ManagerDeal[];
  /** The ticket price (% of the base) for the coming season and the curve's numbers. */
  tickets: {
    pct: number; min: number; max: number; elasticity: number; attendance_min: number; attendance_max: number;
    support_per_pct: number; fans_per_pct: number; base_per_match: number; capacity: number;
  };
  /** Players out injured now — and the head coach's call on each. */
  injuries: ManagerInjury[];
}

export interface ManagerCareerLink {
  key: string;
  season_id: number;
  status: string;
  rounds: number;
  played: number;
  table: { place: number; name: string; mine: boolean; played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }[];
  results: { round: number; opponent: string; home: boolean; own: number; opp: number; outcome: "W" | "D" | "L" }[];
  players: { name: string; kind: string | null; line: string | null; matches: number; goals: number; assists: number; rating: number | null }[];
  form: ("W" | "D" | "L")[];
}

export interface ManagerInjury {
  key?: string;
  name: string;
  rounds_left: number;
  cost: number;
  /** rest | rush («ускоренное лечение») | play («через боль») — the coach decides. */
  decision?: "rest" | "rush" | "play";
  /** A user-coach hasn't decided yet. */
  pending?: boolean;
  by?: string | null;
  /** Played through the pain and it got worse. */
  worse?: boolean;
  rush_cost?: number;
  can_rush?: boolean;
}

export interface ManagerRatingRow {
  place: number;
  club_id: number;
  name: string;
  division: number;
  look: ManagerLook;
  score: number;
  mine: boolean;
}

export interface ManagerRatingTable {
  rows: ManagerRatingRow[];
  my_place: number | null;
  my_score: number;
  total: number;
}

export interface ManagerRating {
  season_key: string;
  profit: ManagerRatingTable;
  capital: ManagerRatingTable;
  /** Points for the coach the president hired: his place vs the forecast, the goal, a promotion. */
  coach?: ManagerRatingTable;
}

export async function setManagerTickets(pct: number): Promise<ManagerOffice> {
  const { data } = await api.post<ManagerOffice>("/manager/office/tickets", { pct });
  return data;
}

export async function fetchManagerRating(): Promise<ManagerRating> {
  const { data } = await api.get<ManagerRating>("/manager/office/rating");
  return data;
}

export async function fetchManagerOffice(): Promise<ManagerOffice> {
  const { data } = await api.get<ManagerOffice>("/manager/office");
  return data;
}

export async function signManagerDeal(kind: ManagerDealKind, body: { option?: string; seasons?: number; amount?: number } = {}): Promise<ManagerOffice> {
  const { data } = await api.post<ManagerOffice>(`/manager/office/deals/${kind}`, body);
  return data;
}

export async function takeManagerLoan(amount: number, seasons: number): Promise<ManagerOffice> {
  const { data } = await api.post<ManagerOffice>("/manager/office/loan", { amount, seasons });
  return data;
}

export async function repayManagerLoan(amount?: number): Promise<ManagerOffice> {
  const { data } = await api.post<ManagerOffice>("/manager/office/loan/repay", amount == null ? {} : { amount });
  return data;
}

// --- «Кабинет президента»: the exchange and bonds ---------------------------------------

export interface ManagerStockRow {
  club_id: number;
  name: string;
  division: number;
  division_name: string;
  look: ManagerLook;
  /** € per share — changes only after a round / at a season start. */
  price: number;
  change_pct: number | null;
  cap: number;
  /** Shares I can buy now: holders' asks + unsold IPO + the exchange's pool. */
  available: number;
  /** IPO shares over this season's cap: on sale from the next season. */
  ipo_waiting: number;
  /** Offers, cheapest first: holders' asks pay the seller, the IPO pays the club, the pool pays nobody. */
  offers: { price: number; shares: number; kind: "ask" | "ipo" | "pool" }[];
  /** What the exchange pays at once for a share (price − spread). */
  bid: number;
  /** The asks allowed now: [min, max] € a share. */
  band: [number, number];
  /** My ask on this club: shares offered and € a share. */
  listed: number;
  ask: number;
  floated: number;
  history: number[];
  mine: boolean;
  held: number;
  holder_cap: number;
  dividends_paid: number;
}

export interface ManagerBondRow {
  id: number;
  club_id: number;
  name: string;
  division: number | null;
  rate_pct: number;
  unit_eur: number;
  units_total: number;
  units_sold: number;
  seasons_total: number;
  seasons_left: number;
  status: "selling" | "active" | "default" | "repaid";
  season_key: string;
  mine: boolean;
  held: number;
  received: number;
  holder_cap: number;
}

export interface ManagerExchange {
  enabled: boolean;
  club_id: number;
  window_open: boolean;
  budget: number;
  free_budget: number;
  rules: Record<
    "shares_total" | "ipo_max_pct" | "holder_max_pct" | "exchange_fee_pct" | "buyback_premium_pct" | "ipo_season_value_pct"
    | "exchange_spread_pct" | "ask_band_pct"
    | "dividend_pct" | "bond_rate_min_pct" | "bond_rate_max_pct" | "bond_unit_eur" | "bond_seasons_max" | "bond_holder_max_pct",
    number
  >;
  my_stock: {
    listed: boolean;
    shares_total: number;
    floated: number;
    unsold: number;
    pool: number;
    held_by_others: number;
    price: number;
    history: number[];
    ipo_left: number;
    raised_this_season: number;
    raise_cap: number;
    dividends_paid: number;
    buyback_price: number;
    holders: { name: string; shares: number }[];
  };
  market: ManagerStockRow[];
  portfolio: { club_id: number; name: string; shares: number; price: number; value: number; cost: number; dividends: number }[];
  bonds: { limit: number; owed: number; market: ManagerBondRow[]; mine: ManagerBondRow[]; held: ManagerBondRow[] };
  tape: { id: number; club: string; side: "ipo" | "buy" | "sell" | "buyback"; shares: number; price: number; at: string | null }[];
}

export async function fetchManagerExchange(): Promise<ManagerExchange> {
  const { data } = await api.get<ManagerExchange>("/manager/exchange");
  return data;
}

export async function floatManagerShares(shares: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>("/manager/exchange/ipo", { shares });
  return data;
}

export async function buyBackManagerShares(shares: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>("/manager/exchange/buyback", { shares });
  return data;
}

export async function tradeManagerShares(clubId: number, side: "buy" | "sell", shares: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>(`/manager/exchange/${clubId}/${side}`, { shares });
  return data;
}

export async function listManagerShares(clubId: number, shares: number, price: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>(`/manager/exchange/${clubId}/list`, { shares, price });
  return data;
}

export async function issueManagerBond(body: { units: number; rate_pct: number; seasons: number }): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>("/manager/bonds", body);
  return data;
}

export async function buyManagerBond(bondId: number, units: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>(`/manager/bonds/${bondId}/buy`, { units });
  return data;
}

export async function repayManagerBond(bondId: number): Promise<ManagerExchange> {
  const { data } = await api.post<ManagerExchange>(`/manager/bonds/${bondId}/repay`, {});
  return data;
}


// --- «Штаб президента»: the VIP assistant and analyst, the club staff, the president's status ---

export type ManagerVipRole = "assistant" | "analyst";
/** The ten seats of the round table, clockwise from the president. */
export type ManagerStaffRole =
  | "coach" | "director" | "scout" | "academy" | "physio" | "transport" | "stadium" | "press" | "marketing" | "finance";
export type ManagerRarity = "common" | "rare" | "epic" | "legendary";

/** How a skin, a car or a room is drawn (StaffPortrait / OfficeScene). */
export interface ManagerItemArt {
  skin?: string; hair?: string; hair_style?: "bun" | "long" | "bob" | "pony" | "curls" | "short" | "side";
  outfit?: string; accent?: string; glasses?: boolean;
  body?: string; shape?: "hatch" | "sedan" | "suv" | "sport" | "limo";
  wall?: string; floor?: string; window?: string;
}

export interface ManagerStaffItem {
  code: string;
  kind: "skin" | "car" | "room";
  role?: ManagerVipRole;
  name: string;
  about: string;
  art: ManagerItemArt;
  coins: number;
  stars: number;
  owned?: boolean;
}

export interface ManagerVip {
  code: "analytics" | "assistant";
  role: ManagerVipRole;
  title: string;
  emoji: string;
  about: string;
  name: string;
  stars: number;
  days: number;
  active: boolean;
  until: string | null;
  skin: ManagerStaffItem | null;
  trial: boolean;
}

export interface ManagerStaffMember {
  id: number;
  role: ManagerStaffRole;
  role_name: string;
  dept?: string;
  emoji: string;
  resident_id: number;
  name: string;
  icon: string;
  image: string | null;
  rarity: ManagerRarity;
  effect: number;
  effect_text: string;
  wage: number;
  /** The head coach's character. */
  coach?: ManagerCoach;
}

export interface ManagerStaffView {
  vip: ManagerVip[];
  bundle_stars: number;
  staff: ManagerStaffMember[];
  slots: number;
  candidates: { resident_id: number; name: string; title: string | null; icon: string; image: string | null; rarity: ManagerRarity; wage: number }[];
  roles: { code: ManagerStaffRole; name: string; dept: string; emoji: string; effects: Record<ManagerRarity, string> }[];
  wages: number;
  window: boolean;
  items: ManagerStaffItem[];
  worn: { assistant: ManagerStaffItem | null; analyst: ManagerStaffItem | null; car: ManagerStaffItem | null; room: ManagerStaffItem | null };
  /** «Поручения»: one a season per department. */
  orders: Partial<Record<ManagerStaffRole, ManagerStaffOrder>>;
  /** «Транспортный департамент»: the bus and the plane. */
  fleet: { kinds: ManagerFleetKind[] };
}

export interface ManagerStaffOrder {
  emoji: string;
  title: string;
  about: string;
  cost: number;
  fans: number;
  form_pct: number;
  form_rounds: number;
  /** Only between rounds of a running season. */
  season: boolean;
  done: boolean;
}

export interface ManagerFleetItem {
  code: string;
  name: string;
  emoji: string;
  price: number;
  upkeep: number;
  away_pct: number;
  injury_pct: number;
}

export interface ManagerFleetKind {
  kind: "bus" | "plane";
  title: string;
  level: number;
  items: ManagerFleetItem[];
}

export async function buyManagerFleet(kind: "bus" | "plane"): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>(`/manager/staff/fleet/${kind}/buy`);
  return data;
}

export async function orderManagerStaff(role: ManagerStaffRole): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>(`/manager/staff/orders/${role}`);
  return data;
}

export interface ManagerAssistantRules {
  limit: number;
  transfer_limit: number;
  renew_limit: number;
  min_sale: number;
  /** Untouchables: "npc:<id>" / "live:<contract id>". */
  keep: string[];
  mode: "act" | "advise";
  sponsor: boolean;
  kit: boolean;
  fill: boolean;
  renew_min_rating: number;
  renew_max_wage: number;
  decline_below_pct: number;
  events: "safe" | "balanced" | "bold" | "off";
  plan: "auto" | "normal" | "off";
}

export interface ManagerAssistantLog {
  id?: string;
  at: string;
  icon: string;
  text: string;
  eur: number;
  /** Advice (mode «только советовать») the president does with one tap. */
  action?: { kind: string; ref: string };
  done?: boolean;
}

/** GET /manager/assistant: «Пока тебя не было». */
export interface ManagerAssistantOffice {
  active: boolean;
  name: string;
  rules: ManagerAssistantRules;
  report: { entries: ManagerAssistantLog[]; unseen: number; spent: number; earned: number; todo: number };
  trial: boolean;
  squad: { key: string; name: string; rating: number | null; kind: string }[];
  /** After these rounds a press conference comes («Ежедневник»). */
  press_rounds: number[];
}

export interface ManagerDealCheck {
  name: string;
  rating: number;
  position: string;
  value: number;
  cost: number;
  free: number;
  verdict: "ok" | "meh" | "bad";
  lines: string[];
}

export async function fetchManagerStaff(): Promise<ManagerStaffView> {
  const { data } = await api.get<ManagerStaffView>("/manager/staff");
  return data;
}

export async function hireManagerStaff(residentId: number, role: ManagerStaffRole): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>("/manager/staff/hire", { resident_id: residentId, role });
  return data;
}

export async function fireManagerStaff(staffId: number): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>(`/manager/staff/${staffId}/fire`);
  return data;
}

export async function renameManagerVip(role: ManagerVipRole, name: string): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>("/manager/staff/name", { role, name });
  return data;
}

export async function buyManagerStaffItem(code: string): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>(`/manager/staff/items/${code}/buy`);
  return data;
}

export async function wearManagerStaffItem(code: string): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>(`/manager/staff/items/${code}/wear`);
  return data;
}

export async function startManagerAssistantTrial(): Promise<ManagerStaffView> {
  const { data } = await api.post<ManagerStaffView>("/manager/assistant/trial");
  return data;
}

export async function setManagerAssistantRules(rules: Partial<ManagerAssistantRules>): Promise<ManagerStaffView> {
  const { data } = await api.put<ManagerStaffView>("/manager/assistant/rules", rules);
  return data;
}

export async function fetchManagerAssistant(): Promise<ManagerAssistantOffice> {
  const { data } = await api.get<ManagerAssistantOffice>("/manager/assistant");
  return data;
}

export async function markManagerAssistantSeen(): Promise<ManagerAssistantOffice["report"]> {
  const { data } = await api.post<ManagerAssistantOffice["report"]>("/manager/assistant/seen");
  return data;
}

export async function checkManagerDeal(body: { kind: "live" | "npc"; target_id: number; fee?: number; wage?: number }): Promise<ManagerDealCheck> {
  const { data } = await api.post<ManagerDealCheck>("/manager/analytics/deal", body);
  return data;
}

export async function doManagerAdvice(entryId: string): Promise<ManagerAssistantOffice> {
  const { data } = await api.post<ManagerAssistantOffice>(`/manager/assistant/advice/${entryId}`);
  return data;
}

// --- «Спортивный директор» ----------------------------------------------------------------------

export interface ManagerDirectorOption {
  player_id: number;
  name: string;
  position: string;
  rating: number;
  club: string | null;
  loan_fee: number;
  value: number;
  wage_now: number;
  can_loan: boolean;
  can_buy: boolean;
  fits: boolean;
}

export interface ManagerDirectorView {
  name: string;
  icon: string;
  image: string | null;
  rarity: ManagerRarity;
  count: number;
  budget: number;
  grant: number;
  window: boolean;
  needs: { why: "empty" | "leaving"; title: string; options: ManagerDirectorOption[] }[];
}

export async function fetchManagerDirector(): Promise<ManagerDirectorView> {
  const { data } = await api.get<ManagerDirectorView>("/manager/staff/director");
  return data;
}

export async function setManagerDirectorBudget(budget: number): Promise<ManagerDirectorView> {
  const { data } = await api.post<ManagerDirectorView>("/manager/staff/director/budget", { budget });
  return data;
}

// --- «Решения президента»: the season budget, hands-on, achievements, the finance review ----------

export interface ManagerBudgetArticle {
  code: string;
  name: string;
  emoji: string;
  plan: number | null;
  spent: number;
  left: number | null;
  over: boolean;
}

export interface ManagerBudgetResult { ok: boolean; over: string[]; bonus: number; fans: number }

export interface ManagerBudgetView {
  key: string;
  window: boolean;
  pot: number;
  plan: Record<string, number> | null;
  reserve: number | null;
  articles: ManagerBudgetArticle[];
  suggest: Record<string, number>;
  tolerance_pct: number;
  fans_penalty: number;
  bonus_pct: number;
  bonus_max: number;
  result: ManagerBudgetResult | null;
  last: ({ key: string } & ManagerBudgetResult) | null;
  acts: { me: number; assistant: number; total: number; share: number };
  hands_on: { fans: number; money: number };
  hands_on_min: number;
}

export interface ManagerAchievement {
  code: string;
  emoji: string;
  name: string;
  about: string;
  goal: number;
  progress: number;
  done: boolean;
  claimed: boolean;
  reward: number;
}

export interface ManagerFinanceReview {
  key: string;
  finished: boolean;
  income: number;
  expense: number;
  profit: number;
  costs: { label: string; amount: number; share: number }[];
  deals: { code: string; label: string; net: number }[];
  budget: { result: ManagerBudgetResult | null; rows: { code: string; name: string; emoji: string; plan: number; spent: number }[] } | null;
  advice: string[];
}

export interface ManagerDecisions {
  budget: ManagerBudgetView;
  achievements: ManagerAchievement[];
  analyst: boolean;
  review: ManagerFinanceReview | null;
}

export async function fetchManagerDecisions(): Promise<ManagerDecisions> {
  const { data } = await api.get<ManagerDecisions>("/manager/decisions");
  return data;
}

export async function setManagerBudget(alloc: Record<string, number>): Promise<ManagerDecisions> {
  const { data } = await api.put<ManagerDecisions>("/manager/budget", { alloc });
  return data;
}

export async function claimManagerAchievement(code: string): Promise<ManagerDecisions> {
  const { data } = await api.post<ManagerDecisions>(`/manager/achievements/${code}/claim`);
  return data;
}

// --- «Филиал академии» ---------------------------------------------------------------------------

export interface ManagerFilialStarItem { code: string; name: string; emoji: string; about?: string; stars: number }

export interface ManagerFilialCandidate {
  name: string; country: string; flag: string; position: string; rating: number; stars: number;
  peak_age: number; retire_age: number;
  /** Shown after «Скаутский отчёт» only. */
  peak: number | null;
}

export interface ManagerAlumnus {
  id: number; name: string; country: string; flag: string; position: string; age: number; rating: number; value: number;
  stars: number; status: string; peak_age: number; retire_in: number; phase: string; price: number | null; goals: number;
  sell_back: number | null; price_min: number; price_max: number;
  /** «filial» or «scout» (a find of the club's scout). */
  source?: string;
  /** A scout find's character trait and growth tempo (the tempo shows after a few seasons). */
  trait?: ManagerScoutTrait | null;
  tempo?: { code: string; name: string; emoji: string } | null;
  tempo_in?: number;
  /** Signed while the league runs: not in the frozen season roster, plays from the next season. */
  waits?: boolean;
}

export interface ManagerFilialBuilding {
  code: string; name: string; emoji: string; about: string; level: number; max: number; price: number | null;
}

export interface ManagerFilialView {
  enabled: boolean; open_coins: number; balance: number;
  /** What a filial gives (the screen before it is opened). */
  start: { contracts: number; contracts_max: number; every: number; every_min: number; candidates: number; start_age: number };
  regions: { code: string; name: string; emoji: string; countries: { name: string; flag: string }[] }[];
  filial: null | {
    region: string; region_name: string; country: string; flag: string; contracts: number; used: number; every: number;
    next_in: number | null; sold_this_season: boolean; pending: ManagerFilialCandidate[];
    /** Stars: «Скаутский отчёт» shows the peaks, «Переброс» was used on this release. */
    revealed: boolean; rerolled: boolean;
    name: string | null; skin: string | null; skins: string[];
    /** Paid and not used yet: {rush, reroll, report, name}. */
    credits: Record<string, number>;
    /** Seasons until «Срочный выпуск» can be bought again. */
    rush_in: number;
  };
  stars: Record<"rush" | "reroll" | "report" | "name", ManagerFilialStarItem> & { skins: ManagerFilialStarItem[] };
  /** «Зал выпускников»: the best alumni of the filial ever. */
  hall: { name: string; flag: string; position: string; peak: number; goals: number; status: string; age: number }[];
  buildings: ManagerFilialBuilding[];
  alumni: ManagerAlumnus[];
  history: { name: string; flag: string; position: string; status: string; age: number }[];
  window_open: boolean;
  squad_max: number;
}

export interface ManagerAlumnusLot extends ManagerAlumnus { club: string; valid: boolean }

export async function fetchManagerFilial(): Promise<ManagerFilialView> {
  const { data } = await api.get<ManagerFilialView>("/manager/filial");
  return data;
}

export async function openManagerFilial(region: string, country: string): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>("/manager/filial", { region, country });
  return data;
}

export async function buildManagerFilial(code: string): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>("/manager/filial/build", { code });
  return data;
}

/** index = the candidate to sign; null = let the whole release go. */
export async function pickManagerFilial(index: number | null): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>("/manager/filial/pick", { index });
  return data;
}

export async function sellManagerAlumnus(id: number): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>(`/manager/filial/alumni/${id}/sell-market`);
  return data;
}

export async function releaseManagerAlumnus(id: number): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>(`/manager/filial/alumni/${id}/release`);
  return data;
}

/** price = list him for other presidents; null = take him off the market. */
export async function priceManagerAlumnus(id: number, price: number | null): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>(`/manager/filial/alumni/${id}/price`, { price });
  return data;
}

export async function fetchManagerAlumniMarket(): Promise<{ lots: ManagerAlumnusLot[] }> {
  const { data } = await api.get<{ lots: ManagerAlumnusLot[] }>("/manager/filial/market");
  return data;
}

export async function buyManagerAlumnus(id: number): Promise<{ lots: ManagerAlumnusLot[] }> {
  const { data } = await api.post<{ lots: ManagerAlumnusLot[] }>(`/manager/filial/market/${id}/buy`);
  return data;
}

/** Uses the paid «Имя академии». */
export async function setManagerFilialName(name: string): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>("/manager/filial/name", { name });
  return data;
}

/** Wears a bought header skin (null = the region's own picture). */
export async function setManagerFilialSkin(code: string | null): Promise<ManagerFilialView> {
  const { data } = await api.post<ManagerFilialView>("/manager/filial/skin", { code });
  return data;
}

// --- «Скаутская миссия» --------------------------------------------------------------------------

export interface ManagerScoutTrait { code: string; name: string; emoji: string; about: string }

export interface ManagerScoutDossier {
  name: string; country: string; flag: string; position: string; age: number;
  /** Exact only after «Проверка досье»; otherwise the range lo..hi. */
  rating: number | null; lo: number; hi: number; trait: ManagerScoutTrait; stars: number;
}

export interface ManagerScoutReal {
  status: "offered" | "kept" | "declined"; coins: number; player_id: number; name: string; position: string;
  rating: number; country: string; photo: string | null; rarity: string;
}

export interface ManagerScoutTrip {
  id: number; region: string; region_name: string; country: string; flag: string; line: string; line_name: string;
  profile: string; length: string; status: "travel" | "report" | "done"; cost: number; started_at: string; ends_at: string;
  diary: string[]; checked: boolean; signed: number | null; dossiers: ManagerScoutDossier[]; real: ManagerScoutReal | null;
}

export type ManagerScoutLength = "short" | "long";

export interface ManagerScoutView {
  enabled: boolean;
  /** quality 0..4 by the rarity of the resident on the «scout» seat; range = ± of the rating in a dossier. */
  scout: { name: string | null; quality: number; range: number };
  /** The region of the club's filial: the scout knows the ground there. */
  home_region: string | null;
  free: boolean;
  costs: Record<ManagerScoutLength, number>; hours: Record<ManagerScoutLength, number>;
  dossiers: Record<ManagerScoutLength, number>; real_pct: Record<ManagerScoutLength, number>;
  budget: number; balance: number; division_rating: number; slots: number; slots_used: number;
  profiles: { code: "young" | "ready"; name: string; emoji: string; about: string }[];
  lengths: { code: ManagerScoutLength; name: string; emoji: string }[];
  lines: { code: "GK" | "DEF" | "MID" | "FWD"; name: string }[];
  regions: ManagerFilialView["regions"];
  trip: ManagerScoutTrip | null;
  credits: Record<string, number>;
  stars: Record<"rush" | "check", ManagerFilialStarItem>;
  traits: ManagerScoutTrait[];
  alumni: ManagerAlumnus[];
  sold_this_season: boolean;
  window_open: boolean;
  /** «Зал находок»: the scout's best finds ever. */
  finds: { id: number; name: string; flag: string; position: string; peak: number; status: string; mine: boolean; trait: string | null; age: number }[];
  /** «Сеть скаутов»: regional scouts on a retainer, a dossier from each a season. */
  net: ManagerScoutNet;
}

export type ManagerScoutNetLine = "GK" | "DEF" | "MID" | "FWD" | "any";

export interface ManagerScoutNet {
  max: number; retainer: number; pct: number;
  seats: { region: string; region_name: string; emoji: string | null; country: string; flag: string; line: ManagerScoutNetLine }[];
  inbox: (ManagerScoutDossier & { region: string })[];
}

export async function hireManagerScoutNet(region: string, country: string, line: ManagerScoutNetLine): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/net", { region, country, line });
  return data;
}

export async function fireManagerScoutNet(region: string): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/net/fire", { region });
  return data;
}

export async function signManagerScoutNet(index: number): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/net/sign", { index });
  return data;
}

export interface ManagerScoutBrief {
  region: string; country: string; line: "GK" | "DEF" | "MID" | "FWD"; profile: "young" | "ready"; length: ManagerScoutLength;
}

export async function fetchManagerScouting(): Promise<ManagerScoutView> {
  const { data } = await api.get<ManagerScoutView>("/manager/scouting");
  return data;
}

export async function sendManagerScout(brief: ManagerScoutBrief): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/trip", brief);
  return data;
}

/** index = the dossier to sign; null = let them all go (closes the report). */
export async function signManagerScout(index: number | null): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/sign", { index });
  return data;
}

/** The real «Академия» card on trial: keep it for coins or decline. */
export async function realManagerScout(keep: boolean): Promise<ManagerScoutView> {
  const { data } = await api.post<ManagerScoutView>("/manager/scouting/real", { keep });
  return data;
}

// --- «Раздевалка» --------------------------------------------------------------------------------

export interface ManagerDressingPlayer {
  key: string; kind: string; name: string; position: string; rating: number; starter: boolean;
  /** Only footballers the club can lose have a mood. */
  moody: boolean; bench_streak: number; mood: "ok" | "doubt" | "unhappy";
}

export interface ManagerDressingView {
  enabled: boolean;
  captain: { key: string; name: string; starter: boolean } | null;
  players: ManagerDressingPlayer[];
  unhappy: number;
  /** −% on every line from the unhappy ones (already cut by the captain on the pitch). */
  unrest_pct: number;
  captain_pct: number;
  rules: {
    bench_rounds: number; unrest_pct: number; unrest_max_pct: number; captain_calm_pct: number;
    fav_goals: number; boycott_rounds: number; boycott_pct: number;
  };
  favourite: { key: string; name: string; goals: number; since: string; here: boolean } | null;
  boycott_left: number;
  season_running: boolean;
}

export async function fetchManagerDressing(): Promise<ManagerDressingView> {
  const { data } = await api.get<ManagerDressingView>("/manager/dressing");
  return data;
}

/** key = the new captain; null = nobody wears the armband. */
export async function setManagerCaptain(key: string | null): Promise<ManagerDressingView> {
  const { data } = await api.post<ManagerDressingView>("/manager/dressing/captain", { key });
  return data;
}

// --- «Дерби» и «Сборная недели» -----------------------------------------------------------------

export interface ManagerRivalRow {
  club_id: number; name: string; p: number; w: number; d: number; l: number; gf: number; ga: number;
  /** + wins in a row, − losses in a row. */
  streak: number;
}

export interface ManagerTotwPlayer {
  user_id: number; name: string; line: ManagerLine; avg: number; goals: number; club: string; division: number;
}

export interface ManagerRivalsView {
  enabled: boolean;
  rival: ManagerRivalRow | null;
  rows: ManagerRivalRow[];
  trophies: { vs: string; season: string; streak: number }[];
  rules: { min_meetings: number; ticket_pct: number; streak: number; totw_xp: number; totw_min_matches: number };
  team_of_week: { season: string; players: ManagerTotwPlayer[] } | null;
}

export async function fetchManagerRivals(): Promise<ManagerRivalsView> {
  const { data } = await api.get<ManagerRivalsView>("/manager/rivals");
  return data;
}

// --- «Музей клуба» -------------------------------------------------------------------------------

export interface ManagerLegend {
  id: number; name: string; flag: string; position: string; peak: number; goals: number; seasons: number; source: string;
}

export interface ManagerMuseumView {
  legends: ManagerLegend[];
  /** +% to the home tickets from the legends (frozen at the season start). */
  legend_pct: number;
  rules: { seasons: number; ticket_pct: number; max_pct: number };
  titles: number; euro_titles: number; seasons_played: number; best_division: string | null;
  derby_trophies: { vs: string; season: string; streak: number }[];
}

export async function fetchManagerMuseum(): Promise<ManagerMuseumView> {
  const { data } = await api.get<ManagerMuseumView>("/manager/museum");
  return data;
}

// --- «Аренда молодых» ----------------------------------------------------------------------------

export interface ManagerLoanRow { id: number; name: string; position: string; key: string; from_name?: string; to_name?: string }
export interface ManagerLoanOffer {
  id: number; from_name: string; name: string; position: string; flag: string; age: number; rating: number; stars: number;
}

export interface ManagerLoansView {
  enabled: boolean;
  rules: { max_age: number; peak_bonus: number };
  window_open: boolean;
  /** The club's alumni young enough to go on loan. */
  young: ManagerAlumnus[];
  /** Presidents' clubs the club has met or plays a league with. */
  targets: { club_id: number; name: string; division: number }[];
  out: ManagerLoanRow[];
  in: ManagerLoanRow[];
  offers: ManagerLoanOffer[];
}

export async function fetchManagerLoans(): Promise<ManagerLoansView> {
  const { data } = await api.get<ManagerLoansView>("/manager/loans");
  return data;
}

export async function offerManagerLoan(alumnusId: number, clubId: number): Promise<ManagerLoansView> {
  const { data } = await api.post<ManagerLoansView>("/manager/loans/offer", { alumnus_id: alumnusId, club_id: clubId });
  return data;
}

export async function answerManagerLoan(alumnusId: number, accept: boolean): Promise<ManagerLoansView> {
  const { data } = await api.post<ManagerLoansView>("/manager/loans/answer", { alumnus_id: alumnusId, accept });
  return data;
}

// --- «Еврокубок» ---------------------------------------------------------------------------------

export interface ManagerEuroMatch {
  a: string | null; b: string | null; hs: number | null; as: number | null; pens: number[] | null;
  winner: string | null; mine: boolean; bye: boolean; group: number | null; ko: boolean;
}

export interface ManagerEuroRow { club_id: number; name: string | null; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number; mine: boolean }

export interface ManagerEuroView {
  enabled: boolean; clubs: number; titles: number;
  prizes: { stage: string; amount: number }[];
  history: { season_key: string; winner: string | null }[];
  euro: null | {
    season_key: string; status: "active" | "finished"; played: number; total: number; next_at: string | null;
    groups: { name: string; table: ManagerEuroRow[] }[];
    results: ManagerEuroMatch[][];
    next: ManagerEuroMatch[];
    in: boolean; winner: string | null;
  };
}

export async function fetchManagerEuro(): Promise<ManagerEuroView> {
  const { data } = await api.get<ManagerEuroView>("/manager/euro");
  return data;
}

// --- «Стадион по секциям» ------------------------------------------------------------------------

export type ManagerStadiumCode = "vip" | "fan" | "roof";

export interface ManagerStadiumSection {
  code: ManagerStadiumCode; emoji: string; name: string; about: string; built: boolean; cost: number; seasons: number;
  ticket_pct: number; support_pct: number;
}

export interface ManagerStadiumView {
  enabled: boolean; window_open: boolean; free_budget: number;
  effects: { ticket_pct: number; support_pct: number };
  build: null | { code: ManagerStadiumCode; ready: string; cost: number; emoji: string; name: string; seasons_left: number };
  sections: ManagerStadiumSection[];
}

export async function fetchManagerStadium(): Promise<ManagerStadiumView> {
  const { data } = await api.get<ManagerStadiumView>("/manager/stadium");
  return data;
}

export async function buildManagerStadium(code: ManagerStadiumCode): Promise<ManagerStadiumView> {
  const { data } = await api.post<ManagerStadiumView>("/manager/stadium/build", { code });
  return data;
}

// --- «Тренерский рынок», «Карьера тренера», «Переговоры», «Глубина состава», «Презентация» ---

/** A coach of the market / a user-coach (manager_coaches.card). */
export interface ManagerMarketCoach extends ManagerCoach {
  id: number;
  kind: "npc" | "user";
  user_id: number | null;
  reputation: number;
  stars: number;
  /** % to every line in league matches. */
  pct: number;
  seasons_coached: number;
  titles: number;
  licence: "C" | "B" | "A" | "Pro";
  top_division: number;
  club_id: number | null;
  club_name: string | null;
  seeking: boolean;
  /** His asking wage at my club (euros; coins for a user-coach). */
  ask_wage: number | null;
  wage: number;
  wage_eur: number;
  seasons_left: number;
  release_fee: number | null;
  terms: { title_bonus?: number; release?: number; budget?: number; auto?: boolean; goal?: number; goal_failed?: string };
  history: { key: string; club: string; division: number; place: number; expected: number; rep: number; rounds: number; set: number }[];
  subs: { shift: number; extra: number };
  plan: string | null;
  wants: string | null;
  /** Why he can't coach my club (a user-coach's licence / conflict). */
  blocked?: string | null;
}

export interface ManagerCoachesView {
  enabled: boolean;
  window_open: boolean;
  coach: Partial<ManagerMarketCoach> & ManagerCoach & { source?: string; fire_cost: number };
  market: ManagerMarketCoach[];
}

export interface ManagerTalkClause {
  key: "wage" | "seasons" | "signing" | "title_bonus" | "release" | "budget" | "role" | "goal_bonus" | "promo_bonus" | "goal";
  label: string;
  kind: "money" | "coins" | "seasons" | "role" | "goal";
  min: number;
  max: number;
  step: number;
}

export type ManagerTalkTerms = Partial<Record<ManagerTalkClause["key"], number>> & { kind?: "buy" | "loan" | string; text?: string };

export interface ManagerTalk {
  id: number;
  subject: "coach" | "player" | "npc";
  ref_id: number;
  status: "open" | "agreed" | "walked" | "expired" | "cancelled";
  turn: "club" | "other";
  round: number;
  rounds: number;
  terms: ManagerTalkTerms;
  ask: ManagerTalkTerms;
  mood: number;
  /** An npc's patience left (cups of coffee); null for a user. */
  patience: number | null;
  history: { who: "club" | "other"; text: string; terms: ManagerTalkTerms | null; at: string }[];
  clauses: ManagerTalkClause[];
  version: number;
  deadline: string | null;
  /** Which side I am. */
  side: "club" | "other";
  my_turn: boolean;
  club: { id: number; name: string; look: ManagerLook } | null;
  who: {
    name: string; kind: "coach" | "player" | "agent"; user: boolean; emoji?: string; trait?: string | null; title?: string;
    nation?: string; quote?: string; stars?: number; rating?: number | null; position?: string | null; player?: string | null;
    photo?: string | null; owner?: string;
  };
  coins: boolean;
  last_word: boolean;
}

export interface ManagerCoachedClub {
  id: number;
  name: string;
  division: number;
  look: ManagerLook;
  rating: number;
  xi: ManagerSquadPlayer[];
  bench: ManagerSquadPlayer[];
  formation: string;
  next: ManagerNextMatch | null;
  plans: { code: string; name: string; emoji: string; about: string }[];
  plan: string | null;
  formations: string[];
  styles: ManagerStyle[];
  orders: { formation?: string; style?: ManagerStyle };
  /** He plays this club in «Карьера тренера» this season. */
  in_career?: boolean;
  /** The club's injuries — his calls. */
  injuries?: ManagerInjury[];
}

export interface ManagerCoachCareer {
  enabled: boolean;
  licences: string[];
  traits: (ManagerCoach & { code: string })[];
  can_start: boolean;
  career: (ManagerMarketCoach & { stats: { rounds?: number; set?: number; owed?: number }; orders: Record<string, string> }) | null;
  club: ManagerCoachedClub | null;
  talks: ManagerTalk[];
}

export interface ManagerDepthPlayer {
  key: string;
  name: string;
  position: string | null;
  line: ManagerLine;
  rating: number;
  kind: string;
  label: string;
  loan: boolean;
  status: "xi" | "bench" | "out";
  wage: number;
  coins: number;
  seasons_left: number | null;
  value: number;
  role: number | null;
  age?: number | null;
  flag?: string | null;
  auto: boolean;
  /** Contract bonuses: per goal or assist, on promotion (euros; coins for a user's player). */
  bonus?: { goal_bonus?: number; promo_bonus?: number };
  /** The contract / catalog deal / alumnus id the row acts on. */
  ref?: number | null;
  photo?: string | null;
  appearance?: MyPlayerAppearance | null;
  number?: number | null;
  /** Alumni: "filial" / "scout" / "free", the market's buy-back, young enough for «Аренда молодых». */
  source?: string;
  sell_back?: number | null;
  loanable?: boolean;
}

export interface ManagerDepthSlot {
  code: string;
  line: ManagerLine;
  /** The slot's ideal position (GK, LB, CB, …). */
  ideal: string;
  starter: string | null;
  /** Who comes in next, in order, with the rating drop against the starter (negative: he is stronger). */
  backups: { key: string; drop: number }[];
  /** The XI picked again without the starter; null for an academy kid. */
  injury: {
    in_key: string | null; in_name: string; in_rating: number; kid: boolean;
    xi_before: number; xi_after: number; line_before: number; line_after: number;
  } | null;
}

export interface ManagerDepth {
  formation: string;
  coach: string;
  lines: { line: ManagerLine; name: string; need: number; count: number; kids?: number; avg: number; thin: boolean }[];
  players: ManagerDepthPlayer[];
  /** The formation's slots as decks: the starter, the queue behind him and «что если травма». */
  slots?: ManagerDepthSlot[];
  totals: { wages: number; coins: number; owned_value: number; loaned_value: number; count: number; squad_max: number; loans: number };
}

export interface ManagerShow {
  name: string;
  rating: number;
  position: string | null;
  value: number;
  income: number;
  fans: number;
  photo?: string | null;
  appearance?: MyPlayerAppearance | null;
  stadium?: string | null;
  club: string;
}

export async function fetchManagerCoaches(): Promise<ManagerCoachesView> {
  const { data } = await api.get<ManagerCoachesView>("/manager/coaches");
  return data;
}

export async function fireManagerCoach(): Promise<ManagerCoachesView> {
  const { data } = await api.post<ManagerCoachesView>("/manager/coaches/fire");
  return data;
}

export async function fetchCoachCareer(): Promise<ManagerCoachCareer> {
  const { data } = await api.get<ManagerCoachCareer>("/manager/coach/career");
  return data;
}

export async function startCoachCareer(trait: string): Promise<ManagerCoachCareer> {
  const { data } = await api.post<ManagerCoachCareer>("/manager/coach/career", { trait });
  return data;
}

export async function setCoachSeeking(on: boolean): Promise<ManagerCoachCareer> {
  const { data } = await api.post<ManagerCoachCareer>("/manager/coach/seeking", { on });
  return data;
}

export async function setCoachInjury(key: string, decision: "rest" | "rush" | "play"): Promise<ManagerCoachCareer> {
  const { data } = await api.post<ManagerCoachCareer>("/manager/coach/injury", { key, decision });
  return data;
}

export async function setCoachOrders(orders: { formation?: string; style?: string; plan?: string }): Promise<ManagerCoachCareer> {
  const { data } = await api.post<ManagerCoachCareer>("/manager/coach/orders", orders);
  return data;
}

export async function resignCoach(): Promise<ManagerCoachCareer> {
  const { data } = await api.post<ManagerCoachCareer>("/manager/coach/resign");
  return data;
}

export async function fetchManagerTalks(): Promise<{ talks: ManagerTalk[] }> {
  const { data } = await api.get<{ talks: ManagerTalk[] }>("/manager/talks");
  return data;
}

export async function fetchManagerTalk(id: number): Promise<ManagerTalk> {
  const { data } = await api.get<ManagerTalk>(`/manager/talks/${id}`);
  return data;
}

export async function openManagerTalk(body: { subject: "coach" | "npc"; ref_id: number; kind?: "buy" | "loan"; terms?: ManagerTalkTerms }): Promise<ManagerTalk> {
  const { data } = await api.post<ManagerTalk>("/manager/talks", { terms: {}, ...body });
  return data;
}

export async function offerManagerTalk(id: number, terms: ManagerTalkTerms, version: number): Promise<ManagerTalk> {
  const { data } = await api.post<ManagerTalk>(`/manager/talks/${id}/offer`, { terms, version });
  return data;
}

export async function acceptManagerTalk(id: number, version: number): Promise<ManagerTalk> {
  const { data } = await api.post<ManagerTalk>(`/manager/talks/${id}/accept`, { version });
  return data;
}

export async function walkManagerTalk(id: number): Promise<ManagerTalk> {
  const { data } = await api.post<ManagerTalk>(`/manager/talks/${id}/walk`);
  return data;
}

export async function fetchManagerDepth(): Promise<ManagerDepth> {
  const { data } = await api.get<ManagerDepth>("/manager/squad");
  return data;
}

export async function seenManagerPresentation(): Promise<void> {
  await api.post("/manager/presentation/seen");
}

// --- «Свободные агенты» ---------------------------------------------------------------

export interface ManagerFreeAgent {
  index: number;
  name: string;
  country: string;
  flag: string;
  position: string;
  line: ManagerLine;
  age: number;
  rating: number;
  fee: number;
  wage: number;
  seasons: number;
  signed: boolean;
}

export interface ManagerFreeAgents {
  enabled: boolean;
  agents: ManagerFreeAgent[];
  lines: Record<string, string>;
  window_open: boolean;
  kid_rating: number;
  division_rating: number;
}

export async function fetchManagerFreeAgents(): Promise<ManagerFreeAgents> {
  const { data } = await api.get<ManagerFreeAgents>("/manager/free-agents");
  return data;
}

export async function signManagerFreeAgent(index: number): Promise<ManagerFreeAgents> {
  const { data } = await api.post<ManagerFreeAgents>("/manager/free-agents/sign", { index });
  return data;
}
