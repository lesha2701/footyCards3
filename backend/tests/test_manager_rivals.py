"""«Дерби»: the two presidents' head-to-head, the sworn rival, the derby's
tickets and the streak trophy; «Сборная недели» of the settled season."""
from datetime import timedelta
from types import SimpleNamespace

import pytest

from app.models.manager_club import ManagerLeague
from app.services import manager_finance, manager_rivals as rivals, manager_service
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


async def test_head_to_head_makes_a_rival_and_the_derby_pays(client, db_session, bot_token):
    config = await get_config(db_session)
    _, headers_a, a_id = await _setup(client, db_session, bot_token, 897201, name="Орлы")
    _, _, b_id = await _setup(client, db_session, bot_token, 897202, name="Совы")
    a, b = await _club_row(db_session, a_id), await _club_row(db_session, b_id)
    assert not rivals.is_derby(a, b, config)
    for i in range(FC["derby_min_meetings"]):
        await rivals.after_match(db_session, a, b, 2, 1, f"2026-W4{i}", False, config)
    await db_session.commit()
    assert rivals.rival_id(a, config) == b_id and rivals.rival_id(b, config) == a_id
    assert rivals.is_derby(a, b, config) and rivals.ticket_pct(True, config) == FC["derby_ticket_pct"]
    r = rivals.records(a)[str(b_id)]
    assert (r["p"], r["w"], r["l"], r["gf"], r["ga"], r["streak"]) == (2, 2, 0, 4, 2, 2)
    assert rivals.records(b)[str(a_id)]["streak"] == -2
    # The streak's derby win brings a trophy.
    left = FC["derby_streak"] - 2
    for _ in range(left):
        await rivals.after_match(db_session, a, b, 1, 0, "2026-W45", True, config)
    await db_session.commit()
    assert (await _club_row(db_session, a_id)).office["derby_trophies"][-1]["vs"] == "Совы"
    view = (await client.get(f"{API}/manager/rivals", headers=headers_a)).json()
    assert view["rival"]["name"] == "Совы" and view["rows"][0]["w"] == FC["derby_streak"]
    assert view["trophies"][0]["streak"] == FC["derby_streak"]


def test_team_of_week_by_line_and_average():
    def lg(players):
        return SimpleNamespace(division=1, state={"teams": [{"name": "Орлы"}, {"name": "Совы"}], "players": players})

    players = {
        "1": {"name": "Вратарь", "team_index": 0, "matches": 3, "goals": 0, "rating_sum": 21.0, "line": "GK"},
        "2": {"name": "Вратарь-2", "team_index": 1, "matches": 3, "goals": 0, "rating_sum": 18.0, "line": "GK"},
        "3": {"name": "Форвард", "team_index": 1, "matches": 3, "goals": 4, "rating_sum": 24.0, "line": "FWD"},
        "4": {"name": "Мало игр", "team_index": 1, "matches": 1, "goals": 4, "rating_sum": 9.0, "line": "FWD"},
        "prospect:5": {"name": "Юный", "team_index": 0, "matches": 3, "goals": 0, "rating_sum": 27.0, "line": "MID"},
        "6": {"name": "Без линии", "team_index": 0, "matches": 3, "goals": 0, "rating_sum": 27.0},
    }

    class Cfg:
        manager_finance = {}

    xi = rivals.team_of_week([lg(players)], Cfg)
    assert [p["name"] for p in xi] == ["Вратарь", "Форвард"]
    assert xi[0]["avg"] == 7.0 and xi[1]["club"] == "Совы"


async def test_a_season_records_the_meetings(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    _, headers, a_id = await _setup(client, db_session, bot_token, 897203, name="Орлы")
    _, _, b_id = await _setup(client, db_session, bot_token, 897204, name="Совы")
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    league_id = (await _club_row(db_session, a_id)).league_id
    await manager_service.resolve_league(db_session, league_id, now=start + timedelta(days=7))
    a = await _club_row(db_session, a_id)
    if (await _club_row(db_session, b_id)).league_id == league_id:
        assert rivals.records(a)[str(b_id)]["p"] >= 1
    league = await db_session.get(ManagerLeague, league_id, populate_existing=True)
    assert all("line" in p for p in league.state["players"].values())
    view = (await client.get(f"{API}/manager/rivals", headers=headers)).json()
    assert view["enabled"]
