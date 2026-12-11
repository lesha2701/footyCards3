from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.models.beach_cup import BeachCup
from app.models.user import User
from app.services import beach_cup_service as svc
from app.services.game_config_service import get_config


async def _user(db, telegram_id=9700) -> User:
    joined = datetime.now(timezone.utc) - timedelta(days=1)
    user = User(telegram_id=telegram_id, username=f"u{telegram_id}", first_name="B", created_at=joined)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _age(db, user):
    """The open match started long enough ago to be over."""
    cup = (await db.execute(BeachCup.__table__.select().where(BeachCup.user_id == user.id))).first()
    row = await db.get(BeachCup, cup.id)
    state = dict(row.state)
    state["pending"] = {**state["pending"], "started": (datetime.now(timezone.utc) - timedelta(seconds=svc.MIN_SECONDS + 5)).isoformat()}
    row.state = state
    await db.commit()


async def _play(db, user, won=True, how="reg"):
    await svc.open_match(db, user)
    await _age(db, user)
    gf, ga = (5, 3) if won else (2, 4)
    if how == "pen":
        gf = ga = 3
    return await svc.finish_match(db, user, gf, ga, how, won)


def test_the_draw_is_the_last_world_cup():
    assert len(svc.TEAMS) == 16
    for g in svc.GROUPS:
        assert len(svc.group_of(g)) == 4
    assert "BRA" in svc.group_of("D") and "BLR" in svc.group_of("A")


@pytest.mark.asyncio
async def test_winning_everything_pays_the_champion_once(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    start_balance = (await db_session.get(User, user.id)).balance
    out = await svc.start(db_session, user, "BRA")
    assert out["cup"]["next"]["stage"] == "G1" and not out["can_start"]
    stages = []
    for _ in range(6):
        out = await _play(db_session, user, won=True)
        stages.append(out["cup"]["stage"])
    cup = out["cup"]
    assert cup["status"] == "done" and cup["place"] == 1 and cup["champion"] == "BRA"
    assert cup["reward_coins"] == config.beach_cup_prize_first
    assert out["new_balance"] == start_balance + config.beach_cup_prize_first
    # Every group match of the tournament was played, every tie drawn.
    assert len([r for r in cup["results"] if r["stage"].startswith("G")]) == 24
    assert len(cup["ties"]["QF"]) == 4 and len(cup["ties"]["SF"]) == 2 and len(cup["ties"]["F"]) == 1
    with pytest.raises(NotFoundError):
        await svc.open_match(db_session, user)


@pytest.mark.asyncio
async def test_once_a_week(db_session):
    user = await _user(db_session)
    await svc.start(db_session, user, "ESP")
    with pytest.raises(ConflictError):
        await svc.start(db_session, user, "ITA")


@pytest.mark.asyncio
async def test_losing_the_final_pays_second_and_out_in_the_group_pays_the_rest(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    await svc.start(db_session, user, "POR")
    for _ in range(5):
        out = await _play(db_session, user, won=True)
    out = await _play(db_session, user, won=False)
    assert out["cup"]["place"] == 2 and out["cup"]["reward_coins"] == config.beach_cup_prize_second
    assert out["cup"]["champion"] != "POR"

    other = await _user(db_session, 9701)
    await svc.start(db_session, other, "SEY")
    for _ in range(3):
        out = await _play(db_session, other, won=False)
    cup = out["cup"]
    assert cup["status"] == "done" and cup["place"] == 9 and cup["reward_coins"] == config.beach_cup_prize_other
    # The rest of the cup is played out: a champion shows.
    assert cup["champion"] in {t[0] for t in svc.TEAMS}


@pytest.mark.asyncio
async def test_a_match_cant_be_over_too_soon_nor_with_an_impossible_score(db_session):
    user = await _user(db_session)
    await svc.start(db_session, user, "JPN")
    await svc.open_match(db_session, user)
    with pytest.raises(ConflictError):
        await svc.finish_match(db_session, user, 3, 1, "reg", True)
    await _age(db_session, user)
    for bad in ((3, 3, "reg", True), (3, 1, "reg", False), (2, 1, "pen", True), (2, 1, "golden", True)):
        with pytest.raises(ConflictError):
            await svc.finish_match(db_session, user, *bad)
    out = await svc.finish_match(db_session, user, 4, 4, "pen", True)
    row = next(r for r in svc.table({"results": out["cup"]["results"]}, "A") if r["code"] == "JPN")
    assert row["pts"] == 1 and row["w"] == 1


@pytest.mark.asyncio
async def test_a_match_walked_out_of_is_lost(db_session):
    user = await _user(db_session)
    await svc.start(db_session, user, "UKR")
    first = await svc.open_match(db_session, user)
    # Opened again at once: the same match (a retried request).
    assert (await svc.open_match(db_session, user))["opp"] == first["opp"]
    await _age(db_session, user)
    second = await svc.open_match(db_session, user)
    assert second["stage"] == "G2"
    out = await svc.view(db_session, user)
    lost = [r for r in out["cup"]["results"] if r.get("mine")]
    assert len(lost) == 1 and lost[0]["w"] == first["opp"] and lost[0]["gb"] == 3


@pytest.mark.asyncio
async def test_no_prize_for_a_blocked_player(db_session):
    user = await _user(db_session)
    row = await db_session.get(User, user.id)
    row.game_rewards_blocked = True
    await db_session.commit()
    await svc.start(db_session, user, "OMA")
    for _ in range(3):
        out = await _play(db_session, user, won=False)
    assert out["cup"]["reward_coins"] == 0 and out["cup"]["place"] == 9


@pytest.mark.asyncio
async def test_the_cup_waits_between_matches_till_the_end_of_its_week(db_session):
    user = await _user(db_session, 9707)
    config = await get_config(db_session)
    await svc.start(db_session, user, "RUS")
    await _play(db_session, user, won=True)
    # Away for a while between matches: the cup is just where it was.
    out = await svc.view(db_session, user)
    assert out["cup"]["status"] == "active" and out["cup"]["next"]["stage"] == "G2"
    # The week is over: the matches left are lost 0:3, the place reached paid, a new cup can start.
    row = await db_session.get(BeachCup, out["cup"]["id"])
    row.week = "2000-W01"
    await db_session.commit()
    balance = (await db_session.get(User, user.id)).balance
    out = await svc.view(db_session, user)
    assert out["can_start"]
    old = await db_session.get(BeachCup, row.id)
    assert old.status == "done" and old.place >= 3
    assert old.reward_coins == config.beach_cup_prize_other
    assert (await db_session.get(User, user.id)).balance == balance + config.beach_cup_prize_other
    out = await svc.start(db_session, user, "UKR")
    assert out["cup"]["team"] == "UKR"
