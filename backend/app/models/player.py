from typing import Optional

from sqlalchemy import Boolean, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.enums import Position, Rarity
from app.models.mixins import TimestampMixin


class Player(TimestampMixin, Base):
    __tablename__ = "players"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    first_name: Mapped[str] = mapped_column(String(64), nullable=False)
    last_name: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    # «Один футболист»: versions of one player share it (player_identity);
    # empty = the normalized display name.
    person_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)

    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    # Nullable: NULL means "not yet computed" for rows created before this
    # column existed — backend/app/backfill_player_stats.py fills those in.
    # New players always get a value at creation time (see admin_players.py).
    attack_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    defense_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rarity: Mapped[Rarity] = mapped_column(Enum(Rarity, name="rarity_enum"), nullable=False, index=True)
    country: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    club: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    position: Mapped[Position] = mapped_column(Enum(Position, name="position_enum"), nullable=False, index=True)

    image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    quick_sell_price: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Separate from is_active: a card can stay active (visible, tradeable,
    # usable in mini-games/collections) while being excluded from new pack
    # drops and the Wheel of Fortune's card_rarity prize (see
    # pack_service.pick_random_player) — e.g. a retired/limited card that
    # existing owners keep using.
    is_pack_droppable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    collection_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("card_collections.id", ondelete="SET NULL"), nullable=True
    )
    next_serial_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    next_club_serial_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Numbered edition («№37 из 100»): the most copies that will ever exist;
    # next_serial_number counts them. NULL = a regular card, no limit.
    edition_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # «Без отрицательной химии» (chemistry_service.compute_chemistry): his
    # links are never «none» and his match chemistry bonus never goes below
    # zero, in every mode that uses neighbour-link chemistry.
    chemistry_shield: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # «Большое сердце»: the real story behind the card — a short title for
    # the card and the text the album shows on the card's back. NULL = none.
    story_title: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    story_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # «Скоро»: announced but not released yet (is_active = false). It still
    # counts in its collection's album total and shows as a locked slot, so
    # the collection can't be completed before every card is out.
    coming_soon: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # «Академия» (services/path_service.py): set = this diamond design is a
    # path card with this talent (chosen by the admin); NULL = a regular card.
    path_talent_code: Mapped[Optional[str]] = mapped_column(
        String(32), ForeignKey("path_talents.code", ondelete="RESTRICT"), nullable=True, index=True
    )
    # Flank duels of the career (duel_service.STYLES): speed / technique /
    # power / reading. NULL = derived from the player (duel_service.style_of).
    duel_style: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    # Career character trait (career_morale_service.TRAITS); NULL = derived,
    # "none" = no trait.
    character_trait: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    @property
    def is_path(self) -> bool:
        return self.path_talent_code is not None

    cards: Mapped[list["UserCard"]] = relationship(back_populates="player")
    collection: Mapped[Optional["CardCollection"]] = relationship(back_populates="players", lazy="joined")

    __table_args__ = ()
