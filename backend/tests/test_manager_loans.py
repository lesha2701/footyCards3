"""«Аренда молодых»: a young alumnus goes for a season to a club the owner
knows, the borrower plays him, nobody can sell him meanwhile, and he comes
home at the next season start with a higher peak."""
from datetime import datetime, timedelta, timezone

import pytest

from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumnus
from app.services import manager_finance, manager_loans as loans, manager_scout, manager_service, manager_staff as staff
from app.services.game_config_service import get_config
from tests.test_manager import API, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


async def _pair(client, db_session, bot_token):
    _u1, h1, lender_id = await _setup(client, db_session, bot_token, 897401, name="Орлы")
    _u2, h2, borrower_id = await _setup(client, db_session, bot_token, 897402, name="Совы")
    lender = await _club_row(db_session, lender_id)
    office = staff.office(lender)
    office["rivals"] = {str(borrower_id): {"name": "Совы", "p": 1, "w": 1, "d": 0, "l": 0, "gf": 1, "ga": 0, "streak": 1}}
    staff.save(lender, office)
    key = manager_service.season_key(datetime.now(timezone.utc))
    young = ManagerAlumnus(name="Юнец", country="Бразилия", position="ST", potential=5, peak=70, peak_age=26, decline_age=30,
                           retire_age=35, start_age=17, joined_key=key, status="club", club_id=lender_id, source="scout",
                           scout_club_id=lender_id, tempo="normal", trait="quiet")
    old = ManagerAlumnus(name="Ветеран", country="Бразилия", position="CB", potential=1, peak=70, peak_age=24, decline_age=30,
                         retire_age=35, start_age=FC["loan_max_age"] + 1, joined_key=key, status="club", club_id=lender_id,
                         source="scout", scout_club_id=lender_id, tempo="normal", trait="quiet")
    db_session.add_all([young, old])
    await db_session.commit()
    return h1, h2, lender_id, borrower_id, young.id, old.id


async def test_a_loan_goes_plays_and_comes_back(client, db_session, bot_token):
    config = await get_config(db_session)
    h1, h2, lender_id, borrower_id, young_id, old_id = await _pair(client, db_session, bot_token)
    view = (await client.get(f"{API}/manager/loans", headers=h1)).json()
    assert [y["id"] for y in view["young"]] == [young_id]
    assert [t["club_id"] for t in view["targets"]] == [borrower_id]
    # Too old for a loan; an unknown club.
    assert (await client.post(f"{API}/manager/loans/offer", headers=h1, json={"alumnus_id": old_id, "club_id": borrower_id})).status_code == 409
    assert (await client.post(f"{API}/manager/loans/offer", headers=h1, json={"alumnus_id": young_id, "club_id": 999999})).status_code == 404
    resp = await client.post(f"{API}/manager/loans/offer", headers=h1, json={"alumnus_id": young_id, "club_id": borrower_id})
    assert resp.status_code == 200, resp.text
    offers = (await client.get(f"{API}/manager/loans", headers=h2)).json()["offers"]
    assert [o["id"] for o in offers] == [young_id] and offers[0]["from_name"] == "Орлы"
    resp = await client.post(f"{API}/manager/loans/answer", headers=h2, json={"alumnus_id": young_id, "accept": True})
    assert resp.status_code == 200, resp.text
    assert [x["id"] for x in resp.json()["in"]] == [young_id] and resp.json()["offers"] == []
    al = await db_session.get(ManagerAlumnus, young_id, populate_existing=True)
    assert al.club_id == borrower_id
    lender, borrower = await _club_row(db_session, lender_id), await _club_row(db_session, borrower_id)
    assert loans.out_count(lender, source="scout") == 1 and loans.is_loaned(borrower, young_id)
    # The lender's scout place is still taken; the borrower can't sell or release him.
    key = manager_service.season_key(datetime.now(timezone.utc))
    assert await manager_scout._slots_used(db_session, lender, key) == 2
    assert (await client.post(f"{API}/manager/filial/alumni/{young_id}/release", headers=h2)).status_code in (404, 409)

    # The next season start brings him home, a little better.
    clubs = {lender.id: lender, borrower.id: borrower}
    await loans.return_due(db_session, clubs, manager_service.season_key(datetime.now(timezone.utc) + timedelta(days=7)), config)
    await db_session.commit()
    al = await db_session.get(ManagerAlumnus, young_id, populate_existing=True)
    assert al.club_id == lender_id and al.peak == 70 + FC["loan_peak_bonus"]
    lender, borrower = await _club_row(db_session, lender_id), await _club_row(db_session, borrower_id)
    assert loans.out_count(lender) == 0 and not loans.is_loaned(borrower, young_id)


async def test_a_declined_offer_changes_nothing(client, db_session, bot_token):
    h1, h2, lender_id, borrower_id, young_id, _old = await _pair(client, db_session, bot_token)
    await client.post(f"{API}/manager/loans/offer", headers=h1, json={"alumnus_id": young_id, "club_id": borrower_id})
    resp = await client.post(f"{API}/manager/loans/answer", headers=h2, json={"alumnus_id": young_id, "accept": False})
    assert resp.status_code == 200 and resp.json()["offers"] == []
    al = await db_session.get(ManagerAlumnus, young_id, populate_existing=True)
    assert al.club_id == lender_id
    assert (await client.post(f"{API}/manager/loans/answer", headers=h2, json={"alumnus_id": young_id, "accept": True})).status_code == 404
    assert isinstance(await db_session.get(ManagerClub, borrower_id), ManagerClub)
