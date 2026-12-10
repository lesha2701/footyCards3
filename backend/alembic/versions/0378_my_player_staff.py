"""«Мой игрок»: «Личный штаб» and training routine

Revision ID: 0378
Revises: 0377
"""
import sqlalchemy as sa
from alembic import op

revision = "0378"
down_revision = "0377"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE transaction_type_enum ADD VALUE IF NOT EXISTS 'my_player_staff'")
    op.add_column("my_players", sa.Column("routine", sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("game_config", sa.Column("my_player_staff", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    op.drop_column("game_config", "my_player_staff")
    op.drop_column("my_players", "routine")
