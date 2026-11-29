from fastapi import APIRouter, Depends, File, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin
from app.core.exceptions import ConflictError, NotFoundError
from app.database import get_db
from app.models.mascot import MascotBackground, MascotFood, MascotOutfit, MascotSpecies
from app.models.user import User
from app.schemas.mascot import (
    MascotBackgroundRowIn,
    MascotFoodIn,
    MascotGrantIn,
    MascotOutfitIn,
    MascotSpeciesIn,
)
from app.services import mascot_service
from app.services.admin_log_service import log_action
from app.services.image_service import delete_mascot_image, save_mascot_image

router = APIRouter(prefix="/admin/mascots", tags=["admin"], dependencies=[Depends(get_current_admin)])

# kind -> (model, payload schema, out, not-found message)
KINDS = {
    "species": (MascotSpecies, MascotSpeciesIn, mascot_service.admin_species_out, "Талисман не найден"),
    "foods": (MascotFood, MascotFoodIn, mascot_service.admin_food_out, "Угощение не найдено"),
    "outfits": (MascotOutfit, MascotOutfitIn, mascot_service.admin_outfit_out, "Наряд не найден"),
    "backgrounds": (MascotBackground, MascotBackgroundRowIn, mascot_service.admin_background_out, "Фон не найден"),
}


def _ip(request: Request):
    return request.client.host if request.client else None


def _kind(kind: str):
    if kind not in KINDS:
        raise NotFoundError("Not found")
    return KINDS[kind]


@router.get("")
async def catalog(db: AsyncSession = Depends(get_db)):
    return await mascot_service.admin_catalog(db)


async def _save(db: AsyncSession, admin: User, request: Request, kind: str, payload, row_id=None) -> dict:
    model, _schema, out, missing = _kind(kind)
    row = await mascot_service.admin_save(db, model, payload.model_dump(), row_id, missing)
    await log_action(db, admin.id, f"{'update' if row_id else 'create'}_mascot_{kind}", f"mascot_{kind}", row.id,
                     new_value=payload.model_dump(mode="json"), ip_address=_ip(request))
    await db.commit()
    await db.refresh(row)
    return out(row)


@router.post("/species")
async def create_species(payload: MascotSpeciesIn, request: Request, db: AsyncSession = Depends(get_db),
                         admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "species", payload)


@router.put("/species/{row_id}")
async def update_species(row_id: int, payload: MascotSpeciesIn, request: Request, db: AsyncSession = Depends(get_db),
                         admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "species", payload, row_id)


@router.post("/foods")
async def create_food(payload: MascotFoodIn, request: Request, db: AsyncSession = Depends(get_db),
                      admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "foods", payload)


@router.put("/foods/{row_id}")
async def update_food(row_id: int, payload: MascotFoodIn, request: Request, db: AsyncSession = Depends(get_db),
                      admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "foods", payload, row_id)


@router.post("/outfits")
async def create_outfit(payload: MascotOutfitIn, request: Request, db: AsyncSession = Depends(get_db),
                        admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "outfits", payload)


@router.put("/outfits/{row_id}")
async def update_outfit(row_id: int, payload: MascotOutfitIn, request: Request, db: AsyncSession = Depends(get_db),
                        admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "outfits", payload, row_id)


@router.post("/backgrounds")
async def create_background(payload: MascotBackgroundRowIn, request: Request, db: AsyncSession = Depends(get_db),
                            admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "backgrounds", payload)


@router.put("/backgrounds/{row_id}")
async def update_background(row_id: int, payload: MascotBackgroundRowIn, request: Request,
                            db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin)):
    return await _save(db, admin, request, "backgrounds", payload, row_id)


@router.delete("/{kind}/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_row(kind: str, row_id: int, request: Request, db: AsyncSession = Depends(get_db),
                     admin: User = Depends(get_current_admin)):
    """Only rows no player has yet; otherwise switch them off."""
    model, _schema, out, missing = _kind(kind)
    row = await db.get(model, row_id)
    if row is None:
        raise NotFoundError(missing)
    if await mascot_service.admin_in_use(db, model, row_id):
        raise ConflictError("Это уже есть у игроков — выключи вместо удаления")
    old_image = row.image_path
    await log_action(db, admin.id, f"delete_mascot_{kind}", f"mascot_{kind}", row_id,
                     old_value=out(row), ip_address=_ip(request))
    await db.delete(row)
    await db.commit()
    delete_mascot_image(old_image)


@router.post("/{kind}/{row_id}/image")
async def upload_image(
    kind: str, row_id: int, request: Request, file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    model, _schema, out, missing = _kind(kind)
    row = await db.get(model, row_id)
    if row is None:
        raise NotFoundError(missing)
    old_path = row.image_path
    row.image_path = await save_mascot_image(file, f"{kind}_{row.id}", scene=kind == "backgrounds")
    await log_action(db, admin.id, f"upload_mascot_{kind}_image", f"mascot_{kind}", row.id,
                     old_value={"image_path": old_path}, new_value={"image_path": row.image_path}, ip_address=_ip(request))
    await db.commit()
    await db.refresh(row)
    if old_path and old_path != row.image_path:
        delete_mascot_image(old_path)
    return out(row)


@router.delete("/{kind}/{row_id}/image")
async def remove_image(
    kind: str, row_id: int, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    model, _schema, out, missing = _kind(kind)
    row = await db.get(model, row_id)
    if row is None:
        raise NotFoundError(missing)
    old_path = row.image_path
    row.image_path = None
    await log_action(db, admin.id, f"delete_mascot_{kind}_image", f"mascot_{kind}", row.id,
                     old_value={"image_path": old_path}, ip_address=_ip(request))
    await db.commit()
    await db.refresh(row)
    delete_mascot_image(old_path)
    return out(row)


@router.post("/species/{species_id}/grant")
async def grant_species(
    species_id: int, payload: MascotGrantIn, request: Request,
    db: AsyncSession = Depends(get_db), admin: User = Depends(get_current_admin),
):
    out = await mascot_service.admin_grant(db, species_id, payload.user_id)
    await log_action(db, admin.id, "grant_mascot", "mascot_species", species_id, new_value={"user_id": payload.user_id},
                     ip_address=_ip(request))
    await db.commit()
    return out
