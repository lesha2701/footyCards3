"""«Наполеоновские войны»: the completion reward becomes 6000 coins plus the
coin «Скаутский пак» (slug scout, 0344). A gifted pack opens at once
(pack_service.grant_bonus_pack_opening) — with no collection chosen, so it
rolls the scout pack's rarities as a regular card.

Revision ID: 0362
Revises: 0361
"""
from alembic import op
import sqlalchemy as sa

revision = "0362"
down_revision = "0361"
branch_labels = None
depends_on = None

COLLECTION = "Наполеоновские войны"


def upgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE card_collections SET reward_coins = 6000, "
        "reward_pack_id = (SELECT id FROM packs WHERE slug = 'scout'), updated_at = now() WHERE name = :n"
    ), {"n": COLLECTION})


def downgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE card_collections SET reward_coins = 5000, reward_pack_id = NULL, updated_at = now() WHERE name = :n"
    ), {"n": COLLECTION})
