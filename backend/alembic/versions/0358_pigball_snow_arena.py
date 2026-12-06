"""«Хрюкбол»: the snowy ground sold for Telegram Stars (49 ⭐, once) and the
paid grounds a user owns.

Revision ID: 0358
Revises: 0357
Create Date: 2026-12-06
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0358"
down_revision: Union[str, None] = "0357"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_snow_arena_stars", sa.Integer(), nullable=False, server_default="49"))
    op.add_column("users", sa.Column("fergie_arenas", sa.String(length=64), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("users", "fergie_arenas")
    op.drop_column("game_config", "fergie_snow_arena_stars")
