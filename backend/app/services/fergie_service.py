"""«Хрюкбол» (code still `fergie`; it took «Ферги Тайм»'s place, docs/match-3d.md): the match runs on the phone. The server
records that it was played to the end and pays a flat fee for it
(GameConfig.fergie_match_coins, up to fergie_daily_limit a day), the same for a
win and a defeat.

The score stays on the client: nothing here replays the match, so nothing may
depend on it. What the server does know is the clock: a match can't be over
sooner than `MIN_SECONDS` after its start. Two caps on rewarded matches, its
own hourly one (GameConfig.fergie_hourly_limit) and a daily one; past either
the match is still played and counts for tasks, it just pays nothing — unless
the player has bought rewarded matches for Stars (`fergie_extra_stars` ⭐ each,
shop_product "pigball_match:1", no cap on how many): a bought match is taken
at the kick-off when the hour's are used up, or at the final whistle when the
day's are, and pays like any other. A bought match walked out of goes back.

«Удар с ноги» (a roundhouse kick in the match that knocks a man down) is sold for
`fergie_kick_stars` ⭐ apiece (shop_product "pigball_kick:1") into `users.fergie_kicks`.
A match takes up to `fergie_kicks_per_match` of them at the kick-off (kept on the
session); at the final whistle the client says how many it used and the rest go back;
a match walked out of gives them all back. Only the bot is kicked, so a client that
claims fewer used gains nothing anyone else pays for.

Paid grounds (looks only): the snowy one is bought once for
`fergie_snow_arena_stars` ⭐ (shop_product "pigball_arena:snow") and kept in
`users.fergie_arenas`; the client lets the player pick only the ones he owns.

Paid players (looks and a super strike of their own, the same rules for everyone): the wolf
cubs `fergie_wolf_stars` ⭐, «Лючия» `fergie_girl_stars` ⭐, «Пеналду» `fergie_penaldo_stars` ⭐, the blondes
`fergie_blonde_stars` ⭐, the paratroopers `fergie_para_stars` ⭐, the polar bears `fergie_bear_stars` ⭐, the ninjas `fergie_ninja_stars` ⭐ and the hippos `fergie_hippo_stars` ⭐,
each bought once (shop_product "pigball_breed:<code>") into `users.fergie_breeds`; the client
puts only the owned ones into the player's own lineup (the rivals may be anyone). «Вся банда»
(shop_product "pigball_breed:gang") is every one not owned yet at `fergie_gang_pct` % of their
prices; one paid player a day plays free for a match (`fergie_progress.trial_breed`).

Skins (looks only): the New Year hats on one's own side, `fergie_xmas_stars` ⭐, sold only while
«Зимняя сказка» runs (shop_product "pigball_skin:xmas"), kept in the progress JSON.

Progress — counters, tasks by player, the league and its cup: `fergie_progress.py`.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import ensure_aware, local_today
from app.models.enums import GameSessionStatus, GameType, TransactionType
from app.models.game import GameSession
from app.models.user import User
from app.schemas.game import FergieFinishIn, FergieFinishOut, FergieStartIn, FergieStartOut, FergieStatusOut, FergieTaskClaimOut
from app.services import fergie_progress as prog
from app.services import pigball_league_service
from app.services import winter_service
from app.services.club_pass_service import extra_rewarded_attempts
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, lock_user_for_update

# lib/pigball MATCH_SECONDS is 60, but the start request goes out with the match already running
# and may land late on a slow network: a little slack under the clock.
MIN_SECONDS = 50


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_daily_reset(db: AsyncSession, user: User) -> None:
    today = local_today()
    reset_day = local_today(user.fergie_attempts_reset_at) if user.fergie_attempts_reset_at else None
    if reset_day != today:
        user.fergie_rewarded_attempts_today = 0
        user.fergie_attempts_reset_at = _now()
        db.add(user)


def _hour(user: User) -> tuple[int, int]:
    """(rewarded matches started this hour, seconds until the hour is over)."""
    now = _now()
    started = user.fergie_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        return 0, 0
    return user.fergie_hourly_attempts, max(0, int((timedelta(hours=1) - (now - ensure_aware(started))).total_seconds()))


def _take_hourly_attempt(db: AsyncSession, user: User, limit: int) -> None:
    now = _now()
    started = user.fergie_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        user.fergie_hourly_attempts = 0
        user.fergie_hour_started_at = now
    if user.fergie_hourly_attempts >= limit:
        remaining = timedelta(hours=1) - (now - ensure_aware(user.fergie_hour_started_at))
        raise ConflictError(
            "Hourly play limit reached for this game",
            details={"hourly_limit": limit, "retry_after_seconds": max(0, int(remaining.total_seconds()))},
        )
    user.fergie_hourly_attempts += 1
    db.add(user)


async def _daily_cap(db: AsyncSession, user: User, config) -> int:
    return config.fergie_daily_limit + await extra_rewarded_attempts(
        db, user.id, config, game="fergie", used=user.fergie_rewarded_attempts_today, base=config.fergie_daily_limit)


async def status(db: AsyncSession, user: User) -> FergieStatusOut:
    config = await get_config(db)
    used_hour, wait = _hour(user)
    today = local_today()
    reset_day = local_today(user.fergie_attempts_reset_at) if user.fergie_attempts_reset_at else None
    used_day = user.fergie_rewarded_attempts_today if reset_day == today else 0
    cap = await _daily_cap(db, user, config)
    return FergieStatusOut(
        daily_limit=cap, daily_left=max(0, cap - used_day),
        hourly_limit=config.fergie_hourly_limit, hourly_left=max(0, config.fergie_hourly_limit - used_hour),
        retry_after_seconds=wait, bonus_matches=user.fergie_bonus_matches,
        extra_stars=config.fergie_extra_stars, match_coins=config.fergie_match_coins,
        arena_stars=_arena_prices(config), arenas=owned_arenas(user),
        breed_stars=_breed_prices(config), breeds=owned_breeds(user),
        kicks=user.fergie_kicks, kick_stars=config.fergie_kick_stars, kicks_per_match=config.fergie_kicks_per_match,
        **_progress_view(user, config),
    )


def _progress_view(user: User, config) -> dict:
    p = prog.progress_of(user)
    owned = owned_breeds(user)
    trial, trial_left = prog.trial_breed(p, owned, _breed_prices(config), config.fergie_trial_matches > 0)
    return {
        "goals": p["goals"], "feats": p["feats"], "tasks": prog.tasks(p, config.fergie_task_coins),
        "league": prog.league_view(p), "cup_coins": config.fergie_cup_coins,
        "trial_breed": trial, "trial_left": trial_left,
        "gang_stars": _gang_price(config, owned), "skin_stars": _skin_prices(config), "skins": p["skins"],
    }


def _taken_kicks(session: GameSession) -> int:
    state = session.server_state if isinstance(session.server_state, dict) else {}
    return int(state.get("kicks") or 0)


async def start(db: AsyncSession, user: User, body: FergieStartIn | None = None) -> FergieStartOut:
    config = await get_config(db)
    body = body or FergieStartIn()
    locked = await lock_user_for_update(db, user.id)
    p = prog.progress_of(locked)
    _ensure_daily_reset(db, locked)
    # Walked out of the last one: it stays unplayed (and a bought one goes back).
    stale = (await db.execute(
        select(GameSession).where(
            GameSession.user_id == locked.id, GameSession.game_type == GameType.fergie_time,
            GameSession.status == GameSessionStatus.in_progress,
        ).with_for_update()
    )).scalars().all()
    for old in stale:
        if isinstance(old.server_state, dict) and old.server_state.get("bonus"):
            locked.fergie_bonus_matches += 1
        locked.fergie_kicks += _taken_kicks(old)
        old.status = GameSessionStatus.expired
        db.add(old)
    bonus = False
    try:
        _take_hourly_attempt(db, locked, config.fergie_hourly_limit)
    except ConflictError:
        # The hour's are used up: a bought match plays now, or none pays.
        if locked.fergie_bonus_matches <= 0:
            await db.commit()
            raise
        locked.fergie_bonus_matches -= 1
        bonus = True
    # Today's trial is spent only on a match that starts (not on the hour's cap refusing it above).
    if body.trial:
        # Today's free paid player: once a day, and only that one.
        trial, left = prog.trial_breed(p, owned_breeds(locked), _breed_prices(config), config.fergie_trial_matches > 0)
        if body.trial != trial or not left:
            raise ConflictError("Пробный матч этим игроком сегодня уже сыгран")
        prog.use_trial(p)
        prog.save(locked, p)
    kicks = max(0, min(locked.fergie_kicks, config.fergie_kicks_per_match))
    locked.fergie_kicks -= kicks
    state: dict = {}
    if bonus:
        state["bonus"] = True
    league_stage = prog.league_view(p)["stage"] if body.league else None
    if league_stage is not None:
        state["league"] = league_stage
    if body.trial:
        state["trial"] = body.trial
    if kicks:
        state["kicks"] = kicks
    session = GameSession(
        user_id=locked.id, game_type=GameType.fergie_time, status=GameSessionStatus.in_progress,
        server_state=state or None,
    )
    db.add(session)
    db.add(locked)
    await db.commit()
    return FergieStartOut(session_id=session.id, bonus=bonus, kicks=kicks, league_stage=league_stage, trial=body.trial)


async def finish(db: AsyncSession, user: User, session_id: int, body: FergieFinishIn | None = None) -> FergieFinishOut:
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    session = (await db.execute(
        select(GameSession)
        .where(GameSession.id == session_id, GameSession.user_id == locked.id, GameSession.game_type == GameType.fergie_time)
        .with_for_update()
    )).scalar_one_or_none()
    if session is None:
        raise NotFoundError("Матч не найден")
    if session.status == GameSessionStatus.won:
        # A retried request: what the first one paid, nothing more.
        await db.commit()
        return FergieFinishOut(reward_coins=session.reward_coins, new_balance=locked.balance, daily_cap_reached=session.reward_coins == 0, kicks=locked.fergie_kicks)
    if session.status != GameSessionStatus.in_progress:
        raise ConflictError("Этот матч уже не идёт")
    if _now() - ensure_aware(session.created_at) < timedelta(seconds=MIN_SECONDS):
        raise ConflictError("Матч ещё не мог закончиться")

    _ensure_daily_reset(db, locked)
    body = body or FergieFinishIn()
    # The kicks not used go back.
    taken = _taken_kicks(session)
    locked.fergie_kicks += taken - min(taken, body.kicks_used)
    # The counters, and the league if it was a league match (the stage it was started at).
    p = prog.progress_of(locked)
    prog.record_feats(p, body.supers, body.feats)
    state = session.server_state if isinstance(session.server_state, dict) else {}
    cup, cup_coins, league_stage = False, 0, None
    if state.get("league") is not None and int(state["league"]) == prog.league_view(p)["stage"]:
        cup, cup_coins = prog.league_result(p, body.won, config.fergie_cup_coins)
        league_stage = prog.league_view(p)["stage"]
    prog.save(locked, p)
    if cup_coins > 0 and not locked.game_rewards_blocked:
        await credit_coins(
            db, locked, cup_coins, TransactionType.game_reward,
            "Хрюкбол: кубок лиги", related_object_type="game_session", related_object_id=session.id,
        )
    bought = isinstance(session.server_state, dict) and bool(session.server_state.get("bonus"))
    capped = False
    if not bought:
        capped = locked.fergie_rewarded_attempts_today >= await _daily_cap(db, locked, config)
        if capped and locked.fergie_bonus_matches > 0:
            # The day's are used up: a bought one pays for this match.
            locked.fergie_bonus_matches -= 1
            capped = False
        elif not capped:
            locked.fergie_rewarded_attempts_today += 1
    reward = 0 if capped or locked.game_rewards_blocked else config.fergie_match_coins
    if reward > 0:
        await credit_coins(
            db, locked, reward, TransactionType.game_reward,
            "Награда за Хрюкбол", related_object_type="game_session", related_object_id=session.id,
        )
    # The weekly league: points for a match played to the end (never for the score).
    league_points = await pigball_league_service.add_match(db, config, locked)
    # «won» is the only finished status a played match has here: it says the
    # game was played out, not who won it.
    session.status = GameSessionStatus.won
    session.finished_at = _now()
    session.reward_coins = reward
    session.is_rewarded = True
    db.add(session)
    db.add(locked)
    await db.commit()
    await db.refresh(locked)
    return FergieFinishOut(
        reward_coins=reward, new_balance=locked.balance, daily_cap_reached=capped, bonus_matches=locked.fergie_bonus_matches,
        kicks=locked.fergie_kicks, league_stage=league_stage, cup=cup, cup_coins=cup_coins if not locked.game_rewards_blocked else 0,
        league_points=league_points,
    )


async def claim_task(db: AsyncSession, user: User, breed: str) -> FergieTaskClaimOut:
    """The next tier of a player's task, if its goals are reached."""
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    p = prog.progress_of(locked)
    coins = prog.claim_task(p, breed, config.fergie_task_coins)
    if coins < 0:
        raise NotFoundError("Такого задания нет")
    if coins == 0:
        raise ConflictError("Задание ещё не выполнено")
    prog.save(locked, p)
    if not locked.game_rewards_blocked:
        await credit_coins(
            db, locked, coins, TransactionType.game_reward, "Хрюкбол: задание",
            related_object_type="pigball_task", related_object_id=None,
        )
    db.add(locked)
    await db.commit()
    await db.refresh(locked)
    return FergieTaskClaimOut(reward_coins=coins if not locked.game_rewards_blocked else 0, new_balance=locked.balance, tasks=prog.tasks(p, config.fergie_task_coins))


# --- a rewarded match for Stars (shop_product "pigball_match:1") ---

async def extra_stars_order(db: AsyncSession, user: User) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    if config.fergie_extra_stars <= 0:
        raise ConflictError("Сейчас купить матч за звёзды нельзя")
    return (
        "pigball_match:1", config.fergie_extra_stars, "Хрюкбол: ещё матч",
        f"«Хрюкбол»: ещё один матч с наградой {config.fergie_match_coins} монет, можно сыграть сразу.",
    )


async def validate_extra_stars(db: AsyncSession, stars_amount: int) -> tuple[bool, str]:
    """Pre-checkout: only the price (there's no cap on bought matches)."""
    config = await get_config(db)
    if config.fergie_extra_stars <= 0 or config.fergie_extra_stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_extra_stars(db: AsyncSession, user: User) -> dict:
    """Paid: banks one rewarded match (never refuses — the payment is taken).
    The caller holds the invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    locked.fergie_bonus_matches += 1
    db.add(locked)
    return {"kind": "pigball_match", "bonus_matches": locked.fergie_bonus_matches}


# --- «Удар с ноги» for Stars (shop_product "pigball_kick:1") ---

async def kick_order(db: AsyncSession, user: User) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    if config.fergie_kick_stars <= 0:
        raise ConflictError("Сейчас удар с ноги не продаётся")
    return (
        "pigball_kick:1", config.fergie_kick_stars, "Хрюкбол: удар с ноги",
        "«Хрюкбол»: удар с ноги с разворота — сбивает соперника с ног, мяч твой. "
        f"В матче можно использовать до {config.fergie_kicks_per_match}; не использованный остаётся у тебя.",
    )


async def validate_kick_stars(db: AsyncSession, stars_amount: int) -> tuple[bool, str]:
    """Pre-checkout: only the price (no cap on bought kicks)."""
    config = await get_config(db)
    if config.fergie_kick_stars <= 0 or config.fergie_kick_stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_kick_stars(db: AsyncSession, user: User) -> dict:
    """Paid: one more kick (never refuses — the payment is taken). The caller holds the
    invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    locked.fergie_kicks += 1
    db.add(locked)
    return {"kind": "pigball_kick", "kicks": locked.fergie_kicks}


# --- a paid ground for Stars (shop_product "pigball_arena:<code>") ---

ARENA_NAMES = {"snow": "Снег"}


def _arena_prices(config) -> dict[str, int]:
    """The grounds on sale now and their price in ⭐ (a price of 0 takes one off sale)."""
    prices = {"snow": config.fergie_snow_arena_stars}
    return {code: stars for code, stars in prices.items() if stars > 0}


def owned_arenas(user: User) -> list[str]:
    return [code for code in (user.fergie_arenas or "").split(",") if code]


async def arena_order(db: AsyncSession, user: User, arena: str) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    stars = _arena_prices(config).get(arena)
    if stars is None:
        raise NotFoundError("Такой арены в продаже нет")
    if arena in owned_arenas(user):
        raise ConflictError("Эта арена уже твоя")
    name = ARENA_NAMES[arena]
    return (
        f"pigball_arena:{arena}", stars, f"Хрюкбол: арена «{name}»",
        f"«Хрюкбол»: арена «{name}» навсегда — играй на ней любые матчи. Только вид поля, на награды не влияет.",
    )


async def validate_arena_stars(db: AsyncSession, arena: str, stars_amount: int) -> tuple[bool, str]:
    """Pre-checkout: the ground is on sale at this price (owning it already is let through:
    delivery is a no-op then, never a lost payment refused late)."""
    config = await get_config(db)
    stars = _arena_prices(config).get(arena)
    if stars is None:
        return False, "Эта арена сейчас не продаётся"
    if stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_arena_stars(db: AsyncSession, user: User, arena: str) -> dict:
    """Paid: the ground is the player's for good (idempotent). The caller holds the
    invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    owned = owned_arenas(locked)
    if arena in ARENA_NAMES and arena not in owned:
        owned.append(arena)
        locked.fergie_arenas = ",".join(owned)
        db.add(locked)
    return {"kind": "pigball_arena", "arena": arena, "arenas": owned}


# --- a paid player for Stars (shop_product "pigball_breed:<code>") ---

BREED_NAMES = {"wolves": "Волчата", "girls": "Лючия", "penaldo": "Пеналду", "blondes": "Блондинки", "paras": "Десантники", "bears": "Мишки", "ninjas": "Ниндзя", "hippos": "Бегемоты"}


def _breed_prices(config) -> dict[str, int]:
    """The players on sale now and their price in ⭐ (a price of 0 takes one off sale)."""
    prices = {
        "wolves": config.fergie_wolf_stars, "girls": config.fergie_girl_stars, "penaldo": config.fergie_penaldo_stars,
        "blondes": config.fergie_blonde_stars, "paras": config.fergie_para_stars,
        "bears": config.fergie_bear_stars, "ninjas": config.fergie_ninja_stars, "hippos": config.fergie_hippo_stars,
    }
    return {code: stars for code, stars in prices.items() if stars > 0}


def owned_breeds(user: User) -> list[str]:
    return [code for code in (user.fergie_breeds or "").split(",") if code]


async def breed_order(db: AsyncSession, user: User, breed: str) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    if breed == "gang":
        stars = _gang_price(config, owned_breeds(user))
        if stars <= 0:
            raise ConflictError("«Вся банда» сейчас не продаётся")
        return (
            "pigball_breed:gang", stars, "Хрюкбол: «Вся банда»",
            "«Хрюкбол»: все платные игроки, которых у тебя ещё нет, навсегда — дешевле, чем по одному.",
        )
    stars = _breed_prices(config).get(breed)
    if stars is None:
        raise NotFoundError("Такого игрока в продаже нет")
    if breed in owned_breeds(user):
        raise ConflictError("Этот игрок уже твой")
    name = BREED_NAMES[breed]
    return (
        f"pigball_breed:{breed}", stars, f"Хрюкбол: «{name}»",
        f"«Хрюкбол»: «{name}» навсегда — ставь в свой состав на любые места, со своим суперударом. На награды не влияет.",
    )


async def validate_breed_stars(db: AsyncSession, breed: str, stars_amount: int, user_id: int | None = None) -> tuple[bool, str]:
    """Pre-checkout: the player is on sale at this price (owning one already is let through:
    delivery is a no-op then, never a lost payment refused late). «Вся банда» is checked against
    the invoice's price only (its price is the buyer's own; a player bought meanwhile is no loss)."""
    config = await get_config(db)
    if breed == "gang":
        if (config.fergie_gang_pct <= 0 and config.fergie_gang_stars <= 0) or not _breed_prices(config):
            return False, "«Вся банда» сейчас не продаётся"
        return True, ""
    stars = _breed_prices(config).get(breed)
    if stars is None:
        return False, "Этот игрок сейчас не продаётся"
    if stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_breed_stars(db: AsyncSession, user: User, breed: str) -> dict:
    """Paid: the player is the user's for good (idempotent). The caller holds the
    invoice's row lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    owned = owned_breeds(locked)
    for code in (list(BREED_NAMES) if breed == "gang" else [breed]):
        if code in BREED_NAMES and code not in owned:
            owned.append(code)
    if ",".join(owned) != (locked.fergie_breeds or ""):
        locked.fergie_breeds = ",".join(owned)
        db.add(locked)
    return {"kind": "pigball_breed", "breed": breed, "breeds": owned}


# --- «Вся банда» (shop_product "pigball_breed:gang") ---

def _gang_price(config, owned: list[str]) -> int:
    """Every paid player on sale and not owned (0: fewer than two left): `fergie_gang_stars` for the
    whole gang, a share of it by price for a gang with some already owned (0 there: at fergie_gang_pct %)."""
    prices = _breed_prices(config)
    left = [stars for code, stars in prices.items() if code not in owned]
    if len(left) < 2:
        return 0
    whole = sum(prices.values())
    if config.fergie_gang_stars > 0 and whole > 0:
        return max(1, min(sum(left), -(-config.fergie_gang_stars * sum(left) // whole)))
    if config.fergie_gang_pct <= 0:
        return 0
    return max(1, (sum(left) * config.fergie_gang_pct + 99) // 100)


# --- skins for Stars (shop_product "pigball_skin:<code>") ---

SKIN_NAMES = {"xmas": "Новогодние колпаки"}


def _skin_prices(config) -> dict[str, int]:
    """The skins on sale now: the hats only while «Зимняя сказка» runs."""
    prices = {}
    if config.fergie_xmas_stars > 0 and winter_service.is_active(config):
        prices["xmas"] = config.fergie_xmas_stars
    return prices


async def skin_order(db: AsyncSession, user: User, skin: str) -> tuple[str, int, str, str]:
    config = await get_config(db)
    stars = _skin_prices(config).get(skin)
    if stars is None:
        raise NotFoundError("Такого наряда сейчас в продаже нет")
    if skin in prog.progress_of(user)["skins"]:
        raise ConflictError("Этот наряд уже твой")
    name = SKIN_NAMES[skin]
    return (
        f"pigball_skin:{skin}", stars, f"Хрюкбол: «{name}»",
        f"«Хрюкбол»: «{name}» на всю твою команду навсегда. Только вид, на награды не влияет.",
    )


async def validate_skin_stars(db: AsyncSession, skin: str, stars_amount: int) -> tuple[bool, str]:
    config = await get_config(db)
    stars = _skin_prices(config).get(skin)
    if stars is None:
        return False, "Этот наряд сейчас не продаётся"
    if stars != stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_skin_stars(db: AsyncSession, user: User, skin: str) -> dict:
    """Paid: the skin is the player's for good (idempotent). The caller holds the invoice's row
    lock and commits."""
    locked = await lock_user_for_update(db, user.id)
    p = prog.progress_of(locked)
    if skin in SKIN_NAMES and skin not in p["skins"]:
        p["skins"].append(skin)
        prog.save(locked, p)
        db.add(locked)
    return {"kind": "pigball_skin", "skin": skin, "skins": p["skins"]}
