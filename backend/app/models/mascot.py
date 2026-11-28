"""«Талисманы»: the player's pets, see services/mascot_service.py.

  * MascotSpecies — the catalog (fox cub, owl goalkeeper, baby dragon, …):
    rarity, price (coins and/or Stars, or a free starter pick), an optional
    limited edition (`max_supply`, `sold_count` bumped under a row lock) and
    `bonus_pct` that raises the level bonus of this species.
  * UserMascot — a mascot the player owns: one row per (user, species),
    level/xp, the outfits it wears and the lazy growth bookkeeping.
    `is_active` marks the one shown on the profile (partial unique index).
  * MascotFood — treats that add XP at once (coins or Stars).
  * MascotOutfit — cosmetic items worn in a slot (hat, scarf, boots, …);
    owned by the player (UserMascotOutfit), worn by any of his mascots.
  * MascotDailyCare — the once-a-day «Позаботиться» (XP + level coins);
    the (user, day) unique key is the idempotency guarantee.
  * MascotFeeding — every feeding; (user, purchase_key) makes coin feeding
    idempotent, (user, day) rows count the daily coin-feeding limit.
"""
from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.mixins import TimestampMixin, utcnow


class MascotSpecies(TimestampMixin, Base):
    __tablename__ = "mascot_species"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    # Shown when there is no uploaded image.
    emoji: Mapped[str] = mapped_column(String(16), nullable=False, default="🐾")
    image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    rarity: Mapped[str] = mapped_column(String(16), nullable=False, default="common")
    # A free first pick (only while the player owns no mascot).
    is_starter: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 0 = not sold for that currency.
    coins_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stars_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # +N% to this species' level bonus (daily coins).
    bonus_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_supply: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    sold_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class UserMascot(Base):
    __tablename__ = "user_mascots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("mascot_species.id", ondelete="CASCADE"), nullable=False)
    nickname: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    # XP inside the current level.
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # coins | stars | starter | admin
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="coins")
    serial_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # {slot: outfit_id} — outfits the player owns.
    outfit: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    # Lazy growth: logins counted up to this local day, games up to this moment.
    login_synced_day: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    games_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Games already turned into XP on `games_day` (the daily cap).
    games_day: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    games_counted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_care_day: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    species: Mapped[MascotSpecies] = relationship(lazy="joined")

    __table_args__ = (
        UniqueConstraint("user_id", "species_id", name="uq_user_mascots_user_species"),
        Index(
            "uq_user_mascots_one_active", "user_id", unique=True,
            postgresql_where=text("is_active"), sqlite_where=text("is_active = 1"),
        ),
    )


class MascotFood(TimestampMixin, Base):
    __tablename__ = "mascot_foods"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    emoji: Mapped[str] = mapped_column(String(16), nullable=False, default="🍖")
    image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    coins_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stars_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class MascotOutfit(TimestampMixin, Base):
    __tablename__ = "mascot_outfits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    emoji: Mapped[str] = mapped_column(String(16), nullable=False, default="🎩")
    image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    # head | neck | body | feet | extra (mascot_service.SLOTS)
    slot: Mapped[str] = mapped_column(String(16), nullable=False, default="head")
    rarity: Mapped[str] = mapped_column(String(16), nullable=False, default="common")
    coins_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stars_price: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_supply: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    sold_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class UserMascotOutfit(Base):
    __tablename__ = "user_mascot_outfits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    outfit_id: Mapped[int] = mapped_column(ForeignKey("mascot_outfits.id", ondelete="CASCADE"), nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="coins")
    serial_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    outfit: Mapped[MascotOutfit] = relationship(lazy="joined")

    __table_args__ = (UniqueConstraint("user_id", "outfit_id", name="uq_user_mascot_outfits_once"),)


class MascotDailyCare(Base):
    __tablename__ = "mascot_daily_cares"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    care_date: Mapped[date] = mapped_column(Date, nullable=False)
    user_mascot_id: Mapped[Optional[int]] = mapped_column(ForeignKey("user_mascots.id", ondelete="SET NULL"), nullable=True)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    coins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("user_id", "care_date", name="uq_mascot_daily_cares_user_day"),)


class MascotFeeding(Base):
    __tablename__ = "mascot_feedings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    user_mascot_id: Mapped[Optional[int]] = mapped_column(ForeignKey("user_mascots.id", ondelete="SET NULL"), nullable=True)
    food_id: Mapped[Optional[int]] = mapped_column(ForeignKey("mascot_foods.id", ondelete="SET NULL"), nullable=True)
    feed_date: Mapped[date] = mapped_column(Date, nullable=False)
    # coins | stars | admin
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    purchase_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "purchase_key", name="uq_mascot_feedings_purchase_key"),
        Index("ix_mascot_feedings_user_day", "user_id", "feed_date"),
    )
