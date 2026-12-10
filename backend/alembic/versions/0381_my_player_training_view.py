"""«Мой игрок»: training in 3D (default) or 2D — the player's choice, and a
count of runs played each way.

Revision ID: 0381
Revises: 0380
"""
import sqlalchemy as sa
from alembic import op

revision = "0381"
down_revision = "0380"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("my_players", sa.Column("training_view", sa.String(8), nullable=False, server_default="3d"))
    op.add_column("my_players", sa.Column("trainings_3d", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("my_players", sa.Column("trainings_2d", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("my_players", "trainings_2d")
    op.drop_column("my_players", "trainings_3d")
    op.drop_column("my_players", "training_view")
