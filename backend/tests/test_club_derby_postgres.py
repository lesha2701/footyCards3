"""«Клубные матчи» concurrency against a REAL PostgreSQL (row locks and
unique constraints). Runs on the `real_pg` fixture (tests/conftest.py): a
dedicated `*_test` database, migrated to head, every created row removed on
teardown."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

from app.models.club import Club, ClubMember
from app.models.club_derby import ClubDerby, ClubDerbyEntry, ClubDerbyTap
from app.models.club_reward import ClubRewardGrant
from app.models.enums import ClubLogoShape, ClubRole, ClubType, Position
from app.models.game_config import GameConfig
from app.models.my_player import MyPlayer
from app.models.user import User
from app.services import club_derby_service as svc


@pytest.fixture(autouse=True)
def _fresh_schema():
    # The PG database is migrated by alembic and must not be dropped.
    yield


async def _club(pg, members: int = 2) -> tuple[int, list[int]]:
    async with pg() as s:
        users = []
        for _ in range(members):
            user = User(telegram_id=int(uuid.uuid4().int % 10**12), first_name="PG", balance=0,
                        last_seen_at=datetime.now(timezone.utc))
            s.add(user)
            await s.flush()
            users.append(user.id)
        club = Club(name=f"PG {uuid.uuid4().hex[:8]}", club_type=ClubType.open, logo_shape=ClubLogoShape.shield,
                    logo_color="#FF0000", captain_id=users[0], invite_code=uuid.uuid4().hex[:12])
        s.add(club)
        await s.flush()
        for i, uid in enumerate(users):
            s.add(ClubMember(club_id=club.id, user_id=uid, role=ClubRole.captain if i == 0 else ClubRole.member))
        await s.commit()
        return club.id, users


async def _config(pg) -> dict:
    async with pg() as s:
        config = await s.get(GameConfig, 1)
        if config is None:
            s.add(GameConfig(id=1))
            await s.commit()
            config = await s.get(GameConfig, 1)
        return svc.cfg(config)


async def test_concurrent_resolution_settles_an_academy_match_once(real_pg):
    c = await _config(real_pg)
    a_id, a_users = await _club(real_pg)
    b_id, b_users = await _club(real_pg)
    async with real_pg() as s:
        derby = ClubDerby(kind="academy", week_start=datetime(2020, 1, 6).date(), club_a_id=a_id, club_b_id=b_id,
                          kickoff_at=datetime.now(timezone.utc) - timedelta(days=10), seed=7)
        s.add(derby)
        await s.flush()
        for club_id, uid, rating in ((a_id, a_users[0], 85), (b_id, b_users[0], 80)):
            s.add(ClubDerbyEntry(derby_id=derby.id, club_id=club_id, user_id=uid, kind="card", ref_id=1,
                                 rating=rating, player={"name": "X", "position": "ST", "image": None, "label": "Бриллиант"}))
        await s.commit()
        derby_id = derby.id

    async def resolve():
        async with real_pg() as s:
            await svc.resolve(s, derby_id, c)

    await asyncio.gather(*[resolve() for _ in range(6)])
    async with real_pg() as s:
        derby = await s.get(ClubDerby, derby_id)
        assert derby.status == "finished" and len(derby.episodes) == 1
        grants = (await s.execute(select(func.count()).select_from(ClubRewardGrant).where(
            ClubRewardGrant.source == "derby_acad", ClubRewardGrant.source_ref_id == derby_id))).scalar_one()
        assert grants == 2
        a, b = await s.get(Club, a_id), await s.get(Club, b_id)
        assert a.derby_rating + b.derby_rating == 2000


async def test_concurrent_resolution_settles_a_team_match_once(real_pg):
    c = await _config(real_pg)
    a_id, a_users = await _club(real_pg)
    b_id, b_users = await _club(real_pg)
    async with real_pg() as s:
        for uid in (a_users[0], b_users[0]):
            s.add(MyPlayer(user_id=uid, name="Игрок", position=Position.ST, attributes={"atk": 70, "def": 60}))
        derby = ClubDerby(kind="team", week_start=datetime(2020, 1, 13).date(), club_a_id=a_id, club_b_id=b_id,
                          kickoff_at=datetime.now(timezone.utc) - timedelta(days=10), seed=11)
        s.add(derby)
        await s.commit()
        derby_id = derby.id

    async def resolve():
        async with real_pg() as s:
            await svc.resolve(s, derby_id, c)

    await asyncio.gather(*[resolve() for _ in range(6)])
    async with real_pg() as s:
        derby = await s.get(ClubDerby, derby_id)
        assert derby.status == "finished" and len(derby.episodes) == c["team_moments"]
        assert derby.score_a + derby.score_b == sum(1 for e in derby.episodes if e["goal"])
        grants = (await s.execute(select(func.count()).select_from(ClubRewardGrant).where(
            ClubRewardGrant.source == "derby_team", ClubRewardGrant.source_ref_id == derby_id))).scalar_one()
        assert grants == 2


async def test_concurrent_taps_never_pass_the_cap(real_pg, monkeypatch):
    c = await _config(real_pg)
    a_id, a_users = await _club(real_pg)
    kickoff = datetime.now(timezone.utc) - timedelta(seconds=2)
    async with real_pg() as s:
        s.add(MyPlayer(user_id=a_users[0], name="Игрок", position=Position.ST, attributes={"atk": 70, "def": 60}))
        derby = ClubDerby(kind="team", week_start=svc.week_start_for(kickoff), club_a_id=a_id, club_b_id=None,
                          npc_name="Портовые Волки", kickoff_at=kickoff, seed=5)
        s.add(derby)
        await s.commit()
        derby_id = derby.id
    monkeypatch.setattr(svc, "_now", lambda: kickoff + timedelta(seconds=1))

    async def tap():
        async with real_pg() as s:
            user = await s.get(User, a_users[1])
            return (await svc.tap(s, user, "team", 0, 25))["accepted"]

    accepted = await asyncio.gather(*[tap() for _ in range(8)])
    assert sum(accepted) == c["tap_cap"]
    async with real_pg() as s:
        rows = (await s.execute(select(ClubDerbyTap).where(ClubDerbyTap.derby_id == derby_id))).scalars().all()
        assert len(rows) == 1 and rows[0].taps == c["tap_cap"]
