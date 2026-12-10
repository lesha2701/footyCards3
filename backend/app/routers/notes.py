"""«Мои заметки» on the home screen (note_service)."""
from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.note import NoteCreateIn, NoteListOut, NoteOut, NoteUpdateIn
from app.services import note_service

router = APIRouter(prefix="/notes", tags=["notes"])


@router.get("", response_model=NoteListOut)
async def list_notes(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await note_service.list_notes(db, user)


@router.post("", response_model=NoteOut)
async def create_note(payload: NoteCreateIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"notes:{user.id}", max_calls=30, window_seconds=600)
    return await note_service.create(db, user, payload.text, payload.player_id, payload.route, payload.remind)


@router.patch("/{note_id}", response_model=NoteOut)
async def update_note(note_id: int, payload: NoteUpdateIn, db: AsyncSession = Depends(get_db),
                      user: User = Depends(get_current_user)):
    return await note_service.update(db, user, note_id, payload.text, payload.done, payload.remind)


@router.delete("/{note_id}", status_code=204)
async def delete_note(note_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await note_service.delete(db, user, note_id)
    return Response(status_code=204)
