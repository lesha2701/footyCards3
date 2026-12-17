"""«Устройства» in the admin analytics: the Telegram platform
(Telegram.WebApp.platform — android, ios, tdesktop, macos, weba, …) of a
player's first request of the day, on his `user_daily_activity` row. Days
before this revision stay without it (NULL = unknown).

Revision ID: 0393
Revises: 0392
"""
from alembic import op
import sqlalchemy as sa

revision = "0393"
down_revision = "0392"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_daily_activity", sa.Column("platform", sa.String(length=16), nullable=True))


def downgrade() -> None:
    op.drop_column("user_daily_activity", "platform")
