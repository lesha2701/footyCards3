"""«Карьера игрока»: key moments in the player's cup ties (Лига чемпионов /
сборная) — the tie waits for his decisions, the other ties are final at
once; a tie still level goes to his own penalty kick; the coach plays what
is left at the deadline; 0 moments keeps the old whole-match simulation."""
import copy
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.orm.attributes import flag_modified

import app.core.rate_limit as rate_limit_module
from app.models.player_career import PlayerCareerCup
from app.services import player_career_clubs, player_career_cups, player_career_service
from app.services.game_config_service import get_config
from tests.factories import get_user_by_telegram_id
from tests.test_player_career import _barcelona, _view
from tests.test_player_career_v3 import _player, _Rng

API = "/api/v1"


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit_module._hits.clear()
    yield


async def _cl(client, db_session, bot_token, tg_id, position="ST"):
    await _barcelona(db_session)
    user_id, headers = await _player(client, db_session, bot_token, tg_id, position)
    await _view(client, headers)  # builds the club list
    config = await get_config(db_session)
    clubs = await player_career_clubs.club_catalog(db_session, config)
    mine = next(c for c in clubs if c["level"] == 1)
    cup = await player_career_cups.create_cl(db_session, user_id, 999, mine, config, datetime.now(timezone.utc))
    await db_session.commit()
    return user_id, headers, cup.id


async def _first_round(db_session, cup_id):
    cup = await db_session.get(PlayerCareerCup, cup_id)
    first = datetime.fromisoformat(cup.state["schedule"][0])
    assert await player_career_cups.resolve_cup(db_session, cup_id, now=first + timedelta(minutes=1)) == 1
    db_session.expire_all()
    return await db_session.get(PlayerCareerCup, cup_id)


async def _level_the_tie(db_session, cup):
    """Sets the simulated score of the player's tie to 1:1."""
    state = copy.deepcopy(cup.state)
    state["pending"]["base"]["own"] = state["pending"]["base"]["opp"] = 1
    cup.state = state
    flag_modified(cup, "state")
    await db_session.commit()


async def test_cup_tie_waits_for_moments_then_the_kick_decides(client, db_session, bot_token):
    user_id, headers, cup_id = await _cl(client, db_session, bot_token, 881001)
    cup = await _first_round(db_session, cup_id)
    config = await get_config(db_session)
    pending = cup.state["pending"]
    assert len(pending["moments"]) == config.player_career_cup_moments
    assert all(m["kind"] == "attack" for m in pending["moments"])  # a forward attacks
    assert cup.rounds_played == 0
    results = cup.state["results"][0]
    mine = next(e for e in results if 0 in (e["home"], e["away"]))
    assert mine["winner"] is None and all(e["winner"] is not None for e in results if e is not mine)

    view = await _view(client, headers)
    shown = next(c for c in view["cups"] if c["kind"] == "cl")
    assert shown["pending"]["label"] == "1/4 финала" and shown["next_round_at"] is None
    assert shown["pending"]["moments"][0]["options"][0]["chance_hit"] > shown["pending"]["moments"][0]["options"][0]["chance"]
    my_row = next(m for m in shown["rounds"][0]["matches"] if m["home_mine"] or m["away_mine"])
    assert my_row["winner_mine"] is None

    await _level_the_tie(db_session, cup)
    user = await get_user_by_telegram_id(db_session, 881001)
    for m in pending["moments"]:  # every attack misses — still 1:1
        result = (await player_career_service.play_cup_moment(db_session, user, cup_id, m["i"], "shot", False, rng=_Rng(0.99)))["moment_result"]
    assert result["shootout"] is True
    db_session.expire_all()
    cup = await db_session.get(PlayerCareerCup, cup_id)
    kick = cup.state["pending"]["moments"][-1]
    assert kick["kind"] == "penalty" and kick["status"] == "open"
    url = f"{API}/player-career/cups/{cup_id}/moments/0"
    assert (await client.post(url, headers=headers, json={"option": "shot"})).status_code == 409  # already played

    user = await get_user_by_telegram_id(db_session, 881001)
    view = await player_career_service.play_cup_moment(db_session, user, cup_id, kick["i"], "corner", True, rng=_Rng(0.0))
    assert view["moment_result"]["tie_won"] is True and view["moment_result"]["score"] == "1:1"
    db_session.expire_all()
    cup = await db_session.get(PlayerCareerCup, cup_id)
    me = cup.state["my_rounds"]["0"]
    assert me["won"] and me["pens"] and me["own"] == me["opp"] == 1 and "pending" not in cup.state
    assert cup.rounds_played == 1 and len(cup.state["pairs"]) == 2 and 0 in sum(cup.state["pairs"][1], [])
    # Another user can't play this cup's moments.
    _, other = await _player(client, db_session, bot_token, 881002)
    assert (await client.post(url, headers=other, json={"option": "shot"})).status_code == 404


async def test_moments_decide_the_tie_and_win_it(client, db_session, bot_token):
    user_id, headers, cup_id = await _cl(client, db_session, bot_token, 881003)
    cup = await _first_round(db_session, cup_id)
    await _level_the_tie(db_session, cup)
    user = await get_user_by_telegram_id(db_session, 881003)
    played = [m["i"] for m in cup.state["pending"]["moments"]]
    for i in played:  # every attack scores
        view = await player_career_service.play_cup_moment(db_session, user, cup_id, i, "shot", True, rng=_Rng(0.0))
    n = len(played)
    assert view["moment_result"]["tie_won"] is True and view["moment_result"]["score"] == f"{1 + n}:1"
    db_session.expire_all()
    me = (await db_session.get(PlayerCareerCup, cup_id)).state["my_rounds"]["0"]
    assert me["goals"] >= n and not me["pens"] and me["rating"] is not None


async def test_the_coach_plays_overdue_moments_and_the_kick(client, db_session, bot_token):
    user_id, headers, cup_id = await _cl(client, db_session, bot_token, 881004, position="GK")
    cup = await _first_round(db_session, cup_id)
    assert all(m["kind"] == "save" for m in cup.state["pending"]["moments"])
    await _level_the_tie(db_session, cup)
    deadline = datetime.fromisoformat(cup.state["pending"]["deadline"])
    # Before the deadline nothing moves.
    await player_career_cups.resolve_cup(db_session, cup_id, now=deadline - timedelta(minutes=1))
    db_session.expire_all()
    assert (await db_session.get(PlayerCareerCup, cup_id)).state.get("pending")
    await player_career_cups.resolve_cup(db_session, cup_id, now=deadline + timedelta(minutes=1))
    db_session.expire_all()
    cup = await db_session.get(PlayerCareerCup, cup_id)
    me = cup.state["my_rounds"]["0"]
    assert "pending" not in cup.state and all(m["auto"] for m in me["moments"])
    if me["own"] == me["opp"]:  # still level: the coach took the keeper's kick too
        assert me["moments"][-1]["kind"] == "penalty_save" and me["pens"]


async def test_zero_cup_moments_keeps_the_whole_match_simulation(client, db_session, bot_token):
    config = await get_config(db_session)
    config.player_career_cup_moments = 0
    await db_session.commit()
    _, _, cup_id = await _cl(client, db_session, bot_token, 881005)
    cup = await _first_round(db_session, cup_id)
    assert "pending" not in cup.state and cup.rounds_played == 1 and cup.state["my_rounds"]["0"]["played"]
