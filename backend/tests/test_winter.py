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
