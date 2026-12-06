"""«Мимолёт» — the football shooting gallery (physics: target_range_engine).

A run is `BALLS` kicks at the day's yard (the same targets for everyone,
target_range_engine.day_layout) plus a run's own rare guests (the golden
duck, the drone). Every swipe is flown here; the client gets the path and
the hits to play back — nothing it says about an outcome is believed. The
only client number used is its run clock (to place the moving targets),
clamped to what the server's own clock allows.

Scoring: each target's points; two targets with one ball +RICOCHET_BONUS;
scoring shots in a row ×1.5 then ×2; hitting the cat, the pigeon or the
neighbour's window costs points and the streak. A finished run pays
score // `range_points_per_coin` coins up to `range_max_coins` — the first
`range_daily_limit` runs a day (+ club pass); later runs still count for
the day's leaderboard.

A run bought for Telegram Stars (`range_extra_stars`, no cap on how many) goes
to `range_bonus_runs`: it starts past the hourly limit, or pays a run played
after the daily cap; a bought run abandoned midway comes back to the bank.
"""
import random
from datetime import datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import app_timezone, ensure_aware, local_today
from app.models.card import UserCard
from app.models.enums import GameSessionStatus, GameType, TransactionType
from app.models.game import GameSession
from app.models.player import Player
from app.models.user import User
from app.services import free_kick_3d_engine as fk
from app.services import target_range_engine as engine
from app.services.club_pass_service import extra_rewarded_attempts
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, lock_user_for_update

MIN_KICK_MS = 350
CLOCK_SLACK_S = 1.0
LEADERBOARD_SIZE = 20


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_daily_reset(db: AsyncSession, user: User) -> None:
    reset_day = local_today(user.range_attempts_reset_at) if user.range_attempts_reset_at else None
    if reset_day != local_today():
        user.range_rewarded_attempts_today = 0
        user.range_attempts_reset_at = _now()
        db.add(user)


def _hour_window(user: User, now: datetime) -> tuple[int, int]:
    """(attempts used this hour, seconds until the hour resets)."""
    started = user.range_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        return 0, 0
    return user.range_hourly_attempts, max(0, int((timedelta(hours=1) - (now - ensure_aware(started))).total_seconds()))


def _take_hourly_attempt(db: AsyncSession, user: User, limit: int) -> None:
    now = _now()
    started = user.range_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        user.range_hourly_attempts = 0
        user.range_hour_started_at = now
    if user.range_hourly_attempts >= limit:
        remaining = timedelta(hours=1) - (now - ensure_aware(user.range_hour_started_at))
        raise ConflictError(
            "Hourly play limit reached for this game",
            details={"hourly_limit": limit, "retry_after_seconds": max(0, int(remaining.total_seconds()))},
        )
    user.range_hourly_attempts += 1
    db.add(user)


async def _cap(db: AsyncSession, user: User, config, claim: bool) -> int:
    return config.range_daily_limit + await extra_rewarded_attempts(
        db, user.id, config, game="target_range",
        used=user.range_rewarded_attempts_today if claim else None,
        base=config.range_daily_limit if claim else None,
    )


def _used_today(user: User) -> int:
    if not user.range_attempts_reset_at or local_today(user.range_attempts_reset_at) != local_today():
        return 0
    return user.range_rewarded_attempts_today


async def _shooter(db: AsyncSession, user_id: int) -> tuple[str | None, int]:
    """The player's best card takes the kicks (its rating: a touch more power and curl)."""
    row = (await db.execute(
        select(Player.display_name, Player.rating)
        .join(UserCard, UserCard.player_id == Player.id)
        .where(UserCard.owner_id == user_id)
        .order_by(Player.rating.desc())
        .limit(1)
    )).first()
    return (row[0], int(row[1])) if row else (None, 75)


def _day_start_utc() -> datetime:
    return datetime.combine(local_today(), time.min, tzinfo=app_timezone()).astimezone(timezone.utc)


async def _leaderboard(db: AsyncSession, user: User) -> tuple[list[dict], int | None]:
    best = func.max(GameSession.score).label("best")
    rows = (await db.execute(
        select(GameSession.user_id, best)
        .where(
            GameSession.game_type == GameType.target_range, GameSession.status == GameSessionStatus.won,
            GameSession.finished_at >= _day_start_utc(),
        )
        .group_by(GameSession.user_id)
        .order_by(best.desc(), GameSession.user_id)
    )).all()
    my_best = next((int(r.best) for r in rows if r.user_id == user.id), None)
    top_rows = rows[:LEADERBOARD_SIZE]
    users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_([r.user_id for r in top_rows])))).scalars()}
    top = [
        {"rank": i + 1, "name": users[r.user_id].full_display_name(), "score": int(r.best), "is_me": r.user_id == user.id}
        for i, r in enumerate(top_rows) if r.user_id in users
    ]
    return top, my_best


async def info(db: AsyncSession, user: User) -> dict:
    config = await get_config(db)
    cap = await _cap(db, user, config, claim=False)
    top, my_best = await _leaderboard(db, user)
    name, rating = await _shooter(db, user.id)
    used, wait = _hour_window(user, _now())
    return {
        "hourly_limit": config.hourly_game_limit, "hourly_left": max(0, config.hourly_game_limit - used),
        "retry_after_seconds": wait if used >= config.hourly_game_limit else 0,
        "bonus_runs": user.range_bonus_runs, "extra_stars": config.range_extra_stars,
        "balls": engine.BALLS, "daily_limit": cap, "rewarded_left": max(0, cap - _used_today(user)),
        "points_per_coin": config.range_points_per_coin, "max_coins": config.range_max_coins,
        "best_score": user.range_best_score, "today_best": my_best, "top": top,
        "shooter": {"name": name, "rating": rating},
    }


async def start(db: AsyncSession, user: User) -> dict:
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    stale = (await db.execute(
        select(GameSession).where(
            GameSession.user_id == locked.id, GameSession.game_type == GameType.target_range,
            GameSession.status == GameSessionStatus.in_progress,
        )
    )).scalars().all()
    for old in stale:
        # A bought run left midway goes back to the bank.
        if isinstance(old.server_state, dict) and old.server_state.get("bonus"):
            locked.range_bonus_runs += 1
        old.status = GameSessionStatus.expired
        db.add(old)
    bonus = False
    try:
        _take_hourly_attempt(db, locked, config.hourly_game_limit)
    except ConflictError:
        if locked.range_bonus_runs <= 0:
            raise
        locked.range_bonus_runs -= 1
        bonus = True
    db.add(locked)
    _ensure_daily_reset(db, locked)
    seed = random.randrange(1, 2**31 - 1)
    day = local_today().isoformat()
    extras, drone_ball = engine.session_extras(seed)
    targets = engine.day_layout(day) + extras
    name, rating = await _shooter(db, locked.id)
    now = _now().isoformat()
    state = {
        "day": day, "seed": seed, "rating": rating, "targets": targets,
        "alive": [t["id"] for t in targets] + ["window"], "ball": 0, "balls": engine.BALLS,
        "drone_ball": drone_ball, "score": 0, "streak": 0, "scoring_shots": 0, "bar_x2": False,
        "strike": False, "started_at": now, "issued_at": now, "last_clock": 0.0, "bonus": bonus,
    }
    session = GameSession(
        user_id=locked.id, game_type=GameType.target_range, status=GameSessionStatus.in_progress, server_state=state,
    )
    db.add(session)
    cap = await _cap(db, locked, config, claim=False)
    await db.commit()
    return {
        "session_id": session.id, "targets": targets, "balls": engine.BALLS, "drone_ball": drone_ball,
        "shooter": {"name": name, "rating": rating}, "rewarded_left": max(0, cap - locked.range_rewarded_attempts_today),
        "window": engine.WINDOW, "bonus": bonus, "bonus_runs": locked.range_bonus_runs,
    }


def _score_hits(state: dict, shot: engine.Shot, alive: set[str]) -> dict:
    """Points for one ball; mutates `state` (streak, bar ×2, extra balls)."""
    by_id = {t["id"]: t for t in state["targets"]}
    positive = 0
    negative = 0
    scored_targets: set[str] = set()
    anti = False
    for hit in shot.hits:
        kind = hit["kind"]
        pts = 0
        if kind in ("crossbar", "corner"):
            base = engine.CORNER_POINTS if kind == "corner" else engine.CROSSBAR_POINTS
            pts = base * (2 if state["bar_x2"] else 1)
            if "pigeon" in alive:
                alive.discard("pigeon")
                state["bar_x2"] = True
                pts += 20
                hit["scared"] = "pigeon"
        elif kind == "post":
            pts = engine.POST_POINTS * (2 if state["bar_x2"] else 1)
        elif kind == "bin_lid":
            pts = 0
        elif kind == "dummy":
            falls = engine.domino_falls(state["targets"], by_id[hit["id"]], alive)
            for fid in falls:
                alive.discard(fid)
            hit["falls"] = falls
            pts = engine.KINDS["dummy"]["points"] * (1 + len(falls))
            if not any(t["kind"] == "dummy" and t["id"] in alive for t in state["targets"]):
                pts += engine.DOMINO_BONUS
        elif kind == "pin":
            falls = engine.pin_falls(state["targets"], [hit["id"]], alive)
            for fid in falls:
                alive.discard(fid)
            hit["falls"] = falls
            pts = engine.KINDS["pin"]["points"] * (1 + len(falls))
            if not state["strike"] and not any(t["kind"] == "pin" and t["id"] in alive for t in state["targets"]):
                state["strike"] = True
                pts += engine.STRIKE_BONUS
                hit["strike"] = True
        elif kind == "window":
            pts = engine.WINDOW_POINTS
            anti = True
        elif kind in ("cat", "pigeon"):
            pts = engine.KINDS[kind]["points"]
            anti = True
        elif kind == "chicken":
            pts = engine.chicken_points(hit.get("distance", 0))
        else:
            pts = engine.KINDS[kind]["points"]
        hit["points"] = pts
        if pts > 0:
            positive += pts
            scored_targets.add(hit["id"])
        else:
            negative += pts
    ricochet = engine.RICOCHET_BONUS if len(scored_targets) >= 2 else 0
    if anti or positive == 0:
        state["streak"] = 0
    else:
        state["streak"] += 1
        state["scoring_shots"] += 1
    mult = 1.0 if state["streak"] < 2 else (1.5 if state["streak"] == 2 else 2.0)
    total = round((positive + ricochet) * mult) + negative
    return {"points": total, "ricochet": ricochet, "mult": mult, "anti": anti}


async def shoot(db: AsyncSession, user: User, session_id: int, swipe, clock_ms: int) -> dict:
    config = await get_config(db)
    session = (await db.execute(
        select(GameSession)
        .where(GameSession.id == session_id, GameSession.user_id == user.id, GameSession.game_type == GameType.target_range)
        .with_for_update()
    )).scalar_one_or_none()
    if session is None:
        raise NotFoundError("Игра не найдена")
    if session.status != GameSessionStatus.in_progress:
        raise ConflictError("Эта игра уже закончилась")
    state = dict(session.server_state)
    now = _now()
    if (now - ensure_aware(datetime.fromisoformat(state["issued_at"]))).total_seconds() * 1000 < MIN_KICK_MS:
        raise ConflictError("Слишком быстро — прицелься")
    elapsed = (now - ensure_aware(datetime.fromisoformat(state["started_at"]))).total_seconds()
    clock = min(max(clock_ms / 1000, state["last_clock"]), elapsed + CLOCK_SLACK_S)

    alive = set(state["alive"])
    ball = state["ball"]
    targets = [t for t in state["targets"] if t["kind"] != "drone" or ball == state["drone_ball"]]
    shot = engine.fly(
        fk.Swipe(swipe.dx, swipe.dy, swipe.curve, swipe.duration_ms), state["rating"], targets, alive, clock,
    )
    result = _score_hits(state, shot, alive)
    state["score"] = max(0, state["score"] + result["points"])
    state["ball"] = ball + 1
    state["alive"] = sorted(alive)
    state["last_clock"] = clock
    state["issued_at"] = now.isoformat()

    finished = state["ball"] >= state["balls"]
    reward = 0
    new_balance = None
    capped = False
    perfect = False
    new_record = False
    bonus_runs = None
    if finished:
        if state["scoring_shots"] == state["balls"]:
            perfect = True
            state["score"] += engine.PERFECT_BONUS
        locked = await lock_user_for_update(db, user.id)
        _ensure_daily_reset(db, locked)
        if state.get("bonus"):
            paid = True  # bought for Stars: pays past the daily cap
        else:
            cap = await _cap(db, locked, config, claim=True)
            capped = locked.range_rewarded_attempts_today >= cap
            if not capped:
                locked.range_rewarded_attempts_today += 1
                paid = True
            elif locked.range_bonus_runs > 0:
                locked.range_bonus_runs -= 1
                capped = False
                paid = True
            else:
                paid = False
        if paid and not locked.game_rewards_blocked:
            reward = min(config.range_max_coins, state["score"] // max(1, config.range_points_per_coin))
        if reward > 0:
            await credit_coins(
                db, locked, reward, TransactionType.game_reward, "Награда за «Мимолёт»",
                related_object_type="game_session", related_object_id=session.id,
            )
        if state["score"] > locked.range_best_score:
            locked.range_best_score = state["score"]
            new_record = True
        db.add(locked)
        session.status = GameSessionStatus.won
        session.finished_at = now
        session.reward_coins = reward
        session.is_rewarded = True
        session.score = state["score"]
        new_balance = locked.balance
        bonus_runs = locked.range_bonus_runs
    session.server_state = state
    db.add(session)
    await db.commit()
    out = {
        "path": shot.path, "hits": shot.hits, "bounces": shot.bounces, "end": shot.end, "clock": clock,
        "points": result["points"], "ricochet": result["ricochet"], "mult": result["mult"], "anti": result["anti"],
        "score": state["score"], "streak": state["streak"], "ball": state["ball"], "balls": state["balls"],
        "bar_x2": state["bar_x2"], "alive": state["alive"], "finished": finished,
        "reward_coins": reward, "new_balance": new_balance, "daily_cap_reached": capped, "perfect": perfect,
        "new_record": new_record, "bonus_runs": bonus_runs,
    }
    if finished:
        top, my_best = await _leaderboard(db, user)
        out["top"] = top
        out["today_best"] = my_best
    return out


async def extra_stars_order(db: AsyncSession, user: User) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    if config.range_extra_stars <= 0:
        raise ConflictError("Сейчас купить заход за звёзды нельзя")
    return (
        "range_run:1", config.range_extra_stars, "Мимолёт: ещё заход",
        f"«Мимолёт»: ещё один заход с наградой до {config.range_max_coins} монет, можно сыграть сразу.",
    )


async def validate_extra_stars(db: AsyncSession, stars_amount: int) -> tuple[bool, str]:
    """Pre-checkout: only the price (there's no cap on bought runs)."""
    config = await get_config(db)
    if config.range_extra_stars <= 0 or config.range_extra_stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_extra_stars(db: AsyncSession, user: User) -> dict:
    """Paid: banks one rewarded run (never refuses — the payment is taken).
    The caller holds the invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    locked.range_bonus_runs += 1
    db.add(locked)
    return {"kind": "range_run", "bonus_runs": locked.range_bonus_runs}
