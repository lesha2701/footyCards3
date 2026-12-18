import type { Page, Pack, PackRarityProbability, Player, Rarity, TradeOffer, TradeStatus } from "@/types";

export interface DashboardChartPoint {
  date: string;
  count: number;
}

export interface RecentAdminAction {
  id: number;
  admin_id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  created_at: string;
}

export interface Dashboard {
  total_users: number;
  active_users_7d: number;
  total_packs_opened: number;
  total_cards_issued: number;
  total_trades: number;
  coins_in_circulation: number;
  registrations_by_day: DashboardChartPoint[];
  pack_openings_by_day: DashboardChartPoint[];
  recent_actions: RecentAdminAction[];
  new_users_24h: number;
  active_users_24h: number;
  stars_24h: number;
  stars_purchases_24h: number;
  server_errors_24h: number;
}

export interface AdminUser {
  id: number;
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  balance: number;
  is_admin: boolean;
  is_banned: boolean;
  game_rewards_blocked: boolean;
  is_trade_banned: boolean;
  arena_rating: number;
  created_at: string;
  last_seen_at: string | null;
}

export interface PackPreview {
  simulations: number;
  cards_per_open: number;
  rarity_distribution: { rarity: Rarity; count: number; percentage: number }[];
}

export interface StarsDonationSummary {
  total_stars: number;
  total_purchases: number;
}

export interface TopSupporter {
  user_id: number;
  user_telegram_id: number;
  user_username: string | null;
  user_display_name: string;
  total_stars: number;
  purchase_count: number;
}

export type StarsReceiptStatus = "pending" | "delivered" | "failed" | "refunded";
export type StarsReceiptFilter = "problems" | "all" | StarsReceiptStatus;

/** One received Stars payment and how its delivery went. */
export interface StarsPaymentReceipt {
  id: number;
  telegram_payment_charge_id: string;
  telegram_user_id: number;
  user_id: number | null;
  user_username: string | null;
  user_display_name: string | null;
  product: string;
  stars_amount: number;
  status: StarsReceiptStatus;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
  /** Still retried by the bot automatically (false = waits for an admin). */
  auto_retry: boolean;
  created_at: string;
  delivered_at: string | null;
  refunded_at: string | null;
}

export interface StarsPackPurchase {
  id: number;
  user_id: number;
  user_telegram_id: number;
  user_username: string | null;
  user_display_name: string;
  pack_id: number;
  pack_name: string;
  stars_amount: number;
  telegram_payment_charge_id: string | null;
  completed_at: string;
}

export interface AdminActionLog {
  id: number;
  admin_id: number;
  admin_username: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  ip_address: string | null;
  extra: string | null;
  created_at: string;
}

export interface GameConfig {
  calendar_catchup_coins: number;
  calendar_catchup_stars: number;
  calendar_catchup_max_per_month: number;
  club_pass_enabled: boolean;
  club_pass_stars: number;
  club_pass_daily_coins: number;
  club_pass_daily_pack_id: number | null;
  club_pass_extra_rewarded_attempts: number;
  club_pass_bonus_coins: number;
  club_pass_bonus_pack_id: number | null;
  club_pass_bonus_card_rarity: string | null;
  club_pass_season_xp_bonus_pct: number;
  club_pass_free_catchups: number;
  club_pass_status: number;
  season_premium_status: number;
  artifacts_enabled: boolean;
  artifact_slots: number;
  artifact_max_opp_pct: number;
  artifact_max_stat: number;
  club_emblems_enabled: boolean;
  club_donation_enabled: boolean;
  club_donation_coins_per_star: number;
  club_donation_star_options: number[];
  club_sponsor_silver_stars: number;
  club_sponsor_gold_stars: number;
  club_card_market_enabled: boolean;
  club_card_sell_pct: number;
  club_card_exchange_count: number;
  club_card_exchange_pack_id: number | null;
  club_announcement_cooldown_minutes: number;
  club_quests_enabled: boolean;
  club_league_season_weeks: number;
  club_league_promote_count: number;
  club_league_relegate_count: number;
  club_league_division_reward_pct: number[];
  club_war_enabled: boolean;
  club_war_start_weekday: number;
  club_war_start_hour: number;
  club_war_duration_hours: number;
  club_war_min_members: number;
  club_war_member_cap: number;
  club_war_win_budget: number;
  club_war_draw_budget: number;
  club_war_loss_budget: number;
  club_war_win_member_coins: number;
  club_war_min_points: number;
  club_reward_min_tenure_hours: number;
  club_rejoin_cooldown_hours: number;
  club_captain_absent_days: number;
  weekly_cup_enabled: boolean;
  weekly_cup_games: string[];
  weekly_cup_best_of: number;
  weekly_cup_prizes: number[];
  match_day_enabled: boolean;
  match_day_exact_coins: number;
  match_day_diff_coins: number;
  match_day_outcome_coins: number;
  match_day_auto_enabled: boolean;
  match_day_leagues: number[];
  club_raid_enabled: boolean;
  club_raid_hp_per_member: number;
  club_raid_attacks_per_day: number;
  club_raid_shots: number;
  club_raid_damage_per_goal: number;
  club_raid_reward_coins: number;
  club_raid_reward_pack_id: number | null;
  club_raid_reward_budget: number;
  auction_enabled: boolean;
  auction_durations_hours: number[];
  auction_fixed_duration_hours: number;
  auction_fee_pct: number;
  auction_min_increment_pct: number;
  auction_min_increment_coins: number;
  auction_min_price: number;
  auction_max_active_lots: number;
  auction_snipe_window_seconds: number;
  auction_snipe_extend_seconds: number;
  auction_min_account_age_days: number;
  auction_max_wins_per_seller_daily: number;
  agent_license_enabled: boolean;
  agent_license_stars: number;
  agent_license_days: number;
  agent_license_min_account_age_days: number;
  agent_license_requires_verified: boolean;
  club_pass_frame_cosmetic_id: number | null;
  club_pass_badge_id: number | null;
  club_pass_ad_free: boolean;
  season_pass_enabled: boolean;
  season_xp_per_game: number;
  season_xp_per_daily_claim: number;
  starter_offer_enabled: boolean;
  starter_offer_hours: number;
  starter_offer_stars: number;
  starter_offer_coins: number;
  starter_offer_pack_id: number | null;
  starter_offer_cosmetic_id: number | null;
  starter_offer_for_all: boolean;
  starter_offer_all_since: string | null;
  club_creation_cost_coins: number;
  club_daily_reward_coins: number;
  club_tournament_cooldown_hours: number;
  club_form_window_matches: number;
  club_form_bonus_per_result: number;
  club_tournament_budget_place_1: number;
  club_tournament_budget_place_2: number;
  club_tournament_budget_place_3: number;
  club_tournament_budget_place_4: number;
  club_tournament_budget_place_5: number;
  club_tournament_budget_place_6: number;
  club_tournament_budget_place_7: number;
  club_tournament_budget_place_8: number;
  club_match_reward_win: number;
  club_match_reward_draw: number;
  club_match_reward_loss: number;
  club_member_match_reward_win: number;
  club_member_match_reward_draw: number;
  club_member_match_reward_loss: number;
  club_games_hourly_limit: number;
  club_game_daily_reward_limit: number;
  club_game_reward_cap: number;
  club_penalty_daily_reward_limit: number;
  club_penalty_reward_win: number;
  club_penalty_reward_loss: number;
  club_penalty_bot_miss_chance: number;
  club_position_match_daily_reward_limit: number;
  club_position_match_max_mistakes: number;
  club_position_match_reward_perfect: number;
  club_position_match_reward_min: number;
  club_position_match_penalty_per_mistake: number;
  fut_draft_entry_cost: number;
  fut_draft_weak_chance: number;
  fut_draft_normal_chance: number;
  fut_draft_strong_chance: number;
  fut_draft_top_chance: number;
  fut_draft_jackpot_chance: number;
  fut_draft_reward_win_0: number;
  fut_draft_reward_win_1: number;
  fut_draft_reward_win_2: number;
  fut_draft_reward_win_3: number;
  fut_draft_reward_win_4: number;
  fut_draft_club_bonus_per_extra: number;
  fut_draft_country_bonus_per_extra: number;
  fut_draft_round_bot_boost_pct: number;
  club_tactical_tackle_attempt_chance: number;
  club_tactical_injury_chance: number;
  club_training_boost_pct: number;
  club_training_uses_per_tournament: number;
  memory_daily_reward_limit: number;
  memory_reward_cap: number;
  suspicious_memory_score_threshold: number;
  match_reward_win: number;
  match_reward_draw: number;
  match_reward_loss: number;
  difficulty_easy_multiplier: number;
  difficulty_medium_multiplier: number;
  difficulty_hard_multiplier: number;
  suspicious_score_margin: number;
  match_shot_miss_chance_min: number;
  match_shot_miss_chance_max: number;
  match_defender_block_chance_min: number;
  match_defender_block_chance_max: number;
  match_shot_type_in_box_weight: number;
  match_shot_type_long_range_weight: number;
  match_shot_type_empty_net_weight: number;
  match_attack_shoot_miss_chance_min: number;
  match_attack_shoot_miss_chance_max: number;
  match_pass_fail_chance_min: number;
  match_pass_fail_chance_max: number;
  match_receiver_shot_miss_chance_min: number;
  match_receiver_shot_miss_chance_max: number;
  match_tackle_foul_chance_min: number;
  match_tackle_foul_chance_max: number;
  match_tackle_red_chance_min: number;
  match_tackle_red_chance_max: number;
  match_block_fail_chance_min: number;
  match_block_fail_chance_max: number;
  match_keeper_save_chance_min: number;
  match_keeper_save_chance_max: number;
  match_red_card_strength_penalty_pct: number;
  match_penalty_gk_rating_penalty: number;
  arena_style_matchup_bonus_pct: number;
  arena_share_exponent: number;
  arena_shot_exponent: number;
  arena_edge_rating_per_10pct: number;
  arena_edge_rating_max: number;
  arena_formation_effect_pct: number;
  arena_moment_seconds: number;
  arena_auto_best_pct: number;
  arena_abandon_minutes: number;
  arena_hint_accuracy_pct: number;
  arena_goal_bonus_coins: number;
  arena_cup_enabled: boolean;
  arena_cup_weekdays: number[];
  arena_cup_round_rewards: number[];
  arena_cup_round_strength_pct: number[];
  arena_points_k: number;
  arena_points_scale: number;
  arena_shield_matches: number;
  arena_matchmaking_window: number;
  arena_division_min_points: number[];
  arena_division_reward_coins: number[];
  arena_division_coin_pct: number[];
  saboteur_line_base_reward: number;
  saboteur_line_growth: number;
  saboteur_max_steward_count: number;
  saboteur_daily_limit: number;
  penalty_reward_win: number;
  penalty_reward_draw: number;
  penalty_reward_loss: number;
  penalty_bot_miss_chance: number;
  penalty_placement_max_pct: number;
  penalty_daily_limit: number;
  free_kick_period_min_ms: number;
  free_kick_period_max_ms: number;
  free_kick_base_stake: number;
  free_kick_daily_limit: number;
  free_kick_hourly_limit: number;
  free_kick_3d_kicks: number;
  free_kick_3d_goal_coins: number;
  free_kick_3d_corner_bonus: number;
  free_kick_3d_curl_bonus: number;
  free_kick_3d_near_coins: number;
  free_kick_refill_daily_limit: number;
  free_kick_refill_coins: number;
  free_kick_refill_stars: number;
  free_kick_streak_3_bonus: number;
  free_kick_streak_5_bonus: number;
  free_kick_streak_10_bonus: number;
  free_kick_challenge_kicks: number;
  free_kick_challenge_rating: number;
  free_kick_challenge_coins_per_hit: number;
  free_kick_challenge_perfect_bonus: number;
  hourly_game_limit: number;
  matchmaking_enabled: boolean;
  wheel_enabled: boolean;
  trades_enabled: boolean;
  leagues_enabled: boolean;
  free_pack_interval_hours: number;
  bot_daily_digest_enabled: boolean;
  bot_daily_digest_hour: number;
  bot_comeback_enabled: boolean;
  bot_comeback_days: number;
  bot_comeback_hour: number;
  comeback_gift_enabled: boolean;
  comeback_gift_days: number;
  comeback_gift_cooldown_days: number;
  comeback_gift_coins: number;
  comeback_gift_pack_slug: string;
  gift_transfer_stars: number;
  stars_patron_enabled: boolean;
  stars_patron_week_min: number;
  stars_patron_week_places: number;
  stars_patron_week_card_rarity: string;
  stars_patron_week_coins: number;
  stars_praetorian_threshold: number;
  stars_praetorian_badge_id: number | null;
  shop_daily_offer_enabled: boolean;
  shop_daily_offer_discount_pct: number;
  shop_daily_offer_pack_id: number | null;
  club_league_enabled: boolean;
  club_league_points_game: number;
  club_league_points_pack: number;
  club_league_points_task: number;
  club_league_lost_game_pct: number;
  club_league_min_game_seconds: number;
  club_league_member_weekly_cap: number;
  club_league_rewards: number[];
  career_enabled: boolean;
  career_place_rewards: number[];
  career_difficulty_reward_pct: number[];
  career_difficulty_rating_offset: number[];
  career_match_reward_win: number;
  career_match_reward_draw: number;
  career_bot_growth_tenths: number;
  career_fatigue_per_match: number;
  career_fatigue_recovery: number;
  career_fatigue_penalty_pct: number;
  career_injury_chance_pct: number;
  career_yellow_chance_pct: number;
  career_red_chance_pct: number;
  career_yellows_for_ban: number;
  career_form_max: number;
  career_reminders_enabled: boolean;
  career_tactics_tuning: Record<string, unknown>;
  career_familiarity_axis_keep_pct: number;
  career_squad_size: number;
  career_ambition_bonus_pct: number[];
  career_ambition_rep_success: number[];
  career_ambition_rep_fail: number[];
  career_rep_title: number;
  career_rep_promotion: number;
  career_rep_relegation: number;
  career_rep_levels: number[];
  career_cup_enabled: boolean;
  career_cup_rewards: number[];
  career_rep_cup: number;
  career_offseason_auto: boolean;
  career_inactive_days: number;
  career_core_min: number;
  career_core_keep_pct: number;
  career_camp_physical_pct: number;
  career_camp_physical_rounds: number;
  career_camp_tactical_tenths: number;
  career_tenure_minutes_per_point: number;
  career_tenure_max: number;
  career_division_club_count: number;
  career_live_enabled: boolean;
  career_duels_enabled: boolean;
  career_morale_enabled: boolean;
  career_halftime_minutes: number;
  career_achievement_reward: number;
  career_digest_enabled: boolean;
  career_familiarity_step_tenths: number;
  career_familiarity_max_tenths: number;
  career_familiarity_keep_pct: number;
  career_max_plan_rules: number;
  career_max_substitutions: number;
  career_bot_counter_chance_pct: number[];
  career_division_count: number;
  career_division_promote: number;
  career_division_relegate: number;
  career_division_rating_offset: number[];
  career_division_reward_pct: number[];
  career_division_bot_level: string[];
  my_player_enabled: boolean;
  my_player_xp_per_reward: number;
  my_player_xp_daily_cap: number;
  my_player_xp_career_match: number;
  my_player_xp_level_base: number;
  my_player_xp_level_step: number;
  my_player_points_per_level: number;
  my_player_rating_cap: number;
  my_player_tier_thresholds: number[];
  my_player_training_xp_base: number;
  my_player_training_xp_per_hit: number;
  my_player_extra_trainings_max: number;
  my_player_extra_training_coins: number;
  my_player_extra_training_stars: number;
  my_player_streak_days: number;
  my_player_streak_tokens: number;
  my_player_freshness_per_match: number;
  my_player_freshness_regen_per_hour: number;
  my_player_freshness_training: number;
  /** «Личный штаб» and training loads over my_player_staff.DEFAULTS. */
  my_player_staff?: Record<string, number>;
  my_player_fatigue_max_penalty: number;
  my_player_duels_per_day: number;
  my_player_duel_reward_win: number;
  my_player_duel_reward_draw: number;
  my_player_duel_xp: number;
  my_player_role_change_coins: number;
  my_player_role_change_stars: number;
  my_player_portrait_stars: number;
  my_player_portrait_weekly_limit: number;
  my_player_cosmetic_stars_prices: Record<string, number>;
  /** Limited style items: {code: copies}, Stars only, numbered by sale order. */
  my_player_limited_supply: Record<string, number>;
  my_player_sponsor_goals: Record<string, { label: string; target: number; coins: number }>;
  my_player_sponsors: { code: string; name: string; emoji: string; color: string; goals: string[] }[];
  my_player_sponsor_bonus_coins: number;
  my_player_sponsor_stars: number;
  my_player_sponsor_premium_pct: number;
  my_player_patron_levels: number[];
  player_career_level_ratings: number[];
  player_career_level_salary: number[];
  player_career_level_prestige: number[];
  player_career_star_prestige: number[];
  player_career_star_salary_pct: number;
  player_career_prestige_salary_cap: number;
  player_career_contract_seasons: number;
  player_career_free_agent_level: number;
  player_career_offers_max: number;
  player_career_haggle_base: number;
  player_career_haggle_raise_penalty: number;
  player_career_haggle_repeat_penalty: number;
  player_career_cl_places: number;
  player_career_cl_rewards: number[];
  player_career_cl_prestige: number;
  player_career_national_prestige: number;
  player_career_national_rewards: number[];
  player_career_national_win_prestige: number;
  player_career_golden_ball_min_matches: number;
  player_career_golden_ball_coins: number;
  player_career_golden_ball_prestige: number;
  player_career_award_coins: number;
  player_career_award_prestige: number;
  player_career_moments: number;
  player_career_moment_hit_pct: number;
  player_career_moment_window_hours: number;
  player_career_cup_moments: number;
  player_career_bench_gap: number;
  player_career_bench_play_pct: number;
  player_career_trust_starter: number;
  player_career_trust_captain: number;
  player_career_captain_salary_pct: number;
  player_career_injury_freshness: number;
  player_career_injury_max_pct: number;
  player_career_heal_coins: number;
  player_career_heal_stars: number;
  player_career_refresh_coins: number;
  player_career_refresh_stars: number;
  player_career_event_every: number;
  player_career_event_coins: number;
  player_career_event_prestige: number;
  player_career_derby_multiplier: number;
  player_career_pro_stars: number;
  player_career_pro_days: number;
  player_career_pro_xp_pct: number;
  player_career_agent_stars: number;
  player_career_agent_haggle_bonus: number;
  player_career_save_offer_stars: number;
  player_career_fast_season_enabled: boolean;
  player_career_fast_season_stars: number;
  player_career_fast_round_minutes: number;
  player_career_chest_coins_min: number;
  player_career_chest_coins_max: number;
  player_career_chest_token_pct: number;
  player_career_weekly_goals: number;
  player_career_weekly_clean_sheets: number;
  player_career_weekly_matches: number;
  player_career_weekly_rating_x10: number;
  player_career_weekly_coins: number[];
  player_career_friends_rewards: number[];
  manager_enabled: boolean;
  manager_found_cost: number;
  manager_min_level: number;
  manager_max_live: number;
  manager_squad_max: number;
  manager_league_size: number;
  manager_divisions: number;
  manager_promote: number;
  manager_preseason_hours: number;
  manager_style_edge_pct: number;
  ptour_style_edge_pct: number;
  ptour_formation_effect_pct: number;
  task_daily_slots: number;
  task_weekly_slots: number;
  task_free_rerolls: number;
  task_required_badge_id: number | null;
  task_daily_chests: TaskChestConfig[];
  task_weekly_chests: TaskChestConfig[];
  manager_formation_effect_pct: number;
  manager_wage_pct: number;
  manager_loan_fee_pct: number;
  manager_sell_back_pct: number;
  manager_live_wage_max: number;
  manager_wage_eur_per_coin: number;
  manager_form_bonus_pct: number;
  manager_form_bonus_cap: number;
  manager_income_win: number;
  manager_income_draw: number;
  manager_income_loss: number;
  manager_ticket_eur_per_level: number;
  manager_sponsor_eur_per_level: number;
  manager_merch_eur_per_level: number;
  manager_budget_per_base_level: number;
  manager_base_bonus_cap_pct: number;
  manager_promotion_bonus_pct: number;
  manager_parachute_pct: number;
  manager_match_xp: number;
  manager_freshness_cost: number;
  manager_merch_cap_eur: number;
  manager_pro_stars: number;
  manager_pro_days: number;
  manager_value_ratings: number[];
  manager_value_eur: number[];
  manager_division_budget: number[];
  manager_division_income_pct: number[];
  manager_division_wage_pct: number[];
  manager_division_rating: number[];
  manager_place_rewards: number[];
  manager_place_budget: number[];
  manager_slots: string[];
  /** «Кабинет президента»: effective numbers (manager_finance.DEFAULTS + overrides). */
  manager_finance: Record<string, unknown>;
  /** «Воспитанник Академии»: effective numbers (prospect_service.DEFAULTS + overrides). */
  prospect: Record<string, unknown>;
  /** «Клубные матчи»: effective numbers (club_derby_service.DEFAULTS + overrides). */
  club_derby: Record<string, unknown>;
  manager_cosmetics: Record<string, unknown>[];
  manager_merch: Record<string, unknown>[];
  player_career_objective_coins: number;
  player_career_objective_rep: number;
  player_career_enabled: boolean;
  player_career_rating_margin: number;
  player_career_rep_per_goal: number;
  player_career_rep_per_assist: number;
  player_career_rep_per_win: number;
  player_career_rep_title: number;
  player_career_match_reward_win: number;
  player_career_match_reward_draw: number;
  player_career_goal_reward: number;
  player_career_match_xp: number;
  player_career_place_rewards: number[];
  my_player_cosmetic_prices: Record<string, number>;
  free_pack_pack_slug: string;
  chat_pack_interval_hours: number;
  referral_referred_reward: number;
  referral_referrer_reward: number;
  referral_active_days: number;
  referral_milestones: (RewardBundleInput & { count: number })[];
  streak_rewards: (RewardBundleInput & { days: number; player_id?: number | null })[];
  hangman_daily_limit: number;
  hangman_reward_correct: number;
  hangman_max_wrong: number;
  one_on_one_attacks: number;
  one_on_one_daily_limit: number;
  one_on_one_goal_coins: number;
  one_on_one_feint_bonus: number;
  one_on_one_chip_bonus: number;
  one_on_one_near_coins: number;
  otvetka_daily_limit: number;
  otvetka_goal_coins: number;
  otvetka_win_coins: number;
  otvetka_loss_coins: number;
  otvetka_bot_goal_pct: number;
  otvetka_bot_penalty_pct: number;
  fergie_match_coins: number;
  fergie_daily_limit: number;
  fergie_hourly_limit: number;
  fergie_extra_stars: number;
  fergie_snow_arena_stars: number;
  fergie_kick_stars: number;
  fergie_wolf_stars: number;
  fergie_girl_stars: number;
  fergie_penaldo_stars: number;
  fergie_blonde_stars: number;
  fergie_para_stars: number;
  fergie_bear_stars: number;
  fergie_ninja_stars: number;
  fergie_hippo_stars: number;
  fergie_gang_pct: number;
  fergie_gang_stars: number;
  fergie_xmas_stars: number;
  fergie_cup_coins: number;
  fergie_task_coins: number;
  fergie_trial_matches: number;
  fergie_kicks_per_match: number;
  fergie_league_points: number;
  fergie_league_group_size: number;
  fergie_league_move_pct: number;
  fergie_league_prize_coins: number;
  zverobol_match_coins: number;
  zverobol_daily_limit: number;
  zverobol_hourly_limit: number;
  zverobol_extra_stars: number;
  arcade_match_coins: number;
  arcade_daily_limit: number;
  arcade_hourly_limit: number;
  arcade_extra_stars: number;
  beach_match_coins: number;
  beach_daily_limit: number;
  beach_hourly_limit: number;
  beach_extra_stars: number;
  beach_cup_prize_first: number;
  beach_cup_prize_second: number;
  beach_cup_prize_other: number;
  zames_base_coins: number;
  zames_wave_coins: number;
  zames_max_waves: number;
  zames_daily_limit: number;
  range_daily_limit: number;
  range_points_per_coin: number;
  range_max_coins: number;
  range_extra_stars: number;
  pairs_daily_limit: number;
  pairs_reward_perfect: number;
  pairs_reward_min: number;
  pairs_error_bracket_size: number;
  pairs_bracket_penalty: number;
  pairs_bonus_coins: number;
  tactico_challenge_expiry_hours: number;
  tactico_round_timeout_hours: number;
  tactico_phase_bonus_pct: number;
  tactico_reward_win: number;
  tactico_reward_draw: number;
  tactico_reward_loss: number;
  tactico_bot_optimal_pick_chance_easy: number;
  tactico_bot_optimal_pick_chance_medium: number;
  tactico_bot_optimal_pick_chance_hard: number;
  tactico_max_legendary_cards: number;
  tactico_max_epic_cards: number;
  tactico_max_diamond_cards: number;
  stratego_board_size: number;
  stratego_max_legendary_cards: number;
  stratego_max_diamond_cards: number;
  stratego_min_rare_cards: number;
  stratego_min_common_cards: number;
  stratego_my_player_xp: number;
  stratego_bot_easy_reward_pct: number;
  stratego_live_move_seconds: number;
  stratego_skill_bonus_per_level: number;
  stratego_puzzle_reward: number;
  stratego_tackler_max_rarity: "common" | "rare" | "epic" | "legendary" | "diamond";
  stratego_provocateur_max_rarity: "common" | "rare" | "epic" | "legendary" | "diamond";
  stratego_speedster_max_rarity: "common" | "rare" | "epic" | "legendary" | "diamond";
  stratego_tackler_count: number;
  stratego_speedster_count: number;
  stratego_wall_count: number;
  stratego_regular_count: number;
  stratego_move_limit: number;
  stratego_challenge_expiry_hours: number;
  stratego_move_timeout_hours: number;
  stratego_max_auto_moves: number;
  stratego_reward_win: number;
  stratego_reward_draw: number;
  stratego_reward_loss: number;
  stratego_daily_limit: number;
  magnate_start_money: number;
  magnate_pass_start_bonus: number;
  magnate_jail_fine: number;
  magnate_max_jail_turns: number;
  magnate_fine_amount: number;
  magnate_building_sell_pct: number;
  magnate_max_rounds: number;
  magnate_time_limit_minutes: number;
  magnate_turn_seconds: number;
  magnate_max_missed_turns: number;
  magnate_lobby_wait_seconds: number;
  magnate_room_wait_minutes: number;
  magnate_bot_buy_reserve: number;
  magnate_bot_build_reserve: number;
  magnate_bot_reward_pct: number;
  magnate_daily_limit: number;
  magnate_place_rewards: number[];
  magnate_stadium_rents: number[];
  /** null = built-in default (GET /admin/games/magnate-defaults). */
  magnate_board: MagnateBoardConfig | null;
  magnate_cards: Record<string, unknown> | null;
  match_max_diamond_cards: number;
  diamond_rating_cap: number;
  diamond_rating_cap_enabled: boolean;
  wheel_free_spins_per_day: number;
  wheel_spin_cost_coins: number;
  wheel_spin_cost_stars: number;
  wheel_duplicate_badge_coins: number;
  blackjack_enabled: boolean;
  blackjack_free_per_day: number;
  blackjack_stars_cost: number;
  blackjack_paid_daily_limit: number;
  blackjack_consolation_coins: number;
  lucky_board_enabled: boolean;
  lucky_board_free_per_day: number;
  lucky_board_stars_cost: number;
  lucky_board_paid_daily_limit: number;
  lucky_board_hourly_limit: number;
  lucky_board_shards_per_token: number;
  lucky_board_outcomes: LuckyBoardOutcomeConfig[];
  lucky_board_cosmetic_ids: number[];
  lucky_board_badge_id: number | null;
  mordoboi_enabled: boolean;
  mordoboi_rounds: number;
  mordoboi_exchanges_per_round: number;
  mordoboi_base_hp: number;
  mordoboi_reward_win: number;
  mordoboi_reward_draw: number;
  mordoboi_reward_loss: number;
  mordoboi_reward_ko_bonus: number;
  mordoboi_daily_limit: number;
  mordoboi_bot_easy_reward_pct: number;
  mordoboi_challenge_expiry_hours: number;
  mordoboi_move_timeout_hours: number;
  mordoboi_live_move_seconds: number;
  mordoboi_max_auto_moves: number;
  mordoboi_legend_rating: number;
  mordoboi_legend_reward: number;
  club_ring_win_points: number;
  club_ring_member_cap: number;
  kontra_enabled: boolean;
  kontra_arena_reward_win: number;
  kontra_arena_reward_loss: number;
  kontra_daily_limit: number;
  kontra_rating_win: number;
  kontra_rating_loss: number;
  kontra_arena_max_rounds: number;
  kontra_boss_daily_attempts: number;
  kontra_boss_max_rounds: number;
  kontra_boss_week_hp: number;
  kontra_boss_reward_tiers: [number, number][];
  kontra_leagues: [number, number][];
  kontra_tactic_edge_pct: number;
  kontra_gear_drop_boss_pct: number;
  kontra_gear_drop_arena_pct: number;
  kontra_chest_coins: number;
  kontra_chest_stars: number;
  magic_enabled: boolean;
  magic_reward_win: number;
  magic_reward_loss: number;
  magic_daily_limit: number;
  magic_extra_run_coins: number;
  magic_extra_run_stars: number;
  magic_hardcore_daily_limit: number;
  magic_hardcore_run_coins: number;
  magic_hardcore_run_stars: number;
  magic_hardcore_star_runs: number;
  magic_adventure_daily_limit: number;
  magic_adventure_run_coins: number;
  magic_adventure_run_stars: number;
  magic_adventure_star_runs: number;
  magic_creature_pack_coins: number;
  magic_creature_pack_stars: number;
  magic_wounded_hours: number;
  magic_heal_essence_pct: number;
  magic_heal_stars: number;
  magic_essence_pack: number;
  magic_essence_leadership: number;
  magic_essence_leadership_max: number;
  magic_essence_mana: number;
  magic_essence_mana_max: number;
  magic_essence_per_star: number;
  magic_essence_per_100_coins: number;
  magic_progress_xp_pct: number;
  magic_captain_dup_xp: number;
  magic_captain_dup_daily: number;
  magic_progress_scaling_pct: number;
  magic_challenge_level_cap: number;
  magic_extra_runs_daily_limit: number;
  magic_retry_coins: number;
  magic_retry_stars: number;
  magic_retries_daily_limit: number;
  magic_gold_coins_pct: number;
  magic_easy_reward_pct: number;
  magic_hard_reward_pct: number;
  magic_pack_id: number | null;
  magic_pack_chance_normal_pct: number;
  magic_pack_chance_hard_pct: number;
  magic_rating_win: number;
  magic_rating_loss: number;
  magic_days: number;
  magic_moves_per_day: number;
  magic_stack_cap: number;
  newbie_enabled: boolean;
  newbie_since: string | null;
  newbie_first_pack_rarities: string[];
  newbie_squad_rarity: string;
  newbie_arena_rarity: string;
  newbie_tasks: { code: string; label: string; mode: string; path: string; coins: number; pack_id?: number | null }[];
  newbie_day2_coins: number;
  newbie_day3_rarity: string;
  newbie_bound_days: number;
  newbie_reminder_hour: number;
  newbie_finale_coins: number;
  newbie_finale_pack_id: number | null;
  newbie_finale_badge_id: number | null;
  weekly_top_enabled: boolean;
  weekly_top_size: number;
  weekly_top_rewards: RewardBundleInput[];
  weekly_top_metrics: string[];
  bingo_reward_coins: number;
  bingo_reward_pack_id: number | null;
  /** «Бинго недели»: the player's own card — a line, the whole card, its pack, the cell pool. */
  bingo_line_coins: number;
  bingo_full_coins: number;
  bingo_full_pack_id: number | null;
  bingo_pool: { metric: string; label: string; path?: string | null; min: number; max: number }[];
  card_skills_enabled: boolean;
  card_skill_level_1_bonus_pp: number;
  card_skill_level_2_bonus_pp: number;
  card_skill_level_3_bonus_pp: number;
  card_skill_event_bonus_cap_pp: number;
  card_skill_probability_floor_pct: number;
  card_skill_probability_ceiling_pct: number;
  card_skill_assign_token_cost: number;
  card_skill_assign_coin_cost: number;
  card_skill_upgrade_2_token_cost: number;
  card_skill_upgrade_2_coin_cost: number;
  card_skill_upgrade_3_token_cost: number;
  card_skill_upgrade_3_coin_cost: number;
  card_skill_replace_token_cost: number;
  card_skill_replace_coin_cost: number;
  /** Player-tournament place rewards in skill tokens; index 0 = 1st place. */
  ptour_place_skill_tokens: ({ skill_code: string; quantity: number } | null)[];
  chemistry_enabled: boolean;
  chemistry_link_strong: number;
  chemistry_link_medium: number;
  chemistry_threshold_1: number;
  chemistry_threshold_2: number;
  chemistry_threshold_3: number;
  chemistry_player_max: number;
  chemistry_player_floor: number;
  chemistry_rating_per_point: number;
  chemistry_off_position_penalty: number;
  chemistry_coach_country_points: number;
  chemistry_stadium_club_points: number;
  card_stars_enabled: boolean;
  card_stars_max: number;
  /** Per rarity (common/rare/epic/legendary): duplicates for star 1, 2, 3. */
  card_star_dupes_per_level: Record<string, number[]>;
  /** Per rarity: coins charged when star 1, 2, 3 is claimed. */
  card_star_coin_cost: Record<string, number[]>;
  card_star_rating_per_star: number;
  card_star_bonus_cap: number;
  equipment_enabled: boolean;
  equipment_max_rating: number;
  equipment_max_pp: number;
  equipment_max_chemistry: number;
  equipment_max_talisman_pct: number;
  // «Музы»
  muses_enabled: boolean;
  muse_max_stat: number;
  muse_max_pp: number;
  muse_max_xp_pct: number;
  muse_max_daily_coins: number;
  muse_max_accessory_pct: number;
  muse_spare_coins: Record<string, number>;
  muse_date_games: string[];
  muse_date_coins: number;
  muse_date_required: boolean;
  muse_inspiration_hours: number;
  // «Талисманы»
  mascots_enabled: boolean;
  mascot_max_level: number;
  mascot_xp_per_level: number;
  mascot_login_xp: number;
  mascot_game_xp: number;
  mascot_games_daily_cap: number;
  mascot_care_xp: number;
  mascot_care_coins_base: number;
  mascot_care_coins_per_level: number;
  mascot_care_coins_max: number;
  mascot_coin_feeds_per_day: number;
  mascot_sad_after_days: number;
  mascot_quest_enabled: boolean;
  mascot_quest_xp_multiplier: number;
  mascot_quest_coins: number;
  // «Академия»
  path_enabled: boolean;
  path_title: string;
  path_xp_base: number;
  path_xp_step: number;
  path_start_rating: number;
  path_rating_per_level: number;
  path_xp_match: number;
  path_xp_win: number;
  path_xp_draw: number;
  path_xp_goal: number;
  path_xp_assist: number;
  path_daily_free_arena: number;
  path_daily_career: number;
  path_daily_ptour: number;
  path_coin_attempt_prices: number[];
  path_stars_attempt_prices: number[];
  path_talent_cap: number;
  match_max_path_cards: number;
  tactico_max_path_cards: number;
  stratego_max_path_cards: number;
  path_prestige_dupes: number[];
  path_prestige_coins: number[];
  path_prestige_names: string[];
  path_prestige_rewards: { coins: number; attempts: number; skill_tokens: number }[];
  path_prestige_xp_pct: number;
  path_prestige_xp_cap_pct: number;
  path_prestige_free_attempts: number;
  path_prestige_sell_pct: number;
  path_prestige_other_ratio: number;
  academy_enabled: boolean;
  academy_buildings: Record<string, { costs: number[]; hours: number[]; effect: number[] }>;
  academy_stars_per_hour: number;
  academy_scout_report: { chance_pct: number[]; cooldown_days: number[]; consolation_coins: number[] };
  club_base_enabled: boolean;
  club_base_buildings: Record<string, Record<string, number[]>>;
  club_base_caps: Record<string, number>;
  club_base_stars_per_hour: number;
  club_base_income_max_days: number;
  club_base_art: { background?: string | null; buildings?: Record<string, string> };
  club_base_cosmetics: AdminStadiumCosmetic[];
  town_enabled: boolean;
  town_districts: Record<string, { price: number; rent: number }>;
  town_price_growth_pct: number;
  town_income_max_hours: number;
  town_unlock_coins: number;
  town_rename_stars: number;
  town_hotel_price: number;
  town_hotel_rent_per_100_cards: number;
  town_hotel_max_cards: number;
  town_residents_enabled: boolean;
  town_resident_rent: number;
  town_resident_spare_coins: Record<string, number>;
  town_resident_bonus_max_pct: number;
  town_resident_max_daily_coins: number;
  town_decor: Record<string, { price: number; rent_pct: number }>;
  /** «Рабочие места» (town_service.JOBS): level L costs price × (100 + growth_pct × (L − 1)) %. */
  town_jobs: Record<string, { price: number; jobs: number; levels: number; growth_pct: number }>;
  town_job_tax_pct: number;
  town_fans_k: number;
  town_fans_cap: number;
  town_mood: Record<string, number>;
  town_social: Record<string, number>;
  town_villa: Record<string, number>;
  trade_send_min_account_age_days: number;
  trade_send_min_active_days: number;
  trade_daily_coins_receive_cap: number;
  trade_coin_tax_pct: number;
  trade_coins_enabled: boolean;
  trade_cards_both_sides: boolean;
  trade_finder_max_wants: number;
  trade_finder_max_gives: number;
  trade_finder_active_days: number;
  trade_suspicious_young_days: number;
  trade_suspicious_min_donors: number;
  stake_max_coins: number;
  pity_packs: number;
  bulk10_discount_pct: number;
  first_coin_purchase_bonus_pct: number;
  stake_pair_daily_limit: number;
  stake_daily_profit_cap: number;
  anti_bot_enabled: boolean;
  anti_bot_max_streak_hours: number;
  anti_bot_rest_hours: number;
  ranked_daily_limit: number;
  presence_check_enabled: boolean;
  weekly_rating_reset_enabled: boolean;
  bot_win_rating_pct: number;
  presence_check_minutes: number;
  presence_check_max_wrong: number;
  presence_check_lock_minutes: number;
  trade_verified_min_age_days: number;
  trade_verified_min_active_days: number;
  trade_verified_min_stars: number;
  trade_min_value_ratio_pct: number;
  trade_value_check_min: number;
  trade_progress_pair_daily: number;
  card_values: Record<string, number | number[]>;
}

export interface AdminPathTalent {
  code: string;
  name: string;
  emoji: string;
  kind: "static" | "dynamic";
  summary: string;
  level_text: string[];
  params: Record<string, number[]>;
  modes: Record<string, string>;
  positions: string[] | null;
  is_enabled: boolean;
  sort_order: number;
  level_values: Record<string, Record<string, number>>;
  players: number;
}

export interface AdminPathTask {
  id: number;
  stage_index: number;
  metric: string;
  target: number;
  positions: string[] | null;
  sort_order: number;
  is_active: boolean;
}

export interface AdminPathOverview {
  title: string;
  metrics: Record<string, string>;
  positions: string[];
  talents: AdminPathTalent[];
  stages: { index: number; name: string; max_rating: number; talent_level: number }[];
  tasks: AdminPathTask[];
  players: { id: number; display_name: string; position: string; rating: number; talent_code: string; is_active: boolean; copies: number }[];
}

export interface AdminSkillLedgerEntry {
  id: number;
  user_id: number;
  kind: string;
  skill_code: string;
  token_delta: number;
  token_balance_after: number;
  coins_spent: number;
  user_card_id: number | null;
  from_skill_code: string | null;
  from_level: number | null;
  to_skill_code: string | null;
  to_level: number | null;
  admin_id: number | null;
  related_object_type: string | null;
  related_object_id: number | null;
  reason: string | null;
  created_at: string;
}

export interface CardCollection {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  sort_order: number;
  image_path: string | null;
  reward_coins: number;
  reward_pack_id: number | null;
  reward_badge_id?: number | null;
  /** Off = the «Скаутский пак» can't search this collection. */
  scout_enabled?: boolean;
}

export type AdminWheelPrizePool = "regular" | "golden" | "jackpot";

export interface AdminWheelPrize {
  id: number;
  prize_type: "coins" | "pack" | "card_rarity" | "badge";
  pool: AdminWheelPrizePool;
  weight: number;
  is_active: boolean;
  sort_order: number;
  coins_amount: number | null;
  pack_id: number | null;
  card_rarity: "common" | "rare" | "epic" | "legendary" | null;
  badge_id: number | null;
}

export interface AdminWheelPoolSummary {
  pool: AdminWheelPrizePool;
  active_prizes: number;
  total_weight: number;
  expected_value_coins: number;
  prizes: { prize_id: number; probability: number; value_coins: number }[];
}

export interface AdminWheelPoolsSummary {
  pools: AdminWheelPoolSummary[];
  regular_spin_cost_coins: number;
  blackjack_p_jackpot: number;
  blackjack_p_golden: number;
  blackjack_p_loss: number;
  blackjack_consolation_coins: number;
  blackjack_expected_value_coins: number;
}

/** One reward slot (calendar day, season level track): any mix of these. */
export interface RewardBundleInput {
  coins: number;
  pack_id: number | null;
  card_rarity: Rarity | null;
  badge_id: number | null;
  cosmetic_id: number | null;
}

export const EMPTY_BUNDLE: RewardBundleInput = { coins: 0, pack_id: null, card_rarity: null, badge_id: null, cosmetic_id: null };

export interface CalendarTemplateDay extends RewardBundleInput {
  day: number;
}

export interface AdminArtifact {
  id?: number;
  name: string;
  description: string | null;
  image_path?: string | null;
  icon: string;
  rarity: Rarity;
  target: "club" | "my_player";
  effect: string;
  effect_value: number;
  link_type: "stadium" | "coach" | "player" | null;
  link_id: number | null;
  link_effect_value: number;
  card_player_id: number | null;
  card_rating_bonus: number;
  coins_price: number;
  stars_price: number;
  max_supply: number | null;
  sold_count?: number;
  is_active: boolean;
  sort_order: number;
  status: number;
}

export interface AdminArtifactCatalog {
  artifacts: AdminArtifact[];
  effects: Record<string, string>;
  targets: Record<string, string>;
  target_effects: Record<string, string[]>;
}

export interface AdminSeasonLevel {
  level: number;
  xp_required: number;
  free: RewardBundleInput;
  premium: RewardBundleInput;
}

export interface AdminSeason {
  id?: number;
  name: string;
  starts_at: string;
  ends_at: string;
  premium_stars: number;
  is_active: boolean;
  levels: AdminSeasonLevel[];
  players?: number;
  premium_players?: number;
}

export interface TaskDefinition {
  id: number;
  code: string;
  name: string;
  description: string;
  category: "regular" | "premium";
  condition_type: "metric_counter" | "match_min_rating" | "match_same_country" | "penalty_win_max_rating";
  metric: string | null;
  target_value: number;
  condition_params: Record<string, unknown> | null;
  reward_coins: number;
  reward_pack_id: number | null;
  reward_skill_code: string | null;
  reward_skill_tokens: number;
  channel_username: string | null;
  channel_chat_id: number | null;
  invite_link: string | null;
  is_active: boolean;
  sort_order: number;
  period?: "daily" | "weekly";
  points?: number;
  route?: string | null;
  is_required?: boolean;
  completed_count: number;
  claimed_count: number;
}

export interface SuspiciousMemorySession {
  session_id: number;
  user_id: number;
  username: string | null;
  score: number;
  reward_coins: number;
  created_at: string;
}

export interface SuspiciousMatch {
  match_id: number;
  user_id: number;
  username: string | null;
  user_score: number;
  opponent_score: number;
  reward_coins: number;
  created_at: string;
}

export interface AdminClub {
  id: number;
  name: string;
  club_type: "open" | "closed";
  logo_shape: "shield" | "circle" | "hexagon" | "star" | "diamond" | "banner" | "crest" | "chevron";
  logo_color: string;
  emblem?: import("@/types").ClubEmblem | null;
  captain_id: number;
  member_count: number;
  budget: number;
  cups_count: number;
  stars_count: number;
  founded_at: string;
  is_disbanded: boolean;
}

export interface AdminClubDetail extends AdminClub {
  description: string;
  invite_code: string;
  last_tournament_applied_at: string | null;
}

export interface AdminClubMember {
  user_id: number;
  username: string | null;
  first_name: string | null;
  role: import("@/types").ClubRole;
  joined_at: string;
}

export interface AdminClubBudgetTransaction {
  id: number;
  amount: number;
  balance_before: number;
  balance_after: number;
  type: AdminClubBudgetTransactionType;
  description: string;
  created_at: string;
  user_id: number | null;
  user_name: string | null;
}

export type AdminClubBudgetTransactionType =
  | "daily_claim"
  | "pack_purchase"
  | "tournament_reward"
  | "tournament_match_reward"
  | "club_game_reward"
  | "club_missing_item_reward"
  | "club_penalty_reward"
  | "club_position_match_reward"
  | "coach_pack_purchase"
  | "admin_adjustment"
  | "league_reward"
  | "stars_donation"
  | "emblem_purchase"
  | "card_sale"
  | "shop_purchase"
  | "quest_reward"
  | "war_reward";

export interface AdminClubTournament {
  tournament_id: number;
  status: "active" | "completed";
  rounds_simulated: number;
  points: number;
  goals_for: number;
  goals_against: number;
  is_withdrawn: boolean;
  final_rank: number | null;
  budget_awarded: number | null;
  stars_delta: number | null;
  cup_awarded: boolean | null;
}

export interface AdminTournamentSummary {
  id: number;
  status: "active" | "completed";
  rounds_simulated: number;
  club_count: number;
  created_at: string;
}

export interface AdminTournamentStats {
  active_count: number;
  completed_count: number;
  queued_club_count: number;
}

export type { Page, Pack, PackRarityProbability, Player, TradeOffer, TradeStatus };

export interface AdminLifestyleItem {
  id: number;
  name: string;
  description: string;
  category: string;
  emoji: string;
  image_path: string | null;
  coins_price: number;
  stars_price: number;
  prestige: number;
  max_supply: number | null;
  sold_count: number;
  is_active: boolean;
  sort_order: number;
  /** none | freshness_regen | xp_bonus_pct | weekly_income */
  effect: string;
  effect_value: number;
}

export interface MagnateBoardCellConfig {
  type: string;
  name: string;
  group?: number;
  price?: number;
  rent?: number[];
  build_cost?: number;
}

export interface MagnateBoardConfig {
  groups: { name: string; color: string }[];
  cells: MagnateBoardCellConfig[];
}

// --- Антифрод ---
export interface AntifraudAccount {
  id: number;
  username: string | null;
  telegram_id: number;
  balance: number;
  registered: string;
  last_seen: string | null;
  is_banned: boolean;
  stars_paid: number;
}

export interface AntifraudHub extends AntifraudAccount {
  senders: number;
  coins_in: number;
  coins_out: number;
}

export interface AntifraudFarm extends AntifraudAccount {
  coins_sent: number;
  hubs: number;
  is_hub: boolean;
}

export interface AntifraudSummary {
  total: number;
  not_banned: number;
  not_banned_unpaid: number;
  coins: number;
}

export interface AntifraudScan {
  min_senders: number;
  days: number;
  burst_min: number;
  hubs: AntifraudHub[];
  hubs_summary: AntifraudSummary;
  farms: AntifraudFarm[];
  farms_summary: AntifraudSummary;
  bursts: { hour: string; registered: number; farm_accounts: number }[];
}

// «Клубная база» admin (GET /admin/club-base/art, /admin/club-base/ledger).
export interface AdminClubBaseArt {
  art: { background: string | null; buildings: Record<string, string> };
  slots?: { code: string; name: string }[];
}

export interface AdminClubBaseLedgerEntry {
  id: number;
  user_id: number;
  user_name: string;
  kind: "upgrade" | "speedup" | "complete" | "income" | string;
  building_code: string | null;
  building_name: string | null;
  to_level: number | null;
  coins_spent: number;
  coins_earned: number;
  stars_spent: number;
  result: Record<string, unknown>;
  created_at: string;
}

// «Клубная база» stadium shop item (GameConfig.club_base_cosmetics).
export interface AdminStadiumCosmetic {
  code: string;
  kind: "seats" | "roof" | "lights" | "screen" | "pitch" | "facade";
  value: string;
  name: string;
  coins: number;
  stars: number;
  min_level: number;
  enabled: boolean;
}

/** «Экипировка» catalog for the admin panel (backend equipment_service.admin_catalog). */
export interface AdminEquipmentItem {
  id?: number;
  name: string;
  description: string | null;
  image_path?: string | null;
  icon: string;
  slot: string;
  rarity: string;
  collection_id: number | null;
  effect: string;
  effect_value: number;
  cond_club: string | null;
  cond_country: string | null;
  coins_price: number;
  stars_price: number;
  is_active: boolean;
  sort_order: number;
  max_supply: number | null;
  sold_count?: number;
  available_from: string | null;
  available_until: string | null;
}

export interface AdminEquipmentCollection {
  id?: number;
  name: string;
  description: string | null;
  image_path?: string | null;
  set_size: number;
  set_bonus_rating: number;
  set_team_country: string | null;
  set_team_chemistry: number;
  is_active: boolean;
  sort_order: number;
}

export interface AdminEquipmentCatalog {
  slots: { code: string; label: string }[];
  effects: { code: string; label: string }[];
  rarities: string[];
  collections: AdminEquipmentCollection[];
  items: AdminEquipmentItem[];
}

/** «Музы» admin catalog (backend muse_service.admin_*). */
export interface AdminMuseCollection {
  id?: number;
  name: string;
  description: string | null;
  image_path?: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface AdminMuse {
  id?: number;
  name: string;
  title: string | null;
  description: string | null;
  icon: string;
  image_path?: string | null;
  rarity: string;
  collection_id: number | null;
  effect: string;
  effect_value: number;
  effect_label?: string;
  drop_weight: number;
  /** False = «лимитка»: never drops from packs. */
  is_pack_droppable: boolean;
  /** The footballers' card collection she counts toward. */
  card_collection_id: number | null;
  is_active: boolean;
  sort_order: number;
}

export interface AdminMuseAccessory {
  id?: number;
  name: string;
  description: string | null;
  icon: string;
  image_path?: string | null;
  kind: string;
  kind_label?: string;
  rarity: string;
  boost_pct: number;
  coins_price: number;
  stars_price: number;
  is_active: boolean;
  sort_order: number;
}

export interface AdminMuseCatalog {
  /** hint: what N means, where it acts, an example and its ceiling. */
  effects: { code: string; label: string; hint?: string }[];
  kinds: { code: string; label: string }[];
  rarities: string[];
  collections: AdminMuseCollection[];
  muses: AdminMuse[];
  accessories: AdminMuseAccessory[];
}

/** «Талисманы» admin catalog (backend routers/admin_mascots.py). */
interface AdminMascotBase {
  id?: number;
  name: string;
  description: string;
  emoji: string;
  image_path?: string | null;
  coins_price: number;
  stars_price: number;
  is_active: boolean;
  sort_order: number;
}
export interface AdminMascotSpecies extends AdminMascotBase {
  rarity: string;
  is_starter: boolean;
  bonus_pct: number;
  /** {slot: [x%, y%, width%]} — where outfits sit on this picture (defaults filled in). */
  anchors?: Record<string, [number, number, number]>;
  custom_anchors?: Record<string, [number, number, number]> | null;
  max_supply: number | null;
  sold_count?: number;
  owners?: number;
}
export interface AdminMascotFood extends AdminMascotBase {
  xp: number;
}
export interface AdminMascotOutfit extends AdminMascotBase {
  slot: string;
  slot_label?: string;
  rarity: string;
  max_supply: number | null;
  sold_count?: number;
}
export interface AdminMascotBackground extends AdminMascotBase {
  /** "#rrggbb,#rrggbb" — shown while there is no picture. */
  gradient: string;
  rarity: string;
  max_supply: number | null;
  sold_count?: number;
  free?: boolean;
}
export interface AdminMascotCatalog {
  rarities: string[];
  slots: { code: string; label: string }[];
  species: AdminMascotSpecies[];
  foods: AdminMascotFood[];
  outfits: AdminMascotOutfit[];
  backgrounds: AdminMascotBackground[];
  default_anchors: Record<string, [number, number, number]>;
}

export interface ServerErrorGroup {
  method: string;
  path: string;
  count: number;
  last_at: string;
  last_error: string;
}

export interface ServerErrorEntry {
  id: number;
  created_at: string;
  method: string;
  path: string;
  error: string;
  traceback: string;
}

export interface ServerErrors {
  groups: ServerErrorGroup[];
  recent: ServerErrorEntry[];
}

export interface AdminUserSummary {
  created_at: string | null;
  last_seen_at: string | null;
  login_streak: number;
  cards: number;
  packs_opened: number;
  trades: number;
  club_name: string | null;
  my_player_name: string | null;
  my_player_prestige: number | null;
  referral_count: number;
  referred_by_id: number | null;
  referred_by_name: string | null;
  stars_total: number;
  stars_purchases: number;
  recent_stars: { completed_at: string; stars: number; product: string }[];
  admin_actions: { created_at: string; action: string; admin_id: number | null }[];
}

export interface TaskChestConfig {
  points: number;
  coins: number;
  card_rarity?: "common" | "rare" | "epic" | "legendary" | null;
  pack_id?: number | null;
}

/** «Жители города» (backend: routers/admin_town.py). */
export interface AdminTownResident {
  id?: number;
  name: string;
  title: string | null;
  description: string | null;
  icon: string;
  image_path?: string | null;
  rarity: string;
  bonus: string;
  bonus_value: number;
  bonus_label?: string;
  set_name?: string | null;
  drop_weight: number;
  is_pack_droppable: boolean;
  is_active: boolean;
  sort_order: number;
  copies_held?: number;
}

export interface AdminTownResidentCatalog {
  rarities: string[];
  bonuses: { code: string; label: string }[];
  residents: AdminTownResident[];
}

// «Табло удачи» outcome table (GameConfig.lucky_board_outcomes).
export interface LuckyBoardSideConfig {
  coins: number;
  tokens: number;
  shards: number;
  cosmetic: boolean;
}

export interface LuckyBoardOutcomeConfig {
  code: "cup" | "ball" | "glove" | "boot" | "pair" | "miss";
  label: string;
  free_weight: number;
  paid_weight: number;
  free: LuckyBoardSideConfig;
  paid: LuckyBoardSideConfig;
}

export interface LuckyBoardEstimate {
  free: { coins: number; tokens: number; shards: number; cosmetic_chance: number };
  paid: { coins: number; tokens: number; shards: number; cosmetic_chance: number };
}
