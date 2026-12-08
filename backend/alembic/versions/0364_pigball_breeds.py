"""«Хрюкбол»: paid players for Telegram Stars — the wolf cubs (9 ⭐), «Лючия» (99 ⭐) and
«Пеналду» (199 ⭐), each bought once; the user's bought ones.

Revision ID: 0364
Revises: 0363
Create Date: 2026-12-08
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0364"
down_revision: Union[str, None] = "0363"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("fergie_wolf_stars", sa.Integer(), nullable=False, server_default="9"))
    op.add_column("game_config", sa.Column("fergie_girl_stars", sa.Integer(), nullable=False, server_default="99"))
    op.add_column("game_config", sa.Column("fergie_penaldo_stars", sa.Integer(), nullable=False, server_default="199"))
    op.add_column("users", sa.Column("fergie_breeds", sa.String(length=64), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("users", "fergie_breeds")
    op.drop_column("game_config", "fergie_penaldo_stars")
    op.drop_column("game_config", "fergie_girl_stars")
    op.drop_column("game_config", "fergie_wolf_stars")
