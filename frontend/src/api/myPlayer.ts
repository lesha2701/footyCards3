import { api } from "@/lib/api";

/** The same attack/defense pair every card in the game has. */
export type MyPlayerAttr = "atk" | "def";
export type MyPlayerTier = "bronze" | "silver" | "gold" | "legend";

export interface MyPlayerAppearance {
  skin: number;
  hair: number;
  hair_color: number;
  beard: number;
  eye_color: number;
  kit: number;
  kit_pattern: number;
}

export interface MyPlayer {
  name: string;
  number: number;
  position: string;
  category: "GK" | "DEF" | "MID" | "FWD";
  appearance: MyPlayerAppearance;
  attributes: Record<MyPlayerAttr, number>;
  rating: number;
  attack_rating: number;
  defense_rating: number;
  tier: MyPlayerTier;
  tier_label: string;
  /** The attribute that matters most at this position. */
  key_attr: MyPlayerAttr;
  /** Equipped cosmetics (codes from the shop catalog). */
  accessory?: string | null;
  background?: string | null;
  /** Card effect (fx_sparkle | fx_fire | fx_lightning). */
  effect?: string | null;
  /** National team. */
  country?: string | null;
  /** Goal celebration (cosmetic). */
  celebration?: string | null;
  /** Walk-out before key moments and duels; trophy showcase (null = wooden). */
  walkout?: string | null;
  showcase?: string | null;
  /** «Карьера Pro» is active. */
  pro?: boolean;
  /** A portrait drawn to order (static path), shown instead of the avatar. */
  portrait?: string | null;
}

export type MyPlayerCosmeticKind =
  | "accessory"
  | "background"
  | "effect"
  | "hair"
  | "celebration"
  | "ball"
  | "boots"
  | "gloves"
  | "walkout"
  | "showcase"
  | "feint";
export type MyPlayerDrill = "shot" | "dribble" | "pass" | "tackle" | "save" | "freekick" | "goalkick"
  | "dribble_beat" | "dribble_keeper" | "dribble_cross" | "dribble_through";
export type MyPlayerIntensity = "recovery" | "normal" | "intense";
export type MyPlayerStaffPost = "fitness" | "massage" | "nutrition" | "technique";
export type MyPlayerRarity = "common" | "rare" | "epic" | "legendary";

/** Effects of one member (only his post's keys). */
export type MyPlayerStaffEffects = Partial<Record<
  "fitness_regen" | "fitness_drain_cut" | "fitness_risk_cut" | "massage_fresh" | "massage_injury_cut"
  | "nutrition_xp_pct" | "technique_hit_xp" | "technique_zone_pct", number>>;

export interface MyPlayerStaffMember {
  resident_id: number;
  /** No longer held (sold) — gives nothing. */
  gone: boolean;
  working: boolean;
  name?: string;
  title?: string | null;
  icon?: string;
  image_path?: string | null;
  rarity?: MyPlayerRarity;
  /** His profession fits the post (else offpro_pct of the effect). */
  fits?: boolean;
  /** This week's wage is paid. */
  paid?: boolean;
  wage?: number;
  effects?: MyPlayerStaffEffects;
}

export interface MyPlayerStaffCandidate {
  resident_id: number;
  name: string;
  title: string | null;
  icon: string;
  image_path: string | null;
  rarity: MyPlayerRarity;
  fits: boolean;
  wage: number;
  effects: MyPlayerStaffEffects;
  /** Already on this post of the staff. */
  busy_post: MyPlayerStaffPost | null;
}

export interface MyPlayerStaff {
  enabled: boolean;
  week: string;
  posts: { code: MyPlayerStaffPost; name: string; emoji: string; about: string; member: MyPlayerStaffMember | null }[];
  unpaid_wages: number;
  offpro_pct: number;
  massage_ready: boolean;
  intensities: { code: MyPlayerIntensity; name: string; hint: string }[];
  intensity: {
    recovery_xp_pct: number; intense_xp_pct: number; recovery_fresh_pct: number;
    intense_fresh: number; intense_risk_pct: number; micro_injury_fresh: number;
  };
  /** «Пик формы»: `days` daily trainings in a row → +`rating` in matches while it holds. */
  peak: { days: number; rating: number; active: boolean; left: number };
}

export interface MyPlayerTrainingReport {
  intensity: MyPlayerIntensity;
  hits: number;
  xp: number;
  fresh_before: number;
  fresh_after: number;
  micro_injury: boolean;
  streak: number;
  peak: MyPlayerStaff["peak"] | null;
}

export interface MyPlayerTrophy {
  id: number;
  code: string;
  name: string;
  icon: string;
  image_path: string | null;
  message: string | null;
  granted_at: string;
}

export interface MyPlayerAttention {
  create: boolean;
  level_up: boolean;
  points: boolean;
  training: boolean;
  income: boolean;
  career_offers: boolean;
  /** «Спонсор»: a contract to sign or coins to collect. */
  sponsor?: boolean;
}

export interface MyPlayerSponsorBadge {
  code: string;
  name: string;
  emoji: string;
  color: string;
  premium: boolean;
}

export interface MyPlayerPatron {
  /** 0 = not a «Меценат» yet. */
  level: number;
  name: string | null;
  sent: number;
  next_at: number | null;
}

export interface MyPlayerCabinet {
  /** Showcase style item; null = the wooden one. */
  showcase: string | null;
  totals: Partial<Record<"seasons" | "matches" | "goals" | "assists" | "titles" | "top_scorer" | "mvp", number>>;
  cups: number;
  patron: MyPlayerPatron;
}

export interface MyPlayerSkillOption {
  code: string;
  name: string;
  icon: string;
  effect: string;
  bonus_phrase: string;
}

/** Skill of «Мой игрок» — bought and leveled exactly like a card skill
 * (tokens + coins at the card-skill prices from the admin panel). */
export interface MyPlayerSkill {
  /** The card-skill mechanic is on. */
  enabled: boolean;
  code: string | null;
  name: string | null;
  icon: string | null;
  /** 0 = no skill yet. */
  level: number;
  level_label: string | null;
  upgrade: { to_level: number; token_cost: number; coin_cost: number } | null;
  assign_token_cost: number;
  assign_coin_cost: number;
  replace_token_cost: number;
  replace_coin_cost: number;
  /** Skill-token balance by skill code. */
  tokens: Record<string, number>;
  options: MyPlayerSkillOption[];
}

export interface MyPlayerCosmeticItem {
  code: string;
  kind: MyPlayerCosmeticKind;
  name: string;
  /** Coins / Telegram Stars; 0 = not sold for that currency. */
  price: number;
  stars_price: number;
  owned: boolean;
  /** «Статус» the item adds (premium style items). */
  status?: number;
  /** Premium hairstyle: the appearance hair index it sets. */
  hair_index?: number | null;
  /** Limited item: copies in all, sold, my number. */
  supply?: number | null;
  sold?: number | null;
  edition?: number | null;
}

export interface MyPlayerLeaderboardEntry {
  rank: number;
  user_id: number;
  is_me: boolean;
  user_name: string;
  level: number;
  player: MyPlayer;
}

export interface MyPlayerView {
  enabled: boolean;
  /** Coin balance, to refresh the top bar after a purchase. */
  balance: number;
  player: MyPlayer | null;
  xp: number;
  level: number;
  xp_into_level: number;
  xp_for_next: number;
  xp_today: number;
  xp_daily_cap: number;
  xp_per_reward: number;
  xp_career_match: number;
  xp_stratego_match: number;
  xp_player_career_match: number;
  /** XP bonus from «Имущество», percent. */
  xp_bonus_pct: number;
  points_available: number;
  points_per_level: number;
  level_seen: number;
  /** Set until the level-up screen is acknowledged. */
  level_up: { from_level: number; to_level: number; points: number } | null;
  rating_cap: number;
  at_rating_cap: boolean;
  tier_thresholds: number[];
  appearance_options: Record<keyof MyPlayerAppearance, number>;
  attr_labels: Record<MyPlayerAttr, string>;
  next_tier_at: number | null;
  skill: MyPlayerSkill | null;
  training: {
    /** The free daily run is used up. */
    done_today: boolean;
    /** A run can start now (free one left, or a bought credit). */
    can_train: boolean;
    extra_credits: number;
    /** «Моя вилла»: a pitch on the plot gives one more free training a day; villa_left — not done yet today. */
    villa_perk?: boolean;
    villa_left?: boolean;
    extra_bought_today: number;
    extra_max: number;
    extra_left_today: number;
    extra_coins_price: number;
    extra_stars_price: number;
    xp_base: number;
    xp_per_hit: number;
    max_hits: number;
    /** Today's drill — follows the weekday and the player's line. */
    drill: { code: MyPlayerDrill; name: string; hint: string };
    /** Free trainings in a row; every streak_days pays streak_tokens skill tokens. */
    streak: number;
    streak_days: number;
    streak_tokens: number;
    streak_left: number;
    freshness_bonus: number;
    /** «Личный штаб»: wider target %, + XP a hit, + XP %. */
    zone_pct?: number;
    hit_xp_bonus?: number;
    xp_pct_bonus?: number;
    intensity?: MyPlayerIntensity;
    /** 3D (default) or 2D, and the XP % a 2D run pays. */
    view?: MyPlayerTrainingView;
    xp_2d_pct?: number;
  };
  cosmetics: {
    owned: string[];
    accessory: string | null;
    background: string | null;
    effect: string | null;
    hair: string | null;
    celebration: string | null;
    ball?: string | null;
    boots?: string | null;
    gloves?: string | null;
    walkout?: string | null;
    showcase?: string | null;
    feint?: string | null;
    catalog: MyPlayerCosmeticItem[];
  };
  freshness: {
    value: number;
    /** Rating points lost in matches right now. */
    penalty: number;
    max_penalty: number;
    regen_per_hour: number;
    regen_bonus: number;
    per_match: number;
    training: number;
  } | null;
  role_change: { coins_price: number; stars_price: number } | null;
  trophies: MyPlayerTrophy[];
  /** What the top-bar dot is for. */
  attention: MyPlayerAttention;
  /** This week's sponsor on the kit; the trophy cabinet. */
  sponsor?: MyPlayerSponsorBadge | null;
  cabinet?: MyPlayerCabinet | null;
  /** Countries the player can represent. */
  countries: string[];
  /** Only on the training-finish response. */
  training_xp?: number | null;
  streak_reward?: { tokens: number; skill_code: string; skill_name: string; skill_icon: string; streak: number } | null;
  staff?: MyPlayerStaff | null;
  /** Only on the training-finish response. */
  training_report?: MyPlayerTrainingReport | null;
  /** Only on the massage response. */
  massage_fresh?: number | null;
}

export interface MyPlayerDraft {
  name: string;
  number: number;
  position: string;
  appearance: MyPlayerAppearance;
  country?: string | null;
}

export async function fetchMyPlayer(): Promise<MyPlayerView> {
  const { data } = await api.get<MyPlayerView>("/my-player");
  return data;
}

export async function createMyPlayer(draft: MyPlayerDraft): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player", draft);
  return data;
}

export async function updateMyPlayer(patch: Partial<MyPlayerDraft>): Promise<MyPlayerView> {
  const { data } = await api.patch<MyPlayerView>("/my-player", patch);
  return data;
}

export async function trainMyPlayer(attr: MyPlayerAttr, points: number): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/train", { attr, points });
  return data;
}

export interface MyPlayerPublic {
  player: MyPlayer | null;
  level: number | null;
  trophies: MyPlayerTrophy[];
  cabinet?: MyPlayerCabinet | null;
  sponsor?: MyPlayerSponsorBadge | null;
}

export async function fetchPublicMyPlayer(userId: number): Promise<MyPlayerPublic> {
  const { data } = await api.get<MyPlayerPublic>(`/my-player/users/${userId}`);
  return data;
}

export async function setMyPlayerSkill(code: string): Promise<MyPlayerView> {
  const { data } = await api.put<MyPlayerView>("/my-player/skill", { code });
  return data;
}

/** The run the server opened: its drill is the one to play (an extra run of
 * the day gets the other drill). */
export type MyPlayerTrainingStart = { max_hits: number; min_seconds: number; drill: MyPlayerDrill; name: string; hint: string };

export type MyPlayerTrainingView = "3d" | "2d";

export async function startMyPlayerTraining(
  intensity: MyPlayerIntensity = "normal",
  view?: MyPlayerTrainingView,
): Promise<MyPlayerTrainingStart> {
  const { data } = await api.post<MyPlayerTrainingStart>("/my-player/training/start", { intensity, view });
  return data;
}

export async function setMyPlayerTrainingView(view: MyPlayerTrainingView): Promise<MyPlayerView> {
  const { data } = await api.put<MyPlayerView>("/my-player/training/view", { view });
  return data;
}

// --- «Личный штаб» ---------------------------------------------------------------

export async function fetchStaffCandidates(post: MyPlayerStaffPost): Promise<MyPlayerStaffCandidate[]> {
  const { data } = await api.get<{ candidates: MyPlayerStaffCandidate[] }>(`/my-player/staff/${post}/candidates`);
  return data.candidates;
}

export async function hireStaff(post: MyPlayerStaffPost, residentId: number): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>(`/my-player/staff/${post}/hire`, { resident_id: residentId });
  return data;
}

export async function fireStaff(post: MyPlayerStaffPost): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>(`/my-player/staff/${post}/fire`);
  return data;
}

export async function payStaffWeek(): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/staff/pay");
  return data;
}

export async function staffMassage(): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/staff/massage");
  return data;
}

export async function finishMyPlayerTraining(
  hits: number, view?: MyPlayerTrainingView, gatesMissed = 0,
): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/training/finish", { hits, view, gates_missed: gatesMissed });
  return data;
}

export async function buyMyPlayerCosmetic(code: string): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/cosmetics/buy", { code });
  return data;
}

export async function equipMyPlayerCosmetic(kind: MyPlayerCosmeticKind, code: string | null): Promise<MyPlayerView> {
  const { data } = await api.put<MyPlayerView>("/my-player/cosmetics/equip", { kind, code });
  return data;
}

export async function fetchMyPlayerLeaderboard(
  scope: "all" | "friends",
): Promise<{ scope: string; entries: MyPlayerLeaderboardEntry[]; me: MyPlayerLeaderboardEntry | null }> {
  const { data } = await api.get(`/my-player/leaderboard`, { params: { scope } });
  return data;
}

export async function upgradeMyPlayerSkill(): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/skill/upgrade");
  return data;
}

export async function buyExtraTraining(): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/extra-training/buy");
  return data;
}

export interface MyPlayerStarsInvoice {
  invoice_link: string;
  payload_token: string;
  stars_amount: number;
}

export type MyPlayerStarsPurchase =
  | { purchase: "training" }
  | { purchase: "item"; itemId: number }
  | { purchase: "cosmetic"; code: string }
  | { purchase: "role"; position: string }
  | { purchase: "career"; code: "pro" | "agent" | "refresh" | "heal" | "save_offer" | "fast"; arg?: string }
  | { purchase: "manager"; code: string }
  | { purchase: "sponsor" }
  | { purchase: "gift"; friendId: number; code: string }
  | { purchase: "portrait"; orderId: number };

export async function createMyPlayerStarsInvoice(order: MyPlayerStarsPurchase): Promise<MyPlayerStarsInvoice> {
  const { data } = await api.post<MyPlayerStarsInvoice>("/my-player/stars-invoice", {
    purchase: order.purchase,
    item_id: order.purchase === "item" ? order.itemId : order.purchase === "gift" ? order.friendId
      : order.purchase === "portrait" ? order.orderId : null,
    code: order.purchase === "cosmetic" || order.purchase === "career" || order.purchase === "manager" || order.purchase === "gift"
      ? order.code : null,
    position: order.purchase === "role" ? order.position : order.purchase === "career" ? order.arg ?? null : null,
  });
  return data;
}

export async function fetchMyPlayerStarsInvoiceStatus(
  payloadToken: string,
): Promise<{ status: "pending" | "completed"; my_player_result?: { kind: string; name?: string } | null }> {
  const { data } = await api.get(`/my-player/stars-invoices/${payloadToken}`);
  return data;
}

export async function ackMyPlayerLevelUp(): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/level-seen");
  return data;
}

export async function changeMyPlayerRole(position: string): Promise<MyPlayerView> {
  const { data } = await api.post<MyPlayerView>("/my-player/role", { position });
  return data;
}

export interface MyPlayerDuelSide extends MyPlayer {
  /** Rating as fielded in the duel (fatigue included). */
  match_rating: number | null;
}

export interface MyPlayerDuel {
  id: number;
  created_at: string;
  as_challenger: boolean;
  opponent_user_id: number;
  opponent_name: string;
  my_goals: number;
  opp_goals: number;
  result: "win" | "draw" | "loss";
  reward_coins: number;
  events: { n: number; side: "me" | "opp"; outcome: "goal" | "save" | "miss" }[];
  me: MyPlayerDuelSide | null;
  opp: MyPlayerDuelSide | null;
}

export interface MyPlayerDuels {
  enabled: boolean;
  left_today: number;
  per_day: number;
  reward_win: number;
  reward_draw: number;
  xp: number;
  attacks: number;
  friends: { user_id: number; user_name: string; level: number; player: MyPlayer }[];
  recent: MyPlayerDuel[];
}

export async function fetchMyPlayerDuels(): Promise<MyPlayerDuels> {
  const { data } = await api.get<MyPlayerDuels>("/my-player/duels");
  return data;
}

export async function playMyPlayerDuel(opponentUserId: number): Promise<{ duel: MyPlayerDuel; duels: MyPlayerDuels; balance: number }> {
  const { data } = await api.post<{ duel: MyPlayerDuel; duels: MyPlayerDuels; balance: number }>("/my-player/duels", {
    opponent_user_id: opponentUserId,
  });
  return data;
}

// --- «Спонсор», gifts, «Зал славы» ---------------------------------------------------

export interface MyPlayerSponsorGoal {
  code: string;
  label: string;
  target: number;
  coins: number;
  /** Counts only with the premium contract. */
  premium_only: boolean;
  value?: number;
  done?: boolean;
  claimed?: boolean;
  /** Premium-only goal of a free contract. */
  locked?: boolean;
}

export interface MyPlayerSponsorBrand {
  code: string;
  name: string;
  emoji: string;
  color: string;
  goals: MyPlayerSponsorGoal[];
}

export interface MyPlayerSponsorView {
  week: string;
  ends_at: string;
  stars: number;
  premium_pct: number;
  bonus_coins: number;
  /** The week's three brands while no contract is signed. */
  offers: MyPlayerSponsorBrand[];
  contract: (MyPlayerSponsorBrand & {
    premium: boolean;
    bonus: { coins: number; claimed: boolean; ready: boolean };
  }) | null;
  /** On claim: the new coin balance. */
  balance?: number;
}

export async function fetchMyPlayerSponsor(): Promise<MyPlayerSponsorView> {
  const { data } = await api.get<MyPlayerSponsorView>("/my-player/sponsor");
  return data;
}

export async function signMyPlayerSponsor(brand: string): Promise<MyPlayerSponsorView> {
  const { data } = await api.post<MyPlayerSponsorView>("/my-player/sponsor", { brand });
  return data;
}

export async function claimMyPlayerSponsor(goal: string): Promise<MyPlayerSponsorView> {
  const { data } = await api.post<MyPlayerSponsorView>("/my-player/sponsor/claim", { goal });
  return data;
}

export interface MyPlayerGiftFriend {
  user_id: number;
  user_name: string;
  player_name: string;
  player: MyPlayer;
}

export interface MyPlayerGifts {
  friends: MyPlayerGiftFriend[];
  received: { id: number; from_name: string; kind: string; name: string; at: string }[];
  patron: MyPlayerPatron;
}

export interface MyPlayerGiftOption {
  /** training | pro | cosmetic:<code> */
  code: string;
  /** training | pro | a cosmetic kind */
  kind: string;
  name: string;
  stars: number;
  limited?: number | null;
}

export async function fetchMyPlayerGifts(): Promise<MyPlayerGifts> {
  const { data } = await api.get<MyPlayerGifts>("/my-player/gifts");
  return data;
}

export async function fetchMyPlayerGiftOptions(friendId: number): Promise<{
  friend: { user_id: number; user_name: string; player_name: string };
  options: MyPlayerGiftOption[];
}> {
  const { data } = await api.get(`/my-player/gifts/${friendId}`);
  return data;
}

export type MyPlayerHallMetric = "goals" | "assists" | "titles" | "matches" | "golden_ball" | "trophies";

export interface MyPlayerHallOfFame {
  metric: MyPlayerHallMetric;
  entries: { place: number; user_id: number; user_name: string; value: number; player: MyPlayer }[];
  me: { place: number; value: number } | null;
}

export async function fetchMyPlayerHallOfFame(metric: MyPlayerHallMetric): Promise<MyPlayerHallOfFame> {
  const { data } = await api.get<MyPlayerHallOfFame>("/my-player/hall-of-fame", { params: { metric } });
  return data;
}

export interface MyPlayerPortraitOrder {
  id: number;
  status: "paid" | "done" | "refunded";
  wishes: string;
  has_photo: boolean;
  stars: number;
  image_path: string | null;
  paid_at: string | null;
}

export interface MyPlayerPortraitView {
  stars: number;
  slots_left: number;
  portrait_path: string | null;
  /** The latest paid order (null — never ordered). */
  order: MyPlayerPortraitOrder | null;
}

export async function fetchMyPlayerPortrait(): Promise<MyPlayerPortraitView> {
  const { data } = await api.get<MyPlayerPortraitView>("/my-player/portrait");
  return data;
}

/** The wishes and an optional photo of the player himself, before paying. */
export async function saveMyPlayerPortraitDraft(wishes: string, photo: File | null): Promise<{ order_id: number; stars: number }> {
  const form = new FormData();
  form.append("wishes", wishes);
  if (photo) {
    form.append("own_photo", "true");
    form.append("photo", photo);
  }
  const { data } = await api.post<{ order_id: number; stars: number }>("/my-player/portrait", form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}
