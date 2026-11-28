from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.pack import (
    DailyOfferOut,
    FocusCollectionOut,
    OpenPackBulkRequest,
    OpenPackRequest,
    PackBulkOpenResult,
    PackHistoryItemOut,
    PackOpenResult,
    PackOut,
)
from app.schemas.stars import StarsInvoiceCreateOut, StarsInvoiceStatusOut
from app.services import shop_offer_service, stars_payment_service
from app.services.pack_service import _get_pack_or_404 as get_pack_or_404
from app.services.pack_service import focus_collections, list_available_packs, open_pack, open_pack_bulk, recent_purchases

router = APIRouter(prefix="/packs", tags=["packs"])


@router.get("", response_model=list[PackOut])
async def get_packs(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await list_available_packs(db, user.id)


@router.get("/daily-offer", response_model=Optional[DailyOfferOut])
async def get_daily_offer(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Today's discounted pack, or null when the offer is switched off."""
    return await shop_offer_service.get_offer(db, user)


@router.get("/history", response_model=list[PackHistoryItemOut])
async def get_pack_history(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Recently opened packs (distinct, newest first) for one-tap re-buys."""
    return await recent_purchases(db, user.id)


@router.get("/{pack_id}/focus-collections", response_model=list[FocusCollectionOut])
async def get_focus_collections(pack_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The collections this «Скаутский пак» can search, with the player's progress."""
    await get_pack_or_404(db, pack_id)
    return await focus_collections(db, user.id)


@router.post("/{pack_id}/open", response_model=PackOpenResult)
async def open_pack_endpoint(
    pack_id: int,
    payload: OpenPackRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await check_rate_limit(f"open_pack:{user.id}", max_calls=10, window_seconds=60)
    return await open_pack(
        db, user, pack_id, payload.idempotency_key, daily_offer=payload.daily_offer,
        focus_collection_id=payload.focus_collection_id,
    )


@router.post("/{pack_id}/open-bulk", response_model=PackBulkOpenResult)
async def open_pack_bulk_endpoint(
    pack_id: int,
    payload: OpenPackBulkRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    await check_rate_limit(f"open_pack_bulk:{user.id}", max_calls=5, window_seconds=60)
    return await open_pack_bulk(
        db, user, pack_id, payload.quantity, payload.idempotency_key, focus_collection_id=payload.focus_collection_id,
    )


@router.post("/{pack_id}/stars-invoice", response_model=StarsInvoiceCreateOut)
async def create_stars_invoice(
    pack_id: int, focus_collection_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"stars_invoice:{user.id}", max_calls=10, window_seconds=60)
    return await stars_payment_service.create_invoice(db, user, pack_id, focus_collection_id=focus_collection_id)


@router.get("/stars-invoices/{payload_token}", response_model=StarsInvoiceStatusOut)
async def get_stars_invoice_status(
    payload_token: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await stars_payment_service.get_invoice_status(db, user, payload_token)
