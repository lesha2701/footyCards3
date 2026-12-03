"""Admin «Портреты на заказ»: the queue of paid orders with a ready prompt,
the player's photo (served only here), the upload of the drawn portrait and
the refund of an order that won't be drawn."""
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin
from app.database import get_db
from app.models.user import User
from app.services import my_player_portrait
from app.services.admin_log_service import log_action
from app.services.image_service import delete_portrait_image, save_portrait_image

router = APIRouter(prefix="/admin/my-player/portraits", tags=["admin"], dependencies=[Depends(get_current_admin)])


@router.get("")
async def list_orders(
    status: Literal["paid", "done", "refunded"] = Query(default="paid"), db: AsyncSession = Depends(get_db),
):
    return await my_player_portrait.admin_list(db, status)


@router.get("/{order_id}/photo")
async def order_photo(order_id: int, db: AsyncSession = Depends(get_db)):
    return Response(
        await my_player_portrait.photo_of(db, order_id), media_type="image/webp",
        headers={"Cache-Control": "no-store"},
    )


@router.post("/{order_id}/image")
async def upload_portrait(
    order_id: int, request: Request, file: UploadFile = File(...), db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    path = await save_portrait_image(file, f"portrait_{order_id}")
    try:
        result = await my_player_portrait.complete(db, order_id, path)
    except Exception:
        delete_portrait_image(path)
        raise
    delete_portrait_image(result["old_path"])
    await log_action(
        db, admin.id, "my_player_portrait_done", "my_player_portrait_order", order_id,
        new_value={"image_path": path}, ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {"ok": True, "image_path": path}


@router.post("/{order_id}/refund")
async def refund_order(
    order_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    await my_player_portrait.refund(db, order_id)
    await log_action(
        db, admin.id, "my_player_portrait_refund", "my_player_portrait_order", order_id,
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {"ok": True}
