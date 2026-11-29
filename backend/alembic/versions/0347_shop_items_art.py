"""New shop goods with art: seven gifts, «Имущество», two picture profile
frames and four picture profile backgrounds.

- Gifts (`gift_sets`, bundle, Stars): art in static/gift_sets/<key>.webp.
  A gift opens one pack kind `pack_count` times, so «guarantees» are picked
  by the pack: the coin pack with a guaranteed epic («elite», else the
  priciest such coin pack) or «Легенда дня» (one legendary card).
- «Имущество» (`lifestyle_items`): art in static/lifestyle/<key>.webp. Items
  already sold under the same name («Квартира у стадиона», «Личный самолёт»,
  «Яхта») only get the picture — their prices and effects stay.
- Cosmetics: frames are pictures over the avatar
  (frontend assets/profile/frame/<style_key>.webp), backgrounds are pictures
  (assets/profile/bg/<style_key>.webp).
Prices are ordinary rows, edited in the admin panel afterwards.

Revision ID: 0347
Revises: 0346
Create Date: 2026-11-29
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0347"
down_revision: Union[str, None] = "0346"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# name, description, art key, pack ("epic" | "legend"), pack count, coins, stars
GIFTS = (
    ("Шарф болельщика", "Тёплый привет с трибуны: пак и 500 монет.", "gift_scarf", "epic", 1, 500, 15),
    ("Билет на матч", "Место на трибуне рядом с тобой: 2 пака и 1 000 монет.", "gift_ticket", "epic", 2, 1000, 29),
    ("Букет из мячей", "Вместо цветов — мячи: 2 пака и 1 000 монет.", "gift_bouquet", "epic", 2, 1000, 29),
    ("Бутсы удачи", "Чтобы ноги сами забивали: 3 пака с гарантированной эпической и 2 500 монет.",
     "gift_boots", "epic", 3, 2500, 49),
    ("Кубок дружбы", "За дружбу, которая сильнее дерби: 5 паков и 5 000 монет.", "gift_cup", "epic", 5, 5000, 99),
    ("Золотой мяч", "Подарок как вручение награды: 3 легендарные карты и 3 000 монет.",
     "gift_golden_ball", "legend", 3, 3000, 199),
    ("Чемодан трансфера", "Сделка века: 7 легендарных карт и 10 000 монет.", "gift_briefcase", "legend", 7, 10000, 499),
)

# name, description, art key, category, emoji, coins, stars, prestige, max_supply, effect, value
LIFESTYLE = (
    ("Ретро-кабриолет", "Классика с откидным верхом — на тренировку с ветерком.", "life_retro_car", "car", "🚗",
     12000, 0, 35, None, "freshness_regen", 1),
    ("Электро-суперкар", "Тихий, быстрый и заряжен на победу.", "life_supercar", "car", "🏎️",
     0, 149, 90, None, "freshness_regen", 2),
    ("Гиперкар «Золотой»", "Тираж 30 штук. Номер на шильдике — твой.", "life_hypercar_gold", "car", "🏁",
     0, 499, 220, 30, "freshness_regen", 3),
    ("Пентхаус", "Вид на огни стадиона с последнего этажа.", "life_penthouse", "estate", "🏙️",
     0, 199, 100, None, "xp_bonus_pct", 3),
    ("Остров с полем", "Свой остров и своё поле. Всего 10 в мире.", "life_island", "estate", "🏝️",
     0, 999, 400, 10, "xp_bonus_pct", 5),
    ("Спортбар", "Болельщики смотрят матчи у тебя — и платят за это.", "life_sportsbar", "estate", "🍺",
     15000, 0, 40, None, "weekly_income", 600),
    ("Акции топ-клуба", "Доля в большом клубе и дивиденды каждую неделю.", "life_shares", "stocks", "📈",
     0, 149, 70, None, "weekly_income", 700),
    ("Телеканал", "Свой спортивный канал: эфир, реклама, рейтинги.", "life_tv", "stocks", "📺",
     0, 399, 160, None, "weekly_income", 1000),
    ("Тренировочный центр", "Поля, бассейн и восстановление по последнему слову.", "life_training", "other", "🏟️",
     0, 249, 110, None, "freshness_regen", 2),
)
# Items already in the catalog under these names only get the picture.
LIFESTYLE_ART = (
    ("Квартира у стадиона", "life_flat"),
    ("Личный самолёт", "life_jet"),
    ("Яхта", "life_yacht"),
)

# kind, name, description, style_key, stars, sort
COSMETICS = (
    ("profile_frame", "Капитанская повязка", "Рамка профиля: капитанская повязка с буквой «C»", "captain", 49, 30),
    ("profile_frame", "Золотая бутса", "Рамка профиля: золотые бутсы и лавры", "golden_boot", 99, 31),
    ("profile_background", "Тоннель", "Фон профиля: выход из тоннеля на поле", "tunnel", 29, 9),
    ("profile_background", "Раздевалка", "Фон профиля: раздевалка перед матчем", "locker", 39, 10),
    ("profile_background", "Ультрас", "Фон профиля: фаеры и баннеры на трибуне", "ultras_stands", 69, 11),
    ("profile_background", "Кубок", "Фон профиля: кубок в лучах прожекторов", "trophy_room", 99, 12),
)


def _pack(conn, kind: str):
    if kind == "legend":
        found = conn.execute(sa.text("SELECT id FROM packs WHERE slug = 'daily-legend' AND is_active")).scalar()
        if found is not None:
            return found
    found = conn.execute(sa.text("SELECT id FROM packs WHERE slug = 'elite' AND is_active")).scalar()
    if found is not None:
        return found
    return conn.execute(sa.text(
        "SELECT id FROM packs WHERE is_active AND stars_price IS NULL AND price > 0 "
        "AND guaranteed_min_rarity IN ('epic', 'legendary') AND available_until IS NULL "
        "AND player_pool = 'default' ORDER BY price DESC, id LIMIT 1"
    )).scalar()


def upgrade() -> None:
    conn = op.get_bind()
    for i, (name, descr, key, pack_kind, count, coins, stars) in enumerate(GIFTS):
        if conn.execute(sa.text("SELECT 1 FROM gift_sets WHERE name = :n"), {"n": name}).first():
            conn.execute(sa.text("UPDATE gift_sets SET is_active = true WHERE name = :n"), {"n": name})  # after a downgrade
            continue
        conn.execute(sa.text(
            "INSERT INTO gift_sets (name, description, image_path, pack_id, pack_count, coins_amount, stars_price, "
            "coins_price, kind, next_serial_number, is_active, sort_order, created_at, updated_at) "
            "VALUES (:name, :descr, :img, :pack, :count, :coins, :stars, 0, 'bundle', 1, true, :sort, now(), now())"
        ), {"name": name, "descr": descr, "img": f"gift_sets/{key}.webp", "pack": _pack(conn, pack_kind),
            "count": count, "coins": coins, "stars": stars, "sort": 400 + i})

    for i, (name, descr, key, category, emoji, coins, stars, prestige, supply, effect, value) in enumerate(LIFESTYLE):
        if conn.execute(sa.text("SELECT 1 FROM lifestyle_items WHERE name = :n"), {"n": name}).first():
            conn.execute(sa.text("UPDATE lifestyle_items SET is_active = true WHERE name = :n"), {"n": name})
            continue
        conn.execute(sa.text(
            "INSERT INTO lifestyle_items (name, description, category, emoji, image_path, coins_price, stars_price, "
            "prestige, max_supply, sold_count, is_active, sort_order, effect, effect_value, created_at, updated_at) "
            "VALUES (:name, :descr, :category, :emoji, :img, :coins, :stars, :prestige, :supply, 0, true, :sort, "
            ":effect, :value, now(), now())"
        ), {"name": name, "descr": descr, "category": category, "emoji": emoji, "img": f"lifestyle/{key}.webp",
            "coins": coins, "stars": stars, "prestige": prestige, "supply": supply, "sort": 400 + i,
            "effect": effect, "value": value})
    for name, key in LIFESTYLE_ART:
        conn.execute(sa.text(
            "UPDATE lifestyle_items SET image_path = :img WHERE name = :n AND image_path IS NULL"
        ), {"img": f"lifestyle/{key}.webp", "n": name})

    for kind, name, descr, key, stars, sort in COSMETICS:
        if conn.execute(sa.text(
            "SELECT 1 FROM cosmetics WHERE kind = :kind AND style_key = :key"
        ), {"kind": kind, "key": key}).first():
            conn.execute(sa.text(
                "UPDATE cosmetics SET is_active = true WHERE kind = :kind AND style_key = :key"
            ), {"kind": kind, "key": key})
            continue
        conn.execute(sa.text(
            "INSERT INTO cosmetics (kind, name, description, style_key, coins_price, stars_price, is_exclusive, "
            "is_active, sort_order, status, win_bonus_coins, created_at, updated_at) "
            "VALUES (:kind, :name, :descr, :key, 0, :stars, false, true, :sort, 0, 0, now(), now())"
        ), {"kind": kind, "name": name, "descr": descr, "key": key, "stars": stars, "sort": sort})


def downgrade() -> None:
    # Bought goods have owners: the new rows are switched off, never deleted.
    conn = op.get_bind()
    for name, *_ in GIFTS:
        conn.execute(sa.text("UPDATE gift_sets SET is_active = false WHERE name = :n"), {"n": name})
    for name, *_ in LIFESTYLE:
        conn.execute(sa.text("UPDATE lifestyle_items SET is_active = false WHERE name = :n"), {"n": name})
    for kind, _, _, key, _, _ in COSMETICS:
        conn.execute(sa.text(
            "UPDATE cosmetics SET is_active = false WHERE kind = :kind AND style_key = :key"
        ), {"kind": kind, "key": key})
