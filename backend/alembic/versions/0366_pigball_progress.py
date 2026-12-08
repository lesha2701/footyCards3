"""«Хрюкбол»: progress (super-goal counters, tasks by player, the league and its cup, the daily
trial of a paid player, skins) and the numbers for it; «Вся банда» and the New Year hats.

Revision ID: 0366
Revises: 0365
Create Date: 2026-12-08
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0366"
down_revision: Union[str, None] = "0365"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("fergie_progress", sa.JSON(), nullable=True))
    op.add_column("game_config", sa.Column("fergie_gang_pct", sa.Integer(), nullable=False, server_default="70"))
    op.add_column("game_config", sa.Column("fergie_xmas_stars", sa.Integer(), nullable=False, server_default="49"))
    op.add_column("game_config", sa.Column("fergie_cup_coins", sa.Integer(), nullable=False, server_default="300"))
    op.add_column("game_config", sa.Column("fergie_task_coins", sa.Integer(), nullable=False, server_default="50"))
    op.add_column("game_config", sa.Column("fergie_trial_matches", sa.Integer(), nullable=False, server_default="1"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_trial_matches")
    op.drop_column("game_config", "fergie_task_coins")
    op.drop_column("game_config", "fergie_cup_coins")
    op.drop_column("game_config", "fergie_xmas_stars")
    op.drop_column("game_config", "fergie_gang_pct")
    op.drop_column("users", "fergie_progress")
