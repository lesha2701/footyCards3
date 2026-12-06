"""«Наполеоновские войны»: a new collection — 64 footballers as soldiers of
the Napoleonic era (cover static/card_collections/napoleonovskie-voyny.webp,
art in static/players/<rarity>/nap_*.webp). Main stat at most 2 above the
overall, nothing above 95; rarity by rating (90+ legendary, 85–89 epic,
80–84 rare, below common). Quick-sell grows with the rating inside each
rarity (_sell).

Revision ID: 0360
Revises: 0359
"""
from alembic import op
import sqlalchemy as sa

revision = "0360"
down_revision = "0359"
branch_labels = None
depends_on = None

COLLECTION = "Наполеоновские войны"
DESCRIPTION = "Гусары, гренадеры и кирасиры идут в атаку. Собери всю армию — получи награду."
COVER = "card_collections/napoleonovskie-voyny.webp"
REWARD_COINS = 5000
SORT_ORDER = 1000

# name, art slug, position, country, club, rating, attack, defence
PLAYERS = (
    ("Тьерри Анри", "henry", "ST", "Франция", "Арсенал", 94, 95, 50),
    ("Джанлуиджи Буффон", "buffon", "GK", "Италия", "Ювентус", 94, 30, 95),
    ("Андреа Пирло", "pirlo", "CM", "Италия", "Милан", 92, 92, 74),
    ("Икер Касильяс", "casillas", "GK", "Испания", "Реал Мадрид", 92, 28, 94),
    ("Мануэль Нойер", "neuer", "GK", "Германия", "Бавария", 92, 35, 94),
    ("Лука Модрич", "modric", "CM", "Хорватия", "Реал Мадрид", 92, 93, 75),
    ("Роберт Левандовски", "lewandowski", "ST", "Польша", "Бавария", 92, 94, 45),
    ("Серхио Рамос", "ramos", "CB", "Испания", "Реал Мадрид", 91, 68, 93),
    ("Дидье Дрогба", "drogba", "ST", "Кот-д'Ивуар", "Челси", 91, 93, 50),
    ("Уэйн Руни", "rooney", "ST", "Англия", "Манчестер Юнайтед", 91, 93, 60),
    ("Арьен Роббен", "robben", "RW", "Нидерланды", "Бавария", 91, 93, 45),
    ("Франк Рибери", "ribery", "LW", "Франция", "Бавария", 91, 93, 52),
    ("Кларенс Зеедорф", "seedorf", "CM", "Нидерланды", "Милан", 90, 90, 85),
    ("Рой Кин", "keane", "CDM", "Ирландия", "Манчестер Юнайтед", 90, 72, 92),
    ("Бастиан Швайнштайгер", "schweinsteiger", "CM", "Германия", "Бавария", 90, 89, 86),
    ("Дэвид Бекхэм", "beckham", "RM", "Англия", "Манчестер Юнайтед", 90, 92, 60),
    ("Гарет Бейл", "bale", "RW", "Уэльс", "Реал Мадрид", 90, 92, 50),
    ("Петр Чех", "cech", "GK", "Чехия", "Челси", 90, 25, 92),
    ("Вирджил ван Дейк", "van_dijk", "CB", "Нидерланды", "Ливерпуль", 90, 60, 92),
    ("Карлос Вальдеррама", "valderrama", "CAM", "Колумбия", "Монпелье", 90, 92, 55),
    ("Деку", "deco", "CAM", "Португалия", "Порту", 89, 91, 60),
    ("Мирослав Клозе", "klose", "ST", "Германия", "Бавария", 89, 91, 42),
    ("Антуан Гризманн", "griezmann", "CAM", "Франция", "Атлетико Мадрид", 88, 90, 62),
    ("Неманья Видич", "vidic", "CB", "Сербия", "Манчестер Юнайтед", 88, 55, 90),
    ("Михаэль Баллак", "ballack", "CM", "Германия", "Челси", 88, 89, 80),
    ("Фернандо Торрес", "torres", "ST", "Испания", "Ливерпуль", 88, 90, 42),
    ("Давид Вилья", "villa", "ST", "Испания", "Валенсия", 88, 90, 40),
    ("Эдинсон Кавани", "cavani", "ST", "Уругвай", "ПСЖ", 88, 90, 52),
    ("Нголо Канте", "kante", "CDM", "Франция", "Челси", 88, 70, 90),
    ("Робин ван Перси", "van_persie", "ST", "Нидерланды", "Арсенал", 88, 90, 42),
    ("Эдгар Давидс", "davids", "CDM", "Нидерланды", "Ювентус", 87, 72, 89),
    ("Дженнаро Гаттузо", "gattuso", "CDM", "Италия", "Милан", 87, 66, 89),
    ("Карлос Тевес", "tevez", "ST", "Аргентина", "Манчестер Юнайтед", 87, 89, 55),
    ("Артуро Видаль", "vidal", "CM", "Чили", "Ювентус", 87, 85, 87),
    ("Диего Милито", "milito", "ST", "Аргентина", "Интер", 87, 89, 40),
    ("Филипе Коутиньо", "coutinho", "CAM", "Бразилия", "Ливерпуль", 87, 89, 50),
    ("Пепе", "pepe", "CB", "Португалия", "Реал Мадрид", 87, 60, 89),
    ("Сон Хын Мин", "son", "LW", "Южная Корея", "Тоттенхэм", 87, 89, 50),
    ("Марио Гётце", "gotze", "CAM", "Германия", "Боруссия Дортмунд", 86, 88, 55),
    ("Марио Манджукич", "mandzukic", "ST", "Хорватия", "Ювентус", 86, 88, 55),
    ("Иско", "isco", "CAM", "Испания", "Реал Мадрид", 86, 88, 55),
    ("Рафаэл ван дер Варт", "van_der_vaart", "CAM", "Нидерланды", "Тоттенхэм", 85, 87, 55),
    ("Хуан Мата", "mata", "CAM", "Испания", "Челси", 85, 87, 52),
    ("Самир Насри", "nasri", "CAM", "Франция", "Манчестер Сити", 85, 87, 55),
    ("Томаш Росицки", "rosicky", "CM", "Чехия", "Арсенал", 85, 86, 70),
    ("Рикарду Куарежма", "quaresma", "RW", "Португалия", "Порту", 85, 87, 42),
    ("Оливье Жиру", "giroud", "ST", "Франция", "Челси", 85, 87, 45),
    ("Пабло Сабалета", "zabaleta", "RB", "Аргентина", "Манчестер Сити", 85, 78, 87),
    ("Клаудио Браво", "bravo", "GK", "Чили", "Барселона", 85, 25, 87),
    ("Эммануэль Адебайор", "adebayor", "ST", "Того", "Арсенал", 85, 87, 45),
    ("Дэниел Старридж", "sturridge", "ST", "Англия", "Ливерпуль", 84, 86, 40),
    ("Кейсукэ Хонда", "honda", "CAM", "Япония", "Милан", 83, 85, 55),
    ("Пак Чи Сон", "park", "RM", "Южная Корея", "Манчестер Юнайтед", 83, 84, 75),
    ("Юрий Жирков", "zhirkov", "LB", "Россия", "Челси", 83, 80, 84),
    ("Александр Глеб", "hleb", "CAM", "Беларусь", "Арсенал", 83, 85, 55),
    ("Вагнер Лав", "vagner_love", "ST", "Бразилия", "ЦСКА", 83, 85, 40),
    ("Клинт Демпси", "dempsey", "CAM", "США", "Фулхэм", 82, 84, 55),
    ("Эшли Янг", "young", "LM", "Англия", "Манчестер Юнайтед", 82, 84, 65),
    ("Маркос Алонсо", "alonso", "LB", "Испания", "Челси", 82, 80, 83),
    ("Сейду Думбия", "doumbia", "ST", "Кот-д'Ивуар", "ЦСКА", 82, 84, 40),
    ("Роман Павлюченко", "pavlyuchenko", "ST", "Россия", "Спартак", 82, 84, 40),
    ("Динияр Билялетдинов", "bilyaletdinov", "LM", "Россия", "Локомотив", 80, 82, 60),
    ("Жо", "jo", "ST", "Бразилия", "ЦСКА", 80, 82, 40),
    ("Юра Мовсисян", "movsisyan", "ST", "Армения", "Спартак", 78, 80, 38),
)


def _sell(rating: int) -> int:
    """Quick-sell price by rating inside each rarity band (admin's call):
    legendary 800 (90) → 1500 (95), epic 300 (85) → 600 (89),
    rare 100 (80) → 200 (84), common 30 (70 and below) → 75 (79)."""
    if rating >= 90:
        return 800 + (min(rating, 95) - 90) * 140
    if rating >= 85:
        return 300 + (rating - 85) * 75
    if rating >= 80:
        return 100 + (rating - 80) * 25
    return 30 + (max(rating, 70) - 70) * 5


def _rarity(rating: int) -> str:
    return "legendary" if rating >= 90 else "epic" if rating >= 85 else "rare" if rating >= 80 else "common"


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

    for name, slug, position, country, club, rating, attack, defence in PLAYERS:
        assert max(rating, attack, defence) <= 95 and max(attack, defence) <= rating + 2, slug
        if conn.execute(sa.text(
            "SELECT 1 FROM players WHERE display_name = :n AND collection_id = :c"
        ), {"n": name, "c": collection_id}).first():
            continue
        rarity = _rarity(rating)
        first, last = _split(name)
        conn.execute(sa.text(
            "INSERT INTO players (first_name, last_name, display_name, rating, attack_rating, defense_rating, rarity, "
            "country, club, position, image_path, quick_sell_price, is_active, is_pack_droppable, collection_id, "
            "edition_size, chemistry_shield, next_serial_number, next_club_serial_number, created_at, updated_at) "
            "VALUES (:first, :last, :name, :rating, :atk, :dfn, CAST(:rarity AS rarity_enum), :country, :club, "
            "CAST(:position AS position_enum), :image, :sell, true, true, :collection, :edition, :shield, 1, 1, "
            "now(), now())"
        ), {
            "first": first, "last": last, "name": name, "rating": rating, "atk": attack, "dfn": defence,
            "rarity": rarity, "country": country, "club": club, "position": position,
            "image": f"players/{rarity}/nap_{slug}.webp", "sell": _sell(rating), "collection": collection_id,
            "edition": None, "shield": False,
        })


def downgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is not None:
        # Only designs nobody owns yet; owned cards and the collection stay then.
        conn.execute(sa.text(
            "DELETE FROM players p WHERE p.collection_id = :c AND p.image_path LIKE 'players/%/nap_%' "
            "AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.player_id = p.id)"
        ), {"c": collection_id})
        conn.execute(sa.text(
            "DELETE FROM card_collections c WHERE c.id = :c "
            "AND NOT EXISTS (SELECT 1 FROM players p WHERE p.collection_id = c.id)"
        ), {"c": collection_id})
