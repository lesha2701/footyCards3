from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError
from app.models.game import GameSession
from app.models.user import User
from app.services import free_kick_3d_engine as fk
from app.services import game_limits_service, target_range_engine as engine, target_range_service as svc
from app.services.game_config_service import get_config


class _Swipe:
    def __init__(self, dx, dy, curve=0, duration_ms=200):
        self.dx, self.dy, self.curve, self.duration_ms = dx, dy, curve, duration_ms


async def _user(db, telegram_id=9400) -> User:
    user = User(telegram_id=telegram_id, username=f"u{telegram_id}", first_name="T",
                created_at=datetime.now(timezone.utc) - timedelta(days=1))
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _age(db, session_id: int, seconds: float = 5) -> None:
    session = await db.get(GameSession, session_id)
    state = dict(session.server_state)
    back = (datetime.now(timezone.utc) - timedelta(seconds=seconds)).isoformat()
    state["issued_at"] = back
    state["started_at"] = (datetime.now(timezone.utc) - timedelta(seconds=seconds + 60)).isoformat()
    session.server_state = state
    await db.commit()


def test_the_day_layout_is_the_same_for_everyone_and_changes_daily():
    a = engine.day_layout("2026-12-04")
    assert a == engine.day_layout("2026-12-04")
    assert a != engine.day_layout("2026-12-05")
    assert {t["kind"] for t in a} & {"melon", "coffee", "gong", "dummy", "pin", "bin"}


def test_a_shot_into_the_goal_ends_in_the_net_and_the_bar_is_a_target():
    shot = engine.fly(fk.Swipe(0, -200, 0, 150), 80, [], set(), 0)
    assert shot.end == "net" and not shot.hits
    bar = engine.fly(fk.Swipe(0, -300, 0, 150), 80, [], set(), 0)
    assert any(h["kind"] == "crossbar" for h in bar.hits)
    post = engine.fly(fk.Swipe(-56, -322, 0, 150), 80, [], set(), 0)
    assert [h["kind"] for h in post.hits][:1] == ["post"]
    corner = engine.fly(fk.Swipe(-86, -300, 0, 150), 80, [], set(), 0)
    assert [h["kind"] for h in corner.hits][:1] == ["corner"]


def test_bottles_on_the_fence_and_a_pigeon_on_the_roof_are_always_there():
    for day in ("2026-12-05", "2026-12-06", "2026-12-07"):
        layout = engine.day_layout(day)
        bottles = [t for t in layout if t["kind"] == "fence_bottle"]
        assert len(bottles) == 4 and all(abs(t["x"]) > 5.6 for t in bottles)
        assert sum(t["kind"] == "roof_pigeon" for t in layout) == 1
    bottles = [t for t in engine.day_layout("2026-12-05") if t["kind"] == "fence_bottle"]
    shot = engine.fly(fk.Swipe(-168, -380, 0, 120), 94, bottles, {t["id"] for t in bottles}, 0)
    assert [h["kind"] for h in shot.hits][:1] == ["fence_bottle"]

def test_a_swipe_pointed_at_a_target_on_the_screen_reaches_it():
    # The gong (4.6 m right, 13 m away) is seen at a lean of 0.56 from the ball,
    # the near-row dummy (2.1 m left at 9.5 m) at -0.34: swipe that way, the ball gets there.
    for lean, x, z in ((0.56, 4.6, 1.0), (-0.34, -2.1, 4.5)):
        shot = engine.fly(fk.Swipe(round(lean * 300), -300, 0, 150), 94, [], set(), 0)
        reached = next(a[0] for a, b in zip(shot.path, shot.path[1:]) if a[2] >= z > b[2])
        assert abs(reached - x) < 0.35, (lean, reached)

def test_dummies_fall_like_dominoes():
    targets = engine._standing("dummies", -6.0, 1.0, __import__("random").Random(1))
    alive = {t["id"] for t in targets}
    falls = engine.domino_falls(targets, targets[2], alive)
    assert falls == ["dummy3", "dummy4"]


@pytest.mark.asyncio
async def test_a_full_run_pays_by_score_within_the_cap(db_session):
    user = await _user(db_session)
    config = await get_config(db_session)
    out = await svc.start(db_session, user)
    assert out["balls"] == engine.BALLS and out["targets"]
    with pytest.raises(ConflictError):
        await svc.shoot(db_session, user, out["session_id"], _Swipe(0, -300), 1000)
    result = None
    for i in range(30):
        await _age(db_session, out["session_id"])
        result = await svc.shoot(db_session, user, out["session_id"], _Swipe(0, -280, 0, 150), 2000 + i * 3000)
        assert result["path"] and result["ball"] == i + 1
        if result["finished"]:
            break
    assert result["finished"]
    assert result["reward_coins"] == min(config.range_max_coins, result["score"] // config.range_points_per_coin)
    assert result["top"][0]["is_me"]
    info = await svc.info(db_session, user)
    assert info["rewarded_left"] == config.range_daily_limit - 1
    assert info["best_score"] == result["score"]
    with pytest.raises(ConflictError):
        await svc.shoot(db_session, user, out["session_id"], _Swipe(0, -300), 99000)
    limits = game_limits_service.get_remaining_plays(user, config)
    assert limits.target_range == config.hourly_game_limit - 1


@pytest.mark.asyncio
async def test_the_neighbours_window_costs_points_and_the_streak(db_session):
    user = await _user(db_session, 9401)
    state = {"targets": [], "bar_x2": False, "streak": 2, "scoring_shots": 2, "balls": 10, "strike": False}
    shot = engine.Shot(path=[], hits=[{"t": 0.5, "id": "window", "kind": "window"}])
    result = svc._score_hits(state, shot, {"window"})
    assert result["points"] == engine.WINDOW_POINTS and result["anti"]
    assert state["streak"] == 0
    # Two targets with one ball, third scoring shot in a row: ricochet bonus, ×2.
    state = {"targets": [{"id": "melon", "kind": "melon"}, {"id": "gong", "kind": "gong"}], "bar_x2": False,
             "streak": 2, "scoring_shots": 2, "balls": 10, "strike": False}
    shot = engine.Shot(path=[], hits=[{"t": 0.3, "id": "melon", "kind": "melon"}, {"t": 0.5, "id": "gong", "kind": "gong"}])
    result = svc._score_hits(state, shot, {"melon", "gong"})
    assert result["points"] == (30 + 25 + engine.RICOCHET_BONUS) * 2
    assert user.id


def test_chicken_flies_further_for_more_points():
    from app.services import target_range_engine as engine

    _, short = engine.fly_chicken((0.0, 0.32, 3.0), (0.0, 2.0, -8.0))
    _, far = engine.fly_chicken((0.0, 0.32, 3.0), (0.0, 4.0, -22.0))
    assert far > short > 0
    assert engine.chicken_points(far) > engine.chicken_points(short)
    assert engine.chicken_points(1000) == 200


async def _play_out(db, user, session_id: int) -> dict:
    for i in range(30):
        await _age(db, session_id)
        result = await svc.shoot(db, user, session_id, _Swipe(0, -280, 0, 150), 2000 + i * 3000)
        if result["finished"]:
            return result
    raise AssertionError("the run never finished")


@pytest.mark.asyncio
async def test_a_run_bought_for_stars_starts_past_the_hourly_limit_and_pays(db_session):
    user = await _user(db_session, 9402)
    config = await get_config(db_session)
    now = datetime.now(timezone.utc)
    user.range_hourly_attempts = config.hourly_game_limit
    user.range_hour_started_at = now
    user.range_rewarded_attempts_today = 99
    user.range_attempts_reset_at = now
    await db_session.commit()
    with pytest.raises(ConflictError):
        await svc.start(db_session, user)
    product, stars, _, _ = await svc.extra_stars_order(db_session, user)
    assert product == "range_run:1" and stars == config.range_extra_stars == 1
    assert (await svc.validate_extra_stars(db_session, 1))[0]
    await svc.deliver_extra_stars(db_session, user)
    await db_session.commit()
    info = await svc.info(db_session, user)
    assert info["bonus_runs"] == 1 and info["hourly_left"] == 0 and info["retry_after_seconds"] > 0
    first = await svc.start(db_session, user)
    assert first["bonus"] and first["bonus_runs"] == 0
    # Left midway: the bought run comes back and the next start uses it again.
    again = await svc.start(db_session, user)
    assert again["bonus"] and again["bonus_runs"] == 0
    result = await _play_out(db_session, user, again["session_id"])
    assert not result["daily_cap_reached"]
    assert result["reward_coins"] == min(config.range_max_coins, result["score"] // config.range_points_per_coin)
    with pytest.raises(ConflictError):
        await svc.start(db_session, user)


@pytest.mark.asyncio
async def test_a_bought_run_pays_a_run_played_after_the_daily_cap(db_session):
    user = await _user(db_session, 9403)
    user.range_rewarded_attempts_today = 99
    user.range_attempts_reset_at = datetime.now(timezone.utc)
    user.range_bonus_runs = 1
    await db_session.commit()
    out = await svc.start(db_session, user)
    assert not out["bonus"]
    result = await _play_out(db_session, user, out["session_id"])
    assert not result["daily_cap_reached"] and result["bonus_runs"] == 0
    out = await svc.start(db_session, user)
    result = await _play_out(db_session, user, out["session_id"])
    assert result["daily_cap_reached"] and result["reward_coins"] == 0


def test_short_swipes_rise_gently_so_the_low_targets_can_be_hit():
    # The melon on its cone at the near row: a band of swipe lengths, not a sliver.
    melon = engine._t("melon", "melon", 0.0, 0.0, 4.5, 0.27, h=1.02)
    ups = [up for up in range(100, 320, 10)
           if any(h["kind"] == "melon" for h in engine.fly(fk.Swipe(0, -up, 0, 150), 80, [melon], {"melon"}, 0).hits)]
    assert len(ups) >= 10, ups


def test_the_duck_does_not_screen_the_near_row():
    for day in ("2026-12-06", "2026-12-11"):
        duck = next(t for t in engine.day_layout(day) if t["kind"] == "rubber_duck")
        assert abs(duck["x"]) < 0.8


def test_the_bus_counts_only_a_ball_into_its_open_door():
    bus, body = engine._moving("bus", __import__("random").Random(1))
    bus["amp"] = body["amp"] = 0
    caught_x = []
    for dx in range(-200, 200, 6):
        shot = engine.fly(fk.Swipe(dx, -260, 0, 150), 80, [bus, body], {"bus", "bus_body"}, 0)
        if shot.end == "caught":
            caught_x.append(next(a[0] for a, b in zip(shot.path, shot.path[1:]) if a[2] >= -1.9 > b[2]))
    # The drawn doorway is 0.2–0.85 m right of the door target's anchor, not the bus's middle.
    assert caught_x and min(caught_x) > 0.0 and max(caught_x) < 1.0


def test_a_spider_web_hangs_in_a_top_corner_of_the_goal():
    for day in ("2026-12-05", "2026-12-06", "2026-12-07"):
        spider = next(t for t in engine.day_layout(day) if t["kind"] == "spider")
        assert 2.0 < abs(spider["x"]) < fk.GOAL_HALF_WIDTH and spider["y"] < fk.GOAL_HEIGHT
    shot = engine.fly(fk.Swipe(40, -250, 0, 150), 94, [spider], {"spider"}, 0)
    assert [h["kind"] for h in shot.hits][:1] == ["spider"] or spider["x"] < 0
