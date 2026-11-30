from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.badge import BadgeOut
from app.schemas.card import UserCardOut
from app.schemas.halloween import HalloweenCollectionOut
from app.schemas.monetization import CosmeticOut, GrantedRewardsOut, RewardBundleOut


class WinterShopItemOut(BaseModel):
    code: str
    kind: str  # pack / scout / stars_pack / coins / skill_tokens / badge / cosmetic
    title: str
    price: int  # snowflakes (0 for a stars_pack)
    amount: int = 0
    limit: int = 0  # for the event, 0 = unlimited
    bought: int = 0
    daily_limit: int = 0  # a local day, 0 = unlimited
    bought_today: int = 0
    stars_price: Optional[int] = None  # stars_pack only
    owned: bool = False  # a badge / cosmetic already owned
    available: bool = True
    pack_id: Optional[int] = None
    pack_name: Optional[str] = None
    badge: Optional[BadgeOut] = None
    cosmetic: Optional[CosmeticOut] = None


class WinterDoorOut(BaseModel):
    """One door of «Новогодний календарь». `status`: opened — taken; today —
    free to open now; missed — its day is gone, opens for `late_price`
    snowflakes; locked — its day hasn't come."""

    n: int
    date: str  # local ISO date of the door's day
    status: Literal["opened", "today", "missed", "locked"]
    reward: RewardBundleOut
    flakes: int = 0  # snowflakes behind the door, on top of the bundle
    big: bool = False  # a weekly / the final door — drawn bigger


class WinterStateOut(BaseModel):
    enabled: bool
    active: bool
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    flakes: int = 0
    earned_total: int = 0
    flakes_per_game: int = 0
    games_flakes_today: int = 0
    games_daily_cap: int = 0
    flakes_per_task: int = 0
    flakes_per_daily_chest: int = 0
    flakes_per_weekly_chest: int = 0
    boss_multiplier: int = 1
    boss_name: Optional[str] = None
    calendar: list[WinterDoorOut] = []
    calendar_opened: int = 0
    late_price: int = 0
    door_ready: bool = False
    day_resets_at: Optional[datetime] = None
    shop: list[WinterShopItemOut] = []
    pack_id: Optional[int] = None
    collection: Optional[HalloweenCollectionOut] = None


class WinterDoorResultOut(BaseModel):
    n: int
    late: bool = False
    title: str
    rewards: GrantedRewardsOut
    flakes: int = 0  # snowflakes found behind the door
    flakes_spent: int = 0  # paid to open a missed door
    balance_flakes: int = 0
    new_balance: int = 0


class WinterBuyRequest(BaseModel):
    idempotency_key: str = Field(min_length=8, max_length=64)
    focus_collection_id: Optional[int] = None  # «Скаутский пак»: the scout's collection


class WinterBuyOut(BaseModel):
    item_code: str
    flakes: int
    new_balance: int
    coins: int = 0
    pack_name: Optional[str] = None
    cards: list[UserCardOut] = []
    skill_code: Optional[str] = None
    skill_tokens: int = 0
    badge: Optional[BadgeOut] = None
    cosmetic: Optional[CosmeticOut] = None


class WinterAdminOut(BaseModel):
    enabled: bool
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    settings: dict[str, Any]
    defaults: dict[str, Any]
    stats: dict[str, int] = {}


class WinterAdminIn(BaseModel):
    enabled: Optional[bool] = None
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    settings: Optional[dict[str, Any]] = None
