"""«Большое сердце» (0375) and «Комиксы» (0383) leave the «Скаутский пак»
(card_collections.scout_enabled = false, see 0352): new collections are not
offered by the scout pack — players there drained them right away.

Revision ID: 0385
Revises: 0384
"""
from alembic import op
import sqlalchemy as sa

revision = "0385"
down_revision = "0384"
branch_labels = None
depends_on = None

COLLECTIONS = ("Большое сердце", "Комиксы")


def _set(value: bool) -> None:
    conn = op.get_bind()
    for name in COLLECTIONS:
        conn.execute(sa.text(
            "UPDATE card_collections SET scout_enabled = :v, updated_at = now() WHERE name = :n"
        ), {"v": value, "n": name})


def upgrade() -> None:
    _set(False)


def downgrade() -> None:
    _set(True)
