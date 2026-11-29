"""«Талисманы» (services/mascot_service.py): the free starter pick, growth
from logins/games/care/food, level coins, the mild «грустит» mood, coin and
Stars purchases (limited editions, raced duplicates), outfits, the public
view and the admin catalog."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

import app.core.rate_limit as rate_limit_module
from app.config import get_settings
from app.core.timeutil import local_today
from app.models.enums import GameSessionStatus, GameType, TransactionType
from app.models.game import GameSession
from app.models.game_config import GameConfig
from app.models.mascot import (
    MascotBackground,
    MascotDailyCare,
    MascotFeeding,
    MascotFood,
    MascotOutfit,
    MascotSpecies,
    UserMascot,
    UserMascotBackground,
    UserMascotOutfit,
)
from app.models.transaction import CoinTransaction
from app.models.user_activity import UserDailyActivity
from app.services import mascot_service, stars_payment_service
from tests.factories import get_user_by_telegram_id
from tests.utils import telegram_headers

API = "/api/v1/mascots"
INTERNAL = {"X-Internal-Secret": get_settings().internal_api_secret}


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    rate_limit_module._hits.clear()

    async def fake_link(payload_token, title, description, stars_amount, subscription_period=None):
        return f"https://t.me/invoice/{payload_token}"

    monkeypatch.setattr(stars_payment_service, "_request_telegram_invoice_link", fake_link)
    yield


async def _config(db_session, **overrides) -> GameConfig:
    config = await db_session.get(GameConfig, 1)
    if config is None:
        config = GameConfig(id=1)
        db_session.add(config)
    config.mascots_enabled = True
    for key, value in overrides.items():
        setattr(config, key, value)
    await db_session.commit()
    return config


async def _species(db_session, **kw) -> MascotSpecies:
    data = dict(name="Лисёнок", emoji="🦊", rarity="common", is_starter=True)
    data.update(kw)
    row = MascotSpecies(**data)
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)
    return row


async def _food(db_session, **kw) -> MascotFood:
    data = dict(name="Косточка", emoji="🦴", xp=30, coins_price=300)
    data.update(kw)
    row = MascotFood(**data)
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)
    return row


async def _outfit(db_session, **kw) -> MascotOutfit:
    data = dict(name="Кепка", emoji="🧢", slot="head", coins_price=1500)
    data.update(kw)
    row = MascotOutfit(**data)
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)
    return row


async def _background(db_session, **kw) -> MascotBackground:
    data = dict(name="Поляна", emoji="🌳", gradient="#4ade80,#14532d")
    data.update(kw)
    row = MascotBackground(**data)
    db_session.add(row)
    await db_session.commit()
    await db_session.refresh(row)
    return row


async def _register(client, db_session, telegram_id, bot_token, balance=10_000):
    headers = telegram_headers(telegram_id, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)
    user = await get_user_by_telegram_id(db_session, telegram_id)
    user.balance = balance
    await db_session.commit()
    return headers, user


async def _pay(client, token, telegram_id, stars, charge):
    pre = await client.post("/api/v1/internal/stars-payments/pre-checkout", headers=INTERNAL,
                            json={"payload_token": token, "total_amount": stars})
    resp = await client.post("/api/v1/internal/stars-payments/deliver", headers=INTERNAL, json={
        "payload_token": token, "telegram_user_id": telegram_id, "telegram_payment_charge_id": charge,
        "total_amount": stars,
    })
    return pre.json(), resp


async def _mascot(db_session, user_id) -> UserMascot:
    return (await db_session.execute(
        select(UserMascot).where(UserMascot.user_id == user_id, UserMascot.is_active.is_(True))
        .execution_options(populate_existing=True)
    )).unique().scalar_one()


# --- growth math --------------------------------------------------------------------------------


def test_levels_cost_more_each_time_and_stop_at_the_cap():
    config = GameConfig(mascot_xp_per_level=100, mascot_max_level=3)
    mascot = UserMascot(level=1, xp=0, total_xp=0)
    assert mascot_service.add_xp(mascot, 99, config) == 0 and mascot.level == 1
    assert mascot_service.add_xp(mascot, 1, config) == 1 and (mascot.level, mascot.xp) == (2, 0)
    # 2 → 3 costs 200; the rest is kept in total_xp only at the top level.
    assert mascot_service.add_xp(mascot, 500, config) == 1
    assert (mascot.level, mascot.xp, mascot.total_xp) == (3, 0, 600)
    assert mascot_service.add_xp(mascot, 50, config) == 0 and mascot.total_xp == 650


def test_care_coins_grow_with_level_and_species_bonus_up_to_the_cap():
    config = GameConfig(mascot_care_coins_base=20, mascot_care_coins_per_level=5, mascot_care_coins_max=100)
    mascot = UserMascot(level=4)
    mascot.species = MascotSpecies(bonus_pct=50)
    assert mascot_service.care_coins(mascot, config) == 60  # (20 + 4×5) × 1.5
    mascot.level = 30
    assert mascot_service.care_coins(mascot, config) == 100


def test_missed_days_only_make_it_sad():
    config = GameConfig(mascot_sad_after_days=2)
    today = local_today()
    mascot = UserMascot(level=5, xp=40, acquired_at=datetime.now(timezone.utc) - timedelta(days=10))
    mascot.last_care_day = today
    assert mascot_service.mood(mascot, config, today) == "happy"
    mascot.last_care_day = today - timedelta(days=1)
    assert mascot_service.mood(mascot, config, today) == "ok"
    mascot.last_care_day = today - timedelta(days=5)
    assert mascot_service.mood(mascot, config, today) == "sad"
    assert (mascot.level, mascot.xp) == (5, 40)


# --- starter, care, growth ----------------------------------------------------------------------


async def test_free_starter_pick_once(client, db_session, bot_token):
    await _config(db_session)
    fox = await _species(db_session)
    wolf = await _species(db_session, name="Волк", rarity="epic", is_starter=False, coins_price=20000)
    headers, user = await _register(client, db_session, 840001, bot_token, balance=0)

    view = (await client.get(API, headers=headers)).json()
    assert view["can_pick_starter"] and view["active"] is None
    assert (await client.post(f"{API}/starter", headers=headers, json={"species_id": wolf.id})).status_code == 404
    resp = await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["active"]["name"] == "Лисёнок" and body["active"]["level"] == 1 and not body["can_pick_starter"]
    assert (await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})).status_code == 409
    await db_session.refresh(user)
    assert user.balance == 0


async def test_care_once_a_day_pays_level_coins(client, db_session, bot_token):
    await _config(db_session, mascot_care_xp=40, mascot_care_coins_base=20, mascot_care_coins_per_level=5,
                  mascot_care_coins_max=300, mascot_login_xp=0, mascot_game_xp=0)
    fox = await _species(db_session)
    headers, user = await _register(client, db_session, 840002, bot_token, balance=0)
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})

    resp = await client.post(f"{API}/care", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["cared_coins"] == 25 and body["new_balance"] == 25
    assert body["active"]["mood"] == "happy" and body["active"]["xp"] == 40 and body["care"]["cared_today"]
    assert (await client.post(f"{API}/care", headers=headers)).status_code == 409
    assert (await db_session.execute(select(func.count()).select_from(MascotDailyCare))).scalar_one() == 1
    tx = (await db_session.execute(select(CoinTransaction).where(CoinTransaction.user_id == user.id))).scalars().all()
    assert [t.type for t in tx if t.type != TransactionType.starting_balance] == [TransactionType.mascot_care_coins]


async def test_logins_and_games_grow_the_active_mascot_with_a_daily_game_cap(client, db_session, bot_token):
    await _config(db_session, mascot_login_xp=30, mascot_game_xp=10, mascot_games_daily_cap=3,
                  mascot_xp_per_level=1000)
    fox = await _species(db_session)
    headers, user = await _register(client, db_session, 840003, bot_token)
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    mascot = await _mascot(db_session, user.id)
    # Backdate the adoption: two earlier active days, games then and today.
    now = datetime.now(timezone.utc)
    today = local_today()
    mascot.acquired_at = now - timedelta(days=3)
    mascot.games_synced_at = now - timedelta(days=3)
    mascot.login_synced_day = today - timedelta(days=3)
    for back in (2, 1):
        db_session.add(UserDailyActivity(user_id=user.id, day=today - timedelta(days=back)))
    for _ in range(5):  # two days ago: 5 games, capped to 3
        db_session.add(GameSession(user_id=user.id, game_type=GameType.memory_sequence, status=GameSessionStatus.won,
                                   created_at=now - timedelta(days=2)))
    for _ in range(2):
        db_session.add(GameSession(user_id=user.id, game_type=GameType.memory_sequence, status=GameSessionStatus.won,
                                   created_at=now - timedelta(seconds=30)))
    db_session.add(GameSession(user_id=user.id, game_type=GameType.memory_sequence, status=GameSessionStatus.in_progress,
                               created_at=now - timedelta(seconds=20)))
    await db_session.commit()

    body = (await client.get(API, headers=headers)).json()
    # 3 login days (2 earlier + today) × 30, (3 + 2) games × 10.
    assert body["active"]["total_xp"] == 90 + 50
    assert body["growth"]["games_today"] == 2
    # A second open doesn't count anything twice.
    assert (await client.get(API, headers=headers)).json()["active"]["total_xp"] == 140


async def test_only_the_active_mascot_grows_and_switching_keeps_xp(client, db_session, bot_token):
    await _config(db_session, mascot_login_xp=30, mascot_game_xp=0)
    fox = await _species(db_session)
    pup = await _species(db_session, name="Щенок", coins_price=2500)
    headers, user = await _register(client, db_session, 840004, bot_token)
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    body = (await client.post(f"{API}/species/{pup.id}/buy", headers=headers)).json()
    assert body["active"]["name"] == "Лисёнок" and len(body["mascots"]) == 2
    pup_row = next(m for m in body["mascots"] if m["species_id"] == pup.id)
    body = (await client.post(f"{API}/active", headers=headers, json={"user_mascot_id": pup_row["id"]})).json()
    assert body["active"]["name"] == "Щенок"
    fox_row = next(m for m in body["mascots"] if m["species_id"] == fox.id)
    assert fox_row["total_xp"] == 30 and not fox_row["is_active"]
    assert body["active"]["total_xp"] == 0  # grows from now on, not for the past


# --- coins: species, food, outfits --------------------------------------------------------------


async def test_buy_species_for_coins_limited_edition(client, db_session, bot_token):
    await _config(db_session)
    owl = await _species(db_session, name="Сова-вратарь", rarity="rare", is_starter=False, coins_price=8000, max_supply=1)
    star = await _species(db_session, name="Дракончик", rarity="legendary", is_starter=False, stars_price=299)
    headers, user = await _register(client, db_session, 840005, bot_token, balance=9000)
    other, _ = await _register(client, db_session, 840006, bot_token, balance=9000)

    assert (await client.post(f"{API}/species/{star.id}/buy", headers=headers)).status_code == 409
    body = (await client.post(f"{API}/species/{owl.id}/buy", headers=headers)).json()
    assert body["new_balance"] == 1000 and body["active"]["serial_number"] == 1 and body["active"]["max_supply"] == 1
    assert (await client.post(f"{API}/species/{owl.id}/buy", headers=headers)).status_code == 409
    sold_out = await client.post(f"{API}/species/{owl.id}/buy", headers=other)
    assert sold_out.status_code == 409 and "распродан" in sold_out.json()["error"]["message"]


async def test_feed_for_coins_is_idempotent_and_limited_per_day(client, db_session, bot_token):
    await _config(db_session, mascot_coin_feeds_per_day=2, mascot_xp_per_level=100, mascot_login_xp=0)
    fox = await _species(db_session)
    bone = await _food(db_session, xp=150, coins_price=300)
    headers, user = await _register(client, db_session, 840007, bot_token, balance=5000)
    assert (await client.post(f"{API}/feed", headers=headers, json={"food_id": bone.id})).status_code == 409
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})

    first = await client.post(f"{API}/feed", headers=headers, json={"food_id": bone.id, "idempotency_key": "k1"})
    assert first.status_code == 200, first.text
    assert first.json()["active"]["level"] == 2 and first.json()["levels_gained"] == 1
    again = await client.post(f"{API}/feed", headers=headers, json={"food_id": bone.id, "idempotency_key": "k1"})
    assert again.status_code == 200 and again.json()["new_balance"] == 4700
    assert (await client.post(f"{API}/feed", headers=headers, json={"food_id": bone.id, "idempotency_key": "k2"})).json()["coin_feeds_left"] == 0
    limit = await client.post(f"{API}/feed", headers=headers, json={"food_id": bone.id, "idempotency_key": "k3"})
    assert limit.status_code == 409 and limit.json()["error"]["details"]["reason"] == "feed_limit"
    await db_session.refresh(user)
    assert user.balance == 4400


async def test_outfits_auto_equip_and_slots_are_checked(client, db_session, bot_token):
    await _config(db_session)
    fox = await _species(db_session)
    cap = await _outfit(db_session)
    scarf = await _outfit(db_session, name="Шарф", emoji="🧣", slot="neck", coins_price=1000)
    headers, user = await _register(client, db_session, 840008, bot_token, balance=3000)
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})

    body = (await client.post(f"{API}/outfits/{cap.id}/buy", headers=headers)).json()
    assert [o["name"] for o in body["active"]["outfit"]] == ["Кепка"] and body["new_balance"] == 1500
    mascot_id = body["active"]["id"]
    assert (await client.post(f"{API}/outfits/{cap.id}/buy", headers=headers)).status_code == 409
    wrong = await client.post(f"{API}/{mascot_id}/equip", headers=headers, json={"slot": "neck", "outfit_id": cap.id})
    assert wrong.status_code == 409
    not_owned = await client.post(f"{API}/{mascot_id}/equip", headers=headers, json={"slot": "neck", "outfit_id": scarf.id})
    assert not_owned.status_code == 404
    off = (await client.post(f"{API}/{mascot_id}/equip", headers=headers, json={"slot": "head", "outfit_id": None})).json()
    assert off["active"]["outfit"] == []
    on = (await client.post(f"{API}/{mascot_id}/equip", headers=headers, json={"slot": "head", "outfit_id": cap.id})).json()
    assert on["active"]["outfit"][0]["slot"] == "head"


async def test_public_view_and_rename(client, db_session, bot_token):
    await _config(db_session)
    fox = await _species(db_session)
    headers, user = await _register(client, db_session, 840009, bot_token)
    viewer, _ = await _register(client, db_session, 840010, bot_token)
    assert (await client.get(f"{API}/users/{user.id}", headers=viewer)).json()["active"] is None
    body = (await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})).json()
    await client.post(f"{API}/{body['active']['id']}/rename", headers=headers, json={"nickname": "  Рыжик "})
    public = (await client.get(f"{API}/users/{user.id}", headers=viewer)).json()
    assert public["active"]["name"] == "Рыжик" and public["active"]["species_name"] == "Лисёнок"
    assert public["count"] == 1


async def test_disabled_closes_actions_and_hides_public(client, db_session, bot_token):
    await _config(db_session, mascots_enabled=False)
    fox = await _species(db_session)
    headers, user = await _register(client, db_session, 840011, bot_token)
    resp = await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    assert resp.status_code == 409 and resp.json()["error"]["details"]["reason"] == "disabled"
    assert (await client.get(f"{API}/users/{user.id}", headers=headers)).json()["enabled"] is False


# --- Stars ---------------------------------------------------------------------------------------


async def test_stars_species_limited_edition_and_raced_duplicate_refunds(client, db_session, bot_token):
    await _config(db_session)
    lion = await _species(db_session, name="Золотой львёнок", rarity="legendary", is_starter=False,
                          stars_price=499, max_supply=5, bonus_pct=50)
    headers, user = await _register(client, db_session, 840012, bot_token, balance=0)

    invoices = [
        (await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "species", "item_id": lion.id})).json()
        for _ in range(2)
    ]
    assert invoices[0]["stars_amount"] == 499
    for inv in invoices:  # both pass pre-checkout before either is delivered
        pre = await client.post("/api/v1/internal/stars-payments/pre-checkout", headers=INTERNAL,
                                json={"payload_token": inv["payload_token"], "total_amount": 499})
        assert pre.json()["ok"]
    for i, inv in enumerate(invoices):
        _, resp = await _pay(client, inv["payload_token"], 840012, 499, f"mascot-{i}")
        assert resp.status_code == 200, resp.text
    rows = (await db_session.execute(select(UserMascot).where(UserMascot.user_id == user.id))).unique().scalars().all()
    assert len(rows) == 1 and rows[0].source == "stars" and rows[0].serial_number == 1 and rows[0].is_active
    await db_session.refresh(user)
    assert user.balance == 499 * 100  # the second paid copy came back as coins
    await db_session.refresh(lion)
    assert lion.sold_count == 1
    again = await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "species", "item_id": lion.id})
    assert again.status_code == 409


async def test_stars_sold_out_is_refused_at_pre_checkout(client, db_session, bot_token):
    await _config(db_session)
    griffin = await _species(db_session, name="Грифон", rarity="legendary", is_starter=False, stars_price=399, max_supply=1)
    a, _ = await _register(client, db_session, 840013, bot_token)
    b, _ = await _register(client, db_session, 840014, bot_token)
    inv_a = (await client.post(f"{API}/stars-invoice", headers=a, json={"kind": "species", "item_id": griffin.id})).json()
    inv_b = (await client.post(f"{API}/stars-invoice", headers=b, json={"kind": "species", "item_id": griffin.id})).json()
    pre, resp = await _pay(client, inv_a["payload_token"], 840013, 399, "griffin-a")
    assert pre["ok"] and resp.status_code == 200
    pre = await client.post("/api/v1/internal/stars-payments/pre-checkout", headers=INTERNAL,
                            json={"payload_token": inv_b["payload_token"], "total_amount": 399})
    assert pre.json()["ok"] is False


async def test_stars_food_and_outfit(client, db_session, bot_token):
    await _config(db_session, mascot_xp_per_level=100, mascot_login_xp=0)
    fox = await _species(db_session)
    cake = await _food(db_session, name="Торт", xp=400, coins_price=0, stars_price=25)
    crown = await _outfit(db_session, name="Корона", emoji="👑", rarity="legendary", coins_price=0, stars_price=249,
                          max_supply=300)
    headers, user = await _register(client, db_session, 840015, bot_token)
    no_mascot = await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "food", "item_id": cake.id})
    assert no_mascot.status_code == 409
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})

    inv = (await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "food", "item_id": cake.id})).json()
    pre, resp = await _pay(client, inv["payload_token"], 840015, 25, "cake-1")
    assert pre["ok"] and resp.status_code == 200, resp.text
    mascot = await _mascot(db_session, user.id)
    assert mascot.level == 3 and mascot.xp == 100  # 400 = 100 + 200 + 100
    assert (await db_session.execute(select(MascotFeeding.source))).scalars().all() == ["stars"]

    inv = (await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "outfit", "item_id": crown.id})).json()
    pre, resp = await _pay(client, inv["payload_token"], 840015, 249, "crown-1")
    assert pre["ok"] and resp.status_code == 200, resp.text
    owned = (await db_session.execute(select(UserMascotOutfit))).unique().scalars().all()
    assert [(o.outfit_id, o.serial_number) for o in owned] == [(crown.id, 1)]
    mascot = await _mascot(db_session, user.id)
    assert mascot.outfit == {"head": crown.id}
    # Coins-only purchase refused for a Stars-only outfit.
    assert (await client.post(f"{API}/outfits/{crown.id}/buy", headers=headers)).status_code == 409


async def test_backgrounds_free_default_buy_put_on_and_stars(client, db_session, bot_token):
    await _config(db_session)
    fox = await _species(db_session, anchors={"head": [40, 10, 30]})
    lawn = await _background(db_session, image_path="mascots/backgrounds/lawn.webp")
    locker = await _background(db_session, name="Раздевалка", coins_price=3000)
    space = await _background(db_session, name="Космос", stars_price=199, max_supply=1)
    headers, user = await _register(client, db_session, 840017, bot_token, balance=5000)
    body = (await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})).json()
    active = body["active"]
    # The free lawn is everyone's default scene; anchors merge with the defaults.
    assert active["background"]["id"] == lawn.id and active["background"]["gradient"] == "#4ade80,#14532d"
    assert active["anchors"]["head"] == [40, 10, 30] and active["anchors"]["eyes"] == mascot_service.DEFAULT_ANCHORS["eyes"]
    by_id = {b["id"]: b for b in body["backgrounds"]}
    assert by_id[lawn.id]["free"] and by_id[lawn.id]["owned"] and not by_id[locker.id]["owned"]
    # Not owned → can't be put on; the free one can't be bought.
    mid = active["id"]
    assert (await client.post(f"{API}/{mid}/background", headers=headers, json={"background_id": locker.id})).status_code == 404
    assert (await client.post(f"{API}/backgrounds/{lawn.id}/buy", headers=headers)).status_code == 409
    assert (await client.post(f"{API}/backgrounds/{space.id}/buy", headers=headers)).status_code == 409  # Stars only
    # Bought for coins → put behind the active mascot at once.
    body = (await client.post(f"{API}/backgrounds/{locker.id}/buy", headers=headers)).json()
    assert body["new_balance"] == 2000 and body["active"]["background"]["id"] == locker.id
    assert (await client.post(f"{API}/backgrounds/{locker.id}/buy", headers=headers)).status_code == 409
    body = (await client.post(f"{API}/{mid}/background", headers=headers, json={"background_id": None})).json()
    assert body["active"]["background"]["id"] == lawn.id
    # Stars: a limited scene, the second buyer is refused at pre-checkout.
    inv = (await client.post(f"{API}/stars-invoice", headers=headers, json={"kind": "background", "item_id": space.id})).json()
    pre, resp = await _pay(client, inv["payload_token"], 840017, 199, "space-1")
    assert pre["ok"] and resp.status_code == 200, resp.text
    owned = (await db_session.execute(select(UserMascotBackground))).unique().scalars().all()
    assert sorted((o.background_id, o.serial_number) for o in owned) == [(locker.id, 1), (space.id, 1)]
    assert (await _mascot(db_session, user.id)).background_id == space.id
    other, _ = await _register(client, db_session, 840018, bot_token)
    await client.post(f"{API}/starter", headers=other, json={"species_id": fox.id})
    sold_out = await client.post(f"{API}/stars-invoice", headers=other, json={"kind": "background", "item_id": space.id})
    assert sold_out.status_code == 409
    # Others see the scene on the public profile.
    public = (await client.get(f"{API}/users/{user.id}", headers=other)).json()
    assert public["active"]["background"]["id"] == space.id



async def test_pvp_match_shows_both_players_mascots(client, db_session, bot_token):
    from app.models.enums import PenaltyMatchStatus, PenaltyOpponentType
    from app.models.penalty import PenaltyMatch

    mascot_service._badge_cache.clear()
    await _config(db_session)
    fox = await _species(db_session)
    cat = await _species(db_session, name="Котёнок", emoji="🐱", rarity="rare")
    cap = await _outfit(db_session, coins_price=100)
    a_headers, a = await _register(client, db_session, 840031, bot_token)
    b_headers, b = await _register(client, db_session, 840032, bot_token)
    await client.post(f"{API}/starter", headers=a_headers, json={"species_id": fox.id})
    await client.post(f"{API}/starter", headers=b_headers, json={"species_id": cat.id})
    match = PenaltyMatch(user_id=a.id, opponent_user_id=b.id, opponent_name="B", opponent_type=PenaltyOpponentType.friend,
                         status=PenaltyMatchStatus.in_progress, server_state={})
    db_session.add(match)
    await db_session.commit()

    url = f"/api/v1/games/penalty/matches/{match.id}"
    mine = (await client.get(url, headers=a_headers)).json()
    assert mine["my_mascot"]["name"] == "Лисёнок" and mine["my_mascot"]["level"] == 1
    assert mine["opponent_mascot"]["name"] == "Котёнок" and mine["opponent_mascot"]["rarity"] == "rare"
    theirs = (await client.get(url, headers=b_headers)).json()
    assert theirs["my_mascot"]["name"] == "Котёнок" and theirs["opponent_mascot"]["name"] == "Лисёнок"
    # A bot has no mascot.
    vs_bot = await mascot_service.match_sides(db_session, a.id, None)
    assert vs_bot["my_mascot"]["name"] == "Лисёнок" and vs_bot["opponent_mascot"] is None
    # Polling reuses the badge; the player's own change shows at once.
    await client.post(f"{API}/outfits/{cap.id}/buy", headers=a_headers)
    worn = (await client.get(url, headers=b_headers)).json()["opponent_mascot"]["outfit"]
    assert [o["slot"] for o in worn] == ["head"]
    # Mascots off → no badges.
    await _config(db_session, mascots_enabled=False)
    off = (await client.get(url, headers=a_headers)).json()
    assert off["my_mascot"] is None and off["opponent_mascot"] is None



# --- «Задание талисмана» -------------------------------------------------------------------------


def _penalty(a_id, b_id, **kw):
    from app.models.enums import PenaltyMatchStatus, PenaltyOpponentType
    from app.models.penalty import PenaltyMatch

    data = dict(user_id=a_id, opponent_user_id=b_id, opponent_name="Соперник", opponent_type=PenaltyOpponentType.friend,
                status=PenaltyMatchStatus.in_progress, server_state={})
    data.update(kw)
    return PenaltyMatch(**data)


PENALTY_MODE = ("Пенальти", "/play/penalty", None)


async def test_quest_asks_a_stale_mode_and_pays_once(client, db_session, bot_token, monkeypatch):
    from app.models.mascot import MascotDailyQuest

    await _config(db_session, mascot_quest_coins=150, mascot_quest_xp_multiplier=3, mascot_care_xp=40,
                  mascot_game_xp=0, mordoboi_enabled=False)
    monkeypatch.setattr(mascot_service, "QUEST_WEIGHTS", {"play_mode": 1})
    # Мордобой is switched off: never asked although never played.
    monkeypatch.setattr(mascot_service, "QUEST_MODES", {
        "penalty_pvp": PENALTY_MODE, "mordoboi": ("Мордобой", "/play/mordoboi", "mordoboi_enabled"),
    })
    fox = await _species(db_session)
    headers, user = await _register(client, db_session, 840041, bot_token, balance=1000)
    _, other = await _register(client, db_session, 840042, bot_token)
    assert (await client.get(API, headers=headers)).json()["quest"] is None  # no mascot yet
    await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    # Played long ago (as the invited side) — counts as «давно».
    db_session.add(_penalty(other.id, user.id, created_at=datetime.now(timezone.utc) - timedelta(days=10)))
    await db_session.commit()

    body = (await client.get(API, headers=headers)).json()
    quest = body["quest"]
    assert quest["kind"] == "play_mode" and quest["mode"] == "penalty_pvp" and quest["route"] == "/play/penalty"
    assert quest["title"] == "Сыграй в «Пенальти»" and not quest["done"]
    assert quest["xp"] == 120 and quest["coins"] == 150 and quest["xp_multiplier"] == 3
    xp_before, balance_before = body["active"]["total_xp"], body["balance"]
    # Nothing new since it was asked → still waiting.
    assert not (await client.get(API, headers=headers)).json()["quest"]["done"]

    db_session.add(_penalty(user.id, other.id))
    await db_session.commit()
    body = (await client.get(API, headers=headers)).json()
    assert body["quest"]["done"] and body["balance"] == balance_before + 150
    assert body["active"]["total_xp"] == xp_before + 120
    # Paid once, one quest a day.
    body = (await client.get(API, headers=headers)).json()
    assert body["quest"]["done"] and body["balance"] == balance_before + 150
    paid = (await db_session.execute(select(func.count()).select_from(CoinTransaction).where(
        CoinTransaction.user_id == user.id, CoinTransaction.type == TransactionType.mascot_quest_coins,
    ))).scalar_one()
    assert paid == 1
    assert (await db_session.execute(select(func.count()).select_from(MascotDailyQuest))).scalar_one() == 1


async def test_quest_prefers_never_played_modes_and_counts_a_win_from_either_side(client, db_session, bot_token, monkeypatch):
    from app.models.enums import MatchResult

    await _config(db_session, mascot_quest_coins=100)
    monkeypatch.setattr(mascot_service, "QUEST_MODES", {
        "penalty_pvp": PENALTY_MODE, "kontra": ("Контратака", "/play/kontra", "kontra_enabled"),
    })
    fox = await _species(db_session)
    a_headers, a = await _register(client, db_session, 840043, bot_token)
    b_headers, b = await _register(client, db_session, 840044, bot_token)
    for headers in (a_headers, b_headers):
        await client.post(f"{API}/starter", headers=headers, json={"species_id": fox.id})
    db_session.add(_penalty(a.id, b.id, created_at=datetime.now(timezone.utc) - timedelta(days=1)))
    await db_session.commit()

    monkeypatch.setattr(mascot_service, "QUEST_WEIGHTS", {"play_mode": 1})
    quest = (await client.get(API, headers=a_headers)).json()["quest"]
    assert quest["mode"] == "kontra" and quest["route"] == "/play/kontra"  # never played beats «давно»

    monkeypatch.setattr(mascot_service, "QUEST_WEIGHTS", {"win_match": 1})
    quest = (await client.get(API, headers=b_headers)).json()["quest"]
    assert quest["kind"] == "win_match" and quest["route"] == "/play"
    now = datetime.now(timezone.utc)
    # b invited a and lost (result is from the creator's side) — not a win for b…
    db_session.add(_penalty(b.id, a.id, result=MatchResult.loss, resolved_at=now))
    await db_session.commit()
    assert not (await client.get(API, headers=b_headers)).json()["quest"]["done"]
    # …a invited b and lost: b won.
    db_session.add(_penalty(a.id, b.id, result=MatchResult.loss, resolved_at=now))
    await db_session.commit()
    body = (await client.get(API, headers=b_headers)).json()
    assert body["quest"]["done"] and body["quest"]["coins"] == 100

    await _config(db_session, mascot_quest_enabled=False)
    assert (await client.get(API, headers=b_headers)).json()["quest"] is None


# --- admin --------------------------------------------------------------------------------------


async def _admin(client, bot_token):
    resp = await client.post("/api/v1/auth/session", headers=telegram_headers(999000001, bot_token))
    return {"Authorization": f"Bearer {resp.json()['admin_token']}"}


async def test_admin_catalog_crud_grant_and_config(client, db_session, bot_token):
    await _config(db_session)
    admin = await _admin(client, bot_token)
    base = "/api/v1/admin/mascots"
    sp = await client.post(f"{base}/species", headers=admin, json={"name": "Енот", "emoji": "🦝", "rarity": "rare",
                                                                 "coins_price": 8000, "bonus_pct": 10})
    assert sp.status_code == 200, sp.text
    species = sp.json()
    assert (await client.post(f"{base}/species", headers=admin, json={"name": "Без цены"})).status_code == 409
    assert (await client.post(f"{base}/species", headers=admin, json={"name": "X", "rarity": "mythic",
                                                                       "is_starter": True})).status_code == 409
    assert (await client.post(f"{base}/species", headers=admin, json={"name": "X", "bonus_pct": -1})).status_code == 422
    upd = await client.put(f"{base}/species/{species['id']}", headers=admin,
                           json={"name": "Енот", "emoji": "🦝", "rarity": "rare", "coins_price": 9000})
    assert upd.json()["coins_price"] == 9000
    food = (await client.post(f"{base}/foods", headers=admin, json={"name": "Рыбка", "xp": 60, "coins_price": 600})).json()
    outfit = await client.post(f"{base}/outfits", headers=admin, json={"name": "Бутсы", "slot": "paws", "coins_price": 1})
    assert outfit.status_code == 409
    outfit = (await client.post(f"{base}/outfits", headers=admin, json={"name": "Бутсы", "slot": "feet", "coins_price": 1})).json()

    _, user = await _register(client, db_session, 840016, bot_token)
    grant = await client.post(f"{base}/species/{species['id']}/grant", headers=admin, json={"user_id": user.id})
    assert grant.status_code == 200 and grant.json()["serial_number"] == 1
    assert (await client.delete(f"{base}/species/{species['id']}", headers=admin)).status_code == 409
    assert (await client.delete(f"{base}/foods/{food['id']}", headers=admin)).status_code == 204
    assert (await client.delete(f"{base}/outfits/{outfit['id']}", headers=admin)).status_code == 204
    bad = await client.put(f"{base}/species/{species['id']}", headers=admin,
                           json={"name": "Енот", "coins_price": 9000, "anchors": {"tail": [1, 2, 3]}})
    assert bad.status_code == 409
    upd = await client.put(f"{base}/species/{species['id']}", headers=admin,
                           json={"name": "Енот", "coins_price": 9000, "anchors": {"head": [50, 12, 30]}})
    assert upd.json()["custom_anchors"] == {"head": [50, 12, 30]} and upd.json()["anchors"]["head"] == [50, 12, 30]
    bg = await client.post(f"{base}/backgrounds", headers=admin, json={"name": "Поляна", "gradient": "green"})
    assert bg.status_code == 409
    bg = await client.post(f"{base}/backgrounds", headers=admin, json={"name": "Поляна", "gradient": "#4ade80,#14532d"})
    assert bg.status_code == 200 and bg.json()["free"] is True
    assert (await client.delete(f"{base}/backgrounds/{bg.json()['id']}", headers=admin)).status_code == 204
    catalog = (await client.get(base, headers=admin)).json()
    assert catalog["species"][0]["owners"] == 1 and catalog["foods"] == [] and catalog["outfits"] == []
    assert catalog["backgrounds"] == [] and catalog["default_anchors"]["feet"] == mascot_service.DEFAULT_ANCHORS["feet"]
    assert (await client.get(base)).status_code in (401, 403)
    cfg = (await client.put("/api/v1/admin/games/config", headers=admin, json={"mascot_care_coins_max": 150})).json()
    assert cfg["mascot_care_coins_max"] == 150 and cfg["mascots_enabled"] is True
