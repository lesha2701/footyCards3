"""«Большое сердце»: Рис Джеймс is released — his art
(static/players/epic/bs_reece_james.webp), a fuller story («Доброволец»,
The Felix Project) and he goes live: active and dropping from packs. The
collection stays out of the «Скаутский пак» (scout_enabled = false, 0385).

Revision ID: 0387
Revises: 0386
"""
from alembic import op
import sqlalchemy as sa

revision = "0387"
down_revision = "0386"
branch_labels = None
depends_on = None

COLLECTION = "Большое сердце"
NAME = "Рис Джеймс"
IMAGE = "players/epic/bs_reece_james.webp"

STORY = (
    "Пока весь футбол сидел на карантине, защитник «Челси» и сборной Англии Рис Джеймс надевал рабочие "
    "перчатки и ехал на склады лондонской благотворительной организации The Felix Project. Она спасает "
    "непроданные продукты и раздаёт их приютам для бездомных, школам и семьям, которым не хватает на еду. "
    "Рис помогал там больше полутора лет — тихо, без камер, сам разгружал и развозил еду.\n\n"
    "В декабре 2020 года на своё 21-летие он попросил вместо подарков собрать 100 тысяч фунтов — это 610 "
    "тысяч обедов — и первым внёс 10 тысяч. В те же дни, пока он раздавал еду детям, воры разбили окно его "
    "машины и украли подарки, приготовленные для ребят. Рис не опустил руки: в канун Рождества он всю ночь "
    "развозил еду вместе с основателем фонда, а позже отдал на аукцион свою игровую футболку с Евро-2020."
)


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text(
        "UPDATE players SET image_path = :img, story_text = :s, is_active = true, is_pack_droppable = true, "
        "updated_at = now() WHERE display_name = :n "
        "AND collection_id = (SELECT id FROM card_collections WHERE name = :c)"
    ), {"img": IMAGE, "s": STORY, "n": NAME, "c": COLLECTION})
    conn.execute(sa.text(
        "UPDATE card_collections SET scout_enabled = false, updated_at = now() WHERE name = :c"
    ), {"c": COLLECTION})


def downgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE players SET image_path = NULL, is_active = false, is_pack_droppable = false, updated_at = now() "
        "WHERE image_path = :img"
    ), {"img": IMAGE})
