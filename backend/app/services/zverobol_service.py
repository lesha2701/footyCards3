"""«Зверобол»: cartoon animals three a side with keepers (`lib/arcade` drawn by
`components/arcadeToon`). The match runs on the phone, like «Хрюкбол»: the
server records that it was played to the end and pays a flat fee for it
(GameConfig.zverobol_match_coins), the same for a win and a defeat, so nothing
may depend on the score it can't see. What it knows is the clock: a match
can't be over sooner than `MIN_SECONDS` after its start.

Two caps on rewarded matches, its own hourly one (zverobol_hourly_limit,
checked at the kick-off) and a daily one (zverobol_daily_limit, at the final
whistle); past either the match still plays and counts for tasks, it just pays
nothing — unless the player has bought rewarded matches for Stars
(`zverobol_extra_stars` ⭐ each, shop_product "zverobol_match:1", no cap on how
many): a bought match is taken at the kick-off when the hour's are used up, or
at the final whistle when the day's are, and pays like any other. A bought
match walked out of goes back.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import ensure_aware, local_today
from app.models.enums import GameSessionStatus, GameType, TransactionType
from app.models.game import GameSession
from app.models.user import User
from app.schemas.game import ZverobolFinishOut, ZverobolStartOut, ZverobolStatusOut
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, lock_user_for_update

# lib/arcade MATCH_SECONDS: 60 s of game time at 60 ticks a second,
# plus the kick-off and the goals' pauses.
MIN_SECONDS = 50


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_daily_reset(db: AsyncSession, user: User) -> None:
    today = local_today()
    reset_day = local_today(user.zverobol_attempts_reset_at) if user.zverobol_attempts_reset_at else None
    if reset_day != today:
        user.zverobol_rewarded_attempts_today = 0
        user.zverobol_attempts_reset_at = _now()
        db.add(user)


def _hour(user: User) -> tuple[int, int]:
    """(rewarded matches started this hour, seconds until the hour is over)."""
    started = user.zverobol_hour_started_at
    now = _now()
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        return 0, 0
    return user.zverobol_hourly_attempts, max(0, int((timedelta(hours=1) - (now - ensure_aware(started))).total_seconds()))


async def status(db: AsyncSession, user: User) -> ZverobolStatusOut:
    config = await get_config(db)
    used_hour, wait = _hour(user)
    reset_day = local_today(user.zverobol_attempts_reset_at) if user.zverobol_attempts_reset_at else None
    used_day = user.zverobol_rewarded_attempts_today if reset_day == local_today() else 0
    return ZverobolStatusOut(
        daily_limit=config.zverobol_daily_limit, daily_left=max(0, config.zverobol_daily_limit - used_day),
        hourly_limit=config.zverobol_hourly_limit, hourly_left=max(0, config.zverobol_hourly_limit - used_hour),
        retry_after_seconds=wait, match_coins=config.zverobol_match_coins,
        bonus_matches=user.zverobol_bonus_matches, extra_stars=config.zverobol_extra_stars,
    )


async def start(db: AsyncSession, user: User) -> ZverobolStartOut:
    """Opens a match. Past the hour's cap a bought match plays now; with none
    it opens nothing and says when it can."""
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    _ensure_daily_reset(db, locked)
    # Walked out of the last one: it stays unplayed (and a bought one goes back).
    stale = (await db.execute(
        select(GameSession).where(
            GameSession.user_id == locked.id, GameSession.game_type == GameType.zverobol,
            GameSession.status == GameSessionStatus.in_progress,
        ).with_for_update()
    )).scalars().all()
    for old in stale:
        if isinstance(old.server_state, dict) and old.server_state.get("bonus"):
            locked.zverobol_bonus_matches += 1
        old.status = GameSessionStatus.expired
        db.add(old)
    now = _now()
    started = locked.zverobol_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        locked.zverobol_hourly_attempts = 0
        locked.zverobol_hour_started_at = now
    bonus = False
    if locked.zverobol_hourly_attempts < config.zverobol_hourly_limit:
        locked.zverobol_hourly_attempts += 1
    elif locked.zverobol_bonus_matches > 0:
        locked.zverobol_bonus_matches -= 1
        bonus = True
    else:
        remaining = timedelta(hours=1) - (now - ensure_aware(locked.zverobol_hour_started_at))
        await db.commit()
        raise ConflictError(
            "Hourly play limit reached for this game",
            details={"hourly_limit": config.zverobol_hourly_limit, "retry_after_seconds": max(0, int(remaining.total_seconds()))},
        )
    session = GameSession(
        user_id=locked.id, game_type=GameType.zverobol, status=GameSessionStatus.in_progress,
        server_state={"bonus": True} if bonus else None,
    )
    db.add(session)
    db.add(locked)
    await db.commit()
    return ZverobolStartOut(session_id=session.id, bonus=bonus)


async def finish(db: AsyncSession, user: User, session_id: int) -> ZverobolFinishOut:
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    session = (await db.execute(
        select(GameSession)
        .where(GameSession.id == session_id, GameSession.user_id == locked.id, GameSession.game_type == GameType.zverobol)
        .with_for_update()
    )).scalar_one_or_none()
    if session is None:
        raise NotFoundError("Матч не найден")
    if session.status == GameSessionStatus.won:
        # A retried request: what the first one paid, nothing more.
        await db.commit()
        return ZverobolFinishOut(reward_coins=session.reward_coins, new_balance=locked.balance, daily_cap_reached=session.reward_coins == 0)
    if session.status != GameSessionStatus.in_progress:
        raise ConflictError("Этот матч уже не идёт")
    if _now() - ensure_aware(session.created_at) < timedelta(seconds=MIN_SECONDS):
        raise ConflictError("Матч ещё не мог закончиться")

    _ensure_daily_reset(db, locked)
    bought = isinstance(session.server_state, dict) and bool(session.server_state.get("bonus"))
    capped = False
    if not bought:
        capped = locked.zverobol_rewarded_attempts_today >= config.zverobol_daily_limit
        if capped and locked.zverobol_bonus_matches > 0:
            # The day's are used up: a bought one pays for this match.
            locked.zverobol_bonus_matches -= 1
            capped = False
        elif not capped:
            locked.zverobol_rewarded_attempts_today += 1
    reward = 0 if capped or locked.game_rewards_blocked else config.zverobol_match_coins
    if reward > 0:
        await credit_coins(
            db, locked, reward, TransactionType.game_reward,
            "Награда за Зверобол", related_object_type="game_session", related_object_id=session.id,
        )
    # «won» says the match was played out, not who won it.
    session.status = GameSessionStatus.won
    session.finished_at = _now()
    session.reward_coins = reward
    session.is_rewarded = True
    db.add(session)
    db.add(locked)
    await db.commit()
    await db.refresh(locked)
    return ZverobolFinishOut(reward_coins=reward, new_balance=locked.balance, daily_cap_reached=capped,
                             bonus_matches=locked.zverobol_bonus_matches)


# --- a rewarded match for Stars (shop_product "zverobol_match:1") ---

async def extra_stars_order(db: AsyncSession, user: User) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    if config.zverobol_extra_stars <= 0:
        raise ConflictError("Сейчас купить матч за звёзды нельзя")
    return (
        "zverobol_match:1", config.zverobol_extra_stars, "Зверобол: ещё матч",
        f"«Зверобол»: ещё один матч с наградой {config.zverobol_match_coins} монет, можно сыграть сразу.",
    )


async def validate_extra_stars(db: AsyncSession, stars_amount: int) -> tuple[bool, str]:
    """Pre-checkout: only the price (there's no cap on bought matches)."""
    config = await get_config(db)
    if config.zverobol_extra_stars <= 0 or config.zverobol_extra_stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_extra_stars(db: AsyncSession, user: User) -> dict:
    """Paid: banks one rewarded match (never refuses — the payment is taken).
    The caller holds the invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    locked.zverobol_bonus_matches += 1
    db.add(locked)
    return {"kind": "zverobol_match", "bonus_matches": locked.zverobol_bonus_matches}
