"""«Менеджер»: «Скаутская миссия» — the scout's trips and his finds.

A find signs like a filial alumnus (`manager_alumni` row with source
"scout" and no filial), so the alumni's squad entry, career curve, wages
and market serve both; `tempo` / `trait` are the scout find's own.

Revision ID: 0346
Revises: 0345
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0346"
down_revision: Union[str, None] = "0345"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("manager_alumni", "filial_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("manager_alumni", sa.Column("source", sa.String(8), nullable=False, server_default="filial"))
    op.add_column("manager_alumni", sa.Column("tempo", sa.String(8), nullable=True))
    op.add_column("manager_alumni", sa.Column("trait", sa.String(16), nullable=True))
    op.add_column("manager_alumni", sa.Column("scout_club_id", sa.Integer(), nullable=True))
    op.create_index("ix_manager_alumni_scout_club_id", "manager_alumni", ["scout_club_id"])
    op.create_table(
        "manager_scout_trips",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("club_id", sa.Integer(), sa.ForeignKey("manager_clubs.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("season_key", sa.String(10), nullable=False, index=True),
        sa.Column("region", sa.String(24), nullable=False),
        sa.Column("country", sa.String(32), nullable=False),
        sa.Column("line", sa.String(4), nullable=False),
        sa.Column("profile", sa.String(8), nullable=False),
        sa.Column("length", sa.String(8), nullable=False),
        sa.Column("cost", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(10), nullable=False, server_default="travel"),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("report", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("manager_scout_trips")
    op.drop_index("ix_manager_alumni_scout_club_id", table_name="manager_alumni")
    for col in ("scout_club_id", "trait", "tempo", "source"):
        op.drop_column("manager_alumni", col)
    op.alter_column("manager_alumni", "filial_id", existing_type=sa.Integer(), nullable=False)
