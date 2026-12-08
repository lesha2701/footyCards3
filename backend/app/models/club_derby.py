"""«Клубные матчи» (services/club_derby_service.py, docs/club-derby.md): twice
a week a club plays another club — «Матч Академии» (each member fields an
«Академия» card, a diamond or their «Воспитанник», one-on-one duels) and
«Матч сборных» (the members' «Мои игроки» as one XI). Members online tap to
support during the match.
"""
from datetime import date, datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import utcnow

KINDS = ("academy", "team")


class ClubDerbyWeek(Base):
    """Marks a week's matches of one kind as paired — the primary key makes a
    concurrent second pairing roll back."""

    __tablename__ = "club_derby_weeks"

    week_start: Mapped[date] = mapped_column(Date, primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ClubDerby(Base):
    """One weekly match: club A against club B (or a city NPC team when
    club_b_id is null; npc_name null too = a placeholder waiting for the
    pairing). Episodes / moments are resolved lazily once their window ends
    and stored in `episodes`; status scheduled → finished | cancelled."""

    __tablename__ = "club_derbies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)  # academy | team
    week_start: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    club_a_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False)
    club_b_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=True)
    npc_name: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    kickoff_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(12), default="scheduled", nullable=False)
    seed: Mapped[int] = mapped_column(Integer, nullable=False)
    # Fixed at kickoff. academy: [{a: slot, b: slot}] — a duel per pair;
    # team: {"a": [slot × XI], "b": [...]}. slot = {user_id|null, name, rating, …}.
    pairs: Mapped[Optional[object]] = mapped_column(JSON, nullable=True)
    episodes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    score_a: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    score_b: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reminded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("week_start", "kind", "club_a_id", name="uq_club_derby_week_a"),
        UniqueConstraint("week_start", "kind", "club_b_id", name="uq_club_derby_week_b"),
    )


class ClubDerbyEntry(Base):
    """A member's player for «Матч Академии»: an «Академия» path card, a
    diamond or their «Воспитанник». Snapshot in `player`; replaced until
    kickoff. («Матч сборных» needs no entries: the XI is the members' «Мои
    игроки», taken at kickoff.)"""

    __tablename__ = "club_derby_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    derby_id: Mapped[int] = mapped_column(ForeignKey("club_derbies.id", ondelete="CASCADE"), nullable=False, index=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)  # card | prospect
    ref_id: Mapped[int] = mapped_column(Integer, nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    player: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("derby_id", "user_id", name="uq_club_derby_entry_user"),)


class ClubDerbyTap(Base):
    """Support taps of an online member during one episode / moment."""

    __tablename__ = "club_derby_taps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    derby_id: Mapped[int] = mapped_column(ForeignKey("club_derbies.id", ondelete="CASCADE"), nullable=False, index=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    episode: Mapped[int] = mapped_column(Integer, nullable=False)
    taps: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    __table_args__ = (UniqueConstraint("derby_id", "user_id", "episode", name="uq_club_derby_tap"),)
