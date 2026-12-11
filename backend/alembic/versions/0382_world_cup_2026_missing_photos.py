"""«World Cup 2026»: art for eight cards that had none (image_path NULL) —
static/players/wc2026/*.webp. Only rows still without a picture are touched,
matched by name inside the collection.

Revision ID: 0382
Revises: 0381
"""
from alembic import op
import sqlalchemy as sa

revision = "0382"
down_revision = "0381"
branch_labels = None
depends_on = None

COLLECTION = "World Cup 2026"

# display name -> art slug
ART = {
    "Али Ахмед": "ali_ahmed",
    "Анасс Салах-Эддин": "salah_eddine",
    "Дзюнносукэ Судзуки": "suzuki",
    "Кевин Кастаньо": "castano",
    "Максим Крепо": "crepeau",
    "Марван Аттиа": "attia",
    "Мохамед Хани": "hany",
    "Томоки Хаякава": "hayakawa",
}


def upgrade() -> None:
    conn = op.get_bind()
    for name, slug in ART.items():
        conn.execute(sa.text(
            "UPDATE players SET image_path = :img, updated_at = now() "
            "WHERE trim(display_name) = :n AND image_path IS NULL "
            "AND collection_id IN (SELECT id FROM card_collections WHERE name = :c)"
        ), {"img": f"players/wc2026/{slug}.webp", "n": name, "c": COLLECTION})


def downgrade() -> None:
    conn = op.get_bind()
    for slug in ART.values():
        conn.execute(sa.text(
            "UPDATE players SET image_path = NULL, updated_at = now() WHERE image_path = :img"
        ), {"img": f"players/wc2026/{slug}.webp"})
