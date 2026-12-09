"""«Портрет на заказ»: the draft with the wishes and the player's own photo,
the Stars payment that puts it in the admins' queue and notifies them, the
upload that puts the portrait on the card, the refund, the weekly limit."""
import io

import pytest
from PIL import Image
from sqlalchemy import select

import app.core.rate_limit as rate_limit_module
from app.models.enums import NotificationType
from app.models.my_player_extras import MyPlayerPortraitOrder
from app.models.notification import Notification
from app.services import stars_receipt_service
from app.services.game_config_service import get_config
from tests.test_gifts import _admin_auth
from tests.test_my_player_extras import _player, _stars

API = "/api/v1"


@pytest.fixture(autouse=True)
def _reset_rate_limits(monkeypatch, tmp_path):
    from app.services import image_service

    rate_limit_module._hits.clear()
    monkeypatch.setattr(image_service, "PORTRAITS_DIR", tmp_path)  # never the real static folder
    yield


def _png(color=(200, 30, 30)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (40, 60), color).save(out, format="PNG")
    return out.getvalue()


async def _draft(client, headers, wishes="", photo=False, own=True):
    files = {"photo": ("me.png", _png(), "image/png")} if photo else None
    return await client.post(f"{API}/my-player/portrait", headers=headers,
                             data={"wishes": wishes, "own_photo": str(own).lower()}, files=files)


async def test_order_pay_draw_and_show_on_card(client, db_session, bot_token, monkeypatch):
    user_id, headers = await _player(client, db_session, bot_token, 891001)
    admin = await _admin_auth(client, bot_token)
    view = (await client.get(f"{API}/my-player/portrait", headers=headers)).json()
    assert view["stars"] == 400 and view["slots_left"] == 10 and view["order"] is None

    assert (await _draft(client, headers)).status_code == 409  # neither wishes nor photo
    assert (await _draft(client, headers, "в дождь", photo=True, own=False)).status_code == 409  # not confirmed
    draft = (await _draft(client, headers, "  Празднование   под дождём ", photo=True)).json()
    order = await db_session.get(MyPlayerPortraitOrder, draft["order_id"])
    assert order.status == "draft" and order.wishes == "Празднование под дождём"
    assert order.photo and order.photo[:4] == b"RIFF"  # re-encoded to WebP (no EXIF)

    delivered = await _stars(client, monkeypatch, headers, 891001, "pt-1", purchase="portrait", item_id=draft["order_id"])
    assert delivered.json()["my_player_result"]["kind"] == "portrait"
    await db_session.refresh(order)
    assert order.status == "paid" and order.stars == 400 and order.week
    alerts = (await db_session.execute(select(Notification).where(
        Notification.type == NotificationType.my_player_portrait_order))).scalars().all()
    assert alerts and "есть фото" in alerts[0].body and "Празднование под дождём" in alerts[0].body

    # One open order at a time.
    assert (await _draft(client, headers, "ещё один")).status_code == 409

    queue = (await client.get(f"{API}/admin/my-player/portraits", headers=admin)).json()
    assert [o["id"] for o in queue] == [order.id]
    assert "number 9" in queue[0]["prompt"] and "face likeness" in queue[0]["prompt"]
    photo = await client.get(f"{API}/admin/my-player/portraits/{order.id}/photo", headers=admin)
    assert photo.status_code == 200 and photo.headers["content-type"] == "image/webp"
    assert (await client.get(f"{API}/admin/my-player/portraits/{order.id}/photo", headers=headers)).status_code in (401, 403)

    done = await client.post(f"{API}/admin/my-player/portraits/{order.id}/image", headers=admin,
                             files={"file": ("art.png", _png((10, 120, 200)), "image/png")})
    assert done.status_code == 200, done.text
    await db_session.refresh(order)
    assert order.status == "done" and order.photo is None
    me = (await client.get(f"{API}/my-player", headers=headers)).json()
    assert me["player"]["portrait"] == done.json()["image_path"]
    ready = (await db_session.execute(select(Notification).where(
        Notification.user_id == user_id, Notification.type == NotificationType.my_player_portrait))).scalars().all()
    assert len(ready) == 1
    assert (await client.post(f"{API}/admin/my-player/portraits/{order.id}/refund", headers=admin)).status_code == 409


async def test_refund_returns_the_stars_and_drops_the_photo(client, db_session, bot_token, monkeypatch):
    user_id, headers = await _player(client, db_session, bot_token, 891002)
    admin = await _admin_auth(client, bot_token)
    refunded = []

    async def _fake_refund(telegram_user_id, charge_id):
        refunded.append((telegram_user_id, charge_id))

    monkeypatch.setattr(stars_receipt_service, "_request_telegram_refund", _fake_refund)
    draft = (await _draft(client, headers, "", photo=True)).json()
    await _stars(client, monkeypatch, headers, 891002, "pt-2", purchase="portrait", item_id=draft["order_id"])
    resp = await client.post(f"{API}/admin/my-player/portraits/{draft['order_id']}/refund", headers=admin)
    assert resp.status_code == 200, resp.text
    assert refunded == [(891002, "pt-2")]
    order = await db_session.get(MyPlayerPortraitOrder, draft["order_id"])
    await db_session.refresh(order)
    assert order.status == "refunded" and order.photo is None
    view = (await client.get(f"{API}/my-player/portrait", headers=headers)).json()
    assert view["order"]["status"] == "refunded" and view["slots_left"] == 10


async def test_weekly_limit_and_price_switch(client, db_session, bot_token, monkeypatch):
    _, headers = await _player(client, db_session, bot_token, 891003)
    config = await get_config(db_session)
    config.my_player_portrait_weekly_limit = 0
    await db_session.commit()
    assert (await _draft(client, headers, "как Роналду")).status_code == 409
    config.my_player_portrait_weekly_limit, config.my_player_portrait_stars = 10, 0
    await db_session.commit()
    assert (await _draft(client, headers, "как Роналду")).status_code == 409
    config.my_player_portrait_stars = 400
    await db_session.commit()
    draft = (await _draft(client, headers, "как Роналду")).json()
    # The limit filled between the draft and the invoice.
    config.my_player_portrait_weekly_limit = 0
    await db_session.commit()
    resp = await _stars(client, monkeypatch, headers, 891003, "pt-3", purchase="portrait", item_id=draft["order_id"])
    assert resp.status_code == 409


async def test_admin_gives_a_portrait_directly_by_username(client, db_session, bot_token):
    from tests.factories import get_user_by_telegram_id

    user_id, headers = await _player(client, db_session, bot_token, 891004)
    admin = await _admin_auth(client, bot_token)
    user = await get_user_by_telegram_id(db_session, 891004)
    user.username = "Xylinet888"
    await db_session.commit()
    art = {"file": ("art.png", _png((10, 120, 200)), "image/png")}

    missing = await client.post(f"{API}/admin/my-player/portraits/direct", headers=admin, data={"who": "@nobody"}, files=art)
    assert missing.status_code == 404
    assert (await client.post(f"{API}/admin/my-player/portraits/direct", headers=headers,
                              data={"who": "@xylinet888"}, files=art)).status_code in (401, 403)

    resp = await client.post(f"{API}/admin/my-player/portraits/direct", headers=admin, data={"who": " @xylinet888 "}, files=art)
    assert resp.status_code == 200, resp.text
    me = (await client.get(f"{API}/my-player", headers=headers)).json()
    assert me["player"]["portrait"] == resp.json()["image_path"]
    # By Telegram ID too; it never takes a slot of the weekly limit.
    again = await client.post(f"{API}/admin/my-player/portraits/direct", headers=admin, data={"who": "891004"}, files=art)
    assert again.status_code == 200 and again.json()["image_path"] != resp.json()["image_path"]
    view = (await client.get(f"{API}/my-player/portrait", headers=headers)).json()
    assert view["slots_left"] == 10 and view["portrait_path"] == again.json()["image_path"]
    done = (await client.get(f"{API}/admin/my-player/portraits?status=done", headers=admin)).json()
    assert [o["stars"] for o in done if o["user_id"] == user_id] == [0, 0]
    ready = (await db_session.execute(select(Notification).where(
        Notification.user_id == user_id, Notification.type == NotificationType.my_player_portrait))).scalars().all()
    assert len(ready) == 2
