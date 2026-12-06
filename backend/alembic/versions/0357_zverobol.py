"""«Зверобол»: the game type, users' hourly/daily counters of rewarded matches
the bank of matches bought for Stars and the GameConfig settings (the fee for
a match, the daily and hourly caps, the Stars price of one more).

Revision ID: 0357
Revises: 0356
Create Date: 2026-12-06
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0357"
down_revision: Union[str, None] = "0356"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE game_type_enum ADD VALUE IF NOT EXISTS 'zverobol'")
    op.add_column("users", sa.Column("zverobol_rewarded_attempts_today", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("zverobol_attempts_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("zverobol_hourly_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("zverobol_hour_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("game_config", sa.Column("zverobol_match_coins", sa.Integer(), nullable=False, server_default="150"))
    op.add_column("game_config", sa.Column("zverobol_daily_limit", sa.Integer(), nullable=False, server_default="5"))
    op.add_column("game_config", sa.Column("zverobol_hourly_limit", sa.Integer(), nullable=False, server_default="2"))
    op.add_column("game_config", sa.Column("zverobol_extra_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("users", sa.Column("zverobol_bonus_matches", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "zverobol_bonus_matches")
    for column in ("zverobol_extra_stars", "zverobol_hourly_limit", "zverobol_daily_limit", "zverobol_match_coins"):
        op.drop_column("game_config", column)
    for column in ("zverobol_hour_started_at", "zverobol_hourly_attempts",
                   "zverobol_attempts_reset_at", "zverobol_rewarded_attempts_today"):
        op.drop_column("users", column)
    # Postgres can't drop one enum value: 'zverobol' stays in game_type_enum.
