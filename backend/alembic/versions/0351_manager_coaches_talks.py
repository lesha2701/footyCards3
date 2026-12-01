"""«Менеджер»: the coach market and users' coach careers (manager_coaches),
«Переговоры» over contracts (manager_negotiations) and the clauses a
user's player agreed to (manager_contracts.terms).

Revision ID: 0351
Revises: 0350
"""
import sqlalchemy as sa
from alembic import op

revision = "0351"
down_revision = "0350"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("manager_contracts", sa.Column("terms", sa.JSON(), nullable=True))
    op.add_column("manager_npc", sa.Column("terms", sa.JSON(), nullable=True))
    op.create_table(
        "manager_coaches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(8), nullable=False, server_default="npc"),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, unique=True),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("trait", sa.String(16), nullable=False),
        sa.Column("reputation", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("seasons", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("titles", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("club_id", sa.Integer(), sa.ForeignKey("manager_clubs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("wage", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("seasons_left", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("terms", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("orders", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("stats", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("history", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("seeking", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("market_key", sa.String(10), nullable=True),
        sa.Column("hired_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("uq_manager_coaches_club", "manager_coaches", ["club_id"], unique=True,
                    postgresql_where=sa.text("club_id IS NOT NULL"))
    op.create_table(
        "manager_negotiations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("club_id", sa.Integer(), sa.ForeignKey("manager_clubs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject", sa.String(8), nullable=False),
        sa.Column("ref_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="open"),
        sa.Column("turn", sa.String(8), nullable=False, server_default="other"),
        sa.Column("round", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("terms", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("ask", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("hidden", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("history", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("mood", sa.Integer(), nullable=False, server_default="60"),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_manager_negotiations_club_id", "manager_negotiations", ["club_id"])
    op.create_index("ix_manager_negotiations_user_id", "manager_negotiations", ["user_id"])
    op.create_index("ix_manager_negotiations_status", "manager_negotiations", ["status"])


def downgrade() -> None:
    op.drop_table("manager_negotiations")
    op.drop_index("uq_manager_coaches_club", table_name="manager_coaches")
    op.drop_table("manager_coaches")
    op.drop_column("manager_npc", "terms")
    op.drop_column("manager_contracts", "terms")
