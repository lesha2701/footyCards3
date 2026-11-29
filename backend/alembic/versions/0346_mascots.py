"""«Талисманы»: pets on the player's profile (services/mascot_service.py).

Tables for species, owned mascots, food, outfits and backgrounds (owned by
the player), the once-a-day care and the feeding log; GameConfig
growth/bonus numbers; transaction types. Seeds 16 species (3 free
starters, rare/epic for coins, legendary for Stars — two of them limited
editions), 5 treats, 8 outfits and 6 backgrounds (the lawn is free), with
their pictures in static/mascots/ (transparent webp; the emoji stays the
fallback) and, per species, where each outfit slot sits on its picture.

Revision ID: 0346
Revises: 0345
"""
from alembic import op
import sqlalchemy as sa

revision = "0346"
down_revision = "0345"
branch_labels = None
depends_on = None

# slug (static/mascots/species/<slug>.webp), name, description, emoji, rarity, is_starter, coins, stars,
# bonus_pct, max_supply
SPECIES = [
    ("fox", "Лисёнок", "Хитрый и быстрый — читает игру на шаг вперёд.", "🦊", "common", True, 2500, 0, 0, None),
    ("puppy", "Щенок", "Верный болельщик: встречает тебя после каждого матча.", "🐶", "common", True, 2500, 0, 0, None),
    ("kitten", "Котёнок", "Гуляет сам по себе, но на трибуне всегда рядом.", "🐱", "common", True, 2500, 0, 0, None),
    ("owl", "Сова-вратарь", "Не спит ночами и ловит всё, что летит в ворота.", "🦉", "rare", False, 8000, 0, 10, None),
    ("penguin", "Пингвин", "Невозмутим даже в серии пенальти.", "🐧", "rare", False, 8000, 0, 10, None),
    ("bear", "Медвежонок", "Крепкий защитник, обнимает соперников до свистка.", "🐻", "rare", False, 8000, 0, 10, None),
    ("raccoon", "Енот", "Мастер финтов и тайных передач.", "🦝", "rare", False, 8000, 0, 10, None),
    ("wolf", "Волк", "Вожак стаи — ведёт команду в атаку.", "🐺", "epic", False, 20000, 149, 20, None),
    ("panda", "Панда", "Спокойствие, бамбук и удар со штрафного.", "🐼", "epic", False, 20000, 149, 20, None),
    ("tiger", "Тигрёнок", "Рвётся в бой с первой минуты.", "🐯", "epic", False, 20000, 149, 20, None),
    ("eagle", "Орёл", "Видит всё поле с высоты птичьего полёта.", "🦅", "epic", False, 20000, 149, 20, None),
    ("dragon", "Дракончик", "Маленький, но уже дышит огнём на чужие ворота.", "🐲", "legendary", False, 0, 299, 35, None),
    ("phoenix", "Птенец феникса", "Возрождается после каждого поражения.", "🐦‍🔥", "legendary", False, 0, 299, 35, None),
    ("unicorn", "Единорог", "Редкий, как гол со своей половины поля.", "🦄", "legendary", False, 0, 299, 35, None),
    ("griffin", "Грифон", "Полулев-полуорёл. Лимитированный тираж.", "🪽", "legendary", False, 0, 399, 40, 300),
    ("lion_gold", "Золотой львёнок", "Царь трибун. Самый редкий талисман — всего 100 штук.", "🦁", "legendary", False, 0, 499, 50, 100),
    ("husky_jack", "Хаски Джек", "Капитан стаи: повязка на руке, мяч под лапой.", "🐕", "legendary", False, 0, 349, 40, None),
]

# Where each outfit slot sits on a species picture: [x%, y%, width%] of the
# square canvas (head/feet: the item's bottom edge, neck/back: its top edge,
# eyes: its center) — mascot_service.DEFAULT_ANCHORS; editable in the admin.
ANCHORS = {
    "bear": {"head": [43, 18, 34], "eyes": [43, 32, 26], "neck": [45, 42, 26], "back": [45, 40, 52], "feet": [47, 97, 27]},
    "dragon": {"head": [55, 22, 24], "eyes": [57, 34, 20], "neck": [53, 49, 16], "back": [47, 44, 40], "feet": [42, 89, 22]},
    "eagle": {"head": [52, 15, 24], "eyes": [52, 26, 22], "neck": [52, 40, 18], "back": [52, 35, 40], "feet": [53, 77, 15]},
    "husky_jack": {"head": [50, 15, 28], "eyes": [50, 21, 24], "neck": [50, 33, 20], "back": [52, 36, 40], "feet": [33, 98, 18]},
    "fox": {"head": [50, 17, 34], "eyes": [52, 30, 27], "neck": [51, 42, 22], "back": [52, 42, 42], "feet": [45, 96, 26]},
    "griffin": {"head": [50, 22, 24], "eyes": [51, 31, 20], "neck": [48, 44, 18], "back": [47, 42, 44], "feet": [40, 97, 27]},
    "kitten": {"head": [48, 20, 32], "eyes": [48, 33, 26], "neck": [48, 46, 18], "back": [48, 45, 34], "feet": [48, 60, 20]},
    "lion_gold": {"head": [48, 18, 32], "eyes": [49, 31, 26], "neck": [49, 49, 20], "back": [48, 45, 48], "feet": [50, 93, 27]},
    "owl": {"head": [52, 24, 26], "eyes": [52, 34, 24], "neck": [52, 46, 16], "back": [48, 45, 40], "feet": [17, 84, 15]},
    "panda": {"head": [36, 18, 34], "eyes": [37, 32, 28], "neck": [38, 48, 20], "back": [38, 47, 40], "feet": [32, 93, 21]},
    "penguin": {"head": [47, 15, 32], "eyes": [49, 27, 26], "neck": [48, 43, 24], "back": [48, 42, 44], "feet": [55, 92, 24]},
    "phoenix": {"head": [58, 22, 24], "eyes": [58, 33, 22], "neck": [56, 44, 16], "back": [53, 44, 44], "feet": [50, 93, 24]},
    "puppy": {"head": [50, 14, 32], "eyes": [50, 25, 24], "neck": [50, 39, 18], "back": [50, 40, 40], "feet": [50, 95, 27]},
    "raccoon": {"head": [52, 17, 32], "eyes": [53, 31, 28], "neck": [50, 44, 18], "back": [46, 44, 42], "feet": [42, 95, 26]},
    "tiger": {"head": [47, 20, 34], "eyes": [47, 34, 26], "neck": [47, 49, 18], "back": [48, 47, 40], "feet": [38, 88, 22]},
    "unicorn": {"head": [45, 15, 24], "eyes": [46, 27, 22], "neck": [47, 38, 14], "back": [52, 40, 30], "feet": [50, 68, 16]},
    "wolf": {"head": [50, 18, 32], "eyes": [51, 30, 26], "neck": [50, 44, 18], "back": [50, 44, 44], "feet": [50, 97, 30]},
}

# slug (static/mascots/food/<slug>.webp), name, description, emoji, xp, coins, stars
FOODS = [
    ("bone", "Косточка", "Скромное, но любимое лакомство.", "🦴", 30, 300, 0),
    ("drink", "Спортивный напиток", "Восстанавливает силы после тренировки.", "🥤", 60, 600, 0),
    ("bar", "Протеиновый батончик", "Сытно и полезно — для роста.", "🍫", 120, 1200, 0),
    ("cake", "Праздничный торт", "Как после победы в финале.", "🎂", 400, 0, 25),
    ("apple_gold", "Золотое яблоко", "Талисман растёт на глазах.", "🍎", 1200, 0, 75),
]

# slug (static/mascots/outfits/<slug>.webp), name, description, emoji, slot, rarity, coins, stars, max_supply
OUTFITS = [
    ("beanie", "Шапка болельщика", "Тёплая, с помпоном — на любой выезд.", "🧶", "head", "common", 1500, 0, None),
    ("scarf", "Клубный шарф", "Тёплый и в цветах команды.", "🧣", "neck", "common", 1500, 0, None),
    ("boots", "Бутсы", "Маленькие бутсы для маленьких лап.", "👟", "feet", "common", 2000, 0, None),
    ("cap", "Кепка вратаря", "С перчатками на козырьке — для тех, кто тащит в рамке.", "🧢", "head", "rare",
     4000, 0, None),
    ("sunglasses", "Солнечные очки", "Звезда даже на тренировке.", "🕶️", "eyes", "epic", 8000, 79, None),
    ("laurel", "Лавровый венок", "Для героя финала.", "🌿", "head", "epic", 12000, 129, None),
    ("cape", "Плащ чемпиона", "Красный, с золотой каймой и мячом на застёжке.", "🦸", "back", "epic", 0, 99, None),
    ("crown", "Корона", "Только для королей поля. Тираж 300.", "👑", "head", "legendary", 0, 249, 300),
]

# slug (static/mascots/backgrounds/<slug>.webp), name, description, emoji, gradient, rarity, coins, stars,
# max_supply — the free lawn is everyone's default scene.
BACKGROUNDS = [
    ("lawn", "Поляна у стадиона", "Зелёная травка и маленькие ворота.", "🌳", "#4ade80,#14532d", "common",
     0, 0, None),
    ("locker", "Раздевалка", "Шкафчики, форма и запах победы.", "🚪", "#64748b,#0f172a", "common", 3000, 0, None),
    ("beach", "Пляж", "Пляжный футбол на закате.", "🏖️", "#38bdf8,#f59e0b", "rare", 6000, 0, None),
    ("night_stadium", "Ночной стадион", "Прожекторы и полные трибуны.", "🏟️", "#1e3a8a,#020617", "epic",
     15000, 79, None),
    ("podium", "Пьедестал с кубком", "Первое место — твоё.", "🏆", "#facc15,#78350f", "epic", 0, 129, None),
    ("space", "Космос", "Футбол среди звёзд. Тираж 500.", "🌌", "#4c1d95,#020617", "legendary", 0, 199, 500),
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
        sa.Column("anchors", sa.JSON(), nullable=True),
        *_timestamps(),
    )
    backgrounds = op.create_table(
        "mascot_backgrounds",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("description", sa.String(255), nullable=False, server_default=""),
        sa.Column("emoji", sa.String(16), nullable=False, server_default="🏟️"),
        sa.Column("gradient", sa.String(64), nullable=False, server_default="#1f3b2d,#0b1410"),
        sa.Column("image_path", sa.String(255), nullable=True),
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
        "user_mascot_backgrounds",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("background_id", sa.Integer(), sa.ForeignKey("mascot_backgrounds.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("source", sa.String(16), nullable=False, server_default="coins"),
        sa.Column("serial_number", sa.Integer(), nullable=True),
        sa.Column("acquired_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "background_id", name="uq_user_mascot_backgrounds_once"),
    )
    op.create_index("ix_user_mascot_backgrounds_user_id", "user_mascot_backgrounds", ["user_id"])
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
        sa.Column("background_id", sa.Integer(), sa.ForeignKey("mascot_backgrounds.id", ondelete="SET NULL"),
                  nullable=True),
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
            "name": name, "description": desc, "emoji": emoji, "image_path": f"mascots/species/{slug}.webp",
            "rarity": rarity, "is_starter": starter, "coins_price": coins, "stars_price": stars, "bonus_pct": bonus,
            "max_supply": supply, "sold_count": 0, "is_active": True, "sort_order": i, "anchors": ANCHORS[slug],
        }
        for i, (slug, name, desc, emoji, rarity, starter, coins, stars, bonus, supply) in enumerate(SPECIES, start=1)
    ])
    op.bulk_insert(foods, [
        {
            "name": name, "description": desc, "emoji": emoji, "image_path": f"mascots/food/{slug}.webp", "xp": xp,
            "coins_price": coins, "stars_price": stars, "is_active": True, "sort_order": i,
        }
        for i, (slug, name, desc, emoji, xp, coins, stars) in enumerate(FOODS, start=1)
    ])
    op.bulk_insert(outfits, [
        {
            "name": name, "description": desc, "emoji": emoji, "image_path": f"mascots/outfits/{slug}.webp",
            "slot": slot, "rarity": rarity, "coins_price": coins, "stars_price": stars, "max_supply": supply,
            "sold_count": 0, "is_active": True, "sort_order": i,
        }
        for i, (slug, name, desc, emoji, slot, rarity, coins, stars, supply) in enumerate(OUTFITS, start=1)
    ])
    op.bulk_insert(backgrounds, [
        {
            "name": name, "description": desc, "emoji": emoji, "gradient": gradient,
            "image_path": f"mascots/backgrounds/{slug}.webp", "rarity": rarity, "coins_price": coins,
            "stars_price": stars, "max_supply": supply, "sold_count": 0, "is_active": True, "sort_order": i,
        }
        for i, (slug, name, desc, emoji, gradient, rarity, coins, stars, supply) in enumerate(BACKGROUNDS, start=1)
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
    op.drop_index("ix_user_mascot_backgrounds_user_id", table_name="user_mascot_backgrounds")
    op.drop_table("user_mascot_backgrounds")
    op.drop_table("mascot_backgrounds")
    op.drop_table("mascot_species")
    # transaction_type_enum keeps the mascot_* values (Postgres cannot drop an enum value).
