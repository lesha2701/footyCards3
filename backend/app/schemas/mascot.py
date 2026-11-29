from typing import Optional

from pydantic import BaseModel, Field


class MascotWornOut(BaseModel):
    slot: str
    id: int
    name: str
    emoji: str
    image_path: Optional[str] = None


class MascotBadgeOut(BaseModel):
    """A player's active mascot by his name on a PvP match screen."""
    name: str
    emoji: str
    image_path: Optional[str] = None
    rarity: str
    level: int
    outfit: list[MascotWornOut] = []
    anchors: dict[str, list[float]] = {}


class MascotPickIn(BaseModel):
    species_id: int


class MascotActiveIn(BaseModel):
    user_mascot_id: int


class MascotRenameIn(BaseModel):
    # Empty / None = back to the species name.
    nickname: Optional[str] = Field(default=None, max_length=24)


class MascotFeedIn(BaseModel):
    food_id: int
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


class MascotEquipIn(BaseModel):
    slot: str = Field(max_length=16)
    # None = take the slot off.
    outfit_id: Optional[int] = None


class MascotBackgroundIn(BaseModel):
    # None = back to the default (free) scene.
    background_id: Optional[int] = None


class MascotStarsInvoiceIn(BaseModel):
    kind: str = Field(pattern="^(species|food|outfit|background)$")
    item_id: int


class MascotSpeciesIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=255)
    emoji: str = Field(default="🐾", min_length=1, max_length=16)
    rarity: str = "common"
    is_starter: bool = False
    coins_price: int = Field(default=0, ge=0, le=10_000_000)
    stars_price: int = Field(default=0, ge=0, le=100_000)
    bonus_pct: int = Field(default=0, ge=0, le=200)
    # {slot: [x%, y%, width%]} — where outfits sit on this picture; None = defaults.
    anchors: Optional[dict[str, list[float]]] = None
    max_supply: Optional[int] = Field(default=None, ge=1, le=1_000_000)
    is_active: bool = True
    sort_order: int = 0


class MascotFoodIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=255)
    emoji: str = Field(default="🍖", min_length=1, max_length=16)
    xp: int = Field(default=50, ge=1, le=1_000_000)
    coins_price: int = Field(default=0, ge=0, le=10_000_000)
    stars_price: int = Field(default=0, ge=0, le=100_000)
    is_active: bool = True
    sort_order: int = 0


class MascotOutfitIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=255)
    emoji: str = Field(default="🎩", min_length=1, max_length=16)
    slot: str = "head"
    rarity: str = "common"
    coins_price: int = Field(default=0, ge=0, le=10_000_000)
    stars_price: int = Field(default=0, ge=0, le=100_000)
    max_supply: Optional[int] = Field(default=None, ge=1, le=1_000_000)
    is_active: bool = True
    sort_order: int = 0


class MascotBackgroundRowIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=255)
    emoji: str = Field(default="🏟️", min_length=1, max_length=16)
    gradient: str = Field(default="#1f3b2d,#0b1410", max_length=64)
    rarity: str = "common"
    # Both 0 = free for everyone.
    coins_price: int = Field(default=0, ge=0, le=10_000_000)
    stars_price: int = Field(default=0, ge=0, le=100_000)
    max_supply: Optional[int] = Field(default=None, ge=1, le=1_000_000)
    is_active: bool = True
    sort_order: int = 0


class MascotGrantIn(BaseModel):
    user_id: int
