"""«Джентльмены»: a new collection — 21 footballers of style and class
(cover static/card_collections/dzhentlmeny.webp, art in
static/players/<rarity>/gent_*.webp). The usual rules: main stat at most +2
over the overall, nothing above 95, rarity and quick-sell price by rating
(0360._sell), reward 3000 coins. Live at once (active, dropping from packs)
but kept out of the «Скаутский пак» (scout_enabled = false).

Дэвид Бекхэм is a numbered edition of 50 copies (Player.edition_size).

Revision ID: 0392
Revises: 0391
"""
from alembic import op
import sqlalchemy as sa

revision = "0392"
down_revision = "0391"
branch_labels = None
depends_on = None

COLLECTION = "Джентльмены"
DESCRIPTION = "Стиль, класс и безупречные манеры — на поле и за его пределами. Собери всех джентльменов — получи награду."
COVER = "card_collections/dzhentlmeny.webp"
REWARD_COINS = 3000
SORT_ORDER = 1030

# name, art slug, position, country, club, rating, attack, defence
PLAYERS = (
    ("Паоло Мальдини", "maldini", "LB", "Италия", "Милан", 94, 70, 95),
    ("Кака", "kaka", "CAM", "Бразилия", "Милан", 93, 95, 50),
    ("Андреа Пирло", "pirlo", "CM", "Италия", "Милан", 92, 93, 70),
    ("Андрей Шевченко", "shevchenko", "ST", "Украина", "Милан", 92, 94, 45),
    ("Дэвид Бекхэм", "beckham", "RM", "Англия", "Манчестер Юнайтед", 91, 93, 60),
    ("Эрик Кантона", "cantona", "ST", "Франция", "Манчестер Юнайтед", 91, 93, 50),
    ("Фернандо Редондо", "redondo", "CDM", "Аргентина", "Реал Мадрид", 90, 75, 92),
    ("Хавьер Дзанетти", "zanetti", "RB", "Аргентина", "Интер", 90, 80, 92),
    ("Хаби Алонсо", "xabi_alonso", "CDM", "Испания", "Реал Мадрид", 90, 82, 92),
    ("Давид Вилья", "villa", "ST", "Испания", "Барселона", 90, 92, 40),
    ("Эрнан Креспо", "crespo", "ST", "Аргентина", "Интер", 89, 91, 40),
    ("Диего Форлан", "forlan", "ST", "Уругвай", "Атлетико Мадрид", 88, 90, 45),
    ("Димитар Бербатов", "berbatov", "ST", "Болгария", "Манчестер Юнайтед", 88, 90, 45),
    ("Юрий Джоркаефф", "djorkaeff", "CAM", "Франция", "Интер", 88, 90, 50),
    ("Дарио Срна", "srna", "RB", "Хорватия", "Шахтёр", 87, 82, 89),
    ("Давид Жинола", "ginola", "LW", "Франция", "Ньюкасл", 87, 89, 45),
    ("Клаудио Маркизио", "marchisio", "CM", "Италия", "Ювентус", 86, 87, 82),
    ("Оливье Жиру", "giroud", "ST", "Франция", "Челси", 86, 88, 50),
    ("Микель Артета", "arteta", "CM", "Испания", "Арсенал", 85, 86, 78),
    ("Валентин Белькевич", "belkevich", "CAM", "Беларусь", "Динамо Киев", 84, 86, 60),
    ("Роке Санта Крус", "santa_cruz", "ST", "Парагвай", "Бавария", 84, 86, 45),
)

# slug -> edition size
EDITIONS = {"beckham": 50}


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
            "scout_enabled, created_at, updated_at) VALUES (:n, :d, :img, true, :sort, :coins, false, now(), now()) "
            "RETURNING id"
        ), {"n": COLLECTION, "d": DESCRIPTION, "img": COVER, "sort": SORT_ORDER, "coins": REWARD_COINS}).scalar_one()
    else:
        conn.execute(sa.text("UPDATE card_collections SET scout_enabled = false WHERE id = :c"), {"c": collection_id})

    for name, slug, position, country, club, rating, attack, defence in PLAYERS:
        assert max(rating, attack, defence) <= 95 and max(attack, defence) <= rating + 2, slug
        rarity = _rarity(rating)
        image = f"players/{rarity}/gent_{slug}.webp"
        if conn.execute(sa.text(
            "SELECT 1 FROM players WHERE image_path = :img AND collection_id = :c"
        ), {"img": image, "c": collection_id}).first():
            continue
        first, last = _split(name)
        conn.execute(sa.text(
            "INSERT INTO players (first_name, last_name, display_name, rating, attack_rating, defense_rating, rarity, "
            "country, club, position, image_path, quick_sell_price, is_active, is_pack_droppable, collection_id, "
            "edition_size, next_serial_number, next_club_serial_number, created_at, updated_at) "
            "VALUES (:first, :last, :name, :rating, :atk, :dfn, CAST(:rarity AS rarity_enum), :country, :club, "
            "CAST(:position AS position_enum), :image, :sell, true, true, :collection, :edition, 1, 1, now(), now())"
        ), {
            "first": first, "last": last, "name": name, "rating": rating, "atk": attack, "dfn": defence,
            "rarity": rarity, "country": country, "club": club, "position": position, "image": image,
            "sell": _sell(rating), "collection": collection_id, "edition": EDITIONS.get(slug),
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
