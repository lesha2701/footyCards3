"""«Талисманы»: pets on the player's profile (services/mascot_service.py).

Tables for species, owned mascots, food, outfits (owned by the player),
the once-a-day care and the feeding log; GameConfig growth/bonus numbers;
transaction types. Seeds 16 species (3 free starters, rare/epic for coins,
legendary for Stars — two of them limited editions), 6 treats and 10
outfits; pictures are emoji until the admin uploads images.

Revision ID: 0344
Revises: 0343
"""
from alembic import op
import sqlalchemy as sa

revision = "0344"
down_revision = "0343"
branch_labels = None
depends_on = None

# name, description, emoji, rarity, is_starter, coins, stars, bonus_pct, max_supply
SPECIES = [
    ("Лисёнок", "Хитрый и быстрый — читает игру на шаг вперёд.", "🦊", "common", True, 2500, 0, 0, None),
    ("Щенок", "Верный болельщик: встречает тебя после каждого матча.", "🐶", "common", True, 2500, 0, 0, None),
    ("Котёнок", "Гуляет сам по себе, но на трибуне всегда рядом.", "🐱", "common", True, 2500, 0, 0, None),
    ("Сова-вратарь", "Не спит ночами и ловит всё, что летит в ворота.", "🦉", "rare", False, 8000, 0, 10, None),
    ("Пингвин", "Невозмутим даже в серии пенальти.", "🐧", "rare", False, 8000, 0, 10, None),
    ("Медвежонок", "Крепкий защитник, обнимает соперников до свистка.", "🐻", "rare", False, 8000, 0, 10, None),
    ("Енот", "Мастер финтов и тайных передач.", "🦝", "rare", False, 8000, 0, 10, None),
    ("Волк", "Вожак стаи — ведёт команду в атаку.", "🐺", "epic", False, 20000, 149, 20, None),
    ("Панда", "Спокойствие, бамбук и удар со штрафного.", "🐼", "epic", False, 20000, 149, 20, None),
    ("Тигрёнок", "Рвётся в бой с первой минуты.", "🐯", "epic", False, 20000, 149, 20, None),
    ("Орёл", "Видит всё поле с высоты птичьего полёта.", "🦅", "epic", False, 20000, 149, 20, None),
    ("Дракончик", "Маленький, но уже дышит огнём на чужие ворота.", "🐲", "legendary", False, 0, 299, 35, None),
    ("Птенец феникса", "Возрождается после каждого поражения.", "🐦‍🔥", "legendary", False, 0, 299, 35, None),
    ("Единорог", "Редкий, как гол со своей половины поля.", "🦄", "legendary", False, 0, 299, 35, None),
    ("Грифон", "Полулев-полуорёл. Лимитированный тираж.", "🪽", "legendary", False, 0, 399, 40, 300),
    ("Золотой львёнок", "Царь трибун. Самый редкий талисман — всего 100 штук.", "🦁", "legendary", False, 0, 499, 50, 100),
]

# name, description, emoji, xp, coins, stars
FOODS = [
    ("Косточка", "Скромное, но любимое лакомство.", "🦴", 30, 300, 0),
    ("Рыбка", "Свежий улов к ужину.", "🐟", 60, 600, 0),
    ("Миска каши", "Сытно и полезно — для роста.", "🥣", 120, 1200, 0),
    ("Праздничный торт", "Как после победы в финале.", "🎂", 400, 0, 25),
    ("Золотое яблоко", "Талисман растёт на глазах.", "🍎", 1200, 0, 75),
    ("Волшебная конфета", "Большой скачок в росте.", "🍬", 3000, 0, 150),
]

# name, description, emoji, slot, rarity, coins, stars, max_supply
OUTFITS = [
    ("Кепка болельщика", "Классика стадиона.", "🧢", "head", "common", 1500, 0, None),
    ("Клубный шарф", "Тёплый и в цветах команды.", "🧣", "neck", "common", 1500, 0, None),
    ("Бутсы", "Маленькие бутсы для маленьких лап.", "👟", "feet", "common", 2000, 0, None),
    ("Футболка с номером", "Свой номер на спине.", "👕", "body", "rare", 4000, 0, None),
    ("Вратарские перчатки", "Для тех, кто тащит в рамке.", "🧤", "extra", "rare", 4000, 0, None),
    ("Цилиндр", "Для церемонии «Золотого мяча».", "🎩", "head", "rare", 5000, 0, None),
    ("Солнечные очки", "Звезда даже на тренировке.", "🕶️", "extra", "epic", 8000, 79, None),
    ("Медаль чемпиона", "Блестит на всю раздевалку.", "🏅", "neck", "epic", 0, 99, None),
    ("Корона", "Только для королей поля. Тираж 300.", "👑", "head", "legendary", 0, 249, 300),
    ("Золотой кубок", "Трофей в лапах. Тираж 100.", "🏆", "extra", "legendary", 0, 299, 100),
]

CONFIG = [
    ("mascots_enabled", sa.Boolean(), sa.true()),
    ("mascot_max_level", sa.Integer(), "30"),
    ("mascot_xp_per_level", sa.Integer(), "100"),
    ("mascot_login_xp", sa.Integer(), "30"),
    ("mascot_game_xp", sa.Integer(), "10"),
    ("mascot_games_daily_cap", sa.Integer(), "10"),
    ("mascot_care_xp", sa.Integer(), "40"),
    ("mascot_care_coins_base", sa.Integer(), "20"),
    ("mascot_care_coins_per_level", sa.Integer(), "5"),
    ("mascot_care_coins_max", sa.Integer(), "300"),
    ("mascot_coin_feeds_per_day", sa.Integer(), "5"),
    ("mascot_sad_after_days", sa.Integer(), "2"),
]


def _timestamps():
    return (
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def upgrade() -> None:
    for value in ("mascot_purchase", "mascot_care_coins", "mascot_refund"):
        op.execute(f"ALTER TYPE transaction_type_enum ADD VALUE IF NOT EXISTS '{value}'")

    species = op.create_table(
        "mascot_species",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("description", sa.String(255), nullable=False, server_default=""),
        sa.Column("emoji", sa.String(16), nullable=False, server_default="🐾"),
        sa.Column("image_path", sa.String(255), nullable=True),
        sa.Column("rarity", sa.String(16), nullable=False, server_default="common"),
        sa.Column("is_starter", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("coins_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("stars_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("bonus_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_supply", sa.Integer(), nullable=True),
        sa.Column("sold_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        *_timestamps(),
    )
    op.create_table(
        "user_mascots",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("species_id", sa.Integer(), sa.ForeignKey("mascot_species.id", ondelete="CASCADE"), nullable=False),
        sa.Column("nickname", sa.String(24), nullable=True),
        sa.Column("level", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("source", sa.String(16), nullable=False, server_default="coins"),
        sa.Column("serial_number", sa.Integer(), nullable=True),
        sa.Column("outfit", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("login_synced_day", sa.Date(), nullable=True),
        sa.Column("games_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("games_day", sa.Date(), nullable=True),
        sa.Column("games_counted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_care_day", sa.Date(), nullable=True),
        sa.Column("acquired_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "species_id", name="uq_user_mascots_user_species"),
    )
    op.create_index("ix_user_mascots_user_id", "user_mascots", ["user_id"])
    op.create_index(
        "uq_user_mascots_one_active", "user_mascots", ["user_id"], unique=True,
        postgresql_where=sa.text("is_active"), sqlite_where=sa.text("is_active = 1"),
    )
    foods = op.create_table(
        "mascot_foods",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("description", sa.String(255), nullable=False, server_default=""),
        sa.Column("emoji", sa.String(16), nullable=False, server_default="🍖"),
        sa.Column("image_path", sa.String(255), nullable=True),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("coins_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("stars_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        *_timestamps(),
    )
    outfits = op.create_table(
        "mascot_outfits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("description", sa.String(255), nullable=False, server_default=""),
        sa.Column("emoji", sa.String(16), nullable=False, server_default="🎩"),
        sa.Column("image_path", sa.String(255), nullable=True),
        sa.Column("slot", sa.String(16), nullable=False, server_default="head"),
        sa.Column("rarity", sa.String(16), nullable=False, server_default="common"),
        sa.Column("coins_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("stars_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_supply", sa.Integer(), nullable=True),
        sa.Column("sold_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        *_timestamps(),
    )
    op.create_table(
        "user_mascot_outfits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("outfit_id", sa.Integer(), sa.ForeignKey("mascot_outfits.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(16), nullable=False, server_default="coins"),
        sa.Column("serial_number", sa.Integer(), nullable=True),
        sa.Column("acquired_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "outfit_id", name="uq_user_mascot_outfits_once"),
    )
    op.create_index("ix_user_mascot_outfits_user_id", "user_mascot_outfits", ["user_id"])
    op.create_table(
        "mascot_daily_cares",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("care_date", sa.Date(), nullable=False),
        sa.Column("user_mascot_id", sa.Integer(), sa.ForeignKey("user_mascots.id", ondelete="SET NULL"), nullable=True),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("coins", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "care_date", name="uq_mascot_daily_cares_user_day"),
    )
    op.create_table(
        "mascot_feedings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_mascot_id", sa.Integer(), sa.ForeignKey("user_mascots.id", ondelete="SET NULL"), nullable=True),
        sa.Column("food_id", sa.Integer(), sa.ForeignKey("mascot_foods.id", ondelete="SET NULL"), nullable=True),
        sa.Column("feed_date", sa.Date(), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("purchase_key", sa.String(128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "purchase_key", name="uq_mascot_feedings_purchase_key"),
    )
    op.create_index("ix_mascot_feedings_user_id", "mascot_feedings", ["user_id"])
    op.create_index("ix_mascot_feedings_user_day", "mascot_feedings", ["user_id", "feed_date"])

    for name, type_, default in CONFIG:
        op.add_column("game_config", sa.Column(name, type_, nullable=False, server_default=default))

    op.bulk_insert(species, [
        {
            "name": name, "description": desc, "emoji": emoji, "rarity": rarity, "is_starter": starter,
            "coins_price": coins, "stars_price": stars, "bonus_pct": bonus, "max_supply": supply, "sold_count": 0,
            "is_active": True, "sort_order": i,
        }
        for i, (name, desc, emoji, rarity, starter, coins, stars, bonus, supply) in enumerate(SPECIES, start=1)
    ])
    op.bulk_insert(foods, [
        {
            "name": name, "description": desc, "emoji": emoji, "xp": xp, "coins_price": coins, "stars_price": stars,
            "is_active": True, "sort_order": i,
        }
        for i, (name, desc, emoji, xp, coins, stars) in enumerate(FOODS, start=1)
    ])
    op.bulk_insert(outfits, [
        {
            "name": name, "description": desc, "emoji": emoji, "slot": slot, "rarity": rarity, "coins_price": coins,
            "stars_price": stars, "max_supply": supply, "sold_count": 0, "is_active": True, "sort_order": i,
        }
        for i, (name, desc, emoji, slot, rarity, coins, stars, supply) in enumerate(OUTFITS, start=1)
    ])


def downgrade() -> None:
    for name, _type, _default in reversed(CONFIG):
        op.drop_column("game_config", name)
    op.drop_index("ix_mascot_feedings_user_day", table_name="mascot_feedings")
    op.drop_index("ix_mascot_feedings_user_id", table_name="mascot_feedings")
    op.drop_table("mascot_feedings")
    op.drop_table("mascot_daily_cares")
    op.drop_index("ix_user_mascot_outfits_user_id", table_name="user_mascot_outfits")
    op.drop_table("user_mascot_outfits")
    op.drop_table("mascot_outfits")
    op.drop_table("mascot_foods")
    op.drop_index("uq_user_mascots_one_active", table_name="user_mascots")
    op.drop_index("ix_user_mascots_user_id", table_name="user_mascots")
    op.drop_table("user_mascots")
    op.drop_table("mascot_species")
    # transaction_type_enum keeps the mascot_* values (Postgres cannot drop an enum value).
