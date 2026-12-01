"""«❄️ Зимняя сказка» — the winter / New Year event (December → Christmas).

Built on the «🎃 Ночь тыкв» recipe: one switch (GameConfig.winter_enabled),
the dates (winter_starts_at / winter_ends_at) and every number in
GameConfig.winter_settings (DEFAULT_SETTINGS fills the keys an admin never
touched).

- Snowflakes ❄️ are a balance of their own (WinterWallet, one per event key),
  never coins. They drop from rewarded games (the wallet_service.credit_coins
  hook, capped per day), from claimed tasks and activity chests, and doubly
  from the «Йети» boss of «Контратака».
- «Новогодний календарь»: one door a local day from the event's first day
  (door n belongs to start + n − 1). Today's door is free; a missed door can
  still be opened later for `late_price` snowflakes while the event runs;
  a future door stays shut. A door is a reward_bundle_service bundle (coins /
  card of a rarity / the event pack / badge) plus optional snowflakes; the
  event pack falls back to `fallback_coins` while the pack isn't on sale.
- «Лавка Деда Мороза» trades snowflakes for the one-card event pack (never
  sold for coins), the «Скаутский пак» (with the scout's collection), coins,
  skill tokens, the limited badge and three exclusive cosmetics; it also
  shows the event pack's Stars twin, bought through the usual Stars pack
  invoice. An item has a limit for the event and / or a day — idempotent by
  the client's key.

Every mutation runs with the user row locked (lock_user_for_update), and every
door / purchase / drop is a WinterLedger row with a unique ref_key, so a
retried request pays once; the caller of the hooks commits.
"""
import copy
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import func, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import app_timezone, ensure_aware, local_today
from app.models.badge import Badge, UserBadge
from app.models.card_collection import CardCollection
from app.models.monetization import Cosmetic
from app.models.enums import CardSource, TransactionType
from app.models.game_config import GameConfig
from app.models.pack import Pack
from app.models.user import User
from app.models.winter import WinterLedger, WinterWallet
from app.schemas.badge import BadgeOut
from app.schemas.monetization import CosmeticOut
from app.schemas.winter import (
    WinterBuyOut,
    WinterDoorOut,
    WinterDoorResultOut,
    WinterShopItemOut,
    WinterStateOut,
)
from app.services import reward_bundle_service
from app.services.reward_bundle_service import Bundle
from app.services.wallet_service import credit_coins, lock_user_for_update

SHOP_KINDS = ("pack", "scout", "stars_pack", "coins", "skill_tokens", "badge", "cosmetic")
# A cosmetic item names its winter_settings id key in "slot".
COSMETIC_SLOTS = ("background_id", "frame_id", "card_skin_id")
RARITIES = ("common", "rare", "epic", "legendary", "diamond")

# 31 doors: small gifts on weekdays, a bigger one every 7th day, the final
# door on the 31st. "pack": true = the event pack (pack_id below, coins
# `fallback_coins` until it is on sale), "badge": true = the event badge.
_CALENDAR: list[dict] = [
    {"coins": 300}, {"flakes": 20}, {"coins": 400}, {"card_rarity": "rare"}, {"flakes": 30}, {"coins": 600},
    {"pack": True, "fallback_coins": 1500, "big": True},
    {"coins": 400}, {"flakes": 50}, {"card_rarity": "rare"}, {"coins": 700}, {"flakes": 50}, {"coins": 800},
    {"card_rarity": "epic", "big": True},
    {"coins": 500}, {"flakes": 60}, {"card_rarity": "rare"}, {"coins": 900}, {"flakes": 60}, {"coins": 1000},
    {"pack": True, "fallback_coins": 1500, "big": True},
    {"coins": 600}, {"flakes": 70}, {"card_rarity": "epic", "big": True}, {"coins": 1200}, {"flakes": 70},
    {"card_rarity": "epic"}, {"coins": 1500, "big": True}, {"flakes": 100},
    {"pack": True, "fallback_coins": 2000, "big": True},
    {"coins": 3000, "card_rarity": "legendary", "badge": True, "big": True},
]

DEFAULT_SETTINGS: dict[str, Any] = {
    # Drops
    "flakes_per_game": 5,
    "flakes_games_daily_cap": 100,
    "flakes_per_task": 6,
    "flakes_per_daily_chest": 15,
    "flakes_per_weekly_chest": 30,
    # «Йети»: standing until the final whistle multiplies the game's snowflakes.
    "boss_enabled": True,
    "boss_multiplier": 2,
    # «Новогодний календарь»
    "calendar": _CALENDAR,
    "late_price": 25,
    # What the event is made of (ids set by the migration / the admin).
    "pack_id": None,
    "stars_pack_id": None,
    "scout_pack_id": None,
    "badge_id": None,
    "collection_id": None,
    "background_id": None,
    "frame_id": None,
    "card_skin_id": None,
    # «Лавка Деда Мороза»; limit = for the whole event, daily_limit = a local
    # day, 0 = unlimited. A pack / scout / stars_pack / badge item without its
    # id takes the id above; a cosmetic names its id key in "slot";
    # skill_code null = a random skill. A stars_pack has no snowflake price —
    # its Stars price and daily limit are the pack's own.
    "shop": [
        {"code": "winter_pack", "kind": "pack", "title": "Пак «Зимняя сказка»", "price": 30, "limit": 0,
         "daily_limit": 10, "pack_id": None},
        {"code": "winter_pack_stars", "kind": "stars_pack", "title": "Пак «Зимняя сказка» ⭐", "price": 0, "limit": 0,
         "pack_id": None},
        {"code": "scout_pack", "kind": "scout", "title": "Скаутский пак", "price": 40, "limit": 0,
         "daily_limit": 10, "pack_id": None},
        {"code": "bg_winter", "kind": "cosmetic", "title": "Фон «Зимняя ночь»", "price": 120, "limit": 1,
         "slot": "background_id"},
        {"code": "frame_ice", "kind": "cosmetic", "title": "Рамка аватара «Иней»", "price": 80, "limit": 1,
         "slot": "frame_id"},
        {"code": "card_skin_ice", "kind": "cosmetic", "title": "Обводка карточек «Иней»", "price": 100,
         "limit": 1, "slot": "card_skin_id"},
        {"code": "coins", "kind": "coins", "title": "Мешок монет", "price": 25, "amount": 400, "limit": 10},
        {"code": "skill_tokens", "kind": "skill_tokens", "title": "Жетоны навыков", "price": 40, "amount": 2,
         "limit": 5, "skill_code": None},
        {"code": "badge_2026", "kind": "badge", "title": "Значок «Снеговик 2026»", "price": 150, "limit": 1,
         "badge_id": None},
    ],
}

# A fixed default window: 01.12 for 31 days (through 31.12), local time.
_DEFAULT_START = (12, 1)
_DEFAULT_DAYS = 31


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


async def _config(db: AsyncSession) -> Optional[GameConfig]:
    """The config row from the identity map (never created here); reloaded
    when an earlier commit of this session expired it."""
    config = await db.get(GameConfig, 1)
    if config is not None and inspect(config).expired_attributes:
        await db.refresh(config)
    return config


def settings_of(config: GameConfig) -> dict[str, Any]:
    out = copy.deepcopy(DEFAULT_SETTINGS)
    out.update({k: v for k, v in (config.winter_settings or {}).items() if k in DEFAULT_SETTINGS})
    return out


def window(config: GameConfig) -> tuple[datetime, datetime]:
    if config.winter_starts_at and config.winter_ends_at:
        return ensure_aware(config.winter_starts_at), ensure_aware(config.winter_ends_at)
    year = local_today().year
    start = datetime(year, *_DEFAULT_START, tzinfo=app_timezone())
    return start, start + timedelta(days=_DEFAULT_DAYS)


def is_active(config: Optional[GameConfig], now: Optional[datetime] = None) -> bool:
    if config is None or not config.winter_enabled:
        return False
    start, end = window(config)
    return start <= (now or _now()) < end


def event_key(config: GameConfig) -> str:
    return f"winter-{window(config)[0].astimezone(app_timezone()).year}"


def _first_day(config: GameConfig) -> date:
    return window(config)[0].astimezone(app_timezone()).date()


def _today_n(config: GameConfig, now: Optional[datetime] = None) -> int:
    """The number of today's door (1 on the first day; may exceed the calendar)."""
    return (local_today(now) - _first_day(config)).days + 1


def _calendar(s: dict) -> list[dict]:
    return [d for d in (s.get("calendar") or []) if isinstance(d, dict)]


async def _wallet(db: AsyncSession, user_id: int, key: str, create: bool = False) -> Optional[WinterWallet]:
    """The caller holds the user's row lock, so creating the row can't race."""
    wallet = await db.get(WinterWallet, (user_id, key))
    if wallet is None and create:
        wallet = WinterWallet(user_id=user_id, event_key=key, flakes=0, earned_total=0, games_flakes_today=0)
        db.add(wallet)
        await db.flush()
    return wallet


async def _ledger(
    db: AsyncSession, wallet: WinterWallet, kind: str, delta: int, *,
    ref_key: Optional[str] = None, item_code: Optional[str] = None, details: Optional[dict] = None,
) -> Optional[WinterLedger]:
    """Moves snowflakes and writes the ledger row. With a ref_key already
    used by this player it is a no-op (returns None) — the once guarantee."""
    if delta < 0 and wallet.flakes + delta < 0:
        raise ConflictError("Не хватает снежинок", details={"reason": "not_enough_flakes", "flakes": wallet.flakes})
    entry = WinterLedger(
        user_id=wallet.user_id, event_key=wallet.event_key, kind=kind, delta=delta,
        balance_after=wallet.flakes + delta, ref_key=ref_key, item_code=item_code, details=details,
    )
    if ref_key is not None:
        try:
            async with db.begin_nested():
                db.add(entry)
                await db.flush()
        except IntegrityError:
            return None
    else:
        db.add(entry)
    wallet.flakes += delta
    if delta > 0:
        wallet.earned_total += delta
    wallet.updated_at = _now()
    db.add(wallet)
    return entry


async def add_flakes(
    db: AsyncSession, user: User, amount: int, kind: str, *, ref_key: Optional[str] = None,
    config: Optional[GameConfig] = None,
) -> int:
    """Credits snowflakes to a row-locked `user` while the event runs.
    Returns what was added (0 when off, blocked, or the ref_key was used)."""
    config = config or await _config(db)
    if amount <= 0 or not is_active(config) or user.game_rewards_blocked:
        return 0
    wallet = await _wallet(db, user.id, event_key(config), create=True)
    entry = await _ledger(db, wallet, kind, amount, ref_key=ref_key)
    return amount if entry is not None else 0


# --- Drop hooks ------------------------------------------------------------------

async def grant_game_flakes(db: AsyncSession, user: User, tx_type: TransactionType, amount: int) -> int:
    """wallet_service.credit_coins hook: a rewarded game (the season-XP
    transaction types) drops snowflakes, up to the daily cap."""
    from app.services.season_pass_service import SEASON_XP_TX_TYPES

    if amount <= 0 or tx_type not in SEASON_XP_TX_TYPES:
        return 0
    config = await _config(db)
    if not is_active(config) or user.game_rewards_blocked:
        return 0
    s = settings_of(config)
    per_game, cap = _int(s["flakes_per_game"]), _int(s["flakes_games_daily_cap"])
    if per_game <= 0:
        return 0
    wallet = await _wallet(db, user.id, event_key(config), create=True)
    today = local_today().isoformat()
    if wallet.games_day != today:
        wallet.games_day, wallet.games_flakes_today = today, 0
    give = per_game if cap <= 0 else max(0, min(per_game, cap - wallet.games_flakes_today))
    if give <= 0:
        db.add(wallet)
        return 0
    wallet.games_flakes_today += give
    await _ledger(db, wallet, "game", give, details={"tx": tx_type.value})
    return give


async def grant_task_flakes(db: AsyncSession, user: User, user_task_id: int, period_key: Optional[str]) -> int:
    config = await _config(db)
    if not is_active(config):
        return 0
    return await add_flakes(
        db, user, _int(settings_of(config)["flakes_per_task"]), "task",
        ref_key=f"task:{user_task_id}:{period_key or '-'}", config=config,
    )


async def grant_chest_flakes(db: AsyncSession, user: User, period: str, period_key: str, index: int) -> int:
    config = await _config(db)
    if not is_active(config):
        return 0
    s = settings_of(config)
    amount = _int(s["flakes_per_weekly_chest" if period == "weekly" else "flakes_per_daily_chest"])
    return await add_flakes(db, user, amount, "chest", ref_key=f"chest:{period}:{period_key}:{index}", config=config)


# --- «Йети» ----------------------------------------------------------------------

BOSS_CODE = "yeti"


def kontra_boss(config: Optional[GameConfig]) -> Optional[dict]:
    """The event's «Контратака» boss while the event runs, else None."""
    if not is_active(config) or not settings_of(config).get("boss_enabled", True):
        return None
    from app.services.kontra_catalog import WINTER_BOSS

    return dict(WINTER_BOSS, abilities=list(WINTER_BOSS["abilities"]))


async def grant_boss_bonus(db: AsyncSession, user: User, battle_id: int, state: dict) -> int:
    """×boss_multiplier snowflakes of a game for standing against «Йети».
    `user` is row-locked by kontra_service._finish."""
    from app.services.halloween_service import boss_won

    if (state.get("boss") or {}).get("code") != BOSS_CODE or not boss_won(state):
        return 0
    config = await _config(db)
    if not is_active(config):
        return 0
    s = settings_of(config)
    extra = _int(s["flakes_per_game"]) * max(0, _int(s["boss_multiplier"], 1) - 1)
    return await add_flakes(db, user, extra, "boss", ref_key=f"kontra-boss:{battle_id}", config=config)


async def sync_collection(db: AsyncSession) -> Optional[tuple[int, datetime]]:
    """The event's collection (settings.collection_id) is in the album from the
    moment the event is set up until it ends — before the start as a teaser
    «Доступна с …» (its cards drop only from the event packs, closed until
    then) — and off after the end, like «Нам 100 дней». Lazily on the album /
    event reads; an admin toggle of it is overridden while the event is set
    up. Returns (collection_id, start) while the start is still ahead."""
    from app.services.game_config_service import get_config

    config = await get_config(db)
    collection_id = settings_of(config).get("collection_id") if config is not None else None
    if not collection_id:
        return None
    start, end = window(config)
    now = _now()
    want = bool(config.winter_enabled) and now < end
    changed = await db.execute(
        update(CardCollection).where(CardCollection.id == collection_id, CardCollection.is_active.is_not(want))
        .values(is_active=want)
    )
    if changed.rowcount:
        await db.commit()
    return (int(collection_id), start) if want and now < start else None


async def archived_collection(db: AsyncSession) -> Optional[int]:
    """After the event the collection stays in the album as an archive: its
    owners keep their cards on show and everyone sees what it was, while the
    collection itself stays off (`sync_collection`), so nothing drops it."""
    from app.services.game_config_service import get_config

    config = await get_config(db)
    collection_id = settings_of(config).get("collection_id") if config is not None else None
    if not collection_id:
        return None
    start, end = window(config)
    now = _now()
    # It ran (the start has passed) and runs no more: over, or switched off.
    return int(collection_id) if now >= start and not (bool(config.winter_enabled) and now < end) else None


# --- «Новогодний календарь» -----------------------------------------------------

async def _pack_on(db: AsyncSession, pack_id: Optional[int]) -> bool:
    """The event pack is never on sale for coins (its row stays switched
    off): it opens from the shop and the calendar while its collection is on.
    Any other pack — while it is on."""
    pack = await db.get(Pack, pack_id) if pack_id else None
    if pack is None:
        return False
    if pack.is_active:
        return True
    pool = pack.player_pool or ""
    if pool.startswith("collection:"):
        collection = await db.get(CardCollection, _int(pool.split(":", 1)[1]))
        return collection is not None and collection.is_active
    return False


async def _door_bundle(db: AsyncSession, raw: dict, s: dict) -> Bundle:
    """The door's reward; the event pack turns into `fallback_coins` while it
    isn't on sale, a missing badge is simply left out."""
    rarity = raw.get("card_rarity")
    coins = max(0, _int(raw.get("coins")))
    pack_id = _int(raw.get("pack_id")) or (s.get("pack_id") if raw.get("pack") else None) or None
    if pack_id is not None and not await _pack_on(db, pack_id):
        pack_id, coins = None, coins + max(0, _int(raw.get("fallback_coins"), 1000))
    badge_id = _int(raw.get("badge_id")) or (s.get("badge_id") if raw.get("badge") else None) or None
    if badge_id is not None and await db.get(Badge, badge_id) is None:
        badge_id = None
    return Bundle(coins=coins, pack_id=pack_id, card_rarity=rarity if rarity in RARITIES else None, badge_id=badge_id)


async def _opened_doors(db: AsyncSession, user_id: int, key: str) -> set[int]:
    prefix = f"door:{key}:"
    refs = (await db.execute(select(WinterLedger.ref_key).where(
        WinterLedger.user_id == user_id, WinterLedger.event_key == key, WinterLedger.kind == "door",
    ))).scalars().all()
    return {_int(r[len(prefix):]) for r in refs if r and r.startswith(prefix)}


def _door_status(n: int, today_n: int, opened: set[int], active: bool) -> str:
    if n in opened:
        return "opened"
    if n > today_n or not active:
        return "locked" if n > today_n else "missed"
    return "today" if n == today_n else "missed"


async def open_door(db: AsyncSession, user: User, n: int) -> WinterDoorResultOut:
    """Door n of the calendar: today's is free, a missed one costs
    `late_price` snowflakes, a future one is shut. Pays once (ref_key)."""
    from app.services.game_config_service import get_config

    config = await get_config(db)
    if not is_active(config):
        raise ConflictError("Зимняя сказка закончилась — календарь закрыт")
    s = settings_of(config)
    calendar = _calendar(s)
    if not 1 <= n <= len(calendar):
        raise NotFoundError("Такой дверцы нет")
    today_n = _today_n(config)
    if n > today_n:
        raise ConflictError("Эта дверца откроется в свой день", details={"reason": "door_locked"})
    key = event_key(config)
    locked = await lock_user_for_update(db, user.id)
    if locked.game_rewards_blocked:
        raise ConflictError("Награды ивента для этого аккаунта отключены")
    wallet = await _wallet(db, locked.id, key, create=True)
    ref_key = f"door:{key}:{n}"
    if (await db.execute(select(WinterLedger.id).where(
        WinterLedger.user_id == locked.id, WinterLedger.ref_key == ref_key,
    ))).first():
        raise ConflictError("Эта дверца уже открыта")

    raw = calendar[n - 1]
    late = n < today_n
    price = max(0, _int(s["late_price"])) if late else 0
    if wallet.flakes < price:
        raise ConflictError("Не хватает снежинок, чтобы открыть пропущенную дверцу",
                            details={"reason": "not_enough_flakes", "flakes": wallet.flakes, "required": price})
    found = max(0, _int(raw.get("flakes")))
    title = f"Дверца {n}"
    entry = await _ledger(db, wallet, "door", found - price, ref_key=ref_key,
                          details={"late": late, "found": found, "spent": price})
    if entry is None:
        raise ConflictError("Эта дверца уже открыта")
    granted = await reward_bundle_service.grant(
        db, locked, await _door_bundle(db, raw, s), tx_type=TransactionType.winter_reward,
        description=f"Новогодний календарь: дверца {n}", card_source=CardSource.game_reward,
        idempotency_prefix=f"winter-door-{entry.id}", cosmetic_source="winter",
        related_object_type="winter_ledger", related_object_id=entry.id,
    )
    await db.commit()
    await db.refresh(locked)
    return WinterDoorResultOut(
        n=n, late=late, title=title, rewards=granted, flakes=found, flakes_spent=price,
        balance_flakes=wallet.flakes, new_balance=locked.balance,
    )


# --- State -----------------------------------------------------------------------

def _shop_items(s: dict) -> list[dict]:
    items = []
    for raw in s.get("shop") or []:
        if not isinstance(raw, dict) or raw.get("kind") not in SHOP_KINDS or not raw.get("code"):
            continue
        item = dict(raw)
        kind = item["kind"]
        if kind in ("pack", "scout", "stars_pack"):
            default = {"pack": "pack_id", "scout": "scout_pack_id", "stars_pack": "stars_pack_id"}[kind]
            item["pack_id"] = item.get("pack_id") or s.get(default)
        if kind == "badge":
            item["badge_id"] = item.get("badge_id") or s.get("badge_id")
        if kind == "cosmetic":
            item["cosmetic_id"] = item.get("cosmetic_id") or (
                s.get(item["slot"]) if item.get("slot") in COSMETIC_SLOTS else None)
        items.append(item)
    return items


async def _bought_counts(db: AsyncSession, user_id: int, key: str, today: bool = False) -> dict[str, int]:
    """Purchases per item for the event, or since local midnight (`today`)."""
    query = select(WinterLedger.item_code, func.count(WinterLedger.id)).where(
        WinterLedger.user_id == user_id, WinterLedger.event_key == key, WinterLedger.kind == "shop",
    )
    if today:
        # In UTC: SQLite (tests) drops the offset of a bound datetime.
        midnight = datetime.combine(local_today(), time.min, tzinfo=app_timezone()).astimezone(timezone.utc)
        query = query.where(WinterLedger.created_at >= midnight)
    rows = (await db.execute(query.group_by(WinterLedger.item_code))).all()
    return {code: int(n) for code, n in rows}


async def _shop_out(db: AsyncSession, user: User, s: dict, key: str, active: bool) -> list[WinterShopItemOut]:
    from app.services.cosmetic_service import owned_ids
    from app.services.pack_service import is_on_sale, today_count

    bought = await _bought_counts(db, user.id, key)
    bought_today = await _bought_counts(db, user.id, key, today=True)
    owned_cosmetics = await owned_ids(db, user.id)
    out = []
    for item in _shop_items(s):
        kind = item["kind"]
        pack = await db.get(Pack, item["pack_id"]) if item.get("pack_id") else None
        badge = await db.get(Badge, item["badge_id"]) if kind == "badge" and item.get("badge_id") else None
        cosmetic = await db.get(Cosmetic, item["cosmetic_id"]) if kind == "cosmetic" and item.get("cosmetic_id") else None
        limit, daily = _int(item.get("limit")), _int(item.get("daily_limit"))
        n, today = bought.get(item["code"], 0), bought_today.get(item["code"], 0)
        owned = (badge is not None and (await db.execute(
            select(UserBadge.id).where(UserBadge.user_id == user.id, UserBadge.badge_id == badge.id)
        )).first() is not None) or (cosmetic is not None and cosmetic.id in owned_cosmetics)
        if kind == "pack":
            configured = await _pack_on(db, item.get("pack_id"))
        elif kind in ("scout", "stars_pack"):
            configured = pack is not None and pack.is_active and is_on_sale(pack)
        else:
            configured = (kind != "badge" or badge is not None) and (kind != "cosmetic" or cosmetic is not None)
        stars_price = None
        if kind == "stars_pack" and pack is not None:
            # The Stars twin: its own price and daily limit, counted by openings.
            stars_price, daily = pack.stars_price, _int(pack.daily_limit_per_user)
            today = await today_count(db, pack.id, user.id)
        out.append(WinterShopItemOut(
            code=item["code"], kind=kind, title=str(item.get("title") or item["code"]),
            price=_int(item.get("price")), amount=_int(item.get("amount")), limit=limit, bought=n,
            daily_limit=daily, bought_today=today, stars_price=stars_price, owned=owned,
            available=active and configured and (limit <= 0 or n < limit) and (daily <= 0 or today < daily)
            and not owned,
            pack_id=pack.id if pack else None, pack_name=pack.name if pack else None,
            badge=BadgeOut.model_validate(badge) if badge else None,
            cosmetic=CosmeticOut.model_validate(cosmetic) if cosmetic else None,
        ))
    return out


def _next_local_midnight(now: Optional[datetime] = None) -> datetime:
    return datetime.combine(local_today(now) + timedelta(days=1), time.min, tzinfo=app_timezone())


async def get_state(db: AsyncSession, user: User) -> WinterStateOut:
    from app.services.game_config_service import get_config
    from app.services.halloween_service import _collection_out

    config = await get_config(db)
    start, end = window(config)
    if not config.winter_enabled:
        return WinterStateOut(enabled=False, active=False, starts_at=start, ends_at=end)
    now = _now()
    active = is_active(config, now)
    s = settings_of(config)
    key = event_key(config)
    wallet = await _wallet(db, user.id, key)
    boss = kontra_boss(config)
    today = local_today(now).isoformat()
    today_n = _today_n(config, now)
    opened = await _opened_doors(db, user.id, key)
    first = _first_day(config)
    doors = []
    for n, raw in enumerate(_calendar(s), start=1):
        doors.append(WinterDoorOut(
            n=n, date=(first + timedelta(days=n - 1)).isoformat(), status=_door_status(n, today_n, opened, active),
            reward=await reward_bundle_service.describe(db, await _door_bundle(db, raw, s)),
            flakes=max(0, _int(raw.get("flakes"))), big=bool(raw.get("big")),
        ))
    return WinterStateOut(
        enabled=True, active=active, starts_at=start, ends_at=end,
        flakes=wallet.flakes if wallet else 0, earned_total=wallet.earned_total if wallet else 0,
        flakes_per_game=_int(s["flakes_per_game"]),
        games_flakes_today=wallet.games_flakes_today if wallet and wallet.games_day == today else 0,
        games_daily_cap=_int(s["flakes_games_daily_cap"]), flakes_per_task=_int(s["flakes_per_task"]),
        flakes_per_daily_chest=_int(s["flakes_per_daily_chest"]),
        flakes_per_weekly_chest=_int(s["flakes_per_weekly_chest"]),
        boss_multiplier=_int(s["boss_multiplier"], 1), boss_name=boss["name"] if boss else None,
        calendar=doors, calendar_opened=len(opened), late_price=_int(s["late_price"]),
        door_ready=any(d.status == "today" for d in doors), day_resets_at=_next_local_midnight(now),
        shop=await _shop_out(db, user, s, key, active),
        pack_id=s.get("pack_id"), collection=await _collection_out(db, user.id, s.get("collection_id")),
    )


# --- «Лавка Деда Мороза» --------------------------------------------------------

async def buy(db: AsyncSession, user: User, item_code: str, idempotency_key: str,
              focus_collection_id: Optional[int] = None) -> WinterBuyOut:
    """Spends snowflakes on one shop item, all in one transaction under the
    user's row lock; a retried request with the same key returns the first
    result."""
    from app.services.collection_service import grant_collection_rewards_for_new_cards
    from app.services.game_config_service import get_config
    from app.services.halloween_service import _random_skill_code
    from app.services.pack_service import grant_bonus_pack_opening, resolve_focus

    config = await get_config(db)
    if not is_active(config):
        raise ConflictError("Зимняя сказка закончилась — лавка закрыта")
    s = settings_of(config)
    item = next((i for i in _shop_items(s) if i["code"] == item_code), None)
    if item is None:
        raise NotFoundError("Такого товара в лавке нет")
    key = event_key(config)
    ref_key = f"shop:{idempotency_key}"

    locked = await lock_user_for_update(db, user.id)
    previous = (await db.execute(select(WinterLedger).where(
        WinterLedger.user_id == locked.id, WinterLedger.ref_key == ref_key,
    ))).scalar_one_or_none()
    wallet = await _wallet(db, locked.id, key, create=True)
    if previous is not None:
        if previous.item_code != item_code:
            raise ConflictError("Этот ключ покупки уже использован")
        return WinterBuyOut(item_code=item_code, flakes=wallet.flakes, new_balance=locked.balance,
                            **(previous.details or {}).get("result", {}))
    if locked.game_rewards_blocked:
        raise ConflictError("Награды ивента для этого аккаунта отключены")

    kind = item["kind"]
    if kind == "stars_pack":
        raise ConflictError("Этот пак покупается за Stars")
    limit = _int(item.get("limit"))
    if limit > 0 and (await _bought_counts(db, locked.id, key)).get(item_code, 0) >= limit:
        raise ConflictError("Лимит этого товара исчерпан")
    daily = _int(item.get("daily_limit"))
    if daily > 0 and (await _bought_counts(db, locked.id, key, today=True)).get(item_code, 0) >= daily:
        raise ConflictError(f"Сегодня больше нельзя — {daily} в день, приходи завтра",
                            details={"reason": "daily_limit"})
    price = _int(item.get("price"))
    if price <= 0:
        raise ConflictError("Товар ещё не настроен")
    if wallet.flakes < price:
        raise ConflictError("Не хватает снежинок", details={"reason": "not_enough_flakes", "flakes": wallet.flakes,
                                                            "required": price})
    if kind == "pack" and not await _pack_on(db, item.get("pack_id")):
        raise ConflictError("Пак ещё не в продаже")
    focus = None
    if kind == "scout":
        scout = await db.get(Pack, item["pack_id"]) if item.get("pack_id") else None
        if scout is None or not scout.is_active:
            raise ConflictError("Скаутский пак сейчас не в продаже")
        focus = await resolve_focus(db, scout, focus_collection_id)
    cosmetic = None
    if kind == "cosmetic":
        from app.services.cosmetic_service import owned_ids

        cosmetic = await db.get(Cosmetic, item["cosmetic_id"]) if item.get("cosmetic_id") else None
        if cosmetic is None:
            raise ConflictError("Товар ещё не настроен")
        if cosmetic.id in await owned_ids(db, locked.id):
            raise ConflictError("Это у тебя уже есть")
    if kind == "badge":
        badge_id = item.get("badge_id")
        if not badge_id or await db.get(Badge, badge_id) is None:
            raise ConflictError("Значок ещё не настроен")
        if (await db.execute(select(UserBadge.id).where(
            UserBadge.user_id == locked.id, UserBadge.badge_id == badge_id,
        ))).first():
            raise ConflictError("Этот значок у тебя уже есть")

    result: dict[str, Any] = {}
    out = WinterBuyOut(item_code=item_code, flakes=0, new_balance=0)
    entry = await _ledger(db, wallet, "shop", -price, ref_key=ref_key, item_code=item_code)
    if entry is None:
        raise ConflictError("Покупка уже обрабатывается")

    if kind == "coins":
        amount = _int(item.get("amount"))
        await credit_coins(db, locked, amount, TransactionType.winter_reward,
                           f"Лавка Деда Мороза: {item.get('title')}", "winter_ledger", entry.id)
        out.coins = result["coins"] = amount
    elif kind in ("pack", "scout"):
        opened = await grant_bonus_pack_opening(db, locked, item["pack_id"], idempotency_prefix=f"winter-shop-{entry.id}",
                                                source=CardSource.pack, focus_collection_id=focus)
        if opened is not None:
            await grant_collection_rewards_for_new_cards(db, locked, [c.card.player.id for c in opened.cards])
            out.pack_name = result["pack_name"] = opened.pack.name
            out.cards = [c.card for c in opened.cards]
    elif kind == "skill_tokens":
        from app.services.card_skill_service import grant_tokens

        code = item.get("skill_code") or await _random_skill_code(db)
        amount = max(1, _int(item.get("amount"), 1))
        await grant_tokens(db, locked, code, amount, "grant_event", related_object_type="winter_ledger",
                           related_object_id=entry.id, reason="Лавка Деда Мороза")
        out.skill_code, out.skill_tokens = code, amount
        result.update(skill_code=code, skill_tokens=amount)
    elif kind == "cosmetic":
        from app.services.cosmetic_service import grant as grant_cosmetic

        await grant_cosmetic(db, locked.id, cosmetic.id, "winter")
        out.cosmetic = CosmeticOut.model_validate(cosmetic)
        result["cosmetic"] = out.cosmetic.model_dump(mode="json")
    elif kind == "badge":
        badge = await reward_bundle_service.grant_badge(db, locked, item["badge_id"])
        out.badge = BadgeOut.model_validate(badge)
        result["badge"] = out.badge.model_dump(mode="json")

    entry.details = {"result": result}
    db.add(entry)
    await db.commit()
    await db.refresh(locked)
    out.flakes = wallet.flakes
    out.new_balance = locked.balance
    return out


# --- Admin -----------------------------------------------------------------------

async def admin_stats(db: AsyncSession, config: GameConfig) -> dict[str, int]:
    key = event_key(config)
    players, earned, held = (await db.execute(select(
        func.count(WinterWallet.user_id), func.coalesce(func.sum(WinterWallet.earned_total), 0),
        func.coalesce(func.sum(WinterWallet.flakes), 0),
    ).where(WinterWallet.event_key == key))).one()
    by_kind = dict((await db.execute(
        select(WinterLedger.kind, func.count(WinterLedger.id))
        .where(WinterLedger.event_key == key, WinterLedger.kind.in_(("shop", "door"))).group_by(WinterLedger.kind)
    )).all())
    return {"players": int(players), "earned": int(earned), "held": int(held),
            "purchases": int(by_kind.get("shop", 0)), "doors": int(by_kind.get("door", 0))}


def validate_settings(raw: dict) -> dict:
    """Admin input: known keys only, non-negative numbers, sane shop rows and doors."""
    clean: dict[str, Any] = {}
    for k, v in raw.items():
        if k not in DEFAULT_SETTINGS:
            continue
        default = DEFAULT_SETTINGS[k]
        if isinstance(default, bool):
            clean[k] = bool(v)
        elif isinstance(default, int) or (default is None and k.endswith("_id")):
            if v in (None, "", 0) and default is None:
                clean[k] = None
                continue
            n = _int(v, -1)
            if n < 0:
                raise ConflictError(f"«{k}» должно быть неотрицательным числом")
            clean[k] = n
        elif k == "shop":
            if not isinstance(v, list):
                raise ConflictError("Лавка — список товаров")
            codes = set()
            for item in v:
                if not isinstance(item, dict) or item.get("kind") not in SHOP_KINDS or not item.get("code"):
                    raise ConflictError("У товара лавки нужны code и kind "
                                        "(pack / scout / stars_pack / coins / skill_tokens / badge / cosmetic)")
                if item["code"] in codes:
                    raise ConflictError(f"Код товара «{item['code']}» повторяется")
                codes.add(item["code"])
                if item["kind"] == "cosmetic" and item.get("slot") not in COSMETIC_SLOTS and not item.get("cosmetic_id"):
                    raise ConflictError(f"У «{item['code']}» нужен slot ({' / '.join(COSMETIC_SLOTS)})")
                if _int(item.get("limit"), 0) < 0 or _int(item.get("daily_limit"), 0) < 0:
                    raise ConflictError(f"Лимиты товара «{item['code']}» не могут быть отрицательными")
                if item["kind"] != "stars_pack" and _int(item.get("price"), -1) <= 0:
                    raise ConflictError(f"Цена товара «{item['code']}» должна быть больше нуля")
            clean[k] = v
        elif k == "calendar":
            if not isinstance(v, list) or not v:
                raise ConflictError("Календарь — непустой список дверец")
            for i, door in enumerate(v, start=1):
                if not isinstance(door, dict):
                    raise ConflictError(f"Дверца {i}: нужен объект {{coins, flakes, card_rarity, pack, badge}}")
                if _int(door.get("coins"), 0) < 0 or _int(door.get("flakes"), 0) < 0:
                    raise ConflictError(f"Дверца {i}: числа не могут быть отрицательными")
                if door.get("card_rarity") not in (None, "", *RARITIES):
                    raise ConflictError(f"Дверца {i}: неизвестная редкость «{door.get('card_rarity')}»")
            clean[k] = v
        else:
            clean[k] = v
    return clean
