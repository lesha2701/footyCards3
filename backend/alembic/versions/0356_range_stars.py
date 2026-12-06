"""«Мимолёт»: a rewarded run bought for Telegram Stars (1 ⭐, no cap on how
many) and the bank of bought runs on the user.

Revision ID: 0356
Revises: 0355
Create Date: 2026-12-05
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0356"
down_revision: Union[str, None] = "0355"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("range_extra_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("users", sa.Column("range_bonus_runs", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "range_bonus_runs")
    op.drop_column("game_config", "range_extra_stars")
