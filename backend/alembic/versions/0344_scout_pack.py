"""«Скаутский пак»: the player picks a collection, the card comes from it with
packs.focus_chance (30%) — at the rarity already rolled, so the legendary
odds stay the pack's own. One card: rare 50% / epic 40% / legendary 10% (no
commons: the collections hold 80+ cards, a common slot would leave the scout
nothing to find). Two packs: 3000 coins and 25 ⭐; a Stars purchase keeps the
picked collection on stars_invoices.focus_collection_id. Everything is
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

DESCRIPTION = "Одна карта. Выбери коллекцию — скаут ищет её игроков: шанс 30%, что карта будет из неё."
IMAGE = "packs/scout.webp"
FOCUS = 0.3
ODDS = (("rare", 0.5), ("epic", 0.4), ("legendary", 0.1))
# slug, name, coins price, stars price, sort order
PACKS = (
    ("scout", "Скаутский пак", 3000, None, 6),
    ("scout-stars", "Скаутский пак ⭐", 0, 25, 7),
)


def upgrade() -> None:
    op.add_column("packs", sa.Column("focus_chance", sa.Numeric(5, 4), nullable=False, server_default="0"))
    op.add_column("stars_invoices", sa.Column(
        "focus_collection_id", sa.Integer(), sa.ForeignKey("card_collections.id", ondelete="SET NULL"), nullable=True,
    ))
    conn = op.get_bind()
    for slug, name, price, stars, sort in PACKS:
        if conn.execute(sa.text("SELECT 1 FROM packs WHERE slug = :s"), {"s": slug}).first():
            continue
        pack_id = conn.execute(sa.text(
            "INSERT INTO packs (slug, name, description, image_path, price, stars_price, card_count, "
            "guaranteed_min_rarity, is_active, sort_order, pity_enabled, coach_drop_chance, stadium_drop_chance, "
            "skill_token_drop_chance, player_pool, muse_drop_chance, resident_drop_chance, focus_chance, "
            "created_at, updated_at) "
            "VALUES (:slug, :name, :descr, :img, :price, :stars, 1, 'rare', true, :sort, true, 0, 0, 0, 'default', "
            "0, 0, :focus, now(), now()) RETURNING id"
        ), {"slug": slug, "name": name, "descr": DESCRIPTION, "img": IMAGE, "price": price, "stars": stars,
            "sort": sort, "focus": FOCUS}).scalar_one()
        for rarity, probability in ODDS:
            conn.execute(sa.text(
                "INSERT INTO pack_rarity_probabilities (pack_id, rarity, probability) "
                "VALUES (:p, CAST(:r AS rarity_enum), :v)"
            ), {"p": pack_id, "r": rarity, "v": probability})


def downgrade() -> None:
    op.execute("DELETE FROM packs WHERE slug IN ('scout', 'scout-stars')")
    op.drop_column("stars_invoices", "focus_collection_id")
    op.drop_column("packs", "focus_chance")
