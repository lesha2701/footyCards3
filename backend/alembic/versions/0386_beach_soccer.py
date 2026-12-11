"""«Пляжный футбол»: the game type, users' hourly/daily counters of rewarded
matches and the bank of matches bought for Stars, the GameConfig settings (the
fee for a match, the caps, the Stars price of one more, the prizes of «Пляжный
ЧМ») and the weekly cups (`beach_cups`, one per user and ISO week).

Revision ID: 0386
Revises: 0385
Create Date: 2026-12-11
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0386"
down_revision: Union[str, None] = "0385"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE game_type_enum ADD VALUE IF NOT EXISTS 'beach'")
    op.add_column("users", sa.Column("beach_rewarded_attempts_today", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("beach_attempts_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("beach_hourly_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("beach_hour_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("beach_bonus_matches", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("game_config", sa.Column("beach_match_coins", sa.Integer(), nullable=False, server_default="150"))
    op.add_column("game_config", sa.Column("beach_daily_limit", sa.Integer(), nullable=False, server_default="5"))
    op.add_column("game_config", sa.Column("beach_hourly_limit", sa.Integer(), nullable=False, server_default="2"))
    op.add_column("game_config", sa.Column("beach_extra_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("game_config", sa.Column("beach_cup_prize_first", sa.Integer(), nullable=False, server_default="2000"))
    op.add_column("game_config", sa.Column("beach_cup_prize_second", sa.Integer(), nullable=False, server_default="1000"))
    op.add_column("game_config", sa.Column("beach_cup_prize_other", sa.Integer(), nullable=False, server_default="500"))
    op.create_table(
        "beach_cups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("week", sa.String(10), nullable=False),
        sa.Column("team", sa.String(3), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("place", sa.Integer(), nullable=True),
        sa.Column("reward_coins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("state", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "week", name="uq_beach_cups_user_week"),
    )
    op.create_index("ix_beach_cups_user_id", "beach_cups", ["user_id"])
    op.create_index("ix_beach_cups_status", "beach_cups", ["status"])
    op.create_index("ix_beach_cups_created_at", "beach_cups", ["created_at"])


def downgrade() -> None:
    op.drop_table("beach_cups")
    for column in ("beach_cup_prize_other", "beach_cup_prize_second", "beach_cup_prize_first",
                   "beach_extra_stars", "beach_hourly_limit", "beach_daily_limit", "beach_match_coins"):
        op.drop_column("game_config", column)
    for column in ("beach_bonus_matches", "beach_hour_started_at", "beach_hourly_attempts",
                   "beach_attempts_reset_at", "beach_rewarded_attempts_today"):
        op.drop_column("users", column)
    # Postgres can't drop one enum value: 'beach' stays in game_type_enum.
