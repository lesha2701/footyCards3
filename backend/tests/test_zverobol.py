from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import GameSessionStatus
from app.models.game import GameSession
from app.models.user import User
from app.services import game_limits_service, newbie_service, shop_product_service, zverobol_service as svc
from app.services.game_config_service import get_config


async def _user(db, telegram_id=9500) -> User:
    joined = datetime.now(timezone.utc) - timedelta(days=1)
    user = User(telegram_id=telegram_id, username=f"u{telegram_id}", first_name="Z", created_at=joined)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _play(db, user):
    out = await svc.start(db, user)
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=svc.MIN_SECONDS + 1)
    await db.commit()
    return out.session_id, await svc.finish(db, user, out.session_id)


@pytest.mark.asyncio
async def test_a_match_cant_be_over_before_it_could_be(db_session):
    user = await _user(db_session)
    out = await svc.start(db_session, user)
    with pytest.raises(ConflictError):
        await svc.finish(db_session, user, out.session_id)


@pytest.mark.asyncio
async def test_a_match_pays_the_flat_fee_up_to_the_daily_cap_and_still_counts(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.zverobol_match_coins, config.zverobol_daily_limit, config.zverobol_hourly_limit = 150, 2, 10
    await db_session.commit()
    start = (await db_session.get(User, user.id)).balance
    assert (await _play(db_session, user))[1].reward_coins == 150
    assert (await _play(db_session, user))[1].new_balance == start + 300
    third = (await _play(db_session, user))[1]
    assert third.reward_coins == 0 and third.daily_cap_reached and third.new_balance == start + 300
    assert await newbie_service.games_played(db_session, user, "game:zverobol") == 3
    st = await svc.status(db_session, user)
    assert st.daily_left == 0 and st.match_coins == 150


@pytest.mark.asyncio
async def test_finishing_is_retryable_and_pays_once(db_session):
    user = await _user(db_session)
    session_id, first = await _play(db_session, user)
    again = await svc.finish(db_session, user, session_id)
    assert again.reward_coins == first.reward_coins and again.new_balance == first.new_balance


@pytest.mark.asyncio
async def test_a_blocked_player_gets_nothing(db_session):
    user = await _user(db_session)
    user.game_rewards_blocked = True
    await db_session.commit()
    assert (await _play(db_session, user))[1].reward_coins == 0


@pytest.mark.asyncio
async def test_its_own_hourly_cap_stops_a_start(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.zverobol_hourly_limit = 1
    await db_session.commit()
    await svc.start(db_session, user)
    with pytest.raises(ConflictError):
        await svc.start(db_session, user)
    assert game_limits_service.get_remaining_plays(await db_session.get(User, user.id), config).zverobol == 0


@pytest.mark.asyncio
async def test_a_match_walked_out_of_doesnt_pay(db_session):
    user = await _user(db_session)
    first = await svc.start(db_session, user)
    await svc.start(db_session, user)
    assert (await db_session.get(GameSession, first.session_id)).status == GameSessionStatus.expired
    with pytest.raises(ConflictError):
        await svc.finish(db_session, user, first.session_id)


@pytest.mark.asyncio
async def test_someone_elses_match_is_not_found(db_session):
    user, other = await _user(db_session), await _user(db_session, 9501)
    out = await svc.start(db_session, user)
    with pytest.raises(NotFoundError):
        await svc.finish(db_session, other, out.session_id)


async def _back_dated(db, user):
    out = await svc.start(db, user)
    session = await db.get(GameSession, out.session_id)
    session.created_at = session.created_at - timedelta(seconds=svc.MIN_SECONDS + 1)
    await db.commit()
    return out


@pytest.mark.asyncio
async def test_a_bought_match_plays_past_the_hour_and_pays(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.zverobol_hourly_limit, config.zverobol_match_coins = 1, 200
    await db_session.commit()
    first = await _back_dated(db_session, user)
    await svc.finish(db_session, user, first.session_id)
    with pytest.raises(ConflictError):
        await svc.start(db_session, user)
    assert (await svc.deliver_extra_stars(db_session, user))["bonus_matches"] == 1
    await db_session.commit()
    second = await _back_dated(db_session, user)
    assert second.bonus
    done = await svc.finish(db_session, user, second.session_id)
    assert done.reward_coins == 200 and done.bonus_matches == 0
    # It doesn't take a daily one.
    assert (await db_session.get(User, user.id)).zverobol_rewarded_attempts_today == 1


@pytest.mark.asyncio
async def test_a_bought_match_pays_past_the_day(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.zverobol_daily_limit, config.zverobol_hourly_limit = 1, 10
    await db_session.commit()
    await svc.finish(db_session, user, (await _back_dated(db_session, user)).session_id)
    assert (await svc.finish(db_session, user, (await _back_dated(db_session, user)).session_id)).reward_coins == 0
    await svc.deliver_extra_stars(db_session, user)
    await svc.deliver_extra_stars(db_session, user)
    await db_session.commit()
    done = await svc.finish(db_session, user, (await _back_dated(db_session, user)).session_id)
    assert done.reward_coins == config.zverobol_match_coins and not done.daily_cap_reached and done.bonus_matches == 1


@pytest.mark.asyncio
async def test_a_bought_match_walked_out_of_goes_back(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    config.zverobol_hourly_limit = 0
    await db_session.commit()
    await svc.deliver_extra_stars(db_session, user)
    await db_session.commit()
    first = await svc.start(db_session, user)
    assert first.bonus and (await db_session.get(User, user.id)).zverobol_bonus_matches == 0
    await svc.deliver_extra_stars(db_session, user)
    await db_session.commit()
    second = await svc.start(db_session, user)
    assert second.bonus
    assert (await db_session.get(GameSession, first.session_id)).status == GameSessionStatus.expired
    assert (await db_session.get(User, user.id)).zverobol_bonus_matches == 1


@pytest.mark.asyncio
async def test_the_stars_product_has_no_cap_and_checks_the_price(db_session):
    user = await _user(db_session)
    product, stars, _, description = await svc.extra_stars_order(db_session, user)
    assert (product, stars) == ("zverobol_match:1", 1) and "монет" in description
    assert await svc.validate_extra_stars(db_session, 1) == (True, "")
    assert (await svc.validate_extra_stars(db_session, 2))[0] is False
    assert shop_product_service.LABELS["zverobol_match"] == "Зверобол: ещё матч"
