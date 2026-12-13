from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.player import PlayerOut


class MemoryStartOut(BaseModel):
    session_id: int
    round_number: int
    sequence: list[str]
    reveal_ms: int
    answer_timeout_ms: int


class MemorySubmitRequest(BaseModel):
    answer: list[str]


class MemorySubmitOut(BaseModel):
    correct: bool
    session_id: int
    score: int
    status: str
    next_round: Optional[MemoryStartOut] = None


class MemoryClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    new_best_score: bool
    best_score: int


class MemoryLeaderboardEntry(BaseModel):
    user_id: int
    display_name: str
    avatar_url: Optional[str]
    best_score: int


# --- Saboteur ---

class SaboteurStartRequest(BaseModel):
    steward_count: int = 1


class SaboteurStartOut(BaseModel):
    session_id: int
    line_size: int
    steward_count: int
    level: int


class SaboteurRevealRequest(BaseModel):
    cell_index: int


class SaboteurRevealOut(BaseModel):
    is_steward: bool
    session_id: int
    score: int
    level: int
    status: str
    reward_coins: Optional[int] = None


class SaboteurClaimOut(BaseModel):
    reward_coins: int
    new_balance: int


# --- Penalty ---

class PenaltyStartRequest(BaseModel):
    """A card of the collection, or the «Воспитанник Академии» himself
    (classic and 3D shootouts)."""
    user_card_id: Optional[int] = None
    prospect: bool = False


class PenaltyStartOut(BaseModel):
    session_id: int
    player_rating: int
    first_kicker: str
    # Set when the «Воспитанник Академии» plays: his name.
    prospect_name: Optional[str] = None


class PenaltyKickRequest(BaseModel):
    direction: str


class PenaltyKickOut(BaseModel):
    session_id: int
    kicker: str
    outcome: str
    player_direction: Optional[str] = None
    bot_direction: str
    player_score: int
    bot_score: int
    next_kicker: Optional[str] = None
    is_finished: bool
    result: Optional[str] = None
    rating_delta: Optional[int] = None


class PenaltyClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    result: str
    # XP the «Воспитанник Академии» got, when he took the shootout.
    prospect_xp: Optional[int] = None


class PenaltyForfeitOut(BaseModel):
    session_id: int
    player_score: int
    bot_score: int
    result: str
    rating_delta: int


class PenaltyStatsOut(BaseModel):
    penalty_rating: int
    penalty_rank: Optional[int] = None


# --- Penalty 3D (the bot shootout; PvP stays on the classic endpoints) ---

class Penalty3DKickOut(BaseModel):
    """The next kick of the shootout. «player» shoots: the scene is
    createPenaltySetup(seed, rating) and the bot keeps goal; «bot» shoots:
    penaltyBotShot(seed) against the player's dive."""
    kick_index: int
    kicker: str  # player | bot
    seed: int


class Penalty3DStartOut(BaseModel):
    session_id: int
    rating: int
    kick: Penalty3DKickOut
    # Set when the «Воспитанник Академии» plays: his name.
    prospect_name: Optional[str] = None
    # «Мой игрок» gear worn in the 3D scene (cosmetic codes; None = default).
    celebration: str | None = None
    ball: str | None = None
    boots: str | None = None
    gloves: str | None = None


class Penalty3DDive(BaseModel):
    """The player's dive: where (mm on the goal plane) and when (ms from the
    strike; negative = during the run-up)."""
    x: int = Field(ge=-4000, le=4000)
    y: int = Field(ge=0, le=3000)
    reaction_ms: int = Field(ge=-2000, le=3000)


class Penalty3DSaveRequest(BaseModel):
    dive: Optional[Penalty3DDive] = None


class Penalty3DResultOut(BaseModel):
    kicker: str
    outcome: str  # goal | save | miss
    bot_kind: Optional[str] = None
    player_score: int
    bot_score: int
    is_finished: bool
    result: Optional[str] = None
    rating_delta: Optional[int] = None
    next_kick: Optional[Penalty3DKickOut] = None


# --- Free Kick ---

class FreeKickStartRequest(BaseModel):
    """A card of the collection, or the «Воспитанник Академии» himself
    (free kick classic / 3D, «Атака 1 на 1»)."""
    user_card_id: Optional[int] = None
    prospect: bool = False


class FreeKickNextKickOut(BaseModel):
    kick_index: int
    period_ms: int
    start_ts: datetime
    half_width: float


class FreeKickStartOut(BaseModel):
    session_id: int
    kick: FreeKickNextKickOut


class FreeKickKickRequest(BaseModel):
    elapsed_ms: int


class FreeKickKickOut(BaseModel):
    tier: str
    coins_this_kick: int
    total_coins: int
    is_finished: bool
    next_kick: Optional[FreeKickNextKickOut] = None


class FreeKickClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    # XP the «Воспитанник Академии» got, when he took the series.
    prospect_xp: Optional[int] = None


# --- Free Kick 3D (the free kick mode; the classic one above is kept, unlinked) ---

class FreeKick3DKickOut(BaseModel):
    """One position of the series: the client builds the scene from
    `seed` + the series' card rating, exactly as the server will replay it."""
    kick_index: int
    seed: int


class FreeKick3DStartOut(BaseModel):
    session_id: int
    rating: int
    total_kicks: int
    kick: FreeKick3DKickOut
    # Goals in a row so far («Серия без промахов»), carried across series.
    streak: int = 0
    # Set when the «Воспитанник Академии» plays: his name.
    prospect_name: Optional[str] = None
    # «Мой игрок» gear worn in the 3D scene (cosmetic codes; None = default).
    celebration: Optional[str] = None
    ball: Optional[str] = None
    boots: Optional[str] = None
    gloves: Optional[str] = None


class FreeKick3DShotRequest(BaseModel):
    """The swipe as the client quantized it (integer thousandths of the
    viewport height, dy < 0 is upwards; whole milliseconds)."""
    dx: int = Field(ge=-1500, le=1500)
    dy: int = Field(ge=-1500, le=-1)
    curve: int = Field(ge=-500, le=500)
    duration_ms: int = Field(ge=40, le=2000)


class FreeKick3DShotOut(BaseModel):
    outcome: str  # goal | save | miss | wall
    bonuses: list[str]  # corner | curl
    coins_this_kick: int
    total_coins: int
    is_finished: bool
    next_kick: Optional[FreeKick3DKickOut] = None
    # Goals in a row after this kick, and the bonus it paid (in coins_this_kick).
    streak: int = 0
    streak_bonus: int = 0


class FreeKickChallengeTarget(BaseModel):
    """A ring on the goal plane (m): centre and radius."""
    x: float
    y: float
    r: float


class FreeKickChallengeStartOut(BaseModel):
    """Today's attempt (new, or picked up mid-way): the positions are
    `seed` + `rating` as in the series; one target per kick."""
    session_id: int
    rating: int
    total_kicks: int
    kick: FreeKick3DKickOut
    targets: list[FreeKickChallengeTarget]
    score: int
    hits: int
    celebration: Optional[str] = None
    ball: Optional[str] = None
    boots: Optional[str] = None
    gloves: Optional[str] = None


class FreeKickChallengeShotOut(BaseModel):
    outcome: str  # goal | save | miss | wall
    hit: bool
    points: int
    score: int
    hits: int
    is_finished: bool
    next_kick: Optional[FreeKick3DKickOut] = None
    # On the last kick: the coins paid, the balance and the day's place.
    reward_coins: int = 0
    new_balance: Optional[int] = None
    rank: Optional[int] = None


class FreeKickChallengeMine(BaseModel):
    score: int
    hits: int
    rank: int
    finished: bool
    reward_coins: int


class FreeKickChallengeRow(BaseModel):
    rank: int
    name: str
    score: int
    hits: int
    finished: bool
    is_me: bool


class FreeKickChallengeOut(BaseModel):
    day: date
    total_kicks: int
    coins_per_hit: int
    perfect_bonus: int
    players: int
    my: Optional[FreeKickChallengeMine] = None
    top: list[FreeKickChallengeRow]


class FreeKick3DRefillOut(BaseModel):
    """Whether the player may buy another series now, and for what: the
    day's first refill costs coins, the following ones Telegram Stars."""
    can_refill: bool
    # The hourly series is used up (a banked one counts as available).
    on_cooldown: bool
    bonus_series: int
    refills_today: int
    daily_limit: int
    price_coins: Optional[int] = None
    price_stars: Optional[int] = None
    retry_after_seconds: int = 0
    new_balance: Optional[int] = None


# --- Football Hangman ---

class HangmanStartOut(BaseModel):
    session_id: int
    category: str
    masked_word: list[str]
    max_wrong: int


class HangmanGuessRequest(BaseModel):
    letter: str


class HangmanGuessOut(BaseModel):
    session_id: int
    masked_word: list[str]
    guessed_letters: list[str]
    wrong_letters: list[str]
    max_wrong: int
    status: str
    is_correct: bool
    word: Optional[str] = None


class HangmanClaimOut(BaseModel):
    reward_coins: int
    new_balance: int


class GameLimitsOut(BaseModel):
    hourly_limit: int
    # The free kick has its own cap of series per hour.
    free_kick_hourly_limit: int
    memory: int
    arena: int
    saboteur: int
    penalty: int
    free_kick: int
    hangman: int
    tactico: int
    pairs: int
    stratego: int
    magnate: int
    mordoboi: int
    kontra: int = 0
    magic: int = 0
    one_on_one: int = 0
    otvetka: int = 0
    fergie_time: int = 0
    zames: int = 0
    target_range: int = 0
    zverobol: int = 0
    arcade: int = 0
    beach: int = 0
    lucky_board: int = 0
    lucky_board_hourly_limit: int = 0
    # When a game's hourly cap is used up: the moment it frees up again
    # (key = the field name above). Games with plays left are absent.
    resets_at: dict[str, datetime] = {}
    # Anti-bot «усталость»: games don't pay / rate until then (None = they do).
    rest_until: Optional[datetime] = None
    rest_hours: int = 0
    # Rating modes whose ranked_daily_limit is used up today (anti_bot_service):
    # they still play and pay, the rating waits for tomorrow.
    ranked_limit: int = 0
    ranked_done: list[str] = []


# --- «Атака 1 на 1» ---

# The run's tick cap (one_on_one_engine.MAX_RUN_TICKS): no input can be later.
_ONE_ON_ONE_MAX_TICK = 600


class OneOnOneAttackOut(BaseModel):
    """One attack of the series: the client builds the episode from `seed`
    + the series' card rating, exactly as the server will replay it."""
    attack_index: int
    seed: int


class OneOnOneStartOut(BaseModel):
    session_id: int
    rating: int
    total_attacks: int
    attack: OneOnOneAttackOut
    # Set when the «Воспитанник Академии» plays: his name.
    prospect_name: Optional[str] = None
    # «Мой игрок» gear worn in the 3D scene (cosmetic codes; None = default).
    celebration: Optional[str] = None
    ball: Optional[str] = None
    boots: Optional[str] = None
    gloves: Optional[str] = None
    # How his feint looks (None = the plain sidestep).
    feint: Optional[str] = None


class OneOnOneFeintIn(BaseModel):
    tick: int = Field(ge=0, le=_ONE_ON_ONE_MAX_TICK)
    dir: int = Field(ge=-1, le=1)

    @field_validator("dir")
    @classmethod
    def _side(cls, v: int) -> int:
        if v == 0:
            raise ValueError("dir must be -1 or 1")
        return v


class OneOnOneShotIn(BaseModel):
    """The release swipe as the client quantized it (as the free kick's)."""
    tick: int = Field(ge=0, le=_ONE_ON_ONE_MAX_TICK)
    dx: int = Field(ge=-1500, le=1500)
    dy: int = Field(ge=-1500, le=-1)
    curve: int = Field(ge=-500, le=500)
    duration_ms: int = Field(ge=40, le=2000)


class OneOnOneAttackRequest(BaseModel):
    """The input timeline only — never an outcome: control changes
    [tick, hold 0/1/2/3 (stop, run, sprint, back), steer −1000..1000] in strictly ascending ticks, the
    feint and the shot with the tick they were made on."""
    controls: list[list[int]] = Field(max_length=_ONE_ON_ONE_MAX_TICK + 1)
    feint: Optional[OneOnOneFeintIn] = None
    shot: Optional[OneOnOneShotIn] = None

    @field_validator("controls")
    @classmethod
    def _controls(cls, v: list[list[int]]) -> list[list[int]]:
        last = -1
        for c in v:
            if len(c) != 3:
                raise ValueError("a control is [tick, hold, steer]")
            tick, hold, steer = c
            if not (last < tick <= _ONE_ON_ONE_MAX_TICK) or hold not in (0, 1, 2, 3) or not -1000 <= steer <= 1000:
                raise ValueError("bad control")
            last = tick
        return v


class OneOnOneResultOut(BaseModel):
    outcome: str  # goal | save | tackle | miss | lost
    bonuses: list[str]  # feint | chip
    feint: Optional[str] = None  # bit | read
    coins_this_attack: int
    total_coins: int
    is_finished: bool
    next_attack: Optional[OneOnOneAttackOut] = None


class OneOnOneClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    # XP the «Воспитанник Академии» got, when he took the series.
    prospect_xp: Optional[int] = None


# --- «Ответка» ---

class OtvetkaEpisodeOut(BaseModel):
    """One episode of the match: the client builds it from `kind`, `seed` and
    the card's rating, exactly as the server will replay it. No `minute` —
    a penalty of the shoot-out."""
    episode_index: int
    kind: str  # penalty | free_kick | one_on_one | two_v_one | three_v_two | through_ball | cross
    minute: Optional[int] = None
    seed: int


class OtvetkaStartRequest(BaseModel):
    """A card of the collection, or the «Воспитанник Академии» himself."""
    user_card_id: Optional[int] = None
    prospect: bool = False
    # A friends' duel (prospect_life): the prospect plays his side of it.
    duel_id: Optional[int] = None


class OtvetkaStartOut(BaseModel):
    session_id: int
    rating: int
    total_episodes: int
    opponent: str
    goal_coins: int
    win_coins: int
    loss_coins: int
    episode: OtvetkaEpisodeOut
    # Set when the «Воспитанник Академии» plays: his name.
    prospect_name: Optional[str] = None
    duel_id: Optional[int] = None
    celebration: Optional[str] = None
    ball: Optional[str] = None
    boots: Optional[str] = None
    gloves: Optional[str] = None
    feint: Optional[str] = None


class OtvetkaPassIn(BaseModel):
    """A pass asked for: to which teammate, how (team_attack_engine.PASS_*),
    the cross's bar."""
    tick: int = Field(ge=0, le=_ONE_ON_ONE_MAX_TICK)
    target: int = Field(ge=0, le=2)
    mode: int = Field(ge=0, le=3)
    power: int = Field(ge=0, le=100)


class OtvetkaEpisodeRequest(OneOnOneAttackRequest):
    """What was done, never what came of it: the timeline of an attack with
    its passes, or the swipe of a set piece."""
    controls: list[list[int]] = Field(default_factory=list, max_length=_ONE_ON_ONE_MAX_TICK + 1)
    passes: list[OtvetkaPassIn] = Field(default_factory=list, max_length=_ONE_ON_ONE_MAX_TICK + 1)
    swipe: Optional[FreeKick3DShotRequest] = None

    @field_validator("passes")
    @classmethod
    def _passes(cls, v: list[OtvetkaPassIn]) -> list[OtvetkaPassIn]:
        ticks = [p.tick for p in v]
        if ticks != sorted(set(ticks)):
            raise ValueError("passes go in strictly ascending ticks")
        return v


class OtvetkaResultOut(BaseModel):
    outcome: str
    opponent_goal: bool  # its answer to this episode
    my_score: int
    opponent_score: int
    shootout_my: int
    shootout_opponent: int
    coins_this_episode: int
    total_coins: int
    is_finished: bool
    result: Optional[str] = None  # win | loss
    reward_coins: Optional[int] = None
    next_episode: Optional[OtvetkaEpisodeOut] = None


class OtvetkaClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    # XP the «Воспитанник Академии» got, when he played the match.
    prospect_xp: Optional[int] = None


# --- «Хрюкбол» (code «fergie») ---

class FergieStatusOut(BaseModel):
    """Rewarded matches left: today, this hour, bought; and the price of one more."""
    daily_limit: int
    daily_left: int
    hourly_limit: int
    hourly_left: int
    retry_after_seconds: int
    bonus_matches: int
    extra_stars: int
    match_coins: int
    # Paid grounds: the price of each (⭐) and the ones this player owns.
    arena_stars: dict[str, int] = {}
    arenas: list[str] = []
    breed_stars: dict[str, int] = {}
    breeds: list[str] = []
    # «Удар с ноги»: the player's bought ones, the price of one (0: not sold), how many a match takes.
    kicks: int = 0
    kick_stars: int = 0
    kicks_per_match: int = 0
    # Progress (fergie_progress.py): super goals by player, feats, the tasks, the league.
    goals: dict[str, int] = {}
    feats: dict[str, int] = {}
    tasks: list[dict] = []
    league: dict = {}
    cup_coins: int = 0
    # Today's free paid player and whether its match is still to play.
    trial_breed: Optional[str] = None
    trial_left: bool = False
    # «Вся банда»: every paid player not owned, for this many ⭐ (0: not sold / nothing left).
    gang_stars: int = 0
    # Skins on sale now (⭐) and the ones owned.
    skin_stars: dict[str, int] = {}
    skins: list[str] = []


class FergieStartIn(BaseModel):
    # A league match (its rival by the stage), and/or today's trial player in the lineup.
    league: bool = False
    trial: Optional[str] = Field(default=None, max_length=16)


class FergieStartOut(BaseModel):
    session_id: int
    # This match is paid for out of the bought ones.
    bonus: bool = False
    # Bought kicks this match may use (taken off the player's; the unused come back at the end).
    kicks: int = 0
    # A league match: the stage it is played at (0-based).
    league_stage: Optional[int] = None
    trial: Optional[str] = None


class FergieFinishIn(BaseModel):
    # How many of the match's kicks were used (the rest go back).
    kicks_used: int = Field(default=0, ge=0, le=100)
    # What the phone says of the match (capped on the server; nothing pays by the score but the
    # league's cup, once a week): won, super goals by engine breed code, feats.
    won: bool = False
    supers: dict[str, int] = Field(default_factory=dict, max_length=12)
    feats: dict[str, int] = Field(default_factory=dict, max_length=12)


class FergieFinishOut(BaseModel):
    reward_coins: int
    new_balance: int
    daily_cap_reached: bool
    bonus_matches: int = 0
    kicks: int = 0
    # A league match: the stage now (0 again after the cup), the cup won now and its coins.
    league_stage: Optional[int] = None
    cup: bool = False
    cup_coins: int = 0
    # The weekly league's points this match gave.
    league_points: int = 0


class PigballLeagueRowOut(BaseModel):
    place: int
    name: str
    points: int
    matches: int
    me: bool = False
    # "up" — goes up a division as it stands, "down" — down, "" — stays.
    zone: str = ""


class PigballLeagueResultOut(BaseModel):
    week: str
    tier: int
    place: int
    move: int
    prize: int
    points: int


class PigballLeagueOut(BaseModel):
    """The weekly league: his division, this week's group, the last result not claimed yet."""
    tier: int
    tiers: list[str]
    week: str
    ends_at: datetime
    points_per_match: int
    group_size: int
    prizes: list[int]
    table: list[PigballLeagueRowOut] = []
    result: Optional[PigballLeagueResultOut] = None


class PigballLeagueClaimOut(BaseModel):
    reward_coins: int
    new_balance: int


class FergieTaskClaimOut(BaseModel):
    reward_coins: int
    new_balance: int
    tasks: list[dict] = []


# --- «Зверобол» ---

class ZverobolStatusOut(BaseModel):
    """Rewarded matches left: today, this hour, bought; what one pays and costs."""
    daily_limit: int
    daily_left: int
    hourly_limit: int
    hourly_left: int
    retry_after_seconds: int
    match_coins: int
    bonus_matches: int
    extra_stars: int


class ZverobolStartOut(BaseModel):
    session_id: int
    # This match is paid for out of the bought ones.
    bonus: bool = False


class ZverobolFinishOut(BaseModel):
    reward_coins: int
    new_balance: int
    daily_cap_reached: bool
    bonus_matches: int = 0
class ArcadeStatusOut(BaseModel):
    """Rewarded matches left: today, this hour, bought; what one pays and costs."""
    daily_limit: int
    daily_left: int
    hourly_limit: int
    hourly_left: int
    retry_after_seconds: int
    match_coins: int
    bonus_matches: int
    extra_stars: int


class ArcadeStartOut(BaseModel):
    session_id: int
    # This match is paid for out of the bought ones.
    bonus: bool = False


class ArcadeFinishOut(BaseModel):
    reward_coins: int
    new_balance: int
    daily_cap_reached: bool
    bonus_matches: int = 0


class BeachStatusOut(BaseModel):
    """Rewarded matches left: today, this hour, bought; what one pays and costs."""
    daily_limit: int
    daily_left: int
    hourly_limit: int
    hourly_left: int
    retry_after_seconds: int
    match_coins: int
    bonus_matches: int
    extra_stars: int


class BeachStartOut(BaseModel):
    session_id: int
    # This match is paid for out of the bought ones.
    bonus: bool = False


class BeachFinishOut(BaseModel):
    reward_coins: int
    new_balance: int
    daily_cap_reached: bool
    bonus_matches: int = 0


# --- «Замес» ---

class ZamesInfoOut(BaseModel):
    base_coins: int
    wave_coins: int
    max_waves: int
    daily_limit: int
    rewarded_left: int
    best_knockouts: int
    # The equipped hero skin (cosmetics kind "zames_hero", style key) — the look only.
    skin: Optional[str] = None


class ZamesStartIn(BaseModel):
    mode: Literal["derby", "endless"] = "derby"


class ZamesStartOut(BaseModel):
    session_id: int
    seed: int
    rewarded_left: int


class ZamesFinishIn(BaseModel):
    waves: int = Field(ge=0, le=1000)
    knockouts: int = Field(ge=0, le=100000)
    best_combo: int = Field(default=0, ge=0, le=100000)
    won: bool = False


class ZamesFinishOut(BaseModel):
    reward_coins: int
    new_balance: int
    daily_cap_reached: bool
    waves_paid: int
    best_knockouts: int
    new_record: bool


# --- Найди пару (card pairs memory match) ---

class PairsStartOut(BaseModel):
    session_id: int
    board_size: int
    total_pairs: int


class PairsFlipRequest(BaseModel):
    position: int = Field(ge=0)


class PairsCardOut(BaseModel):
    position: int
    is_bonus: bool
    player: Optional[PlayerOut] = None


class PairsFlipOut(BaseModel):
    session_id: int
    revealed: list[PairsCardOut]
    # None while waiting for the second flip of an attempt; True/False once
    # a pair attempt resolves (also True for the instant-resolving bonus tile).
    matched: Optional[bool] = None
    matched_pairs: int
    wrong_attempts: int
    total_pairs: int
    status: str


class PairsClaimOut(BaseModel):
    reward_coins: int
    new_balance: int


class BeachCupOut(BaseModel):
    """«Пляжный ЧМ»: the teams, the prizes, whether a new cup can start this week, the cup (beach_cup_service.view)."""
    teams: list[dict]
    prizes: dict
    can_start: bool
    next_week_at: datetime
    cup: Optional[dict] = None
    new_balance: Optional[int] = None


class BeachCupStartIn(BaseModel):
    team: str = Field(min_length=3, max_length=3)


class BeachCupMatchOut(BaseModel):
    stage: str
    stage_name: str
    team: str
    opp: str
    seed: int
    rating: float
    opp_rating: float
    knockout: bool


class BeachCupFinishIn(BaseModel):
    goals_for: int = Field(ge=0, le=40)
    goals_against: int = Field(ge=0, le=40)
    how: str
    won: bool
