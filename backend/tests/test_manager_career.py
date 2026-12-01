"""«Карьера тренера» × «Менеджер»: a user-coach plays the president's club in
his career; its results, money and stats go back to the club; the president
gets «Лучший президент» points for the coach he hired."""
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.models.career import CareerParticipant, CareerSeason
from app.models.manager_club import ManagerLeague
from app.models.player import Player
from app.models.user import User
from app.services import career_service, manager_career, manager_coaches as coaches, manager_service
from app.services import manager_staff as staff
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup, _squad

pytestmark = pytest.mark.usefixtures("trade_guards_off")


async def test_a_user_coach_plays_the_presidents_club_in_his_career(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    await _squad(db_session, config.manager_division_rating[-1] - 2)
    president, _h, club_id = await _setup(client, db_session, bot_token, 899101, name="Северный Ветер")
    coach_uid, coach_headers, own_club = await _setup(client, db_session, bot_token, 899102, name="Свой клуб")
    club = await _club_row(db_session, club_id)
    club.division, club.budget = max(1, club.division - 1), 3_000_000_000  # not the coach's own division
    await db_session.commit()
    boss = await db_session.get(User, president)
    for p in (await db_session.execute(select(Player).order_by(Player.id).limit(14))).scalars().all():
        await manager_service.sign_npc(db_session, boss, p.id, "buy", seasons=2)

    # The coach's career in «Менеджер», hired by the president.
    coach_user = await db_session.get(User, coach_uid)
    await coaches.start(db_session, coach_user, next(iter(coaches.coach.TRAITS)))
    row = await coaches.career_of(db_session, coach_uid, lock=True)
    club = await _club_row(db_session, club_id)
    await coaches.sign(db_session, club, row, {"wage": 100, "seasons": 1}, config)
    await db_session.commit()

    # His «Карьера тренера» season plays with the club's squad, not his cards.
    r = await client.post(f"{API}/career/seasons", headers=coach_headers, json={})
    assert r.status_code == 200, r.text
    season_id = r.json()["season"]["id"]
    part = (await db_session.execute(select(CareerParticipant).where(CareerParticipant.season_id == season_id))).scalar_one()
    assert part.manager_club_id == club_id
    assert part.squad_card_ids
    cards, by_id = await manager_career.club_cards(db_session, await _club_row(db_session, club_id), config)
    assert set(part.squad_card_ids) <= {c.id for c in cards}
    assert {by_id[i]["kind"] for i in part.squad_card_ids} <= {"npc", "own", "academy", "kid", "alum", "live"}
    view = (await client.get(f"{API}/career", headers=coach_headers)).json()
    assert len(view["season"]["squad"]) == len(part.squad_card_ids)
    assert view["coached_club"]["id"] == club_id and view["season"]["manager_club"]["name"] == "Северный Ветер"
    coach_view = (await client.get(f"{API}/manager/coach/career", headers=coach_headers)).json()
    assert coach_view["club"]["in_career"] is True

    # The «Менеджер» season starts: the club is linked, in no presidents' league.
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    club = await _club_row(db_session, club_id)
    key = manager_service.season_key(start)
    link = manager_career.link_of(club, key)
    assert club.league_id is None and link and link["season_id"] == season_id
    assert await manager_service.is_playing(db_session, club) in (True, False)
    leagues = (await db_session.execute(select(ManagerLeague).where(ManagerLeague.season_key == key))).scalars().all()
    assert all(t["club_id"] != club_id for lg in leagues for t in lg.state["teams"])

    # Career rounds go into the club: money, stats.
    before = await _ledger_sum(db_session, club_id, "match")
    played = await career_service.resolve_due(db_session, season_id, now=start + timedelta(days=8))
    assert played == 14
    club = await _club_row(db_session, club_id)
    link = manager_career.link_of(club, key)
    assert len(link["rounds"]) == 14 and len(link["form"]) == 10
    assert await _ledger_sum(db_session, club_id, "match") > before
    out = await manager_career.view(db_session, club)
    assert len(out["table"]) == 8 and any(t["mine"] and t["name"] == club.name for t in out["table"])
    assert len(out["results"]) == 14
    assert out["players"] and sum(p["matches"] for p in out["players"]) > 0

    # The season settles: the club's place from the career, the president's coach points.
    for lg in leagues:
        await manager_service.resolve_league(db_session, lg.id, now=start + timedelta(days=8))
    club = await _club_row(db_session, club_id)
    assert manager_career.link_of(club, key)["settled"]
    assert int((staff.office(club).get("coach_points") or {}).get(key, 0)) > 0
    assert club.seasons_played == 1
    season = await db_session.get(CareerSeason, season_id)
    assert season.status == "finished"


def test_coach_points_reward_the_hired_coachs_success():
    from types import SimpleNamespace

    config = SimpleNamespace(manager_finance={}, manager_league_size=10)
    low = coaches.coach_points(8, 5, None, False, config)
    high = coaches.coach_points(1, 5, "up", True, config)
    assert high > low > 0
