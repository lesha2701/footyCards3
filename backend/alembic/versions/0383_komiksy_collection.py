"""«Комиксы»: a new collection — 14 comic-book cards of football legends
(cover static/card_collections/komiksy.webp, art in
static/players/<rarity>/com_*.webp). Same rules as «Большое сердце» (0375,
0376) without the stories: main stat at most +2 over the overall, nothing
above 95, rarity and quick-sell price by rating, reward 3000 coins.

Only Неймар is live (active, drops from packs). The rest are announced as
«Скоро» (is_active = false, is_pack_droppable = false, coming_soon = true),
so the collection can't be completed before they are released from the
admin. Мбаппе has two comics (ПСЖ and Реал) — two designs.

Revision ID: 0383
Revises: 0382
"""
from alembic import op
import sqlalchemy as sa

revision = "0383"
down_revision = "0382"
branch_labels = None
depends_on = None

COLLECTION = "Комиксы"
DESCRIPTION = "Легенды футбола в комиксах. Собери все выпуски — получи награду."
COVER = "card_collections/komiksy.webp"
REWARD_COINS = 3000
SORT_ORDER = 1020

# name, art slug, position, country, club, rating, attack, defence, live
PLAYERS = (
    ("Неймар", "neymar", "LW", "Бразилия", "ПСЖ", 92, 94, 40, True),
    ("Криштиану Роналду", "ronaldo", "ST", "Португалия", "Реал Мадрид", 94, 95, 40, False),
    ("Лионель Месси", "messi", "RW", "Аргентина", "Барселона", 95, 95, 40, False),
    ("Килиан Мбаппе", "mbappe_psg", "ST", "Франция", "ПСЖ", 92, 94, 40, False),
    ("Килиан Мбаппе", "mbappe_real", "ST", "Франция", "Реал Мадрид", 93, 95, 40, False),
    ("Зинедин Зидан", "zidane", "CAM", "Франция", "Реал Мадрид", 94, 95, 60, False),
    ("Роналдиньо", "ronaldinho", "CAM", "Бразилия", "Барселона", 93, 95, 45, False),
    ("Франческо Тотти", "totti", "CAM", "Италия", "Рома", 92, 94, 50, False),
    ("Андрес Иньеста", "iniesta", "CM", "Испания", "Барселона", 92, 93, 70, False),
    ("Эрлинг Холанд", "haaland", "ST", "Норвегия", "Манчестер Сити", 92, 94, 45, False),
    ("Мохамед Салах", "salah", "RW", "Египет", "Ливерпуль", 91, 93, 45, False),
    ("Дидье Дрогба", "drogba", "ST", "Кот-д'Ивуар", "Челси", 91, 93, 50, False),
    ("Андрей Шевченко", "shevchenko", "ST", "Украина", "Милан", 91, 93, 45, False),
    ("Педри", "pedri", "CM", "Испания", "Барселона", 89, 90, 75, False),
)


def _rarity(rating: int) -> str:
    return "legendary" if rating >= 90 else "epic" if rating >= 85 else "rare" if rating >= 80 else "common"


def _sell(rating: int) -> int:
    if rating >= 90:
        return min(1500, 800 + (rating - 90) * 140)
    if rating >= 85:
        return 300 + (rating - 85) * 75
    if rating >= 80:
        return 100 + (rating - 80) * 25
    return 30 + (max(rating, 70) - 70) * 5


def _split(display_name: str) -> tuple[str, str]:
    parts = display_name.split(maxsplit=1)
    return parts[0], parts[1] if len(parts) > 1 else parts[0]


def _collection_id(conn):
    return conn.execute(sa.text("SELECT id FROM card_collections WHERE name = :n"), {"n": COLLECTION}).scalar()


def upgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is None:
        collection_id = conn.execute(sa.text(
            "INSERT INTO card_collections (name, description, image_path, is_active, sort_order, reward_coins, "
            "created_at, updated_at) VALUES (:n, :d, :img, true, :sort, :coins, now(), now()) RETURNING id"
        ), {"n": COLLECTION, "d": DESCRIPTION, "img": COVER, "sort": SORT_ORDER, "coins": REWARD_COINS}).scalar_one()

    for name, slug, position, country, club, rating, attack, defence, live in PLAYERS:
        assert max(rating, attack, defence) <= 95 and max(attack, defence) <= rating + 2, slug
        rarity = _rarity(rating)
        image = f"players/{rarity}/com_{slug}.webp"
        if conn.execute(sa.text(
            "SELECT 1 FROM players WHERE image_path = :img AND collection_id = :c"
        ), {"img": image, "c": collection_id}).first():
            continue
        first, last = _split(name)
        conn.execute(sa.text(
            "INSERT INTO players (first_name, last_name, display_name, rating, attack_rating, defense_rating, rarity, "
            "country, club, position, image_path, quick_sell_price, is_active, is_pack_droppable, coming_soon, "
            "collection_id, next_serial_number, next_club_serial_number, created_at, updated_at) "
            "VALUES (:first, :last, :name, :rating, :atk, :dfn, CAST(:rarity AS rarity_enum), :country, :club, "
            "CAST(:position AS position_enum), :image, :sell, :live, :live, :soon, :collection, 1, 1, now(), now())"
        ), {
            "first": first, "last": last, "name": name, "rating": rating, "atk": attack, "dfn": defence,
            "rarity": rarity, "country": country, "club": club, "position": position, "image": image,
            "sell": _sell(rating), "live": live, "soon": not live, "collection": collection_id,
        })


def downgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is None:
        return
    # Only designs nobody owns yet; owned cards and the collection stay then.
    conn.execute(sa.text(
        "DELETE FROM players p WHERE p.collection_id = :c "
        "AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.player_id = p.id)"
    ), {"c": collection_id})
    conn.execute(sa.text(
        "DELETE FROM card_collections c WHERE c.id = :c AND NOT EXISTS (SELECT 1 FROM players p WHERE p.collection_id = c.id)"
    ), {"c": collection_id})
