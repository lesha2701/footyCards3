"""«Портрет на заказ»: the price 400 ⭐ instead of 500 (an admin-set price stays).

Revision ID: 0371
Revises: 0370
"""
import sqlalchemy as sa
from alembic import op

revision = "0371"
down_revision = "0370"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("game_config", "my_player_portrait_stars", server_default="400")
    op.execute(sa.text("UPDATE game_config SET my_player_portrait_stars = 400 WHERE my_player_portrait_stars = 500"))


def downgrade() -> None:
    op.alter_column("game_config", "my_player_portrait_stars", server_default="500")
    op.execute(sa.text("UPDATE game_config SET my_player_portrait_stars = 500 WHERE my_player_portrait_stars = 400"))
