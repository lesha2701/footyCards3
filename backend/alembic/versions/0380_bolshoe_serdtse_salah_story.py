"""«Большое сердце»: a fuller story for Мохамед Салах («Защитник слабых»,
players.story_text, 0376): in September 2020 he stood up for a homeless
man being abused at a petrol station near Anfield and gave him £100. The card itself is released later from
the admin (is_active / is_pack_droppable).

Revision ID: 0380
Revises: 0379
"""
from alembic import op
import sqlalchemy as sa

revision = "0380"
down_revision = "0379"
branch_labels = None
depends_on = None

COLLECTION = "Большое сердце"
NAME = "Мохамед Салах"

STORY = (
    "Конец сентября 2020 года, заправка недалеко от «Энфилда». Бездомный Дэвид Крэйг, который уже шесть "
    "лет жил на улице, сидел у входа — а группа парней начала над ним издеваться.\n\n"
    "В этот момент на заправку заехал Мохамед Салах. Он не прошёл мимо и не сделал вид, что ничего не "
    "заметил: подошёл и остановил обидчиков. По словам Дэвида, Мо сказал им, что через несколько лет на "
    "его месте может оказаться любой из них.\n\n"
    "Потом Салах зашёл к банкомату, снял 100 фунтов и отдал их Дэвиду. Всё попало на камеры заправки, "
    "и вскоре об этом узнала вся Англия. «Он настоящий герой», — сказал о нём Дэвид."
)

OLD = (
    "Салах родом из Нагрига — деревни в дельте Нила. Он построил там школу, помог открыть больницу и "
    "станцию скорой помощи и много лет поддерживает семьи, которым тяжело "
    "сводить концы с концами. В Нагриге говорят, что Мо изменил жизнь всей деревни."
)


def _set(text: str) -> None:
    op.get_bind().execute(sa.text(
        "UPDATE players SET story_text = :s, updated_at = now() WHERE display_name = :n "
        "AND collection_id = (SELECT id FROM card_collections WHERE name = :c)"
    ), {"s": text, "n": NAME, "c": COLLECTION})


def upgrade() -> None:
    _set(STORY)


def downgrade() -> None:
    _set(OLD)
