"""«Раздевалка»: the captain's armband, the mood of the ones left out of the
matchday squad (unrest on every line, the captain calms it), the fans'
favourite and their boycott when he is sold off."""
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.models.manager_club import ManagerLeague, ManagerNpc
from app.models.notification import Notification
from app.services import manager_dressing as dressing, manager_finance, manager_service
from app.services.game_config_service import get_config
from tests.factories import create_player
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


def test_unrest_and_the_captain():
    class Cfg:
        manager_finance = {}

    assert dressing.unrest_pct(0, False, Cfg) == 0
    assert dressing.unrest_pct(2, False, Cfg) == 2 * FC["dress_unrest_pct"]
    assert dressing.unrest_pct(99, False, Cfg) == FC["dress_unrest_max_pct"]
    assert dressing.unrest_pct(2, True, Cfg) == 2 * FC["dress_unrest_pct"] * (100 - FC["dress_captain_calm_pct"]) / 100
    mods = {"GK": 1, "DEF": 0, "MID": 0, "FWD": 0}
    assert dressing.match_mods(mods, {"dress_pct": -2}) == {"GK": -1, "DEF": -2, "MID": -2, "FWD": -2}
    assert dressing.match_mods(mods, {}) is mods


async def test_left_out_footballers_sulk_and_the_captain_lifts_the_team(client, db_session, bot_token):
    config = await get_config(db_session)
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897101)
    club = await _club_row(db_session, club_id)
    club.office = {**(club.office or {}), "captain": "npc:1"}
    await db_session.commit()
    roster = [{"key": "npc:1", "kind": "npc", "name": "Кэп"}, {"key": "npc:2", "kind": "npc", "name": "Запасной"},
              {"key": "academy:5", "kind": "academy", "name": "Академик"}]
    xi = [roster[0], roster[2]]
    state: dict = {}
    need = FC["dress_bench_rounds"]
    pcts = [await dressing.before_round(db_session, club, state, roster, xi, [], config) for _ in range(need + 1)]
    # The captain plays: +captain % every round; the unhappy one appears after `need` rounds out.
    assert pcts[0] == FC["dress_captain_pct"]
    assert pcts[need] == FC["dress_captain_pct"] - FC["dress_unrest_pct"] * (100 - FC["dress_captain_calm_pct"]) / 100
    moods = state["mood"][str(club_id)]
    assert moods["npc:2"] == need + 1 and moods["npc:1"] == 0 and "academy:5" not in moods
    await db_session.commit()
    notes = (await db_session.execute(select(Notification).where(Notification.user_id == uid))).scalars().all()
    assert sum("просит трансфер" in (n.body or "") for n in notes) == 1  # once
    # Back in the matchday squad: calm again.
    await dressing.before_round(db_session, club, state, roster, xi, [roster[1]], config)
    assert moods["npc:2"] == 0


async def test_captain_view_and_choice(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897102)
    view = (await client.get(f"{API}/manager/dressing", headers=headers)).json()
    assert view["enabled"] and view["captain"] is None and view["players"]
    key = view["players"][0]["key"]
    view = (await client.post(f"{API}/manager/dressing/captain", headers=headers, json={"key": key})).json()
    assert view["captain"]["key"] == key
    r = await client.post(f"{API}/manager/dressing/captain", headers=headers, json={"key": "npc:999999"})
    assert r.status_code == 404
    view = (await client.post(f"{API}/manager/dressing/captain", headers=headers, json={"key": None})).json()
    assert view["captain"] is None


async def test_favourite_and_the_boycott_after_he_is_sold(client, db_session, bot_token):
    config = await get_config(db_session)
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897103)
    club = await _club_row(db_session, club_id)
    star = await create_player(db_session, rating=70)
    npc = ManagerNpc(club_id=club_id, player_id=star.id, kind="buy", fee=0, wage=0, seasons_left=2, goals=FC["dress_fav_goals"])
    db_session.add(npc)
    await db_session.flush()
    entry = {"key": f"npc:{npc.id}", "kind": "npc", "ref": npc.id, "name": "Бомбардир"}
    out = await dressing.season_start(db_session, club, [entry], "2026-W40", config)
    assert out == {"boycott": 0, "favourite": {"key": entry["key"], "name": "Бомбардир", "goals": FC["dress_fav_goals"], "since": "2026-W40"},
                   "legend_pct": 0}
    # Sold in the window: the next season starts with a boycott.
    out = await dressing.season_start(db_session, club, [], "2026-W41", config)
    assert out["boycott"] == FC["dress_boycott_rounds"] and out["favourite"] is None
    team = {"dressing": out}
    assert dressing.ticket_pct(team, config) == 100 - FC["dress_boycott_pct"]
    assert team["dressing"]["boycott"] == FC["dress_boycott_rounds"] - 1
    team["dressing"]["boycott"] = 0
    assert dressing.ticket_pct(team, config) == 100


async def test_a_season_plays_with_the_dressing_room(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897104)
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    league_id = (await _club_row(db_session, club_id)).league_id
    league = await db_session.get(ManagerLeague, league_id)
    team = next(t for t in league.state["teams"] if t["club_id"] == club_id)
    assert "dressing" in team
    await manager_service.resolve_league(db_session, league_id, now=start + timedelta(hours=30))
    league = await db_session.get(ManagerLeague, league_id, populate_existing=True)
    assert str(club_id) in (league.state.get("mood") or {})
    view = (await client.get(f"{API}/manager/dressing", headers=headers)).json()
    assert view["season_running"] in (True, False)
