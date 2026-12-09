"""«Хрюкбол»: «Вся банда» at a fixed price (249 ⭐ for the whole set).

Revision ID: 0368
Revises: 0367
Create Date: 2026-12-09
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0368"
down_revision: Union[str, None] = "0367"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_gang_stars", sa.Integer(), nullable=False, server_default="249"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_gang_stars")
