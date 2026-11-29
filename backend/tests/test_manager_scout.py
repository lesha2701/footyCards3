"""«Скаутская миссия»: the brief, the free first trip of a season and the paid
next ones, the report when he is back (dossiers with a rating range), the
signing into the scout's own places, the tempo-shaped curve, a real
«Академия» card on trial and the Stars conveniences."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import app.core.rate_limit as rate_limit_module
from app.models.enums import Position, Rarity
from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumnus, ManagerScoutTrip
from app.models.user import User
from app.models import UserCard
from app.services import manager_filial, manager_finance, manager_scout, manager_service
from app.services.game_config_service import get_config
from tests.factories import create_player
from tests.test_manager import API, _club, _no_season_at_the_real_clock, _player  # noqa: F401 (an autouse fixture)

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS
BRIEF = {"region": "south_america", "country": "Бразилия", "line": "FWD", "profile": "young", "length": "short"}


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit_module._hits.clear()
    yield


async def _scout_club(client, db_session, bot_token, tg_id: int, coins: int = 50_000):
    uid, headers = await _player(client, db_session, bot_token, tg_id)
    await _club(client, headers)
    user = await db_session.get(User, uid)
    user.balance = coins
    await db_session.commit()
    return uid, headers


async def _back(db_session, uid: int) -> None:
    """The trip's time is up."""
    club = (await db_session.execute(select(ManagerClub).where(ManagerClub.owner_id == uid))).scalar_one()
    trip = (await db_session.execute(select(ManagerScoutTrip).where(ManagerScoutTrip.club_id == club.id)
                                     .order_by(ManagerScoutTrip.id.desc()))).scalars().first()
    trip.ends_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()


async def _set(db_session, **values) -> None:
    config = await get_config(db_session)
    config.manager_finance = {**(config.manager_finance or {}), **values}
    await db_session.commit()


async def test_trip_report_and_signing(client, db_session, bot_token):
    uid, headers = await _scout_club(client, db_session, bot_token, 898001)
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert view["free"] and view["costs"]["short"] == 0 and view["trip"] is None
    budget = view["budget"]
    view = (await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)).json()
    trip = view["trip"]
    assert trip["status"] == "travel" and trip["cost"] == 0 and view["budget"] == budget
    assert trip["diary"][0].startswith("🛫") and "Бразилия" in trip["diary"][0]
    # One trip at a time.
    assert (await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)).status_code == 409
    await _back(db_session, uid)
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    trip = view["trip"]
    assert trip["status"] == "report" and len(trip["dossiers"]) == FC["scout_dossiers"][0]
    for d in trip["dossiers"]:
        assert d["country"] == "Бразилия" and d["position"] in manager_filial.POSITIONS["FWD"]
        assert d["rating"] is None and d["hi"] > d["lo"] and 16 <= d["age"] <= 17 and 1 <= d["stars"] <= 5
        assert d["trait"]["code"] in manager_scout.TRAITS
    # Seeded: the report doesn't change on a re-read.
    assert (await client.get(f"{API}/manager/scouting", headers=headers)).json()["trip"]["dossiers"] == trip["dossiers"]
    view = (await client.post(f"{API}/manager/scouting/sign", headers=headers, json={"index": 0})).json()
    assert view["slots_used"] == 1 and view["finds"][0]["name"] == trip["dossiers"][0]["name"]
    assert view["trip"] is None or view["trip"]["status"] == "done" or view["trip"]["signed"] == 0
    club = (await client.get(f"{API}/manager", headers=headers)).json()["club"]
    squad = club["squad"]["xi"] + club["squad"]["bench"]
    assert any(p["kind"] == "alum" and p["name"] == trip["dossiers"][0]["name"] for p in squad)
    al = (await db_session.execute(select(ManagerAlumnus).where(ManagerAlumnus.source == "scout"))).scalar_one()
    assert al.filial_id is None and al.scout_club_id is not None and al.tempo in manager_scout.TEMPOS
    # The next trip of the season costs a share of the grant from the budget.
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert not view["free"] and view["costs"]["long"] > view["costs"]["short"] > 0
    before = view["budget"]
    view = (await client.post(f"{API}/manager/scouting/trip", headers=headers, json={**BRIEF, "length": "long"})).json()
    assert view["budget"] == before - view["trip"]["cost"] and view["trip"]["cost"] > 0


async def test_scout_places_are_limited(client, db_session, bot_token):
    uid, headers = await _scout_club(client, db_session, bot_token, 898002)
    await _set(db_session, scout_slots=1, scout_trip_pct=[0, 0])
    for i in range(2):
        await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)
        await _back(db_session, uid)
        resp = await client.post(f"{API}/manager/scouting/sign", headers=headers, json={"index": 0})
        if i == 0:
            assert resp.status_code == 200
        else:
            assert resp.status_code == 409 and "места" in resp.json()["error"]["message"]
    # Letting the dossiers go closes the report.
    view = (await client.post(f"{API}/manager/scouting/sign", headers=headers, json={"index": None})).json()
    assert view["trip"] is None or view["trip"]["status"] == "done"


async def test_ready_find_is_almost_at_the_peak(db_session):
    config = await get_config(db_session)
    trip = ManagerScoutTrip(id=7, club_id=1, season_key="2026-W40", region="europe", country="Испания", line="MID",
                            profile="ready", length="long", ends_at=datetime.now(timezone.utc))
    young = ManagerScoutTrip(id=7, club_id=1, season_key="2026-W40", region="europe", country="Испания", line="MID",
                             profile="young", length="long", ends_at=datetime.now(timezone.utc))
    for d in manager_scout.dossiers(trip, 60, 0, False, config):
        assert 21 <= d["start_age"] <= 23 and d["peak"] - d["rating"] == FC["scout_ready_gap"]
    for d in manager_scout.dossiers(young, 60, 0, False, config):
        assert d["peak"] - d["rating"] == FC["scout_grow_gap"]
    # A better scout: more dossiers and a narrower range; the filial's region knows the ground.
    weak = manager_scout.dossiers(young, 60, 0, False, config)
    strong = manager_scout.dossiers(young, 60, 4, True, config)
    assert len(strong) == len(weak) + 2
    assert max(d["hi"] - d["lo"] for d in strong) < min(d["hi"] - d["lo"] for d in weak)


def test_tempo_shapes_the_growth():
    class Cfg:
        manager_finance = {}

    def al(tempo):
        return ManagerAlumnus(name="x", country="Бразилия", position="ST", potential=4, peak=74, peak_age=26, decline_age=30,
                              retire_age=35, start_age=16, joined_key="2026-W01", status="club", source="scout", tempo=tempo)

    mid = "2026-W06"  # age 21, half way
    early, normal, late = (manager_filial.rating_at(al(t), mid, Cfg) for t in ("early", "normal", "late"))
    assert early > normal > late
    assert all(manager_filial.rating_at(al(t), "2026-W01", Cfg) == 74 - FC["scout_grow_gap"] for t in ("early", "late"))
    assert all(manager_filial.rating_at(al(t), "2026-W11", Cfg) == 74 for t in ("early", "normal", "late"))


async def test_real_academy_card_on_trial(client, db_session, bot_token):
    uid, headers = await _scout_club(client, db_session, bot_token, 898003, coins=10_000)
    await _set(db_session, scout_real_pct=[100, 100])
    star = await create_player(db_session, rarity=Rarity.diamond, rating=58, position=Position.ST, country="Бразилия",
                               path_talent_code="fighter", display_name="Юный Бразилец")
    await create_player(db_session, rarity=Rarity.diamond, rating=58, position=Position.ST, country="Аргентина",
                        path_talent_code="fighter", display_name="Не та страна")
    await db_session.commit()
    await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)
    await _back(db_session, uid)
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    real = view["trip"]["real"]
    assert real["name"] == "Юный Бразилец" and real["status"] == "offered" and real["coins"] == FC["scout_real_coins"]
    view = (await client.post(f"{API}/manager/scouting/real", headers=headers, json={"keep": True})).json()
    assert view["balance"] == 10_000 - FC["scout_real_coins"]
    cards = (await db_session.execute(select(UserCard).where(UserCard.owner_id == uid, UserCard.player_id == star.id))).scalars().all()
    assert len(cards) == 1
    # One real card a season: the next trip brings none.
    await client.post(f"{API}/manager/scouting/sign", headers=headers, json={"index": None})
    await _set(db_session, scout_trip_pct=[0, 0])
    await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)
    await _back(db_session, uid)
    assert (await client.get(f"{API}/manager/scouting", headers=headers)).json()["trip"]["real"] is None


async def _stars(db_session, uid: int, code: str, amount: int):
    config = await get_config(db_session)
    club = (await db_session.execute(select(ManagerClub).where(ManagerClub.owner_id == uid))).scalar_one()
    ok, why = await manager_scout.validate_stars(db_session, club, code, amount, config)
    if not ok:
        return why
    await manager_scout.deliver_stars(db_session, club, code, config)
    await db_session.commit()
    return None


async def test_stars_rush_and_check(client, db_session, bot_token):
    uid, headers = await _scout_club(client, db_session, bot_token, 898004)
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    rush, check = view["stars"]["rush"]["stars"], view["stars"]["check"]["stars"]
    assert await _stars(db_session, uid, "scout:rush", rush) == "Скаут сейчас не в поездке"
    await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)
    assert await _stars(db_session, uid, "scout:check", check) == "Сейчас нечего проверять"
    assert await _stars(db_session, uid, "scout:rush", rush) is None
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert view["trip"]["status"] == "report" and all(d["rating"] is None for d in view["trip"]["dossiers"])
    assert await _stars(db_session, uid, "scout:check", 1) is not None  # a wrong price
    assert await _stars(db_session, uid, "scout:check", check) is None
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert all(d["lo"] <= d["rating"] <= d["hi"] for d in view["trip"]["dossiers"])
    assert await _stars(db_session, uid, "scout:check", check) == "Сейчас нечего проверять"
    # The order goes through the manager shop's "manager:scout:<what>" flow.
    from app.services import manager_shop

    config = await get_config(db_session)
    with pytest.raises(Exception):
        await manager_shop.stars_order(db_session, uid, "scout:check", config)
    assert manager_service is not None


async def test_find_signed_mid_season_waits_for_the_next_one(client, db_session, bot_token):
    from app.models.manager_club import ManagerLeague

    uid, headers = await _scout_club(client, db_session, bot_token, 898005)
    await client.post(f"{API}/manager/scouting/trip", headers=headers, json=BRIEF)
    await _back(db_session, uid)
    view = (await client.post(f"{API}/manager/scouting/sign", headers=headers, json={"index": 0})).json()
    assert view["alumni"][0]["waits"] is False  # no league running: the next start freezes him in
    al_id = view["alumni"][0]["id"]
    club = (await db_session.execute(select(ManagerClub).where(ManagerClub.owner_id == uid))).scalar_one()
    league = ManagerLeague(season_key="2026-W48", division=club.division, status="active",
                           state={"teams": [{"club_id": club.id, "roster": [{"key": "npc:1"}]}]})
    db_session.add(league)
    await db_session.flush()
    club.league_id = league.id
    await db_session.commit()
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert view["alumni"][0]["waits"] is True
    league.state = {"teams": [{"club_id": club.id, "roster": [{"key": f"alum:{al_id}"}]}]}
    await db_session.commit()
    view = (await client.get(f"{API}/manager/scouting", headers=headers)).json()
    assert view["alumni"][0]["waits"] is False
