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
    focus = await _collection(db_session, "Скауты B", [Rarity.common])
    pack = await create_pack(db_session, "scout-b", 100, 3, {Rarity.rare: 1.0}, focus_chance=1.0)
    user, headers = await _login(db_session, client, bot_token, 874002)

    opened = await client.post(f"/api/v1/packs/{pack.id}/open-bulk", headers=headers,
                               json={"quantity": 2, "focus_collection_id": focus.id})
    assert opened.status_code == 200, opened.text
    rows = await _collection_of_cards(db_session, user.id)
    assert len(rows) == 6 and all(rarity == Rarity.rare and cid != focus.id for cid, rarity in rows)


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

    listed = (await client.get("/api/v1/packs/focus-collections", headers=headers)).json()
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
    progress = next(c for c in (await client.get("/api/v1/packs/focus-collections", headers=headers)).json()
                    if c["id"] == focus.id)
    assert progress["owned"] in (0, 1)


async def test_a_regular_pack_ignores_the_field(client, db_session, bot_token):
    await create_player(db_session, rarity=Rarity.common)
    focus = await _collection(db_session, "Скауты D", [Rarity.common])
    pack = await create_pack(db_session, "plain-d", 100, 2, {Rarity.common: 1.0})
    user, headers = await _login(db_session, client, bot_token, 874004)
    opened = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={"focus_collection_id": focus.id})
    assert opened.status_code == 200, opened.text
