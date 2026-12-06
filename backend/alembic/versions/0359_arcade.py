"""«Аркада 4 на 4»: the game type, users' hourly/daily counters of rewarded matches
the bank of matches bought for Stars and the GameConfig settings (the fee for
a match, the daily and hourly caps, the Stars price of one more).

Revision ID: 0359
Revises: 0358
Create Date: 2026-12-06
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0359"
down_revision: Union[str, None] = "0358"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE game_type_enum ADD VALUE IF NOT EXISTS 'arcade'")
    op.add_column("users", sa.Column("arcade_rewarded_attempts_today", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("arcade_attempts_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("arcade_hourly_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("arcade_hour_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("game_config", sa.Column("arcade_match_coins", sa.Integer(), nullable=False, server_default="150"))
    op.add_column("game_config", sa.Column("arcade_daily_limit", sa.Integer(), nullable=False, server_default="5"))
    op.add_column("game_config", sa.Column("arcade_hourly_limit", sa.Integer(), nullable=False, server_default="2"))
    op.add_column("game_config", sa.Column("arcade_extra_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("users", sa.Column("arcade_bonus_matches", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "arcade_bonus_matches")
    for column in ("arcade_extra_stars", "arcade_hourly_limit", "arcade_daily_limit", "arcade_match_coins"):
        op.drop_column("game_config", column)
    for column in ("arcade_hour_started_at", "arcade_hourly_attempts",
                   "arcade_attempts_reset_at", "arcade_rewarded_attempts_today"):
        op.drop_column("users", column)
    # Postgres can't drop one enum value: 'arcade' stays in game_type_enum.
