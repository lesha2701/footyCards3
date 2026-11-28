"""The coin «Скаутский пак» (slug scout) leaves the legendary pity: a 1-card
pack for 3000 coins would otherwise guarantee a legendary every pity_packs ×
3000 coins. Stars packs now count for the pity (pack_service.pity_eligible),
the «Скаутский пак ⭐» among them.

Revision ID: 0345
Revises: 0344
"""
from alembic import op

revision = "0345"
down_revision = "0344"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE packs SET pity_enabled = false WHERE slug = 'scout'")


def downgrade() -> None:
    op.execute("UPDATE packs SET pity_enabled = true WHERE slug = 'scout'")
