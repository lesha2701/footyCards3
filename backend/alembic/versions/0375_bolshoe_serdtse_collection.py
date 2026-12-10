"""«Большое сердце»: a new collection — 10 footballers known for their
charity (cover static/card_collections/bolshoe-serdtse.webp, art in
static/players/<rarity>/bs_*.webp). Same rules as «Наполеоновские войны»
(0360–0362): main stat at most +2 over the overall, nothing above 95,
rarity by rating, quick-sell price by rating, reward 6000 coins plus the
coin «Скаутский пак».

Only Джермейн Дефо is live (active, drops from packs). The rest are added
switched off (is_active = false, is_pack_droppable = false) — five with art,
four still without (image_path NULL) — to be released later from the admin.

Revision ID: 0375
Revises: 0374
"""
from alembic import op
import sqlalchemy as sa

revision = "0375"
down_revision = "0374"
branch_labels = None
depends_on = None

COLLECTION = "Большое сердце"
DESCRIPTION = "Герои не только на поле. Собери всех, у кого большое сердце, — получи награду."
COVER = "card_collections/bolshoe-serdtse.webp"
REWARD_COINS = 6000
SORT_ORDER = 1010

# name, story, art slug (None = no art yet), position, country, club, rating, attack, defence, live
PLAYERS = (
    ("Джермейн Дефо", "Настоящий друг", "defoe", "ST", "Англия", "Сандерленд", 88, 90, 45, True),
    ("Садио Мане", "Надежда целой деревни", "mane", "LW", "Сенегал", "Ливерпуль", 90, 92, 50, False),
    ("Дарио Срна", "Мандарины надежды", "srna", "RB", "Хорватия", "Шахтёр", 88, 80, 90, False),
    ("Месут Озил", "23 маленькие надежды", "ozil", "CAM", "Германия", "Арсенал", 90, 92, 50, False),
    ("Маркус Рэшфорд", "Никто не останется голодным", "rashford", "LW", "Англия", "Манчестер Юнайтед", 87, 89, 45, False),
    ("Мохамед Салах", "Защитник слабых", "salah", "RW", "Египет", "Ливерпуль", 92, 94, 48, False),
    ("Симон Кьер", "Настоящий капитан", None, "CB", "Дания", "Милан", 87, 60, 89, False),
    ("Джеймс Макклин", "Тепло среди зимы", None, "LM", "Ирландия", "Сандерленд", 82, 84, 60, False),
    ("Рис Джеймс", "Доброволец", None, "RB", "Англия", "Челси", 87, 82, 89, False),
    ("Бен Фостер", "Рождественское чудо", None, "GK", "Англия", "Уотфорд", 84, 40, 86, False),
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
            "reward_pack_id, created_at, updated_at) VALUES (:n, :d, :img, true, :sort, :coins, "
            "(SELECT id FROM packs WHERE slug = 'scout'), now(), now()) RETURNING id"
        ), {"n": COLLECTION, "d": DESCRIPTION, "img": COVER, "sort": SORT_ORDER, "coins": REWARD_COINS}).scalar_one()

    for name, _story, slug, position, country, club, rating, attack, defence, live in PLAYERS:
        assert max(rating, attack, defence) <= 95 and max(attack, defence) <= rating + 2, name
        if conn.execute(sa.text(
            "SELECT 1 FROM players WHERE display_name = :n AND collection_id = :c"
        ), {"n": name, "c": collection_id}).first():
            continue
        rarity = _rarity(rating)
        first, last = _split(name)
        conn.execute(sa.text(
            "INSERT INTO players (first_name, last_name, display_name, rating, attack_rating, defense_rating, rarity, "
            "country, club, position, image_path, quick_sell_price, is_active, is_pack_droppable, collection_id, "
            "next_serial_number, next_club_serial_number, created_at, updated_at) "
            "VALUES (:first, :last, :name, :rating, :atk, :dfn, CAST(:rarity AS rarity_enum), :country, :club, "
            "CAST(:position AS position_enum), :image, :sell, :live, :live, :collection, 1, 1, now(), now())"
        ), {
            "first": first, "last": last, "name": name, "rating": rating, "atk": attack, "dfn": defence,
            "rarity": rarity, "country": country, "club": club, "position": position,
            "image": f"players/{rarity}/bs_{slug}.webp" if slug else None, "sell": _sell(rating),
            "live": live, "collection": collection_id,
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
