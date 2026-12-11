from typing import Optional

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.dependencies import get_current_admin
from app.core.exceptions import NotFoundError
from app.core.pagination import Page, PageParams
from app.database import get_db
from app.models.card import UserCard
from app.models.enums import NotificationType, TransactionType
from app.models.player import Player
from app.models.transaction import CoinTransaction
from app.models.trophy import TrophyDefinition, UserTrophy
from app.models.user import User
from app.schemas.admin import (
    AdminUserActionOut,
    AdminUserOut,
    AdminUserStarsPurchaseOut,
    AdminUserSummaryOut,
    BalanceAdjustRequest,
    GrantCardRequest,
    GrantTrophyRequest,
    ResetLimitsResponse,
)
from app.schemas.card import UserCardOut
from app.schemas.transaction import CoinTransactionOut
from app.schemas.trophy import UserTrophyOut
from app.services.admin_log_service import log_action
from app.services.notification_service import notify
from app.services.wallet_service import credit_coins, debit_coins, lock_user_for_update

router = APIRouter(prefix="/admin/users", tags=["admin"], dependencies=[Depends(get_current_admin)])


@router.get("", response_model=Page[AdminUserOut])
async def list_users(
    search: Optional[str] = None,
    params: PageParams = Depends(),
    db: AsyncSession = Depends(get_db),
):
    query = select(User)
    count_query = select(func.count(User.id))
    if search:
        pattern = f"%{search}%"
        condition = User.username.ilike(pattern) | User.first_name.ilike(pattern) | User.last_name.ilike(pattern)
        if search.isdigit():
            condition = condition | (User.telegram_id == int(search)) | (User.id == int(search))
        query = query.where(condition)
        count_query = count_query.where(condition)

    total = (await db.execute(count_query)).scalar_one()
    query = query.order_by(User.created_at.desc()).offset(params.offset).limit(params.page_size)
    users = (await db.execute(query)).scalars().all()
    return Page.build([AdminUserOut.model_validate(u) for u in users], total, params)


async def _get_user_or_404(db: AsyncSession, user_id: int) -> User:
    user = await db.get(User, user_id)
    if not user:
        raise NotFoundError("User not found")
    return user


@router.get("/{user_id}", response_model=AdminUserOut)
async def get_user(user_id: int, db: AsyncSession = Depends(get_db)):
    return await _get_user_or_404(db, user_id)


@router.get("/{user_id}/summary", response_model=AdminUserSummaryOut)
async def get_user_summary(user_id: int, db: AsyncSession = Depends(get_db)):
    """One-screen player card: activity, collection, club, «Мой игрок»,
    referrals, Stars spent and what admins did to the account."""
    from app.models.admin_action import AdminAction
    from app.models.club import Club, ClubMember
    from app.models.my_player import MyPlayer
    from app.models.pack import PackOpening, StarsInvoice
    from app.models.trade import TradeOffer
    from app.services.admin_analytics_service import _product

    user = await _get_user_or_404(db, user_id)
    cards = (await db.execute(select(func.count(UserCard.id)).where(UserCard.owner_id == user_id))).scalar_one()
    packs = (await db.execute(select(func.count(PackOpening.id)).where(PackOpening.user_id == user_id))).scalar_one()
    trades = (await db.execute(select(func.count(TradeOffer.id)).where(
        (TradeOffer.sender_id == user_id) | (TradeOffer.receiver_id == user_id)
    ))).scalar_one()
    club_name = (await db.execute(
        select(Club.name).join(ClubMember, ClubMember.club_id == Club.id).where(ClubMember.user_id == user_id)
    )).scalar_one_or_none()
    my_player = (await db.execute(select(MyPlayer).where(MyPlayer.user_id == user_id))).scalar_one_or_none()
    referrer = await db.get(User, user.referred_by_id) if user.referred_by_id else None
    stars_total, stars_purchases = (await db.execute(
        select(func.coalesce(func.sum(StarsInvoice.stars_amount), 0), func.count(StarsInvoice.id))
        .where(StarsInvoice.user_id == user_id, StarsInvoice.completed_at.is_not(None))
    )).one()
    invoices = (await db.execute(
        select(StarsInvoice).where(StarsInvoice.user_id == user_id, StarsInvoice.completed_at.is_not(None))
        .order_by(StarsInvoice.completed_at.desc()).limit(10)
    )).scalars().all()
    actions = (await db.execute(
        select(AdminAction).where(AdminAction.entity_type == "user", AdminAction.entity_id == user_id)
        .order_by(AdminAction.created_at.desc()).limit(10)
    )).scalars().all()
    return AdminUserSummaryOut(
        created_at=user.created_at, last_seen_at=user.last_seen_at, login_streak=user.daily_login_streak or 0,
        cards=cards, packs_opened=packs, trades=trades, club_name=club_name,
        my_player_name=my_player.name if my_player else None,
        my_player_prestige=my_player.reputation if my_player else None,
        referral_count=user.referral_count or 0, referred_by_id=user.referred_by_id,
        referred_by_name=(referrer.username or referrer.first_name) if referrer else None,
        stars_total=int(stars_total or 0), stars_purchases=stars_purchases,
        recent_stars=[
            AdminUserStarsPurchaseOut(completed_at=i.completed_at, stars=i.stars_amount, product=_product(i)) for i in invoices
        ],
        admin_actions=[AdminUserActionOut(created_at=a.created_at, action=a.action, admin_id=a.admin_id) for a in actions],
    )


@router.get("/{user_id}/collection", response_model=Page[UserCardOut])
async def get_user_collection(user_id: int, params: PageParams = Depends(), db: AsyncSession = Depends(get_db)):
    await _get_user_or_404(db, user_id)
    total = (await db.execute(select(func.count(UserCard.id)).where(UserCard.owner_id == user_id))).scalar_one()
    result = await db.execute(
        select(UserCard)
        .where(UserCard.owner_id == user_id)
        .options(joinedload(UserCard.player))
        .order_by(UserCard.acquired_at.desc())
        .offset(params.offset)
        .limit(params.page_size)
    )
    cards = result.unique().scalars().all()
    return Page.build([UserCardOut.model_validate(c) for c in cards], total, params)


@router.get("/{user_id}/transactions", response_model=Page[CoinTransactionOut])
async def get_user_transactions(user_id: int, params: PageParams = Depends(), db: AsyncSession = Depends(get_db)):
    await _get_user_or_404(db, user_id)
    total = (
        await db.execute(select(func.count(CoinTransaction.id)).where(CoinTransaction.user_id == user_id))
    ).scalar_one()
    result = await db.execute(
        select(CoinTransaction)
        .where(CoinTransaction.user_id == user_id)
        .order_by(CoinTransaction.created_at.desc())
        .offset(params.offset)
        .limit(params.page_size)
    )
    return Page.build([CoinTransactionOut.model_validate(t) for t in result.scalars().all()], total, params)


@router.post("/{user_id}/balance", response_model=AdminUserOut)
async def adjust_balance(
    user_id: int,
    payload: BalanceAdjustRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    await _get_user_or_404(db, user_id)
    locked_user = await lock_user_for_update(db, user_id)
    old_balance = locked_user.balance

    if payload.amount >= 0:
        await credit_coins(db, locked_user, payload.amount, TransactionType.admin_adjustment, payload.description)
    else:
        await debit_coins(db, locked_user, -payload.amount, TransactionType.admin_adjustment, payload.description)

    await log_action(
        db, admin.id, "adjust_balance", "user", user_id,
        old_value={"balance": old_balance}, new_value={"balance": locked_user.balance, "delta": payload.amount},
        ip_address=request.client.host if request.client else None, extra=payload.description,
    )
    await db.commit()
    await db.refresh(locked_user)
    return locked_user


@router.post("/{user_id}/ban", response_model=AdminUserOut)
async def ban_user(user_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    user = await _get_user_or_404(db, user_id)
    user.is_banned = True
    db.add(user)
    await log_action(db, admin.id, "ban_user", "user", user_id, ip_address=request.client.host if request.client else None)
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/{user_id}/unban", response_model=AdminUserOut)
async def unban_user(user_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    user = await _get_user_or_404(db, user_id)
    user.is_banned = False
    db.add(user)
    await log_action(db, admin.id, "unban_user", "user", user_id, ip_address=request.client.host if request.client else None)
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/{user_id}/cards/grant", response_model=UserCardOut)
async def grant_card(
    user_id: int, payload: GrantCardRequest, request: Request,
    db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    from app.models.enums import CardSource
    from app.services.card_creation import create_user_card

    await _get_user_or_404(db, user_id)
    player = await db.get(Player, payload.player_id)
    if not player:
        raise NotFoundError("Player not found")

    card = await create_user_card(db, user_id, player.id, CardSource.admin_grant, admin.id)
    card.player = player

    await log_action(
        db, admin.id, "grant_card", "user_card", card.id,
        new_value={"user_id": user_id, "player_id": player.id},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return card


@router.delete("/{user_id}/cards/{card_id}")
async def delete_card(
    user_id: int, card_id: int, request: Request,
    db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    from app.core.exceptions import ConflictError

    card = await db.get(UserCard, card_id)
    if not card or card.owner_id != user_id:
        raise NotFoundError("Card not found for this user")
    if card.is_locked_in_trade:
        raise ConflictError("Cancel the pending trade before deleting this card")

    await log_action(
        db, admin.id, "delete_card", "user_card", card_id,
        old_value={"user_id": user_id, "player_id": card.player_id},
        ip_address=request.client.host if request.client else None,
    )
    await db.delete(card)
    await db.commit()
    return {"status": "ok"}


@router.post("/{user_id}/reset-limits", response_model=ResetLimitsResponse)
async def reset_limits(user_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    user = await _get_user_or_404(db, user_id)

    user.memory_rewarded_attempts_today = 0
    for game in ("memory", "match", "saboteur", "penalty", "free_kick", "hangman", "one_on_one", "otvetka", "fergie", "zames", "zverobol", "arcade", "beach", "club_game"):
        setattr(user, f"{game}_hourly_attempts", 0)
        setattr(user, f"{game}_hour_started_at", None)
    db.add(user)
    await log_action(db, admin.id, "reset_limits", "user", user_id, ip_address=request.client.host if request.client else None)
    await db.commit()
    return ResetLimitsResponse()


@router.post("/{user_id}/toggle-reward-block", response_model=AdminUserOut)
async def toggle_reward_block(user_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    user = await _get_user_or_404(db, user_id)
    user.game_rewards_blocked_flag = not user.game_rewards_blocked_flag
    db.add(user)
    await log_action(
        db, admin.id, "toggle_reward_block", "user", user_id,
        new_value={"game_rewards_blocked": user.game_rewards_blocked_flag},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/{user_id}/toggle-trade-ban", response_model=AdminUserOut)
async def toggle_trade_ban(user_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    user = await _get_user_or_404(db, user_id)
    user.is_trade_banned = not user.is_trade_banned
    db.add(user)
    await log_action(
        db, admin.id, "toggle_trade_ban", "user", user_id,
        new_value={"is_trade_banned": user.is_trade_banned},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.get("/{user_id}/trophies", response_model=list[UserTrophyOut])
async def list_user_trophies(user_id: int, db: AsyncSession = Depends(get_db)):
    await _get_user_or_404(db, user_id)
    result = await db.execute(
        select(UserTrophy).where(UserTrophy.user_id == user_id).order_by(UserTrophy.granted_at.desc())
    )
    return result.scalars().all()


@router.post("/{user_id}/trophies/grant", response_model=UserTrophyOut)
async def grant_trophy(
    user_id: int, payload: GrantTrophyRequest, request: Request,
    db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    await _get_user_or_404(db, user_id)
    trophy_def = await db.get(TrophyDefinition, payload.trophy_definition_id)
    if trophy_def is None:
        raise NotFoundError("Trophy not found")

    grant = UserTrophy(
        user_id=user_id, trophy_definition_id=trophy_def.id,
        granted_by_admin_id=admin.id, message=payload.message,
    )
    db.add(grant)
    await db.flush()
    await log_action(
        db, admin.id, "grant_trophy", "user_trophy", grant.id,
        new_value={"user_id": user_id, "trophy_definition_id": trophy_def.id, "message": payload.message},
        ip_address=request.client.host if request.client else None,
    )
    await notify(
        db, user_id, NotificationType.trophy_granted,
        "Новый трофей!", f"Вам вручили трофей «{trophy_def.name}» {trophy_def.icon}. Загляните в профиль, чтобы посмотреть.",
        "user_trophy", grant.id,
    )
    await db.commit()
    await db.refresh(grant)
    return grant
