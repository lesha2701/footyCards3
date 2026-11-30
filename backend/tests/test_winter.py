"""«❄️ Зимняя сказка»: snowflake drops, the 31-door calendar, the shop, the boss."""
from datetime import datetime, timedelta, timezone

import pytest

import app.core.rate_limit as rate_limit_module
from app.models.enums import Rarity, TransactionType
from app.models.game_config import GameConfig
from app.models.winter import WinterWallet
from app.services import winter_service
from app.services.wallet_service import credit_coins, lock_user_for_update
from tests.factories import create_badge, create_pack, create_player, get_user_by_telegram_id
from tests.utils import telegram_headers

API = "/api/v1/winter"


@pytest.fixture(autouse=True)
async def _setup(request, db_session):
    rate_limit_module._hits.clear()
    config = await db_session.get(GameConfig, 1)
    if config is None:
        config = GameConfig(id=1)
        db_session.add(config)
    now = datetime.now(timezone.utc)
    config.winter_enabled = "disabled" not in request.node.name
    # Exactly two days ago → today is door 3.
    config.winter_starts_at = now - timedelta(days=2)
    config.winter_ends_at = now + timedelta(days=30)
    config.winter_settings = {}
    await db_session.commit()
    yield


async def _settings(db_session, **values):
    config = await db_session.get(GameConfig, 1)
    config.winter_settings = {**(config.winter_settings or {}), **values}
    await db_session.commit()


async def _register(client, db_session, bot_token, telegram_id):
    headers = telegram_headers(telegram_id, bot_token)
    assert (await client.post("/api/v1/auth/session", headers=headers)).status_code == 200
    return headers, await get_user_by_telegram_id(db_session, telegram_id)


async def _give(db_session, user_id, amount):
    user = await lock_user_for_update(db_session, user_id)
    assert await winter_service.add_flakes(db_session, user, amount, "admin") == amount
    await db_session.commit()


async def _flakes(db_session, user_id) -> int:
    db_session.expire_all()
    config = await db_session.get(GameConfig, 1)
    await db_session.refresh(config)
    wallet = await db_session.get(WinterWallet, (user_id, winter_service.event_key(config)))
    return wallet.flakes if wallet else 0


async def test_rewarded_games_drop_flakes_up_to_the_daily_cap(client, db_session, bot_token):
    await _settings(db_session, flakes_per_game=4, flakes_games_daily_cap=10)
    _, user = await _register(client, db_session, bot_token, 975001)
    uid = user.id
    for _ in range(4):
        locked = await lock_user_for_update(db_session, uid)
        await credit_coins(db_session, locked, 50, TransactionType.game_reward, "game")
        await db_session.commit()
    assert await _flakes(db_session, uid) == 10


async def test_calendar_today_free_missed_for_flakes_future_shut(client, db_session, bot_token):
    await _settings(db_session, late_price=25, calendar=[
        {"coins": 100}, {"flakes": 30}, {"coins": 300}, {"coins": 400},
    ])
    headers, user = await _register(client, db_session, bot_token, 975002)
    uid = user.id

    state = (await client.get(API, headers=headers)).json()
    assert [d["status"] for d in state["calendar"]] == ["missed", "missed", "today", "locked"]
    assert state["door_ready"] is True

    today = await client.post(f"{API}/doors/3", headers=headers)
    assert today.status_code == 200, today.text
    assert today.json()["rewards"]["coins"] == 300 and today.json()["flakes_spent"] == 0
    assert (await client.post(f"{API}/doors/3", headers=headers)).status_code == 409
    assert (await client.post(f"{API}/doors/4", headers=headers)).status_code == 409  # its day hasn't come

    # A missed door needs late_price snowflakes; it then gives its own.
    assert (await client.post(f"{API}/doors/2", headers=headers)).status_code == 409
    await _give(db_session, uid, 25)
    late = await client.post(f"{API}/doors/2", headers=headers)
    assert late.status_code == 200, late.text
    assert late.json()["late"] is True and late.json()["flakes"] == 30
    assert await _flakes(db_session, uid) == 30  # 25 − 25 + 30

    state = (await client.get(API, headers=headers)).json()
    assert [d["status"] for d in state["calendar"]] == ["missed", "opened", "opened", "locked"]
    assert state["calendar_opened"] == 2 and state["door_ready"] is False


async def test_pack_door_gives_coins_until_the_pack_is_on_sale(client, db_session, bot_token):
    for _ in range(2):
        await create_player(db_session, rarity=Rarity.rare)
    pack = await create_pack(db_session, "winter-test", 100, 1, {Rarity.rare: 1.0}, is_active=False)
    badge = await create_badge(db_session, "Снеговик тест", "☃️")
    await _settings(db_session, pack_id=pack.id, badge_id=badge.id, calendar=[
        {"coins": 1}, {"coins": 1}, {"pack": True, "fallback_coins": 700, "badge": True},
    ])
    headers, _ = await _register(client, db_session, bot_token, 975003)
    door = (await client.post(f"{API}/doors/3", headers=headers)).json()
    assert door["rewards"]["coins"] == 700 and door["rewards"]["pack_name"] is None
    assert door["rewards"]["badge"]["name"] == "Снеговик тест"

    pack.is_active = True
    await db_session.commit()
    await _settings(db_session, calendar=[{"coins": 1}, {"pack": True, "fallback_coins": 700}, {"coins": 1}])
    headers2, user2 = await _register(client, db_session, bot_token, 975004)
    await _give(db_session, user2.id, 25)
    door = (await client.post(f"{API}/doors/2", headers=headers2)).json()
    assert door["rewards"]["coins"] == 0 and door["rewards"]["pack_name"] == pack.name
    assert len(door["rewards"]["cards"]) == 1


async def test_shop_buy_is_idempotent_and_spends_flakes(client, db_session, bot_token):
    headers, user = await _register(client, db_session, bot_token, 975005)
    await _give(db_session, user.id, 60)
    first = await client.post(f"{API}/shop/coins", headers=headers, json={"idempotency_key": "winter-key-0001"})
    assert first.status_code == 200, first.text
    assert first.json()["coins"] == 400 and first.json()["flakes"] == 35
    again = await client.post(f"{API}/shop/coins", headers=headers, json={"idempotency_key": "winter-key-0001"})
    assert again.status_code == 200 and again.json()["coins"] == 400
    assert await _flakes(db_session, user.id) == 35
    # The pack isn't configured yet → not for sale.
    assert (await client.post(f"{API}/shop/winter_pack", headers=headers,
                              json={"idempotency_key": "winter-key-0002"})).status_code == 409


async def test_boss_replaces_the_weekly_one_while_the_event_runs(db_session):
    config = await db_session.get(GameConfig, 1)
    assert winter_service.kontra_boss(config)["code"] == "yeti"
    config.winter_enabled = False
    assert winter_service.kontra_boss(config) is None


async def test_disabled_event_is_hidden_and_closed(client, db_session, bot_token):
    headers, _ = await _register(client, db_session, bot_token, 975006)
    state = (await client.get(API, headers=headers)).json()
    assert state["enabled"] is False and state["active"] is False
    assert (await client.post(f"{API}/doors/1", headers=headers)).status_code == 409


def test_default_calendar_has_31_doors_and_validates():
    assert len(winter_service.DEFAULT_SETTINGS["calendar"]) == 31
    winter_service.validate_settings({"calendar": winter_service.DEFAULT_SETTINGS["calendar"]})


async def test_event_pack_sells_for_snowflakes_only_while_its_collection_is_on(client, db_session, bot_token):
    from app.models.card_collection import CardCollection

    collection = CardCollection(name="Зима тест", is_active=False)
    db_session.add(collection)
    await db_session.commit()
    await create_player(db_session, rarity=Rarity.rare, collection_id=collection.id)
    # The pack row stays off for good — it never shows in the coins shop.
    pack = await create_pack(db_session, "winter-one", 0, 1, {Rarity.rare: 1.0}, is_active=False,
                             player_pool=f"collection:{collection.id}")
    await _settings(db_session, pack_id=pack.id, shop=[
        {"code": "winter_pack", "kind": "pack", "title": "Пак", "price": 30, "limit": 0, "daily_limit": 2},
    ])
    headers, user = await _register(client, db_session, bot_token, 975007)
    await _give(db_session, user.id, 200)
    body = lambda k: {"idempotency_key": f"winter-pack-{k:04d}"}  # noqa: E731
    assert (await client.post(f"{API}/shop/winter_pack", headers=headers, json=body(1))).status_code == 409

    collection.is_active = True
    await db_session.commit()
    item = (await client.get(API, headers=headers)).json()["shop"][0]
    assert item["available"] is True and item["daily_limit"] == 2 and item["bought_today"] == 0
    for k in (2, 3):
        opened = await client.post(f"{API}/shop/winter_pack", headers=headers, json=body(k))
        assert opened.status_code == 200, opened.text
        assert len(opened.json()["cards"]) == 1
    third = await client.post(f"{API}/shop/winter_pack", headers=headers, json=body(4))
    assert third.status_code == 409 and third.json()["error"]["details"]["reason"] == "daily_limit"
    item = (await client.get(API, headers=headers)).json()["shop"][0]
    assert item["bought_today"] == 2 and item["available"] is False
    assert await _flakes(db_session, user.id) == 140


async def test_scout_pack_for_snowflakes_takes_the_scouts_collection(client, db_session, bot_token):
    from sqlalchemy import select

    from app.models.card import UserCard
    from app.models.card_collection import CardCollection
    from app.models.player import Player

    for _ in range(3):
        await create_player(db_session, rarity=Rarity.rare)
    focus = CardCollection(name="Скауты зимой", is_active=True)
    db_session.add(focus)
    await db_session.commit()
    await create_player(db_session, rarity=Rarity.rare, collection_id=focus.id)
    scout = await create_pack(db_session, "scout-w", 3000, 1, {Rarity.rare: 1.0}, focus_chance=1.0)
    await _settings(db_session, scout_pack_id=scout.id)
    headers, user = await _register(client, db_session, bot_token, 975008)
    await _give(db_session, user.id, 100)

    missing = await client.post(f"{API}/shop/scout_pack", headers=headers, json={"idempotency_key": "winter-scout-01"})
    assert missing.status_code == 409 and missing.json()["error"]["details"]["reason"] == "focus_required"
    ok = await client.post(f"{API}/shop/scout_pack", headers=headers,
                           json={"idempotency_key": "winter-scout-02", "focus_collection_id": focus.id})
    assert ok.status_code == 200, ok.text
    rows = (await db_session.execute(
        select(Player.collection_id).join(UserCard, UserCard.player_id == Player.id).where(UserCard.owner_id == user.id)
    )).scalars().all()
    assert rows == [focus.id]
    assert await _flakes(db_session, user.id) == 60


async def test_cosmetic_once_and_stars_pack_is_not_for_snowflakes(client, db_session, bot_token):
    from app.models.monetization import Cosmetic

    bg = Cosmetic(kind="profile_background", name="Зимняя ночь", style_key="winter_night", is_exclusive=True)
    db_session.add(bg)
    await db_session.commit()
    stars = await create_pack(db_session, "winter-stars-t", 0, 1, {Rarity.rare: 1.0}, stars_price=35,
                              daily_limit_per_user=10)
    await _settings(db_session, background_id=bg.id, stars_pack_id=stars.id)
    headers, user = await _register(client, db_session, bot_token, 975009)
    await _give(db_session, user.id, 300)

    first = await client.post(f"{API}/shop/bg_winter", headers=headers, json={"idempotency_key": "winter-bg-0001"})
    assert first.status_code == 200, first.text
    assert first.json()["cosmetic"]["style_key"] == "winter_night"
    again = await client.post(f"{API}/shop/bg_winter", headers=headers, json={"idempotency_key": "winter-bg-0002"})
    assert again.status_code == 409
    shop = {i["code"]: i for i in (await client.get(API, headers=headers)).json()["shop"]}
    assert shop["bg_winter"]["owned"] is True and shop["bg_winter"]["available"] is False
    assert shop["winter_pack_stars"]["stars_price"] == 35 and shop["winter_pack_stars"]["daily_limit"] == 10
    assert shop["winter_pack_stars"]["available"] is True
    assert (await client.post(f"{API}/shop/winter_pack_stars", headers=headers,
                              json={"idempotency_key": "winter-st-0001"})).status_code == 409
    assert await _flakes(db_session, user.id) == 180


async def test_collection_shows_from_setup_and_hides_after_the_end(db_session):
    from app.models.card_collection import CardCollection

    collection = CardCollection(name="Зимняя тест", is_active=False)
    db_session.add(collection)
    await db_session.commit()
    config = await db_session.get(GameConfig, 1)
    now = datetime.now(timezone.utc)
    config.winter_starts_at = now + timedelta(days=1)
    config.winter_settings = {"collection_id": collection.id}
    await db_session.commit()
    upcoming = await winter_service.sync_collection(db_session)
    await db_session.refresh(collection)
    assert collection.is_active is True and upcoming[0] == collection.id  # teaser before the start

    config.winter_starts_at = now - timedelta(days=40)
    config.winter_ends_at = now - timedelta(days=1)
    await db_session.commit()
    assert await winter_service.sync_collection(db_session) is None
    await db_session.refresh(collection)
    assert collection.is_active is False
