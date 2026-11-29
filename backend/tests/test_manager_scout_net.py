"""«Сеть скаутов»: regional scouts hired by a brief, paid at the season start,
each sending one seeded dossier that signs into the scout's places."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumnus
from app.models.notification import Notification
from app.models.user import User
from app.services import manager_finance, manager_scout_net as net, manager_service, manager_staff as staff
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


async def test_the_network_hires_pays_and_brings_dossiers(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897301)
    hire = lambda body: client.post(f"{API}/manager/scouting/net", headers=headers, json=body)  # noqa: E731
    assert (await hire({"region": "south_america", "country": "Бразилия", "line": "FWD"})).status_code == 200
    assert (await hire({"region": "europe", "country": "Испания"})).status_code == 200
    assert (await hire({"region": "africa", "country": "Нигерия", "line": "DEF"})).status_code == 200
    # A country of another region, and a fourth seat over the limit.
    assert (await hire({"region": "asia", "country": "Бразилия"})).status_code == 409
    over = await hire({"region": "asia", "country": "Япония"})
    assert over.status_code == 409
    view = (await client.post(f"{API}/manager/scouting/net/fire", headers=headers, json={"region": "africa"})).json()
    seats = {s["region"]: s for s in view["net"]["seats"]}
    assert set(seats) == {"south_america", "europe"} and seats["europe"]["line"] == "any"
    assert view["net"]["max"] == FC["scout_net_max"] and view["net"]["inbox"] == []

    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    club = await _club_row(db_session, club_id)
    retainer = net.retainer(club.division, config)
    assert retainer > 0 and await _ledger_sum(db_session, club_id, "scout_net") == -2 * retainer
    inbox = staff.office(club)["scout_net_inbox"]
    assert len(inbox) == 2 and {d["region"] for d in inbox} == {"south_america", "europe"}
    br = next(d for d in inbox if d["region"] == "south_america")
    assert br["country"] == "Бразилия"
    # Seeded by club / season / region: the same dossier on a repeat.
    seat = staff.office(club)["scout_net"]["south_america"]
    assert net.dossier(club, br["key"], "south_america", seat, 0, False, config)["name"] == br["name"]
    # Once a season: a second start pays nothing more.
    await net.season_start(db_session, club, br["key"], config)
    assert await _ledger_sum(db_session, club_id, "scout_net") == -2 * retainer
    notes = (await db_session.execute(select(Notification).where(Notification.user_id == uid))).scalars().all()
    assert any("сети скаутов" in n.title for n in notes)

    # Signing a dossier of the running season into the scout's places.
    key = manager_service.season_key(datetime.now(timezone.utc))
    office = staff.office(club)
    office["scout_net_inbox"] = [{**d, "key": key} for d in inbox]
    staff.save(club, office)
    await db_session.commit()
    user = await db_session.get(User, uid)
    out = await net.sign(db_session, user, 0)
    assert len(out["net"]["inbox"]) == 1
    al = (await db_session.execute(select(ManagerAlumnus).where(ManagerAlumnus.club_id == club_id))).scalars().all()
    assert len(al) == 1 and al[0].source == "scout" and al[0].name == inbox[0]["name"]
    resp = await client.post(f"{API}/manager/scouting/net/sign", headers=headers, json={"index": 5})
    assert resp.status_code == 404


async def test_no_budget_no_scout(client, db_session, bot_token):
    config = await get_config(db_session)
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897302)
    await client.post(f"{API}/manager/scouting/net", headers=headers, json={"region": "europe", "country": "Франция"})
    club = (await db_session.execute(select(ManagerClub).where(ManagerClub.id == club_id))).scalar_one()
    club.budget = 0
    await db_session.commit()
    assert await net.season_start(db_session, club, "2030-W01", config) == []
    assert staff.office(club)["scout_net"] == {}
    notes = (await db_session.execute(select(Notification).where(Notification.user_id == uid))).scalars().all()
    assert any("скаут ушёл" in n.title for n in notes)
