"""«Музей клуба»: an alumnus who ends his career at the club after enough
seasons there is a legend — the museum, a word once, +% to home tickets."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.models.manager_filial import ManagerAlumniTrade, ManagerAlumnus
from app.models.notification import Notification
from app.services import manager_dressing as dressing, manager_finance, manager_museum as museum
from app.services.game_config_service import get_config
from tests.test_manager import API, _no_season_at_the_real_clock, _reset_rate_limits  # noqa: F401
from tests.test_manager_finance import _club_row, _setup

pytestmark = pytest.mark.usefixtures("trade_guards_off")
FC = manager_finance.DEFAULTS


def _al(club_id: int, joined: str, ended: datetime, name: str) -> ManagerAlumnus:
    return ManagerAlumnus(club_id=club_id, name=name, country="Бразилия", position="ST", potential=4, peak=80, peak_age=26,
                          decline_age=30, retire_age=34, start_age=17, joined_key=joined, status="retired", goals=40,
                          source="scout", ended_at=ended)


async def test_legends_fill_the_museum_and_the_stands(client, db_session, bot_token):
    config = await get_config(db_session)
    uid, headers, club_id = await _setup(client, db_session, bot_token, 897301)
    _, _, other_id = await _setup(client, db_session, bot_token, 897302, name="Другие")
    ended = datetime(2026, 11, 2, tzinfo=timezone.utc)  # 2026-W45
    legend = _al(club_id, "2026-W30", ended, "Легенда")  # 15 seasons at the club
    short = _al(club_id, "2026-W43", ended, "Мимолётный")  # 2 seasons
    bought = _al(club_id, "2026-W20", ended, "Купленный")  # signed long ago elsewhere…
    db_session.add_all([legend, short, bought])
    await db_session.flush()
    # …bought by this club 2 seasons before the end: not a legend here.
    db_session.add(ManagerAlumniTrade(alumnus_id=bought.id, seller_club_id=other_id, buyer_club_id=club_id, price=1,
                                      season_key="2026-W43"))
    await db_session.commit()
    club = await _club_row(db_session, club_id)
    found = await museum.legends(db_session, club, config)
    assert [x["name"] for x in found] == ["Легенда"] and found[0]["seasons"] == 15
    out = await dressing.season_start(db_session, club, [], "2026-W46", config)
    assert out["legend_pct"] == FC["legend_ticket_pct"]
    await museum.season_start(db_session, club, config)  # announced once
    await db_session.commit()
    notes = (await db_session.execute(select(Notification).where(Notification.user_id == uid))).scalars().all()
    assert sum("новая легенда" in n.title for n in notes) == 1
    assert dressing.ticket_pct({"dressing": out}, config) == 100 + FC["legend_ticket_pct"]
    view = (await client.get(f"{API}/manager/museum", headers=headers)).json()
    assert view["legends"][0]["name"] == "Легенда" and view["legend_pct"] == FC["legend_ticket_pct"]
