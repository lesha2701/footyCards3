"""«Задание талисмана»: one ask a local day (services/mascot_service.py).

The mascot_daily_quests table ((user, day) unique: one quest a day, paid
once), its GameConfig switch and reward numbers, and the transaction type.

Revision ID: 0347
Revises: 0346
"""
from alembic import op
import sqlalchemy as sa

revision = "0347"
down_revision = "0346"
branch_labels = None
depends_on = None

CONFIG = [
    ("mascot_quest_enabled", sa.Boolean(), sa.true()),
    ("mascot_quest_xp_multiplier", sa.Integer(), "2"),
    ("mascot_quest_coins", sa.Integer(), "100"),
]


def upgrade() -> None:
    op.execute("ALTER TYPE transaction_type_enum ADD VALUE IF NOT EXISTS 'mascot_quest_coins'")
    op.create_table(
        "mascot_daily_quests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("quest_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("mode", sa.String(32), nullable=True),
        sa.Column("user_mascot_id", sa.Integer(), sa.ForeignKey("user_mascots.id", ondelete="SET NULL"), nullable=True),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("coins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "quest_date", name="uq_mascot_daily_quests_user_day"),
    )
    for name, type_, default in CONFIG:
        op.add_column("game_config", sa.Column(name, type_, nullable=False, server_default=default))


def downgrade() -> None:
    for name, _type, _default in CONFIG:
        op.drop_column("game_config", name)
    op.drop_table("mascot_daily_quests")
    # transaction_type_enum keeps 'mascot_quest_coins' (Postgres cannot drop an enum value).
