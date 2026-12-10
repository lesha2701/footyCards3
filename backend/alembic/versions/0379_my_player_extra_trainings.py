"""«Мой игрок»: extra trainings — at most 2 a day, 400 coins or 20 ⭐.

Revision ID: 0379
Revises: 0378
"""
import sqlalchemy as sa
from alembic import op

revision = "0379"
down_revision = "0378"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("game_config", "my_player_extra_trainings_max", server_default="2")
    op.alter_column("game_config", "my_player_extra_training_coins", server_default="400")
    op.alter_column("game_config", "my_player_extra_training_stars", server_default="20")
    op.execute(sa.text(
        "UPDATE game_config SET my_player_extra_trainings_max = 2, my_player_extra_training_coins = 400, "
        "my_player_extra_training_stars = 20"
    ))


def downgrade() -> None:
    op.alter_column("game_config", "my_player_extra_trainings_max", server_default="3")
    op.alter_column("game_config", "my_player_extra_training_coins", server_default="300")
    op.alter_column("game_config", "my_player_extra_training_stars", server_default="15")
    op.execute(sa.text(
        "UPDATE game_config SET my_player_extra_trainings_max = 3, my_player_extra_training_coins = 300, "
        "my_player_extra_training_stars = 15"
    ))
