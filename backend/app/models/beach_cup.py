from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import utcnow


class BeachCup(Base):
    """One «Пляжный ЧМ» (services/beach_cup_service.py): the player's national
    team through the groups and the knockout. One a week — the unique pair
    (user, week) is what holds it; the draw, the results and the match being
    played live in `state`."""

    __tablename__ = "beach_cups"
    __table_args__ = (UniqueConstraint("user_id", "week", name="uq_beach_cups_user_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # The ISO week it was started in ("2026-W50").
    week: Mapped[str] = mapped_column(String(10), nullable=False)
    team: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active", index=True)  # active | done
    # 1 the champion, 2 the finalist, 3 a semi-finalist, 5 a quarter-finalist, 9 out in the group.
    place: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    reward_coins: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    state: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
