"""«Карьера тренера» × «Менеджер»: a career season a user-coach plays with
the squad of the president's club he coaches (career_participants.manager_club_id).

Revision ID: 0352
Revises: 0351
"""
import sqlalchemy as sa
from alembic import op

revision = "0352"
down_revision = "0351"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("career_participants", sa.Column(
        "manager_club_id", sa.Integer(), sa.ForeignKey("manager_clubs.id", ondelete="SET NULL"), nullable=True,
    ))


def downgrade() -> None:
    op.drop_column("career_participants", "manager_club_id")
