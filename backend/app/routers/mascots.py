from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.mascot import (
    MascotActiveIn,
    MascotBackgroundIn,
    MascotEquipIn,
    MascotFeedIn,
    MascotPickIn,
    MascotRenameIn,
    MascotStarsInvoiceIn,
)
from app.schemas.stars import StarsInvoiceCreateOut
from app.services import mascot_service, shop_product_service

router = APIRouter(prefix="/mascots", tags=["mascots"])


async def _limit(user: User, action: str) -> None:
    await check_rate_limit(f"mascot_{action}:{user.id}", max_calls=30, window_seconds=60)


@router.get("")
async def get_mascots(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The player's mascots and the shop; grows the active one first."""
    return await mascot_service.refresh(db, user)


@router.post("/starter")
async def pick_starter(payload: MascotPickIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "starter")
    return await mascot_service.pick_starter(db, user, payload.species_id)


@router.post("/species/{species_id}/buy")
async def buy_species(species_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "buy")
    return await mascot_service.buy_species(db, user, species_id)


@router.post("/active")
async def set_active(payload: MascotActiveIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "active")
    return await mascot_service.set_active(db, user, payload.user_mascot_id)


@router.post("/{user_mascot_id}/rename")
async def rename(
    user_mascot_id: int, payload: MascotRenameIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await _limit(user, "rename")
    return await mascot_service.rename(db, user, user_mascot_id, payload.nickname)


@router.post("/care")
async def care(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "care")
    return await mascot_service.care(db, user)


@router.post("/feed")
async def feed(payload: MascotFeedIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "feed")
    return await mascot_service.feed(db, user, payload.food_id, payload.idempotency_key)


@router.post("/outfits/{outfit_id}/buy")
async def buy_outfit(outfit_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "buy")
    return await mascot_service.buy_outfit(db, user, outfit_id)


@router.post("/{user_mascot_id}/equip")
async def equip(
    user_mascot_id: int, payload: MascotEquipIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await _limit(user, "equip")
    return await mascot_service.equip(db, user, user_mascot_id, payload.slot, payload.outfit_id)


@router.post("/backgrounds/{background_id}/buy")
async def buy_background(background_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await _limit(user, "buy")
    return await mascot_service.buy_background(db, user, background_id)


@router.post("/{user_mascot_id}/background")
async def set_background(
    user_mascot_id: int, payload: MascotBackgroundIn, db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await _limit(user, "equip")
    return await mascot_service.set_background(db, user, user_mascot_id, payload.background_id)


@router.post("/stars-invoice", response_model=StarsInvoiceCreateOut)
async def stars_invoice(
    payload: MascotStarsInvoiceIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await _limit(user, "invoice")
    return await shop_product_service.create_invoice(
        db, user, *await mascot_service.stars_order(db, user, payload.kind, payload.item_id),
    )


@router.get("/users/{user_id}")
async def public_mascot(user_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)):
    return await mascot_service.public_view(db, user_id)
