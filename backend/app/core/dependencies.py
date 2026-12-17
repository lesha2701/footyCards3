import secrets
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from fastapi import Depends, Header, Request
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.security import TelegramAuthError, TelegramUser, decode_admin_token, validate_init_data
from app.core.timeutil import app_timezone, ensure_aware, local_today
from app.database import get_db
from app.models.enums import TransactionType
from app.models.user import User
from app.services.activity_service import record_daily_activity
from app.services.wallet_service import credit_coins

settings = get_settings()

LAST_SEEN_EVERY = timedelta(minutes=1)


_SOURCE = re.compile(r"[A-Za-z0-9_-]{1,64}")


def clean_source(value: Optional[str]) -> Optional[str]:
    """The link's label, in Telegram's start_param alphabet. It comes from the
    client, so it is only ever an analytics label; anything else is dropped."""
    return value if value and _SOURCE.fullmatch(value) else None


async def _get_or_create_user(
    db: AsyncSession, tg_user: TelegramUser, referral_code: Optional[str] = None,
    start_source: Optional[str] = None, platform: Optional[str] = None,
) -> User:
    result = await db.execute(select(User).where(User.telegram_id == tg_user.id))
    user = result.scalar_one_or_none()
    is_admin_now = tg_user.id in settings.admin_ids

    if user is None:
        try:
            # SAVEPOINT (not a plain db.rollback()) so a lost race only
            # undoes this one failed insert — same pattern as
            # lineup_service._get_or_create_lineup. A brand-new user's
            # first Mini App load fires many parallel requests (every
            # endpoint depends on get_current_user), so several can
            # genuinely race to create the same telegram_id row at once;
            # before this fix the losers crashed with an unhandled
            # IntegrityError (uq_users_telegram_id) — a very plausible
            # cause of the app hanging or 502'ing specifically on first
            # open, and one that got much easier to hit once the backend
            # started running enough real concurrency for that race window.
            async with db.begin_nested():
                user = User(
                    telegram_id=tg_user.id,
                    username=tg_user.username,
                    first_name=tg_user.first_name,
                    last_name=tg_user.last_name,
                    avatar_url=tg_user.photo_url,
                    balance=0,
                    is_admin=is_admin_now,
                    acquisition_source=clean_source(start_source),
                )
                db.add(user)
                await db.flush()
        except IntegrityError:
            # Lost the race — the winner's row (and its starting balance /
            # referral link, already committed by that request) is what we
            # want, not a second attempt at either. Falls through to the
            # existing-user path below.
            result = await db.execute(select(User).where(User.telegram_id == tg_user.id))
            user = result.scalar_one()
        else:
            await credit_coins(
                db,
                user,
                settings.starting_balance,
                TransactionType.starting_balance,
                "Стартовый бонус при регистрации",
            )
            user.received_starting_bonus = True

            if referral_code:
                try:
                    ref_telegram_id = int(referral_code)
                except ValueError:
                    ref_telegram_id = None
                if ref_telegram_id is not None and ref_telegram_id != tg_user.id:
                    referrer_result = await db.execute(select(User).where(User.telegram_id == ref_telegram_id))
                    referrer = referrer_result.scalar_one_or_none()
                    if referrer is not None:
                        # Only record the relationship here — the friend counts
                        # once he has really played (referral_service.check_friend);
                        # crediting at registration would let anyone farm rewards
                        # with disposable accounts via this client-supplied header.
                        user.referred_by_id = referrer.id
                        await db.flush()
                        from app.services.referral_service import notify_joined

                        await notify_joined(db, referrer, user)

            await record_daily_activity(db, user.id, local_today(), platform)
            await db.commit()
            await db.refresh(user)
            return user

    # Daily login streak: driven by simply being active each calendar day
    # (any authenticated request), not by any specific in-app action. The
    # Mini App opens with ~25 parallel requests, and each used to see «a new
    # day» and run the whole daily branch below, queueing on the user row (a
    # wave of new players stalled the server for seconds). Now one request
    # claims the day (_claim_day) and runs it; the rest skip it, not waiting.
    now = datetime.now(timezone.utc)
    today = local_today()
    previous_seen_at = user.last_seen_at
    previous_day = local_today(previous_seen_at) if previous_seen_at else None
    day_pending = previous_day != today
    new_day = day_pending and await _claim_day(db, user, now, today)
    # Another request is moving the day right now: it writes last_seen_at
    # (and the streak) — this one must not, or the day would pass unseen.
    keep_seen = day_pending and not new_day

    changed = False
    if user.username != tg_user.username:
        user.username = tg_user.username
        changed = True
    if user.first_name != tg_user.first_name:
        user.first_name = tg_user.first_name
        changed = True
    if user.last_name != tg_user.last_name:
        user.last_name = tg_user.last_name
        changed = True
    if tg_user.photo_url and user.avatar_url != tg_user.photo_url:
        user.avatar_url = tg_user.photo_url
        changed = True
    if user.is_admin != is_admin_now:
        user.is_admin = is_admin_now
        changed = True

    if new_day:
        old_streak = user.daily_login_streak
        user.daily_login_streak = user.daily_login_streak + 1 if previous_day == today - timedelta(days=1) else 1
        # «Страховка серии»: one missed day of a long streak can be bought back.
        from app.services.loyalty_service import note_streak_change

        await note_streak_change(db, user, old_streak, previous_day, today)
        # Same once-a-day trigger feeds the analytics activity history.
        await record_daily_activity(db, user.id, today, platform)
        changed = True

    # Everything reading last_seen_at works in days, so it is written at most
    # once a minute, not on every request (each write locks the user row).
    # (user.last_seen_at, not previous_seen_at: a request that lost the day to
    # another one sees the time that one has just written.)
    seen = user.last_seen_at
    fresh = seen is not None and now - ensure_aware(seen) < LAST_SEEN_EVERY
    if not changed and (keep_seen or fresh):
        return user
    if not keep_seen:
        user.last_seen_at = now
    db.add(user)
    await db.commit()
    await db.refresh(user)
    if not new_day:
        return user

    # The streak just moved: a «N дней подряд» keepsake may be due.
    from app.services.streak_reward_service import check as check_streak

    await check_streak(db, user)
    await db.refresh(user)
    # «Старожил», «Основатель», the «Центурион» card owed from before it existed.
    from app.services.loyalty_service import check as check_loyalty

    await check_loyalty(db, user)
    await db.refresh(user)
    # Back after a long absence: a welcome gift may be due.
    from app.services.comeback_gift_service import check as check_comeback

    await check_comeback(db, user, previous_seen_at)
    await db.refresh(user)
    # Thanks to Stars buyers: settles last week's «Покровитель недели»
    # once, and a «Преторианец» who reached the bar before it existed.
    from app.services import stars_patron_service

    await stars_patron_service.run_daily(db, user)
    await db.commit()
    await db.refresh(user)
    if user.referred_by_id is not None and not user.referral_reward_granted:
        # A new active day may make him a counted friend (referral_service).
        from app.services.referral_service import check_friend

        await check_friend(db, user)
        await db.refresh(user)
    if user.referred_by_id is not None and user.referral_reward_granted:
        # A counted friend's new day feeds the referrer's «Друг в игре» task.
        from app.services import task_service

        referrer = await db.get(User, user.referred_by_id)
        if referrer is not None:
            await task_service.evaluate_metric_progress(
                db, referrer, task_service.FRIENDS_ACTIVE_TODAY, await task_service.friends_active_today(db, referrer.id),
            )
            await db.commit()
            await db.refresh(user)
    return user


async def _claim_day(db: AsyncSession, user: User, now: datetime, today: date) -> bool:
    """True for the one request that moves last_seen_at into `today`. The
    others don't wait for it: a row locked by another transaction is skipped
    (SKIP LOCKED) and they get False — the claim is retried by the next
    request until one gets it. Either way the user is reloaded as the
    database has it now."""
    day_start = datetime.combine(today, time.min, tzinfo=app_timezone()).astimezone(timezone.utc)
    free = (
        select(User.id)
        .where(User.id == user.id, or_(User.last_seen_at.is_(None), User.last_seen_at < day_start))
        .with_for_update(skip_locked=True)
        .scalar_subquery()
    )
    result = await db.execute(
        update(User).where(User.id == free).values(last_seen_at=now).execution_options(synchronize_session=False)
    )
    await db.refresh(user)
    return result.rowcount == 1


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
    x_telegram_init_data: Optional[str] = Header(default=None, alias="X-Telegram-Init-Data"),
    x_dev_mode: Optional[str] = Header(default=None, alias="X-Dev-Mode"),
    x_referral_code: Optional[str] = Header(default=None, alias="X-Referral-Code"),
    x_start_source: Optional[str] = Header(default=None, alias="X-Start-Source"),
    x_tg_platform: Optional[str] = Header(default=None, alias="X-Tg-Platform"),
) -> User:
    if x_telegram_init_data:
        try:
            tg_user = validate_init_data(x_telegram_init_data, settings.telegram_bot_token)
        except TelegramAuthError as exc:
            raise UnauthorizedError(f"Telegram auth failed: {exc}") from exc
    elif settings.dev_mode and x_dev_mode == "true":
        tg_user = TelegramUser(
            id=settings.dev_user_telegram_id,
            username="dev_user",
            first_name="Dev",
            last_name="User",
            photo_url=None,
        )
    else:
        raise UnauthorizedError("Missing Telegram init data")

    user = await _get_or_create_user(db, tg_user, referral_code=x_referral_code, start_source=x_start_source,
                                     platform=x_tg_platform)
    if user.is_banned:
        raise ForbiddenError("This account has been banned")
    from app.services import anti_bot_service

    if anti_bot_service.is_game_action(request.method, request.url.path):
        await anti_bot_service.track_play(db, user)
    return user


async def get_current_admin_via_telegram(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise ForbiddenError("Admin access required")
    return user


async def get_current_admin(
    db: AsyncSession = Depends(get_db),
    authorization: Optional[str] = Header(default=None),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise UnauthorizedError("Missing admin bearer token")
    token = authorization.split(" ", 1)[1]
    try:
        payload = decode_admin_token(token)
    except TelegramAuthError as exc:
        raise UnauthorizedError("Invalid admin token") from exc

    result = await db.execute(select(User).where(User.id == int(payload["sub"])))
    user = result.scalar_one_or_none()
    if user is None:
        raise UnauthorizedError("Admin user not found")
    if user.telegram_id not in settings.admin_ids or not user.is_admin:
        raise ForbiddenError("Admin access required")
    if user.is_banned:
        raise ForbiddenError("This account has been banned")
    return user


async def verify_internal_secret(x_internal_secret: Optional[str] = Header(default=None)) -> None:
    """Authenticates server-to-server calls from the bot (not a Telegram user
    or an admin) — e.g. relaying a Stars successful_payment update. Never
    reachable from the frontend, which has no way to know this secret."""
    if not x_internal_secret or not secrets.compare_digest(x_internal_secret, settings.internal_api_secret):
        raise UnauthorizedError("Invalid internal secret")
