"""«Мои заметки»: a player's reminders on the home screen.

A note is free text, or tied to a footballer (kind "card": it closes itself
— `found` — on the next read once the player owns a copy, whatever path the
card came by) or to a game page (kind "mode": a Mini App route). An optional
reminder (`remind_at`) is turned into a notification by `sweep`, which the
bot calls every minute; the bot then sends it like any other."""
import re
from datetime import datetime, time, timedelta, timezone
from typing import Optional

from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import app_timezone, ensure_aware
from app.models.card import UserCard
from app.models.enums import NotificationType
from app.models.player import Player
from app.models.user import User
from app.models.user_note import UserNote
from app.schemas.note import NoteListOut, NoteOut
from app.services import notification_service

MAX_OPEN = 30
# Done notes stay listed (struck through) this long, then leave.
KEEP_DONE = timedelta(days=3)
EVENING, MORNING = time(19, 0), time(10, 0)
ROUTE_RE = re.compile(r"^/[a-z0-9\-/]{0,63}$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def remind_at(remind: Optional[str], now: Optional[datetime] = None) -> Optional[datetime]:
    """The moment of a «Напомнить» choice, in UTC; None for "none"."""
    now = now or _now()
    local = now.astimezone(app_timezone())
    if remind == "hour":
        return now + timedelta(hours=1)
    if remind == "evening":
        at = datetime.combine(local.date(), EVENING, tzinfo=app_timezone())
        if at <= local + timedelta(minutes=10):
            at += timedelta(days=1)
        return at.astimezone(timezone.utc)
    if remind == "tomorrow":
        return datetime.combine(local.date() + timedelta(days=1), MORNING, tzinfo=app_timezone()).astimezone(timezone.utc)
    return None


def _out(note: UserNote) -> NoteOut:
    return NoteOut(
        id=note.id, text=note.text, kind=note.kind, player_id=note.player_id,
        player_rating=note.player.rating if note.player else None, route=note.route,
        remind_at=ensure_aware(note.remind_at) if note.remind_at and note.reminded_at is None else None,
        done=note.done_at is not None, found=note.found, created_at=note.created_at,
    )


async def _open_count(db: AsyncSession, user_id: int) -> int:
    return int((await db.execute(
        select(func.count(UserNote.id)).where(UserNote.user_id == user_id, UserNote.done_at.is_(None))
    )).scalar_one())


async def _close_found(db: AsyncSession, user_id: int) -> None:
    """Card notes whose footballer the player now owns close themselves."""
    owned = exists().where(UserCard.owner_id == user_id, UserCard.player_id == UserNote.player_id)
    rows = (await db.execute(
        select(UserNote).where(
            UserNote.user_id == user_id, UserNote.kind == "card", UserNote.done_at.is_(None), owned,
        )
    )).unique().scalars().all()
    for note in rows:
        note.done_at, note.found = _now(), True


async def list_notes(db: AsyncSession, user: User) -> NoteListOut:
    await _close_found(db, user.id)
    old = _now() - KEEP_DONE
    for note in (await db.execute(
        select(UserNote).where(UserNote.user_id == user.id, UserNote.done_at.is_not(None), UserNote.done_at < old)
    )).unique().scalars().all():
        await db.delete(note)
    await db.commit()
    notes = (await db.execute(
        select(UserNote).where(UserNote.user_id == user.id)
        .order_by(UserNote.done_at.is_not(None), UserNote.created_at.desc(), UserNote.id.desc())
    )).unique().scalars().all()
    return NoteListOut(notes=[_out(n) for n in notes], open_count=sum(1 for n in notes if n.done_at is None),
                       max_open=MAX_OPEN)


async def create(db: AsyncSession, user: User, text: str, player_id: Optional[int], route: Optional[str],
                 remind: str) -> NoteOut:
    text = " ".join((text or "").split())
    kind = "text"
    player: Optional[Player] = None
    if player_id is not None:
        player = await db.get(Player, player_id)
        if player is None:
            raise NotFoundError("Футболист не найден")
        kind, route = "card", None
        same = (await db.execute(
            select(UserNote).where(UserNote.user_id == user.id, UserNote.player_id == player_id,
                                   UserNote.done_at.is_(None))
        )).unique().scalar_one_or_none()
        if same is not None:
            return _out(same)  # already noted: tapping twice doesn't make a second one
        text = text or f"Найти {player.display_name} {player.rating}"[:120]
    elif route:
        if not ROUTE_RE.match(route):
            raise ConflictError("Эту страницу нельзя добавить в заметки")
        kind = "mode"
    if not text:
        raise ConflictError("Напиши, что не забыть")
    if await _open_count(db, user.id) >= MAX_OPEN:
        raise ConflictError(f"Не больше {MAX_OPEN} заметок — отметь сделанные или удали лишние")
    note = UserNote(user_id=user.id, text=text[:120], kind=kind, player_id=player_id, route=route,
                    remind_at=remind_at(remind))
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return _out(note)


async def _own(db: AsyncSession, user: User, note_id: int) -> UserNote:
    note = await db.get(UserNote, note_id)
    if note is None or note.user_id != user.id:
        raise NotFoundError("Заметка не найдена")
    return note


async def update(db: AsyncSession, user: User, note_id: int, text: Optional[str], done: Optional[bool],
                 remind: Optional[str]) -> NoteOut:
    note = await _own(db, user, note_id)
    if text is not None:
        text = " ".join(text.split())
        if not text:
            raise ConflictError("Напиши, что не забыть")
        note.text = text[:120]
    if done is not None:
        if not done and note.done_at is not None and await _open_count(db, user.id) >= MAX_OPEN:
            raise ConflictError(f"Не больше {MAX_OPEN} заметок")
        note.done_at = _now() if done else None
        note.found = False
    if remind is not None:
        note.remind_at, note.reminded_at = remind_at(remind), None
    await db.commit()
    await db.refresh(note)
    return _out(note)


async def delete(db: AsyncSession, user: User, note_id: int) -> None:
    await db.delete(await _own(db, user, note_id))
    await db.commit()


async def sweep(db: AsyncSession, now: Optional[datetime] = None) -> dict:
    """Due reminders → one notification each (the bot sends it). Rows are
    taken with SKIP LOCKED and stamped `reminded_at`, so a reminder goes once."""
    now = now or _now()
    notes = (await db.execute(
        select(UserNote).where(UserNote.remind_at.is_not(None), UserNote.remind_at <= now,
                               UserNote.reminded_at.is_(None), UserNote.done_at.is_(None))
        # No joined player under FOR UPDATE: Postgres refuses to lock the outer join's side.
        .options(noload(UserNote.player))
        .order_by(UserNote.remind_at).limit(500).with_for_update(skip_locked=True, of=UserNote)
    )).scalars().all()
    for note in notes:
        note.reminded_at = now
        await notification_service.notify(
            db, note.user_id, NotificationType.note_reminder, "📝 Напоминание", note.text,
            related_object_type="note", related_object_id=note.id,
        )
    await db.commit()
    return {"sent": len(notes)}
