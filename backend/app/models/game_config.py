from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import TimestampMixin

NEWBIE_DEFAULT_TASKS = [
    {"code": "penalty", "label": "Сыграй в Пенальти", "mode": "game:penalty", "path": "/play/penalty", "coins": 1000},
    {"code": "free_kick", "label": "Пробей Штрафной", "mode": "game:free_kick", "path": "/play/free-kick", "coins": 1000},
    {"code": "memory", "label": "Пройди Memory", "mode": "game:memory_sequence", "path": "/play/memory", "coins": 1000},
    {"code": "hangman", "label": "Угадай слово в «Футбольных буквах»", "mode": "game:football_hangman", "path": "/play/hangman", "coins": 1000},
    {"code": "blackjack", "label": "Сыграй в «21»", "mode": "blackjack", "path": "/play/blackjack", "coins": 1000},
    {"code": "wheel", "label": "Крутани Колесо фортуны", "mode": "wheel", "path": "/wheel", "coins": 1000},
    {"code": "one_on_one", "label": "Разыграй «Атаку 1 на 1»", "mode": "game:one_on_one", "path": "/play/one-on-one", "coins": 1000},
    {"code": "otvetka", "label": "Сыграй «Ответку»", "mode": "game:otvetka", "path": "/play/otvetka", "coins": 1000},
    {"code": "fergie_time", "label": "Сыграй в «Хрюкбол» до конца", "mode": "game:fergie_time", "path": "/play/pigball", "coins": 1000},
]

# «Табло удачи» default table (lucky_board_service.py; the 0312 migration
# writes the same). Weights are per mille. Each side's prize: coins (free side
# only), tokens (skill tokens of one random skill), shards (N → 1 token),
# cosmetic (paid «Бутса»: a pool cosmetic or badge, else the shards).
LUCKY_BOARD_DEFAULT_OUTCOMES = [
    {"code": "cup", "label": "Кубок", "free_weight": 10, "paid_weight": 10,
     "free": {"coins": 1000, "tokens": 1, "shards": 0, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 3, "shards": 0, "cosmetic": False}},
    {"code": "ball", "label": "Хет-трик", "free_weight": 30, "paid_weight": 30,
     "free": {"coins": 0, "tokens": 1, "shards": 0, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 2, "shards": 0, "cosmetic": False}},
    {"code": "glove", "label": "Сухарь", "free_weight": 80, "paid_weight": 80,
     "free": {"coins": 300, "tokens": 0, "shards": 0, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 1, "shards": 0, "cosmetic": False}},
    {"code": "boot", "label": "Бутса", "free_weight": 80, "paid_weight": 30,
     "free": {"coins": 150, "tokens": 0, "shards": 0, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 0, "shards": 3, "cosmetic": True}},
    {"code": "pair", "label": "Дубль", "free_weight": 300, "paid_weight": 350,
     "free": {"coins": 0, "tokens": 0, "shards": 1, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 0, "shards": 2, "cosmetic": False}},
    {"code": "miss", "label": "Мимо ворот", "free_weight": 500, "paid_weight": 500,
     "free": {"coins": 25, "tokens": 0, "shards": 0, "cosmetic": False},
     "paid": {"coins": 0, "tokens": 0, "shards": 1, "cosmetic": False}},
]

# «Клубная база» defaults (GameConfig.club_base_buildings / club_base_caps;
# the 0180 migration writes the same values). Lists are per level.
# 25 levels like the whole «Академия»: costs and build hours grow smoothly,
# effects go linearly from level 1 to level 25 (the caps below still apply).
_LEVELS = 25


def _nice(v: float) -> int:
    step = 100 if v < 10000 else 500 if v < 100000 else 1000
    return int(round(v / step) * step)


def _costs(base: int, k: float) -> list[int]:
    return [_nice(base + k * lv ** 1.9) for lv in range(1, _LEVELS + 1)]


def _hours(base: float, k: float) -> list[int]:
    return [int(round(base + k * lv ** 2)) for lv in range(1, _LEVELS + 1)]


def _line(first: int, last: int, step: int = 1) -> list[int]:
    return [int(round((first + (last - first) * (lv - 1) / (_LEVELS - 1)) / step) * step) for lv in range(1, _LEVELS + 1)]


_BASE_COSTS, _BASE_HOURS = _costs(600, 220), _hours(3, 0.3)
DEFAULT_CLUB_BASE_BUILDINGS: dict = {
    "hq": {"costs": _costs(500, 165), "hours": _hours(2, 0.25), "cap": list(range(1, _LEVELS + 1))},
    "stadium": {"costs": _costs(1500, 350), "hours": _hours(6, 0.45), "matchday": _line(10, 150),
                "capacity": _line(3000, 90000, 500)},
    "hotel": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "matchday_pct": _line(2, 55)},
    "training": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "familiarity_pct": _line(2, 55),
                 "my_player_xp_pct": _line(1, 25)},
    "medical": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "injury_pct": _line(2, 42), "recovery": _line(1, 14)},
    "analytics": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "prep_pct": _line(1, 20)},
    "media": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "rep_pct": _line(1, 25)},
    "marketing": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "daily": _line(20, 300), "matchday_pct": _line(1, 25)},
    "shop": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "daily": _line(15, 210), "sell_pct": _line(1, 10)},
    "accounting": {"costs": _BASE_COSTS, "hours": _BASE_HOURS, "discount_pct": _line(1, 15)},
}
# Stadium cosmetics shop: one item per look option that is not the default.
# coins/stars 0 = not sold for that currency (both 0 = free); min_level =
# stadium level needed to buy and to use it.
def _cosmetic(code: str, kind: str, value: str, name: str, coins: int, stars: int, min_level: int = 1) -> dict:
    return {"code": code, "kind": kind, "value": value, "name": name, "coins": coins, "stars": stars,
            "min_level": min_level, "enabled": True}


DEFAULT_CLUB_BASE_COSMETICS: list = [
    _cosmetic("seats_blue", "seats", "blue", "Синие кресла", 0, 0),
    *[_cosmetic(f"seats_{v}", "seats", v, n, 3000, 20) for v, n in (
        ("sky", "Голубые кресла"), ("green", "Зелёные кресла"), ("yellow", "Жёлтые кресла"),
        ("white", "Белые кресла"), ("black", "Чёрные кресла"), ("purple", "Фиолетовые кресла"),
        ("orange", "Оранжевые кресла"))],
    _cosmetic("roof_canopy", "roof", "canopy", "Козырьки над трибунами", 15000, 75, 5),
    _cosmetic("roof_full", "roof", "full", "Крыша по кругу", 60000, 250, 15),
    _cosmetic("lights", "lights", "on", "Прожекторы", 25000, 120, 10),
    _cosmetic("screen", "screen", "on", "Видеотабло", 40000, 180, 20),
    _cosmetic("pitch_checks", "pitch", "checks", "Газон в клетку", 5000, 30),
    _cosmetic("pitch_diagonal", "pitch", "diagonal", "Газон по диагонали", 8000, 45, 5),
    _cosmetic("facade_brick", "facade", "brick", "Кирпичный фасад", 6000, 35, 3),
    _cosmetic("facade_glass", "facade", "glass", "Стеклянный фасад", 15000, 75, 10),
    _cosmetic("facade_gold", "facade", "gold", "Золотой фасад", 100000, 500, 25),
]

# «Город» (services/town_service.py): per district — the price of a house
# (before town_price_growth_pct for every house already owned) and its rent
# in coins a day. The 0267 migration writes the same values.
DEFAULT_TOWN_DISTRICTS: dict = {
    # 0278: ~10% dearer houses, ~10% less rent.
    "favela": {"price": 1700, "rent": 9},
    "center": {"price": 3300, "rent": 16},
    "mountains": {"price": 5000, "rent": 23},
    "beach": {"price": 6600, "rent": 29},
    "business": {"price": 9900, "rent": 38},
    "residential": {"price": 2400, "rent": 13},
    "industrial": {"price": 8300, "rent": 33},
    "airport": {"price": 12100, "rent": 45},
    "island": {"price": 15400, "rent": 54},
}

# «Город», closed places on the map (pier, park, island): the price of
# opening one and the +% it adds to the houses' rent (0270 raised the prices).
DEFAULT_TOWN_DECOR: dict = {
    "pier": {"price": 30000, "rent_pct": 5},
    "park": {"price": 60000, "rent_pct": 8},
    "island": {"price": 110000, "rent_pct": 12},
}

# «Город», «Рабочие места» (town_service.JOBS): employer buildings bought and
# levelled for coins. Level L costs price × (100 + growth_pct × (L − 1)) / 100
# (rounded to 10) and adds `jobs` jobs; a worker pays town_job_tax_pct % on top
# of town_resident_rent. With rent 1 and 50% a job brings 0.5 coin a day, so
# the first level pays back in ~75 days and the next ones later (≥ 60 always —
# tests/test_town_jobs.py checks it).
DEFAULT_TOWN_JOBS: dict = {
    "factory": {"price": 380, "jobs": 10, "levels": 5, "growth_pct": 20},
    "plant": {"price": 750, "jobs": 20, "levels": 5, "growth_pct": 20},
    "port": {"price": 1500, "jobs": 40, "levels": 5, "growth_pct": 20},
    "office": {"price": 2250, "jobs": 60, "levels": 5, "growth_pct": 20},
    "mall": {"price": 3750, "jobs": 100, "levels": 5, "growth_pct": 20},
}

# «Жители города»: coins for one spare copy of a resident, by rarity.
DEFAULT_TOWN_RESIDENT_SPARE_COINS: dict = {"common": 10, "rare": 30, "epic": 100, "legendary": 300}

DEFAULT_CLUB_BASE_CAPS: dict = {
    "matchday_pct": 100, "injury_pct": 50, "recovery": 15, "familiarity_pct": 60, "my_player_xp_pct": 30,
    "prep_pct": 25, "rep_pct": 30, "sell_pct": 15, "discount_pct": 25, "daily": 600,
}


class GameConfig(TimestampMixin, Base):
    """Singleton row (id=1) holding admin-tunable game economy settings."""

    __tablename__ = "game_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    club_creation_cost_coins: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    club_daily_reward_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    club_tournament_cooldown_hours: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    club_form_window_matches: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_form_bonus_per_result: Mapped[float] = mapped_column(Numeric(4, 2), default=0.02, nullable=False)
    club_tournament_budget_place_1: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    club_tournament_budget_place_2: Mapped[int] = mapped_column(Integer, default=750, nullable=False)
    club_tournament_budget_place_3: Mapped[int] = mapped_column(Integer, default=550, nullable=False)
    club_tournament_budget_place_4: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    club_tournament_budget_place_5: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    club_tournament_budget_place_6: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    club_tournament_budget_place_7: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    club_tournament_budget_place_8: Mapped[int] = mapped_column(Integer, default=60, nullable=False)

    club_match_reward_win: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    club_match_reward_draw: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    club_match_reward_loss: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    club_member_match_reward_win: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    club_member_match_reward_draw: Mapped[int] = mapped_column(Integer, default=250, nullable=False)
    club_member_match_reward_loss: Mapped[int] = mapped_column(Integer, default=50, nullable=False)

    club_training_boost_pct: Mapped[float] = mapped_column(Numeric(4, 2), default=0.10, nullable=False)
    club_training_uses_per_tournament: Mapped[int] = mapped_column(Integer, default=3, nullable=False)

    # Shared hourly pool across every club-scoped mini-game — see
    # User.club_games_hourly_attempts / club_game_limits_service.
    club_games_hourly_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)

    club_game_daily_reward_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    club_game_reward_cap: Mapped[int] = mapped_column(Integer, default=100, nullable=False)

    club_penalty_daily_reward_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    club_penalty_reward_win: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    club_penalty_reward_loss: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    club_penalty_bot_miss_chance: Mapped[float] = mapped_column(Numeric(4, 2), default=0.12, nullable=False)

    club_position_match_daily_reward_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    club_position_match_max_mistakes: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_position_match_reward_perfect: Mapped[int] = mapped_column(Integer, default=35, nullable=False)
    club_position_match_reward_min: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    club_position_match_penalty_per_mistake: Mapped[int] = mapped_column(Integer, default=8, nullable=False)

    fut_draft_entry_cost: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    # Chance (0-100, all five must sum to 100) that a given slot's pick is
    # dealt from each tier — see fut_draft_service.TIER_COMPOSITIONS for the
    # exact rarity mix each tier deals. Legendary only ever appears via the
    # jackpot tier, keeping it rare across the whole draft on purpose.
    fut_draft_weak_chance: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    fut_draft_normal_chance: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    fut_draft_strong_chance: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    fut_draft_top_chance: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    fut_draft_jackpot_chance: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Reward (coins) by number of match wins reached (0-4) before the run ended.
    fut_draft_reward_win_0: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    fut_draft_reward_win_1: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    fut_draft_reward_win_2: Mapped[int] = mapped_column(Integer, default=350, nullable=False)
    fut_draft_reward_win_3: Mapped[int] = mapped_column(Integer, default=700, nullable=False)
    fut_draft_reward_win_4: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    # Extra team-strength bonus on top of calculate_base_strength's own
    # (much smaller) built-in chemistry bonus — per additional pick sharing
    # the draft's most common club/country. FUT Draft's own economy, not a
    # change to the shared personal-lineup formula.
    fut_draft_club_bonus_per_extra: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    fut_draft_country_bonus_per_extra: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    # Bots get progressively tougher across the 4-match series, on top of
    # their own easy/medium difficulty multiplier — this is the percentage
    # the final (4th) match's bot strength is boosted by, ramped up linearly
    # from 0% in match 1. Keeps a very strong squad from steamrolling every
    # round at the same relative difficulty, without making the bots brutal.
    fut_draft_round_bot_boost_pct: Mapped[float] = mapped_column(Numeric(4, 2), default=20.0, nullable=False)

    club_tactical_phases_per_match_min: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    club_tactical_phases_per_match_max: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    club_tactical_promoted_chance_target_min: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    club_tactical_promoted_chance_target_max: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    club_tactical_fit_formation_weight: Mapped[float] = mapped_column(Numeric(4, 2), default=0.40, nullable=False)
    club_tactical_fit_playstyle_weight: Mapped[float] = mapped_column(Numeric(4, 2), default=0.40, nullable=False)
    club_tactical_fit_mentality_weight: Mapped[float] = mapped_column(Numeric(4, 2), default=0.20, nullable=False)
    club_tactical_tackle_attempt_chance: Mapped[float] = mapped_column(Numeric(4, 2), default=0.20, nullable=False)
    club_tactical_injury_chance: Mapped[float] = mapped_column(Numeric(4, 2), default=0.35, nullable=False)

    memory_daily_reward_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    memory_reward_cap: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    suspicious_memory_score_threshold: Mapped[int] = mapped_column(Integer, default=400, nullable=False)

    match_reward_win: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    match_reward_draw: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    match_reward_loss: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    difficulty_easy_multiplier: Mapped[float] = mapped_column(Numeric(4, 2), default=0.85, nullable=False)
    difficulty_medium_multiplier: Mapped[float] = mapped_column(Numeric(4, 2), default=1.0, nullable=False)
    difficulty_hard_multiplier: Mapped[float] = mapped_column(Numeric(4, 2), default=1.2, nullable=False)
    suspicious_score_margin: Mapped[int] = mapped_column(Integer, default=6, nullable=False)

    match_shot_miss_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.08, nullable=False)
    match_shot_miss_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.30, nullable=False)
    match_defender_block_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.10, nullable=False)
    match_defender_block_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.35, nullable=False)
    match_shot_type_in_box_weight: Mapped[int] = mapped_column(Integer, default=55, nullable=False)
    match_shot_type_long_range_weight: Mapped[int] = mapped_column(Integer, default=35, nullable=False)
    match_shot_type_empty_net_weight: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    match_attack_shoot_miss_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.08, nullable=False)
    match_attack_shoot_miss_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.32, nullable=False)
    match_pass_fail_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.05, nullable=False)
    match_pass_fail_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.28, nullable=False)
    match_receiver_shot_miss_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.05, nullable=False)
    match_receiver_shot_miss_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.22, nullable=False)
    match_tackle_foul_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.06, nullable=False)
    match_tackle_foul_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.30, nullable=False)
    match_tackle_red_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.05, nullable=False)
    match_tackle_red_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.22, nullable=False)
    match_block_fail_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.10, nullable=False)
    match_block_fail_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.32, nullable=False)
    match_keeper_save_chance_min: Mapped[float] = mapped_column(Numeric(4, 2), default=0.35, nullable=False)
    match_keeper_save_chance_max: Mapped[float] = mapped_column(Numeric(4, 2), default=0.75, nullable=False)
    match_red_card_strength_penalty_pct: Mapped[float] = mapped_column(Numeric(4, 2), default=0.12, nullable=False)
    match_penalty_gk_rating_penalty: Mapped[int] = mapped_column(Integer, default=6, nullable=False)

    # Card Arena balance (arena_tactics.compute_balance): style matchup
    # bonus, how sharply the strength gap decides possession / chances, and
    # the rating edge every roll gets from the strength ratio.
    arena_style_matchup_bonus_pct: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    arena_share_exponent: Mapped[float] = mapped_column(Numeric(4, 2), default=1.2, nullable=False)
    arena_shot_exponent: Mapped[float] = mapped_column(Numeric(4, 2), default=0.8, nullable=False)
    arena_edge_rating_per_10pct: Mapped[float] = mapped_column(Numeric(4, 2), default=2.0, nullable=False)
    arena_edge_rating_max: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    # Scale of arena_tactics.FORMATION_SHIFT (100 = as tabled, 0 = formations
    # only matter through positions and chemistry).
    arena_formation_effect_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # The live layer (arena_moments): seconds a moment waits for the player,
    # how often an auto-pick (skip/timeout) is the sensible one, minutes until
    # an abandoned match is closed as a loss, how often the pre-match style
    # hint is true, the match-goal bonus and the rolls of the decisions.
    arena_moment_seconds: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    arena_auto_best_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    arena_abandon_minutes: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    arena_hint_accuracy_pct: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    arena_goal_bonus_coins: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    arena_decision_tuning: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «Кубок выходных» (arena_cup_service): weekdays (0 = Monday), coins and
    # opponent strength (% of yours) per round.
    arena_cup_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    arena_cup_weekdays: Mapped[list] = mapped_column(JSON, default=lambda: [5, 6], nullable=False)
    arena_cup_round_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [100, 200, 400, 800], nullable=False)
    arena_cup_round_strength_pct: Mapped[list] = mapped_column(JSON, default=lambda: [95, 100, 106, 112], nullable=False)
    # Card Arena divisions (arena_ladder_service): Elo-like points, division
    # N = index N-1 of these parallel lists (first threshold is always 0).
    arena_points_k: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    arena_points_scale: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    arena_shield_matches: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    arena_matchmaking_window: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    arena_division_min_points: Mapped[list] = mapped_column(
        JSON, default=lambda: [0, 100, 200, 300, 400, 550, 700, 850, 1000, 1200], nullable=False,
    )
    arena_division_reward_coins: Mapped[list] = mapped_column(
        JSON, default=lambda: [0, 100, 150, 200, 300, 400, 500, 700, 1000, 1500], nullable=False,
    )
    arena_division_coin_pct: Mapped[list] = mapped_column(
        JSON, default=lambda: [100, 105, 110, 115, 120, 125, 130, 135, 140, 150], nullable=False,
    )

    saboteur_line_base_reward: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    saboteur_line_growth: Mapped[float] = mapped_column(Numeric(4, 2), default=1.15, nullable=False)
    saboteur_daily_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    saboteur_max_steward_count: Mapped[int] = mapped_column(Integer, default=4, nullable=False)

    penalty_reward_win: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    penalty_reward_draw: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    penalty_reward_loss: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    penalty_bot_miss_chance: Mapped[float] = mapped_column(Numeric(4, 2), default=0.12, nullable=False)
    # vs the bot: a strong shooter sometimes beats a keeper who guessed the
    # corner — this % at rating 99, falling to 0 at 58 (penalty_service).
    penalty_placement_max_pct: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    penalty_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    penalty_challenge_expiry_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)

    free_kick_period_min_ms: Mapped[int] = mapped_column(Integer, default=1100, nullable=False)
    free_kick_period_max_ms: Mapped[int] = mapped_column(Integer, default=1700, nullable=False)
    free_kick_base_stake: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    free_kick_daily_limit: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    # «Штрафной 3D» (free_kick_service.start_3d): its own hourly cap of series
    # (not the shared hourly_game_limit; the daily cap of rewarded series
    # still bounds the coins), the series length and the coins per kick — a goal, plus bonuses for a goal
    # in the corner/top bins or with real curl, a little for a save or the post.
    free_kick_hourly_limit: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    free_kick_3d_kicks: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    free_kick_3d_goal_coins: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    free_kick_3d_corner_bonus: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    free_kick_3d_curl_bonus: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    free_kick_3d_near_coins: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Paid refills of the hourly series (no waiting for the cooldown): at most
    # this many a day; the day's first costs coins, the rest Telegram Stars.
    free_kick_refill_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    free_kick_refill_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    free_kick_refill_stars: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # «Серия без промахов»: bonus coins on the 3rd, 5th and 10th goal in a
    # row (then on every 10th: 20, 30, …); a kick that isn't a goal resets it.
    free_kick_streak_3_bonus: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    free_kick_streak_5_bonus: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    free_kick_streak_10_bonus: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    # «Испытание дня» (free_kick_challenge_service): kicks, the card rating
    # every player shoots with (a fair leaderboard), coins per target hit
    # and the bonus for hitting them all.
    free_kick_challenge_kicks: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    free_kick_challenge_rating: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    free_kick_challenge_coins_per_hit: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    free_kick_challenge_perfect_bonus: Mapped[int] = mapped_column(Integer, default=150, nullable=False)

    hourly_game_limit: Mapped[int] = mapped_column(Integer, default=3, nullable=False)

    # Emergency kill switches — hide these app-wide without a deploy if a
    # bug turns up right after launch (see routers/feature_flags.py).
    # matchmaking_enabled hides only the "Играть" (opponent search) button
    # on the Tactico/Penalty matches screens — bot and friend-challenge play
    # stay available either way.
    matchmaking_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    wheel_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Player-to-player trades (migration 0163): off = no new offers and no
    # accepting; pending ones can still be cancelled / rejected.
    trades_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Hides the league banner on the home screen and profile — the rest of
    # the leagues feature (backend rating tracking, reward granting, admin
    # tier management) keeps running either way, same "hide the entry
    # point, not the underlying feature" shape as the two flags above.
    leagues_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    hangman_daily_limit: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    hangman_reward_correct: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    hangman_max_wrong: Mapped[int] = mapped_column(Integer, default=6, nullable=False)

    # «Атака 1 на 1» (one_on_one_service): attacks in a series, the daily cap
    # of rewarded series (the hourly cap is the shared hourly_game_limit),
    # coins for a goal, bonuses for a goal after a feint the keeper bit on
    # and for a chip over a keeper who came out, a little for a save or the post.
    one_on_one_attacks: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    one_on_one_daily_limit: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    one_on_one_goal_coins: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    one_on_one_feint_bonus: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    one_on_one_chip_bonus: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    one_on_one_near_coins: Mapped[int] = mapped_column(Integer, default=3, nullable=False)

    # «Ответка» (otvetka_service): the daily cap of rewarded matches (the
    # hourly cap is the shared hourly_game_limit), coins per goal and for the
    # result, how often the bot answers an episode / scores a penalty (%).
    otvetka_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    otvetka_goal_coins: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    otvetka_win_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    otvetka_loss_coins: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    otvetka_bot_goal_pct: Mapped[int] = mapped_column(Integer, default=35, nullable=False)
    otvetka_bot_penalty_pct: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    # «Хрюкбол» (fergie_service, code still «fergie»): a flat fee for a match
    # played to the end, whatever the score (the server can't see it), up to the
    # daily and the hourly cap of rewarded matches; past them a rewarded match
    # is bought for fergie_extra_stars ⭐, as many as one likes.
    fergie_match_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    fergie_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    fergie_hourly_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    fergie_extra_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # The snowy ground of «Хрюкбол» is bought once for this many ⭐ (0 = not sold);
    # the other grounds are free. Looks only: nothing in the match depends on it.
    fergie_snow_arena_stars: Mapped[int] = mapped_column(Integer, default=49, nullable=False)
    # «Удар с ноги» (a roundhouse kick that knocks a man down), sold for this many ⭐ apiece
    # (0 = not sold); a match takes up to fergie_kicks_per_match of the bought ones.
    fergie_kick_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    fergie_kicks_per_match: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Paid «Хрюкбол» players, each bought once for this many ⭐ (0 = not sold): the wolf cubs,
    # «Лючия» (the beach girl) and «Пеналду». Looks and a super strike only, no extra strength.
    fergie_wolf_stars: Mapped[int] = mapped_column(Integer, default=9, nullable=False)
    fergie_girl_stars: Mapped[int] = mapped_column(Integer, default=99, nullable=False)
    fergie_penaldo_stars: Mapped[int] = mapped_column(Integer, default=199, nullable=False)
    fergie_blonde_stars: Mapped[int] = mapped_column(Integer, default=49, nullable=False)
    fergie_para_stars: Mapped[int] = mapped_column(Integer, default=99, nullable=False)
    # «Мишки» (polar bears, super «Холодильник»), ⭐ forever; 0: not on sale.
    fergie_bear_stars: Mapped[int] = mapped_column(Integer, default=149, nullable=False)
    # «Ниндзя» (super «Цепь»), ⭐ forever; 0: not on sale.
    fergie_ninja_stars: Mapped[int] = mapped_column(Integer, default=149, nullable=False)
    # «Бегемоты» (hippos, super «Пук»), ⭐ forever; 0: not on sale.
    fergie_hippo_stars: Mapped[int] = mapped_column(Integer, default=149, nullable=False)
    # «Вся банда»: every paid player not yet owned, at this % of their prices together.
    fergie_gang_pct: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    # «Вся банда» for the whole set, ⭐ (a share of it if some are owned); 0: by fergie_gang_pct.
    fergie_gang_stars: Mapped[int] = mapped_column(Integer, default=249, nullable=False)
    # New Year hats on one's own side, ⭐ (sold only while «Зимняя сказка» runs; 0 = not sold).
    fergie_xmas_stars: Mapped[int] = mapped_column(Integer, default=49, nullable=False)
    # The league's cup (seven wins): coins, once a week; a task's tier k pays k × fergie_task_coins.
    fergie_cup_coins: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    fergie_task_coins: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Free matches a day with a paid player one doesn't own (0 = off).
    fergie_trial_matches: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Weekly leagues of players (pigball_league_service): points a match played to the end, players
    # in a group, the % of a group that goes up / down, the prize of the first place in «Бронза»
    # (the second 60 %, the third 30 %; each division up pays half as much again).
    fergie_league_points: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    fergie_league_group_size: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    fergie_league_move_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    fergie_league_prize_coins: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # «Замес» (zames_service): the brawl runs on the phone; a finished run pays
    # a base fee plus a fee per cleared wave (waves capped by zames_max_waves).
    zames_base_coins: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    zames_wave_coins: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    zames_max_waves: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    zames_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # «Мимолёт» (target_range_service): a run pays score // points_per_coin,
    # up to max_coins, for the first daily_limit runs of the day.
    range_daily_limit: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    range_points_per_coin: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    range_max_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    # One more rewarded run for Telegram Stars (no cap on how many are bought).
    range_extra_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Зверобол» (zverobol_service): like «Хрюкбол», a flat fee for a match
    # played to the end (the score stays on the phone), up to the daily and the
    # hourly cap of rewarded matches; past them one is bought for Stars.
    zverobol_match_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    zverobol_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    zverobol_hourly_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # One more rewarded match for Telegram Stars (no cap on how many are bought).
    zverobol_extra_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Аркада 4 на 4» (arcade_service): like «Хрюкбол», a flat fee for a match
    # played to the end (the score stays on the phone), up to the daily and the
    # hourly cap of rewarded matches; past them one is bought for Stars.
    arcade_match_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    arcade_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    arcade_hourly_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # One more rewarded match for Telegram Stars (no cap on how many are bought).
    arcade_extra_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Пляжный футбол» (beach_service): like «Хрюкбол», a flat fee for a match
    # played to the end (the score stays on the phone), up to the daily and the
    # hourly cap of rewarded matches; past them one is bought for Stars.
    beach_match_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    beach_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    beach_hourly_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # One more rewarded match for Telegram Stars (no cap on how many are bought).
    beach_extra_stars: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Пляжный ЧМ» (beach_cup_service): once a week, paid when the player's run ends —
    # the champion, the finalist, any other place.
    beach_cup_prize_first: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    beach_cup_prize_second: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    beach_cup_prize_other: Mapped[int] = mapped_column(Integer, default=500, nullable=False)

    pairs_daily_limit: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    pairs_reward_perfect: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    pairs_reward_min: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Reward drops by pairs_bracket_penalty for every pairs_error_bracket_size
    # wrong attempts, e.g. (40, 10, 10) -> 0-10 wrong = 40 coins, 11-20 = 30,
    # 21-30 = 20, ... floored at pairs_reward_min. See pairs_service._tiered_reward.
    pairs_error_bracket_size: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    pairs_bracket_penalty: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    pairs_bonus_coins: Mapped[int] = mapped_column(Integer, default=25, nullable=False)

    free_pack_interval_hours: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    # Bot daily digest (bot/services/daily_reminder.py): one message a day to
    # players with an unclaimed daily reward and/or finished-but-unclaimed
    # tasks, sent after this hour in the bot's timezone. Off by default.
    bot_daily_digest_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    bot_daily_digest_hour: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    # «Возвращайся» (bot/services/comeback.py): one message to a player who
    # hasn't opened the game for N days (once per absence), after this hour.
    bot_comeback_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    bot_comeback_days: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    bot_comeback_hour: Mapped[int] = mapped_column(Integer, default=19, nullable=False)
    # «Подарок за возвращение» (comeback_gift_service): a player away for
    # comeback_gift_days+ gets it on return, at most once per cooldown.
    comeback_gift_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    comeback_gift_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    comeback_gift_cooldown_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    comeback_gift_coins: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    comeback_gift_pack_slug: Mapped[str] = mapped_column(String, default="elite", nullable=False)
    # A claimed collectible gift (a numbered copy) passed on to another player:
    # Telegram Stars only (shop key "gift_transfer:<gift id>:<recipient id>").
    gift_transfer_stars: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Thanks to Stars buyers (stars_patron_service): «Покровитель недели» —
    # the previous week's top buyers (at least week_min Stars): #1 gets the
    # trophy and a card of week_card_rarity, places 2..week_places get coins;
    # «Преторианец» — the badge + trophy at praetorian_threshold Stars in all.
    stars_patron_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    stars_patron_week_min: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    stars_patron_week_places: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    stars_patron_week_card_rarity: Mapped[str] = mapped_column(String(16), default="legendary", nullable=False)
    stars_patron_week_coins: Mapped[int] = mapped_column(Integer, default=5000, nullable=False)
    stars_praetorian_threshold: Mapped[int] = mapped_column(Integer, default=10000, nullable=False)
    stars_praetorian_badge_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Shop "предложение дня" (services/shop_offer_service.py): one coin pack a
    # day at a discount, once per player per day. pack_id = None rotates
    # through the active coin packs by date. Off by default.
    shop_daily_offer_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    shop_daily_offer_discount_pct: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    shop_daily_offer_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # --- "Лига клубов" (services/club_league_service.py) ---
    # Weekly table: members' activity (finished games/matches, coin pack
    # purchases, completed tasks) earns their club points, capped per member
    # per week; places get club_league_rewards[i] into the club budget.
    club_league_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    club_league_points_game: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    club_league_points_pack: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    club_league_points_task: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_league_member_weekly_cap: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # A lost game is worth this % of club_league_points_game; a mini-game lost
    # faster than club_league_min_game_seconds does not count at all.
    club_league_lost_game_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    club_league_min_game_seconds: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    club_league_rewards: Mapped[list] = mapped_column(
        JSON, default=lambda: [1500, 1000, 750, 500, 400, 300, 200, 150, 100, 100], nullable=False,
    )

    # --- "Карьера тренера" (services/career_service.py) ---
    career_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Coins by final place, index 0 = 1st ... 7 = 8th; x the difficulty %.
    career_place_rewards: Mapped[list] = mapped_column(
        JSON, default=lambda: [1500, 1000, 700, 500, 350, 250, 150, 100], nullable=False,
    )
    # [amateur, pro, legend]: reward multiplier (%) and bot rating offset vs. the squad.
    career_difficulty_reward_pct: Mapped[list] = mapped_column(JSON, default=lambda: [100, 150, 200], nullable=False)
    career_difficulty_rating_offset: Mapped[list] = mapped_column(JSON, default=lambda: [-6, 0, 4], nullable=False)
    career_match_reward_win: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    career_match_reward_draw: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Bots get stronger through the season: +N tenths of a rating point per round.
    career_bot_growth_tenths: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Fatigue (0-100): +per match played, -per round rested; at 100 a player
    # plays at -penalty% rating. Injury chance per match played (doubled
    # above 70 fatigue) rules the card out for 1-2 rounds.
    career_fatigue_per_match: Mapped[int] = mapped_column(Integer, default=35, nullable=False)
    career_fatigue_recovery: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    career_fatigue_penalty_pct: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    career_injury_chance_pct: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Discipline per match played: a yellow (N yellows = one round out) or a
    # straight red (one round out). Form: after a win a player may get
    # +1..+max rating for the next match, after a defeat -1.
    career_yellow_chance_pct: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    career_red_chance_pct: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    career_yellows_for_ban: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    career_form_max: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    career_reminders_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Tactics (career_tactics_service; seasons created after migration 0141).
    # Axis levers and interaction strengths: overrides on top of
    # career_tactics_service.DEFAULT_TUNING (empty = defaults).
    career_tactics_tuning: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # Familiarity grows by step tenths of a % rating per match with the same
    # formation + tactic up to max; a new formation keeps keep_pct of it,
    # each changed tactical axis keeps axis_keep_pct.
    career_familiarity_step_tenths: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    career_familiarity_max_tenths: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    career_familiarity_keep_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    career_familiarity_axis_keep_pct: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    # Season squad (заявка) size for new seasons.
    career_squad_size: Mapped[int] = mapped_column(Integer, default=22, nullable=False)
    # Board objectives [survive, mid, promote]: bonus % of the place reward
    # when met, reputation when met / missed. Reputation for a title,
    # promotion, relegation; thresholds for the coach's reputation levels.
    career_ambition_bonus_pct: Mapped[list] = mapped_column(JSON, default=lambda: [10, 25, 50], nullable=False)
    career_ambition_rep_success: Mapped[list] = mapped_column(JSON, default=lambda: [5, 10, 20], nullable=False)
    career_ambition_rep_fail: Mapped[list] = mapped_column(JSON, default=lambda: [-3, -6, -15], nullable=False)
    career_rep_title: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    career_rep_promotion: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    career_rep_relegation: Mapped[int] = mapped_column(Integer, default=-10, nullable=False)
    career_rep_levels: Mapped[list] = mapped_column(JSON, default=lambda: [0, 40, 120, 250, 500], nullable=False)
    # Cup alongside the league (16 teams, knock-out after league rounds 4,
    # 6, 10 and 14): coins for [winner, finalist, semi-finalist] (x division
    # reward % is NOT applied) and reputation for the winner.
    career_cup_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    career_cup_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [800, 400, 200], nullable=False)
    career_rep_cup: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Off-season: the next season is created automatically right after the
    # last round (first round the next day) unless the coach hasn't opened
    # the career for inactive_days — then no new season and one division
    # down. Core: with >= core_min cards kept and the same formation,
    # core_keep_pct of the familiarity carries over.
    career_offseason_auto: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    career_inactive_days: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    career_core_min: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    career_core_keep_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Preseason camp: physical = less fatigue gained in the first rounds;
    # tactical = familiarity bonus (tenths of a %) while the system is kept.
    career_camp_physical_pct: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    career_camp_physical_rounds: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    career_camp_tactical_tenths: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    # Club tenure: +1 career-only rating per N minutes played, up to max.
    career_tenure_minutes_per_point: Mapped[int] = mapped_column(Integer, default=900, nullable=False)
    career_tenure_max: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Bot clubs per division in the catalog («Сформировать» in the admin).
    career_division_club_count: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Live match centre: the second half of a round with a human waits this
    # many minutes after kick-off for half-time instructions.
    career_live_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Flank duels (duel_service): left/right flanks, duel styles, known
    # rivalries and the global duel history. Applies to seasons started while
    # it is on (state["duels"]); the numbers are career_tactics_tuning["duels"].
    career_duels_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Team morale, pre-match speeches, half-time talks, character traits and
    # the coach's skills (career_morale_service). Seasons started while it
    # is on (state["morale"]); numbers in career_tactics_tuning["morale"/"coach"].
    career_morale_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    career_halftime_minutes: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Coins for each career achievement unlocked; weekly Telegram digest.
    career_achievement_reward: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    career_digest_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Match plan limits: conditional instructions and substitutions per match.
    career_max_plan_rules: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    career_max_substitutions: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # [amateur, pro, legend]: chance (%) a bot plays a counter to the human
    # opponent's last played style.
    career_bot_counter_chance_pct: Mapped[list] = mapped_column(JSON, default=lambda: [0, 60, 85], nullable=False)
    # Divisions (career_service): a new player starts in the lowest one; the
    # top N places go up, the bottom N go down (leaving a season = down).
    # Lists are per division, index 0 = the top division: bot rating offset
    # vs. the squad, reward multiplier (%) and bot level
    # (amateur / pro / legend — counter-picking and in-match instructions).
    career_division_count: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    career_division_promote: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    career_division_relegate: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    career_division_rating_offset: Mapped[list] = mapped_column(JSON, default=lambda: [6, 3, 0, -3, -6], nullable=False)
    career_division_reward_pct: Mapped[list] = mapped_column(JSON, default=lambda: [250, 200, 150, 125, 100], nullable=False)
    career_division_bot_level: Mapped[list] = mapped_column(
        JSON, default=lambda: ["legend", "legend", "pro", "pro", "amateur"], nullable=False,
    )

    # --- "Мой игрок" (services/my_player_service.py) ---
    my_player_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # XP for every rewarded game action (any credit of a game/match/daily/task
    # reward, see wallet_service.credit_coins), capped per day.
    my_player_xp_per_reward: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    my_player_xp_daily_cap: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # Bonus when the player's own card took part in a "Карьера тренера" match.
    my_player_xp_career_match: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Level L -> L+1 costs base + step * (L - 1) XP.
    my_player_xp_level_base: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    my_player_xp_level_step: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    my_player_points_per_level: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Overall rating ceiling, so the own card never outclasses top pack cards.
    my_player_rating_cap: Mapped[int] = mapped_column(Integer, default=88, nullable=False)
    # Frame tiers by rating: [silver, gold, legend] thresholds (below = bronze).
    my_player_tier_thresholds: Mapped[list] = mapped_column(JSON, default=lambda: [65, 75, 85], nullable=False)
    # Daily training mini-game: XP = base + per_hit x hits (0-3), once a day,
    # on top of the daily XP cap.
    my_player_training_xp_base: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    my_player_training_xp_per_hit: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Extra trainings on top of the free daily one: max bought per day and
    # the price of one (coins / Telegram Stars; 0 = not sold for that currency).
    my_player_extra_trainings_max: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    my_player_extra_training_coins: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    my_player_extra_training_stars: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    # Training streak: every `days` free trainings in a row pay `tokens`
    # skill tokens (of the player's skill, or one that fits the position).
    my_player_streak_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    my_player_streak_tokens: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Freshness (0-100): -per_match for every «Карьера игрока» match,
    # +regen_per_hour over time, +training per training run. At 0 freshness
    # the match rating drops by fatigue_max_penalty (linearly from 100).
    # Defaults: two matches a day cost a little more than a day of rest
    # gives back, so the daily training is what keeps him fresh all season.
    my_player_freshness_per_match: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    my_player_freshness_regen_per_hour: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    my_player_freshness_training: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    # «Личный штаб» and training intensity of «Мой игрок»: over my_player_staff.DEFAULTS.
    my_player_staff: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    my_player_fatigue_max_penalty: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Friend duels: per day, coins for a win/draw (challenger only), XP per duel.
    my_player_duels_per_day: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    my_player_duel_reward_win: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    my_player_duel_reward_draw: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    my_player_duel_xp: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Changing the line (e.g. CM -> ST): price in coins / Stars (0 = not sold).
    my_player_role_change_coins: Mapped[int] = mapped_column(Integer, default=25000, nullable=False)
    my_player_role_change_stars: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # A portrait drawn to order: price in Stars (0 = not sold) and orders a week for everyone.
    my_player_portrait_stars: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    my_player_portrait_weekly_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # --- «Карьера игрока» (services/player_career_service.py) ---
    player_career_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # A club is open if its rating <= player rating + margin and the
    # player's prestige (MyPlayer.reputation) >= star_prestige[stars - 1] +
    # level_prestige[league level - 1].
    player_career_rating_margin: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    player_career_rep_per_goal: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    player_career_rep_per_assist: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    player_career_rep_per_win: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    player_career_rep_title: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    player_career_match_reward_win: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    player_career_match_reward_draw: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    player_career_goal_reward: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    player_career_match_xp: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    player_career_place_rewards: Mapped[list] = mapped_column(
        JSON, default=lambda: [1000, 700, 500, 350, 250, 180, 120, 80], nullable=False,
    )
    # Cosmetics shop: {code: price in coins}; a code missing here (or 0) is not for sale.
    my_player_cosmetic_prices: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "headband": 300, "earring": 400, "chain": 600, "goggles": 800,
            "bg_sunset": 500, "bg_neon": 700, "bg_gold": 1200,
            "captain": 700, "headphones": 900, "bg_night": 900,
            # The simplest celebration is the only one for coins.
            "cel_fist": 500,
            "walk_tunnel": 400, "walk_flags": 900, "sc_marble": 1500,
        },
    )
    # The same for Telegram Stars; an item may be sold for either or both.
    my_player_cosmetic_stars_prices: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "crown": 150, "bg_galaxy": 75, "bg_champions": 100,
            "fx_sparkle": 50, "fx_fire": 75, "fx_lightning": 100,
            "hair_neymar": 120, "hair_cr7": 100, "hair_pogba": 90, "aviators": 60, "diamond_chain": 90,
            "bg_goal": 75, "bg_national": 75,
            "cel_siu": 100, "cel_plane": 75, "cel_heart": 50, "cel_dance": 150, "cel_silly": 50,
            "ball_gold": 60, "ball_neon": 40, "ball_retro": 40,
            "boots_red": 30, "boots_neon": 40, "boots_gold": 60,
            "gloves_lime": 30, "gloves_pink": 30, "gloves_gold": 60,
            "feint_roulette": 300,
            "cel_shush": 60, "cel_flex": 60, "cel_knee": 75, "cel_calma": 90, "cel_flip": 120, "cel_siu_gold": 300,
            "walk_smoke": 60, "walk_fireworks": 100, "walk_legend": 250,
            "sc_gold": 75, "sc_crystal": 150, "sc_stadium": 120, "sc_velvet": 150, "sc_neon": 100,
        },
    )
    # Limited style items: {code: copies}; each copy is numbered by sale
    # order (MyPlayerEdition) and they sell for Stars only.
    my_player_limited_supply: Mapped[dict] = mapped_column(
        JSON, nullable=False, default=lambda: {"cel_siu_gold": 100, "walk_legend": 100},
    )
    # «Спонсор» (my_player_extras): goals {code: {label, target, coins}} and
    # brands [{code, name, emoji, color, goals: [4 goal codes]}] — three
    # brands are offered a week, the first three goals count, the fourth
    # only with the premium contract (Stars), which also pays premium_pct%.
    my_player_sponsor_goals: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "training": {"label": "Тренировки", "target": 5, "coins": 150},
            "duel_win": {"label": "Победы в дуэлях", "target": 3, "coins": 150},
            "career_match": {"label": "Матчи в карьере", "target": 8, "coins": 150},
            "career_goal": {"label": "Голы в карьере", "target": 4, "coins": 200},
            "career_win": {"label": "Победы в карьере", "target": 4, "coins": 200},
            "game_reward": {"label": "Наградные игры", "target": 25, "coins": 150},
        },
    )
    my_player_sponsors: Mapped[list] = mapped_column(
        JSON, nullable=False,
        default=lambda: [
            {"code": "volt", "name": "Volt Energy", "emoji": "⚡", "color": "#facc15",
             "goals": ["training", "game_reward", "career_match", "duel_win"]},
            {"code": "strike", "name": "Strike Boots", "emoji": "👟", "color": "#38bdf8",
             "goals": ["career_goal", "career_match", "training", "career_win"]},
            {"code": "northbay", "name": "Northbay Bank", "emoji": "🏦", "color": "#22c55e",
             "goals": ["career_win", "duel_win", "game_reward", "career_goal"]},
            {"code": "pulse", "name": "Pulse Mobile", "emoji": "📱", "color": "#a855f7",
             "goals": ["duel_win", "training", "game_reward", "career_win"]},
            {"code": "golazo", "name": "Golazo Pizza", "emoji": "🍕", "color": "#f97316",
             "goals": ["game_reward", "career_match", "duel_win", "career_goal"]},
            {"code": "tempo", "name": "Tempo Watches", "emoji": "⌚", "color": "#eab308",
             "goals": ["career_goal", "career_win", "training", "duel_win"]},
        ],
    )
    my_player_sponsor_bonus_coins: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    my_player_sponsor_stars: Mapped[int] = mapped_column(Integer, default=49, nullable=False)
    my_player_sponsor_premium_pct: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # «Меценат»: gifts sent (Stars) for levels I, II, III.
    my_player_patron_levels: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: [1, 5, 20])
    # «Карьера игрока»: every completed club objective pays objective_coins
    # and objective_rep (prestige).
    player_career_objective_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    player_career_objective_rep: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # By division of the «Карьера тренера» club list (1 = top … 5): base
    # squad rating of clubs without cards, base salary per season, prestige
    # needed on top of the club's stars.
    player_career_level_ratings: Mapped[list] = mapped_column(JSON, default=lambda: [80, 74, 68, 62, 54], nullable=False)
    player_career_level_salary: Mapped[list] = mapped_column(JSON, default=lambda: [1500, 1000, 600, 350, 150], nullable=False)
    player_career_level_prestige: Mapped[list] = mapped_column(JSON, default=lambda: [150, 80, 30, 10, 0], nullable=False)
    # Club stars 1..5: prestige needed, and +star_salary_pct salary per star above 1.
    player_career_star_prestige: Mapped[list] = mapped_column(JSON, default=lambda: [0, 30, 80, 160, 300], nullable=False)
    player_career_star_salary_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    # +1% salary per 10 prestige, up to this many percent.
    player_career_prestige_salary_cap: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Contract length; once it runs out without a new deal, only divisions
    # free_agent_level and lower are open.
    player_career_contract_seasons: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    player_career_free_agent_level: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    # Transfer window: offers per window, and the per-counter-offer odds
    # (club accepts with base - raise% x raise_penalty - counters x
    # repeat_penalty, in percent).
    player_career_offers_max: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    player_career_haggle_base: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    player_career_haggle_raise_penalty: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    player_career_haggle_repeat_penalty: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Champions League: top N of a division-1 season; coins per round won (QF,
    # SF, final) and prestige for the title.
    player_career_cl_places: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    player_career_cl_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [300, 600, 1500], nullable=False)
    player_career_cl_prestige: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    # National team: prestige for a call-up (tournament every two weeks),
    # coins per round won, prestige for the title.
    player_career_national_prestige: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    player_career_national_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [200, 400, 1000], nullable=False)
    player_career_national_win_prestige: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # «Золотой мяч»: monthly; minimum matches, prize coins and prestige.
    player_career_golden_ball_min_matches: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    player_career_golden_ball_coins: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    player_career_golden_ball_prestige: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Each month award («Золотая бутса», «Король передач», «Золотая перчатка»,
    # «Лучший защитник»): coins and prestige.
    player_career_award_coins: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    player_career_award_prestige: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    # Key moments in the player's league match (+1 with «Карьера Pro»).
    player_career_moments: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Key moment: +% success for a good timing hit.
    player_career_moment_hit_pct: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    # Key moments wait at most this long (or until the next round).
    player_career_moment_window_hours: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    # Key moments in the player's cup tie — Лига чемпионов / сборная (+1 with
    # «Карьера Pro»; 0 = cup ties are simulated whole, as before). A tie still
    # level after them goes to his own penalty kick.
    player_career_cup_moments: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Rating this far below the club average = bench (unless the coach trusts him).
    player_career_bench_gap: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # A bench player comes on in this % of matches.
    player_career_bench_play_pct: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    # Coach's trust that guarantees a starting place.
    player_career_trust_starter: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    # Coach's trust for the captain's armband (a starter at or above the club average).
    player_career_trust_captain: Mapped[int] = mapped_column(Integer, default=85, nullable=False)
    # Captain's salary bonus, %.
    player_career_captain_salary_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Below this freshness a match can injure him.
    player_career_injury_freshness: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    # Injury chance at 0 freshness, % (linear to 0 at the threshold).
    player_career_injury_max_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    # Heal an injury: coins (0 = not sold).
    player_career_heal_coins: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    # Heal an injury: Telegram Stars (0 = not sold).
    player_career_heal_stars: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    # Full freshness: coins (0 = not sold).
    player_career_refresh_coins: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # Full freshness: Telegram Stars (0 = not sold).
    player_career_refresh_stars: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Story events: at most one per this many rounds.
    player_career_event_every: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Story events: base coins (choices pay multiples).
    player_career_event_coins: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # Story events: base prestige (choices give multiples).
    player_career_event_prestige: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Friends' league: reward multiplier for a derby (friend v friend).
    player_career_derby_multiplier: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # «Карьера Pro» pass: Telegram Stars (0 = not sold).
    player_career_pro_stars: Mapped[int] = mapped_column(Integer, default=299, nullable=False)
    # «Карьера Pro» pass length, days.
    player_career_pro_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # «Карьера Pro»: +% XP from career matches.
    player_career_pro_xp_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Agent for one transfer window: Telegram Stars (0 = not sold).
    player_career_agent_stars: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Agent: +% chance per counter-offer.
    player_career_agent_haggle_bonus: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Bring back a club that walked away: Telegram Stars (0 = not sold).
    player_career_save_offer_stars: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # Fast season on sale at all (off until the admin decides).
    player_career_fast_season_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Fast season: Telegram Stars (0 = not sold).
    player_career_fast_season_stars: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # Fast season: minutes between rounds.
    player_career_fast_round_minutes: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    # Daily career chest: coins from.
    player_career_chest_coins_min: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Daily career chest: coins up to.
    player_career_chest_coins_max: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # Daily career chest: % chance of a skill token.
    player_career_chest_token_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Weekly task: goals.
    player_career_weekly_goals: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Weekly task for defenders and goalkeepers: clean sheets (instead of goals).
    player_career_weekly_clean_sheets: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Weekly task: matches.
    player_career_weekly_matches: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Weekly task: average rating x10 (70 = 7.0) over 5+ matches.
    player_career_weekly_rating_x10: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    # Weekly tasks rewards: goals, matches, rating.
    player_career_weekly_coins: Mapped[list] = mapped_column(JSON, default=lambda: [300, 200, 400], nullable=False)
    # Friends' league: coins for places 1-3 (friends only).
    player_career_friends_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [800, 500, 300], nullable=False)
    # «Менеджер» (manager_service / manager_shop): own clubs, money in club euros, the
    # 10-division pyramid, weekly seasons, the market of «Мои игроки» and footballers.
    manager_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    manager_found_cost: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    manager_min_level: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    manager_max_live: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    manager_squad_max: Mapped[int] = mapped_column(Integer, default=22, nullable=False)
    manager_league_size: Mapped[int] = mapped_column(Integer, default=16, nullable=False)
    manager_divisions: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    manager_promote: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    manager_preseason_hours: Mapped[int] = mapped_column(Integer, default=48, nullable=False)
    manager_style_edge_pct: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    manager_formation_effect_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    manager_wage_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    manager_loan_fee_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    manager_sell_back_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    manager_live_wage_max: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    manager_wage_eur_per_coin: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    manager_form_bonus_pct: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    manager_form_bonus_cap: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    manager_income_win: Mapped[int] = mapped_column(Integer, default=300000, nullable=False)
    manager_income_draw: Mapped[int] = mapped_column(Integer, default=150000, nullable=False)
    manager_income_loss: Mapped[int] = mapped_column(Integer, default=60000, nullable=False)
    manager_ticket_eur_per_level: Mapped[int] = mapped_column(Integer, default=20000, nullable=False)
    manager_sponsor_eur_per_level: Mapped[int] = mapped_column(Integer, default=100000, nullable=False)
    manager_merch_eur_per_level: Mapped[int] = mapped_column(Integer, default=60000, nullable=False)
    manager_budget_per_base_level: Mapped[int] = mapped_column(Integer, default=20000, nullable=False)
    manager_base_bonus_cap_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    manager_promotion_bonus_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    manager_parachute_pct: Mapped[int] = mapped_column(Integer, default=33, nullable=False)
    manager_match_xp: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    manager_freshness_cost: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    manager_merch_cap_eur: Mapped[int] = mapped_column(Integer, default=15000000, nullable=False)
    manager_pro_stars: Mapped[int] = mapped_column(Integer, default=299, nullable=False)
    manager_pro_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # «Кабинет президента» (manager_finance): sponsors, the bank loan, deals
    # (shirt sponsor, tours, TV rights, deposit, venture fund, farm club), the
    # club value. Only the overridden numbers are stored; manager_finance.DEFAULTS
    # fills the rest.
    manager_finance: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «Воспитанник Академии» (prospect_service): only the overridden numbers
    # are stored; prospect_service.DEFAULTS fills the rest.
    prospect: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «Клубные матчи» (club_derby_service): only the overridden numbers are
    # stored; club_derby_service.DEFAULTS fills the rest.
    club_derby: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    manager_value_ratings: Mapped[list] = mapped_column(JSON, default=lambda: [45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95], nullable=False)
    manager_value_eur: Mapped[list] = mapped_column(JSON, default=lambda: [50000, 80000, 150000, 400000, 1000000, 3500000, 12000000, 35000000, 80000000, 160000000, 220000000], nullable=False)
    manager_division_budget: Mapped[list] = mapped_column(JSON, default=lambda: [120000000, 70000000, 40000000, 22000000, 12000000, 7000000, 4500000, 3000000, 2500000, 2000000], nullable=False)
    manager_division_income_pct: Mapped[list] = mapped_column(JSON, default=lambda: [300, 250, 200, 170, 140, 120, 110, 100, 100, 100], nullable=False)
    manager_division_wage_pct: Mapped[list] = mapped_column(JSON, default=lambda: [180, 160, 140, 125, 115, 105, 100, 100, 100, 100], nullable=False)
    manager_division_rating: Mapped[list] = mapped_column(JSON, default=lambda: [80, 77, 74, 71, 68, 65, 63, 61, 59, 57], nullable=False)
    manager_place_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [1000, 600, 300], nullable=False)
    manager_place_budget: Mapped[list] = mapped_column(JSON, default=lambda: [3000000, 2000000, 1000000], nullable=False)
    manager_slots: Mapped[list] = mapped_column(JSON, default=lambda: ["13:00", "17:00", "21:00"], nullable=False)
    manager_cosmetics: Mapped[list] = mapped_column(JSON, default=lambda: [{"code": "shape_shield", "kind": "shape", "name": "Щит", "value": "shield", "coins": 0, "stars": 0}, {"code": "shape_circle", "kind": "shape", "name": "Круг", "value": "circle", "coins": 0, "stars": 0}, {"code": "shape_hexagon", "kind": "shape", "name": "Шестигранник", "value": "hexagon", "coins": 5000, "stars": 49}, {"code": "shape_crest", "kind": "shape", "name": "Герб", "value": "crest", "coins": 6000, "stars": 59}, {"code": "shape_crown", "kind": "shape", "name": "Корона", "value": "crown", "coins": 8000, "stars": 79}, {"code": "shape_diamond", "kind": "shape", "name": "Ромб", "value": "diamond", "coins": 0, "stars": 99}, {"code": "shape_star", "kind": "shape", "name": "Звезда", "value": "star", "coins": 0, "stars": 129}, {"code": "shape_castle", "kind": "shape", "name": "Замок", "value": "castle", "coins": 0, "stars": 149}, {"code": "kit_plain", "kind": "kit", "name": "Однотонная", "value": "plain", "coins": 0, "stars": 0}, {"code": "kit_stripes", "kind": "kit", "name": "Полосы", "value": "stripes", "coins": 3000, "stars": 29}, {"code": "kit_hoops", "kind": "kit", "name": "Обручи", "value": "hoops", "coins": 3000, "stars": 29}, {"code": "kit_pinstripes", "kind": "kit", "name": "Тонкая полоса", "value": "pinstripes", "coins": 4000, "stars": 39}, {"code": "kit_halves", "kind": "kit", "name": "Половинки", "value": "halves", "coins": 5000, "stars": 49}, {"code": "kit_quarters", "kind": "kit", "name": "Четверти", "value": "quarters", "coins": 6000, "stars": 59}, {"code": "kit_sash", "kind": "kit", "name": "Диагональ", "value": "sash", "coins": 0, "stars": 69}, {"code": "kit_chevron", "kind": "kit", "name": "Шеврон", "value": "chevron", "coins": 0, "stars": 79}, {"code": "kit_checks", "kind": "kit", "name": "Клетка", "value": "checks", "coins": 0, "stars": 89}, {"code": "kit_gradient", "kind": "kit", "name": "Градиент", "value": "gradient", "coins": 0, "stars": 99}, {"code": "kit_sleeves", "kind": "kit", "name": "Цветные рукава", "value": "sleeves", "coins": 4000, "stars": 39}, {"code": "kit_band", "kind": "kit", "name": "Пояс", "value": "band", "coins": 4000, "stars": 39}, {"code": "kit_yoke", "kind": "kit", "name": "Кокетка", "value": "yoke", "coins": 5000, "stars": 49}, {"code": "frame_classic", "kind": "frame", "name": "Классика", "value": "classic", "coins": 0, "stars": 0}, {"code": "frame_retro", "kind": "frame", "name": "Ретро", "value": "retro", "coins": 8000, "stars": 69}, {"code": "frame_ruby", "kind": "frame", "name": "Рубин", "value": "ruby", "coins": 0, "stars": 89}, {"code": "frame_ice", "kind": "frame", "name": "Лёд", "value": "ice", "coins": 0, "stars": 89}, {"code": "frame_neon", "kind": "frame", "name": "Неон", "value": "neon", "coins": 0, "stars": 99}, {"code": "frame_fire", "kind": "frame", "name": "Огонь", "value": "fire", "coins": 0, "stars": 119}, {"code": "frame_galaxy", "kind": "frame", "name": "Галактика", "value": "galaxy", "coins": 0, "stars": 149}, {"code": "frame_gold", "kind": "frame", "name": "Золото", "value": "gold", "coins": 0, "stars": 199}, {"code": "theme_night", "kind": "theme", "name": "Ночь", "value": "night", "coins": 0, "stars": 0}, {"code": "theme_ocean", "kind": "theme", "name": "Океан", "value": "ocean", "coins": 6000, "stars": 49}, {"code": "theme_forest", "kind": "theme", "name": "Лес", "value": "forest", "coins": 6000, "stars": 49}, {"code": "theme_sunset", "kind": "theme", "name": "Закат", "value": "sunset", "coins": 0, "stars": 79}, {"code": "theme_royal", "kind": "theme", "name": "Королевский", "value": "royal", "coins": 0, "stars": 99}, {"code": "theme_gold", "kind": "theme", "name": "Золотой", "value": "gold", "coins": 0, "stars": 149}, {"code": "stadium_name", "kind": "stadium_name", "name": "Имя стадиона", "value": "", "coins": 0, "stars": 199}, {"code": "rim_none", "kind": "rim", "name": "Без обводки", "value": "none", "coins": 0, "stars": 0}, {"code": "rim_bronze", "kind": "rim", "name": "Бронза", "value": "bronze", "coins": 6000, "stars": 39}, {"code": "rim_silver", "kind": "rim", "name": "Серебро", "value": "silver", "coins": 0, "stars": 59}, {"code": "rim_gold", "kind": "rim", "name": "Золото", "value": "gold", "coins": 0, "stars": 99}, {"code": "rim_ruby", "kind": "rim", "name": "Рубин", "value": "ruby", "coins": 0, "stars": 99}, {"code": "rim_emerald", "kind": "rim", "name": "Изумруд", "value": "emerald", "coins": 0, "stars": 99}, {"code": "rim_neon", "kind": "rim", "name": "Неон", "value": "neon", "coins": 0, "stars": 129}, {"code": "rim_diamond", "kind": "rim", "name": "Бриллиант", "value": "diamond", "coins": 0, "stars": 149}, {"code": "rim_rainbow", "kind": "rim", "name": "Радуга", "value": "rainbow", "coins": 0, "stars": 199}, {"code": "fx_none", "kind": "fx", "name": "Без эффекта", "value": "none", "coins": 0, "stars": 0}, {"code": "fx_shine", "kind": "fx", "name": "Блеск", "value": "shine", "coins": 0, "stars": 99}, {"code": "fx_sparkle", "kind": "fx", "name": "Мерцание", "value": "sparkle", "coins": 0, "stars": 99}, {"code": "fx_flame", "kind": "fx", "name": "Пламя", "value": "flame", "coins": 0, "stars": 129}, {"code": "fx_aura", "kind": "fx", "name": "Аура", "value": "aura", "coins": 0, "stars": 129}, {"code": "fx_laurel", "kind": "fx", "name": "Лавровый венок", "value": "laurel", "coins": 0, "stars": 149}, {"code": "fx_rays", "kind": "fx", "name": "Сияние", "value": "rays", "coins": 0, "stars": 149}, {"code": "fx_orbit", "kind": "fx", "name": "Мяч на орбите", "value": "orbit", "coins": 0, "stars": 149}, {"code": "fx_lightning", "kind": "fx", "name": "Молнии", "value": "lightning", "coins": 0, "stars": 199}, {"code": "stands_classic", "kind": "stands", "name": "Классика", "value": "classic", "coins": 0, "stars": 0}, {"code": "stands_banners", "kind": "stands", "name": "Баннеры", "value": "banners", "coins": 8000, "stars": 59}, {"code": "stands_flares", "kind": "stands", "name": "Файеры", "value": "flares", "coins": 0, "stars": 99}, {"code": "stands_lights", "kind": "stands", "name": "Световое шоу", "value": "lights", "coins": 0, "stars": 119}, {"code": "stands_confetti", "kind": "stands", "name": "Конфетти", "value": "confetti", "coins": 0, "stars": 129}, {"code": "stands_tifo", "kind": "stands", "name": "Тифо", "value": "tifo", "coins": 0, "stars": 149}, {"code": "poster_classic", "kind": "poster", "name": "Классика", "value": "classic", "coins": 0, "stars": 0}, {"code": "poster_neon", "kind": "poster", "name": "Неон", "value": "neon", "coins": 0, "stars": 79}, {"code": "poster_gold", "kind": "poster", "name": "Золото", "value": "gold", "coins": 0, "stars": 99}, {"code": "symbol_none", "kind": "symbol", "name": "Без символа", "value": "none", "coins": 0, "stars": 0}, {"code": "symbol_img_star", "kind": "symbol", "name": "Звезда чемпиона", "value": "img_star", "coins": 0, "stars": 39}, {"code": "symbol_img_ball", "kind": "symbol", "name": "Мяч", "value": "img_ball", "coins": 2000, "stars": 0}, {"code": "symbol_img_crown", "kind": "symbol", "name": "Корона королей", "value": "img_crown", "coins": 0, "stars": 39}, {"code": "symbol_img_tower", "kind": "symbol", "name": "Башня", "value": "img_tower", "coins": 2000, "stars": 0}, {"code": "symbol_img_mountain", "kind": "symbol", "name": "Горы", "value": "img_mountain", "coins": 0, "stars": 39}, {"code": "symbol_img_wave", "kind": "symbol", "name": "Волна", "value": "img_wave", "coins": 0, "stars": 39}, {"code": "symbol_img_compass", "kind": "symbol", "name": "Компас", "value": "img_compass", "coins": 2000, "stars": 0}, {"code": "symbol_img_horseshoe", "kind": "symbol", "name": "Подкова", "value": "img_horseshoe", "coins": 0, "stars": 39}, {"code": "symbol_img_anchor", "kind": "symbol", "name": "Якорь", "value": "img_anchor", "coins": 0, "stars": 39}, {"code": "symbol_img_lightning", "kind": "symbol", "name": "Молния", "value": "img_lightning", "coins": 2000, "stars": 0}, {"code": "symbol_img_flame", "kind": "symbol", "name": "Пламя", "value": "img_flame", "coins": 0, "stars": 39}, {"code": "symbol_img_oak", "kind": "symbol", "name": "Дуб", "value": "img_oak", "coins": 0, "stars": 39}, {"code": "symbol_img_trident", "kind": "symbol", "name": "Трезубец", "value": "img_trident", "coins": 0, "stars": 49}, {"code": "symbol_img_rose", "kind": "symbol", "name": "Роза", "value": "img_rose", "coins": 0, "stars": 49}, {"code": "symbol_img_rocket", "kind": "symbol", "name": "Взлёт", "value": "img_rocket", "coins": 0, "stars": 49}, {"code": "symbol_img_crossed_swords", "kind": "symbol", "name": "Дуэль", "value": "img_crossed_swords", "coins": 0, "stars": 49}, {"code": "symbol_img_eagle", "kind": "symbol", "name": "Орёл", "value": "img_eagle", "coins": 0, "stars": 49}, {"code": "symbol_img_bear", "kind": "symbol", "name": "Медведь", "value": "img_bear", "coins": 0, "stars": 49}, {"code": "symbol_img_bull", "kind": "symbol", "name": "Бык", "value": "img_bull", "coins": 0, "stars": 49}, {"code": "symbol_img_fox", "kind": "symbol", "name": "Лис", "value": "img_fox", "coins": 0, "stars": 49}, {"code": "symbol_img_horse", "kind": "symbol", "name": "Конь", "value": "img_horse", "coins": 0, "stars": 49}, {"code": "symbol_img_owl", "kind": "symbol", "name": "Сова", "value": "img_owl", "coins": 0, "stars": 49}, {"code": "symbol_img_ram", "kind": "symbol", "name": "Овен", "value": "img_ram", "coins": 0, "stars": 49}, {"code": "symbol_img_stag", "kind": "symbol", "name": "Олень", "value": "img_stag", "coins": 0, "stars": 49}, {"code": "symbol_img_hawk", "kind": "symbol", "name": "Ястреб", "value": "img_hawk", "coins": 0, "stars": 49}, {"code": "symbol_img_knight_helmet", "kind": "symbol", "name": "Рыцарский шлем", "value": "img_knight_helmet", "coins": 0, "stars": 59}, {"code": "symbol_img_bison", "kind": "symbol", "name": "Бизон", "value": "img_bison", "coins": 0, "stars": 59}, {"code": "symbol_img_boar", "kind": "symbol", "name": "Кабан", "value": "img_boar", "coins": 0, "stars": 59}, {"code": "symbol_img_bat", "kind": "symbol", "name": "Летучая мышь", "value": "img_bat", "coins": 0, "stars": 59}, {"code": "symbol_img_wolf", "kind": "symbol", "name": "Волк", "value": "img_wolf", "coins": 0, "stars": 59}, {"code": "symbol_img_raven", "kind": "symbol", "name": "Ворон", "value": "img_raven", "coins": 0, "stars": 59}, {"code": "symbol_img_cobra", "kind": "symbol", "name": "Кобра", "value": "img_cobra", "coins": 0, "stars": 59}, {"code": "symbol_img_panther", "kind": "symbol", "name": "Пантера", "value": "img_panther", "coins": 0, "stars": 59}, {"code": "symbol_img_rhino", "kind": "symbol", "name": "Носорог", "value": "img_rhino", "coins": 0, "stars": 59}, {"code": "symbol_img_shark", "kind": "symbol", "name": "Акула", "value": "img_shark", "coins": 0, "stars": 59}, {"code": "symbol_img_scorpion", "kind": "symbol", "name": "Скорпион", "value": "img_scorpion", "coins": 0, "stars": 79}, {"code": "symbol_img_crocodile", "kind": "symbol", "name": "Крокодил", "value": "img_crocodile", "coins": 0, "stars": 79}, {"code": "symbol_img_tiger", "kind": "symbol", "name": "Тигр", "value": "img_tiger", "coins": 0, "stars": 79}, {"code": "symbol_img_lion", "kind": "symbol", "name": "Лев", "value": "img_lion", "coins": 0, "stars": 79}, {"code": "symbol_img_winged_ball", "kind": "symbol", "name": "Мяч с крыльями", "value": "img_winged_ball", "coins": 0, "stars": 99}, {"code": "symbol_img_griffin", "kind": "symbol", "name": "Грифон", "value": "img_griffin", "coins": 0, "stars": 129}, {"code": "symbol_img_pegasus", "kind": "symbol", "name": "Пегас", "value": "img_pegasus", "coins": 0, "stars": 129}, {"code": "symbol_img_dragon", "kind": "symbol", "name": "Дракон", "value": "img_dragon", "coins": 0, "stars": 129}, {"code": "symbol_img_phoenix", "kind": "symbol", "name": "Феникс", "value": "img_phoenix", "coins": 0, "stars": 149}, {"code": "symbol_img_cerberus", "kind": "symbol", "name": "Цербер", "value": "img_cerberus", "coins": 0, "stars": 149}, {"code": "symbol_img_kraken", "kind": "symbol", "name": "Кракен", "value": "img_kraken", "coins": 0, "stars": 149}, {"code": "symbol_img_devil", "kind": "symbol", "name": "Дьявол", "value": "img_devil", "coins": 0, "stars": 66}, {"code": "symbol_img_devil_trident", "kind": "symbol", "name": "Дьявол с трезубцем", "value": "img_devil_trident", "coins": 0, "stars": 166}, {"code": "symbol_img_victor_v", "kind": "symbol", "name": "Знак Victor", "value": "img_victor_v", "coins": 0, "stars": 999}, {"code": "symbol_img_jack_o_lantern", "kind": "symbol", "name": "Тыква-фонарь", "value": "img_jack_o_lantern", "coins": 0, "stars": 49}, {"code": "symbol_img_hw_bat", "kind": "symbol", "name": "Ночная мышь", "value": "img_hw_bat", "coins": 0, "stars": 49}, {"code": "symbol_img_witch_hat", "kind": "symbol", "name": "Шляпа ведьмы", "value": "img_witch_hat", "coins": 0, "stars": 49}, {"code": "symbol_img_ghost_keeper", "kind": "symbol", "name": "Призрак-вратарь", "value": "img_ghost_keeper", "coins": 0, "stars": 79}, {"code": "symbol_img_skull_ball", "kind": "symbol", "name": "Череп-мяч", "value": "img_skull_ball", "coins": 0, "stars": 99}, {"code": "symbol_img_reaper", "kind": "symbol", "name": "Жнец", "value": "img_reaper", "coins": 0, "stars": 149}, {"code": "paint_brand", "kind": "paint", "name": "Градиент Victor", "value": "brand", "coins": 0, "stars": 99}, {"code": "paint_lemon", "kind": "paint", "name": "Лимонный", "value": "lemon", "coins": 0, "stars": 9}, {"code": "finish_none", "kind": "finish", "name": "Матовый", "value": "none", "coins": 0, "stars": 0}, {"code": "finish_metal", "kind": "finish", "name": "Металл", "value": "metal", "coins": 0, "stars": 99}, {"code": "fx_frost", "kind": "fx", "name": "Иней", "value": "frost", "coins": 0, "stars": 129}, {"code": "fx_embers", "kind": "fx", "name": "Угли", "value": "embers", "coins": 0, "stars": 129}, {"code": "fx_pulse", "kind": "fx", "name": "Волна силы", "value": "pulse", "coins": 0, "stars": 149}, {"code": "fx_halo", "kind": "fx", "name": "Нимб", "value": "halo", "coins": 0, "stars": 149}, {"code": "fx_champion", "kind": "fx", "name": "Звёзды чемпиона", "value": "champion", "coins": 0, "stars": 199}], nullable=False)
    manager_merch: Mapped[list] = mapped_column(JSON, default=lambda: [{"code": "scarf", "name": "Шарф", "emoji": "🧣", "coins": 500, "eur": 300000}, {"code": "cap", "name": "Кепка", "emoji": "🧢", "coins": 800, "eur": 500000}, {"code": "shirt", "name": "Футболка", "emoji": "👕", "coins": 1500, "eur": 900000}, {"code": "ball", "name": "Мяч с автографами", "emoji": "⚽", "coins": 2500, "eur": 1500000}, {"code": "flag", "name": "Флаг на трибуну", "emoji": "🚩", "coins": 4000, "eur": 2500000}, {"code": "season_ticket", "name": "Абонемент", "emoji": "🎟️", "coins": 8000, "eur": 5000000}], nullable=False)
    # 10-division pyramid, weekly seasons, the market of «Мои игроки» and footballers.
    free_pack_pack_slug: Mapped[str] = mapped_column(String, default="basic", nullable=False)

    # "вкарта" command in group chats — reuses free_pack_pack_slug's pack but
    # on its own cooldown.
    chat_pack_interval_hours: Mapped[int] = mapped_column(Integer, default=4, nullable=False)

    # Referrals (services/referral_service.py): a friend counts once he has
    # been active on referral_active_days days; milestones by friends count.
    referral_referred_reward: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    referral_referrer_reward: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    referral_active_days: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    referral_milestones: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    # Keepsakes for N days in a row in the game (streak_reward_service).
    streak_rewards: Mapped[list] = mapped_column(JSON, nullable=False, default=list)

    tactico_challenge_expiry_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    tactico_round_timeout_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    tactico_phase_bonus_pct: Mapped[float] = mapped_column(Numeric(4, 2), default=0.20, nullable=False)
    tactico_reward_win: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    tactico_reward_draw: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    tactico_reward_loss: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    tactico_bot_optimal_pick_chance_easy: Mapped[float] = mapped_column(Numeric(4, 2), default=0.40, nullable=False)
    tactico_bot_optimal_pick_chance_medium: Mapped[float] = mapped_column(Numeric(4, 2), default=0.65, nullable=False)
    tactico_bot_optimal_pick_chance_hard: Mapped[float] = mapped_column(Numeric(4, 2), default=0.90, nullable=False)
    tactico_max_legendary_cards: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    tactico_max_epic_cards: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    tactico_max_diamond_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    # Футбольное Стратего (see stratego_engine.py for the rules these drive).
    # board_size / move_limit / piece counts are snapshotted into each
    # match's server_state at creation, so edits never break a live match.
    # 8×8+ boards also get two 2×2 lakes in the middle (stratego_engine.default_lakes).
    stratego_board_size: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    stratego_wall_count: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    stratego_tackler_count: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    stratego_speedster_count: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    stratego_regular_count: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    # Total plies (both sides' moves together); reaching it ends the match on
    # remaining strength (sum of power of surviving mobile pieces).
    stratego_move_limit: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # Squad composition rules over the card pieces (see stratego_service.rarity_violations).
    stratego_max_legendary_cards: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    stratego_max_diamond_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    stratego_min_rare_cards: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    stratego_min_common_cards: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Highest card rarity allowed on the special-ability roles — a legendary
    # wall-breaker / star-killer / long-range scout makes those abilities
    # trivial. common/rare/epic/legendary/diamond.
    stratego_tackler_max_rarity: Mapped[str] = mapped_column(String(16), default="epic", nullable=False)
    stratego_provocateur_max_rarity: Mapped[str] = mapped_column(String(16), default="epic", nullable=False)
    stratego_speedster_max_rarity: Mapped[str] = mapped_column(String(16), default="epic", nullable=False)
    # Easy bot pays this % of the normal rewards (and a win is capped at +1 rating).
    stratego_bot_easy_reward_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    # Matchmaking ("online") matches are played live: seconds per move.
    stratego_live_move_seconds: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    # Card skill level × this = power bonus in a fight (attacking skills when
    # the piece attacks, defending skills when it is attacked).
    stratego_skill_bonus_per_level: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # «Задача дня» reward, paid once per local day.
    stratego_puzzle_reward: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # XP for «Мой игрок» per finished match it was fielded in (daily XP cap applies).
    stratego_my_player_xp: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    stratego_challenge_expiry_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    stratego_move_timeout_hours: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    # Consecutive timed-out moves auto-played for one side before that side
    # forfeits — keeps an absent player from being carried by the autopilot.
    stratego_max_auto_moves: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    stratego_reward_win: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    stratego_reward_draw: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    stratego_reward_loss: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    stratego_daily_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)

    # «Футбольный магнат» (rules in magnate_engine.py). Money here is the
    # in-match budget, not coins. Everything below except the rewards/limits
    # is snapshotted into a match at its start.
    magnate_start_money: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    magnate_pass_start_bonus: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    magnate_jail_fine: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Failed doubles attempts before the fine is forced and the player moves.
    magnate_max_jail_turns: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    magnate_fine_amount: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # % of a building's cost the bank pays back when it is sold to cover a debt.
    magnate_building_sell_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # Rounds (every player moves once) and wall-clock minutes; whichever ends
    # first decides the winner by capital (cash + property + buildings).
    magnate_max_rounds: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    magnate_time_limit_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # Per decision; on timeout the autopilot plays the turn, and after this
    # many timed-out turns in a row a bot takes the seat for good.
    magnate_turn_seconds: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    magnate_max_missed_turns: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Public lobby: empty seats are filled with bots after this wait.
    magnate_lobby_wait_seconds: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    # Private room: starts with bots in the empty seats after this many
    # minutes if a friend joined, otherwise it is cancelled.
    magnate_room_wait_minutes: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Bot policy: buys when it keeps at least this much cash, builds likewise.
    magnate_bot_buy_reserve: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    magnate_bot_build_reserve: Mapped[int] = mapped_column(Integer, default=250, nullable=False)
    # Coins by final place (index 0 = 1st), within magnate_daily_limit
    # rewarded matches per day; the vs-bots mode pays magnate_bot_reward_pct %.
    magnate_place_rewards: Mapped[list] = mapped_column(JSON, default=lambda: [150, 75, 35, 10], nullable=False)
    magnate_bot_reward_pct: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    magnate_daily_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Rent for owning 1..4 stadiums.
    magnate_stadium_rents: Mapped[list] = mapped_column(JSON, default=lambda: [25, 50, 100, 200], nullable=False)
    # NULL = magnate_engine.DEFAULT_BOARD / DEFAULT_CARDS.
    magnate_board: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    magnate_cards: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)

    match_max_diamond_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    # Soft ceiling on diamond card leveling (feed_cards never lets a card's
    # rating cross this via NEW feeding) — separate from the absolute 99
    # technical ceiling every card is clamped to. Disabling it just lifts
    # the soft ceiling back to 99; it never downgrades a card that already
    # sits above the configured cap (e.g. from before this setting existed).
    diamond_rating_cap: Mapped[int] = mapped_column(Integer, default=95, nullable=False)
    diamond_rating_cap_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Set by an admin right before deploying an update (see routers/maintenance.py);
    # the Mini App shows a "may be flaky for a few minutes" banner while now() < this.
    maintenance_banner_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    # Timestamp of the last admin update broadcast (see routers/broadcasts.py). The
    # Mini App shows a dismissible "update available" banner whenever this is newer
    # than what the client last dismissed (tracked client-side, not here).
    last_update_broadcast_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    # Admin-authored text shown to every player as a dismissible banner throughout the
    # Mini App (see routers/announcement.py) — a pure in-app notice, unlike the Telegram
    # push broadcasts.py sends. NULL means no banner. announcement_updated_at is stamped
    # whenever the text changes so the client re-shows it even if a player already
    # dismissed a previous announcement (dismissal itself is tracked client-side, not here).
    announcement_text: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    announcement_updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    wheel_free_spins_per_day: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    wheel_spin_cost_coins: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    wheel_spin_cost_stars: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    wheel_duplicate_badge_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)

    # «21: Добавленное время» (blackjack_service.py). Rewards themselves are
    # the golden/jackpot WheelPrize pools (admin «Колесо фортуны» page).
    # blackjack_paid_daily_limit = 0 turns paid entries off (free-only).
    blackjack_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    blackjack_free_per_day: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    blackjack_stars_cost: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    blackjack_paid_daily_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    blackjack_consolation_coins: Mapped[int] = mapped_column(Integer, default=25, nullable=False)

    # «Табло удачи» (lucky_board_service.py): a three-window football
    # scoreboard. Fixed price per spin, no stakes. lucky_board_outcomes is the
    # weight + prize table (shape: LUCKY_BOARD_DEFAULT_OUTCOMES) — the server
    # rolls on it and the game shows the same odds. Paid-spin prizes are
    # account-bound only (skill tokens, shards, cosmetics, a badge — never
    # coins or cards); admin validation enforces it.
    lucky_board_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    lucky_board_free_per_day: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    lucky_board_stars_cost: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    lucky_board_paid_daily_limit: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    lucky_board_hourly_limit: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0 = no hourly cap
    lucky_board_shards_per_token: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    lucky_board_outcomes: Mapped[list] = mapped_column(
        JSON, default=lambda: [dict(o) for o in LUCKY_BOARD_DEFAULT_OUTCOMES], nullable=False,
    )
    # Exclusive cosmetics / a badge a paid «Бутса» can give (one not yet
    # owned, at random); none left → that outcome's fallback shards.
    lucky_board_cosmetic_ids: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    lucky_board_badge_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # «Мордобой» (mordoboi_service.py): boxing on one card. Off by default.
    mordoboi_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    mordoboi_rounds: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    mordoboi_exchanges_per_round: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    mordoboi_base_hp: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    mordoboi_reward_win: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    mordoboi_reward_draw: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    mordoboi_reward_loss: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    mordoboi_reward_ko_bonus: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    mordoboi_daily_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    mordoboi_bot_easy_reward_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    mordoboi_challenge_expiry_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    mordoboi_move_timeout_hours: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    mordoboi_live_move_seconds: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    mordoboi_max_auto_moves: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # «Контратака» (kontra_service.py): arena + weekly boss. Off by default.
    kontra_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    kontra_arena_reward_win: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    kontra_arena_reward_loss: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    kontra_daily_limit: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    kontra_rating_win: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    kontra_rating_loss: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    kontra_arena_max_rounds: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    kontra_boss_daily_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    kontra_boss_max_rounds: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    kontra_boss_week_hp: Mapped[int] = mapped_column(BigInteger, default=50_000_000, nullable=False)
    # Damage of one boss attempt -> coins: [[min damage, coins], …] ascending.
    kontra_boss_reward_tiers: Mapped[list] = mapped_column(
        JSON, default=lambda: [[0, 20], [20000, 50], [60000, 100], [150000, 200], [400000, 400]], nullable=False,
    )
    # Weekly arena leagues: [[peak rating of the week, coins], ...] — the
    # names (Бронза … Легенда) go by index (kontra_service.LEAGUE_NAMES).
    kontra_leagues: Mapped[list] = mapped_column(
        JSON, default=lambda: [[0, 0], [1060, 150], [1140, 300], [1240, 600], [1360, 1000]], nullable=False,
    )
    # Squad tactics: % more damage against the tactic yours counters.
    kontra_tactic_edge_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    kontra_gear_drop_boss_pct: Mapped[int] = mapped_column(Integer, default=35, nullable=False)
    kontra_gear_drop_arena_pct: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    kontra_chest_coins: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    kontra_chest_stars: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    # «Мяч и Магия» (magic_service.py): adventure map + stack battles vs a bot hero. Off by default.
    magic_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    magic_reward_win: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    magic_reward_loss: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # Free runs a day (each is rewarded); more are bought: the day's first extra for coins, the rest for Stars.
    # Runs: every mode has its own day — free runs, then one for coins, then some for Stars.
    # A bought run counts for that mode and that day only. Prices ≈ 80% of a mode's average
    # pay (coins) and 1 ⭐ = 100 coins, rounded up (Stars), so a run is bought for
    # the progress, never as a coin farm. «Быстрая схватка»:
    magic_daily_limit: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    magic_extra_run_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    magic_extra_run_stars: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    magic_extra_runs_daily_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)  # for Stars
    # «Хардкор» and «Приключение»: the same four numbers.
    magic_hardcore_daily_limit: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    magic_hardcore_run_coins: Mapped[int] = mapped_column(Integer, default=350, nullable=False)
    magic_hardcore_run_stars: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    magic_hardcore_star_runs: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    magic_adventure_daily_limit: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    magic_adventure_run_coins: Mapped[int] = mapped_column(Integer, default=450, nullable=False)
    magic_adventure_run_stars: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    magic_adventure_star_runs: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Магический пак»: 5 creature cards of the chosen faction (0 = not sold that way).
    magic_creature_pack_coins: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    magic_creature_pack_stars: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    magic_wounded_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    magic_heal_essence_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    magic_heal_stars: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    magic_essence_pack: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    magic_essence_leadership: Mapped[int] = mapped_column(Integer, default=450, nullable=False)
    magic_essence_leadership_max: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    magic_essence_mana: Mapped[int] = mapped_column(Integer, default=360, nullable=False)
    magic_essence_mana_max: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    magic_essence_per_star: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    magic_essence_per_100_coins: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Progress pace (docs/magic-army.md): run XP %, captain duplicates, how much rivals follow it.
    magic_progress_xp_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    magic_captain_dup_xp: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    magic_captain_dup_daily: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    magic_progress_scaling_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    magic_challenge_level_cap: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # «Второй шанс»: replay a lost final once, for coins or Stars, so many times a day.
    magic_retry_coins: Mapped[int] = mapped_column(Integer, default=250, nullable=False)
    magic_retry_stars: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    magic_retries_daily_limit: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # The run's gold becomes coins at the end (% of the gold, rewarded runs only).
    magic_gold_coins_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # Reward % by difficulty (normal = 100).
    magic_easy_reward_pct: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    magic_hard_reward_pct: Mapped[int] = mapped_column(Integer, default=160, nullable=False)
    # A pack for a rewarded win: chance by difficulty; no pack id = no packs.
    magic_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    magic_pack_chance_normal_pct: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    magic_pack_chance_hard_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    magic_rating_win: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    magic_rating_loss: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    magic_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    magic_moves_per_day: Mapped[int] = mapped_column(Integer, default=9, nullable=False)
    magic_stack_cap: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # «🎃 Ночь тыкв» (services/halloween_service.py): one switch, the dates and
    # every number of the event (pumpkin drops, shop, doors, boss) in
    # halloween_settings — halloween_service.DEFAULT_SETTINGS fills missing keys.
    halloween_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    halloween_starts_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    halloween_ends_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    halloween_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «⚔️ Битва фанатов» (services/fan_battle_service.py): the same shape —
    # one switch, the dates and every number (points, daily battles, final,
    # milestones, sides, boss) in fan_battle_settings.
    fan_battle_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fan_battle_starts_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    fan_battle_ends_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    fan_battle_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «💯 Нам 100 дней!» (services/anniversary_service.py): the same shape —
    # calendar gifts, the community goal «Сотня», the recap gift, the ids.
    anniversary_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    anniversary_starts_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    anniversary_ends_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    anniversary_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «❄️ Зимняя сказка» (services/winter_service.py): the same shape —
    # snowflake drops, the 31-door calendar, the shop, the boss, the ids.
    winter_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    winter_starts_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    winter_ends_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    winter_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # Loyalty keepsakes (services/loyalty_service.py): «Старожил», «Основатель»,
    # the «Центурион» card and «Страховка серии» — over loyalty_service.DEFAULTS.
    loyalty_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    # «Топ недели» (weekly_top_service.py): every Monday the top places of
    # each ranking get the reward of their place. weekly_top_rewards is one
    # reward bundle per place ({coins, pack_id, card_rarity, badge_id,
    # cosmetic_id}, place 1 first); weekly_top_metrics lists the rankings
    # that pay (empty = all of them).
    weekly_top_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    weekly_top_size: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    weekly_top_rewards: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    weekly_top_metrics: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    # «Легенда ринга»: the daily boss's rating and its once-a-day win reward.
    mordoboi_legend_rating: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    mordoboi_legend_reward: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    # «Клубный ринг»: war points for a «Мордобой» win over a member of the
    # club you're at war with, capped per member per war.
    club_ring_win_points: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    club_ring_member_cap: Mapped[int] = mapped_column(Integer, default=300, nullable=False)

    bingo_reward_coins: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    bingo_reward_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # The player's own 3×3 card (bingo_service): coins for each closed row,
    # on top for all three rows (+ a pack, the legendary coin pack by
    # migration 0319), and the pool of cells
    # [{"metric", "label", "min", "max"}] — empty = bingo_service.DEFAULT_POOL.
    # The community reward above goes only to players with a closed line.
    bingo_line_coins: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    bingo_full_coins: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    bingo_full_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    bingo_pool: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    ptour_match_reward_win: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    ptour_match_reward_draw: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    ptour_match_reward_loss: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    # Tactics (Card Arena's, manager_tactics): the edge of the style that
    # beats the opponent's, % to every player, and the formation tilt, %.
    ptour_style_edge_pct: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    ptour_formation_effect_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # Index 0 = 1st place ... index 15 = 16th place.
    ptour_place_rewards: Mapped[list] = mapped_column(
        JSON, default=lambda: [3000, 2000, 1500, 1000, 750, 500, 400, 300, 250, 200, 150, 100, 75, 50, 25, 0], nullable=False,
    )
    ptour_stars_by_place: Mapped[list] = mapped_column(
        JSON, default=lambda: [5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, -1, -2, -3, -4, -5], nullable=False,
    )

    # --- Card skills (services/card_skill_service.py, card_skill_effects.py) ---
    # Global switch: off = no assign/upgrade/replace, and NEW matches snapshot
    # no skill effects. Owned skills and tokens are untouched either way;
    # matches already started keep the rules frozen in their own state.
    card_skills_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Additive percentage points a skill adds to its one specific event.
    card_skill_level_1_bonus_pp: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    card_skill_level_2_bonus_pp: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    card_skill_level_3_bonus_pp: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    # Ceiling on the SUMMED same-direction skill bonus applied to one roll.
    card_skill_event_bonus_cap_pp: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    # Bounds a skill-adjusted probability is kept within (percent). Applied only
    # when a skill actually moved the roll, and never pulls a base probability
    # that already sits outside them back inside — so existing coach/stadium/
    # rating curves are never clipped by this.
    card_skill_probability_floor_pct: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    card_skill_probability_ceiling_pct: Mapped[int] = mapped_column(Integer, default=95, nullable=False)
    card_skill_assign_token_cost: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    card_skill_assign_coin_cost: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    card_skill_upgrade_2_token_cost: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    card_skill_upgrade_2_coin_cost: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    card_skill_upgrade_3_token_cost: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    card_skill_upgrade_3_coin_cost: Mapped[int] = mapped_column(Integer, default=1200, nullable=False)
    card_skill_replace_token_cost: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    card_skill_replace_coin_cost: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # Player-tournament place rewards in skill tokens: index 0 = 1st place;
    # each entry is null or {"skill_code": str, "quantity": int}. Empty = none.
    ptour_place_skill_tokens: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    # --- «Химия карточек» (services/chemistry_service.py) ---
    # Off = every mode keeps the old flat club/country bonus byte-for-byte.
    # On = Card Arena lineups, player-tournament squads and club squads use neighbour
    # links instead (FUT Draft always keeps its own formula). Only NEW
    # matches/rounds read it: an Arena match freezes its strengths at start,
    # player and club tournaments freeze the rules at their own start.
    chemistry_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Link value between two adjacent slots: same club AND country / one of them.
    chemistry_link_strong: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    chemistry_link_medium: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # A player's link sum reaching each threshold = +1 chemistry point.
    chemistry_threshold_1: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    chemistry_threshold_2: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    chemistry_threshold_3: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    chemistry_player_max: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Minimum chemistry of an on-position player («пол для новичков»).
    chemistry_player_floor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Match-rating points per chemistry point (the card's shown rating is untouched).
    chemistry_rating_per_point: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Extra match-rating penalty off the slot's ideal position (on top of the
    # existing 0.9/0.75 position fit, so 0 = no double penalty by default).
    chemistry_off_position_penalty: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Extra chemistry points (capped at chemistry_player_max) for an
    # on-position player whose country = the coach's (Coach.country) and
    # whose club = the stadium's (Stadium.club; home matches only).
    chemistry_coach_country_points: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    chemistry_stadium_club_points: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    # --- «Редкие версии» (services/card_finish_service.py) ---
    # Chance, per mille, that a card from a pack comes out as a special
    # print: gold frame, a signature on the photo, the night edition.
    finish_gold_per_mille: Mapped[int] = mapped_column(Integer, default=20, server_default="20", nullable=False)
    finish_autograph_per_mille: Mapped[int] = mapped_column(Integer, default=5, server_default="5", nullable=False)
    finish_night_per_mille: Mapped[int] = mapped_column(Integer, default=10, server_default="10", nullable=False)

    # --- «Звёзды карточек» (services/card_star_service.py) ---
    # Off = no new duplicates can be fed and no new stars claimed; stars
    # already earned keep their rating bonus either way (like card skills).
    card_stars_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    card_stars_max: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Duplicates of the same player needed for star 1, 2, 3 — per rarity.
    # Diamond is never listed: diamond cards have their own upgrade.
    card_star_dupes_per_level: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {"common": [10, 15, 25], "rare": [10, 15, 25], "epic": [10, 15, 25], "legendary": [10, 15, 25]},
    )
    # Coins charged when star 1, 2, 3 is claimed — per rarity.
    card_star_coin_cost: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "common": [100, 200, 400], "rare": [300, 600, 1200], "epic": [1000, 2000, 4000],
            "legendary": [3000, 6000, 12000],
        },
    )
    card_star_rating_per_star: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Ceiling on the rating stars can add to one card (the card itself is
    # always kept at or below 99 on top of that).
    card_star_bonus_cap: Mapped[int] = mapped_column(Integer, default=6, nullable=False)

    # --- «Академия» (services/path_service.py, docs/path-cards.md) ---
    # Off = no new experience / purchases and talents give nothing in new
    # matches; levels already earned keep their rating bonus.
    path_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Shown name of the mechanic, its collection and its pack.
    path_title: Mapped[str] = mapped_column(String(64), default="Академия", nullable=False)
    # Experience to go from rating r to r+1: base + step * (r - start_rating).
    path_xp_base: Mapped[int] = mapped_column(Integer, default=75, nullable=False)
    path_xp_step: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    path_start_rating: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    path_rating_per_level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Experience per match that earns it (same in every mode).
    path_xp_match: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    path_xp_win: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    path_xp_draw: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    path_xp_goal: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    path_xp_assist: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Per card per local day: free Card Arena attempts, and matches of the
    # career / player tournament that count (they never use Arena attempts).
    path_daily_free_arena: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    path_daily_career: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    path_daily_ptour: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Price of the 1st, 2nd, … extra Arena attempt bought for a card today;
    # the list length is the daily purchase limit per card.
    path_coin_attempt_prices: Mapped[list] = mapped_column(
        JSON, nullable=False, default=lambda: [300, 400, 500, 600, 700],
    )
    path_stars_attempt_prices: Mapped[list] = mapped_column(
        JSON, nullable=False, default=lambda: [3, 4, 5, 6, 7],
    )
    # Talents: ceiling on what all talents together add to one card in one
    # match (the match rating itself always stays <= 99).
    path_talent_cap: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    # Squad limits for path cards, separate from the diamond limits (a path
    # card does not take a diamond slot).
    match_max_path_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    tactico_max_path_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    stratego_max_path_cards: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # «Академия» prestige (services/path_prestige_service.py): duplicates of
    # the same player raise THIS copy's prestige tier — status, never rating.
    # Lists are per tier (their length = number of tiers).
    path_prestige_dupes: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: [1, 2, 3, 5])
    path_prestige_coins: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: [0, 0, 0, 0])
    path_prestige_names: Mapped[list] = mapped_column(
        JSON, nullable=False, default=lambda: ["Бронза", "Серебро", "Золото", "Икона"],
    )
    # One-off reward per tier reached: coins, bought Arena attempts, skill tokens.
    path_prestige_rewards: Mapped[list] = mapped_column(
        JSON, nullable=False,
        default=lambda: [
            {"coins": 300, "attempts": 1, "skill_tokens": 0}, {"coins": 600, "attempts": 2, "skill_tokens": 0},
            {"coins": 1000, "attempts": 3, "skill_tokens": 1}, {"coins": 2000, "attempts": 5, "skill_tokens": 2},
        ],
    )
    # Soft bonuses per tier: experience %, capped; free Arena attempts a day;
    # quick-sell price %.
    path_prestige_xp_pct: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    path_prestige_xp_cap_pct: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    path_prestige_free_attempts: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    path_prestige_sell_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    # One duplicate of the SAME player = this many spare copies of other
    # «Академия» players (prestige material exchange rate).
    path_prestige_other_ratio: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # «Академия» building (services/academy_service.py): per wing — coin cost,
    # build time in hours and the effect value at each level (list index =
    # level - 1). Effects: scout — +percentage points to the «Академия» card
    # chance of a slot in the «Академия» pack; training — +% path experience;
    # dorm — +free Card Arena attempts a day per card; staff — −% of stage
    # task targets; hall — +profile showcase slots.
    academy_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    academy_buildings: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "scout": {"costs": [3000, 8000, 16000, 32000, 60000], "hours": [24, 48, 72, 120, 168], "effect": [1, 1, 2, 2, 3]},
            "training": {"costs": [3000, 8000, 16000, 32000, 60000], "hours": [24, 48, 72, 120, 168], "effect": [2, 4, 6, 8, 10]},
            "dorm": {"costs": [4000, 10000, 20000, 40000, 75000], "hours": [24, 48, 72, 120, 168], "effect": [1, 1, 1, 1, 2]},
            "staff": {"costs": [3500, 9000, 18000, 36000, 65000], "hours": [24, 48, 72, 120, 168], "effect": [3, 5, 7, 9, 12]},
            "hall": {"costs": [1500, 4000, 8000, 16000, 30000], "hours": [24, 48, 72, 120, 168], "effect": [1, 1, 2, 2, 3]},
        },
    )
    # --- Trade anti-farming (services/trade_service.py) ---
    # Coins in trades (either side) at all, and whether both sides must put
    # in at least one card (off = one-way card gifts allowed).
    trade_coins_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    trade_cards_both_sides: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Поиск обменов» (services/trade_finder_service.py): list sizes and how
    # recently a partner must have played to be suggested.
    trade_finder_max_wants: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    trade_finder_max_gives: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    trade_finder_active_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    # «У игрока появилась карточка из твоего «Ищу»»: at most one per wish per
    # this many hours (0 = notifications off).
    trade_finder_notify_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    # Giving anything in a trade (coins or cards, on either side) needs an
    # account at least this many days old that was active on at least this
    # many distinct days (user_daily_activity). 0 = no requirement.
    trade_send_min_account_age_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    trade_send_min_active_days: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Max coins one player may receive through trades per local day (0 = no cap).
    trade_daily_coins_receive_cap: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    # Percent of the coin part of a trade burned on accept, paid by the
    # side that receives the coins (rounded up; 0 = no tax).
    trade_coin_tax_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Admin report «suspicious trade flows»: a giver counts as young if their
    # account was younger than this at trade time; a receiver is listed once
    # they took value from at least this many distinct young accounts.
    trade_suspicious_young_days: Mapped[int] = mapped_column(Integer, default=14, nullable=False)
    trade_suspicious_min_donors: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Stakes in open chat challenges (services/stake_guard_service.py): max
    # stake per side (0 = no stakes), staked matches the same pair may start
    # per day, and the daily cap on a player's net stake winnings (0 = off).
    stake_max_coins: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    stake_pair_daily_limit: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    stake_daily_profit_cap: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    # Anti-bot (services/anti_bot_service.py): after max_streak_hours of play
    # without a rest_hours break, games stop paying and rating until the
    # player rests rest_hours. ranked_daily_limit: matches a day per rating
    # mode that move points / rating (0 = no limit).
    anti_bot_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    anti_bot_max_streak_hours: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    anti_bot_rest_hours: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    ranked_daily_limit: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # «Ты здесь?» (services/presence_service.py): every N minutes of continuous
    # play; max wrong answers in a row before rewards pause for lock_minutes.
    presence_check_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Every Monday, right after «Топ недели» pays the closed week, the game
    # ratings start over (weekly_top_service.reset_ratings) — the top is
    # about this week, not about who has been grinding the longest.
    weekly_rating_reset_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # A win over a bot is worth this % of a normal win in every rating mode
    # (anti_bot_service.bot_win_delta; 33 → +1 instead of +3, Контратака +7
    # instead of +20) — full points only for beating people.
    bot_win_rating_pct: Mapped[int] = mapped_column(Integer, default=33, nullable=False)
    presence_check_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    presence_check_max_wrong: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    presence_check_lock_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    # Valuable cards (legendary, diamond, «Академия», limited —
    # card_value_service) may be given in a trade only by a «проверенный
    # аккаунт»: this old, active on this many days, and with at least this
    # many Stars spent in total — the bar that costs a farm per account
    # (age / activity a bot just waits out). 0 = no requirement.
    trade_verified_min_age_days: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    trade_verified_min_active_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    trade_verified_min_stars: Mapped[int] = mapped_column(Integer, default=49, nullable=False)
    # Equal-value rule: once the dearer side is worth at least
    # trade_value_check_min, the cheaper side must be worth at least
    # trade_min_value_ratio_pct % of it (0 = rule off).
    trade_min_value_ratio_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    trade_value_check_min: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    # Trades with the same partner counted for tasks / bingo per day (0 = all).
    trade_progress_pair_daily: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Card value table in coins (card_value_service.card_value): the floor of
    # what a card is worth — the trade equal-value rule and market minimums.
    card_values: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {
            "legendary": 6000, "legendary_top": 12000, "legendary_top_rating": 93,
            "limited_legendary": 30000, "limited_legendary_scarce": 60000, "limited_epic": 10000,
            "limited_rare": 5000, "limited_max_copies": 50, "limited_scarce_copies": 15,
            "diamond": 60000, "academy": [40000, 40000, 60000, 60000, 100000], "sell_multiplier": 2,
        },
    )
    # Shop sales boosters (migration 0183), 0 = off:
    # - pity_packs: a paid coin pack with a legendary chance that comes after
    #   this many such packs without a legendary turns one card legendary
    #   (User.pity_counter, pack_service.apply_pity);
    # - bulk10_discount_pct: discount on opening 10+ copies of a pack at once;
    # - first_coin_purchase_bonus_pct: extra coins on the player's first coin
    #   purchase for Stars (stars_payment_service).
    pity_packs: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    bulk10_discount_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    first_coin_purchase_bonus_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Stars to finish a construction now: per started remaining hour (min 1).
    academy_stars_per_hour: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Free scouting report (scout wing >= 1), per scout level: chance of an
    # «Академия» card, days between reports, coins when no card was found.
    academy_scout_report: Mapped[dict] = mapped_column(
        JSON, nullable=False,
        default=lambda: {"chance_pct": [10, 12, 14, 16, 20], "cooldown_days": [10, 9, 8, 8, 7],
                         "consolation_coins": [100, 150, 200, 250, 300]},
    )
    # «Клубная база» (services/club_base_service.py): per building — coin
    # cost, build hours and named effect lists (index = level - 1). One
    # construction queue for the whole base, the «Академия» wings included.
    # Effects (see club_base_service.BUILDINGS): hq.cap — max level of every
    # other base building; stadium.matchday — coins per home league match of
    # «Карьера тренера» (capacity is shown only); hotel/marketing — +% to that
    # matchday income; training — +% familiarity growth (career) and +% XP of
    # «Мой игрок» trainings; medical — −% injury chance, +fatigue recovery;
    # analytics — +% to the «Разбор соперника»/«Стандарты» training effect;
    # media — +% positive reputation; marketing/shop — coins a day (sponsors,
    # merchandise); shop.sell_pct — +% quick-sell price; accounting — −% to
    # every construction cost. club_base_caps clamps each summed effect.
    club_base_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    club_base_buildings: Mapped[dict] = mapped_column(
        JSON, nullable=False, default=lambda: {k: dict(v) for k, v in DEFAULT_CLUB_BASE_BUILDINGS.items()},
    )
    club_base_caps: Mapped[dict] = mapped_column(JSON, nullable=False, default=lambda: dict(DEFAULT_CLUB_BASE_CAPS))
    club_base_stars_per_hour: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Sponsors/merchandise accrue at most this many days of income unclaimed.
    club_base_income_max_days: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Admin art: {"background": path, "buildings": {code: path}} (static/
    # club_base/uploads); empty = the built-in drawn map.
    club_base_art: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    # Stadium cosmetics shop (club_base_service.COSMETIC_KINDS): items bought
    # for coins and/or Stars; see DEFAULT_CLUB_BASE_COSMETICS.
    club_base_cosmetics: Mapped[list] = mapped_column(
        JSON, nullable=False, default=lambda: [dict(i) for i in DEFAULT_CLUB_BASE_COSMETICS],
    )

    # «Город» (services/town_service.py): houses bought for coins in five
    # districts, each pays its district's rent a day. Every house the player
    # already owns makes the next one town_price_growth_pct dearer; unclaimed
    # rent stops growing after town_income_max_hours.
    town_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    town_districts: Mapped[dict] = mapped_column(
        JSON, nullable=False, default=lambda: {k: dict(v) for k, v in DEFAULT_TOWN_DISTRICTS.items()},
    )
    town_price_growth_pct: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    town_income_max_hours: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    # The town opens for town_unlock_coins coins (0 = open to everyone), a
    # new name costs town_rename_stars Telegram Stars (0 = not sold). The
    # «Отель» is bought once for town_hotel_price coins and pays
    # town_hotel_rent_per_100_cards a day for every 100 cards the player
    # holds right now (selling cards lowers it), counted up to
    # town_hotel_max_cards.
    town_unlock_coins: Mapped[int] = mapped_column(Integer, default=5000, nullable=False)
    town_rename_stars: Mapped[int] = mapped_column(Integer, default=99, nullable=False)
    town_hotel_price: Mapped[int] = mapped_column(Integer, default=8000, nullable=False)
    town_hotel_rent_per_100_cards: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    town_hotel_max_cards: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    # «Жители города» (town_service, admin «Жители»): resident cards from
    # their own packs. Every copy held pays town_resident_rent coins a day
    # into the town's rent; a spare copy sells for
    # town_resident_spare_coins[rarity]. Bonuses of residents (the
    # legendary ones) add up per kind, capped by town_resident_bonus_max_pct
    # (the % kinds) and town_resident_max_daily_coins (the coins kind).
    town_residents_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    town_resident_rent: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    town_resident_spare_coins: Mapped[dict] = mapped_column(
        JSON, default=lambda: dict(DEFAULT_TOWN_RESIDENT_SPARE_COINS), nullable=False,
    )
    town_resident_bonus_max_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    town_resident_max_daily_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # Mood of districts (town_service.MOOD_DEFAULTS overridden key by key).
    town_mood: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # Residents' quests and guests (town_social_service.SOCIAL_DEFAULTS overridden key by key).
    town_social: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # «Моя вилла» (town_villa_service.VILLA_DEFAULTS overridden key by key).
    town_villa: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # Closed places on the town map (town_service.DECOR): {code: {price,
    # rent_pct}}; a bought place adds rent_pct % to the houses' rent.
    town_decor: Mapped[dict] = mapped_column(
        JSON, nullable=False, default=lambda: {k: dict(v) for k, v in DEFAULT_TOWN_DECOR.items()},
    )
    # «Рабочие места» (town_service.JOBS): {code: {price, jobs, levels,
    # growth_pct}} over DEFAULT_TOWN_JOBS; an employed resident pays
    # town_job_tax_pct % on top of his rent. The town's population brings
    # floor(town_fans_k × √population) fans (≤ town_fans_cap) to the owner's
    # «Менеджер» club (manager_finance.fans_of).
    town_jobs: Mapped[dict] = mapped_column(
        JSON, nullable=False, default=lambda: {k: dict(v) for k, v in DEFAULT_TOWN_JOBS.items()},
    )
    town_job_tax_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    town_fans_k: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    town_fans_cap: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)

    # --- Monetization (models/monetization.py) ---------------------------
    # Monthly login calendar: catching up a missed day of the current month.
    # 0 = that currency is off.
    calendar_catchup_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    calendar_catchup_stars: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    calendar_catchup_max_per_month: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # «Клубный абонемент» (monthly Stars subscription) and its perks.
    # Off until an admin sets it up and launches it.
    club_pass_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    club_pass_stars: Mapped[int] = mapped_column(Integer, default=199, nullable=False)
    club_pass_daily_coins: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    club_pass_daily_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    club_pass_extra_rewarded_attempts: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # Granted with every paid month (first payment and each renewal).
    club_pass_bonus_coins: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    club_pass_bonus_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    club_pass_bonus_card_rarity: Mapped[Optional[str]] = mapped_column(String(16), nullable=True, default="epic")
    # +% season pass XP while subscribed; free calendar catch-ups a month.
    club_pass_season_xp_bonus_pct: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    club_pass_free_catchups: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # «Статус» of «Мой игрок» while the pass is active / with the current
    # season's premium track (lifestyle_service.extra_prestige).
    club_pass_status: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    season_premium_status: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    club_pass_frame_cosmetic_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    club_pass_badge_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Reserved for when ads exist: subscribers won't see them.
    club_pass_ad_free: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Сезонный пропуск»: XP per rewarded game and per calendar claim.
    season_pass_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    season_xp_per_game: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    season_xp_per_daily_claim: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    # One-time starter offer for new players.
    starter_offer_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # «Путь дебютанта» (services/newbie_service.py), for players registered
    # after newbie_since: a first pack with an epic, a team pack that fills a
    # 4-3-3, a legendary for the first Arena match, «попробуй режим» tasks,
    # day-2 coins and a day-3 card. Gift cards are bound (no trade / sale /
    # burning) for newbie_bound_days. The starter offer then opens on day 2.
    newbie_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    newbie_since: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    newbie_first_pack_rarities: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: ["epic", "rare", "rare"])
    newbie_squad_rarity: Mapped[str] = mapped_column(String(16), default="rare", nullable=False)
    newbie_arena_rarity: Mapped[str] = mapped_column(String(16), default="legendary", nullable=False)
    newbie_tasks: Mapped[list] = mapped_column(JSON, nullable=False, default=lambda: NEWBIE_DEFAULT_TASKS)
    newbie_day2_coins: Mapped[int] = mapped_column(Integer, default=10000, nullable=False)
    newbie_day3_rarity: Mapped[str] = mapped_column(String(16), default="legendary", nullable=False)
    newbie_bound_days: Mapped[int] = mapped_column(Integer, default=14, nullable=False)
    # The bot's day-2 / day-3 gift reminder, local hour (bot/services/newbie_reminder.py).
    newbie_reminder_hour: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    # «Путь пройден»: the reward for finishing every step.
    newbie_finale_coins: Mapped[int] = mapped_column(Integer, default=5000, nullable=False)
    newbie_finale_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    newbie_finale_badge_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    starter_offer_hours: Mapped[int] = mapped_column(Integer, default=48, nullable=False)
    starter_offer_stars: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    starter_offer_coins: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    starter_offer_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    starter_offer_cosmetic_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # «Для всех, кто не купил»: also players older than starter_offer_hours get
    # it, with their window counted from starter_offer_all_since (stamped by
    # the admin endpoint when the switch goes on), so a launch is one
    # campaign with one deadline for the existing players.
    starter_offer_for_all: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    starter_offer_all_since: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # «Артефакты» (club / «Мой игрок»): off until an admin launches them; active slots
    # and per-effect caps on the summed bonus (see artifact_service.EFFECTS).
    artifacts_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    artifact_slots: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    artifact_max_opp_pct: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    artifact_max_stat: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    # Club emblem constructor (club_emblem_service): prices live on the
    # club_emblem_items catalog; this only switches the shop off.
    club_emblems_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Казна за Stars»: any member tops up the club budget. Coins per Star,
    # the Stars amounts offered, and the total Stars for the silver / gold
    # sponsor badge (any donation at all = bronze). Off until launched.
    club_donation_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    club_donation_coins_per_star: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    club_donation_star_options: Mapped[list] = mapped_column(
        JSON, default=lambda: [25, 50, 100, 250, 500], nullable=False,
    )
    club_sponsor_silver_stars: Mapped[int] = mapped_column(Integer, default=250, nullable=False)
    club_sponsor_gold_stars: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    # «Лишние карты» клуба (club_market_service): sell a non-squad club card
    # into the budget for Player.quick_sell_price x this %, or exchange N of
    # one rarity for one of the next.
    club_card_market_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    club_card_sell_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    club_card_exchange_count: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Club pack the spare cards are burned for; None = the cheapest active club pack.
    club_card_exchange_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # «Стена клуба»: one bot-delivered announcement per club per this many minutes.
    club_announcement_cooldown_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    # «Задания недели» клуба (club_quest_service; the quests themselves are club_quest_templates).
    club_quests_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Лига клубов» divisions (Бронза → Серебро → Золото): a season is this
    # many league weeks; at its end the top N of a division go up and the
    # bottom N go down. Weekly prizes are club_league_rewards x the division %.
    club_league_season_weeks: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    club_league_promote_count: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_league_relegate_count: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_league_division_reward_pct: Mapped[list] = mapped_column(
        JSON, default=lambda: [100, 150, 200], nullable=False,
    )
    # «Клубные войны» (club_war_service): weekly 48-hour club-vs-club, start
    # weekday 0=Mon..6=Sun / hour in the app timezone; prizes into the budget,
    # winners' members each claim `club_war_win_member_coins`.
    club_war_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    club_war_start_weekday: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    club_war_start_hour: Mapped[int] = mapped_column(Integer, default=18, nullable=False)
    club_war_duration_hours: Mapped[int] = mapped_column(Integer, default=48, nullable=False)
    club_war_min_members: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_war_member_cap: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    club_war_win_budget: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    club_war_draw_budget: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    club_war_loss_budget: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    club_war_win_member_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    # War points a member needs to claim the win reward (0 = everyone).
    club_war_min_points: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    # War, quest and raid rewards go to members who joined at least this long
    # before the reward appeared; leaving a club blocks joining another for
    # club_rejoin_cooldown_hours (a kick or a disband does not).
    club_reward_min_tenure_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    club_rejoin_cooldown_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    # A captain away this long loses the armband to an active member (0 = off).
    club_captain_absent_days: Mapped[int] = mapped_column(Integer, default=14, nullable=False)

    # --- «Экипировка» (services/equipment_service.py) ---
    # Off = the shop and equipping are closed and worn things give nothing.
    equipment_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Ceilings on what all things worn by ONE card add up to (set bonus included).
    equipment_max_rating: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    equipment_max_pp: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    equipment_max_chemistry: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Ceiling on what talismans add per card (+% «Академия» experience, +% coins for an Arena win).
    equipment_max_talisman_pct: Mapped[int] = mapped_column(Integer, default=15, nullable=False)

    # --- «Музы» (services/muse_service.py) ---
    # Off = Muse bonuses stop, gifts and the daily claim close, the pack drops footballers only.
    muses_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Ceilings on the active Muse's bonus (accessories included).
    muse_max_stat: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    muse_max_pp: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    muse_max_xp_pct: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    muse_max_daily_coins: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    # Ceiling on what all gifts of one Muse add, in percent.
    muse_max_accessory_pct: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    # «Свидание»: once a day a random mini-game with the Muse on an extra
    # attempt (no hourly / daily limits burnt, any result counts).
    muse_date_games: Mapped[list] = mapped_column(JSON, default=lambda: ["memory", "pairs", "hangman"], nullable=False)
    muse_date_coins: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    # On = her bonus works only while inspired by a date (for this many hours).
    muse_date_required: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    muse_inspiration_hours: Mapped[int] = mapped_column(Integer, default=36, nullable=False)
    # Coins for one spare copy of a Muse, by rarity.
    muse_spare_coins: Mapped[dict] = mapped_column(
        JSON, default=lambda: {"common": 150, "rare": 400, "epic": 1000, "legendary": 3000}, nullable=False,
    )

    # --- «Неделя мини-игры» (services/weekly_cup_service.py) ---
    weekly_cup_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Rotation by week: penalty | free_kick | memory | saboteur | pairs.
    weekly_cup_games: Mapped[list] = mapped_column(
        JSON, default=lambda: ["penalty", "free_kick", "memory", "saboteur", "pairs"], nullable=False,
    )
    # The score is the sum of a player's N best games of the week.
    weekly_cup_best_of: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    # Coins for places 1, 2, 3, …
    weekly_cup_prizes: Mapped[list] = mapped_column(
        JSON, default=lambda: [5000, 3000, 2000, 1000, 1000, 500, 500, 500, 500, 500], nullable=False,
    )

    # --- «Матч дня» (services/match_day_service.py) ---
    match_day_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    match_day_exact_coins: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    match_day_diff_coins: Mapped[int] = mapped_column(Integer, default=400, nullable=False)
    match_day_outcome_coins: Mapped[int] = mapped_column(Integer, default=200, nullable=False)

    # --- «Клубный рейд» (services/club_raid_service.py) ---
    club_raid_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    club_raid_hp_per_member: Mapped[int] = mapped_column(Integer, default=3000, nullable=False)
    club_raid_attacks_per_day: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    club_raid_shots: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    club_raid_damage_per_goal: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    club_raid_reward_coins: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    club_raid_reward_pack_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    club_raid_reward_budget: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    # Automatic matches from API-Football (services/match_day_auto.py, key in API_FOOTBALL_KEY):
    # the bot picks the best upcoming match by league priority and fetches its score.
    match_day_auto_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # API-Football league ids, most wanted first (2 ЛЧ, 39 АПЛ, 140 Ла Лига, 235 РПЛ, …).
    match_day_leagues: Mapped[list] = mapped_column(
        JSON, default=lambda: [2, 39, 140, 235, 135, 78, 61, 3, 848, 1, 4], nullable=False,
    )
    match_day_auto_status: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    match_day_auto_checked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    # --- «Задания»: day / week sets and activity chests (services/task_service.py) ---
    task_daily_slots: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    task_weekly_slots: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Free replacements of a daily task per day.
    task_free_rerolls: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Chests on the activity track: [{"points": 20, "coins": 100, "pack_id": null, "card_rarity": null}, …]
    task_daily_chests: Mapped[list] = mapped_column(
        JSON, nullable=False,
        default=lambda: [{"points": 20, "coins": 100}, {"points": 50, "coins": 200}, {"points": 80, "coins": 300},
                         {"points": 100, "coins": 500, "card_rarity": "rare"}],
    )
    # Badge «Свой в клубе»: granted once every required premium task is
    # claimed, taken back by the bot's unsubscribe sweep with the coins.
    task_required_badge_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    task_weekly_chests: Mapped[list] = mapped_column(
        JSON, nullable=False,
        default=lambda: [{"points": 30, "coins": 1000}, {"points": 60, "coins": 2000},
                         {"points": 90, "coins": 3000, "card_rarity": "epic"}],
    )
    # «Трансферный рынок» (services/auction_service.py): off until an admin
    # launches it. Allowed lot durations, the market fee burnt from every sale
    # (frozen on the lot), the minimum raise (max of % and coins), the absolute
    # start price floor (the real floor is the copy's card_value — no selling a
    # pricey card to an alt for pennies), active-lot cap, anti-sniping (a bid in
    # the last window pushes the end to now + extend) and anti-laundering
    # limits (account age to bid — 0 = anyone, lots one buyer may win from one
    # seller per day).
    auction_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auction_durations_hours: Mapped[list] = mapped_column(JSON, default=lambda: [1, 6, 24], nullable=False)
    # «Купить сразу» (fixed-price) lots stay this long, then the card goes back.
    auction_fixed_duration_hours: Mapped[int] = mapped_column(Integer, default=72, nullable=False)
    auction_fee_pct: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    auction_min_increment_pct: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    auction_min_increment_coins: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    auction_min_price: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    auction_max_active_lots: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    auction_snipe_window_seconds: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    auction_snipe_extend_seconds: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    auction_min_account_age_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    auction_max_wins_per_seller_daily: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # «Агентская лицензия» (services/agent_license_service.py): only agents
    # list lots. Price in Stars, days per purchase (stacks), and who may buy:
    # an account at least this old that is also a «Проверенный аккаунт».
    agent_license_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    agent_license_stars: Mapped[int] = mapped_column(Integer, default=99, nullable=False)
    agent_license_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    agent_license_min_account_age_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    agent_license_requires_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Талисманы» (services/mascot_service.py): growth (XP per login day, per
    # game up to a daily cap, per daily care; level L→L+1 costs
    # mascot_xp_per_level × L), the daily care coins (base + per level, then
    # the species' bonus_pct, capped), coin feedings per day and after how
    # many days without care the mascot is «грустит» (looks only — no loss).
    mascots_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    mascot_max_level: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    mascot_xp_per_level: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    mascot_login_xp: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    mascot_game_xp: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    mascot_games_daily_cap: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    mascot_care_xp: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    mascot_care_coins_base: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    mascot_care_coins_per_level: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    mascot_care_coins_max: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    mascot_coin_feeds_per_day: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    mascot_sad_after_days: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    # «Задание талисмана» (one a local day): done → mascot_care_xp ×
    # mascot_quest_xp_multiplier XP and mascot_quest_coins coins.
    mascot_quest_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    mascot_quest_xp_multiplier: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    mascot_quest_coins: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
