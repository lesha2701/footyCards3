"""Two «Скоро» cards are released (active, dropping from packs):

* «Комиксы» — Эрлинг Холанд (com_haaland);
* «Большое сердце» — Маркус Рэшфорд (bs_rashford), with a fuller story
  («Никто не останется голодным»).

Both collections stay out of the «Скаутский пак» (scout_enabled = false,
0385 — reasserted here).

Revision ID: 0389
Revises: 0388
"""
from alembic import op
import sqlalchemy as sa

revision = "0389"
down_revision = "0388"
branch_labels = None
depends_on = None

HAALAND = "players/legendary/com_haaland.webp"
RASHFORD = "players/epic/bs_rashford.webp"

RASHFORD_STORY = (
    "Маркус вырос в Уайтеншо — рабочем районе Манчестера. Мама одна растила пятерых детей и работала на "
    "нескольких работах, но денег всё равно не хватало. Маркус хорошо помнит, каково это — ложиться спать "
    "голодным: бесплатный обед в школе и утренний клуб с завтраком были для него настоящим спасением.\n\n"
    "Весной 2020 года пандемия закрыла школы, и миллионы детей остались без единственной горячей еды за "
    "день. Рэшфорд объединился с благотворительной организацией FareShare и помог собрать около 20 "
    "миллионов фунтов — этого хватило на миллионы обедов для нуждающихся семей.\n\n"
    "Когда правительство решило не продлевать бесплатное питание на летние каникулы, 22-летний нападающий "
    "написал открытое письмо депутатам. Уже на следующий день решение отменили — 1,3 миллиона детей "
    "получили еду на всё лето. Осенью он добился того же и для зимних каникул, создал общенациональную "
    "кампанию против детского голода и получил от королевы орден Британской империи. Он не раз повторял: "
    "ни один ребёнок не должен пройти через то, через что прошёл он сам."
)


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text(
        "UPDATE players SET is_active = true, is_pack_droppable = true, updated_at = now() WHERE image_path = :img"
    ), {"img": HAALAND})
    conn.execute(sa.text(
        "UPDATE players SET is_active = true, is_pack_droppable = true, story_text = :s, updated_at = now() "
        "WHERE image_path = :img"
    ), {"img": RASHFORD, "s": RASHFORD_STORY})
    conn.execute(sa.text(
        "UPDATE card_collections SET scout_enabled = false, updated_at = now() "
        "WHERE name IN ('Комиксы', 'Большое сердце')"
    ))


def downgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE players SET is_active = false, is_pack_droppable = false, updated_at = now() "
        "WHERE image_path IN (:h, :r)"
    ), {"h": HAALAND, "r": RASHFORD})
