"""«Хрюкбол»: weekly leagues of players by divisions, with promotion and relegation.

Revision ID: 0390
Revises: 0389
Create Date: 2026-12-12
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0390"
down_revision: Union[str, None] = "0389"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "pigball_league_groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week", sa.String(10), nullable=False),
        sa.Column("tier", sa.Integer(), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("settled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_pigball_league_groups_week", "pigball_league_groups", ["week"])
    op.create_table(
        "pigball_league_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("pigball_league_groups.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("week", sa.String(10), nullable=False),
        sa.Column("tier", sa.Integer(), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("matches", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("place", sa.Integer(), nullable=True),
        sa.Column("move", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("prize", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("paid", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "week", name="uq_pigball_league_user_week"),
    )
    op.create_index("ix_pigball_league_members_group_id", "pigball_league_members", ["group_id"])
    op.create_index("ix_pigball_league_members_user_id", "pigball_league_members", ["user_id"])
    op.add_column("users", sa.Column("pigball_division", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("game_config", sa.Column("fergie_league_points", sa.Integer(), nullable=False, server_default="10"))
    op.add_column("game_config", sa.Column("fergie_league_group_size", sa.Integer(), nullable=False, server_default="20"))
    op.add_column("game_config", sa.Column("fergie_league_move_pct", sa.Integer(), nullable=False, server_default="20"))
    op.add_column("game_config", sa.Column("fergie_league_prize_coins", sa.Integer(), nullable=False, server_default="300"))


def downgrade() -> None:
    op.drop_column("game_config", "fergie_league_prize_coins")
    op.drop_column("game_config", "fergie_league_move_pct")
    op.drop_column("game_config", "fergie_league_group_size")
    op.drop_column("game_config", "fergie_league_points")
    op.drop_column("users", "pigball_division")
    op.drop_index("ix_pigball_league_members_user_id", "pigball_league_members")
    op.drop_index("ix_pigball_league_members_group_id", "pigball_league_members")
    op.drop_table("pigball_league_members")
    op.drop_index("ix_pigball_league_groups_week", "pigball_league_groups")
    op.drop_table("pigball_league_groups")
