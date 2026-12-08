import asyncio
import json

import pytest
from starlette.testclient import TestClient

from app.core.exceptions import ConflictError, NotFoundError
from app.main import app
from app.models.user import User
from app.services import pigball_duel_service


async def _user(db, telegram_id: int, name: str) -> User:
    user = User(telegram_id=telegram_id, username=f"u{telegram_id}", first_name=name)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@pytest.fixture(autouse=True)
def _memory_store(monkeypatch):
    monkeypatch.setattr(pigball_duel_service, "_store", pigball_duel_service._Memory())


@pytest.mark.asyncio
async def test_a_room_for_two_by_its_code(db_session):
    host = await _user(db_session, 9301, "Вася")
    friend = await _user(db_session, 9302, "Петя")
    third = await _user(db_session, 9303, "Коля")
    room = await pigball_duel_service.create(host)
    assert len(room["code"]) == pigball_duel_service.CODE_LEN and room["side"] == 0 and room["ticket"]
    joined = await pigball_duel_service.join(friend, room["code"].lower())
    assert joined["side"] == 1 and joined["host_name"] == "Вася" and joined["ticket"] != room["ticket"]
    # The same friend again (a reload): let back in; anyone else: the room is full.
    assert (await pigball_duel_service.join(friend, room["code"]))["side"] == 1
    with pytest.raises(ConflictError):
        await pigball_duel_service.join(third, room["code"])
    # The host opening his own link: back to his side.
    assert (await pigball_duel_service.join(host, room["code"]))["side"] == 0
    with pytest.raises(NotFoundError):
        await pigball_duel_service.join(friend, "ZZZZZZ")
    store = pigball_duel_service._get_store()
    assert await store.get_ticket(joined["ticket"]) == (room["code"], 1)
    assert await store.get_ticket("nope") is None


def test_the_relay_passes_messages_between_the_two_phones():
    store = pigball_duel_service._get_store()
    asyncio.run(store.put_room("ABCDEF", {"host": 1, "host_name": "Вася", "guest": 2, "guest_name": "Петя"}))
    asyncio.run(store.put_ticket("host-t", "ABCDEF", 0))
    asyncio.run(store.put_ticket("guest-t", "ABCDEF", 1))
    with TestClient(app) as tc:
        with tc.websocket_connect("/api/v1/games/fergie-time/duel/ws?ticket=host-t") as host:
            hello = json.loads(host.receive_text())
            assert hello == {"t": "room", "code": "ABCDEF", "side": 0, "host_name": "Вася", "guest_name": "Петя"}
            with tc.websocket_connect("/api/v1/games/fergie-time/duel/ws?ticket=guest-t") as guest:
                assert json.loads(guest.receive_text())["side"] == 1
                assert json.loads(host.receive_text()) == {"t": "peer", "on": True}
                guest.send_text('{"t":"in","k":5}')
                assert host.receive_text() == '{"t":"in","k":5}'
                host.send_text('{"t":"in","k":6}')
                assert guest.receive_text() == '{"t":"in","k":6}'
                # Too long: dropped, the next one still goes.
                host.send_text("x" * (pigball_duel_service.MAX_MESSAGE + 1))
                host.send_text('{"t":"ok"}')
                assert guest.receive_text() == '{"t":"ok"}'
            assert json.loads(host.receive_text()) == {"t": "peer", "on": False}


def test_a_wrong_ticket_is_shut_out():
    with TestClient(app) as tc:
        with tc.websocket_connect("/api/v1/games/fergie-time/duel/ws?ticket=nope") as ws:
            with pytest.raises(Exception):
                ws.receive_text()
