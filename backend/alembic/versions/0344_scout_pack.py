"""«Скаутский пак»: the player picks a collection, each footballer slot comes
from it with packs.focus_chance (40%) — at the rarity already rolled, so the
legendary odds stay the regular ones. The pack copies the rarity table and
card count of «Premium Pack» (slug premium) and costs ×1.4 of it, rounded to
50 coins; without that pack it falls back to the seed's numbers. Everything is
editable in Админка → Паки.

Revision ID: 0344
Revises: 0343
"""
from alembic import op
import sqlalchemy as sa

revision = "0344"
down_revision = "0343"
branch_labels = None
depends_on = None

SLUG = "scout"
NAME = "Скаутский пак"
DESCRIPTION = "Выбери коллекцию — скаут ищет её игроков: каждая карта с шансом 40% из неё."
FOCUS = 0.4
PRICE_K = 1.4
FALLBACK = {"price": 350, "card_count": 5, "guaranteed": "rare", "sort_order": 2,
            "probabilities": {"common": 0.45, "rare": 0.35, "epic": 0.17, "legendary": 0.03}}


def upgrade() -> None:
    op.add_column("packs", sa.Column("focus_chance", sa.Numeric(5, 4), nullable=False, server_default="0"))
    conn = op.get_bind()
    if conn.execute(sa.text("SELECT 1 FROM packs WHERE slug = :s"), {"s": SLUG}).first():
        return
    base = conn.execute(sa.text(
        "SELECT id, price, card_count, guaranteed_min_rarity, sort_order FROM packs WHERE slug = 'premium'"
    )).first()
    if base is not None:
        probabilities = {str(r): float(p) for r, p in conn.execute(sa.text(
            "SELECT rarity, probability FROM pack_rarity_probabilities WHERE pack_id = :p"
        ), {"p": base.id}).all()}
        price, card_count, guaranteed, sort_order = base.price, base.card_count, base.guaranteed_min_rarity, base.sort_order
    if base is None or not probabilities:
        probabilities = FALLBACK["probabilities"]
        price, card_count = FALLBACK["price"], FALLBACK["card_count"]
        guaranteed, sort_order = FALLBACK["guaranteed"], FALLBACK["sort_order"]
    pack_id = conn.execute(sa.text(
        "INSERT INTO packs (slug, name, description, image_path, price, card_count, guaranteed_min_rarity, is_active, "
        "sort_order, pity_enabled, coach_drop_chance, stadium_drop_chance, skill_token_drop_chance, player_pool, "
        "muse_drop_chance, resident_drop_chance, focus_chance, created_at, updated_at) "
        "VALUES (:slug, :name, :descr, :img, :price, :count, CAST(:guaranteed AS rarity_enum), true, :sort, true, 0, 0, 0, 'default', "
        "0, 0, :focus, now(), now()) RETURNING id"
    ), {
        "slug": SLUG, "name": NAME, "descr": DESCRIPTION, "img": f"packs/{SLUG}.webp",
        "price": max(50, round(price * PRICE_K / 50) * 50), "count": card_count, "guaranteed": guaranteed,
        "sort": sort_order, "focus": FOCUS,
    }).scalar_one()
    for rarity, probability in probabilities.items():
        conn.execute(sa.text(
            "INSERT INTO pack_rarity_probabilities (pack_id, rarity, probability) VALUES (:p, CAST(:r AS rarity_enum), :v)"
        ), {"p": pack_id, "r": rarity, "v": probability})


def downgrade() -> None:
    op.execute("DELETE FROM packs WHERE slug = 'scout'")
    op.drop_column("packs", "focus_chance")
