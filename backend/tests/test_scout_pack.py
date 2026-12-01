"""«Скаутский пак» (Pack.focus_chance): the player picks a collection, each
footballer slot comes from it with that chance — at the rarity already
rolled, so the rarity odds never change. Only collections a regular pack
can drop are offered, and not one sold in its own themed pack right now."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import app.core.rate_limit as rate_limit_module
from app.models.card import UserCard
from app.models.card_collection import CardCollection
from app.models.enums import Rarity
from app.models.player import Player
from tests.factories import create_pack, create_player, get_user_by_telegram_id
from tests.utils import telegram_headers


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit_module._hits.clear()
    yield


async def _collection(db_session, name, rarities, **player_overrides):
    collection = CardCollection(name=name, is_active=True)
    db_session.add(collection)
    await db_session.commit()
    for rarity in rarities:
        await create_player(db_session, rarity=rarity, collection_id=collection.id, **player_overrides)
    return collection


async def _login(db_session, client, bot_token, tg):
    headers = telegram_headers(tg, bot_token)
    assert (await client.post("/api/v1/auth/session", headers=headers)).status_code == 200
    user = await get_user_by_telegram_id(db_session, tg)
    user.balance = 1_000_000
    await db_session.commit()
    return user, headers


async def _collection_of_cards(db_session, user_id):
    rows = (await db_session.execute(
        select(Player.collection_id, Player.rarity).join(UserCard, UserCard.player_id == Player.id)
        .where(UserCard.owner_id == user_id)
    )).all()
    return rows


async def test_every_slot_from_the_chosen_collection_at_the_rolled_rarity(client, db_session, bot_token):
    # Regular cards of both rarities outside the collection.
    for _ in range(3):
        await create_player(db_session, rarity=Rarity.common)
        await create_player(db_session, rarity=Rarity.rare)
    focus = await _collection(db_session, "Скауты A", [Rarity.common, Rarity.common])
    pack = await create_pack(db_session, "scout-a", 100, 5, {Rarity.common: 1.0}, focus_chance=1.0)
    user, headers = await _login(db_session, client, bot_token, 874001)

    opened = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": focus.id})
    assert opened.status_code == 200, opened.text
    rows = await _collection_of_cards(db_session, user.id)
    assert len(rows) == 5 and all(cid == focus.id and rarity == Rarity.common for cid, rarity in rows)


async def test_no_card_of_that_rarity_keeps_the_rarity(client, db_session, bot_token):
    for _ in range(2):
        await create_player(db_session, rarity=Rarity.rare)
        await create_player(db_session, rarity=Rarity.epic)
    # The collection has rares only: an epic slot stays a regular epic.
    focus = await _collection(db_session, "Скауты B", [Rarity.rare])
    pack = await create_pack(db_session, "scout-b", 100, 3, {Rarity.rare: 0.5, Rarity.epic: 0.5}, focus_chance=1.0)
    user, headers = await _login(db_session, client, bot_token, 874002)

    opened = await client.post(f"/api/v1/packs/{pack.id}/open-bulk", headers=headers,
                               json={"quantity": 4, "focus_collection_id": focus.id})
    assert opened.status_code == 200, opened.text
    rows = await _collection_of_cards(db_session, user.id)
    assert len(rows) == 12
    assert all((cid == focus.id) == (rarity == Rarity.rare) for cid, rarity in rows)


async def test_collection_required_and_checked_before_payment(client, db_session, bot_token):
    await create_player(db_session, rarity=Rarity.common)
    focus = await _collection(db_session, "Скауты C", [Rarity.common])
    # Cards a regular pack never drops (an event's own) — not offered.
    hidden = await _collection(db_session, "Только ивент", [Rarity.common], is_pack_droppable=False)
    # Sold in its own themed pack right now — left to that pack.
    themed = await _collection(db_session, "Свежая", [Rarity.common])
    now = datetime.now(timezone.utc)
    await create_pack(db_session, "fresh-theme", 100, 1, {Rarity.common: 1.0}, player_pool=f"collection:{themed.id}",
                      available_from=now - timedelta(days=1), available_until=now + timedelta(days=3))
    pack = await create_pack(db_session, "scout-c", 100, 1, {Rarity.common: 1.0}, focus_chance=0.4)
    user, headers = await _login(db_session, client, bot_token, 874003)

    listed = (await client.get(f"/api/v1/packs/{pack.id}/focus-collections", headers=headers)).json()
    ids = {c["id"] for c in listed}
    assert focus.id in ids and hidden.id not in ids and themed.id not in ids
    assert next(c for c in listed if c["id"] == focus.id)["total"] == 1

    missing = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})
    assert missing.status_code == 409 and missing.json()["error"]["details"]["reason"] == "focus_required"
    for bad in (hidden.id, themed.id):
        refused = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": bad})
        assert refused.status_code == 409 and refused.json()["error"]["details"]["reason"] == "focus_unavailable"
    await db_session.refresh(user)
    assert user.balance == 1_000_000

    ok = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": focus.id})
    assert ok.status_code == 200, ok.text
    shop = (await client.get("/api/v1/packs", headers=headers)).json()
    assert next(p for p in shop if p["id"] == pack.id)["focus_chance"] == pytest.approx(0.4)
    progress = next(c for c in (await client.get(f"/api/v1/packs/{pack.id}/focus-collections", headers=headers)).json()
                    if c["id"] == focus.id)
    assert progress["owned"] in (0, 1)


async def test_a_regular_pack_ignores_the_field(client, db_session, bot_token):
    await create_player(db_session, rarity=Rarity.common)
    focus = await _collection(db_session, "Скауты D", [Rarity.common])
    pack = await create_pack(db_session, "plain-d", 100, 2, {Rarity.common: 1.0})
    user, headers = await _login(db_session, client, bot_token, 874004)
    opened = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": focus.id})
    assert opened.status_code == 200, opened.text


async def _fake_link(payload_token, title, description, stars_amount, subscription_period=None):
    return f"https://t.me/invoice/{payload_token}"


async def test_stars_scout_pack_keeps_the_collection_on_the_invoice(client, db_session, bot_token, monkeypatch):
    from app.config import get_settings
    from app.services import stars_payment_service

    monkeypatch.setattr(stars_payment_service, "_request_telegram_invoice_link", _fake_link)
    await create_player(db_session, rarity=Rarity.epic)
    focus = await _collection(db_session, "Скауты E", [Rarity.epic])
    pack = await create_pack(db_session, "scout-e", 0, 1, {Rarity.epic: 1.0}, stars_price=25, focus_chance=1.0)
    user, headers = await _login(db_session, client, bot_token, 874005)

    missing = await client.post(f"/api/v1/packs/{pack.id}/stars-invoice", headers=headers)
    assert missing.status_code == 409 and missing.json()["error"]["details"]["reason"] == "focus_required"
    invoice = await client.post(f"/api/v1/packs/{pack.id}/stars-invoice?focus_collection_id={focus.id}", headers=headers)
    assert invoice.status_code == 200, invoice.text
    delivered = await client.post(
        "/api/v1/internal/stars-payments/deliver",
        json={"payload_token": invoice.json()["payload_token"], "telegram_user_id": 874005,
              "telegram_payment_charge_id": "scout-charge-1", "total_amount": 25},
        headers={"X-Internal-Secret": get_settings().internal_api_secret},
    )
    assert delivered.status_code == 200, delivered.text
    rows = await _collection_of_cards(db_session, user.id)
    assert rows == [(focus.id, Rarity.epic)]


async def test_a_collection_of_commons_is_offered_and_gives_regular_cards(client, db_session, bot_token):
    # Every non-event collection is offered; rarities the pack doesn't roll
    # just never come from it.
    await create_player(db_session, rarity=Rarity.rare)
    commons = await _collection(db_session, "Только обычные", [Rarity.common, Rarity.common])
    pack = await create_pack(db_session, "scout-f", 3000, 1, {Rarity.rare: 1.0}, focus_chance=1.0)
    user, headers = await _login(db_session, client, bot_token, 874006)
    listed = (await client.get(f"/api/v1/packs/{pack.id}/focus-collections", headers=headers)).json()
    assert next(c for c in listed if c["id"] == commons.id)["total"] == 2
    opened = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": commons.id})
    assert opened.status_code == 200, opened.text
    rows = await _collection_of_cards(db_session, user.id)
    assert len(rows) == 1 and rows[0][1] == Rarity.rare and rows[0][0] != commons.id


async def test_stars_pack_moves_the_pity_and_the_coin_scout_pack_does_not(client, db_session, bot_token, monkeypatch):
    from app.config import get_settings
    from app.services import stars_payment_service
    from app.services.game_config_service import get_config

    monkeypatch.setattr(stars_payment_service, "_request_telegram_invoice_link", _fake_link)
    config = await get_config(db_session)
    config.pity_packs = 3
    await db_session.commit()
    await create_player(db_session, rarity=Rarity.rare)
    await create_player(db_session, rarity=Rarity.legendary)
    odds = {Rarity.rare: 0.999, Rarity.legendary: 0.001}
    stars = await create_pack(db_session, "stars-g", 0, 1, odds, stars_price=25)
    coins = await create_pack(db_session, "scout-g", 100, 1, odds, pity_enabled=False)
    user, headers = await _login(db_session, client, bot_token, 874007)
    user.pity_counter = 2
    await db_session.commit()

    # The coin pack with the pity off neither forces nor counts.
    assert (await client.post(f"/api/v1/packs/{coins.id}/open", headers=headers, json={})).status_code == 200
    await db_session.refresh(user)
    assert user.pity_counter == 2

    invoice = (await client.post(f"/api/v1/packs/{stars.id}/stars-invoice", headers=headers)).json()
    delivered = await client.post(
        "/api/v1/internal/stars-payments/deliver",
        json={"payload_token": invoice["payload_token"], "telegram_user_id": 874007,
              "telegram_payment_charge_id": "pity-charge-1", "total_amount": 25},
        headers={"X-Internal-Secret": get_settings().internal_api_secret},
    )
    assert delivered.status_code == 200, delivered.text
    assert delivered.json()["result"]["cards"][0]["card"]["player"]["rarity"] == "legendary"
    await db_session.refresh(user)
    assert user.pity_counter == 0


async def test_collection_switched_off_for_the_scout_is_not_offered(client, db_session, bot_token):
    """CardCollection.scout_enabled=False (e.g. «Трансформеры» for now): not
    offered and refused before payment; its cards still drop from regular packs."""
    focus = await _collection(db_session, "Скауты On", [Rarity.common])
    off = await _collection(db_session, "Скауты Off", [Rarity.common])
    off.scout_enabled = False
    await db_session.commit()
    pack = await create_pack(db_session, "scout-off", 100, 1, {Rarity.common: 1.0}, focus_chance=0.4)
    user, headers = await _login(db_session, client, bot_token, 874099)

    ids = {c["id"] for c in (await client.get(f"/api/v1/packs/{pack.id}/focus-collections", headers=headers)).json()}
    assert focus.id in ids and off.id not in ids
    refused = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": off.id})
    assert refused.status_code == 409 and refused.json()["error"]["details"]["reason"] == "focus_unavailable"
    await db_session.refresh(user)
    assert user.balance == 1_000_000
