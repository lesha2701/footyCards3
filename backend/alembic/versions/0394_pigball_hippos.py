"""«Хрюкбол»: «Бегемоты» — hippos with the super «Пук», 149 ⭐ forever.

Revision ID: 0394
Revises: 0393
Create Date: 2026-12-18
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0394"
down_revision: Union[str, None] = "0393"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_hippo_stars", sa.Integer(), nullable=False, server_default="149"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_hippo_stars")
