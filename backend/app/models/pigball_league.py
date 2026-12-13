from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import utcnow


class PigballLeagueGroup(Base):
    """«Хрюкбол»: one week's group of a division (services/pigball_league_service.py).
    Players join it with their first match of the week, up to `fergie_league_group_size`;
    `settled` marks the week closed for it (places, promotion and relegation written)."""

    __tablename__ = "pigball_league_groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    week: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    tier: Mapped[int] = mapped_column(Integer, nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    settled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PigballLeagueMember(Base):
    """A player in a week's group: his points, and once the week is settled his place,
    the move (+1 up, −1 down, 0 stays) and the prize (paid when he claims it)."""

    __tablename__ = "pigball_league_members"
    __table_args__ = (UniqueConstraint("user_id", "week", name="uq_pigball_league_user_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("pigball_league_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    week: Mapped[str] = mapped_column(String(10), nullable=False)
    tier: Mapped[int] = mapped_column(Integer, nullable=False)
    points: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    matches: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    place: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    move: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    prize: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # When he last scored: of two on the same points, the one who got there first is higher.
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
