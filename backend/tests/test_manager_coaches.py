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


async def test_a_new_user_coach_shows_on_a_full_npc_market(client, db_session, bot_token):
    """A fresh user-coach (reputation 10) is listed even when the npc pool
    has more than 30 better coaches — before, nobody could see him to hire."""
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897151)
    for i in range(40):
        db_session.add(ManagerCoach(kind="npc", name=f"Npc {i}", trait="iron", reputation=80, seasons=10, seeking=True,
                                    market_key="x", terms={}, orders={}, stats={}, history=[]))
    await db_session.commit()
    coach_headers = (await _setup(client, db_session, bot_token, 897152))[1]
    r = await client.post(f"{API}/manager/coach/career", headers=coach_headers, json={"trait": "iron"})
    assert r.status_code == 200, r.text
    view = (await client.get(f"{API}/manager/coaches", headers=headers)).json()
    users = [c for c in view["market"] if c["kind"] == "user"]
    assert users and view["market"][0]["kind"] == "user"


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
    # Opening again while a table is open returns to it — never a second one.
    if t["status"] == "open":
        r = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "npc", "ref_id": pid, "kind": "loan"})
        assert r.status_code == 200 and r.json()["id"] == t["id"]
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
    assert len(depth["slots"]) == 11 and {p["key"] for p in depth["players"] if p["status"] == "xi"} >= {s["starter"] for s in depth["slots"]}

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
    # His own club's talks with market coaches are not offers to him.
    market = (await client.get(f"{API}/manager/coaches", headers=headers)).json()["market"]
    opened = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "coach", "ref_id": market[0]["id"]})
    assert opened.status_code == 200, opened.text
    assert (await client.get(f"{API}/manager/coach/career", headers=headers)).json()["talks"] == []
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


async def test_player_bonuses_are_paid_as_he_scores_and_on_promotion(client, db_session, bot_token):
    from app.services import manager_bonuses as bonuses

    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897601)
    club = await _club_row(db_session, club_id)
    club.budget = 500 * 1_000_000
    await db_session.commit()
    pid = (await client.get(f"{API}/manager/npc", headers=headers, params={"free_only": True})).json()["players"][0]["player_id"]
    await manager_service.sign_npc(db_session, await db_session.get(manager_service.User, uid), pid, "loan", 1,
                                   bonuses={"goal_bonus": 50_000, "promo_bonus": 400_000})
    npc = (await db_session.execute(select(ManagerNpc).where(ManagerNpc.player_id == pid))).scalar_one()
    assert npc.terms == {"goal_bonus": 50_000, "promo_bonus": 400_000}
    club = await _club_row(db_session, club_id)
    assert await bonuses.goal(db_session, club, "npc", npc.id, 3, "2026-W50", config) == 150_000
    assert await bonuses.promotion(db_session, club, "2026-W50", config) == 400_000
    await db_session.commit()
    assert await _ledger_sum(db_session, club_id, "bonuses") == -550_000
    # The depth view shows the deal's bonuses.
    depth = (await client.get(f"{API}/manager/squad", headers=headers)).json()
    assert any(p["bonus"].get("goal_bonus") == 50_000 for p in depth["players"])


def test_a_coach_season_goal():
    config = type("C", (), {"manager_finance": None, "manager_league_size": 10})()
    assert coaches.goal_met(0, 10, None, 5, config)
    assert coaches.goal_met(1, 5, None, 5, config) and not coaches.goal_met(1, 6, None, 5, config)
    assert coaches.goal_met(2, 2, "up", 5, config) and not coaches.goal_met(2, 4, None, 5, config)
    assert coaches.goal_met(2, 3, None, 1, config)  # the top division: top 3
    assert coaches.goal_met(3, 1, None, 3, config) and not coaches.goal_met(3, 2, "up", 3, config)
    # A cautious coach dislikes a big goal, an ambitious one likes it.
    calm = {"ask": {}, "floor": {}, "goal_sat": talks.GOAL_SAT["default"]}
    bold = {"ask": {}, "floor": {}, "goal_sat": talks.GOAL_SAT["ambitious"]}
    assert talks._sat("goal", 3, calm) < talks._sat("goal", 0, calm)
    assert talks._sat("goal", 3, bold) > talks._sat("goal", 0, bold)


async def test_a_failed_goal_lets_the_president_fire_for_free(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897701)
    club = await _club_row(db_session, club_id)
    row = ManagerCoach(kind="npc", name="Тест Тестов", trait="iron", reputation=40, seasons=3, titles=0, club_id=club_id,
                       wage=1_000_000, seasons_left=2, terms={"goal": 3}, orders={}, stats={}, history=[], seeking=False)
    db_session.add(row)
    await db_session.commit()
    assert coaches.fire_cost(row, config) > 0
    await coaches.season_end(db_session, club, 5, 5, None, "2026-W50", club.division, config)
    await db_session.commit()
    row = await db_session.get(ManagerCoach, row.id, populate_existing=True)
    assert row.terms.get("goal_failed") == "2026-W50" and coaches.fire_cost(row, config) == 0
    assert row.reputation == 40 - manager_finance.cfg(config)["coach_goal_rep"]
    assert row.history[-1]["goal_met"] is False
    # Met: a bonus of the wage and reputation up.
    row.terms = {"goal": 1}
    await db_session.commit()
    before = await _ledger_sum(db_session, club_id, "coach_bonus")
    await coaches.season_end(db_session, club, 1, 5, None, "2026-W51", club.division, config)
    await db_session.commit()
    pct = manager_finance.cfg(config)["coach_goal_bonus_pct"][1]
    assert await _ledger_sum(db_session, club_id, "coach_bonus") - before == -1_000_000 * pct // 100


async def test_the_new_clauses_go_through_the_api(client, db_session, bot_token):
    """A season goal and footballer bonuses sent over HTTP reach the table (the request schema keeps them)."""
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897901)
    club = await _club_row(db_session, club_id)
    club.budget = 500 * 1_000_000
    await db_session.commit()
    view = (await client.get(f"{API}/manager/coaches", headers=headers)).json()
    pick = next(c for c in view["market"] if not c.get("blocked"))
    r = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "coach", "ref_id": pick["id"], "terms": {"goal": 2}})
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["history"][0]["terms"]["goal"] == 2
    if t["status"] == "open" and t["my_turn"]:
        r = await client.post(f"{API}/manager/talks/{t['id']}/offer", headers=headers,
                              json={"terms": {**t["terms"], "goal": 3}, "version": t["version"]})
        assert r.status_code == 200, r.text
        assert r.json()["history"][-2]["terms"]["goal"] == 3
    catalog = (await client.get(f"{API}/manager/npc", headers=headers, params={"free_only": True})).json()
    pid = catalog["players"][0]["player_id"]
    r = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "npc", "ref_id": pid, "kind": "loan"})
    assert r.status_code == 200, r.text
    t = r.json()
    if t["status"] == "open" and t["my_turn"]:
        clause = next(c for c in t["clauses"] if c["key"] == "goal_bonus")
        r = await client.post(f"{API}/manager/talks/{t['id']}/offer", headers=headers,
                              json={"terms": {**t["terms"], "goal_bonus": clause["max"]}, "version": t["version"]})
        assert r.status_code == 200, r.text
        assert r.json()["history"][-2]["terms"]["goal_bonus"] == clause["max"]


def test_depth_decks_queue_drops_and_the_injury_check():
    from app.services import manager_depth

    entries = [
        {"key": "gk1", "kind": "npc", "name": "Первый", "position": "GK", "rating": 80},
        {"key": "gk2", "kind": "npc", "name": "Второй", "position": "GK", "rating": 70},
        {"key": "st1", "kind": "npc", "name": "Звезда", "position": "ST", "rating": 92},
        {"key": "st2", "kind": "npc", "name": "Второй форвард", "position": "ST", "rating": 78},
        {"key": "st3", "kind": "npc", "name": "Третий форвард", "position": "ST", "rating": 77},
        {"key": "st4", "kind": "npc", "name": "Сменщик", "position": "ST", "rating": 74},
    ]
    xi, rest = manager_service.pick_xi(entries, "Тест", 50, "4-3-3")
    slots = manager_depth._slots(entries, xi, rest, "Тест", 50, "4-3-3")
    assert len(slots) == 11
    gk = next(s for s in slots if s["line"] == "GK")
    assert gk["starter"] == "gk1" and gk["backups"][0] == {"key": "gk2", "drop": 10}
    assert gk["injury"]["in_key"] == "gk2" and gk["injury"]["xi_after"] <= gk["injury"]["xi_before"]
    assert gk["injury"]["line_before"] == 80 and gk["injury"]["line_after"] == 70
    st = next(s for s in slots if s["starter"] == "st1")
    assert st["backups"] == [{"key": "st4", "drop": 18}] and st["injury"]["in_key"] == "st4"
    # A slot played by an academy kid has no injury check; a line with no reserve has an empty queue.
    kid = next(s for s in slots if s["line"] == "DEF")
    assert kid["injury"] is None and kid["backups"] == []


async def test_a_live_sides_turn_has_a_timer_a_reminder_and_expires(client, db_session, bot_token):
    from datetime import datetime, timedelta, timezone

    from app.models.notification import Notification
    from app.models.user import User

    config = await get_config(db_session)
    president, headers, club_id = await _setup(client, db_session, bot_token, 899401, name="Часы")
    coach_uid, coach_headers, _own = await _setup(client, db_session, bot_token, 899402, name="Тренерский")
    club = await _club_row(db_session, club_id)
    club.division = max(1, club.division - 1)  # not the coach's own division
    await db_session.commit()
    await coaches.start(db_session, await db_session.get(User, coach_uid), "mentor")
    row = await coaches.career_of(db_session, coach_uid)
    r = await client.post(f"{API}/manager/talks", headers=headers, json={"subject": "coach", "ref_id": row.id})
    assert r.status_code == 200, r.text
    t = r.json()
    hours = float(manager_finance.cfg(config)["talks_turn_hours"])
    deadline = datetime.fromisoformat(t["deadline"])
    assert not t["my_turn"] and timedelta(hours=hours - 0.1) < deadline - datetime.now(timezone.utc) <= timedelta(hours=hours)

    # Shortly before the end the side to move is reminded — once.
    soon = deadline - timedelta(minutes=10)
    assert await talks.sweep(db_session, soon) == 0
    await talks.sweep(db_session, soon)
    reminders = (await db_session.execute(select(Notification).where(
        Notification.user_id == coach_uid, Notification.title == "⏱ Переговоры: твой ход"))).scalars().all()
    assert len(reminders) == 1

    # Time is up: closed for both, both told who kept silent.
    assert await talks.sweep(db_session, deadline + timedelta(minutes=1)) == 1
    n = await db_session.get(ManagerNegotiation, t["id"], populate_existing=True)
    assert n.status == "expired"
    for uid in (president, coach_uid):
        told = (await db_session.execute(select(Notification).where(
            Notification.user_id == uid, Notification.title == "⏱ Переговоры истекли"))).scalars().all()
        assert len(told) == 1
    r = await client.post(f"{API}/manager/talks/{t['id']}/accept", headers=coach_headers, json={})
    assert r.status_code == 409


def test_coach_points_reward_the_hired_coachs_success():
    from types import SimpleNamespace

    config = SimpleNamespace(manager_finance={}, manager_league_size=10)
    low = coaches.coach_points(8, 5, None, False, config)
    high = coaches.coach_points(1, 5, "up", True, config)
    assert high > low > 0


async def test_a_user_coach_buys_his_next_licence_and_may_coach_his_own_division(client, db_session, bot_token):
    from types import SimpleNamespace

    from app.models.user import User
    from app.services import manager_shop

    config = await get_config(db_session)
    _president, _h, club_id = await _setup(client, db_session, bot_token, 899501, name="Сосед")
    coach_uid, coach_headers, own_id = await _setup(client, db_session, bot_token, 899502, name="Тренерский")
    club, own = await _club_row(db_session, club_id), await _club_row(db_session, own_id)
    club.division = own.division  # the same division — allowed now
    await db_session.commit()
    user = await db_session.get(User, coach_uid)
    await coaches.start(db_session, user, "mentor")
    row = await coaches.career_of(db_session, coach_uid)
    assert await coaches.can_coach(db_session, row, club, config) is None

    view = (await client.get(f"{API}/manager/coach/career", headers=coach_headers)).json()
    rules = view["licence_rules"]
    assert [r["code"] for r in rules] == list(coaches.LICENCES) and rules[0]["have"]
    price = rules[1]["stars"]
    assert price and rules[2]["stars"] is None  # only the next one is for sale
    with pytest.raises(Exception):
        await manager_shop.stars_order(db_session, coach_uid, "coach_licence:2", config)
    key, _title, _desc, stars = await manager_shop.stars_order(db_session, coach_uid, "coach_licence:1", config)
    assert key == "manager:coach_licence:1" and stars == price
    invoice = SimpleNamespace(my_player_purchase=key, user_id=coach_uid, stars_amount=price)
    assert (await manager_shop.validate_stars(db_session, invoice, config))[0]
    out = await manager_shop.deliver_stars(db_session, user, invoice, config)
    await db_session.commit()
    assert out["kind"] == "manager_coach_licence"
    row = await coaches.career_of(db_session, coach_uid)
    assert coaches.LICENCES[coaches.licence(row, config)] == "B"
    assert not (await manager_shop.validate_stars(db_session, invoice, config))[0]  # bought already
    view = (await client.get(f"{API}/manager/coach/career", headers=coach_headers)).json()
    assert view["career"]["licence"] == "B" and view["licence_rules"][2]["stars"]

    # Signing with a club and a new season reset his counters, never the licence.
    await coaches.sign(db_session, club, row, {"wage": 100, "seasons": 2}, config)
    await db_session.commit()
    row = await coaches.career_of(db_session, coach_uid)
    assert coaches.LICENCES[coaches.licence(row, config)] == "B"
    # One already wiped by the old code comes back from the purchase line.
    row.stats = {"key": "x", "rounds": 0}
    await db_session.commit()
    assert coaches.LICENCES[coaches.licence(row, config)] == "B"


async def test_a_signed_coach_is_not_poached_mid_season_or_right_after_signing(client, db_session, bot_token):
    from datetime import datetime, timedelta, timezone

    config = await get_config(db_session)
    _a, _ha, a_id = await _setup(client, db_session, bot_token, 899601, name="Первый")
    _b, hb, b_id = await _setup(client, db_session, bot_token, 899602, name="Второй")
    for cid in (a_id, b_id):
        club = await _club_row(db_session, cid)
        club.budget = 3_000_000_000
    await db_session.commit()
    key = await manager_finance.upcoming_key(db_session, datetime.now(timezone.utc))
    await coaches.ensure_market(db_session, key, config)
    row = (await db_session.execute(
        select(ManagerCoach).where(ManagerCoach.kind == "npc", ManagerCoach.club_id.is_(None)).limit(1)
    )).scalar_one()
    await coaches.sign(db_session, await _club_row(db_session, a_id), row, {"wage": 1000, "seasons": 1}, config)
    await db_session.commit()

    # Just signed: another president can't open talks, and the market says why.
    r = await client.post(f"{API}/manager/talks", headers=hb, json={"subject": "coach", "ref_id": row.id})
    assert r.status_code == 409 and "следующее окно" in r.json()["error"]["message"]
    view = (await client.get(f"{API}/manager/coaches", headers=hb)).json()
    mine = next((c for c in view["market"] if c["id"] == row.id), None)
    assert mine is None or mine["blocked"]

    # After the lock — poachable in the window, never once the season runs.
    later = datetime.now(timezone.utc) + timedelta(days=float(manager_finance.cfg(config)["coach_poach_lock_days"]) + 1)
    b = await _club_row(db_session, b_id)
    assert await coaches.poach_block(db_session, row, b, config, later) is None
    b.league_id = None
    from unittest.mock import patch
    with patch.object(manager_finance, "window_open", return_value=False):
        assert "трансферное окно" in await coaches.poach_block(db_session, row, b, config, later)


async def test_the_free_coach_pool_covers_the_clubs_without_a_coach(client, db_session, bot_token):
    from datetime import datetime, timezone

    config = await get_config(db_session)
    for n in range(4):
        await _setup(client, db_session, bot_token, 899700 + n, name=f"Клуб {n}")
    key = await manager_finance.upcoming_key(db_session, datetime.now(timezone.utc))
    await coaches.ensure_market(db_session, key, config)
    free = (await db_session.execute(
        select(ManagerCoach).where(ManagerCoach.kind == "npc", ManagerCoach.club_id.is_(None))
    )).scalars().all()
    need = await coaches.clubs_seeking_coach_count(db_session) + int(manager_finance.cfg(config)["coach_market_spare"])
    assert len(free) >= min(need, int(manager_finance.cfg(config)["coach_market_max"]))
