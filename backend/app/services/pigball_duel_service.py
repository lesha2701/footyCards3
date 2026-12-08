"""«Хрюкбол» с другом: a room for two and a relay between their phones.

The match is the same pure engine on both phones (`lib/pigball`): each phone sends only its
player's input for each tick, a few ticks ahead, and steps the match when it has both
(lockstep). So the server holds no match at all — it pairs two players and passes their
messages on, nothing else. Nothing is paid here: a friend's match is recorded and paid by the
usual `fergie_service` start / finish of each player, like a match with the computer.

A room lives `ROOM_TTL` seconds: the host makes it (a code to share), the friend joins it by the
code; each gets a ticket for the websocket. With several backend workers the two sockets may
sit in different processes, so rooms, tickets and messages go through Redis (the rate
limiter's `RATE_LIMIT_REDIS_URL`); without it (dev, tests) they stay in this process.
"""

import asyncio
import json
import secrets
import time
from typing import AsyncIterator, Optional

from fastapi import WebSocket, WebSocketDisconnect

from app.config import get_settings
from app.core.exceptions import ConflictError, NotFoundError
from app.models.user import User

ROOM_TTL = 30 * 60
CODE_LEN = 6
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
# One phone sends an input every tick or two (60 Hz): plenty of room, but a cap.
MAX_MESSAGE = 4096
MAX_PER_SECOND = 150


def _code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LEN))


def _name(user: User) -> str:
    return (user.first_name or user.username or "Друг")[:32]


class _Memory:
    """One process: rooms, tickets and a queue per side."""

    def __init__(self) -> None:
        self.rooms: dict[str, dict] = {}
        self.tickets: dict[str, tuple[str, int, float]] = {}
        self.queues: dict[tuple[str, int], asyncio.Queue] = {}

    def _sweep(self) -> None:
        now = time.monotonic()
        for code in [c for c, r in self.rooms.items() if r["until"] < now]:
            del self.rooms[code]
        for t in [t for t, (_, _, until) in self.tickets.items() if until < now]:
            del self.tickets[t]

    async def put_room(self, code: str, room: dict) -> bool:
        self._sweep()
        if code in self.rooms:
            return False
        self.rooms[code] = {**room, "until": time.monotonic() + ROOM_TTL}
        return True

    async def get_room(self, code: str) -> Optional[dict]:
        self._sweep()
        room = self.rooms.get(code)
        return {k: v for k, v in room.items() if k != "until"} if room else None

    async def set_guest(self, code: str, guest: int, name: str) -> bool:
        room = self.rooms.get(code)
        if not room or (room.get("guest") not in (None, guest)):
            return False
        room["guest"], room["guest_name"] = guest, name
        return True

    async def put_ticket(self, ticket: str, code: str, side: int) -> None:
        self.tickets[ticket] = (code, side, time.monotonic() + ROOM_TTL)

    async def get_ticket(self, ticket: str) -> Optional[tuple[str, int]]:
        self._sweep()
        got = self.tickets.get(ticket)
        return (got[0], got[1]) if got else None

    def _queue(self, code: str, side: int) -> asyncio.Queue:
        return self.queues.setdefault((code, side), asyncio.Queue(maxsize=2000))

    async def publish(self, code: str, side: int, message: str) -> None:
        q = self._queue(code, side)
        if not q.full():
            q.put_nowait(message)

    async def listen(self, code: str, side: int) -> AsyncIterator[str]:
        q = self._queue(code, side)
        while not q.empty():  # whatever an earlier socket of this side left
            q.get_nowait()
        try:
            while True:
                yield await q.get()
        finally:
            self.queues.pop((code, side), None)


class _Redis:
    """Rooms and tickets as keys with a TTL, messages over pub/sub: any worker can hold a socket."""

    def __init__(self, url: str) -> None:
        import redis.asyncio as redis_asyncio  # only when configured

        self.r = redis_asyncio.from_url(url, decode_responses=True)

    async def put_room(self, code: str, room: dict) -> bool:
        return bool(await self.r.set(f"pbd:room:{code}", json.dumps(room), nx=True, ex=ROOM_TTL))

    async def get_room(self, code: str) -> Optional[dict]:
        raw = await self.r.get(f"pbd:room:{code}")
        return json.loads(raw) if raw else None

    async def set_guest(self, code: str, guest: int, name: str) -> bool:
        key = f"pbd:room:{code}"
        async with self.r.pipeline() as pipe:
            while True:
                try:
                    await pipe.watch(key)
                    raw = await pipe.get(key)
                    room = json.loads(raw) if raw else None
                    if not room or room.get("guest") not in (None, guest):
                        await pipe.unwatch()
                        return False
                    room["guest"], room["guest_name"] = guest, name
                    pipe.multi()
                    pipe.set(key, json.dumps(room), keepttl=True)
                    await pipe.execute()
                    return True
                except Exception as exc:  # a WatchError: someone else changed it — read again
                    if type(exc).__name__ != "WatchError":
                        raise

    async def put_ticket(self, ticket: str, code: str, side: int) -> None:
        await self.r.set(f"pbd:ticket:{ticket}", f"{code}:{side}", ex=ROOM_TTL)

    async def get_ticket(self, ticket: str) -> Optional[tuple[str, int]]:
        raw = await self.r.get(f"pbd:ticket:{ticket}")
        if not raw:
            return None
        code, side = raw.split(":")
        return code, int(side)

    async def publish(self, code: str, side: int, message: str) -> None:
        await self.r.publish(f"pbd:ch:{code}:{side}", message)

    async def listen(self, code: str, side: int) -> AsyncIterator[str]:
        pubsub = self.r.pubsub()
        await pubsub.subscribe(f"pbd:ch:{code}:{side}")
        try:
            async for msg in pubsub.listen():
                if msg.get("type") == "message":
                    yield msg["data"]
        finally:
            await pubsub.unsubscribe()
            await pubsub.aclose()


_store = None


def _get_store():
    global _store
    if _store is None:
        url = get_settings().rate_limit_redis_url
        _store = _Redis(url) if url else _Memory()
    return _store


async def create(user: User) -> dict:
    """A new room: its code (to share) and the host's ticket."""
    store = _get_store()
    for _ in range(8):
        code = _code()
        if await store.put_room(code, {"host": user.id, "host_name": _name(user), "guest": None, "guest_name": None}):
            ticket = secrets.token_urlsafe(24)
            await store.put_ticket(ticket, code, 0)
            return {"code": code, "ticket": ticket, "side": 0}
    raise ConflictError("Не удалось создать комнату — попробуй ещё раз")


async def join(user: User, code: str) -> dict:
    """The friend comes in by the code: his ticket and who invited him."""
    store = _get_store()
    code = (code or "").strip().upper()
    room = await store.get_room(code)
    if not room:
        raise NotFoundError("Комната не найдена — попроси новую ссылку")
    if room["host"] == user.id:
        # The host opened his own link: back into his room.
        ticket = secrets.token_urlsafe(24)
        await store.put_ticket(ticket, code, 0)
        return {"code": code, "ticket": ticket, "side": 0, "host_name": room["host_name"]}
    if not await store.set_guest(code, user.id, _name(user)):
        raise ConflictError("В этой комнате уже играют")
    ticket = secrets.token_urlsafe(24)
    await store.put_ticket(ticket, code, 1)
    return {"code": code, "ticket": ticket, "side": 1, "host_name": room["host_name"]}


async def relay(ws: WebSocket, ticket: str) -> None:
    """Passes every message of one side on to the other (text, capped), and says when a side
    comes or goes (`{"t": "peer", "on": ...}`); the phones do the rest."""
    store = _get_store()
    found = await store.get_ticket(ticket or "")
    await ws.accept()
    if not found:
        await ws.close(code=4404)
        return
    code, side = found
    other = 1 - side
    room = await store.get_room(code) or {}
    await ws.send_text(json.dumps({"t": "room", "code": code, "side": side, "host_name": room.get("host_name"), "guest_name": room.get("guest_name")}))

    async def pump_out() -> None:
        async for message in store.listen(code, side):
            await ws.send_text(message)

    out = asyncio.create_task(pump_out())
    await asyncio.sleep(0)
    await store.publish(code, other, json.dumps({"t": "peer", "on": True}))
    window, count = time.monotonic(), 0
    try:
        while True:
            message = await ws.receive_text()
            now = time.monotonic()
            if now - window >= 1:
                window, count = now, 0
            count += 1
            if len(message) > MAX_MESSAGE or count > MAX_PER_SECOND:
                continue
            await store.publish(code, other, message)
    except WebSocketDisconnect:
        pass
    finally:
        out.cancel()
        try:
            await store.publish(code, other, json.dumps({"t": "peer", "on": False}))
        except Exception:  # the store is gone: nobody to tell
            pass
