"""«Комиксы» go fully live for a limited time: every card of the collection
is active and drops from packs — until 25.12 inclusive (Moscow), after which
the collection drops nothing more and the album keeps it as an archive.

New card_collections.available_until (pack_service.collection_drops_open,
collection_service.drop_window). The collection stays out of the
«Скаутский пак» (scout_enabled = false).

Revision ID: 0395
Revises: 0394
"""
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "0395"
down_revision = "0394"
branch_labels = None
depends_on = None

COLLECTION = "Комиксы"
UNTIL = datetime(2026, 12, 25, 21, 0, tzinfo=timezone.utc)  # 26.12 00:00 по Москве


def upgrade() -> None:
    op.add_column("card_collections", sa.Column("available_until", sa.DateTime(timezone=True), nullable=True))
    conn = op.get_bind()
    conn.execute(sa.text(
        "UPDATE card_collections SET available_until = :u, scout_enabled = false, "
        "is_active = true, updated_at = now() WHERE name = :c"
    ), {"u": UNTIL, "c": COLLECTION})
    conn.execute(sa.text(
        "UPDATE players SET is_active = true, is_pack_droppable = true, coming_soon = false, updated_at = now() "
        "WHERE collection_id = (SELECT id FROM card_collections WHERE name = :c)"
    ), {"c": COLLECTION})


def downgrade() -> None:
    op.drop_column("card_collections", "available_until")
