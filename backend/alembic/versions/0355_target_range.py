"""«Точно в цель»: the game type, users' hourly/daily counters and best score,
and the GameConfig settings (daily rewarded runs, points per coin, coin cap).

Revision ID: 0355
Revises: 0354
Create Date: 2026-12-04
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0355"
down_revision: Union[str, None] = "0354"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE game_type_enum ADD VALUE IF NOT EXISTS 'target_range'")
    op.add_column("users", sa.Column("range_rewarded_attempts_today", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("range_attempts_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("range_hourly_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("range_hour_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("range_best_score", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("game_config", sa.Column("range_daily_limit", sa.Integer(), nullable=False, server_default="3"))
    op.add_column("game_config", sa.Column("range_points_per_coin", sa.Integer(), nullable=False, server_default="5"))
    op.add_column("game_config", sa.Column("range_max_coins", sa.Integer(), nullable=False, server_default="150"))


def downgrade() -> None:
    for column in ("range_max_coins", "range_points_per_coin", "range_daily_limit"):
        op.drop_column("game_config", column)
    for column in ("range_best_score", "range_hour_started_at", "range_hourly_attempts",
                   "range_attempts_reset_at", "range_rewarded_attempts_today"):
        op.drop_column("users", column)
    # Postgres can't drop one enum value: 'target_range' stays in game_type_enum.
