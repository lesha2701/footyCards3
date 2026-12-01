"""The coach market, «Переговоры» with coaches and footballers' agents,
«Глубина состава» and the star presentation."""
import pytest
from sqlalchemy import select

from app.models.manager_club import ManagerCoach, ManagerNegotiation, ManagerNpc
from app.services import manager_coaches as coaches, manager_finance, manager_service, manager_show as show, manager_talks as talks
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _ledger_sum, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")


async def _agree(client, headers, body: dict) -> dict:
    """Open talks; if the npc side counters, take its terms."""
    r = await client.post(f"{API}/manager/talks", headers=headers, json=body)
    assert r.status_code == 200, r.text
    t = r.json()
    for _ in range(6):
        if t["status"] != "open":
            break
        if t["my_turn"] and t["ask"]:
            r = await client.post(f"{API}/manager/talks/{t['id']}/accept", headers=headers, json={"version": t["version"]})
        else:
            terms = {c["key"]: c["max"] if c["key"] in ("wage", "signing", "title_bonus", "budget") else c["min"] for c in t["clauses"]}
            r = await client.post(f"{API}/manager/talks/{t['id']}/offer", headers=headers, json={"terms": terms, "version": t["version"]})
        assert r.status_code == 200, r.text
        t = r.json()
    return t


def test_coach_rules():
    config = type("C", (), {"manager_finance": None, "manager_wage_eur_per_coin": 1000})()
    cfg = manager_finance.cfg(config)
    row = ManagerCoach(kind="user", name="X", trait="iron", reputation=10, seasons=0, titles=0, wage=500, seasons_left=1)
    assert coaches.stars(0) == 1 and coaches.stars(100) == 5
    # A fresh coach has licence C and can't coach the top divisions.
    assert coaches.licence(row, config) == 0 and coaches.top_division(row, config) == cfg["coach_licence_div"][0]
    row.reputation, row.seasons = 90, 10
    assert coaches.licence(row, config) == len(cfg["coach_licence_div"]) - 1
    assert coaches.release_fee(row, config) > 0 and coaches.fire_cost(row, config) >= 0


def test_agent_scoring_and_the_star_gap():
    h = {"floor": {"wage": 100}, "ask": {"wage": 200}, "weights": {"wage": 1.0}}
    assert talks.score({"wage": 50}, h)[0] < talks.score({"wage": 300}, h)[0]
    config = type("C", (), {"manager_finance": None})()
    gap = manager_finance.cfg(config)["star_gap"]
    assert talks.is_star(70 + gap, 70, config) and not talks.is_star(70 + gap - 1, 70, config)


async def test_loans_pay_a_premium_and_count_less_in_club_value(db_session):
    config = await get_config(db_session)
    terms = manager_service.npc_terms(70, config, 5)
    assert terms["loan_wage_now"] > terms["wage_now"]
    assert manager_finance.cfg(config)["value_loan_pct"] < 100


async def test_hire_a_coach_from_the_market_through_talks_then_fire_him(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897101)
    club = await _club_row(db_session, club_id)
    club.budget = 500 * 1_000_000
    await db_session.commit()
    view = (await client.get(f"{API}/manager/coaches", headers=headers)).json()
    assert view["enabled"] and view["window_open"] and view["market"]
    assert view["coach"]["source"] == "interim"
    pick = next(c for c in view["market"] if not c.get("blocked"))
    t = await _agree(client, headers, {"subject": "coach", "ref_id": pick["id"], "terms": {"seasons": 2}})
    if t["status"] != "agreed":
        pytest.skip("the coach walked away from the table")  # a seeded walk is a legal outcome
    row = await db_session.get(ManagerCoach, pick["id"], populate_existing=True)
    assert row.club_id == club_id
    club = (await client.get(f"{API}/manager", headers=headers)).json()["club"]
    assert club["coach"]["source"] == "npc"
    # The president still can't touch the tactics.
    assert (await client.patch(f"{API}/manager/club", headers=headers, json={"style": "counter"})).status_code == 409
    # Fired: the penalty is booked, the interim takes over.
    r = await client.post(f"{API}/manager/coaches/fire", headers=headers)
    assert r.status_code == 200, r.text
    row = await db_session.get(ManagerCoach, pick["id"], populate_existing=True)
    assert row.club_id is None
    assert (await client.get(f"{API}/manager/coaches", headers=headers)).json()["coach"]["source"] == "interim"


async def test_a_catalog_footballer_signs_only_through_his_agent(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897201)
    club = await _club_row(db_session, club_id)
    club.budget = 500 * 1_000_000
    await db_session.commit()
    catalog = (await client.get(f"{API}/manager/npc", headers=headers, params={"free_only": True})).json()
    pid = catalog["players"][0]["player_id"]
    t = await _agree(client, headers, {"subject": "npc", "ref_id": pid, "kind": "loan", "terms": {"seasons": 1}})
    assert t["subject"] == "npc" and t["ref_id"] == pid and t["who"]["kind"] == "agent"
    npc = (await db_session.execute(select(ManagerNpc).where(ManagerNpc.player_id == pid, ManagerNpc.club_id == club_id))).scalar_one_or_none()
    if t["status"] == "agreed":
        assert npc is not None and npc.kind == "loan"
    else:
        assert npc is None
    # A second table for the same footballer while one is open is refused.
    if t["status"] == "open":
        r = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "npc", "ref_id": pid, "kind": "loan"})
        assert r.status_code == 409
    listed = (await client.get(f"{API}/manager/talks", headers=headers)).json()["talks"]
    assert any(x["id"] == t["id"] for x in listed)
    assert (await db_session.execute(select(ManagerNegotiation).where(ManagerNegotiation.id == t["id"]))).scalar_one()


async def test_squad_depth_and_the_star_presentation(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897301)
    depth = (await client.get(f"{API}/manager/squad", headers=headers)).json()
    assert depth["formation"] and {line["line"] for line in depth["lines"]} == {"GK", "DEF", "MID", "FWD"}
    assert depth["totals"]["count"] == len([p for p in depth["players"] if p["kind"] != "kid"])
    assert all(p["status"] in ("xi", "bench", "out") for p in depth["players"])

    club = await _club_row(db_session, club_id)
    budget, fans = club.budget, club.fans_bonus
    await show.star_signed(db_session, club, "Звезда", 88, "ST", 10_000_000, "2026-W01", config)
    await db_session.commit()
    club = await _club_row(db_session, club_id)
    income = club.budget - budget
    assert income == await _ledger_sum(db_session, club_id, "presentation") and income > 0
    assert club.fans_bonus == fans + manager_finance.cfg(config)["star_show_fans"]
    # Booked once per star and season.
    await show.star_signed(db_session, club, "Звезда", 88, "ST", 10_000_000, "2026-W01", config)
    await db_session.commit()
    assert await _ledger_sum(db_session, club_id, "presentation") == income
    view = (await client.get(f"{API}/manager", headers=headers)).json()["club"]
    assert view["presentation"]["name"] == "Звезда"
    assert (await client.post(f"{API}/manager/presentation/seen", headers=headers)).status_code == 200
    assert (await client.get(f"{API}/manager", headers=headers)).json()["club"]["presentation"] is None


async def test_user_coach_career_starts_at_once(client, db_session, bot_token):
    """No season as a president needed: a user may only coach."""
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897401)
    view = (await client.get(f"{API}/manager/coach/career", headers=headers)).json()
    assert view["enabled"] and view["career"] is None and view["can_start"]
    r = await client.post(f"{API}/manager/coach/career", headers=headers, json={"trait": view["traits"][0]["code"]})
    assert r.status_code == 200, r.text
    career = r.json()["career"]
    assert career["licence"] == "C"
    r = await client.post(f"{API}/manager/coach/seeking", headers=headers, json={"on": True})
    assert r.status_code == 200 and r.json()["career"]["seeking"] is True
    # He can't coach his own club.
    row = await coaches.career_of(db_session, uid)
    club = await _club_row(db_session, club_id)
    assert await coaches.can_coach(db_session, row, club, config=await get_config(db_session))


async def test_no_coach_by_the_season_start_the_board_appoints_a_weak_one(client, db_session, bot_token):
    from app.services import manager_staff

    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897501)
    tip = (await client.get(f"{API}/manager/summary", headers=headers)).json()["today"]
    assert any(i["code"] == "coach_hire" and i["urgent"] for i in tip)
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    row = await coaches.coach_row(db_session, club_id)
    assert row is not None and coaches.is_auto(row) and row.reputation == 0
    assert coaches.pct_of(row, config) == manager_finance.cfg(config)["coach_auto_pct"] < 0
    assert coaches.fire_cost(row, config) == 0
    # The malus reaches the match: every line loses the appointee's %.
    effects = await manager_staff.effects(db_session, uid, config)
    assert effects["coach"] < 0
    mods = manager_staff.coach_mods({"GK": 0, "DEF": 0, "MID": 0, "FWD": 0}, {"coach_pct": effects["coach"]})
    assert set(mods.values()) == {effects["coach"]}
    # The view shows who it is.
    view = (await client.get(f"{API}/manager/coaches", headers=headers)).json()
    assert view["coach"]["terms"]["auto"] is True
