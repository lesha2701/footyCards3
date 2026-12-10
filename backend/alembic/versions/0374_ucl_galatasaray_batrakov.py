"""«Лига чемпионов»: Алексей Батраков (Галатасарай, 0373) rises to 85 —
common → epic (attack 87, defence 50, quick-sell 300 by 0360._sell); his
art moves to static/players/epic/.

Revision ID: 0374
Revises: 0373
"""
from alembic import op
import sqlalchemy as sa

revision = "0374"
down_revision = "0373"
branch_labels = None
depends_on = None

# (rating, attack, defence, rarity, sell)
NEW = (85, 87, 50, "epic", 300)
OLD = (77, 79, 50, "common", 65)


def _apply(values) -> None:
    rating, attack, defence, rarity, sell = values
    op.get_bind().execute(sa.text(
        "UPDATE players SET rating = :r, attack_rating = :a, defense_rating = :d, "
        "rarity = CAST(:rarity AS rarity_enum), quick_sell_price = :sell, image_path = :img, updated_at = now() "
        "WHERE image_path IN ('players/common/ucl_gal_batrakov.webp', 'players/epic/ucl_gal_batrakov.webp')"
    ), {"r": rating, "a": attack, "d": defence, "rarity": rarity, "sell": sell,
        "img": f"players/{rarity}/ucl_gal_batrakov.webp"})


def upgrade() -> None:
    _apply(NEW)


def downgrade() -> None:
    _apply(OLD)
