"""«Мои заметки» (note_service): a player's own reminders on the home
screen — free text, or tied to a footballer (closes itself once the player
owns him) or to a game page. An optional reminder is sent by the bot."""
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.mixins import utcnow


class UserNote(Base):
    __tablename__ = "user_notes"
    __table_args__ = (Index("ix_user_notes_due", "remind_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    text: Mapped[str] = mapped_column(String(120), nullable=False)
    # "text" | "card" (player_id) | "mode" (route).
    kind: Mapped[str] = mapped_column(String(8), nullable=False, default="text")
    player_id: Mapped[Optional[int]] = mapped_column(ForeignKey("players.id", ondelete="CASCADE"), nullable=True)
    route: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    remind_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    reminded_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    done_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # True when a card note closed itself because the footballer arrived.
    found: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    player = relationship("Player", lazy="joined")
