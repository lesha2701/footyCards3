from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, CheckConstraint, DateTime, Enum, ForeignKey, Index, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.enums import ClubJoinRequestStatus, ClubLogoShape, ClubRole, ClubType
from app.models.mixins import utcnow


class Club(Base):
    __tablename__ = "clubs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    club_type: Mapped[ClubType] = mapped_column(Enum(ClubType, name="club_type_enum"), nullable=False)
    logo_shape: Mapped[ClubLogoShape] = mapped_column(
        Enum(ClubLogoShape, name="club_logo_shape_enum"), nullable=False
    )
    # Hex color string, e.g. "#3B82F6" — validated by ClubCreate/ClubUpdate schemas, not here.
    logo_color: Mapped[str] = mapped_column(String(16), nullable=False)
    # Emblem constructor (club_emblem_service): each one needs its catalog item
    # unlocked; null = not used. logo_outline_thin is a free variant of an outline.
    logo_color2: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    logo_pattern: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    logo_symbol: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    logo_letters: Mapped[Optional[str]] = mapped_column(String(3), nullable=True)
    logo_outline: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    logo_outline_thin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    logo_effect: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    captain_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    # Permanent, unique deep-link token — see club_service.join_by_invite.
    invite_code: Mapped[str] = mapped_column(String(16), unique=True, nullable=False, index=True)
    budget: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cups_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    stars_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_tournament_applied_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    founded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    # Soft-disband marker: set instead of hard-deleting the Club row when the club has ever
    # participated in a tournament (TournamentClub/TournamentMatch/TournamentClubStanding all
    # FK to clubs.id with ON DELETE CASCADE — hard-deleting would silently destroy that
    # tournament's history for every other club that ever played against it). A club with no
    # tournament history is still hard-deleted exactly as before — see club_service.leave_club.
    is_disbanded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Captain's switch: only captain / vice-captain / treasurer may spend the
    # budget (otherwise assistants may too) — club_service.can_spend_budget.
    budget_treasurer_only: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # «Лига клубов» division: 0 Бронза, 1 Серебро, 2 Золото (club_league_service).
    league_division: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # «Клубные войны» Elo rating — wars pair clubs closest by it (club_war_service).
    war_rating: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    # «Звёзды клуба»: Telegram Stars patrons put into the club (club_treasury_service);
    # budget spenders buy the club's Stars goods (emblem layers) from it.
    # Not to be confused with stars_count (tournament stars).
    star_balance: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # «Клубные матчи» (club_derby_service): the Elo both weekly matches pair by.
    derby_rating: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)

    __table_args__ = (
        CheckConstraint("budget >= 0", name="ck_clubs_budget_non_negative"),
        CheckConstraint("star_balance >= 0", name="ck_clubs_star_balance_non_negative"),
    )


class ClubMember(Base):
    __tablename__ = "club_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False, index=True)
    # unique=True is what enforces "a user is in at most one club" at the DB level.
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    role: Mapped[ClubRole] = mapped_column(Enum(ClubRole, name="club_role_enum"), default=ClubRole.member, nullable=False)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    # Captain-controlled per-member opt-out for the personal match reward every member gets
    # (see tournament_simulation_service._credit_personal_match_rewards) — the captain can turn
    # this off for a specific member (e.g. an inactive player who shouldn't get a free reward).
    # Applies to any member row, including assistants and the captain's own row.
    personal_reward_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # «Стена клуба»: posts after this are unread for the member (club_wall_service).
    wall_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ClubJoinRequest(Base):
    __tablename__ = "club_join_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    club_id: Mapped[int] = mapped_column(ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    status: Mapped[ClubJoinRequestStatus] = mapped_column(
        Enum(ClubJoinRequestStatus, name="club_join_request_status_enum"),
        default=ClubJoinRequestStatus.pending, nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        # Only one *pending* request per (club, user) — re-requesting after a
        # rejection is allowed, this just stops a duplicate pending row.
        Index(
            "uq_club_join_request_pending", "club_id", "user_id", unique=True,
            postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'"),
        ),
    )
