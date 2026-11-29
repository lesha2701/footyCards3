"""«Стадион по секциям»: a section is paid from the free budget in the window,
built for its seasons, opens at a season start and is frozen into the league
team — more ticket money and the home crowd on every line."""
from datetime import datetime, timezone

import pytest

from app.models.manager_club import ManagerLeague
from app.services import manager_finance, manager_service, manager_stadium as stadium, manager_staff as staff
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


def test_effects_and_mods():
    class Cfg:
        manager_finance = {}

    e = stadium.effects(["vip", "fan", "roof"], Cfg)
    assert e == {"ticket_pct": sum(FC["stadium_ticket_pct"]), "support_pct": sum(FC["stadium_support_pct"])}
    team = {"stadium": e}
    assert stadium.ticket_pct(team) == 100 + e["ticket_pct"]
    assert stadium.support_mods({"GK": 1}, team)["GK"] == 1 + e["support_pct"]
    assert stadium.ticket_pct({}) == 100 and stadium.support_mods({"GK": 1}, {}) == {"GK": 1}


async def test_build_a_section_and_open_it(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897601)
    view = (await client.get(f"{API}/manager/stadium", headers=headers)).json()
    fan = next(s for s in view["sections"] if s["code"] == "fan")
    assert view["enabled"] and view["build"] is None and not fan["built"] and fan["cost"] > 0
    resp = await client.post(f"{API}/manager/stadium/build", headers=headers, json={"code": "fan"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["build"]["code"] == "fan"
    assert await _ledger_sum(db_session, club_id, "stadium_build") == -fan["cost"]
    # One at a time.
    assert (await client.post(f"{API}/manager/stadium/build", headers=headers, json={"code": "vip"})).status_code == 409
    assert (await client.post(f"{API}/manager/stadium/build", headers=headers, json={"code": "moat"})).status_code == 422

    club = await _club_row(db_session, club_id)
    ready = staff.office(club)["stadium"]["build"]["ready"]
    up = await manager_finance.upcoming_key(db_session, datetime.now(timezone.utc))
    assert ready == manager_finance.shift_key(up, FC["stadium_build_seasons"][1])
    # Not yet at the coming season; open at the ready one.
    assert await stadium.season_start(db_session, club, up, config) == {"ticket_pct": 0, "support_pct": 0}
    out = await stadium.season_start(db_session, club, ready, config)
    assert out == {"ticket_pct": FC["stadium_ticket_pct"][1], "support_pct": FC["stadium_support_pct"][1]}
    assert staff.office(club)["stadium"] == {"built": ["fan"], "build": None}
    await db_session.commit()

    # The next league season carries the built sections in the team.
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    league = await db_session.get(ManagerLeague, (await _club_row(db_session, club_id)).league_id)
    team = next(t for t in league.state["teams"] if t["club_id"] == club_id)
    assert team["stadium"]["support_pct"] == FC["stadium_support_pct"][1]
