"""«Состав на матч»: a user-coach picks the starting XI of the president's club
he coaches (`orders["lineup"]`); the manager engine plays it, gaps by rating."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.timeutil import ensure_aware
from app.models.manager_club import ManagerLeague
from app.models.player import Player
from app.models.user import User
from app.services import manager_coaches as coaches
from app.services import manager_service
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup, _squad

pytestmark = pytest.mark.usefixtures("trade_guards_off")


def test_pick_xi_puts_the_chosen_first_and_fills_the_rest():
    e = lambda k, pos, r: {"key": k, "kind": "npc", "name": k, "position": pos, "rating": r}  # noqa: E731
    entries = [e("gk1", "GK", 80), e("gk2", "GK", 60), *(e(f"d{i}", "CB", 70 - i) for i in range(6)),
               *(e(f"m{i}", "CM", 70 - i) for i in range(5)), *(e(f"f{i}", "ST", 70 - i) for i in range(4))]
    xi, _ = manager_service.pick_xi(entries, "К", 40, "4-3-3")
    assert "gk1" in {p["key"] for p in xi} and "d5" not in {p["key"] for p in xi}
    xi, bench = manager_service.pick_xi(entries, "К", 40, "4-3-3", ["gk2", "d5", "gone"])
    keys = {p["key"] for p in xi}
    assert {"gk2", "d5"} <= keys and "gk1" in {p["key"] for p in bench}
    assert len(xi) == 11


async def test_the_user_coach_sets_the_xi_and_the_league_plays_it(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    await _squad(db_session, config.manager_division_rating[-1] - 2)
    president, boss_headers, club_id = await _setup(client, db_session, bot_token, 899401, name="Северный Ветер")
    coach_uid, coach_headers, _own = await _setup(client, db_session, bot_token, 899402, name="Свой клуб")
    club = await _club_row(db_session, club_id)
    club.division, club.budget = max(1, club.division - 1), 3_000_000_000
    await db_session.commit()
    boss = await db_session.get(User, president)
    for p in (await db_session.execute(select(Player).order_by(Player.id).limit(16))).scalars().all():
        await manager_service.sign_npc(db_session, boss, p.id, "buy", seasons=2)
    await coaches.start(db_session, await db_session.get(User, coach_uid), "mentor")
    row = await coaches.career_of(db_session, coach_uid, lock=True)
    await coaches.sign(db_session, await _club_row(db_session, club_id), row, {"wage": 100, "seasons": 1}, config)
    await db_session.commit()

    view = (await client.get(f"{API}/manager/coach/career", headers=coach_headers)).json()["club"]
    from app.models.enums import Position

    line = lambda p: manager_service._category(Position(p["position"]))  # noqa: E731
    starters = [p for p in view["xi"] if p["kind"] != "kid"]
    sub, out = next((b, s) for b in view["bench"] if b.get("key") for s in starters if line(s) == line(b))
    lineup = [p["key"] for p in starters if p is not out] + [sub["key"]]

    # Only the club's own players; at most 11.
    bad = await client.post(f"{API}/manager/coach/orders", headers=coach_headers, json={"lineup": ["npc:999999"]})
    assert bad.status_code == 409
    r = await client.post(f"{API}/manager/coach/orders", headers=coach_headers, json={"lineup": lineup})
    assert r.status_code == 200, r.text
    club_view = r.json()["club"]
    assert club_view["orders"]["lineup"] == lineup
    assert sub["key"] in {p.get("key") for p in club_view["xi"]}

    # The league round plays his XI.
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    club = await _club_row(db_session, club_id)
    league = await db_session.get(ManagerLeague, club.league_id, populate_existing=True)
    at = ensure_aware(datetime.fromisoformat(league.state["schedule"][0])) + timedelta(minutes=1)
    await manager_service.resolve_league(db_session, league.id, now=at)
    league = await db_session.get(ManagerLeague, league.id, populate_existing=True)
    team = next(t for t in league.state["teams"] if t.get("club_id") == club_id)
    assert sub["key"] in {p.get("key") for p in team["xi"]}

    # [] — back to the XI by rating.
    r = await client.post(f"{API}/manager/coach/orders", headers=coach_headers, json={"lineup": []})
    assert "lineup" not in r.json()["club"]["orders"]
