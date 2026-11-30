from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.winter import WinterBuyOut, WinterBuyRequest, WinterDoorResultOut, WinterStateOut
from app.services import winter_service

router = APIRouter(prefix="/winter", tags=["winter"])


@router.get("", response_model=WinterStateOut)
async def get_state(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await winter_service.sync_collection(db)
    return await winter_service.get_state(db, user)


@router.post("/doors/{n}", response_model=WinterDoorResultOut)
async def open_door(n: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"winter_door:{user.id}", max_calls=20, window_seconds=60)
    return await winter_service.open_door(db, user, n)


@router.post("/shop/{item_code}", response_model=WinterBuyOut)
async def buy(item_code: str, payload: WinterBuyRequest, db: AsyncSession = Depends(get_db),
              user: User = Depends(get_current_user)):
    await check_rate_limit(f"winter_shop:{user.id}", max_calls=20, window_seconds=60)
    return await winter_service.buy(db, user, item_code, payload.idempotency_key, payload.focus_collection_id)
