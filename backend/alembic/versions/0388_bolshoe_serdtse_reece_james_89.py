"""«Большое сердце»: Рис Джеймс rises to 89 (still epic) — defence 91 (main
stat at most +2), attack 82, quick-sell 600 (0360._sell).

Revision ID: 0388
Revises: 0387
"""
from alembic import op
import sqlalchemy as sa

revision = "0388"
down_revision = "0387"
branch_labels = None
depends_on = None

IMAGE = "players/epic/bs_reece_james.webp"


def _set(rating: int, attack: int, defence: int, sell: int) -> None:
    op.get_bind().execute(sa.text(
        "UPDATE players SET rating = :r, attack_rating = :a, defense_rating = :d, quick_sell_price = :s, "
        "updated_at = now() WHERE image_path = :img"
    ), {"r": rating, "a": attack, "d": defence, "s": sell, "img": IMAGE})


def upgrade() -> None:
    _set(89, 82, 91, 600)


def downgrade() -> None:
    _set(87, 82, 89, 450)
