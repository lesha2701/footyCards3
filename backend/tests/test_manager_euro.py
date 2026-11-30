"""«Еврокубок»: the 8 strongest clubs of a season, two seeded groups of four
(a round robin), crosswise semi-finals and the final; prizes once, the
title in the museum, and the «Кубок менеджеров» never sees its row."""
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.models.manager_club import ManagerCup, ManagerLedger
from app.services import manager_euro as euro, manager_finance, manager_service, manager_staff as staff
from app.services.game_config_service import get_config
from tests.test_manager import API, _next_season_start, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup, _squad  # noqa: F401

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


def test_group_table_and_fixtures():
    state = {"groups": [[1, 2, 3, 4], [5, 6, 7, 8]], "rounds": []}
    first = euro._fixtures(state, 0)
    assert len(first) == 4 and all(m["a"] != m["b"] for m in first)
    # Every pair of a group meets exactly once over the three rounds.
    pairs = {frozenset((m["a"], m["b"])) for r in range(3) for m in euro._fixtures(state, r)}
    assert len(pairs) == 12
    state["rounds"] = [[{**m, "hs": 2 if m["a"] in (1, 5) else 0, "as": 0} for m in euro._fixtures(state, r)] for r in range(3)]
    t = euro.table(state, [1, 2, 3, 4])
    assert t[0]["club_id"] == 1 and t[0]["pts"] == 9 and sum(r["p"] for r in t) == 12
    semis = euro._fixtures(state, 3)
    assert semis[0]["a"] == 1 and semis[1]["a"] == 5 and all(m["ko"] for m in semis)


async def test_a_euro_season_is_played_to_the_end(client, db_session, bot_token):
    config = await get_config(db_session)
    await _squad(db_session, config.manager_division_rating[-1])
    heads = [await _setup(client, db_session, bot_token, 897500 + i, name=f"Клуб {i}") for i in range(9)]
    start = _next_season_start(config)
    assert await manager_service.ensure_season(db_session, start)
    key = manager_service.season_key(start)
    row = await db_session.get(ManagerCup, euro.row_key(key))
    assert row is not None and len(row.state["names"]) == 8 and [len(g) for g in row.state["groups"]] == [4, 4]
    # The ordinary cup is its own row and doesn't see the euro one.
    cup = (await client.get(f"{API}/manager/cup", headers=heads[0][1])).json()
    assert cup["cup"] is None or cup["cup"]["season_key"] == key

    assert await euro.resolve(db_session, start + timedelta(hours=500)) == 5
    row = await db_session.get(ManagerCup, euro.row_key(key), populate_existing=True)
    assert row.status == "finished" and row.state["winner"] in {int(k) for k in row.state["names"]}
    champion = await _club_row(db_session, row.state["winner"])
    assert staff.office(champion)["euro_titles"] == 1
    paid = (await db_session.execute(select(func.count()).select_from(ManagerLedger).where(ManagerLedger.kind == "euro"))).scalar_one()
    assert paid == 8  # every participant once: 4 group exits, 2 semis, finalist, winner
    assert await euro.resolve(db_session, start + timedelta(hours=600)) == 0

    uid, headers, club_id = heads[0]
    view = (await client.get(f"{API}/manager/euro", headers=headers)).json()
    assert view["enabled"] and view["euro"]["status"] == "finished" and len(view["euro"]["groups"]) == 2
    assert all(len(g["table"]) == 4 for g in view["euro"]["groups"]) and len(view["euro"]["results"]) == 5
    assert view["history"][0]["winner"] == view["euro"]["winner"]
