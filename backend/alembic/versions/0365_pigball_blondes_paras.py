"""«Хрюкбол»: the blondes (49 ⭐) and the paratroopers (99 ⭐) sold like the other paid players.

Revision ID: 0365
Revises: 0364
Create Date: 2026-12-08
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0365"
down_revision: Union[str, None] = "0364"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_blonde_stars", sa.Integer(), nullable=False, server_default="49"))
    op.add_column("game_config", sa.Column("fergie_para_stars", sa.Integer(), nullable=False, server_default="99"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_para_stars")
    op.drop_column("game_config", "fergie_blonde_stars")
