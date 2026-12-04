"""«Хрюкбол» (code `fergie`): its own hourly cap of rewarded matches instead of
the shared one (2), a rewarded match bought for Telegram Stars (1 ⭐, no cap on
how many) and the bank of bought matches on the user.

Revision ID: 0354
Revises: 0353
Create Date: 2026-12-04
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0354"
down_revision: Union[str, None] = "0353"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_hourly_limit", sa.Integer(), nullable=False, server_default="2"))
    op.add_column("game_config", sa.Column("fergie_extra_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("users", sa.Column("fergie_bonus_matches", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "fergie_bonus_matches")
    op.drop_column("game_config", "fergie_extra_stars")
    op.drop_column("game_config", "fergie_hourly_limit")
