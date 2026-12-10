"""«Мои заметки»: free text, card notes that close themselves, game-page
notes, the open-notes cap and reminders through the bot's sweep."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models.card import UserCard
from app.models.enums import CardSource, NotificationType
from app.models.notification import Notification
from app.models.user_note import UserNote
from app.services import note_service
from tests.factories import create_player, get_user_by_telegram_id
from tests.utils import telegram_headers

API = "/api/v1/notes"


async def _user(client, db_session, bot_token, tg):
    headers = telegram_headers(tg, bot_token)
    assert (await client.post("/api/v1/auth/session", headers=headers)).status_code == 200
    return await get_user_by_telegram_id(db_session, tg), headers


async def test_write_tick_and_delete_a_note(client, db_session, bot_token):
    _, h = await _user(client, db_session, bot_token, 930001)
    assert (await client.post(API, headers=h, json={"text": "   "})).status_code == 409
    r = await client.post(API, headers=h, json={"text": "Обменять  лишнего Тотти"})
    assert r.status_code == 200, r.text
    note = r.json()
    assert note["text"] == "Обменять лишнего Тотти" and note["kind"] == "text" and not note["done"]
    r = await client.patch(f"{API}/{note['id']}", headers=h, json={"done": True})
    assert r.json()["done"] is True
    listed = (await client.get(API, headers=h)).json()
    assert listed["open_count"] == 0 and listed["notes"][0]["done"]
    assert (await client.delete(f"{API}/{note['id']}", headers=h)).status_code == 204
    assert (await client.get(API, headers=h)).json()["notes"] == []


async def test_someone_elses_note_is_not_found(client, db_session, bot_token):
    _, a = await _user(client, db_session, bot_token, 930011)
    _, b = await _user(client, db_session, bot_token, 930012)
    nid = (await client.post(API, headers=a, json={"text": "моё"})).json()["id"]
    assert (await client.patch(f"{API}/{nid}", headers=b, json={"done": True})).status_code == 404
    assert (await client.delete(f"{API}/{nid}", headers=b)).status_code == 404


async def test_a_card_note_closes_itself_once_the_card_arrives(client, db_session, bot_token):
    user, h = await _user(client, db_session, bot_token, 930021)
    player = await create_player(db_session, rating=91, display_name="Мбаппе")
    note = (await client.post(API, headers=h, json={"player_id": player.id})).json()
    assert note["kind"] == "card" and note["text"] == "Найти Мбаппе 91" and note["player_rating"] == 91
    # The same footballer twice → the same note.
    assert (await client.post(API, headers=h, json={"player_id": player.id})).json()["id"] == note["id"]
    assert not (await client.get(API, headers=h)).json()["notes"][0]["done"]
    db_session.add(UserCard(owner_id=user.id, player_id=player.id, source=CardSource.pack))
    await db_session.commit()
    got = (await client.get(API, headers=h)).json()["notes"][0]
    assert got["done"] and got["found"]


async def test_a_game_page_note_and_a_bad_route(client, db_session, bot_token):
    _, h = await _user(client, db_session, bot_token, 930031)
    r = await client.post(API, headers=h, json={"text": "Сыграть «Мимолёт»", "route": "/play/target-range"})
    assert r.json()["kind"] == "mode" and r.json()["route"] == "/play/target-range"
    assert (await client.post(API, headers=h, json={"text": "x", "route": "https://evil.example"})).status_code == 409


async def test_open_notes_are_capped(client, db_session, bot_token, monkeypatch):
    monkeypatch.setattr(note_service, "MAX_OPEN", 2)
    _, h = await _user(client, db_session, bot_token, 930041)
    first = (await client.post(API, headers=h, json={"text": "1"})).json()
    await client.post(API, headers=h, json={"text": "2"})
    assert (await client.post(API, headers=h, json={"text": "3"})).status_code == 409
    await client.patch(f"{API}/{first['id']}", headers=h, json={"done": True})
    assert (await client.post(API, headers=h, json={"text": "3"})).status_code == 200


def test_remind_presets():
    now = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    assert note_service.remind_at("none", now) is None
    assert note_service.remind_at("hour", now) == now + timedelta(hours=1)
    evening, tomorrow = note_service.remind_at("evening", now), note_service.remind_at("tomorrow", now)
    assert now < evening < tomorrow
    late = datetime(2026, 12, 10, 22, 0, tzinfo=timezone.utc)
    assert note_service.remind_at("evening", late) > late + timedelta(hours=12)


async def test_a_due_reminder_is_sent_once(client, db_session, bot_token):
    user, h = await _user(client, db_session, bot_token, 930051)
    nid = (await client.post(API, headers=h, json={"text": "Забрать сундук", "remind": "hour"})).json()["id"]
    later = datetime.now(timezone.utc) + timedelta(hours=2)
    assert (await note_service.sweep(db_session, later))["sent"] == 1
    assert (await note_service.sweep(db_session, later))["sent"] == 0
    sent = (await db_session.execute(select(Notification).where(
        Notification.user_id == user.id, Notification.type == NotificationType.note_reminder))).scalars().all()
    assert len(sent) == 1 and sent[0].body == "Забрать сундук"
    note = await db_session.get(UserNote, nid)
    assert note.reminded_at is not None
    r = await client.post("/api/v1/internal/notes/sweep")
    assert r.status_code in (200, 401, 403)
