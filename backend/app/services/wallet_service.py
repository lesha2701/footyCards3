from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import InsufficientBalanceError
from app.models.enums import TransactionType
from app.models.transaction import CoinTransaction
from app.models.user import User


async def lock_user_for_update(db: AsyncSession, user_id: int) -> User:
    """Locks the user row so concurrent balance-mutating requests serialize.

    Requires an active DB transaction (started implicitly by AsyncSession);
    the lock is released on commit/rollback. `populate_existing=True` is
    required here: `get_current_user` already loaded this same User earlier
    in the request, so without it SQLAlchemy's identity map would silently
    return that stale (pre-lock) object instead of the freshly locked row —
    the FOR UPDATE lock would still serialize correctly at the SQL level,
    but every caller's check-then-write would read outdated values, making
    the lock pointless.

    `with_for_update(of=User)` scopes the row lock to just the `users` table:
    `User.active_badge` is `lazy="joined"` (a LEFT OUTER JOIN to badges), and
    a plain `FOR UPDATE` tries to lock every joined table including the
    nullable side of that outer join, which Postgres rejects outright
    (`FeatureNotSupportedError`). Restricting the lock to `users` keeps the
    eager-loaded badge while avoiding that restriction.
    """
    result = await db.execute(
        select(User).where(User.id == user_id).with_for_update(of=User).execution_options(populate_existing=True)
    )
    user = result.scalar_one()
    return user


async def credit_coins(
    db: AsyncSession,
    user: User,
    amount: int,
    tx_type: TransactionType,
    description: str = "",
    related_object_type: Optional[str] = None,
    related_object_id: Optional[int] = None,
) -> CoinTransaction:
    if amount < 0:
        raise ValueError("credit_coins amount must be >= 0")
    balance_before = user.balance
    user.balance = balance_before + amount
    tx = CoinTransaction(
        user_id=user.id,
        amount=amount,
        balance_before=balance_before,
        balance_after=user.balance,
        type=tx_type,
        description=description,
        related_object_type=related_object_type,
        related_object_id=related_object_id,
    )
    db.add(tx)
    db.add(user)
    # «Мой игрок»: a rewarded game action also gives XP (same locked row).
    from app.services.my_player_service import grant_reward_xp

    await grant_reward_xp(db, user, tx_type, amount)
    # «Сезонный пропуск»: the same rewarded games give season XP.
    from app.services import season_pass_service

    await season_pass_service.grant_reward_xp(db, user, tx_type, amount)
    # «🎃 Ночь тыкв»: the same rewarded games drop pumpkins while it runs.
    from app.services import halloween_service

    await halloween_service.grant_game_pumpkins(db, user, tx_type, amount)
    # «⚔️ Битва фанатов»: and points for the player's side.
    from app.services import fan_battle_service

    await fan_battle_service.grant_game_points(db, user, tx_type, amount)
    # «💯 Нам 100 дней!»: and one game towards the community goal «Сотня».
    from app.services import anniversary_service

    await anniversary_service.count_game(db, user, tx_type, amount)
    # «❄️ Зимняя сказка»: and snowflakes while it runs.
    from app.services import winter_service

    await winter_service.grant_game_flakes(db, user, tx_type, amount)
    return tx


async def debit_coins(
    db: AsyncSession,
    user: User,
    amount: int,
    tx_type: TransactionType,
    description: str = "",
    related_object_type: Optional[str] = None,
    related_object_id: Optional[int] = None,
) -> CoinTransaction:
    if amount < 0:
        raise ValueError("debit_coins amount must be >= 0")
    if user.balance < amount:
        raise InsufficientBalanceError(
            "Not enough coins",
            details={"balance": user.balance, "required": amount},
        )
    balance_before = user.balance
    user.balance = balance_before - amount
    tx = CoinTransaction(
        user_id=user.id,
        amount=-amount,
        balance_before=balance_before,
        balance_after=user.balance,
        type=tx_type,
        description=description,
        related_object_type=related_object_type,
        related_object_id=related_object_id,
    )
    db.add(tx)
    db.add(user)
    return tx
