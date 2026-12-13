from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.exceptions import ConflictError
from app.models.pigball_league import PigballLeagueGroup, PigballLeagueMember
from app.models.user import User
from app.services import fergie_service, pigball_league_service as league
from app.services.game_config_service import get_config


async def _user(db, tid: int, division: int = 0) -> User:
    joined = datetime.now(timezone.utc) - timedelta(days=1)
    user = User(telegram_id=tid, username=f"u{tid}", first_name=f"P{tid}", created_at=joined, pigball_division=division)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _play(db, user) -> int:
    out = await fergie_service.start(db, user)
    from app.models.game import GameSession
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db.commit()
    return (await fergie_service.finish(db, user, out.session_id)).league_points


async def _age_week(db) -> None:
    """Pretends every group and member so far was last week's."""
    for g in (await db.execute(select(PigballLeagueGroup))).scalars():
        g.week = "2000-W01"
    for m in (await db.execute(select(PigballLeagueMember))).scalars():
        m.week = "2000-W01"
    await db.commit()


@pytest.mark.asyncio
async def test_a_played_match_joins_the_weeks_group_and_scores(db_session):
    config = await get_config(db_session)
    config.fergie_hourly_limit = 10
    await db_session.commit()
    a, b = await _user(db_session, 9501), await _user(db_session, 9502)
    assert await _play(db_session, a) == config.fergie_league_points
    await _play(db_session, a)
    await _play(db_session, b)
    v = await league.view(db_session, a)
    assert v["tier"] == 0 and [r["points"] for r in v["table"]] == [20, 10]
    assert v["table"][0]["me"] and v["table"][0]["zone"] == "up"


@pytest.mark.asyncio
async def test_the_week_settles_up_and_down_and_the_prize_is_paid_once(db_session):
    config = await get_config(db_session)
    config.fergie_hourly_limit, config.fergie_league_move_pct = 50, 20
    await db_session.commit()
    users = [await _user(db_session, 9600 + i, division=1) for i in range(6)]
    for i, u in enumerate(users):
        for _ in range(6 - i):
            await _play(db_session, u)
    await _age_week(db_session)
    # The first to come back settles the whole group.
    v = await league.view(db_session, users[0])
    assert v["tier"] == 2 and v["result"]["place"] == 1 and v["result"]["move"] == 1
    assert v["result"]["prize"] == league.prize_of(config, 1, 1)
    for u in users:
        await db_session.refresh(u)
    assert [u.pigball_division for u in users] == [2, 1, 1, 1, 1, 0]
    before = users[0].balance
    out = await league.claim(db_session, users[0])
    assert out["reward_coins"] == league.prize_of(config, 1, 1) and out["new_balance"] == before + out["reward_coins"]
    with pytest.raises(ConflictError):
        await league.claim(db_session, users[0])
    assert (await league.view(db_session, users[0]))["result"] is None


@pytest.mark.asyncio
async def test_a_new_weeks_match_goes_to_the_division_won(db_session):
    config = await get_config(db_session)
    config.fergie_hourly_limit = 10
    await db_session.commit()
    a, b = await _user(db_session, 9701), await _user(db_session, 9702)
    await _play(db_session, a)
    await _play(db_session, a)
    await _play(db_session, b)
    await _age_week(db_session)
    # Not opened the league: the next match itself settles last week first.
    await _play(db_session, a)
    await db_session.refresh(a)
    assert a.pigball_division == 1
    me = (await db_session.execute(
        select(PigballLeagueMember).where(PigballLeagueMember.user_id == a.id, PigballLeagueMember.week != "2000-W01")
    )).scalar_one()
    assert me.tier == 1


@pytest.mark.asyncio
async def test_a_full_group_opens_another(db_session):
    config = await get_config(db_session)
    config.fergie_hourly_limit, config.fergie_league_group_size = 10, 5
    await db_session.commit()
    for i in range(7):
        await _play(db_session, await _user(db_session, 9800 + i))
    sizes = sorted(g.size for g in (await db_session.execute(select(PigballLeagueGroup))).scalars())
    assert sizes == [2, 5]
