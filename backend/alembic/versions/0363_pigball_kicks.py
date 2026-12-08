"""«Хрюкбол»: «Удар с ноги» sold for Telegram Stars (1 ⭐ apiece) — the user's bought
kicks and how many a match may take.

Revision ID: 0363
Revises: 0362
Create Date: 2026-12-08
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0363"
down_revision: Union[str, None] = "0362"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_kick_stars", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("game_config", sa.Column("fergie_kicks_per_match", sa.Integer(), nullable=False, server_default="2"))
    op.add_column("users", sa.Column("fergie_kicks", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("users", "fergie_kicks")
    op.drop_column("game_config", "fergie_kicks_per_match")
    op.drop_column("game_config", "fergie_kick_stars")
