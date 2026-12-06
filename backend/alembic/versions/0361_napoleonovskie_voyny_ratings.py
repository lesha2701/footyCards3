"""«Наполеоновские войны»: ratings raised by the admin after 0360. Attack and
defence follow (main stat at most +2, nothing above 95) and so does the
quick-sell price (0360._sell). Марио Гётце rises to 92 — epic → legendary,
his art moves to static/players/legendary/.

Revision ID: 0361
Revises: 0360
"""
from alembic import op
import sqlalchemy as sa

revision = "0361"
down_revision = "0360"
branch_labels = None
depends_on = None

# slug: (new rating, attack, defence, rarity, sell), (old rating, attack, defence, rarity, sell)
CHANGES = {
    "henry": ((92, 94, 48, "legendary", 1080), (94, 95, 50, "legendary", 1360)),
    "buffon": ((93, 30, 95, "legendary", 1220), (94, 30, 95, "legendary", 1360)),
    "casillas": ((93, 28, 95, "legendary", 1220), (92, 28, 94, "legendary", 1080)),
    "neuer": ((93, 35, 95, "legendary", 1220), (92, 35, 94, "legendary", 1080)),
    "beckham": ((92, 94, 60, "legendary", 1080), (90, 92, 60, "legendary", 800)),
    "cech": ((94, 25, 95, "legendary", 1360), (90, 25, 92, "legendary", 800)),
    "van_dijk": ((93, 60, 95, "legendary", 1220), (90, 60, 92, "legendary", 800)),
    "bale": ((93, 95, 50, "legendary", 1220), (90, 92, 50, "legendary", 800)),
    "gotze": ((92, 94, 55, "legendary", 1080), (86, 88, 55, "epic", 375)),
    "mata": ((88, 90, 52, "epic", 525), (85, 87, 52, "epic", 300)),
}


def _apply(which: int) -> None:
    conn = op.get_bind()
    for slug, values in CHANGES.items():
        rating, attack, defence, rarity, sell = values[which]
        conn.execute(sa.text(
            "UPDATE players SET rating = :r, attack_rating = :a, defense_rating = :d, "
            "rarity = CAST(:rarity AS rarity_enum), quick_sell_price = :sell, image_path = :img, updated_at = now() "
            "WHERE image_path IN ('players/legendary/nap_' || :slug || '.webp', 'players/epic/nap_' || :slug || '.webp')"
        ), {"r": rating, "a": attack, "d": defence, "rarity": rarity, "sell": sell,
            "img": f"players/{rarity}/nap_{slug}.webp", "slug": slug})


def upgrade() -> None:
    _apply(0)


def downgrade() -> None:
    _apply(1)
