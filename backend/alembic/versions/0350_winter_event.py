"""«❄️ Зимняя сказка»: snowflakes (winter_wallets / winter_ledger), the event
switch, dates and numbers on game_config, the badge «Снеговик 2026», the
collection «Легенды в свитерах» (card frame "frost", a placeholder name — the
owner's own collection replaces it), its one-card «Новогодний пак» (snowflakes
and calendar only, never for coins) with a Stars twin (35 ⭐, 10 a day), and
three cosmetics sold only in «Лавка Деда Мороза».

The event is switched on here and runs 01.12.2026 – 31.12.2026 (Moscow), so it
starts by itself. The collection and both packs start switched off and empty —
the footballers come with their art in a later migration that turns the
collection and the Stars pack on; until then the calendar gives coins instead
of the pack and the shop shows the pack as «Скоро».

Revision ID: 0350
Revises: 0349
"""
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional

import sqlalchemy as sa
from alembic import op

revision = "0350"
down_revision = "0349"
branch_labels = None
depends_on = None

_MSK = timezone(timedelta(hours=3))
STARTS_AT = datetime(2026, 12, 1, tzinfo=_MSK)
ENDS_AT = datetime(2027, 1, 1, tzinfo=_MSK)  # through 31.12 inclusive
PACK_SLUG = "winter-sweaters-2026"
COLLECTION = "Легенды в свитерах"
BADGE = "Снеговик 2026"
BADGE_IMAGE = "badges/winter_snowman_2026.webp"
PACK_IMAGE = "packs/winter-sweaters-2026.webp"
STARS_PACK_SLUG = "winter-stars-2026"
PACK_ODDS = (("rare", Decimal("0.55")), ("epic", Decimal("0.35")), ("legendary", Decimal("0.10")))
PACK_DESCR = "Только в декабре: карточка новогодней коллекции в ледяной рамке."
# Sold only in «Лавка Деда Мороза» (is_exclusive: never in the style shop).
# (winter_settings key, kind, name, description, style_key, order)
COSMETICS = (
    ("background_id", "profile_background", "Зимняя ночь", "Фон профиля: снежный стадион в новогоднюю ночь",
     "winter_night", 20),
    ("frame_id", "profile_frame", "Иней", "Рамка аватара: лёд и снежный блеск", "ice", 20),
    ("card_skin_id", "card_skin", "Иней", "Ледяная обводка твоих карточек", "ice", 20),
)


def _pack(conn, slug: str, name: str, stars: Optional[int], pool: str) -> int:
    """One card of the collection. The snowflake pack stays switched off for
    good (never in the coins shop; the event opens it while its collection is
    on); the Stars twin is switched on together with the collection, 10 a day."""
    pack_id = conn.execute(sa.text(
        "INSERT INTO packs (slug, name, description, price, stars_price, daily_limit_per_user, card_count, "
        "guaranteed_min_rarity, is_active, sort_order, available_from, available_until, pity_enabled, "
        "coach_drop_chance, stadium_drop_chance, skill_token_drop_chance, player_pool, muse_drop_chance, image_path, "
        "created_at, updated_at) "
        "VALUES (:slug, :name, :descr, 0, :stars, :daily, 1, 'rare', false, -10, :start, :end, :pity, 0, 0, 0, :pool, "
        "0, :img, now(), now()) ON CONFLICT (slug) DO NOTHING RETURNING id"
    ), {
        "slug": slug, "name": name, "descr": PACK_DESCR, "stars": stars, "daily": 10 if stars else None,
        "start": STARTS_AT, "end": ENDS_AT, "pity": stars is not None, "pool": pool, "img": PACK_IMAGE,
    }).scalar()
    if pack_id is None:
        return conn.execute(sa.text("SELECT id FROM packs WHERE slug = :s"), {"s": slug}).scalar_one()
    for rarity, p in PACK_ODDS:
        conn.execute(sa.text(
            "INSERT INTO pack_rarity_probabilities (pack_id, rarity, probability) "
            "VALUES (:p, CAST(:r AS rarity_enum), :prob)"
        ), {"p": pack_id, "r": rarity, "prob": p})
    return pack_id


def upgrade() -> None:
    op.execute("ALTER TYPE transaction_type_enum ADD VALUE IF NOT EXISTS 'winter_reward'")

    op.add_column("game_config", sa.Column("winter_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("game_config", sa.Column("winter_starts_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("game_config", sa.Column("winter_ends_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("game_config", sa.Column("winter_settings", sa.JSON(), nullable=False, server_default="{}"))

    op.create_table(
        "winter_wallets",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("event_key", sa.String(32), primary_key=True),
        sa.Column("flakes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("earned_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("games_day", sa.String(10), nullable=True),
        sa.Column("games_flakes_today", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "winter_ledger",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event_key", sa.String(32), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("balance_after", sa.Integer(), nullable=False),
        sa.Column("ref_key", sa.String(96), nullable=True),
        sa.Column("item_code", sa.String(32), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "ref_key", name="uq_winter_ledger_user_ref"),
    )
    op.create_index("ix_winter_ledger_user_id", "winter_ledger", ["user_id"])

    conn = op.get_bind()
    badge_id = conn.execute(sa.text("SELECT id FROM badges WHERE name = :n"), {"n": BADGE}).scalar()
    if badge_id is None:
        badge_id = conn.execute(sa.text(
            "INSERT INTO badges (name, icon, image_path, is_active, sort_order) "
            "VALUES (:name, '☃️', :img, true, 905) RETURNING id"
        ), {"name": BADGE, "img": BADGE_IMAGE}).scalar_one()
    else:
        conn.execute(sa.text("UPDATE badges SET image_path = :img WHERE id = :id AND image_path IS NULL"),
                     {"img": BADGE_IMAGE, "id": badge_id})
    collection_id = conn.execute(sa.text("SELECT id FROM card_collections WHERE name = :n"), {"n": COLLECTION}).scalar()
    if collection_id is None:
        collection_id = conn.execute(sa.text(
            "INSERT INTO card_collections (name, description, is_active, sort_order, reward_coins, card_skin, "
            "created_at, updated_at) VALUES (:name, :descr, false, 905, 5000, 'frost', now(), now()) RETURNING id"
        ), {"name": COLLECTION, "descr": "Звёзды надели новогодние свитера. Собери всех — получи награду."}
        ).scalar_one()

    pool = f"collection:{collection_id}"
    pack_id = _pack(conn, PACK_SLUG, "Новогодний пак", None, pool)
    stars_pack_id = _pack(conn, STARS_PACK_SLUG, "Новогодний пак ⭐", 35, pool)
    scout_pack_id = conn.execute(sa.text("SELECT id FROM packs WHERE slug = 'scout'")).scalar()

    cosmetic_ids = {}
    for setting, kind, name, descr, key, order in COSMETICS:
        cid = conn.execute(sa.text("SELECT id FROM cosmetics WHERE kind = :k AND style_key = :key"),
                           {"k": kind, "key": key}).scalar()
        if cid is None:
            cid = conn.execute(sa.text(
                "INSERT INTO cosmetics (kind, name, description, style_key, coins_price, stars_price, is_exclusive, "
                "sort_order) VALUES (:k, :name, :descr, :key, 0, 0, true, :order) RETURNING id"
            ), {"k": kind, "name": name, "descr": descr, "key": key, "order": order}).scalar_one()
        cosmetic_ids[setting] = cid

    conn.execute(sa.text(
        "UPDATE game_config SET winter_enabled = true, winter_starts_at = :start, winter_ends_at = :end, "
        "winter_settings = CAST(:settings AS JSON) WHERE id = 1"
    ), {"start": STARTS_AT, "end": ENDS_AT, "settings": json.dumps(
        {"pack_id": pack_id, "stars_pack_id": stars_pack_id, "scout_pack_id": scout_pack_id, "badge_id": badge_id,
         "collection_id": collection_id, **cosmetic_ids})})


def downgrade() -> None:
    op.drop_index("ix_winter_ledger_user_id", table_name="winter_ledger")
    op.drop_table("winter_ledger")
    op.drop_table("winter_wallets")
    op.drop_column("game_config", "winter_settings")
    op.drop_column("game_config", "winter_ends_at")
    op.drop_column("game_config", "winter_starts_at")
    op.drop_column("game_config", "winter_enabled")
