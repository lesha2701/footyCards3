"""«Хрюкбол»: «Ниндзя» with the super «Цепь», 149 ⭐ forever.

Revision ID: 0370
Revises: 0369
Create Date: 2026-12-09
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0370"
down_revision: Union[str, None] = "0369"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_ninja_stars", sa.Integer(), nullable=False, server_default="149"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_ninja_stars")
