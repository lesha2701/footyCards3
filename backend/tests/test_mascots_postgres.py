"""«Талисманы» on real Postgres: parallel requests end consistent — the
daily care and the daily quest pay once, a limited edition (species or background, row lock)
never oversells,
coin feeding with one key charges once, one mascot stays active. Every row
a test creates is deleted on teardown (real_pg)."""
import asyncio
import uuid

import pytest
from sqlalchemy import select

from app.core.exceptions import AppError
from app.models.game_config import GameConfig
from app.models.mascot import (
    MascotBackground,
    MascotDailyCare,
    MascotDailyQuest,
    MascotFeeding,
    MascotFood,
    MascotSpecies,
    UserMascot,
    UserMascotBackground,
)
from app.models.user import User
from app.services import mascot_service

CONFIG = GameConfig(
    mascots_enabled=True, mascot_max_level=30, mascot_xp_per_level=100, mascot_login_xp=0, mascot_game_xp=0,
    mascot_games_daily_cap=0, mascot_care_xp=40, mascot_care_coins_base=20, mascot_care_coins_per_level=5,
    mascot_care_coins_max=300, mascot_coin_feeds_per_day=5, mascot_sad_after_days=2,
    mascot_quest_enabled=True, mascot_quest_xp_multiplier=2, mascot_quest_coins=100,
)


@pytest.fixture(autouse=True)
def _config(monkeypatch):
    # The shared test database's game_config row must not be changed.
    async def fake_get_config(_db):
        return CONFIG

    monkeypatch.setattr(mascot_service, "get_config", fake_get_config)
    yield


async def _user(pg, balance=100_000) -> int:
    async with pg() as s:
        user = User(telegram_id=int(uuid.uuid4().int % 10**12), first_name="Mascot", balance=balance)
        s.add(user)
        await s.commit()
        return user.id


async def _species(pg, **kw) -> int:
    async with pg() as s:
        row = MascotSpecies(name=f"Вид {uuid.uuid4().hex[:6]}", **kw)
        s.add(row)
        await s.commit()
        return row.id


async def _as(pg, user_id, fn):
    async with pg() as s:
        user = await s.get(User, user_id)
        try:
            return await fn(s, user)
        except AppError as exc:
            return exc


def _ok(results) -> int:
    return sum(1 for r in results if not isinstance(r, AppError))


async def test_parallel_care_pays_once(real_pg):
    uid = await _user(real_pg, balance=0)
    sid = await _species(real_pg, is_starter=True)
    await _as(real_pg, uid, lambda s, u: mascot_service.pick_starter(s, u, sid))
    results = await asyncio.gather(*[_as(real_pg, uid, mascot_service.care) for _ in range(4)])
    assert _ok(results) == 1
    async with real_pg() as s:
        assert len((await s.execute(select(MascotDailyCare).where(MascotDailyCare.user_id == uid))).scalars().all()) == 1
        assert (await s.get(User, uid)).balance == 25


async def test_limited_edition_never_oversells(real_pg):
    sid = await _species(real_pg, rarity="legendary", coins_price=1000, max_supply=2)
    users = [await _user(real_pg) for _ in range(5)]
    results = await asyncio.gather(*[
        _as(real_pg, uid, lambda s, u: mascot_service.buy_species(s, u, sid)) for uid in users
    ])
    assert _ok(results) == 2
    async with real_pg() as s:
        species = await s.get(MascotSpecies, sid)
        rows = (await s.execute(select(UserMascot).where(UserMascot.species_id == sid))).unique().scalars().all()
        assert species.sold_count == 2 and sorted(r.serial_number for r in rows) == [1, 2]


async def test_parallel_feed_with_one_key_charges_once(real_pg):
    uid = await _user(real_pg, balance=10_000)
    sid = await _species(real_pg, is_starter=True)
    await _as(real_pg, uid, lambda s, u: mascot_service.pick_starter(s, u, sid))
    async with real_pg() as s:
        food = MascotFood(name=f"Еда {uuid.uuid4().hex[:6]}", xp=30, coins_price=300)
        s.add(food)
        await s.commit()
        fid = food.id
    key = uuid.uuid4().hex
    await asyncio.gather(*[_as(real_pg, uid, lambda s, u: mascot_service.feed(s, u, fid, key)) for _ in range(4)])
    async with real_pg() as s:
        assert len((await s.execute(select(MascotFeeding).where(MascotFeeding.user_id == uid))).scalars().all()) == 1
        assert (await s.get(User, uid)).balance == 9_700


async def test_parallel_switches_leave_one_active(real_pg):
    uid = await _user(real_pg)
    a = await _species(real_pg, is_starter=True)
    b = await _species(real_pg, coins_price=100)
    await _as(real_pg, uid, lambda s, u: mascot_service.pick_starter(s, u, a))
    await _as(real_pg, uid, lambda s, u: mascot_service.buy_species(s, u, b))
    async with real_pg() as s:
        ids = [m.id for m in (await s.execute(select(UserMascot).where(UserMascot.user_id == uid))).unique().scalars()]
    await asyncio.gather(*[
        _as(real_pg, uid, lambda s, u, m=m: mascot_service.set_active(s, u, m)) for m in (ids * 3)
    ])
    async with real_pg() as s:
        active = (await s.execute(
            select(UserMascot).where(UserMascot.user_id == uid, UserMascot.is_active.is_(True))
        )).unique().scalars().all()
        assert len(active) == 1


async def test_limited_background_never_oversells(real_pg):
    async with real_pg() as s:
        bg = MascotBackground(name=f"Фон {uuid.uuid4().hex[:6]}", coins_price=500, max_supply=2)
        s.add(bg)
        await s.commit()
        bid = bg.id
    users = [await _user(real_pg) for _ in range(5)]
    results = await asyncio.gather(*[
        _as(real_pg, uid, lambda s, u: mascot_service.buy_background(s, u, bid)) for uid in users
    ])
    assert _ok(results) == 2
    async with real_pg() as s:
        rows = (await s.execute(
            select(UserMascotBackground).where(UserMascotBackground.background_id == bid)
        )).unique().scalars().all()
        assert (await s.get(MascotBackground, bid)).sold_count == 2 and sorted(r.serial_number for r in rows) == [1, 2]


async def test_parallel_refresh_asks_one_quest_and_pays_it_once(real_pg, monkeypatch):
    from app.models.pack import Pack, PackOpening

    monkeypatch.setattr(mascot_service, "QUEST_WEIGHTS", {"open_pack": 1})
    uid = await _user(real_pg, balance=0)
    sid = await _species(real_pg, is_starter=True)
    await _as(real_pg, uid, lambda s, u: mascot_service.pick_starter(s, u, sid))
    await asyncio.gather(*[_as(real_pg, uid, mascot_service.refresh) for _ in range(4)])
    async with real_pg() as s:
        quests = (await s.execute(select(MascotDailyQuest).where(MascotDailyQuest.user_id == uid))).scalars().all()
        assert len(quests) == 1 and quests[0].kind == "open_pack" and quests[0].completed_at is None
        pack = Pack(slug=f"quest-{uuid.uuid4().hex[:8]}", name="Пак", price=0)
        s.add(pack)
        await s.flush()
        s.add(PackOpening(user_id=uid, pack_id=pack.id, price_paid=0, created_at=quests[0].created_at))
        await s.commit()
    await asyncio.gather(*[_as(real_pg, uid, mascot_service.refresh) for _ in range(4)])
    async with real_pg() as s:
        quest = (await s.execute(select(MascotDailyQuest).where(MascotDailyQuest.user_id == uid))).scalar_one()
        assert quest.completed_at is not None and quest.coins == 100 and quest.xp == 80
        assert (await s.get(User, uid)).balance == 100
