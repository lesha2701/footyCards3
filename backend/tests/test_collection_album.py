from sqlalchemy import func, select

from app.models.card import UserCard
from app.models.card_collection import CardCollection, UserCollectionReward
from app.models.enums import CardSource, Rarity
from app.services.card_creation import create_user_card
from tests.factories import create_pack, create_player, get_user_by_telegram_id
from tests.utils import telegram_headers


async def _register(client, db_session, telegram_id, bot_token):
    headers = telegram_headers(telegram_id, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)
    user = await get_user_by_telegram_id(db_session, telegram_id)
    return user, headers


async def _admin_headers(client, bot_token):
    headers = telegram_headers(999000001, bot_token)
    resp = await client.post("/api/v1/auth/session", headers=headers)
    admin_token = resp.json()["admin_token"]
    return {"Authorization": f"Bearer {admin_token}"}


async def test_album_overview_lists_active_collections_with_progress(client, db_session, bot_token):
    user, headers = await _register(client, db_session, 880020, bot_token)

    collection = CardCollection(name="Overview Set", is_active=True, reward_coins=100)
    db_session.add(collection)
    await db_session.flush()

    owned_player = await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    await create_user_card(db_session, user.id, owned_player.id, CardSource.seed)
    await db_session.commit()

    resp = await client.get("/api/v1/collection/album", headers=headers)
    assert resp.status_code == 200
    entry = next(c for c in resp.json()["collections"] if c["id"] == collection.id)
    assert entry["owned_count"] == 1
    assert entry["total_count"] == 2
    assert entry["is_complete"] is False
    assert entry["reward_coins"] == 100
    assert entry["reward_claimed"] is False


async def test_album_overview_includes_other_players_bucket(client, db_session, bot_token):
    _, headers = await _register(client, db_session, 880021, bot_token)
    await create_player(db_session, rarity=Rarity.common)  # collection_id=None by default

    resp = await client.get("/api/v1/collection/album", headers=headers)
    assert resp.status_code == 200
    ids = [c["id"] for c in resp.json()["collections"]]
    assert -1 in ids


async def test_album_detail_shows_missing_players_without_card_data(client, db_session, bot_token):
    _, headers = await _register(client, db_session, 880022, bot_token)

    collection = CardCollection(name="Detail Set", is_active=True)
    db_session.add(collection)
    await db_session.flush()
    missing_player = await create_player(
        db_session, rarity=Rarity.common, collection_id=collection.id, display_name="Missing Guy"
    )
    await db_session.commit()

    resp = await client.get(f"/api/v1/collection/album/{collection.id}", headers=headers)
    assert resp.status_code == 200
    slot = next(s for s in resp.json()["players"] if s["player"]["id"] == missing_player.id)
    assert slot["owned"] is False
    assert slot["card"] is None
    assert slot["player"]["display_name"] == "Missing Guy"


async def test_album_search_filters_players_in_detail(client, db_session, bot_token):
    _, headers = await _register(client, db_session, 880023, bot_token)

    collection = CardCollection(name="Search Set", is_active=True)
    db_session.add(collection)
    await db_session.flush()
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id, display_name="Findme Player")
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id, display_name="Other Player")
    await db_session.commit()

    resp = await client.get(f"/api/v1/collection/album/{collection.id}?search=findme", headers=headers)
    assert resp.status_code == 200
    names = [s["player"]["display_name"] for s in resp.json()["players"]]
    assert names == ["Findme Player"]


async def test_album_search_filters_collections_in_overview(client, db_session, bot_token):
    _, headers = await _register(client, db_session, 880024, bot_token)

    collection_a = CardCollection(name="Alpha Set", is_active=True)
    collection_b = CardCollection(name="Beta Set", is_active=True)
    db_session.add_all([collection_a, collection_b])
    await db_session.flush()
    await create_player(db_session, rarity=Rarity.common, collection_id=collection_a.id, display_name="Unique Match Name")
    await create_player(db_session, rarity=Rarity.common, collection_id=collection_b.id, display_name="Nothing Related")
    await db_session.commit()

    resp = await client.get("/api/v1/collection/album", headers=headers, params={"search": "unique match"})
    assert resp.status_code == 200
    ids = [c["id"] for c in resp.json()["collections"]]
    assert collection_a.id in ids
    assert collection_b.id not in ids


async def test_pack_open_completes_collection_grants_reward_once(client, db_session, bot_token):
    collection = CardCollection(name="Solo Set", is_active=True, reward_coins=150)
    db_session.add(collection)
    await db_session.flush()

    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    pack = await create_pack(db_session, "solo-pack", price=0, card_count=1, probabilities={Rarity.common: 1.0})

    user, headers = await _register(client, db_session, 880001, bot_token)
    balance_before = user.balance

    resp = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["collection_rewards"]) == 1
    grant = body["collection_rewards"][0]
    assert grant["collection_id"] == collection.id
    assert grant["reward_coins"] == 150

    await db_session.refresh(user)
    assert user.balance == balance_before + 150

    rows = (
        await db_session.execute(select(UserCollectionReward).where(UserCollectionReward.user_id == user.id))
    ).scalars().all()
    assert len(rows) == 1

    # A second pack yielding the same (already-owned) player must not re-grant.
    pack2 = await create_pack(db_session, "solo-pack-2", price=0, card_count=1, probabilities={Rarity.common: 1.0})
    resp2 = await client.post(f"/api/v1/packs/{pack2.id}/open", headers=headers, json={})
    assert resp2.status_code == 200
    assert resp2.json()["collection_rewards"] == []

    await db_session.refresh(user)
    assert user.balance == balance_before + 150


async def test_collection_reward_grants_bonus_pack(client, db_session, bot_token):
    await create_player(db_session, rarity=Rarity.common)  # sole common player -> deterministic bonus roll
    bonus_pack = await create_pack(
        db_session, "bonus-reward-pack", price=0, card_count=2, probabilities={Rarity.common: 1.0}
    )

    collection = CardCollection(name="Reward Set", is_active=True, reward_coins=0, reward_pack_id=bonus_pack.id)
    db_session.add(collection)
    await db_session.flush()

    await create_player(db_session, rarity=Rarity.rare, collection_id=collection.id)
    trigger_pack = await create_pack(db_session, "trigger-pack", price=0, card_count=1, probabilities={Rarity.rare: 1.0})
    await db_session.commit()

    user, headers = await _register(client, db_session, 880002, bot_token)

    resp = await client.post(f"/api/v1/packs/{trigger_pack.id}/open", headers=headers, json={})
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["collection_rewards"]) == 1
    grant = body["collection_rewards"][0]
    assert grant["granted_pack"] is not None
    assert len(grant["granted_pack"]["cards"]) == 2

    total_cards = (
        await db_session.execute(select(func.count(UserCard.id)).where(UserCard.owner_id == user.id))
    ).scalar_one()
    assert total_cards == 3  # 1 from the trigger pack + 2 from the bonus pack


async def test_trade_accept_completes_collection_for_receiver(client, db_session, bot_token, trade_guards_off):
    sender, sender_headers = await _register(client, db_session, 880010, bot_token)
    receiver, receiver_headers = await _register(client, db_session, 880011, bot_token)

    collection = CardCollection(name="Trade Set", is_active=True, reward_coins=75)
    db_session.add(collection)
    await db_session.flush()

    target_player = await create_player(db_session, rarity=Rarity.rare, collection_id=collection.id)
    sender_card = await create_user_card(db_session, sender.id, target_player.id, CardSource.seed)
    await db_session.commit()

    create_resp = await client.post(
        "/api/v1/trades/offers", headers=sender_headers,
        json={"receiver_id": receiver.id, "offered_card_ids": [sender_card.id], "requested_card_ids": []},
    )
    assert create_resp.status_code == 200
    offer_id = create_resp.json()["id"]

    receiver_balance_before = receiver.balance
    accept_resp = await client.post(f"/api/v1/trades/offers/{offer_id}/accept", headers=receiver_headers)
    assert accept_resp.status_code == 200

    await db_session.refresh(receiver)
    assert receiver.balance == receiver_balance_before + 75

    rows = (
        await db_session.execute(select(UserCollectionReward).where(UserCollectionReward.user_id == receiver.id))
    ).scalars().all()
    assert len(rows) == 1
    assert rows[0].collection_id == collection.id


async def test_admin_bulk_set_collection_players(client, db_session, bot_token):
    headers = await _admin_headers(client, bot_token)

    collection_a = CardCollection(name="Set A", is_active=True)
    db_session.add(collection_a)
    await db_session.flush()

    p1 = await create_player(db_session, rarity=Rarity.common, collection_id=collection_a.id)
    p2 = await create_player(db_session, rarity=Rarity.common, collection_id=collection_a.id)
    p3 = await create_player(db_session, rarity=Rarity.common)
    await db_session.commit()

    resp = await client.put(
        f"/api/v1/admin/card-collections/{collection_a.id}/players", headers=headers,
        json={"player_ids": [p2.id, p3.id]},
    )
    assert resp.status_code == 200
    ids = {p["id"] for p in resp.json()}
    assert ids == {p2.id, p3.id}

    await db_session.refresh(p1)
    await db_session.refresh(p2)
    await db_session.refresh(p3)
    assert p1.collection_id is None
    assert p2.collection_id == collection_a.id
    assert p3.collection_id == collection_a.id


async def test_admin_bulk_set_collection_players_rejects_unknown_player_id(client, db_session, bot_token):
    headers = await _admin_headers(client, bot_token)
    collection = CardCollection(name="Set C", is_active=True)
    db_session.add(collection)
    await db_session.commit()

    resp = await client.put(
        f"/api/v1/admin/card-collections/{collection.id}/players", headers=headers,
        json={"player_ids": [999999]},
    )
    assert resp.status_code == 404


async def test_collection_reward_grants_a_badge(client, db_session, bot_token):
    from app.models.badge import UserBadge
    from tests.factories import create_badge

    badge = await create_badge(db_session, name="Клуб Центурионов", icon="🏛️")
    collection = CardCollection(name="Badge Set", is_active=True, reward_coins=0, reward_badge_id=badge.id)
    db_session.add(collection)
    await db_session.flush()
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    pack = await create_pack(db_session, "badge-set-pack", price=0, card_count=1, probabilities={Rarity.common: 1.0})
    user, headers = await _register(client, db_session, 880021, bot_token)

    assert (await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})).status_code == 200
    owned = (await db_session.execute(
        select(UserBadge).where(UserBadge.user_id == user.id, UserBadge.badge_id == badge.id)
    )).scalars().all()
    assert len(owned) == 1


async def test_album_marks_who_completed_the_collection_first(client, db_session, bot_token):
    """«Первым собрал коллекцию»: the earliest completion reward, shown to
    everyone in the album (is_you for that player only)."""
    collection = CardCollection(name="First Set", is_active=True, reward_coins=10)
    db_session.add(collection)
    await db_session.flush()
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)

    first, first_headers = await _register(client, db_session, 880101, bot_token)
    second, second_headers = await _register(client, db_session, 880102, bot_token)
    detail = (await client.get(f"/api/v1/collection/album/{collection.id}", headers=first_headers)).json()
    assert detail["first_collector"] is None

    for slug, headers in (("first-a", first_headers), ("first-b", second_headers)):
        pack = await create_pack(db_session, slug, price=0, card_count=1, probabilities={Rarity.common: 1.0})
        assert (await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})).status_code == 200

    mine = (await client.get(f"/api/v1/collection/album/{collection.id}", headers=first_headers)).json()["first_collector"]
    theirs = (await client.get(f"/api/v1/collection/album/{collection.id}", headers=second_headers)).json()["first_collector"]
    assert mine["is_you"] is True and theirs["is_you"] is False
    assert theirs["name"] == mine["name"] == first.full_display_name()
    overview = (await client.get("/api/v1/collection/album", headers=first_headers)).json()
    assert next(c for c in overview["collections"] if c["id"] == collection.id)["first_collector"]["is_you"] is True


async def test_coming_soon_cards_keep_the_collection_open(client, db_session, bot_token):
    """«Скоро» (Player.coming_soon): an announced, not yet released card still
    counts in the album, so owning every released one doesn't complete the
    collection nor grant its reward."""
    collection = CardCollection(name="Big Heart Set", is_active=True, reward_coins=3000)
    db_session.add(collection)
    await db_session.flush()
    await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    soon = await create_player(db_session, rarity=Rarity.common, collection_id=collection.id)
    soon.is_active, soon.is_pack_droppable, soon.coming_soon = False, False, True
    pack = await create_pack(db_session, "soon-pack", price=0, card_count=1, probabilities={Rarity.common: 1.0})
    await db_session.commit()

    user, headers = await _register(client, db_session, 880090, bot_token)
    resp = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})
    assert resp.status_code == 200
    assert resp.json()["collection_rewards"] == []

    album = (await client.get("/api/v1/collection/album", headers=headers)).json()
    entry = next(c for c in album["collections"] if c["id"] == collection.id)
    assert (entry["owned_count"], entry["total_count"], entry["is_complete"]) == (1, 2, False)
    detail = (await client.get(f"/api/v1/collection/album/{collection.id}", headers=headers)).json()
    slot = next(p for p in detail["players"] if p["player"]["id"] == soon.id)
    assert slot["owned"] is False and slot["player"]["coming_soon"] is True


async def test_limited_collection_drops_until_its_end_then_is_an_archive(client, db_session, bot_token):
    """A limited-time collection (CardCollection.available_until) drops from
    packs and shows «выпадает до …» while it runs; after the end its cards
    drop no more and the album keeps it as an archive."""
    from datetime import timedelta

    from app.models.mixins import utcnow

    collection = CardCollection(name="Comics Set", is_active=True, available_until=utcnow() + timedelta(days=3))
    db_session.add(collection)
    await db_session.flush()
    limited = await create_player(db_session, rarity=Rarity.epic, collection_id=collection.id)
    pack = await create_pack(db_session, "limited-pack", price=0, card_count=1, probabilities={Rarity.epic: 1.0})
    await db_session.commit()

    user, headers = await _register(client, db_session, 880091, bot_token)
    resp = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})
    assert resp.status_code == 200
    assert resp.json()["cards"][0]["card"]["player"]["id"] == limited.id
    entry = next(c for c in (await client.get("/api/v1/collection/album", headers=headers)).json()["collections"]
                 if c["id"] == collection.id)
    assert entry["available_until"] and entry["archived"] is False

    collection.available_until = utcnow() - timedelta(minutes=1)
    other = await create_player(db_session, rarity=Rarity.epic)
    await db_session.commit()
    resp = await client.post(f"/api/v1/packs/{pack.id}/open", headers=headers, json={})
    assert resp.status_code == 200
    assert resp.json()["cards"][0]["card"]["player"]["id"] == other.id
    entry = next(c for c in (await client.get("/api/v1/collection/album", headers=headers)).json()["collections"]
                 if c["id"] == collection.id)
    assert entry["available_until"] is None and entry["archived"] is True
    detail = (await client.get(f"/api/v1/collection/album/{collection.id}", headers=headers)).json()
    assert detail["archived"] is True
