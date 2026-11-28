from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.enums import Rarity
from app.models.mixins import TimestampMixin


class Pack(TimestampMixin, Base):
    __tablename__ = "packs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    # Set only for packs that are purchased with Telegram Stars instead of
    # coins — such a pack's `price` is irrelevant/0 and the normal coin
    # purchase endpoint refuses it (see pack_service.open_pack).
    stars_price: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Extra rewards on top of the cards themselves — only meaningful for
    # Stars packs, granted once at delivery time (see
    # stars_payment_service.deliver_payment).
    bonus_coins: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    badge_id: Mapped[Optional[int]] = mapped_column(ForeignKey("badges.id", ondelete="SET NULL"), nullable=True)
    image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    card_count: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    guaranteed_min_rarity: Mapped[Optional[Rarity]] = mapped_column(
        Enum(Rarity, name="rarity_enum"), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    purchase_limit_per_user: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # At most this many per player per local day (e.g. «Легенда дня»); null = no limit.
    daily_limit_per_user: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    available_from: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    available_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Counts for the legendary pity (GameConfig.pity_packs) — off for a cheap
    # «all or nothing» pack that would otherwise be a legendary faucet.
    pity_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Fraction of this pack's card_count slots that roll a coach instead of
    # a player (independent per-slot coin flip, see
    # pack_service.roll_and_create_cards — mirrors ClubPack.coach_drop_chance
    # exactly). 0.0 (default) means every existing pack stays player-only
    # until an admin opts it in.
    coach_drop_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)
    # Same independent-per-slot coin-flip mechanism as coach_drop_chance, but for
    # stadiums — see pack_service.roll_and_create_cards. A slot can resolve to a
    # player, a coach, OR a stadium, never more than one (checked in that order).
    stadium_drop_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)
    # Same per-slot coin flip again, for card-skill tokens (checked after coach
    # and stadium on the same roll). Which skill and how many tokens comes from
    # the card_skills drop table (pack_drop_weight / pack_drop_quantity). 1.0
    # turns every slot into tokens — a dedicated "skill pack".
    skill_token_drop_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)
    # Which players a slot can drop (pack_service.pick_random_player):
    # "default" — every regular player, never a «Академия» card; "path" —
    # a diamond slot drops only «Академия» cards, other rarities stay
    # regular players (the «Академия» pack).
    player_pool: Mapped[str] = mapped_column(String(16), default="default", nullable=False)
    # Same per-slot roll once more, checked last: the slot drops a «Муза»
    # (muse_service.pick_random_muse, the slot's rarity; diamond → legendary)
    # instead of a footballer. The «Музы» pack has 0.1.
    muse_drop_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)
    # And after the Muses: the slot drops a «Житель города»
    # (town_service.pick_random_resident, the slot's rarity; diamond →
    # legendary). The «Жители» packs have 1.0 — residents only.
    resident_drop_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)
    # «Скаутский пак»: > 0 makes the player pick a collection before a paid
    # open; each footballer slot then comes from that collection with this
    # chance — at the rarity already rolled, so the odds of a legendary never
    # change (pack_service.focus_collections / _pick_focus_player).
    focus_chance: Mapped[float] = mapped_column(Numeric(5, 4), default=0.0, nullable=False)

    rarity_probabilities: Mapped[list["PackRarityProbability"]] = relationship(
        back_populates="pack", cascade="all, delete-orphan"
    )
    badge: Mapped[Optional["Badge"]] = relationship(lazy="joined")


class PackRarityProbability(Base):
    __tablename__ = "pack_rarity_probabilities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pack_id: Mapped[int] = mapped_column(ForeignKey("packs.id", ondelete="CASCADE"), nullable=False, index=True)
    rarity: Mapped[Rarity] = mapped_column(Enum(Rarity, name="rarity_enum"), nullable=False)
    probability: Mapped[float] = mapped_column(Numeric(6, 4), nullable=False)

    pack: Mapped["Pack"] = relationship(back_populates="rarity_probabilities")

    __table_args__ = (UniqueConstraint("pack_id", "rarity", name="uq_pack_rarity"),)


class PackOpening(Base):
    __tablename__ = "pack_openings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    pack_id: Mapped[int] = mapped_column(ForeignKey("packs.id", ondelete="CASCADE"), nullable=False, index=True)
    price_paid: Mapped[int] = mapped_column(Integer, nullable=False)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    cards: Mapped[list["PackOpeningCard"]] = relationship(back_populates="opening", cascade="all, delete-orphan")

    __table_args__ = (UniqueConstraint("user_id", "idempotency_key", name="uq_pack_opening_idem"),)


class PackOpeningCard(Base):
    __tablename__ = "pack_opening_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    opening_id: Mapped[int] = mapped_column(
        ForeignKey("pack_openings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Exactly one of these three is set per row — a pack slot resolves to a
    # player, a coach, OR a stadium (see pack_service.roll_and_create_cards's
    # per-slot coach_drop_chance/stadium_drop_chance coin flip), never more
    # than one, never neither. CASE-SUM CHECK (portable, no Postgres-only
    # functions) so the SQLite test suite enforces it too — mirrors
    # ck_club_pack_opening_card_exactly_one_kind exactly.
    user_card_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_cards.id", ondelete="CASCADE"), nullable=True, index=True
    )
    user_coach_card_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_coach_cards.id", ondelete="CASCADE"), nullable=True
    )
    user_stadium_card_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_stadium_cards.id", ondelete="CASCADE"), nullable=True
    )
    # A slot that rolled skill tokens: which skill and how many were granted
    # (the grant itself is a card_skill_ledger row, kind "grant_pack").
    skill_code: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("card_skills.code", ondelete="RESTRICT"), nullable=True
    )
    skill_token_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # A slot that dropped a «Муза» (the owned row; a repeat adds to its copies).
    user_muse_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_muses.id", ondelete="CASCADE"), nullable=True
    )
    # A slot that dropped a «Житель города» (the owned row; a repeat adds a copy).
    user_town_resident_id: Mapped[int | None] = mapped_column(
        ForeignKey("user_town_residents.id", ondelete="CASCADE"), nullable=True
    )
    is_new: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    opening: Mapped["PackOpening"] = relationship(back_populates="cards")

    __table_args__ = (
        CheckConstraint(
            "(CASE WHEN user_card_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN user_coach_card_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN user_stadium_card_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN skill_code IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN user_muse_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN user_town_resident_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="ck_pack_opening_card_exactly_one_kind",
        ),
        CheckConstraint(
            "(skill_code IS NULL AND skill_token_quantity IS NULL) OR "
            "(skill_code IS NOT NULL AND skill_token_quantity IS NOT NULL AND skill_token_quantity >= 1)",
            name="ck_pack_opening_card_skill_tokens",
        ),
    )


class StarsInvoice(TimestampMixin, Base):
    """One Telegram Stars purchase attempt — for a pack (`pack_id` set) or a
    direct coin top-up (`coins_amount` set), always exactly one of the two.
    Created (pending) when the Mini App asks for an invoice link, and
    completed once the bot relays Telegram's `successful_payment` update —
    see stars_payment_service.py. `payload_token` is what we hand Telegram as
    the invoice payload and get back verbatim in
    pre_checkout_query/successful_payment, so it's what ties an incoming
    payment back to this row; `telegram_payment_charge_id` is Telegram's own
    globally-unique payment id, recorded for idempotency and to support
    refunds later."""

    __tablename__ = "stars_invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    pack_id: Mapped[Optional[int]] = mapped_column(ForeignKey("packs.id", ondelete="CASCADE"), nullable=True)
    # Frozen at invoice-creation time (not recomputed from GameConfig at
    # delivery), so an admin changing the rate mid-purchase can't affect a
    # payment already in flight.
    coins_amount: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    payload_token: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    stars_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    # Telegram doesn't publish a max length for this id; real ones observed
    # in production run past 128 characters (unlike the shorter ids used in
    # tests), so this is sized generously rather than tightly.
    telegram_payment_charge_id: Mapped[Optional[str]] = mapped_column(String(255), unique=True, nullable=True)
    pack_opening_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("pack_openings.id", ondelete="SET NULL"), nullable=True
    )
    # Set together (never with pack_id or coins_amount) for a gift purchase —
    # the target gift set, chosen recipient and optional note, all frozen at
    # invoice-creation time. gift_id is filled in at delivery, once the Gift
    # row itself has been created (mirrors pack_opening_id above).
    gift_set_id: Mapped[Optional[int]] = mapped_column(ForeignKey("gift_sets.id", ondelete="CASCADE"), nullable=True)
    gift_recipient_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    gift_message: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    gift_id: Mapped[Optional[int]] = mapped_column(ForeignKey("gifts.id", ondelete="SET NULL"), nullable=True)
    # Set together for a wheel-spin Stars purchase (never with pack_id/
    # gift_set_id/coins_amount). wheel_spin_id is filled in at delivery,
    # once the WheelSpin row exists — mirrors pack_opening_id/gift_id above.
    is_wheel_spin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    wheel_spin_id: Mapped[Optional[int]] = mapped_column(ForeignKey("wheel_spins.id", ondelete="SET NULL"), nullable=True)
    # «Мой игрок» Stars purchase (never with the fields above): "training"
    # (one extra training) or "item:<lifestyle_item_id>". Delivered by
    # my_player_service.deliver_stars_purchase.
    my_player_purchase: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    # «21: Добавленное время» entry (never with the fields above): delivery
    # banks one paid entry — blackjack_service.deliver_stars_entry.
    is_blackjack_entry: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # «Академия»: one extra Card Arena attempt for this path card (never
    # with the fields above) — path_service.deliver_stars_attempt.
    path_user_card_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("user_cards.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # «Академия» building speed-up (never with the fields above): finishes
    # the construction of this wing/level — academy_service.deliver_speedup.
    academy_speedup: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    # Monetization products (never with the fields above) — see
    # shop_product_service: "calendar_catchup:<YYYY-MM-DD>", "club_pass",
    # "club_pass_renewal", "season_premium:<season_id>", "starter_offer",
    # "cosmetic:<cosmetic_id>".
    shop_product: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    # «Скаутский пак ⭐» (with pack_id): the collection picked at the invoice,
    # used at delivery (pack_service.resolve_focus checked it then).
    focus_collection_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("card_collections.id", ondelete="SET NULL"), nullable=True
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
