"""«Талисманы»: pets of the player, shown on his profile.

A player owns mascots (one UserMascot per species) and one of them is
active — only the active mascot is shown on the profile and only it grows:
  * every local day the player opens the app: +mascot_login_xp
    (counted lazily from user_daily_activity, see `_sync`);
  * every finished game (mini-game sessions and matches of the game modes,
    same sources as the weekly games ranking): +mascot_game_xp, at most
    mascot_games_daily_cap games a local day;
  * «Позаботиться» once a local day (MascotDailyCare — the (user, day) unique
    key is the idempotency guarantee): +mascot_care_xp and level coins
    (mascot_care_coins_base + level × mascot_care_coins_per_level, raised by
    the species' bonus_pct, capped by mascot_care_coins_max);
  * food (MascotFood) for coins — at most mascot_coin_feeds_per_day a day,
    idempotent via (user, purchase_key) — or Stars.
Level L → L+1 costs mascot_xp_per_level × L XP, up to mascot_max_level.
Missing days never hurts: no XP loss, only a «грустит» mood after
mascot_sad_after_days days without care (looks only; caring cheers it up).

Species are a free starter pick (is_starter, only while the player has no
mascot), or sold for coins and/or Stars; `max_supply` makes a limited,
numbered edition (sold_count bumped under the species' row lock, like
LifestyleItem). Outfits (MascotOutfit) and backgrounds (MascotBackground,
the scene behind the mascot) are cosmetic only: owned by the player, put
on any of his mascots. A background without a price is free for everyone;
the first free one is the default scene. Pictures are transparent layers:
an outfit sits on the species' anchor for its slot (`anchors`, with
DEFAULT_ANCHORS for the gaps).

Stars products (shop_product_service): "mascot_species:<id>",
"mascot_food:<id>" (fed to the active mascot), "mascot_outfit:<id>",
"mascot_background:<id>".
«Задание талисмана» (MascotDailyQuest): once a local day the mascot asks
for one action — play a mode the player hasn't been to for longest, win a
match, open a pack or make a trade. GET /mascots creates it and checks it
lazily from the modes' own tables (only what happened after it was asked);
done → mascot_care_xp × mascot_quest_xp_multiplier XP and
mascot_quest_coins, once (completed_at under the player's row lock).
PvP match screens (penalty, Tactico, Stratego, Mordoboi) show both players'
active mascots next to their names: `match_badges`, cached for _BADGE_TTL
so a polled match costs no queries (a player's own changes drop his entry).
Every write takes the player's row lock first (wallet_service).
`mascots_enabled=False` closes the feature (profiles hide it).
"""
import random
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import app_timezone, ensure_aware, local_today
from app.models.enums import TransactionType
from app.models.game_config import GameConfig
from app.models.mascot import (
    MascotBackground,
    MascotDailyCare,
    MascotDailyQuest,
    MascotFeeding,
    MascotFood,
    MascotOutfit,
    MascotSpecies,
    UserMascot,
    UserMascotBackground,
    UserMascotOutfit,
)
from app.models.user import User
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, debit_coins, lock_user_for_update

RARITIES = ("common", "rare", "epic", "legendary")
SLOTS: dict[str, str] = {
    "head": "Голова",
    "eyes": "Глаза",
    "neck": "Шея",
    "back": "Спина",
    "feet": "Ноги",
}
# Where an outfit sits on the square picture: [x%, y%, width%]. head and
# feet: the item's bottom edge on (x, y); neck and back: its top edge;
# eyes: its center. «Спина» is drawn behind the mascot, the rest on top.
# A species overrides any slot in its `anchors`.
DEFAULT_ANCHORS: dict[str, list[float]] = {
    "head": [50, 17, 32],
    "eyes": [50, 30, 26],
    "neck": [50, 44, 20],
    "back": [50, 42, 44],
    "feet": [50, 95, 26],
}
# Game modes whose matches grow the mascot (the weekly games ranking's
# sources minus seasons/clubs and spins), plus every mini-game session.
_NOT_GAMES = {"career", "player_career", "manager", "wheel", "lucky_board"}
# A Stars item that can't be delivered (already owned after a paid race)
# is refunded in coins: its coin price, or this many coins per star.
_REFUND_COINS_PER_STAR = 100
# Games older than this (since the last sync) no longer grow the mascot.
_GAMES_CATCH_UP_DAYS = 30
# GET /mascots re-counts logins and games at most this often.
_SYNC_EVERY = timedelta(seconds=60)
# «Задание талисмана»: modes it may send the player to (MODE_SOURCES key →
# name, Mini App route, the GameConfig switch that hides the mode).
QUEST_MODES: dict[str, tuple[str, str, Optional[str]]] = {
    "arena": ("Card Arena", "/play/arena", None),
    "tactico": ("Тактико", "/play/tactico", None),
    "stratego": ("Футбольное Стратего", "/play/stratego", None),
    "mordoboi": ("Мордобой", "/play/mordoboi", "mordoboi_enabled"),
    "kontra": ("Контратака", "/play/kontra", "kontra_enabled"),
    "magic": ("Мяч и Магия", "/play/magic", "magic_enabled"),
    "magnate": ("Футбольный магнат", "/play/magnate", None),
}
# How often each kind is asked (a trade needs another player: rarer).
QUEST_WEIGHTS = {"play_mode": 4, "win_match": 2, "open_pack": 2, "trade": 1}
# Match screens poll every few seconds: a player's badge is reused this long.
_BADGE_TTL = timedelta(seconds=45)
_badge_cache: dict[int, tuple[datetime, Optional[dict]]] = {}


# --- growth math ----------------------------------------------------------------------------


def xp_to_next(level: int, config: GameConfig) -> int:
    return max(1, config.mascot_xp_per_level) * max(1, level)


def add_xp(mascot: UserMascot, amount: int, config: GameConfig) -> int:
    """Adds XP and levels up; returns the levels gained. At the top level
    the XP still counts in total_xp, the level bar stays full."""
    if amount <= 0:
        return 0
    mascot.total_xp += amount
    max_level = max(1, config.mascot_max_level)
    if mascot.level >= max_level:
        mascot.xp = 0
        return 0
    gained = 0
    xp = mascot.xp + amount
    while mascot.level < max_level and xp >= xp_to_next(mascot.level, config):
        xp -= xp_to_next(mascot.level, config)
        mascot.level += 1
        gained += 1
    mascot.xp = 0 if mascot.level >= max_level else xp
    return gained


def care_coins(mascot: UserMascot, config: GameConfig) -> int:
    base = config.mascot_care_coins_base + config.mascot_care_coins_per_level * mascot.level
    bonus = max(0, mascot.species.bonus_pct if mascot.species else 0)
    return max(0, min(config.mascot_care_coins_max, base * (100 + bonus) // 100))


def _local_day(dt: datetime) -> date:
    return ensure_aware(dt).astimezone(app_timezone()).date()


def mood(mascot: UserMascot, config: GameConfig, today: Optional[date] = None) -> str:
    """happy (cared today) | ok | sad (no care for mascot_sad_after_days)."""
    today = today or local_today()
    if mascot.last_care_day == today:
        return "happy"
    since = mascot.last_care_day or _local_day(mascot.acquired_at)
    return "sad" if (today - since).days >= max(1, config.mascot_sad_after_days) else "ok"


MOOD_LABELS = {"happy": "Счастлив", "ok": "Ждёт заботы", "sad": "Грустит"}


async def _game_days(db: AsyncSession, user_id: int, since: datetime, until: datetime) -> Counter:
    """Finished games in [since, until) per local day."""
    from app.models.enums import GameSessionStatus
    from app.models.game import GameSession
    from app.services.admin_analytics_service import MODE_SOURCES

    stamps = list((await db.execute(
        select(GameSession.created_at).where(
            GameSession.user_id == user_id, GameSession.created_at >= since, GameSession.created_at < until,
            GameSession.status != GameSessionStatus.in_progress,
        )
    )).scalars().all())
    for src in MODE_SOURCES:
        if src.key in _NOT_GAMES:
            continue
        for col in src.user_cols:
            q = select(src.ts).select_from(src.model)
            if src.join is not None:
                q = q.join(*src.join)
            stamps += (await db.execute(q.where(col == user_id, src.ts >= since, src.ts < until))).scalars().all()
    return Counter(_local_day(ts) for ts in stamps)


async def _sync(db: AsyncSession, mascot: UserMascot, config: GameConfig, now: Optional[datetime] = None) -> int:
    """Turns login days and finished games since the last sync into XP.
    The caller holds the player's row lock and commits. Returns the XP."""
    from app.models.user_activity import UserDailyActivity

    now = now or datetime.now(timezone.utc)
    today = _local_day(now)
    xp = 0

    # Login days: every activity day after the last counted one.
    first_day = mascot.login_synced_day + timedelta(days=1) if mascot.login_synced_day else _local_day(mascot.acquired_at)
    if first_day <= today and config.mascot_login_xp > 0:
        days = int((await db.execute(
            select(func.count()).select_from(UserDailyActivity).where(
                UserDailyActivity.user_id == mascot.user_id,
                UserDailyActivity.day >= first_day, UserDailyActivity.day <= today,
            )
        )).scalar_one())
        xp += days * config.mascot_login_xp
    mascot.login_synced_day = today

    # Games: since the last sync (at most _GAMES_CATCH_UP_DAYS back), capped per local day.
    cap = max(0, config.mascot_games_daily_cap)
    since = max(ensure_aware(mascot.games_synced_at or mascot.acquired_at), now - timedelta(days=_GAMES_CATCH_UP_DAYS))
    if cap and config.mascot_game_xp > 0 and since < now:
        credited = 0
        counted_today = mascot.games_counted if mascot.games_day == today else 0
        for day, games in sorted((await _game_days(db, mascot.user_id, since, now)).items()):
            used = mascot.games_counted if day == mascot.games_day else 0
            take = min(games, max(0, cap - used))
            credited += take
            if day == today:
                counted_today = used + take
        xp += credited * config.mascot_game_xp
        mascot.games_day = today
        mascot.games_counted = counted_today
    mascot.games_synced_at = now

    add_xp(mascot, xp, config)
    db.add(mascot)
    return xp


# --- views ----------------------------------------------------------------------------------


def _image(row) -> dict:
    return {"emoji": row.emoji, "image_path": row.image_path}


def anchors_of(species: MascotSpecies) -> dict[str, list[float]]:
    out = {slot: list(point) for slot, point in DEFAULT_ANCHORS.items()}
    for slot, point in (species.anchors or {}).items():
        if slot in out and isinstance(point, (list, tuple)) and len(point) == 3:
            out[slot] = [float(v) for v in point]
    return out


def species_out(species: MascotSpecies, owned: Optional[UserMascot] = None) -> dict:
    return {
        "id": species.id, "name": species.name, "description": species.description, **_image(species),
        "anchors": anchors_of(species),
        "rarity": species.rarity, "is_starter": species.is_starter,
        "coins_price": species.coins_price, "stars_price": species.stars_price, "bonus_pct": species.bonus_pct,
        "max_supply": species.max_supply, "sold_count": species.sold_count,
        "sold_out": species.max_supply is not None and species.sold_count >= species.max_supply,
        "owned": owned is not None,
    }


def food_out(food: MascotFood) -> dict:
    return {
        "id": food.id, "name": food.name, "description": food.description, **_image(food), "xp": food.xp,
        "coins_price": food.coins_price, "stars_price": food.stars_price,
    }


def outfit_out(outfit: MascotOutfit, owned: Optional[UserMascotOutfit] = None) -> dict:
    return {
        "id": outfit.id, "name": outfit.name, "description": outfit.description, **_image(outfit),
        "slot": outfit.slot, "slot_label": SLOTS.get(outfit.slot, outfit.slot), "rarity": outfit.rarity,
        "coins_price": outfit.coins_price, "stars_price": outfit.stars_price,
        "max_supply": outfit.max_supply, "sold_count": outfit.sold_count,
        "sold_out": outfit.max_supply is not None and outfit.sold_count >= outfit.max_supply,
        "owned": owned is not None, "serial_number": owned.serial_number if owned else None,
    }


def is_free_background(bg: MascotBackground) -> bool:
    return bg.coins_price <= 0 and bg.stars_price <= 0


def background_scene(bg: Optional[MascotBackground]) -> Optional[dict]:
    if bg is None:
        return None
    return {"id": bg.id, "name": bg.name, **_image(bg), "gradient": bg.gradient}


def background_out(bg: MascotBackground, owned: Optional[UserMascotBackground] = None) -> dict:
    return {
        **background_scene(bg), "description": bg.description, "rarity": bg.rarity,
        "coins_price": bg.coins_price, "stars_price": bg.stars_price, "free": is_free_background(bg),
        "max_supply": bg.max_supply, "sold_count": bg.sold_count,
        "sold_out": bg.max_supply is not None and bg.sold_count >= bg.max_supply,
        "owned": owned is not None or is_free_background(bg),
        "serial_number": owned.serial_number if owned else None,
    }


class Scenes:
    """The backgrounds a player can show: the free ones plus the ones he
    owns; the first free one is the default scene."""

    def __init__(self, rows: list[MascotBackground], owned: dict[int, UserMascotBackground]):
        self.rows = rows
        self.owned = owned
        self.usable = {b.id: b for b in rows if b.id in owned or (b.is_active and is_free_background(b))}
        self.default = next((b for b in rows if b.is_active and is_free_background(b)), None)

    def of(self, mascot: UserMascot) -> Optional[MascotBackground]:
        return self.usable.get(mascot.background_id or 0) or self.default


async def _scenes(db: AsyncSession, user_id: int) -> Scenes:
    rows = list((await db.execute(
        select(MascotBackground).order_by(MascotBackground.sort_order, MascotBackground.id)
    )).scalars().all())
    owned = (await db.execute(
        select(UserMascotBackground).where(UserMascotBackground.user_id == user_id)
    )).unique().scalars().all()
    return Scenes(rows, {r.background_id: r for r in owned})


def mascot_out(
    mascot: UserMascot, config: GameConfig, outfits: dict[int, MascotOutfit], today: Optional[date] = None,
    scenes: Optional[Scenes] = None,
) -> dict:
    species = mascot.species
    max_level = max(1, config.mascot_max_level)
    worn = []
    for slot in SLOTS:
        outfit = outfits.get(int((mascot.outfit or {}).get(slot) or 0))
        if outfit is not None:
            worn.append({"slot": slot, "id": outfit.id, "name": outfit.name, **_image(outfit)})
    state = mood(mascot, config, today)
    return {
        "id": mascot.id, "species_id": mascot.species_id,
        "name": mascot.nickname or species.name, "nickname": mascot.nickname, "species_name": species.name,
        **_image(species), "rarity": species.rarity, "bonus_pct": species.bonus_pct,
        "level": mascot.level, "max_level": max_level, "is_max_level": mascot.level >= max_level,
        "xp": mascot.xp, "xp_to_next": xp_to_next(mascot.level, config), "total_xp": mascot.total_xp,
        "mood": state, "mood_label": MOOD_LABELS[state],
        "is_active": mascot.is_active, "serial_number": mascot.serial_number, "max_supply": species.max_supply,
        "outfit": worn, "anchors": anchors_of(species), "care_coins": care_coins(mascot, config),
        "background": background_scene(scenes.of(mascot)) if scenes else None,
    }


async def _owned_mascots(db: AsyncSession, user_id: int, lock: bool = False) -> list[UserMascot]:
    q = select(UserMascot).where(UserMascot.user_id == user_id).order_by(UserMascot.id)
    if lock:
        q = q.with_for_update(of=UserMascot).execution_options(populate_existing=True)
    return list((await db.execute(q)).unique().scalars().all())


async def _owned_outfits(db: AsyncSession, user_id: int) -> dict[int, UserMascotOutfit]:
    rows = (await db.execute(select(UserMascotOutfit).where(UserMascotOutfit.user_id == user_id))).unique().scalars().all()
    return {r.outfit_id: r for r in rows}


async def _coin_feeds_today(db: AsyncSession, user_id: int, today: date) -> int:
    return int((await db.execute(
        select(func.count()).select_from(MascotFeeding).where(
            MascotFeeding.user_id == user_id, MascotFeeding.feed_date == today, MascotFeeding.source == "coins",
        )
    )).scalar_one())


async def view(db: AsyncSession, user: User) -> dict:
    config = await get_config(db)
    today = local_today()
    mascots = await _owned_mascots(db, user.id)
    owned_outfits = await _owned_outfits(db, user.id)
    outfits_by_id = {r.outfit_id: r.outfit for r in owned_outfits.values()}
    by_species = {m.species_id: m for m in mascots}
    species = (await db.execute(select(MascotSpecies).order_by(MascotSpecies.sort_order, MascotSpecies.id))).scalars().all()
    foods = (await db.execute(
        select(MascotFood).where(MascotFood.is_active.is_(True)).order_by(MascotFood.sort_order, MascotFood.id)
    )).scalars().all()
    outfits = (await db.execute(select(MascotOutfit).order_by(MascotOutfit.sort_order, MascotOutfit.id))).scalars().all()
    scenes = await _scenes(db, user.id)
    active = next((m for m in mascots if m.is_active), None)
    cared = active is not None and active.last_care_day == today
    feeds = await _coin_feeds_today(db, user.id, today)
    quest = await _today_quest(db, user.id, today) if active and config.mascot_quest_enabled else None
    return {
        "enabled": config.mascots_enabled,
        "active": mascot_out(active, config, outfits_by_id, today, scenes) if active else None,
        "mascots": [mascot_out(m, config, outfits_by_id, today, scenes) for m in mascots],
        "can_pick_starter": not mascots,
        "species": [species_out(s, by_species.get(s.id)) for s in species if s.is_active or s.id in by_species],
        "foods": [food_out(f) for f in foods],
        "outfits": [outfit_out(o, owned_outfits.get(o.id)) for o in outfits if o.is_active or o.id in owned_outfits],
        "backgrounds": [
            background_out(b, scenes.owned.get(b.id)) for b in scenes.rows if b.is_active or b.id in scenes.owned
        ],
        "slots": [{"code": code, "label": label} for code, label in SLOTS.items()],
        "care": {
            "cared_today": cared,
            "xp": config.mascot_care_xp,
            "coins": care_coins(active, config) if active else 0,
        },
        "growth": {
            "login_xp": config.mascot_login_xp, "game_xp": config.mascot_game_xp,
            "games_daily_cap": config.mascot_games_daily_cap,
            "games_today": active.games_counted if active and active.games_day == today else 0,
        },
        "coin_feeds_left": max(0, config.mascot_coin_feeds_per_day - feeds),
        "quest": quest_out(quest, config) if quest else None,
        "balance": user.balance,
    }


async def public_view(db: AsyncSession, user_id: int) -> dict:
    """The active mascot of any player (read-only: no growth sync)."""
    config = await get_config(db)
    if not config.mascots_enabled:
        return {"enabled": False, "active": None, "count": 0}
    mascots = await _owned_mascots(db, user_id)
    active = next((m for m in mascots if m.is_active), None)
    outfits_by_id = {r.outfit_id: r.outfit for r in (await _owned_outfits(db, user_id)).values()}
    scenes = await _scenes(db, user_id) if active else None
    return {
        "enabled": True,
        "active": mascot_out(active, config, outfits_by_id, None, scenes) if active else None,
        "count": len(mascots),
    }


def badge_out(mascot: UserMascot, outfits: dict[int, MascotOutfit]) -> dict:
    """The compact mascot shown by a player's name in a PvP match."""
    species = mascot.species
    worn = []
    for slot in SLOTS:
        outfit = outfits.get(int((mascot.outfit or {}).get(slot) or 0))
        if outfit is not None:
            worn.append({"slot": slot, "id": outfit.id, "name": outfit.name, **_image(outfit)})
    return {
        "name": mascot.nickname or species.name, **_image(species), "rarity": species.rarity,
        "level": mascot.level, "outfit": worn, "anchors": anchors_of(species),
    }


def forget_badge(user_id: int) -> None:
    _badge_cache.pop(user_id, None)


async def match_badges(db: AsyncSession, user_ids: list[Optional[int]]) -> dict[int, Optional[dict]]:
    """Active mascots of the given players (None = has none), for match
    screens. Read-only; cached per player for _BADGE_TTL."""
    config = await get_config(db)
    ids = {uid for uid in user_ids if uid}
    if not config.mascots_enabled or not ids:
        return {}
    now = datetime.now(timezone.utc)
    out: dict[int, Optional[dict]] = {}
    for uid in ids:
        hit = _badge_cache.get(uid)
        if hit is not None and now - hit[0] < _BADGE_TTL:
            out[uid] = hit[1]
    missing = ids - out.keys()
    if missing:
        mascots = (await db.execute(
            select(UserMascot).where(UserMascot.user_id.in_(missing), UserMascot.is_active.is_(True))
        )).unique().scalars().all()
        worn_ids = {int(v) for m in mascots for v in (m.outfit or {}).values() if v}
        outfits = {o.id: o for o in (await db.execute(
            select(MascotOutfit).where(MascotOutfit.id.in_(worn_ids))
        )).scalars().all()} if worn_ids else {}
        by_user = {m.user_id: m for m in mascots}
        for uid in missing:
            mascot = by_user.get(uid)
            out[uid] = badge_out(mascot, outfits) if mascot is not None else None
            _badge_cache[uid] = (now, out[uid])
    return out


def sides_from(badges: dict[int, Optional[dict]], viewer_id: int, opponent_user_id: Optional[int]) -> dict:
    """`my_mascot` / `opponent_mascot` out of badges already fetched — a
    list of matches asks `match_badges` once for every player in it."""
    return {
        "my_mascot": badges.get(viewer_id),
        "opponent_mascot": badges.get(opponent_user_id) if opponent_user_id else None,
    }


async def match_sides(db: AsyncSession, viewer_id: int, opponent_user_id: Optional[int]) -> dict:
    """`my_mascot` / `opponent_mascot` for a match payload (a bot has none)."""
    return sides_from(await match_badges(db, [viewer_id, opponent_user_id]), viewer_id, opponent_user_id)


# --- «Задание талисмана» -------------------------------------------------------------------


def _quest_modes(config: GameConfig) -> list[str]:
    return [k for k, (_n, _r, flag) in QUEST_MODES.items() if flag is None or getattr(config, flag, True)]


def _quest_rewards(config: GameConfig) -> tuple[int, int]:
    return max(0, config.mascot_care_xp * config.mascot_quest_xp_multiplier), max(0, config.mascot_quest_coins)


def quest_out(quest: MascotDailyQuest, config: GameConfig) -> dict:
    xp, coins = (quest.xp, quest.coins) if quest.completed_at else _quest_rewards(config)
    if quest.kind == "play_mode":
        name, route, _ = QUEST_MODES.get(quest.mode or "", (quest.mode or "", "/play", None))
        title, hint = f"Сыграй в «{name}»", "Давно мы туда не заглядывали!"
    elif quest.kind == "win_match":
        title, hint, route = "Выиграй матч", "Арена, Тактико, Стратего, Мордобой или Пенальти", "/play"
    elif quest.kind == "open_pack":
        title, hint, route = "Открой пак", "Хочу посмотреть, кто попадётся!", "/packs"
    else:
        title, hint, route = "Сделай обмен", "Обменяйся картами с другим игроком", "/trades"
    return {
        "kind": quest.kind, "mode": quest.mode, "title": title, "hint": hint, "route": route,
        "done": quest.completed_at is not None, "xp": xp, "coins": coins,
        "xp_multiplier": config.mascot_quest_xp_multiplier,
    }


async def _last_played(db: AsyncSession, user_id: int, keys: list[str]) -> dict[str, Optional[datetime]]:
    from app.services.admin_analytics_service import MODE_SOURCES

    out: dict[str, Optional[datetime]] = {}
    for src in MODE_SOURCES:
        if src.key not in keys:
            continue
        last = None
        for col in src.user_cols:
            q = select(func.max(src.ts)).select_from(src.model)
            if src.join is not None:
                q = q.join(*src.join)
            ts = (await db.execute(q.where(col == user_id))).scalar_one_or_none()
            if ts is not None and (last is None or ensure_aware(ts) > last):
                last = ensure_aware(ts)
        out[src.key] = last
    return out


async def _pick_quest(db: AsyncSession, user_id: int, config: GameConfig, today: date) -> tuple[str, Optional[str]]:
    """Today's ask: a mode the player has never played or left longest ago
    (one of the two stalest), or a win / a pack / a trade."""
    rng = random.Random(f"mascot-quest:{user_id}:{today.isoformat()}")
    modes = _quest_modes(config)
    weights = {k: w for k, w in QUEST_WEIGHTS.items() if k != "play_mode" or modes}
    kind = rng.choices(list(weights), weights=list(weights.values()))[0]
    if kind != "play_mode":
        return kind, None
    last = await _last_played(db, user_id, modes)
    never = [m for m in modes if last.get(m) is None]
    if never:
        return kind, rng.choice(never)
    stalest = sorted(modes, key=lambda m: last[m])[:2]
    return kind, rng.choice(stalest)


async def _quest_done(db: AsyncSession, quest: MascotDailyQuest) -> bool:
    """Did the player do what was asked after it was asked?"""
    since = ensure_aware(quest.created_at)
    uid = quest.user_id
    if quest.kind == "play_mode":
        from app.services.admin_analytics_service import MODE_SOURCES

        src = next((s for s in MODE_SOURCES if s.key == quest.mode), None)
        if src is None:
            return False
        for col in src.user_cols:
            q = select(src.ts).select_from(src.model)
            if src.join is not None:
                q = q.join(*src.join)
            if (await db.execute(q.where(col == uid, src.ts >= since).limit(1))).first():
                return True
        return False
    if quest.kind == "open_pack":
        from app.models.pack import PackOpening

        return (await db.execute(
            select(PackOpening.id).where(PackOpening.user_id == uid, PackOpening.created_at >= since).limit(1)
        )).first() is not None
    if quest.kind == "trade":
        from app.models.enums import TradeStatus
        from app.models.trade import TradeOffer

        # Only trades that count for tasks (the per-pair daily cap against farms).
        return (await db.execute(select(TradeOffer.id).where(
            (TradeOffer.sender_id == uid) | (TradeOffer.receiver_id == uid),
            TradeOffer.status == TradeStatus.accepted, TradeOffer.resolved_at >= since,
            TradeOffer.counts_for_progress.is_(True),
        ).limit(1))).first() is not None
    if quest.kind == "win_match":
        from app.models.enums import MatchResult
        from app.models.match import Match
        from app.models.mordoboi import MordoboiMatch
        from app.models.penalty import PenaltyMatch
        from app.models.stratego import StrategoMatch
        from app.models.tactico import TacticoMatch

        if (await db.execute(select(Match.id).where(
            Match.user_id == uid, Match.result == MatchResult.win, Match.created_at >= since,
        ).limit(1))).first():
            return True
        # `result` is from the creator's side: the other side wins on a «loss».
        for model in (TacticoMatch, StrategoMatch, MordoboiMatch, PenaltyMatch):
            won = ((model.user_id == uid) & (model.result == MatchResult.win)) | (
                (model.opponent_user_id == uid) & (model.result == MatchResult.loss))
            if (await db.execute(select(model.id).where(won, model.resolved_at >= since).limit(1))).first():
                return True
        return False
    return False


async def _today_quest(db: AsyncSession, user_id: int, today: date, lock: bool = False) -> Optional[MascotDailyQuest]:
    q = select(MascotDailyQuest).where(MascotDailyQuest.user_id == user_id, MascotDailyQuest.quest_date == today)
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(q)).scalar_one_or_none()


async def _quest_tick(db: AsyncSession, user: User, config: GameConfig) -> None:
    """GET /mascots: asks today's quest, or pays it once it is done.
    Reads first; takes the player's row lock only to write."""
    if not config.mascot_quest_enabled:
        return
    today = local_today()
    quest = await _today_quest(db, user.id, today)
    if quest is not None and (quest.completed_at is not None or not await _quest_done(db, quest)):
        return
    locked = await lock_user_for_update(db, user.id)
    mascot = await _active_locked(db, locked.id)
    if mascot is None:
        await db.rollback()
        return
    quest = await _today_quest(db, locked.id, today, lock=True)
    if quest is None:
        kind, mode = await _pick_quest(db, locked.id, config, today)
        db.add(MascotDailyQuest(user_id=locked.id, quest_date=today, kind=kind, mode=mode, user_mascot_id=mascot.id))
    elif quest.completed_at is None and await _quest_done(db, quest):
        xp, coins = _quest_rewards(config)
        await _sync(db, mascot, config)
        add_xp(mascot, xp, config)
        quest.completed_at = datetime.now(timezone.utc)
        quest.user_mascot_id, quest.xp, quest.coins = mascot.id, xp, coins
        db.add(quest)
        if coins > 0:
            await credit_coins(
                db, locked, coins, TransactionType.mascot_quest_coins, "Талисман: задание дня",
                related_object_type="user_mascot", related_object_id=mascot.id,
            )
        forget_badge(locked.id)
    try:
        await db.commit()
    except IntegrityError:  # a parallel request asked today's quest first
        await db.rollback()


# --- actions --------------------------------------------------------------------------------


def _check_enabled(config: GameConfig) -> None:
    if not config.mascots_enabled:
        raise ConflictError("Талисманы сейчас недоступны", details={"reason": "disabled"})


async def _active_locked(db: AsyncSession, user_id: int) -> Optional[UserMascot]:
    return (await db.execute(
        select(UserMascot).where(UserMascot.user_id == user_id, UserMascot.is_active.is_(True))
        .with_for_update(of=UserMascot).execution_options(populate_existing=True)
    )).unique().scalar_one_or_none()


async def _own_locked(db: AsyncSession, user_id: int, user_mascot_id: int) -> UserMascot:
    row = (await db.execute(
        select(UserMascot).where(UserMascot.id == user_mascot_id, UserMascot.user_id == user_id)
        .with_for_update(of=UserMascot).execution_options(populate_existing=True)
    )).unique().scalar_one_or_none()
    if row is None:
        raise NotFoundError("Этого талисмана у тебя нет")
    return row


async def _view_after(db: AsyncSession, locked: User, **extra) -> dict:
    await db.refresh(locked)
    forget_badge(locked.id)
    out = await view(db, locked)
    out.update(extra)
    out["new_balance"] = locked.balance
    return out


async def refresh(db: AsyncSession, user: User) -> dict:
    """GET /mascots: grows the active mascot from logins and games first."""
    config = await get_config(db)
    if config.mascots_enabled:
        now = datetime.now(timezone.utc)
        active = (await db.execute(
            select(UserMascot.login_synced_day, UserMascot.games_synced_at)
            .where(UserMascot.user_id == user.id, UserMascot.is_active.is_(True))
        )).first()
        # The profile opens this often: re-count at most once a minute
        # (care / feeding sync anyway before they add XP).
        fresh = active is not None and active.login_synced_day == _local_day(now) and active.games_synced_at is not None \
            and now - ensure_aware(active.games_synced_at) < _SYNC_EVERY
        if active is not None and not fresh:
            await lock_user_for_update(db, user.id)
            mascot = await _active_locked(db, user.id)
            if mascot is not None:
                await _sync(db, mascot, config)
                await db.commit()
        if active is not None:
            await _quest_tick(db, user, config)
            await db.refresh(user)
    return await view(db, user)


async def grant(db: AsyncSession, user_id: int, species: MascotSpecies, source: str) -> UserMascot:
    """Adds `species` (row-locked by the caller when it is sold) to the
    player; numbered within its edition; the first mascot becomes active.
    The caller holds the user lock and commits."""
    has_active = (await db.execute(
        select(UserMascot.id).where(UserMascot.user_id == user_id, UserMascot.is_active.is_(True))
    )).first() is not None
    serial = None
    if source != "starter":
        species.sold_count += 1
        serial = species.sold_count
        db.add(species)
    now = datetime.now(timezone.utc)
    row = UserMascot(
        user_id=user_id, species_id=species.id, source=source, serial_number=serial, is_active=not has_active,
        level=1, xp=0, total_xp=0, outfit={}, acquired_at=now, login_synced_day=None, games_synced_at=now,
    )
    row.species = species
    db.add(row)
    await db.flush()
    return row


async def _owns_species(db: AsyncSession, user_id: int, species_id: int) -> bool:
    return (await db.execute(select(UserMascot.id).where(
        UserMascot.user_id == user_id, UserMascot.species_id == species_id,
    ))).first() is not None


async def _lock_species(db: AsyncSession, species_id: int) -> MascotSpecies:
    species = (await db.execute(
        select(MascotSpecies).where(MascotSpecies.id == species_id).with_for_update()
        .execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if species is None:
        raise NotFoundError("Талисман не найден")
    return species


async def check_species_buyable(db: AsyncSession, user_id: int, species: MascotSpecies) -> None:
    if not species.is_active:
        raise ConflictError("Этот талисман больше не продаётся")
    if species.max_supply is not None and species.sold_count >= species.max_supply:
        raise ConflictError("Тираж распродан")
    if await _owns_species(db, user_id, species.id):
        raise ConflictError("Этот талисман уже у тебя")


async def pick_starter(db: AsyncSession, user: User, species_id: int) -> dict:
    """The free first mascot (only while the player has none)."""
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    if await _owned_mascots(db, locked.id):
        raise ConflictError("Стартовый талисман уже выбран")
    species = await db.get(MascotSpecies, species_id)
    if species is None or not species.is_active or not species.is_starter:
        raise NotFoundError("Этого талисмана нельзя взять бесплатно")
    await grant(db, locked.id, species, "starter")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("Стартовый талисман уже выбран")
    return await _view_after(db, locked)


async def buy_species(db: AsyncSession, user: User, species_id: int) -> dict:
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    species = await _lock_species(db, species_id)
    if species.coins_price <= 0:
        raise ConflictError("Этот талисман продаётся только за звёзды")
    await check_species_buyable(db, locked.id, species)
    await debit_coins(
        db, locked, species.coins_price, TransactionType.mascot_purchase, f"Талисман «{species.name}»",
        related_object_type="mascot_species", related_object_id=species.id,
    )
    await grant(db, locked.id, species, "coins")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("Этот талисман уже у тебя")
    return await _view_after(db, locked)


async def set_active(db: AsyncSession, user: User, user_mascot_id: int) -> dict:
    """Switches the active mascot. The old one is synced first (it keeps
    what it earned); the new one grows from now on."""
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    target = await _own_locked(db, locked.id, user_mascot_id)
    if not target.is_active:
        current = await _active_locked(db, locked.id)
        if current is not None:
            await _sync(db, current, config)
            current.is_active = False
            db.add(current)
            await db.flush()  # the one-active partial unique index sees the old one off first
        now = datetime.now(timezone.utc)
        target.is_active = True
        target.login_synced_day = _local_day(now)
        target.games_synced_at = now
        target.games_day = None
        target.games_counted = 0
        db.add(target)
    await db.commit()
    return await _view_after(db, locked)


async def rename(db: AsyncSession, user: User, user_mascot_id: int, nickname: Optional[str]) -> dict:
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    target = await _own_locked(db, locked.id, user_mascot_id)
    target.nickname = (nickname or "").strip()[:24] or None
    db.add(target)
    await db.commit()
    return await _view_after(db, locked)


async def care(db: AsyncSession, user: User) -> dict:
    """«Позаботиться»: once a local day — XP and the level's coins."""
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    mascot = await _active_locked(db, locked.id)
    if mascot is None:
        raise ConflictError("Сначала заведи талисман")
    today = local_today()
    if mascot.last_care_day == today or (await db.execute(select(MascotDailyCare.id).where(
        MascotDailyCare.user_id == locked.id, MascotDailyCare.care_date == today,
    ))).first():
        raise ConflictError("Сегодня ты уже позаботился о талисмане — приходи завтра")
    await _sync(db, mascot, config)
    coins = care_coins(mascot, config)
    gained = add_xp(mascot, config.mascot_care_xp, config)
    mascot.last_care_day = today
    db.add(mascot)
    db.add(MascotDailyCare(
        user_id=locked.id, care_date=today, user_mascot_id=mascot.id, xp=config.mascot_care_xp, coins=coins,
    ))
    if coins > 0:
        await credit_coins(
            db, locked, coins, TransactionType.mascot_care_coins, "Талисман: забота дня",
            related_object_type="user_mascot", related_object_id=mascot.id,
        )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("Сегодня ты уже позаботился о талисмане — приходи завтра")
    return await _view_after(db, locked, cared_coins=coins, cared_xp=config.mascot_care_xp, levels_gained=gained)


def _check_food(food: Optional[MascotFood]) -> MascotFood:
    if food is None or not food.is_active:
        raise NotFoundError("Угощение не найдено")
    return food


async def feed(db: AsyncSession, user: User, food_id: int, purchase_key: Optional[str] = None) -> dict:
    """Feeds the active mascot for coins (idempotent by purchase_key)."""
    config = await get_config(db)
    _check_enabled(config)
    if purchase_key and (await db.execute(select(MascotFeeding.id).where(
        MascotFeeding.user_id == user.id, MascotFeeding.purchase_key == purchase_key,
    ))).first():
        return await _view_after(db, user)
    locked = await lock_user_for_update(db, user.id)
    food = _check_food(await db.get(MascotFood, food_id))
    if food.coins_price <= 0:
        raise ConflictError("Это угощение продаётся только за звёзды")
    mascot = await _active_locked(db, locked.id)
    if mascot is None:
        raise ConflictError("Сначала заведи талисман")
    today = local_today()
    if await _coin_feeds_today(db, locked.id, today) >= config.mascot_coin_feeds_per_day:
        raise ConflictError("Талисман сыт — за монеты больше сегодня не покормить", details={"reason": "feed_limit"})
    await debit_coins(
        db, locked, food.coins_price, TransactionType.mascot_purchase, f"Угощение «{food.name}» для талисмана",
        related_object_type="mascot_food", related_object_id=food.id,
    )
    await _sync(db, mascot, config)
    gained = add_xp(mascot, food.xp, config)
    db.add(mascot)
    db.add(MascotFeeding(
        user_id=locked.id, user_mascot_id=mascot.id, food_id=food.id, feed_date=today, source="coins", xp=food.xp,
        purchase_key=purchase_key,
    ))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if purchase_key:
            return await _view_after(db, user)
        raise
    return await _view_after(db, locked, fed_xp=food.xp, levels_gained=gained)


async def _lock_outfit(db: AsyncSession, outfit_id: int) -> MascotOutfit:
    outfit = (await db.execute(
        select(MascotOutfit).where(MascotOutfit.id == outfit_id).with_for_update()
        .execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if outfit is None:
        raise NotFoundError("Наряд не найден")
    return outfit


async def _owns_outfit(db: AsyncSession, user_id: int, outfit_id: int) -> bool:
    return (await db.execute(select(UserMascotOutfit.id).where(
        UserMascotOutfit.user_id == user_id, UserMascotOutfit.outfit_id == outfit_id,
    ))).first() is not None


async def check_outfit_buyable(db: AsyncSession, user_id: int, outfit: MascotOutfit) -> None:
    if not outfit.is_active:
        raise ConflictError("Этот наряд больше не продаётся")
    if outfit.max_supply is not None and outfit.sold_count >= outfit.max_supply:
        raise ConflictError("Тираж распродан")
    if await _owns_outfit(db, user_id, outfit.id):
        raise ConflictError("Этот наряд уже у тебя")


async def grant_outfit(db: AsyncSession, user_id: int, outfit: MascotOutfit, source: str) -> UserMascotOutfit:
    """Adds `outfit` (row-locked by the caller) and puts it on the active
    mascot when that slot is free. The caller holds the user lock, commits."""
    outfit.sold_count += 1
    db.add(outfit)
    row = UserMascotOutfit(user_id=user_id, outfit_id=outfit.id, source=source, serial_number=outfit.sold_count)
    db.add(row)
    await db.flush()
    active = await _active_locked(db, user_id)
    if active is not None and not (active.outfit or {}).get(outfit.slot):
        active.outfit = {**(active.outfit or {}), outfit.slot: outfit.id}
        db.add(active)
        await db.flush()
    return row


async def buy_outfit(db: AsyncSession, user: User, outfit_id: int) -> dict:
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    outfit = await _lock_outfit(db, outfit_id)
    if outfit.coins_price <= 0:
        raise ConflictError("Этот наряд продаётся только за звёзды")
    await check_outfit_buyable(db, locked.id, outfit)
    await debit_coins(
        db, locked, outfit.coins_price, TransactionType.mascot_purchase, f"Наряд для талисмана «{outfit.name}»",
        related_object_type="mascot_outfit", related_object_id=outfit.id,
    )
    await grant_outfit(db, locked.id, outfit, "coins")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("Этот наряд уже у тебя")
    return await _view_after(db, locked)


async def equip(db: AsyncSession, user: User, user_mascot_id: int, slot: str, outfit_id: Optional[int]) -> dict:
    """Puts an owned outfit on a mascot (outfit_id=None takes the slot off)."""
    config = await get_config(db)
    _check_enabled(config)
    if slot not in SLOTS:
        raise ConflictError("Неизвестное место для наряда")
    locked = await lock_user_for_update(db, user.id)
    mascot = await _own_locked(db, locked.id, user_mascot_id)
    outfit = dict(mascot.outfit or {})
    if outfit_id is None:
        outfit.pop(slot, None)
    else:
        item = await db.get(MascotOutfit, outfit_id)
        if item is None or not await _owns_outfit(db, locked.id, outfit_id):
            raise NotFoundError("Этого наряда у тебя нет")
        if item.slot != slot:
            raise ConflictError(f"Этот наряд надевается на место «{SLOTS.get(item.slot, item.slot)}»")
        outfit[slot] = outfit_id
    mascot.outfit = outfit
    db.add(mascot)
    await db.commit()
    return await _view_after(db, locked)


async def _lock_background(db: AsyncSession, background_id: int) -> MascotBackground:
    bg = (await db.execute(
        select(MascotBackground).where(MascotBackground.id == background_id).with_for_update()
        .execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if bg is None:
        raise NotFoundError("Фон не найден")
    return bg


async def _owns_background(db: AsyncSession, user_id: int, background_id: int) -> bool:
    return (await db.execute(select(UserMascotBackground.id).where(
        UserMascotBackground.user_id == user_id, UserMascotBackground.background_id == background_id,
    ))).first() is not None


async def check_background_buyable(db: AsyncSession, user_id: int, bg: MascotBackground) -> None:
    if not bg.is_active:
        raise ConflictError("Этот фон больше не продаётся")
    if is_free_background(bg):
        raise ConflictError("Этот фон и так бесплатный")
    if bg.max_supply is not None and bg.sold_count >= bg.max_supply:
        raise ConflictError("Тираж распродан")
    if await _owns_background(db, user_id, bg.id):
        raise ConflictError("Этот фон уже у тебя")


async def grant_background(db: AsyncSession, user_id: int, bg: MascotBackground, source: str) -> UserMascotBackground:
    """Adds `bg` (row-locked by the caller) and puts it behind the active
    mascot right away. The caller holds the user lock and commits."""
    bg.sold_count += 1
    db.add(bg)
    row = UserMascotBackground(user_id=user_id, background_id=bg.id, source=source, serial_number=bg.sold_count)
    db.add(row)
    await db.flush()
    active = await _active_locked(db, user_id)
    if active is not None:
        active.background_id = bg.id
        db.add(active)
        await db.flush()
    return row


async def buy_background(db: AsyncSession, user: User, background_id: int) -> dict:
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    bg = await _lock_background(db, background_id)
    await check_background_buyable(db, locked.id, bg)
    if bg.coins_price <= 0:
        raise ConflictError("Этот фон продаётся только за звёзды")
    await debit_coins(
        db, locked, bg.coins_price, TransactionType.mascot_purchase, f"Фон для талисмана «{bg.name}»",
        related_object_type="mascot_background", related_object_id=bg.id,
    )
    await grant_background(db, locked.id, bg, "coins")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("Этот фон уже у тебя")
    return await _view_after(db, locked)


async def set_background(db: AsyncSession, user: User, user_mascot_id: int, background_id: Optional[int]) -> dict:
    """Puts a free or owned scene behind a mascot (None = the default one)."""
    config = await get_config(db)
    _check_enabled(config)
    locked = await lock_user_for_update(db, user.id)
    mascot = await _own_locked(db, locked.id, user_mascot_id)
    if background_id is not None:
        bg = await db.get(MascotBackground, background_id)
        usable = bg is not None and (
            (bg.is_active and is_free_background(bg)) or await _owns_background(db, locked.id, background_id)
        )
        if not usable:
            raise NotFoundError("Этого фона у тебя нет")
    mascot.background_id = background_id
    db.add(mascot)
    await db.commit()
    return await _view_after(db, locked)


# --- Stars ("mascot_species|food|outfit|background:<id>") -------------------------------------

STARS_KINDS = ("mascot_species", "mascot_food", "mascot_outfit", "mascot_background")


async def stars_order(db: AsyncSession, user: User, kind: str, item_id: int) -> tuple[str, int, str, str]:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    config = await get_config(db)
    _check_enabled(config)
    if kind == "species":
        species = await db.get(MascotSpecies, item_id)
        if species is None:
            raise NotFoundError("Талисман не найден")
        if species.stars_price <= 0:
            raise ConflictError("Этот талисман продаётся только за монеты")
        await check_species_buyable(db, user.id, species)
        edition = f" Лимитированный тираж: {species.max_supply} шт." if species.max_supply else ""
        return (
            f"mascot_species:{species.id}", species.stars_price, f"Талисман «{species.name}»",
            f"Талисман для твоего профиля.{edition} {species.description}".strip(),
        )
    if kind == "food":
        food = _check_food(await db.get(MascotFood, item_id))
        if food.stars_price <= 0:
            raise ConflictError("Это угощение продаётся только за монеты")
        if (await db.execute(select(UserMascot.id).where(
            UserMascot.user_id == user.id, UserMascot.is_active.is_(True),
        ))).first() is None:
            raise ConflictError("Сначала заведи талисман")
        return (
            f"mascot_food:{food.id}", food.stars_price, food.name,
            f"Угощение для активного талисмана: +{food.xp} опыта. {food.description}".strip(),
        )
    if kind == "outfit":
        outfit = await db.get(MascotOutfit, item_id)
        if outfit is None:
            raise NotFoundError("Наряд не найден")
        if outfit.stars_price <= 0:
            raise ConflictError("Этот наряд продаётся только за монеты")
        await check_outfit_buyable(db, user.id, outfit)
        edition = f" Лимитированный тираж: {outfit.max_supply} шт." if outfit.max_supply else ""
        return (
            f"mascot_outfit:{outfit.id}", outfit.stars_price, f"Наряд «{outfit.name}»",
            f"Наряд для талисмана (только внешний вид).{edition} {outfit.description}".strip(),
        )
    if kind == "background":
        bg = await db.get(MascotBackground, item_id)
        if bg is None:
            raise NotFoundError("Фон не найден")
        await check_background_buyable(db, user.id, bg)
        if bg.stars_price <= 0:
            raise ConflictError("Этот фон продаётся только за монеты")
        edition = f" Лимитированный тираж: {bg.max_supply} шт." if bg.max_supply else ""
        return (
            f"mascot_background:{bg.id}", bg.stars_price, f"Фон «{bg.name}»",
            f"Сцена за талисманом в профиле (только внешний вид).{edition} {bg.description}".strip(),
        )
    raise ConflictError("Неизвестная покупка")


async def validate_stars(db: AsyncSession, invoice) -> tuple[bool, str]:
    """pre_checkout: still for sale at the frozen price (supply included)."""
    if not (await get_config(db)).mascots_enabled:
        return False, "Талисманы сейчас недоступны"
    kind, _, arg = invoice.shop_product.partition(":")
    try:
        item_id = int(arg)
    except ValueError:
        return False, "Unknown order"
    try:
        if kind == "mascot_species":
            species = await db.get(MascotSpecies, item_id)
            if species is None or species.stars_price <= 0 or species.stars_price != invoice.stars_amount:
                return False, "Этот талисман больше не продаётся"
            await check_species_buyable(db, invoice.user_id, species)
        elif kind == "mascot_food":
            food = await db.get(MascotFood, item_id)
            if food is None or not food.is_active or food.stars_price <= 0 or food.stars_price != invoice.stars_amount:
                return False, "Это угощение больше не продаётся"
            if (await db.execute(select(UserMascot.id).where(
                UserMascot.user_id == invoice.user_id, UserMascot.is_active.is_(True),
            ))).first() is None:
                return False, "Сначала заведи талисман"
        elif kind == "mascot_outfit":
            outfit = await db.get(MascotOutfit, item_id)
            if outfit is None or outfit.stars_price <= 0 or outfit.stars_price != invoice.stars_amount:
                return False, "Этот наряд больше не продаётся"
            await check_outfit_buyable(db, invoice.user_id, outfit)
        elif kind == "mascot_background":
            bg = await db.get(MascotBackground, item_id)
            if bg is None or bg.stars_price <= 0 or bg.stars_price != invoice.stars_amount:
                return False, "Этот фон больше не продаётся"
            await check_background_buyable(db, invoice.user_id, bg)
        else:
            return False, "Unknown order"
    except ConflictError as exc:
        return False, exc.message
    return True, ""


async def _refund(db: AsyncSession, user: User, coins_price: int, stars: int, what: str, obj_type: str, obj_id: int) -> int:
    coins = coins_price or stars * _REFUND_COINS_PER_STAR
    locked = await lock_user_for_update(db, user.id)
    await credit_coins(
        db, locked, coins, TransactionType.mascot_refund, f"{what} — возврат монетами",
        related_object_type=obj_type, related_object_id=obj_id,
    )
    return coins


async def deliver_stars(db: AsyncSession, user: User, invoice) -> dict:
    """Already paid (called under the invoice row lock — idempotent there):
    delivered even if switched off or sold out meanwhile (pre-checkout
    enforced that). Something that can't be delivered any more (owned after
    a paid race, no mascot to feed) is refunded in coins. The caller commits."""
    config = await get_config(db)
    kind, _, arg = invoice.shop_product.partition(":")
    item_id = int(arg)
    await lock_user_for_update(db, user.id)
    if kind == "mascot_species":
        species = await _lock_species(db, item_id)
        if await _owns_species(db, user.id, species.id):
            coins = await _refund(db, user, species.coins_price, species.stars_price,
                                  f"Талисман «{species.name}» уже был", "mascot_species", species.id)
            return {"kind": kind, "name": species.name, "refunded_coins": coins}
        await grant(db, user.id, species, "stars")
        return {"kind": kind, "name": species.name}
    if kind == "mascot_outfit":
        outfit = await _lock_outfit(db, item_id)
        if await _owns_outfit(db, user.id, outfit.id):
            coins = await _refund(db, user, outfit.coins_price, outfit.stars_price,
                                  f"Наряд «{outfit.name}» уже был", "mascot_outfit", outfit.id)
            return {"kind": kind, "name": outfit.name, "refunded_coins": coins}
        await grant_outfit(db, user.id, outfit, "stars")
        return {"kind": kind, "name": outfit.name}
    if kind == "mascot_background":
        bg = await _lock_background(db, item_id)
        if await _owns_background(db, user.id, bg.id):
            coins = await _refund(db, user, bg.coins_price, bg.stars_price,
                                  f"Фон «{bg.name}» уже был", "mascot_background", bg.id)
            return {"kind": kind, "name": bg.name, "refunded_coins": coins}
        await grant_background(db, user.id, bg, "stars")
        return {"kind": kind, "name": bg.name}
    if kind == "mascot_food":
        food = await db.get(MascotFood, item_id)
        if food is None:
            raise NotFoundError("Угощение не найдено")
        mascot = await _active_locked(db, user.id)
        if mascot is None:
            coins = await _refund(db, user, food.coins_price, food.stars_price,
                                  f"Угощение «{food.name}»: нет талисмана", "mascot_food", food.id)
            return {"kind": kind, "name": food.name, "refunded_coins": coins}
        await _sync(db, mascot, config)
        gained = add_xp(mascot, food.xp, config)
        db.add(mascot)
        db.add(MascotFeeding(
            user_id=user.id, user_mascot_id=mascot.id, food_id=food.id, feed_date=local_today(), source="stars",
            xp=food.xp,
        ))
        await db.flush()
        return {"kind": kind, "name": food.name, "xp": food.xp, "levels_gained": gained}
    raise NotFoundError("Unknown product")


# --- admin -----------------------------------------------------------------------------------


def admin_species_out(species: MascotSpecies) -> dict:
    return {
        **species_out(species), "is_active": species.is_active, "sort_order": species.sort_order,
        "custom_anchors": species.anchors,
    }


def admin_food_out(food: MascotFood) -> dict:
    return {**food_out(food), "is_active": food.is_active, "sort_order": food.sort_order}


def admin_outfit_out(outfit: MascotOutfit) -> dict:
    return {**outfit_out(outfit), "is_active": outfit.is_active, "sort_order": outfit.sort_order}


def admin_background_out(bg: MascotBackground) -> dict:
    return {**background_out(bg), "is_active": bg.is_active, "sort_order": bg.sort_order}


async def admin_catalog(db: AsyncSession) -> dict:
    species = (await db.execute(select(MascotSpecies).order_by(MascotSpecies.sort_order, MascotSpecies.id))).scalars().all()
    foods = (await db.execute(select(MascotFood).order_by(MascotFood.sort_order, MascotFood.id))).scalars().all()
    outfits = (await db.execute(select(MascotOutfit).order_by(MascotOutfit.sort_order, MascotOutfit.id))).scalars().all()
    backgrounds = (await db.execute(
        select(MascotBackground).order_by(MascotBackground.sort_order, MascotBackground.id)
    )).scalars().all()
    owners = dict((await db.execute(
        select(UserMascot.species_id, func.count()).group_by(UserMascot.species_id)
    )).all())
    return {
        "rarities": list(RARITIES),
        "slots": [{"code": code, "label": label} for code, label in SLOTS.items()],
        "species": [{**admin_species_out(s), "owners": int(owners.get(s.id, 0))} for s in species],
        "foods": [admin_food_out(f) for f in foods],
        "outfits": [admin_outfit_out(o) for o in outfits],
        "backgrounds": [admin_background_out(b) for b in backgrounds],
        "default_anchors": DEFAULT_ANCHORS,
    }


def _validate(model, row) -> None:
    if getattr(row, "rarity", "common") not in RARITIES:
        raise ConflictError(f"Неизвестная редкость: {row.rarity}")
    if model is MascotOutfit and row.slot not in SLOTS:
        raise ConflictError(f"Неизвестное место наряда: {row.slot}")
    if model is MascotSpecies and row.anchors is not None:
        anchors = row.anchors
        if not isinstance(anchors, dict) or any(
            slot not in SLOTS or not isinstance(p, (list, tuple)) or len(p) != 3
            or not all(isinstance(v, (int, float)) and 0 <= v <= 100 for v in p)
            for slot, p in anchors.items()
        ):
            raise ConflictError("Точки нарядов: {слот: [x%, y%, ширина%]}, числа от 0 до 100")
    if model is MascotBackground and not re.fullmatch(r"#[0-9a-fA-F]{6},#[0-9a-fA-F]{6}", row.gradient or ""):
        raise ConflictError("Градиент фона: два цвета через запятую, например #1f3b2d,#0b1410")
    # A starter species and a background may be free (a free background belongs to everyone).
    free = (model is MascotSpecies and row.is_starter) or model is MascotBackground
    if not free and row.coins_price <= 0 and row.stars_price <= 0:
        raise ConflictError("Укажи цену в монетах и/или в звёздах")
    if getattr(row, "max_supply", None) is not None and row.max_supply < row.sold_count:
        raise ConflictError("Нельзя сделать тираж меньше уже проданного")


async def admin_save(db: AsyncSession, model, data: dict, row_id: Optional[int], missing: str):
    if row_id is None:
        row = model(**data)
        if hasattr(row, "sold_count"):
            row.sold_count = 0
        db.add(row)
    else:
        row = await db.get(model, row_id)
        if row is None:
            raise NotFoundError(missing)
        for key, value in data.items():
            setattr(row, key, value)
    _validate(model, row)
    await db.flush()
    await db.refresh(row)
    return row


async def admin_in_use(db: AsyncSession, model, row_id: int) -> bool:
    """A row players already have can't be deleted (switch it off)."""
    if model is MascotSpecies:
        q = select(UserMascot.id).where(UserMascot.species_id == row_id)
    elif model is MascotOutfit:
        q = select(UserMascotOutfit.id).where(UserMascotOutfit.outfit_id == row_id)
    elif model is MascotBackground:
        q = select(UserMascotBackground.id).where(UserMascotBackground.background_id == row_id)
    else:
        q = select(MascotFeeding.id).where(MascotFeeding.food_id == row_id)
    return (await db.execute(q.limit(1))).first() is not None


async def admin_grant(db: AsyncSession, species_id: int, user_id: int) -> dict:
    if await db.get(User, user_id) is None:
        raise NotFoundError("Пользователь не найден")
    await lock_user_for_update(db, user_id)
    species = await _lock_species(db, species_id)
    if await _owns_species(db, user_id, species.id):
        raise ConflictError("Этот талисман у игрока уже есть")
    row = await grant(db, user_id, species, "admin")
    return {"user_mascot_id": row.id, "serial_number": row.serial_number}
