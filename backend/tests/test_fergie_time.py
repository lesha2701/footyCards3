from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import GameSessionStatus, GameType, TaskCategory, TaskConditionType
from app.models.game import GameSession
from app.models.game_config import NEWBIE_DEFAULT_TASKS
from app.models.task import TaskDefinition
from app.models.user import User
from app.schemas.game import FergieFinishIn
from app.services import fergie_service, newbie_service, shop_product_service, task_service
from app.services.game_config_service import get_config


async def _user(db, telegram_id=9100) -> User:
    joined = datetime.now(timezone.utc) - timedelta(days=1)
    user = User(telegram_id=telegram_id, username=f"u{telegram_id}", first_name="F", created_at=joined)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _played_out(db, user) -> int:
    out = await fergie_service.start(db, user)
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db.commit()
    await fergie_service.finish(db, user, out.session_id)
    return out.session_id


async def _task(db, metric: str, target: int, code: str = "t", period: str = "daily") -> TaskDefinition:
    definition = TaskDefinition(
        code=code, name=code, category=TaskCategory.regular, condition_type=TaskConditionType.metric_counter,
        metric=metric, target_value=target, reward_coins=10, period=period,
    )
    db.add(definition)
    await db.commit()
    return definition


@pytest.mark.asyncio
async def test_a_match_cant_be_over_before_it_could_be(db_session):
    user = await _user(db_session)
    out = await fergie_service.start(db_session, user)
    with pytest.raises(ConflictError):
        await fergie_service.finish(db_session, user, out.session_id)
    assert await newbie_service.games_played(db_session, user, "game:fergie_time") == 0


@pytest.mark.asyncio
async def test_finishing_is_retryable_and_counts_once(db_session):
    user = await _user(db_session)
    session_id = await _played_out(db_session, user)
    balance = (await db_session.get(User, user.id)).balance
    again = await fergie_service.finish(db_session, user, session_id)
    assert again.reward_coins == (await get_config(db_session)).fergie_match_coins
    assert again.new_balance == balance  # paid once
    assert await newbie_service.games_played(db_session, user, "game:fergie_time") == 1


@pytest.mark.asyncio
async def test_a_match_pays_the_flat_fee_up_to_the_daily_cap(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_match_coins, config.fergie_daily_limit, config.fergie_hourly_limit = 150, 2, 10
    await db_session.commit()
    start = (await db_session.get(User, user.id)).balance

    async def play():
        out = await fergie_service.start(db_session, user)
        session = await db_session.get(GameSession, out.session_id)
        session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
        await db_session.commit()
        return await fergie_service.finish(db_session, user, out.session_id)

    assert (await play()).reward_coins == 150
    second = await play()
    assert second.new_balance == start + 300
    third = await play()
    assert third.reward_coins == 0 and third.daily_cap_reached and third.new_balance == start + 300
    # Past the cap it still counts as played, for tasks.
    assert await newbie_service.games_played(db_session, user, "game:fergie_time") == 3


@pytest.mark.asyncio
async def test_a_blocked_player_gets_nothing(db_session):
    user = await _user(db_session)
    user.game_rewards_blocked = True
    await db_session.commit()
    out = await fergie_service.start(db_session, user)
    session = await db_session.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db_session.commit()
    assert (await fergie_service.finish(db_session, user, out.session_id)).reward_coins == 0


@pytest.mark.asyncio
async def test_the_hourly_cap_stops_a_start(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_hourly_limit = 1
    await db_session.commit()
    await fergie_service.start(db_session, user)
    with pytest.raises(ConflictError):
        await fergie_service.start(db_session, user)


@pytest.mark.asyncio
async def test_a_match_walked_out_of_doesnt_count(db_session):
    user = await _user(db_session)
    first = await fergie_service.start(db_session, user)
    await fergie_service.start(db_session, user)
    session = await db_session.get(GameSession, first.session_id)
    assert session.status == GameSessionStatus.expired
    with pytest.raises(ConflictError):
        await fergie_service.finish(db_session, user, first.session_id)


@pytest.mark.asyncio
async def test_someone_elses_match_is_not_found(db_session):
    user, other = await _user(db_session), await _user(db_session, 9101)
    out = await fergie_service.start(db_session, user)
    with pytest.raises(NotFoundError):
        await fergie_service.finish(db_session, other, out.session_id)


@pytest.mark.asyncio
async def test_a_played_task_counts_games_from_its_assignment(db_session):
    user = await _user(db_session)
    await _played_out(db_session, user)  # before the task: doesn't count
    await _task(db_session, "played:game:fergie_time", 2)
    config = await get_config(db_session)
    config.task_daily_slots, config.task_weekly_slots = 1, 0
    config.fergie_hourly_limit = 10
    await db_session.commit()

    def only(listing):
        return listing.regular[0]

    assert only(await task_service.list_my_tasks(db_session, user)).progress == 0
    await _played_out(db_session, user)
    assert only(await task_service.list_my_tasks(db_session, user)).progress == 1
    await _played_out(db_session, user)
    assert only(await task_service.list_my_tasks(db_session, user)).is_completed


@pytest.mark.asyncio
async def test_a_switched_off_mode_gets_no_task(db_session):
    definition = await _task(db_session, "played:blackjack", 1)
    config = await get_config(db_session)
    config.blackjack_enabled = False
    await db_session.commit()
    assert await task_service._pick(db_session, "daily", set(), config) is None
    config.blackjack_enabled = True
    picked = await task_service._pick(db_session, "daily", set(), config)
    assert picked is not None and picked.id == definition.id


def test_the_debut_path_tries_the_new_modes():
    modes = newbie_service.known_modes()
    assert all(t["mode"] in modes for t in NEWBIE_DEFAULT_TASKS)
    assert {"game:fergie_time", "game:otvetka", "game:one_on_one"} <= {t["mode"] for t in NEWBIE_DEFAULT_TASKS}
    assert GameType.fergie_time.value == "fergie_time"


async def _back_dated(db, user):
    out = await fergie_service.start(db, user)
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db.commit()
    return out


@pytest.mark.asyncio
async def test_its_own_hourly_cap_is_two_by_default(db_session):
    user = await _user(db_session)
    assert (await get_config(db_session)).fergie_hourly_limit == 2
    st = await fergie_service.status(db_session, user)
    assert (st.daily_left, st.hourly_left, st.bonus_matches, st.extra_stars) == (5, 2, 0, 1)
    await fergie_service.start(db_session, user)
    await fergie_service.start(db_session, user)
    with pytest.raises(ConflictError):
        await fergie_service.start(db_session, user)
    assert (await fergie_service.status(db_session, user)).hourly_left == 0


@pytest.mark.asyncio
async def test_a_bought_match_plays_past_the_hour_and_pays(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_hourly_limit, config.fergie_match_coins = 1, 200
    await db_session.commit()
    first = await _back_dated(db_session, user)
    await fergie_service.finish(db_session, user, first.session_id)
    with pytest.raises(ConflictError):
        await fergie_service.start(db_session, user)
    # One bought, then played at once: it pays, and doesn't take a daily one.
    assert (await fergie_service.deliver_extra_stars(db_session, user))["bonus_matches"] == 1
    await db_session.commit()
    second = await _back_dated(db_session, user)
    assert second.bonus
    done = await fergie_service.finish(db_session, user, second.session_id)
    assert done.reward_coins == 200 and done.bonus_matches == 0
    assert (await db_session.get(User, user.id)).fergie_rewarded_attempts_today == 1


@pytest.mark.asyncio
async def test_a_bought_match_pays_past_the_day(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_daily_limit, config.fergie_hourly_limit = 1, 10
    await db_session.commit()
    first = await _back_dated(db_session, user)
    await fergie_service.finish(db_session, user, first.session_id)
    second = await _back_dated(db_session, user)
    assert (await fergie_service.finish(db_session, user, second.session_id)).reward_coins == 0
    await fergie_service.deliver_extra_stars(db_session, user)
    await fergie_service.deliver_extra_stars(db_session, user)
    await db_session.commit()
    third = await _back_dated(db_session, user)
    done = await fergie_service.finish(db_session, user, third.session_id)
    assert done.reward_coins == config.fergie_match_coins and not done.daily_cap_reached and done.bonus_matches == 1


@pytest.mark.asyncio
async def test_a_bought_match_walked_out_of_goes_back(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_hourly_limit = 0
    await db_session.commit()
    await fergie_service.deliver_extra_stars(db_session, user)
    await db_session.commit()
    first = await fergie_service.start(db_session, user)
    assert first.bonus
    assert (await db_session.get(User, user.id)).fergie_bonus_matches == 0
    # Walked out of: the next kick-off gets it back and plays it, not a second one.
    await fergie_service.deliver_extra_stars(db_session, user)
    await db_session.commit()
    second = await fergie_service.start(db_session, user)
    assert second.bonus
    assert (await db_session.get(GameSession, first.session_id)).status == GameSessionStatus.expired
    assert (await db_session.get(User, user.id)).fergie_bonus_matches == 1


@pytest.mark.asyncio
async def test_the_stars_product_has_no_cap_and_checks_the_price(db_session):
    user = await _user(db_session)
    product, stars, _, description = await fergie_service.extra_stars_order(db_session, user)
    assert (product, stars) == ("pigball_match:1", 1) and "монет" in description
    for _ in range(30):
        assert await fergie_service.validate_extra_stars(db_session, 1) == (True, "")
    assert (await fergie_service.validate_extra_stars(db_session, 2))[0] is False
    assert shop_product_service.LABELS["pigball_match"] == "Хрюкбол: ещё матч"


@pytest.mark.asyncio
async def test_the_snow_arena_is_sold_once_for_stars(db_session):
    user = await _user(db_session)
    status = await fergie_service.status(db_session, user)
    assert status.arena_stars == {"snow": 49} and status.arenas == []
    product, stars, _, description = await fergie_service.arena_order(db_session, user, "snow")
    assert (product, stars) == ("pigball_arena:snow", 49) and "на награды не влияет" in description
    assert await fergie_service.validate_arena_stars(db_session, "snow", 49) == (True, "")
    assert (await fergie_service.validate_arena_stars(db_session, "snow", 1))[0] is False
    assert (await fergie_service.validate_arena_stars(db_session, "moon", 49))[0] is False
    with pytest.raises(NotFoundError):
        await fergie_service.arena_order(db_session, user, "beach")
    # Paid: his for good; a second delivery (a retried payment) changes nothing.
    assert (await fergie_service.deliver_arena_stars(db_session, user, "snow"))["arenas"] == ["snow"]
    await db_session.commit()
    assert (await fergie_service.deliver_arena_stars(db_session, user, "snow"))["arenas"] == ["snow"]
    await db_session.commit()
    assert (await db_session.get(User, user.id)).fergie_arenas == "snow"
    assert (await fergie_service.status(db_session, user)).arenas == ["snow"]
    with pytest.raises(ConflictError):
        await fergie_service.arena_order(db_session, user, "snow")
    assert shop_product_service.LABELS["pigball_arena"] == "Хрюкбол: арена"


@pytest.mark.asyncio
async def test_a_price_of_zero_takes_the_snow_arena_off_sale(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_snow_arena_stars = 0
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).arena_stars == {}
    with pytest.raises(NotFoundError):
        await fergie_service.arena_order(db_session, user, "snow")
    assert (await fergie_service.validate_arena_stars(db_session, "snow", 49))[0] is False


@pytest.mark.asyncio
async def test_kicks_are_sold_for_a_star_and_a_match_takes_some(db_session):
    user = await _user(db_session)
    product, stars, _, description = await fergie_service.kick_order(db_session, user)
    assert (product, stars) == ("pigball_kick:1", 1) and "удар с ноги" in description
    assert await fergie_service.validate_kick_stars(db_session, 1) == (True, "")
    assert (await fergie_service.validate_kick_stars(db_session, 2))[0] is False
    assert shop_product_service.LABELS["pigball_kick"] == "Хрюкбол: удар с ноги"
    for _ in range(3):
        await fergie_service.deliver_kick_stars(db_session, user)
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).kicks == 3
    # The match takes two (fergie_kicks_per_match), uses one: one comes back.
    out = await fergie_service.start(db_session, user)
    assert out.kicks == 2
    assert (await db_session.get(User, user.id)).fergie_kicks == 1
    session = await db_session.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db_session.commit()
    done = await fergie_service.finish(db_session, user, out.session_id, FergieFinishIn(kicks_used=1))
    assert done.kicks == 2
    # A retried finish gives nothing back twice.
    again = await fergie_service.finish(db_session, user, out.session_id, FergieFinishIn(kicks_used=0))
    assert again.kicks == 2
    # More "used" than taken: nothing goes negative.
    out = await fergie_service.start(db_session, user)
    session = await db_session.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db_session.commit()
    assert (await fergie_service.finish(db_session, user, out.session_id, FergieFinishIn(kicks_used=9))).kicks == 0


@pytest.mark.asyncio
async def test_kicks_of_a_match_walked_out_of_go_back(db_session):
    user = await _user(db_session)
    await fergie_service.deliver_kick_stars(db_session, user)
    await db_session.commit()
    first = await fergie_service.start(db_session, user)
    assert first.kicks == 1 and (await db_session.get(User, user.id)).fergie_kicks == 0
    second = await fergie_service.start(db_session, user)
    assert second.kicks == 1


@pytest.mark.asyncio
async def test_a_price_of_zero_takes_kicks_off_sale(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_kick_stars = 0
    await db_session.commit()
    with pytest.raises(ConflictError):
        await fergie_service.kick_order(db_session, user)
    assert (await fergie_service.validate_kick_stars(db_session, 1))[0] is False


@pytest.mark.asyncio
async def test_paid_players_are_sold_once_for_stars(db_session):
    user = await _user(db_session)
    status = await fergie_service.status(db_session, user)
    assert status.breed_stars == {"wolves": 9, "girls": 99, "penaldo": 199, "blondes": 49, "paras": 99, "bears": 149, "ninjas": 149, "hippos": 149} and status.breeds == []
    product, stars, title, description = await fergie_service.breed_order(db_session, user, "girls")
    assert (product, stars) == ("pigball_breed:girls", 99) and "Лючия" in title and "На награды не влияет" in description
    assert (await fergie_service.breed_order(db_session, user, "penaldo"))[:2] == ("pigball_breed:penaldo", 199)
    assert await fergie_service.validate_breed_stars(db_session, "wolves", 9) == (True, "")
    assert (await fergie_service.validate_breed_stars(db_session, "wolves", 1))[0] is False
    assert (await fergie_service.validate_breed_stars(db_session, "pigs", 9))[0] is False
    with pytest.raises(NotFoundError):
        await fergie_service.breed_order(db_session, user, "pigs")
    # Paid: his for good; a second delivery (a retried payment) changes nothing.
    assert (await fergie_service.deliver_breed_stars(db_session, user, "wolves"))["breeds"] == ["wolves"]
    await db_session.commit()
    assert (await fergie_service.deliver_breed_stars(db_session, user, "wolves"))["breeds"] == ["wolves"]
    assert (await fergie_service.deliver_breed_stars(db_session, user, "girls"))["breeds"] == ["wolves", "girls"]
    await db_session.commit()
    assert (await db_session.get(User, user.id)).fergie_breeds == "wolves,girls"
    assert (await fergie_service.status(db_session, user)).breeds == ["wolves", "girls"]
    with pytest.raises(ConflictError):
        await fergie_service.breed_order(db_session, user, "wolves")
    assert shop_product_service.LABELS["pigball_breed"] == "Хрюкбол: игрок"


@pytest.mark.asyncio
async def test_a_price_of_zero_takes_a_player_off_sale(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_penaldo_stars = 0
    await db_session.commit()
    assert "penaldo" not in (await fergie_service.status(db_session, user)).breed_stars
    with pytest.raises(NotFoundError):
        await fergie_service.breed_order(db_session, user, "penaldo")
    assert (await fergie_service.validate_breed_stars(db_session, "penaldo", 199))[0] is False


async def _finish(db, user, body: FergieFinishIn, **start):
    from app.schemas.game import FergieStartIn

    out = await fergie_service.start(db, user, FergieStartIn(**start))
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=fergie_service.MIN_SECONDS + 1)
    await db.commit()
    return out, await fergie_service.finish(db, user, out.session_id, body)


@pytest.mark.asyncio
async def test_super_goals_are_counted_by_player_capped_a_match_and_tasks_pay_each_tier_once(db_session):
    from app.services import fergie_progress as prog

    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_task_coins, config.fergie_hourly_limit, config.fergie_daily_limit = 50, 50, 50
    await db_session.commit()
    # Engine code 8 = the paratroopers; 99 a match is not believed.
    await _finish(db_session, user, FergieFinishIn(supers={"8": 2, "0": 1}, feats={"bicycle": 1, "rainbow": 99}))
    status = await fergie_service.status(db_session, user)
    assert status.goals == {"paras": 2, "pigs": 1}
    assert status.feats == {"bicycle": 1, "rainbow": prog.MAX_FEAT}
    await _finish(db_session, user, FergieFinishIn(supers={"8": 50}))
    assert (await fergie_service.status(db_session, user)).goals["paras"] == 2 + prog.MAX_SUPERS
    paras = next(t for t in (await fergie_service.status(db_session, user)).tasks if t["breed"] == "paras")
    assert paras["claimable"] and paras["reward"] == 50 and paras["super"] == "Десант"
    balance = (await db_session.get(User, user.id)).balance
    out = await fergie_service.claim_task(db_session, user, "paras")
    assert out.reward_coins == 50 and out.new_balance == balance + 50
    # The next tier (10 goals) isn't reached yet.
    with pytest.raises(ConflictError):
        await fergie_service.claim_task(db_session, user, "paras")
    with pytest.raises(NotFoundError):
        await fergie_service.claim_task(db_session, user, "dragons")


@pytest.mark.asyncio
async def test_the_league_moves_on_by_wins_and_its_cup_pays_once_a_week(db_session):
    from app.services import fergie_progress as prog

    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_cup_coins, config.fergie_hourly_limit, config.fergie_daily_limit = 300, 50, 50
    await db_session.commit()
    start, out = await _finish(db_session, user, FergieFinishIn(won=False), league=True)
    assert start.league_stage == 0 and out.league_stage == 0 and not out.cup
    # A match not started as a league one doesn't move it.
    _, out = await _finish(db_session, user, FergieFinishIn(won=True))
    assert out.league_stage is None
    for stage in range(1, prog.LEAGUE_SIZE):
        _, out = await _finish(db_session, user, FergieFinishIn(won=True), league=True)
        assert out.league_stage == stage
    balance = (await db_session.get(User, user.id)).balance
    _, out = await _finish(db_session, user, FergieFinishIn(won=True), league=True)
    assert out.cup and out.cup_coins == 300 and out.league_stage == 0
    assert out.new_balance == balance + 300 + out.reward_coins
    league = (await fergie_service.status(db_session, user)).league
    assert league["cups"] == 1 and league["cup_paid_this_week"]
    # A second cup the same week: counted, not paid.
    for _ in range(prog.LEAGUE_SIZE):
        _, out = await _finish(db_session, user, FergieFinishIn(won=True), league=True)
    assert out.cup and out.cup_coins == 0
    assert (await fergie_service.status(db_session, user)).league["cups"] == 2


@pytest.mark.asyncio
async def test_a_paid_player_plays_free_once_a_day(db_session):
    user = await _user(db_session)
    status = await fergie_service.status(db_session, user)
    assert status.trial_breed in status.breed_stars and status.trial_left
    out, _ = await _finish(db_session, user, FergieFinishIn(), trial=status.trial_breed)
    assert out.trial == status.trial_breed
    assert not (await fergie_service.status(db_session, user)).trial_left
    from app.schemas.game import FergieStartIn
    with pytest.raises(ConflictError):
        await fergie_service.start(db_session, user, FergieStartIn(trial=status.trial_breed))
    # Owning them all: no trial.
    await fergie_service.deliver_breed_stars(db_session, user, "gang")
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).trial_breed is None


@pytest.mark.asyncio
async def test_the_whole_gang_is_every_player_not_owned_at_a_discount(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_gang_pct = 70
    config.fergie_gang_stars = 0
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).gang_stars == (902 * 70 + 99) // 100
    await fergie_service.deliver_breed_stars(db_session, user, "penaldo")
    await db_session.commit()
    product, stars, title, _ = await fergie_service.breed_order(db_session, user, "gang")
    assert product == "pigball_breed:gang" and stars == (703 * 70 + 99) // 100 and "Вся банда" in title
    assert await fergie_service.validate_breed_stars(db_session, "gang", stars, user.id) == (True, "")
    out = await fergie_service.deliver_breed_stars(db_session, user, "gang")
    await db_session.commit()
    assert sorted(out["breeds"]) == sorted(fergie_service.BREED_NAMES)
    status = await fergie_service.status(db_session, user)
    assert status.gang_stars == 0
    with pytest.raises(ConflictError):
        await fergie_service.breed_order(db_session, user, "gang")


@pytest.mark.asyncio
async def test_new_year_hats_are_sold_only_while_the_winter_event_runs(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    now = datetime.now(timezone.utc)
    config.fergie_xmas_stars, config.winter_enabled = 49, True
    config.winter_starts_at, config.winter_ends_at = now + timedelta(days=1), now + timedelta(days=10)
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).skin_stars == {}
    with pytest.raises(NotFoundError):
        await fergie_service.skin_order(db_session, user, "xmas")
    assert (await fergie_service.validate_skin_stars(db_session, "xmas", 49))[0] is False
    config.winter_starts_at = now - timedelta(days=1)
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).skin_stars == {"xmas": 49}
    assert (await fergie_service.skin_order(db_session, user, "xmas"))[:2] == ("pigball_skin:xmas", 49)
    assert await fergie_service.validate_skin_stars(db_session, "xmas", 49) == (True, "")
    await fergie_service.deliver_skin_stars(db_session, user, "xmas")
    await fergie_service.deliver_skin_stars(db_session, user, "xmas")
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).skins == ["xmas"]
    with pytest.raises(ConflictError):
        await fergie_service.skin_order(db_session, user, "xmas")
    assert shop_product_service.LABELS["pigball_skin"] == "Хрюкбол: наряд"


@pytest.mark.asyncio
async def test_the_whole_gang_at_a_fixed_price_and_a_share_of_it(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_gang_stars = 249
    await db_session.commit()
    assert (await fergie_service.status(db_session, user)).gang_stars == 249
    await fergie_service.deliver_breed_stars(db_session, user, "girls")
    left = (await fergie_service.status(db_session, user)).gang_stars
    assert 0 < left < 249


@pytest.mark.asyncio
async def test_the_hours_cap_doesnt_burn_todays_trial(db_session):
    from app.schemas.game import FergieStartIn
    user = await _user(db_session)
    config = await get_config(db_session)
    config.fergie_hourly_limit = 1
    await db_session.commit()
    await _played_out(db_session, user)
    trial = (await fergie_service.status(db_session, user)).trial_breed
    with pytest.raises(ConflictError):
        await fergie_service.start(db_session, user, FergieStartIn(trial=trial))
    assert (await fergie_service.status(db_session, user)).trial_left
