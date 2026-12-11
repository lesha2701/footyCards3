"""«Комиксы»: the admin's corrections after 0383.

* Only one Мбаппе comic stays (Реал): the ПСЖ design is removed — it was
  never released (coming_soon), so nobody owns it; if someone somehow does,
  it is kept.
* Ratings: Педри 91 (epic → legendary, art moves to legendary/), Роналдиньо
  95, Шевченко 93. Main stat at most +2, nothing above 95; quick-sell price
  by rating (0360._sell). Иньеста already 92.

Revision ID: 0384
Revises: 0383
"""
from alembic import op
import sqlalchemy as sa

revision = "0384"
down_revision = "0383"
branch_labels = None
depends_on = None

COLLECTION = "Комиксы"

# slug: (new rating, attack, defence, rarity, sell), (old ...)
CHANGES = {
    "pedri": ((91, 93, 75, "legendary", 940), (89, 90, 75, "epic", 525)),
    "ronaldinho": ((95, 95, 45, "legendary", 1500), (93, 95, 45, "legendary", 1220)),
    "shevchenko": ((93, 95, 45, "legendary", 1220), (91, 93, 45, "legendary", 940)),
}


def _apply(which: int) -> None:
    conn = op.get_bind()
    for slug, values in CHANGES.items():
        rating, attack, defence, rarity, sell = values[which]
        conn.execute(sa.text(
            "UPDATE players SET rating = :r, attack_rating = :a, defense_rating = :d, "
            "rarity = CAST(:rarity AS rarity_enum), quick_sell_price = :sell, image_path = :img, updated_at = now() "
            "WHERE image_path IN ('players/epic/com_' || :slug || '.webp', 'players/legendary/com_' || :slug || '.webp')"
        ), {"r": rating, "a": attack, "d": defence, "rarity": rarity, "sell": sell,
            "img": f"players/{rarity}/com_{slug}.webp", "slug": slug})


def upgrade() -> None:
    _apply(0)
    op.get_bind().execute(sa.text(
        "DELETE FROM players p WHERE p.image_path = 'players/legendary/com_mbappe_psg.webp' "
        "AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.player_id = p.id)"
    ))


def downgrade() -> None:
    _apply(1)
    conn = op.get_bind()
    collection_id = conn.execute(sa.text("SELECT id FROM card_collections WHERE name = :n"), {"n": COLLECTION}).scalar()
    if collection_id is None or conn.execute(sa.text(
        "SELECT 1 FROM players WHERE image_path = 'players/legendary/com_mbappe_psg.webp'"
    )).first():
        return
    conn.execute(sa.text(
        "INSERT INTO players (first_name, last_name, display_name, rating, attack_rating, defense_rating, rarity, "
        "country, club, position, image_path, quick_sell_price, is_active, is_pack_droppable, coming_soon, "
        "collection_id, next_serial_number, next_club_serial_number, created_at, updated_at) "
        "VALUES ('Килиан', 'Мбаппе', 'Килиан Мбаппе', 92, 94, 40, CAST('legendary' AS rarity_enum), 'Франция', "
        "'ПСЖ', CAST('ST' AS position_enum), 'players/legendary/com_mbappe_psg.webp', 1080, false, false, true, "
        ":c, 1, 1, now(), now())"
    ), {"c": collection_id})
