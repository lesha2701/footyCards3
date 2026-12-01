"""«Трансформеры»: a new collection — 10 footballers as machines (cover
static/card_collections/transformery.webp, art in
static/players/<rarity>/trf_*.webp). Main stat at most 2 above the overall,
nothing above 95; rarity by rating (90+ legendary, 85–89 epic).

Every card is a numbered edition of 50 (packs stop dropping it once it is
out) and quick-sells for 1000 coins. The collection is kept out of the
«Скаутский пак» for now — new card_collections.scout_enabled (admin toggle).

Revision ID: 0352
Revises: 0351
"""
from alembic import op
import sqlalchemy as sa

revision = "0352"
down_revision = "0351"
branch_labels = None
depends_on = None

COLLECTION = "Трансформеры"
DESCRIPTION = "Легенды обрели стальные тела. Всего по 50 копий каждой — собери всю коллекцию и получи награду."
COVER = "card_collections/transformery.webp"
REWARD_COINS = 5000
SORT_ORDER = 990

# name, art slug, position, country, club, rating, attack, defence
PLAYERS = (
    ("Андрес Иньеста", "iniesta", "CM", "Испания", "Барселона", 93, 95, 70),
    ("Деннис Бергкамп", "bergkamp", "ST", "Нидерланды", "Арсенал", 92, 94, 48),
    ("Стивен Джеррард", "gerrard", "CM", "Англия", "Ливерпуль", 92, 92, 82),
    ("Роберто Карлос", "roberto_carlos", "LB", "Бразилия", "Реал Мадрид", 91, 90, 91),
    ("Тони Кроос", "kroos", "CM", "Германия", "Реал Мадрид", 91, 92, 80),
    ("Родри", "rodri", "CDM", "Испания", "Манчестер Сити", 90, 78, 92),
    ("Вирджил ван Дейк", "van_dijk", "CB", "Нидерланды", "Ливерпуль", 90, 60, 92),
    ("Джамал Мусиала", "musiala", "CAM", "Германия", "Бавария", 89, 91, 55),
    ("Джуд Беллингем", "bellingham", "CAM", "Англия", "Реал Мадрид", 89, 91, 70),
    ("Хвича Кварацхелия", "kvaratskhelia", "LW", "Грузия", "ПСЖ", 88, 90, 45),
)

# Every card: a numbered edition of 50, sold back to the game for 1000.
EDITION_SIZE = 50
SELL_PRICE = 1000


def _rarity(rating: int) -> str:
    return "legendary" if rating >= 90 else "epic" if rating >= 85 else "rare" if rating >= 80 else "common"


def _split(display_name: str) -> tuple[str, str]:
    parts = display_name.split(maxsplit=1)
    return parts[0], parts[1] if len(parts) > 1 else parts[0]


def _collection_id(conn):
    return conn.execute(sa.text("SELECT id FROM card_collections WHERE name = :n"), {"n": COLLECTION}).scalar()


def upgrade() -> None:
    op.add_column(
        "card_collections",
        sa.Column("scout_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is None:
        collection_id = conn.execute(sa.text(
            "INSERT INTO card_collections (name, description, image_path, is_active, sort_order, reward_coins, "
            "scout_enabled, created_at, updated_at) VALUES (:n, :d, :img, true, :sort, :coins, false, now(), now()) "
            "RETURNING id"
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
            "image": f"players/{rarity}/trf_{slug}.webp", "sell": SELL_PRICE, "collection": collection_id,
            "edition": EDITION_SIZE, "shield": False,
        })


def downgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is not None:
        # Only designs nobody owns yet; owned cards and the collection stay then.
        conn.execute(sa.text(
            "DELETE FROM players p WHERE p.collection_id = :c AND p.image_path LIKE 'players/%/trf_%' "
            "AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.player_id = p.id)"
        ), {"c": collection_id})
        conn.execute(sa.text(
            "DELETE FROM card_collections c WHERE c.id = :c "
            "AND NOT EXISTS (SELECT 1 FROM players p WHERE p.collection_id = c.id)"
        ), {"c": collection_id})
    op.drop_column("card_collections", "scout_enabled")
