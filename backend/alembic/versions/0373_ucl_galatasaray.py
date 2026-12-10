"""«Лига чемпионов»: Galatasaray — 16 players (art in
static/players/<rarity>/ucl_gal_*.webp). Same rules as «Наполеоновские
войны» (0360): the main stat (attack or defence) is at most 2 above the
overall, nothing above 95; rarity by rating (90+ legendary, 85–89 epic,
80–84 rare, below 80 common); the quick-sell price grows with the rating
(0360._sell). They drop from the regular packs like the rest of the
collection. Same collection lookup as 0279.

Revision ID: 0373
Revises: 0372
"""
from alembic import op
import sqlalchemy as sa

revision = "0373"
down_revision = "0372"
branch_labels = None
depends_on = None

CLUB = "Галатасарай"

# name, art slug, position, country, rating, attack, defence, duel style, character trait
PLAYERS = (
    ("Угуркан Чакыр", "cakir", "GK", "Турция", 83, 40, 85, "reading", "stoic"),
    ("Давинсон Санчес", "davinson_sanchez", "CB", "Колумбия", 80, 60, 82, "power", "stoic"),
    ("Абдулкерим Бардакджи", "bardakci", "CB", "Турция", 79, 58, 81, "power", "emotional"),
    ("Вильфрид Синго", "singo", "RB", "Кот-д'Ивуар", 80, 74, 82, "speed", "spark"),
    ("Эрен Элмалы", "elmali", "LB", "Турция", 76, 70, 78, "speed", "peacemaker"),
    ("Исмаил Якобс", "jakobs", "LB", "Сенегал", 77, 72, 78, "speed", "grumbler"),
    ("Лукас Торрейра", "torreira", "CDM", "Уругвай", 81, 70, 83, "reading", "grumbler"),
    ("Марио Лемина", "lemina", "CDM", "Габон", 79, 68, 81, "power", "stoic"),
    ("Лесли Угочукву", "ugochukwu", "CDM", "Франция", 75, 62, 77, "power", "peacemaker"),
    ("Габриэл Сара", "sara", "CM", "Бразилия", 80, 82, 70, "technique", "spark"),
    ("Алексей Батраков", "batrakov", "CAM", "Россия", 77, 79, 50, "technique", "spark"),
    ("Лерой Сане", "sane", "RW", "Германия", 84, 86, 45, "speed", "emotional"),
    ("Барыш Альпер Йылмаз", "baris_alper", "LW", "Турция", 80, 82, 50, "speed", "emotional"),
    ("Юнус Акгюн", "akgun", "RW", "Турция", 78, 80, 45, "technique", "spark"),
    ("Роланд Шаллаи", "sallai", "RM", "Венгрия", 78, 80, 55, "speed", "peacemaker"),
    ("Дениз Гюль", "deniz_gul", "ST", "Турция", 72, 74, 35, "power", "emotional"),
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
    return conn.execute(sa.text(
        "SELECT id FROM card_collections WHERE lower(name) LIKE '%лига чемпионов%' ORDER BY id LIMIT 1"
    )).scalar()


def upgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is None:
        return
    for name, slug, position, country, rating, attack, defence, style, trait in PLAYERS:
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
            "duel_style, character_trait, next_serial_number, next_club_serial_number, created_at, updated_at) "
            "VALUES (:first, :last, :name, :rating, :atk, :dfn, CAST(:rarity AS rarity_enum), :country, :club, "
            "CAST(:position AS position_enum), :image, :sell, true, true, :collection, :style, :trait, 1, 1, now(), now())"
        ), {
            "first": first, "last": last, "name": name, "rating": rating, "atk": attack, "dfn": defence,
            "rarity": rarity, "country": country, "club": CLUB, "position": position,
            "image": f"players/{rarity}/ucl_gal_{slug}.webp", "sell": _sell(rating), "collection": collection_id,
            "style": style, "trait": trait,
        })


def downgrade() -> None:
    conn = op.get_bind()
    collection_id = _collection_id(conn)
    if collection_id is None:
        return
    # Only designs nobody owns yet; owned cards stay.
    conn.execute(sa.text(
        "DELETE FROM players p WHERE p.collection_id = :c AND p.image_path LIKE 'players/%/ucl_gal_%' "
        "AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.player_id = p.id)"
    ), {"c": collection_id})
