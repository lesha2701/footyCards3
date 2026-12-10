"""«Большое сердце»: a fuller story for Мохамед Салах («Защитник слабых»,
players.story_text, 0376) — the burglar he forgave and helped, and what he
built in his home village Nagrig. The card itself is released later from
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
    "В 2017 году, пока Салах играл за сборную Египта, в дом его семьи забрался вор. Через пару дней его "
    "поймали, и отец Мо собирался подать в суд. Но Салах узнал, что этот человек живёт в настоящей нищете, "
    "и уговорил отца забрать заявление. Больше того — дал ему денег и помог найти работу, чтобы тот смог "
    "начать жизнь заново.\n\n"
    "Так же он относится и ко всей своей родной деревне Нагриг в дельте Нила. На его деньги там построили "
    "школу, молодёжный центр и станцию скорой помощи, а в пандемию он прислал в больницу кислород. "
    "Благотворительная ассоциация Нагрига, которую он поддерживает, каждый месяц помогает сиротам, вдовам, "
    "старикам и больным. «Защитник слабых» — так о нём говорят дома."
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
