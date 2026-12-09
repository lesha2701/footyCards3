"""«Хрюкбол»: «Мишки» — polar bears with the super «Холодильник», 149 ⭐ forever.

Revision ID: 0369
Revises: 0368
Create Date: 2026-12-09
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0369"
down_revision: Union[str, None] = "0368"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_bear_stars", sa.Integer(), nullable=False, server_default="149"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_bear_stars")
