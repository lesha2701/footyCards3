"""«Клубные матчи»: «Матч Академии» and «Матч сборных» against another club
(club_derby_service)."""
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.database import get_db
from app.models.user import User
from app.services import club_derby_service

router = APIRouter(prefix="/clubs/me/derby", tags=["clubs"])

Kind = Literal["academy", "team"]


class EntryRequest(BaseModel):
    kind: Literal["card", "prospect"]
    id: int


class TapRequest(BaseModel):
    episode: int = Field(ge=0, le=50)
    taps: int = Field(ge=0, le=1000)


@router.get("")
async def overview(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await club_derby_service.overview(db, user)


@router.get("/{kind}")
async def derby(kind: Kind, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await club_derby_service.get_derby(db, user, kind)


@router.post("/academy/entry")
async def academy_entry(payload: EntryRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await club_derby_service.set_entry(db, user, payload.kind, payload.id)


@router.post("/{kind}/tap")
async def derby_tap(kind: Kind, payload: TapRequest, db: AsyncSession = Depends(get_db),
                    user: User = Depends(get_current_user)):
    return await club_derby_service.tap(db, user, kind, payload.episode, payload.taps)
