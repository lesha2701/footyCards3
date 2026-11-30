from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import utcnow


class WinterWallet(Base):
    """«❄️ Зимняя сказка»: a player's snowflakes for one event (`event_key`,
    e.g. "winter-2026") — a balance of its own, never coins. Mutated only
    under the user's row lock (wallet_service.lock_user_for_update)."""

    __tablename__ = "winter_wallets"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    event_key: Mapped[str] = mapped_column(String(32), primary_key=True)
    flakes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    earned_total: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Snowflakes from games are capped per local day.
    games_day: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    games_flakes_today: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class WinterLedger(Base):
    """Every snowflake in or out, plus each shop purchase and each opened
    calendar door. A non-null `ref_key` is unique per player — that is what
    makes a retried purchase, a door («door:<key>:<n>») and a task / chest /
    boss drop pay once."""

    __tablename__ = "winter_ledger"
    __table_args__ = (UniqueConstraint("user_id", "ref_key", name="uq_winter_ledger_user_ref"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    event_key: Mapped[str] = mapped_column(String(32), nullable=False)
    # game / task / chest / boss / door / shop / admin
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    delta: Mapped[int] = mapped_column(Integer, nullable=False)
    balance_after: Mapped[int] = mapped_column(Integer, nullable=False)
    ref_key: Mapped[Optional[str]] = mapped_column(String(96), nullable=True)
    item_code: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    details: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
