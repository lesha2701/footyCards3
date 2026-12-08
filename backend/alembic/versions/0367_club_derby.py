"""«Клубные матчи»: twice a week club against club — «Матч Академии» and
«Матч сборных» (club_derby_service). The Elo on the clubs row, the matches,
the academy entries and the support taps. Numbers live in
game_config.club_derby (club_derby_service.DEFAULTS fill what is not stored).

Revision ID: 0367
Revises: 0366
Create Date: 2026-12-08
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0367"
down_revision: Union[str, None] = "0366"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _id():
    return sa.Column("id", sa.Integer(), primary_key=True)


def _club():
    return sa.Column("club_id", sa.Integer(), sa.ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False)


def _user():
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


def _derby():
    return sa.Column("derby_id", sa.Integer(), sa.ForeignKey("club_derbies.id", ondelete="CASCADE"), nullable=False)


def _created():
    return sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE notification_type_enum ADD VALUE IF NOT EXISTS 'club_derby'")
    op.add_column("clubs", sa.Column("derby_rating", sa.Integer(), nullable=False, server_default="1000"))
    op.add_column("game_config", sa.Column("club_derby", sa.JSON(), nullable=False, server_default="{}"))

    op.create_table(
        "club_derby_weeks",
        sa.Column("week_start", sa.Date(), primary_key=True),
        sa.Column("kind", sa.String(12), primary_key=True),
        _created(),
    )
    op.create_table(
        "club_derbies", _id(),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("club_a_id", sa.Integer(), sa.ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("club_b_id", sa.Integer(), sa.ForeignKey("clubs.id", ondelete="CASCADE"), nullable=True),
        sa.Column("npc_name", sa.String(64), nullable=True),
        sa.Column("kickoff_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(12), nullable=False, server_default="scheduled"),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("pairs", sa.JSON(), nullable=True),
        sa.Column("episodes", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("score_a", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("score_b", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reminded", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        _created(),
        sa.UniqueConstraint("week_start", "kind", "club_a_id", name="uq_club_derby_week_a"),
        sa.UniqueConstraint("week_start", "kind", "club_b_id", name="uq_club_derby_week_b"),
    )
    op.create_index("ix_club_derbies_week_start", "club_derbies", ["week_start"])
    op.create_index("ix_club_derbies_kickoff_at", "club_derbies", ["kickoff_at"])

    op.create_table(
        "club_derby_entries", _id(), _derby(), _club(), _user(),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("ref_id", sa.Integer(), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("player", sa.JSON(), nullable=False, server_default="{}"),
        _created(),
        sa.UniqueConstraint("derby_id", "user_id", name="uq_club_derby_entry_user"),
    )
    op.create_index("ix_club_derby_entries_derby_id", "club_derby_entries", ["derby_id"])

    op.create_table(
        "club_derby_taps", _id(), _derby(), _club(), _user(),
        sa.Column("episode", sa.Integer(), nullable=False),
        sa.Column("taps", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("derby_id", "user_id", "episode", name="uq_club_derby_tap"),
    )
    op.create_index("ix_club_derby_taps_derby_id", "club_derby_taps", ["derby_id"])


def downgrade() -> None:
    for table in ("club_derby_taps", "club_derby_entries", "club_derbies", "club_derby_weeks"):
        op.drop_table(table)
    op.drop_column("game_config", "club_derby")
    op.drop_column("clubs", "derby_rating")
    # The 'club_derby' value stays in notification_type_enum: PostgreSQL can't drop an enum value.
