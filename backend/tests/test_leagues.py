import pytest

import app.core.rate_limit as rate_limit_module
from app.models.league import LeagueTier, UserLeagueRewardClaim
from app.schemas.league import LeagueTierOut, LeagueTierPublicOut


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    # The in-memory rate limiter (app/core/rate_limit.py) is process-global
    # and keyed by numeric user id, but every test gets a fresh DB whose
    # autoincrement ids restart at 1 — without this, this file's tests could
    # both contaminate and be contaminated by other test files' hits on the
    # same low-numbered bucket (e.g. "play_match:1"). Same fix already
    # applied to test_packs.py and test_lineups_matches.py in this repo.
    rate_limit_module._hits.clear()
    yield


async def test_league_tier_and_claim_round_trip(db_session):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, color="#cd7f32", reward_coins=100, sort_order=0)
    db_session.add(tier)
    await db_session.commit()
    await db_session.refresh(tier)

    assert LeagueTierOut.model_validate(tier).reward_pack_id is None

    claim = UserLeagueRewardClaim(user_id=1, league_tier_id=tier.id, reward_coins=100)
    db_session.add(claim)
    await db_session.commit()
    await db_session.refresh(claim)
    assert claim.tier.name == "Дворовая лига"


from sqlalchemy import select

from app.core.exceptions import ConflictError
from app.models.card import UserCard
from app.models.enums import CardSource, NotificationType, Rarity
from app.models.notification import Notification
from app.models.player import Player
from app.models.user import User
from app.services import league_service
from app.services.card_creation import create_user_card
from tests.factories import create_pack, create_player, get_user_by_telegram_id
from tests.utils import telegram_headers


async def _make_user(db_session, telegram_id: int) -> User:
    user = User(telegram_id=telegram_id, balance=500)
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


async def test_sync_grants_single_crossed_tier(db_session):
    tier0 = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=0, sort_order=0)
    tier1 = LeagueTier(name="Городская лига", min_rating=100, reward_coins=50, sort_order=1)
    db_session.add_all([tier0, tier1])
    await db_session.commit()

    user = await _make_user(db_session, 990001)
    user.tactics_rating = 100
    db_session.add(user)
    await db_session.commit()

    granted = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    assert {t.id for t in granted} == {tier0.id, tier1.id}
    await db_session.refresh(user)
    assert user.balance == 550  # 500 + 50 from tier1 (tier0 gives 0)


async def test_sync_is_idempotent(db_session):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=20, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990002)

    first = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()
    second = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    assert len(first) == 1
    assert second == []
    await db_session.refresh(user)
    assert user.balance == 520  # only credited once


async def test_sync_multi_tier_jump_in_one_call(db_session):
    """The retroactive-rollout scenario: a user already far above several
    thresholds gets every tier they qualify for in one call."""
    tiers = [
        LeagueTier(name=f"Лига {i}", min_rating=i * 100, reward_coins=10, sort_order=i)
        for i in range(5)
    ]
    db_session.add_all(tiers)
    await db_session.commit()

    user = await _make_user(db_session, 990003)
    user.arena_rating = 250
    user.tactics_rating = 200
    db_session.add(user)
    await db_session.commit()

    granted = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    # total = 450 -> qualifies for tiers at 0/100/200/300/400 = all 5
    assert len(granted) == 5
    await db_session.refresh(user)
    assert user.balance == 550  # 500 + 5*10


async def test_sync_no_op_when_no_tiers_configured(db_session):
    user = await _make_user(db_session, 990004)
    granted = await league_service.sync_league_rewards_for_user(db_session, user)
    assert granted == []


async def test_sync_grants_pack_reward(db_session):
    pack = await create_pack(db_session, "league-test-pack", price=0, card_count=1, probabilities={Rarity.common: 1.0})
    await create_player(db_session)
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=0, reward_pack_id=pack.id, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990005)
    granted = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    assert len(granted) == 1
    cards = (await db_session.execute(select(UserCard).where(UserCard.owner_id == user.id))).scalars().all()
    assert len(cards) == 1
    assert cards[0].source == CardSource.league_reward


async def test_get_league_status_reports_current_and_next(db_session):
    tier0 = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    tier1 = LeagueTier(name="Городская лига", min_rating=100, sort_order=1)
    db_session.add_all([tier0, tier1])
    await db_session.commit()

    user = await _make_user(db_session, 990006)
    user.tactics_rating = 40
    db_session.add(user)
    await db_session.commit()

    status = await league_service.get_league_status(db_session, user)
    assert status.total_rating == 40
    assert status.current_league.id == tier0.id
    assert status.next_league.id == tier1.id
    assert status.points_to_next == 60


async def test_get_league_status_null_current_when_no_tiers(db_session):
    user = await _make_user(db_session, 990007)
    status = await league_service.get_league_status(db_session, user)
    assert status.current_league is None
    assert status.next_league is None
    assert status.points_to_next is None


async def test_league_is_sticky_and_never_demotes_on_rating_dip(db_session):
    """Once a player's claimed a tier's reward, a later rating drop below
    that tier's threshold must not demote them — league_service.get_league_status
    computes current/next against max(live rating, claimed-tier floor)."""
    tier0 = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    tier1 = LeagueTier(name="Городская лига", min_rating=50, sort_order=1)
    tier2 = LeagueTier(name="Столичная лига", min_rating=100, sort_order=2)
    db_session.add_all([tier0, tier1, tier2])
    await db_session.commit()

    user = await _make_user(db_session, 990012)
    user.tactics_rating = 60  # crosses tier0 and tier1
    db_session.add(user)
    await db_session.commit()

    await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    status_before = await league_service.get_league_status(db_session, user)
    assert status_before.current_league.id == tier1.id

    # Rating regresses below tier1's threshold (e.g. a losing streak).
    user.tactics_rating = 30
    db_session.add(user)
    await db_session.commit()

    status_after = await league_service.get_league_status(db_session, user)
    assert status_after.total_rating == 30
    assert status_after.current_league.id == tier1.id  # still Городская, not demoted to Дворовая
    assert status_after.next_league.id == tier2.id
    assert status_after.points_to_next == 70  # 100 - 30, against the live (lower) rating


async def test_current_league_percent_reports_share_of_eligible_players(db_session):
    tier0 = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    tier1 = LeagueTier(name="Городская лига", min_rating=50, sort_order=1)
    db_session.add_all([tier0, tier1])
    await db_session.commit()

    # 3 players in tier0, 1 in tier1.
    for i, telegram_id in enumerate([990013, 990014, 990015]):
        u = await _make_user(db_session, telegram_id)
        u.tactics_rating = 10
        db_session.add(u)
    high_user = await _make_user(db_session, 990016)
    high_user.tactics_rating = 60
    db_session.add(high_user)
    await db_session.commit()

    status = await league_service.get_league_status(db_session, high_user)
    assert status.current_league.id == tier1.id
    assert status.current_league_percent == 25.0  # 1 of 4 eligible players


async def test_current_league_percent_none_when_no_current_league(db_session):
    tier = LeagueTier(name="Городская лига", min_rating=100, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990017)
    status = await league_service.get_league_status(db_session, user)
    assert status.current_league is None
    assert status.current_league_percent is None


async def test_status_reports_unseen_reward_after_sync(db_session):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=50, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990008)
    await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    status = await league_service.get_league_status(db_session, user)
    assert len(status.unseen_rewards) == 1
    assert status.unseen_rewards[0].tier_name == "Дворовая лига"
    assert status.unseen_rewards[0].reward_coins == 50


async def test_mark_rewards_seen_clears_unseen_list_and_is_idempotent(db_session):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=50, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990009)
    await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    count = await league_service.mark_rewards_seen(db_session, user)
    await db_session.commit()
    assert count == 1

    status = await league_service.get_league_status(db_session, user)
    assert status.unseen_rewards == []

    # Calling again with nothing new pending finds nothing to mark.
    second_count = await league_service.mark_rewards_seen(db_session, user)
    await db_session.commit()
    assert second_count == 0


async def test_ack_league_rewards_endpoint(client, db_session, bot_token):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=25, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    headers = telegram_headers(990011, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)
    user = await get_user_by_telegram_id(db_session, 990011)
    await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    status_resp = await client.get("/api/v1/leagues/status", headers=headers)
    assert len(status_resp.json()["unseen_rewards"]) == 1

    ack_resp = await client.post("/api/v1/leagues/claims/ack", headers=headers)
    assert ack_resp.status_code == 200
    assert ack_resp.json()["unseen_rewards"] == []

    status_resp_after = await client.get("/api/v1/leagues/status", headers=headers)
    assert status_resp_after.json()["unseen_rewards"] == []


async def test_arena_match_triggers_league_reward_via_api(client, db_session, bot_token):
    """Uses the same lineup-setup + play-to-completion pattern as
    test_lineups_matches.py's test_full_match_loop_finishes_and_credits_once
    (see _build_full_squad/_play_to_completion there). A min_rating=0 tier
    is claimed on the very first call regardless of win/loss/draw — even a
    loss only clamps arena_rating back down to 0, which still satisfies
    min_rating <= 0 — so this test doesn't need to control the match's
    random outcome to be deterministic."""
    from app.services.lineup_service import FORMATION_SLOTS

    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=25, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    headers = telegram_headers(990010, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)
    user = await get_user_by_telegram_id(db_session, 990010)

    slots = []
    for slot in FORMATION_SLOTS:
        player = await create_player(db_session, rating=80, position=slot.ideal_position)
        card = await create_user_card(db_session, user.id, player.id, CardSource.seed)
        await db_session.commit()
        slots.append({"slot_code": slot.code, "user_card_id": card.id})
    await client.put("/api/v1/lineups/active", headers=headers, json={"slots": slots})

    resp = await client.post("/api/v1/matches/play", headers=headers, json={"difficulty": "medium"})
    assert resp.status_code == 200
    match = resp.json()
    guard = 0
    action_by_kind = {
        "attack": "shoot", "defense": "tackle", "breakaway": "strike",
        "halftime": "keep_style", "late_call": "hold", "penalty": "auto",
    }
    while match["status"] == "in_progress":
        guard += 1
        assert guard < 30
        action = action_by_kind[match["pending_moment"]["kind"]]
        resp = await client.post(f"/api/v1/matches/{match['id']}/act", headers=headers, json={"action": action})
        assert resp.status_code == 200
        match = resp.json()

    notifications = (await client.get("/api/v1/notifications", headers=headers)).json()
    assert any(n["type"] == "league_promoted" for n in notifications)


async def test_get_leagues_endpoint_lists_tiers_in_order(client, db_session, bot_token):
    tier_hi = LeagueTier(name="Высшая лига", min_rating=500, sort_order=1)
    tier_lo = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    db_session.add_all([tier_hi, tier_lo])
    await db_session.commit()

    headers = telegram_headers(990020, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)

    resp = await client.get("/api/v1/leagues", headers=headers)
    assert resp.status_code == 200
    names = [t["name"] for t in resp.json()]
    assert names == ["Дворовая лига", "Высшая лига"]


async def test_get_league_status_endpoint(client, db_session, bot_token):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    headers = telegram_headers(990021, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)

    resp = await client.get("/api/v1/leagues/status", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_rating"] == 0
    assert body["current_league"]["name"] == "Дворовая лига"


async def test_league_rating_ranking_metric(client, db_session, bot_token):
    headers_a = telegram_headers(990022, bot_token)
    await client.post("/api/v1/auth/session", headers=headers_a)
    user_a = await get_user_by_telegram_id(db_session, 990022)
    user_a.arena_rating = 10
    user_a.tactics_rating = 5
    db_session.add(user_a)
    await db_session.commit()

    resp = await client.get("/api/v1/leaderboard/ranking?metric=league_rating", headers=headers_a)
    assert resp.status_code == 200
    body = resp.json()
    assert body["me"]["value"] == 15


async def _admin_auth(client, bot_token):
    admin_headers = telegram_headers(999000001, bot_token)  # matches ADMIN_TELEGRAM_IDS in conftest
    session_resp = await client.post("/api/v1/auth/session", headers=admin_headers)
    return {"Authorization": f"Bearer {session_resp.json()['admin_token']}"}


async def test_admin_league_tier_crud(client, db_session, bot_token):
    auth = await _admin_auth(client, bot_token)

    create_resp = await client.post(
        "/api/v1/admin/leagues", headers=auth,
        json={"name": "Дворовая лига", "min_rating": 0, "color": "#cd7f32", "reward_coins": 50},
    )
    assert create_resp.status_code == 200
    tier_id = create_resp.json()["id"]

    list_resp = await client.get("/api/v1/admin/leagues", headers=auth)
    assert list_resp.status_code == 200
    assert any(t["id"] == tier_id for t in list_resp.json())

    update_resp = await client.put(f"/api/v1/admin/leagues/{tier_id}", headers=auth, json={"reward_coins": 75})
    assert update_resp.status_code == 200
    assert update_resp.json()["reward_coins"] == 75

    delete_resp = await client.delete(f"/api/v1/admin/leagues/{tier_id}", headers=auth)
    assert delete_resp.status_code == 204

    list_after = await client.get("/api/v1/admin/leagues", headers=auth)
    assert not any(t["id"] == tier_id for t in list_after.json())


async def test_upload_and_remove_league_tier_image(client, db_session, bot_token):
    auth = await _admin_auth(client, bot_token)
    create_resp = await client.post(
        "/api/v1/admin/leagues", headers=auth, json={"name": "Дворовая лига", "min_rating": 0},
    )
    tier_id = create_resp.json()["id"]

    upload_resp = await client.post(
        f"/api/v1/admin/leagues/{tier_id}/image", headers=auth,
        files={"file": ("badge.png", b"\x89PNG\r\n\x1a\nfake-bytes", "image/png")},
    )
    assert upload_resp.status_code == 200
    image_path = upload_resp.json()["image_path"]
    assert image_path is not None
    assert image_path.startswith("leagues/uploads/")

    list_resp = await client.get("/api/v1/admin/leagues", headers=auth)
    assert next(t for t in list_resp.json() if t["id"] == tier_id)["image_path"] == image_path

    remove_resp = await client.delete(f"/api/v1/admin/leagues/{tier_id}/image", headers=auth)
    assert remove_resp.status_code == 200
    assert remove_resp.json()["image_path"] is None


async def test_non_admin_cannot_manage_leagues(client, db_session, bot_token):
    headers = telegram_headers(990030, bot_token)
    await client.post("/api/v1/auth/session", headers=headers)

    resp = await client.post(
        "/api/v1/admin/leagues", headers=headers, json={"name": "X", "min_rating": 0},
    )
    assert resp.status_code in (401, 403)


async def test_backfill_rewards_reaches_multiple_users_and_is_idempotent(client, db_session, bot_token):
    auth = await _admin_auth(client, bot_token)

    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=20, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    headers_a = telegram_headers(990031, bot_token)
    await client.post("/api/v1/auth/session", headers=headers_a)
    headers_b = telegram_headers(990032, bot_token)
    await client.post("/api/v1/auth/session", headers=headers_b)

    first = await client.post("/api/v1/admin/leagues/backfill-rewards", headers=auth)
    assert first.status_code == 200
    assert first.json()["rewarded_count"] >= 2

    second = await client.post("/api/v1/admin/leagues/backfill-rewards", headers=auth)
    assert second.json()["rewarded_count"] == 0


async def test_blocked_user_gets_claim_row_but_no_coins_or_pack(db_session):
    """`game_rewards_blocked` is an admin anti-abuse flag that stops a user
    earning game rewards. League rating is derived 100% from those same game
    modes, so league rewards have to honor it too — but the tier is still
    marked as claimed, otherwise lifting the flag later would pay it out a
    second time."""
    pack = await create_pack(db_session, "league-blocked-pack", price=0, card_count=1, probabilities={Rarity.common: 1.0})
    await create_player(db_session)
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=50, reward_pack_id=pack.id, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990040)
    user.game_rewards_blocked = True
    db_session.add(user)
    await db_session.commit()

    granted = await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    assert [t.id for t in granted] == [tier.id]
    await db_session.refresh(user)
    assert user.balance == 500  # unchanged — no coins credited

    cards = (await db_session.execute(select(UserCard).where(UserCard.owner_id == user.id))).scalars().all()
    assert cards == []

    claims = (
        await db_session.execute(select(UserLeagueRewardClaim).where(UserLeagueRewardClaim.user_id == user.id))
    ).scalars().all()
    assert len(claims) == 1
    assert claims[0].league_tier_id == tier.id
    assert claims[0].reward_coins == 0  # snapshot of what was actually granted
    assert claims[0].reward_pack_id is None

    # The promotion itself is still announced (same shape as tactico/match
    # finishes, which notify a blocked user about the result with reward 0),
    # just without the reward mention.
    notifications = (
        await db_session.execute(select(Notification).where(Notification.user_id == user.id))
    ).scalars().all()
    assert len(notifications) == 1
    assert notifications[0].type == NotificationType.league_promoted
    assert "монет" not in notifications[0].body


async def test_blocked_user_reclaim_after_unblock_does_not_double_pay(db_session):
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=50, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    user = await _make_user(db_session, 990041)
    user.game_rewards_blocked = True
    db_session.add(user)
    await db_session.commit()

    await league_service.sync_league_rewards_for_user(db_session, user)
    await db_session.commit()

    user.game_rewards_blocked = False
    db_session.add(user)
    await db_session.commit()

    assert await league_service.sync_league_rewards_for_user(db_session, user) == []
    await db_session.refresh(user)
    assert user.balance == 500


async def test_backfill_locks_every_user_row_before_granting(client, db_session, bot_token, monkeypatch):
    import app.routers.admin_leagues as admin_leagues

    auth = await _admin_auth(client, bot_token)
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=20, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    for telegram_id in (990042, 990043):
        await client.post("/api/v1/auth/session", headers=telegram_headers(telegram_id, bot_token))

    locked_ids: list[int] = []
    real_lock = admin_leagues.lock_user_for_update

    async def spy_lock(db, user_id):
        locked_ids.append(user_id)
        return await real_lock(db, user_id)

    monkeypatch.setattr(admin_leagues, "lock_user_for_update", spy_lock)

    resp = await client.post("/api/v1/admin/leagues/backfill-rewards", headers=auth)
    assert resp.status_code == 200

    granted_user_ids = (
        await db_session.execute(select(UserLeagueRewardClaim.user_id).where(UserLeagueRewardClaim.league_tier_id == tier.id))
    ).scalars().all()
    assert set(granted_user_ids)
    # Every user whose coins were touched was locked first.
    assert set(granted_user_ids) <= set(locked_ids)


async def test_backfill_commits_per_batch_and_is_resumable(client, db_session, bot_token, monkeypatch):
    """A mid-run failure must not roll back the users already processed —
    that's the point of committing per batch. The remaining users are picked
    up by simply re-running the (idempotent) endpoint."""
    import app.routers.admin_leagues as admin_leagues

    auth = await _admin_auth(client, bot_token)
    tier = LeagueTier(name="Дворовая лига", min_rating=0, reward_coins=20, sort_order=0)
    db_session.add(tier)
    await db_session.commit()

    for telegram_id in (990044, 990045, 990046):
        await client.post("/api/v1/auth/session", headers=telegram_headers(telegram_id, bot_token))

    monkeypatch.setattr(admin_leagues, "_BACKFILL_BATCH_SIZE", 2)

    calls = {"n": 0}
    real_sync = league_service.sync_league_rewards_for_user

    async def failing_sync(db, user, **kwargs):
        calls["n"] += 1
        if calls["n"] == 3:
            raise ConflictError("simulated concurrent grant conflict")
        return await real_sync(db, user, **kwargs)

    monkeypatch.setattr(admin_leagues.league_service, "sync_league_rewards_for_user", failing_sync)

    resp = await client.post("/api/v1/admin/leagues/backfill-rewards", headers=auth)
    assert resp.status_code == 409

    # First batch of 2 was committed before the failure in the second batch.
    claims_after_failure = (
        await db_session.execute(select(UserLeagueRewardClaim.user_id))
    ).scalars().all()
    assert len(claims_after_failure) == 2

    monkeypatch.setattr(admin_leagues.league_service, "sync_league_rewards_for_user", real_sync)
    resume = await client.post("/api/v1/admin/leagues/backfill-rewards", headers=auth)
    assert resume.status_code == 200
    assert resume.json()["rewarded_count"] == 2  # only the two users left unprocessed

    claims_after_resume = (
        await db_session.execute(select(UserLeagueRewardClaim.user_id))
    ).scalars().all()
    assert len(claims_after_resume) == 4  # admin + 3 players, each exactly once


async def test_current_league_percent_counts_sticky_floor_and_bands(db_session):
    tier0 = LeagueTier(name="Дворовая лига", min_rating=0, sort_order=0)
    tier1 = LeagueTier(name="Городская лига", min_rating=50, sort_order=1)
    tier2 = LeagueTier(name="Областная лига", min_rating=100, sort_order=2)
    db_session.add_all([tier0, tier1, tier2])
    await db_session.commit()

    low = await _make_user(db_session, 990031)        # 10 → tier0
    mid = await _make_user(db_session, 990032)        # 70 → tier1
    mid.tactics_rating = 70
    dipped = await _make_user(db_session, 990033)     # 20 now, but claimed tier2 → stays in tier2
    dipped.tactics_rating = 20
    top = await _make_user(db_session, 990034)        # 150 → tier2
    top.tactics_rating = 150
    banned = await _make_user(db_session, 990035)     # not counted
    banned.tactics_rating = 150
    banned.is_banned = True
    low.tactics_rating = 10
    db_session.add_all([low, mid, dipped, top, banned])
    await db_session.flush()
    db_session.add(UserLeagueRewardClaim(user_id=dipped.id, league_tier_id=tier2.id, reward_coins=0))
    await db_session.commit()

    assert (await league_service.get_league_status(db_session, top)).current_league_percent == 50.0
    assert (await league_service.get_league_status(db_session, mid)).current_league_percent == 25.0
    assert (await league_service.get_league_status(db_session, low)).current_league_percent == 25.0
