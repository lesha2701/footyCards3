"""«Карьера игрока»: key moments in the player's cup ties (Лига чемпионов,
сборная) — GameConfig.player_career_cup_moments.

Revision ID: 0372
Revises: 0371
"""
import sqlalchemy as sa
from alembic import op

revision = "0372"
down_revision = "0371"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("game_config", sa.Column("player_career_cup_moments", sa.Integer(), nullable=False, server_default="3"))


def downgrade() -> None:
    op.drop_column("game_config", "player_career_cup_moments")
