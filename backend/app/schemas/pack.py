from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import Rarity
from app.schemas.badge import BadgeOut
from app.schemas.card import UserCardOut
from app.schemas.coach import CoachOut
from app.schemas.stadium import StadiumOut


class PackRarityProbabilityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rarity: Rarity
    probability: float


class PackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    description: str
    price: int
    stars_price: Optional[int] = None
    bonus_coins: Optional[int] = None
    badge_id: Optional[int] = None
    badge: Optional[BadgeOut] = None
    image_path: Optional[str]
    card_count: int
    guaranteed_min_rarity: Optional[Rarity]
    is_active: bool
    purchase_limit_per_user: Optional[int]
    daily_limit_per_user: Optional[int] = None
    available_from: Optional[datetime]
    available_until: Optional[datetime]
    rarity_probabilities: list[PackRarityProbabilityOut]
    coach_drop_chance: float
    stadium_drop_chance: float
    skill_token_drop_chance: float = 0.0
    muse_drop_chance: float = 0.0
    resident_drop_chance: float = 0.0
    # "default" | "path" | "collection:<id>" — see Pack.player_pool.
    player_pool: str = "default"
    pity_enabled: bool = True
    # «Скаутский пак»: the chance of each footballer from the chosen collection.
    focus_chance: float = 0.0
    user_purchase_count: int = 0
    # Bought today (only counted for a pack with daily_limit_per_user).
    user_today_count: int = 0
    is_available_now: bool = True
    # Why it cannot be bought now (e.g. «Академия» pack with no players yet).
    unavailable_reason: Optional[str] = None
    # Average quick-sell value of the cards inside (pack_value_service);
    # filled for the shop listing only.
    expected_value: Optional[float] = None
    # Shop listing, per player: paid packs left until the guaranteed
    # legendary (None = pity off or this pack has no legendary chance), and
    # the discount on opening 10+ at once (GameConfig, 0 = none).
    pity_left: Optional[int] = None
    bulk10_discount_pct: int = 0


class PackRarityProbabilityIn(BaseModel):
    rarity: Rarity
    probability: float = Field(ge=0, le=1)


class PackCreate(BaseModel):
    slug: str
    name: str
    description: str = ""
    price: int = Field(ge=0)
    stars_price: Optional[int] = Field(default=None, ge=1)
    bonus_coins: Optional[int] = Field(default=None, ge=1)
    badge_id: Optional[int] = None
    card_count: int = Field(ge=1, le=12)
    guaranteed_min_rarity: Optional[Rarity] = None
    is_active: bool = True
    image_path: Optional[str] = None
    purchase_limit_per_user: Optional[int] = Field(default=None, ge=1)
    daily_limit_per_user: Optional[int] = Field(default=None, ge=1)
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    rarity_probabilities: list[PackRarityProbabilityIn]
    coach_drop_chance: float = Field(default=0.0, ge=0, le=1)
    stadium_drop_chance: float = Field(default=0.0, ge=0, le=1)
    skill_token_drop_chance: float = Field(default=0.0, ge=0, le=1)
    muse_drop_chance: float = Field(default=0.0, ge=0, le=1)
    resident_drop_chance: float = Field(default=0.0, ge=0, le=1)
    player_pool: str = Field(default="default", pattern=r"^(default|path|collection:\d{1,9})$")
    pity_enabled: bool = True
    focus_chance: float = Field(default=0.0, ge=0, le=1)


class PackUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price: Optional[int] = Field(default=None, ge=0)
    stars_price: Optional[int] = Field(default=None, ge=1)
    bonus_coins: Optional[int] = Field(default=None, ge=1)
    badge_id: Optional[int] = None
    card_count: Optional[int] = Field(default=None, ge=1, le=12)
    guaranteed_min_rarity: Optional[Rarity] = None
    is_active: Optional[bool] = None
    image_path: Optional[str] = None
    purchase_limit_per_user: Optional[int] = Field(default=None, ge=1)
    daily_limit_per_user: Optional[int] = Field(default=None, ge=1)
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    rarity_probabilities: Optional[list[PackRarityProbabilityIn]] = None
    coach_drop_chance: Optional[float] = Field(default=None, ge=0, le=1)
    stadium_drop_chance: Optional[float] = Field(default=None, ge=0, le=1)
    skill_token_drop_chance: Optional[float] = Field(default=None, ge=0, le=1)
    muse_drop_chance: Optional[float] = Field(default=None, ge=0, le=1)
    resident_drop_chance: Optional[float] = Field(default=None, ge=0, le=1)
    player_pool: Optional[str] = Field(default=None, pattern=r"^(default|path|collection:\d{1,9})$")
    pity_enabled: Optional[bool] = None
    focus_chance: Optional[float] = Field(default=None, ge=0, le=1)


class UserCoachCardOut(BaseModel):
    """One personal user-owned coach card — mirrors the club-side
    ClubCoachCardOut exactly, substituting personal coach models."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    serial_number: int
    coach: CoachOut
    acquired_at: datetime


class OpenedCardOut(BaseModel):
    card: UserCardOut
    is_new: bool
    duplicate_count: int


class OpenedCoachCardOut(BaseModel):
    card: UserCoachCardOut
    is_new: bool
    duplicate_count: int


class UserStadiumCardOut(BaseModel):
    """One personal user-owned stadium card — mirrors UserCoachCardOut above
    field-for-field, substituting personal stadium models."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    serial_number: int
    stadium: StadiumOut
    acquired_at: datetime


class OpenedStadiumCardOut(BaseModel):
    card: UserStadiumCardOut
    is_new: bool
    duplicate_count: int


class OpenedSkillTokenOut(BaseModel):
    """One pack slot that rolled card-skill tokens instead of a card."""

    skill_code: str
    quantity: int


class OpenedMuseOut(BaseModel):
    """One pack slot that dropped a «Муза» (muse_service.muse_out) or — with
    kind "resident" — a «Житель города» (town_service.resident_out, the same
    card fields: name, title, icon, image_path, rarity, effect_label). Both
    ride the pack result's `muses` list so every pack opener forwards them."""

    muse: dict
    is_new: bool
    copies: int
    kind: str = "muse"


class CollectionRewardGrantOut(BaseModel):
    collection_id: int
    collection_name: str
    reward_coins: int
    granted_pack: Optional["PackOpenResult"] = None


class PackOpenResult(BaseModel):
    opening_id: int
    pack: PackOut
    cards: list[OpenedCardOut]
    coach_cards: list[OpenedCoachCardOut] = []
    stadium_cards: list[OpenedStadiumCardOut] = []
    skill_tokens: list[OpenedSkillTokenOut] = []
    muses: list[OpenedMuseOut] = []
    new_balance: int
    referral_bonus_coins: Optional[int] = None
    collection_rewards: list[CollectionRewardGrantOut] = []


class OpenPackRequest(BaseModel):
    idempotency_key: Optional[str] = None
    # Buy today's shop offer at its discount (validated server-side).
    daily_offer: bool = False
    # «Скаутский пак»: the collection the scout searches (required there).
    focus_collection_id: Optional[int] = None


class DailyOfferOut(BaseModel):
    pack: PackOut
    discount_pct: int
    price: int
    claimed_today: bool
    ends_at: datetime


class PackHistoryItemOut(BaseModel):
    pack: PackOut
    opened_at: datetime
    times_opened: int


class FocusCollectionOut(BaseModel):
    """A collection the «Скаутский пак» can search, with the player's progress
    over the cards a pack can drop."""

    id: int
    name: str
    image_path: Optional[str] = None
    owned: int
    total: int


class OpenPackBulkRequest(BaseModel):
    quantity: int = Field(ge=1, le=100)
    idempotency_key: Optional[str] = None
    focus_collection_id: Optional[int] = None


class PackBulkOpenResult(BaseModel):
    pack: PackOut
    quantity: int
    opening_ids: list[int]
    cards: list[OpenedCardOut]
    coach_cards: list[OpenedCoachCardOut] = []
    stadium_cards: list[OpenedStadiumCardOut] = []
    skill_tokens: list[OpenedSkillTokenOut] = []
    muses: list[OpenedMuseOut] = []
    new_balance: int
    total_price_paid: int
    referral_bonus_coins: Optional[int] = None
    collection_rewards: list[CollectionRewardGrantOut] = []


CollectionRewardGrantOut.model_rebuild()
