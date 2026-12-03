"""«Мой игрок»: a portrait drawn to order for Telegram Stars — the orders
(the player's wishes and optional photo, kept in the DB, not in the public
static folder), the portrait on the card, the price (500 ⭐) and the weekly
limit on game_config, and two notification types (the player's «готово» and
the admins' «новый заказ»).

Revision ID: 0353
Revises: 0352
Create Date: 2026-12-03
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0353"
down_revision: Union[str, None] = "0352"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE notification_type_enum ADD VALUE IF NOT EXISTS 'my_player_portrait'")
        op.execute("ALTER TYPE notification_type_enum ADD VALUE IF NOT EXISTS 'my_player_portrait_order'")
    op.add_column("game_config", sa.Column("my_player_portrait_stars", sa.Integer(), nullable=False, server_default="500"))
    op.add_column("game_config", sa.Column("my_player_portrait_weekly_limit", sa.Integer(), nullable=False, server_default="10"))
    op.add_column("my_players", sa.Column("portrait_path", sa.String(255), nullable=True))
    op.create_table(
        "my_player_portrait_orders",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("wishes", sa.String(500), nullable=False, server_default=""),
        sa.Column("photo", sa.LargeBinary(), nullable=True),
        sa.Column("stars", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("week", sa.String(8), nullable=True),
        sa.Column("payload_token", sa.String(64), nullable=True),
        sa.Column("image_path", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_my_player_portrait_orders_user_id", "my_player_portrait_orders", ["user_id"])
    op.create_index("ix_my_player_portrait_orders_status", "my_player_portrait_orders", ["status"])
    op.create_index("ix_my_player_portrait_orders_week", "my_player_portrait_orders", ["week"])


def downgrade() -> None:
    op.drop_table("my_player_portrait_orders")
    op.drop_column("my_players", "portrait_path")
    op.drop_column("game_config", "my_player_portrait_weekly_limit")
    op.drop_column("game_config", "my_player_portrait_stars")
