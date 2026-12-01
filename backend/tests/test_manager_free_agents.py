"""«Свободные агенты»: generated veterans, a list per club and season."""
import pytest
from sqlalchemy import select

from app.models.manager_filial import ManagerAlumnus
from app.services import manager_filial as filial
from app.services import manager_finance, manager_free_agents as free, manager_service
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup

pytestmark = pytest.mark.usefixtures("trade_guards_off")


def test_the_list_is_seeded_per_club_and_season_and_sits_under_the_division():
    from types import SimpleNamespace

    config = SimpleNamespace(manager_finance={})
    a = free.candidates(1, "2026-W49", 70, config)
    assert a == free.candidates(1, "2026-W49", 70, config)
    assert a != free.candidates(2, "2026-W49", 70, config) and a != free.candidates(1, "2026-W50", 70, config)
    per_line = manager_finance.DEFAULTS["free_agent_per_line"]
    assert len(a) == 4 * per_line and {d["line"] for d in a} == {"GK", "DEF", "MID", "FWD"}
    hi, lo = manager_finance.DEFAULTS["free_agent_gap"]
    # Above the academy kids, under the division's level.
    assert all(70 - hi <= d["rating"] <= 70 - lo for d in a) and 70 - hi > 70 - manager_service.FILLER_GAP
    assert all(d["age"] >= manager_finance.DEFAULTS["free_agent_age"][0] for d in a)


async def test_sign_a_free_agent_pay_the_fee_never_sell_him(client, db_session, bot_token):
    config = await get_config(db_session)
    uid, headers, club_id = await _setup(client, db_session, bot_token, 898101)
    club = await _club_row(db_session, club_id)
    club.budget = 500 * 1_000_000
    await db_session.commit()
    view = (await client.get(f"{API}/manager/free-agents", headers=headers)).json()
    assert view["enabled"] and len(view["agents"]) == 12 and not any(a["signed"] for a in view["agents"])
    pick = next(a for a in view["agents"] if a["line"] == "GK")
    r = await client.post(f"{API}/manager/free-agents/sign", headers=headers, json={"index": pick["index"]})
    assert r.status_code == 200, r.text
    assert next(a for a in r.json()["agents"] if a["index"] == pick["index"])["signed"] is True
    assert await _ledger_sum(db_session, club_id, "free_agent") == -pick["fee"] and pick["fee"] > 0
    al = (await db_session.execute(select(ManagerAlumnus).where(ManagerAlumnus.club_id == club_id))).scalar_one()
    assert al.source == "free" and al.name == pick["name"]
    key = manager_service.season_key(manager_service.datetime.now(manager_service.timezone.utc))
    assert filial.rating_at(al, key, config) == pick["rating"]
    # In the squad, on the depth chart.
    depth = (await client.get(f"{API}/manager/squad", headers=headers)).json()
    assert any(p["name"] == pick["name"] and p["kind"] == "alum" for p in depth["players"])
    # Once.
    again = await client.post(f"{API}/manager/free-agents/sign", headers=headers, json={"index": pick["index"]})
    assert again.status_code == 409
    # Never sold — neither to the market nor to another president; let go is fine.
    sold = await client.post(f"{API}/manager/filial/alumni/{al.id}/sell-market", headers=headers)
    assert sold.status_code == 409 and "не продать" in sold.text
    listed = await client.post(f"{API}/manager/filial/alumni/{al.id}/price", headers=headers, json={"price": 1_000_000})
    assert listed.status_code == 409 and "не продать" in listed.text
    assert (await client.post(f"{API}/manager/filial/alumni/{al.id}/release", headers=headers)).status_code == 200


async def test_a_free_agent_retires_after_his_seasons(db_session):
    config = await get_config(db_session)
    d = {"name": "Ветеран", "country": "Бразилия", "position": "CB", "age": 31, "rating": 66}
    from types import SimpleNamespace

    al = free._row(d, SimpleNamespace(id=1), "2026-W49", config)
    seasons = manager_finance.DEFAULTS["free_agent_seasons"]
    assert al.retire_age == 31 + seasons - 1
    assert filial.age_at(al, "2026-W49") == 31 and filial.rating_at(al, "2026-W49", config) == 66
    # The next season he is a season older and past his peak.
    assert filial.rating_at(al, "2026-W50", config) < 66
    assert filial.age_at(al, "2026-W51") > al.retire_age
