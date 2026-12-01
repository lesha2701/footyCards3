"""«Травмы» are the head coach's call: rest, «ускоренное лечение» (pay more,
back earlier) or «через боль» (plays weaker, may get worse). A market / staff
coach decides by his character, a user-coach himself; the president only sees."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm.attributes import flag_modified

from app.models.manager_club import ManagerLeague
from app.models.player import Player
from app.models.user import User
from app.services import manager_coach as coach
from app.services import manager_coaches as coaches
from app.services import manager_service
from app.services.game_config_service import get_config
from app.core.timeutil import ensure_aware
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup, _squad

pytestmark = pytest.mark.usefixtures("trade_guards_off")


def test_a_coach_decides_by_his_character():
    assert coach.injury_call("gambler", True, 2) == "play"
    assert coach.injury_call("german", True, 3) == "rush"
    assert coach.injury_call("german", True, 1) == "rest"  # nothing to rush
    assert coach.injury_call("mentor", True, 3) == "rest"
    assert coach.injury_call("gambler", False, 3) == "rest"  # only key players are risked
    assert manager_service._injury_fit({"back": 5, "decision": "play"}, 3)
    assert not manager_service._injury_fit({"back": 5, "decision": "rest"}, 3)
    assert manager_service._injury_fit({"back": 3, "decision": "rest"}, 3)


async def _league(db, club_id) -> ManagerLeague:
    club = await _club_row(db, club_id)
    return await db.get(ManagerLeague, club.league_id, populate_existing=True)


async def test_the_user_coach_makes_the_injury_calls_the_president_only_sees(client, db_session, bot_token):
    config = await get_config(db_session)
    config.manager_finance = {**(config.manager_finance or {}), "injury_chance_pct": 100}
    await db_session.commit()
    await _squad(db_session, config.manager_division_rating[-1])
    await _squad(db_session, config.manager_division_rating[-1] - 2)
    president, boss_headers, club_id = await _setup(client, db_session, bot_token, 899201, name="Северный Ветер")
    coach_uid, coach_headers, _own = await _setup(client, db_session, bot_token, 899202, name="Свой клуб")
    club = await _club_row(db_session, club_id)
    club.division, club.budget = max(1, club.division - 1), 3_000_000_000
    await db_session.commit()
    boss = await db_session.get(User, president)
    for p in (await db_session.execute(select(Player).order_by(Player.id).limit(14))).scalars().all():
        await manager_service.sign_npc(db_session, boss, p.id, "buy", seasons=2)
    await coaches.start(db_session, await db_session.get(User, coach_uid), "mentor")
    row = await coaches.career_of(db_session, coach_uid, lock=True)
    await coaches.sign(db_session, await _club_row(db_session, club_id), row, {"wage": 100, "seasons": 1}, config)
    await db_session.commit()

    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    league = await _league(db_session, club_id)
    first = ensure_aware(datetime.fromisoformat(league.state["schedule"][0]))
    await manager_service.resolve_league(db_session, league.id, now=first + timedelta(minutes=1))

    # The injury waits for the coach's call; the president sees it, with no say.
    view = (await client.get(f"{API}/manager/coach/career", headers=coach_headers)).json()
    hurt = view["club"]["injuries"]
    assert len(hurt) == 1 and hurt[0]["pending"] and hurt[0]["decision"] == "rest"
    key = hurt[0]["key"]
    office = (await client.get(f"{API}/manager/office", headers=boss_headers)).json()
    assert office["injuries"][0]["pending"]
    r = await client.post(f"{API}/manager/coach/injury", headers=boss_headers, json={"key": key, "decision": "play"})
    assert r.status_code == 409  # the president is not the coach

    # «Через боль»: he plays the next round.
    r = await client.post(f"{API}/manager/coach/injury", headers=coach_headers, json={"key": key, "decision": "play"})
    assert r.status_code == 200, r.text
    assert r.json()["club"]["injuries"][0]["decision"] == "play"
    second = ensure_aware(datetime.fromisoformat((await _league(db_session, club_id)).state["schedule"][1]))
    await manager_service.resolve_league(db_session, league.id, now=second + timedelta(minutes=1))
    league = await _league(db_session, club_id)
    team = next(t for t in league.state["teams"] if t["club_id"] == club_id)
    assert key in {p.get("key") for p in team["xi"]}

    # «Ускоренное лечение»: paid from the budget, back a round earlier — and final.
    state = dict(league.state)
    state["injuries"][str(club_id)][key] = {**state["injuries"][str(club_id)][key], "back": league.rounds_played + 3, "decision": "rest"}
    league.state = state
    flag_modified(league, "state")
    await db_session.commit()
    back = (await _league(db_session, club_id)).state["injuries"][str(club_id)][key]["back"]
    before = await _ledger_sum(db_session, club_id, "injury")
    r = await client.post(f"{API}/manager/coach/injury", headers=coach_headers, json={"key": key, "decision": "rush"})
    assert r.status_code == 200, r.text
    assert await _ledger_sum(db_session, club_id, "injury") < before
    assert (await _league(db_session, club_id)).state["injuries"][str(club_id)][key]["back"] == back - 1
    r = await client.post(f"{API}/manager/coach/injury", headers=coach_headers, json={"key": key, "decision": "rest"})
    assert r.status_code == 409
