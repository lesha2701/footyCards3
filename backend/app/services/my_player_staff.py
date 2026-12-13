"""«Личный штаб» of «Мой игрок»: four posts around the player filled by the
owner's own «Жители города» (town residents), plus the training routine.

Posts (POSTS): fitness coach, masseur, nutritionist, technique coach. Any
held resident can take any post; one whose title matches the post's
professions works at the full effect, any other at `offpro_pct` of it. The
effect grows with the resident's rarity (`<effect>_<rarity>` keys of
GameConfig.my_player_staff over DEFAULTS). One resident takes one post.

Wages are coins per ISO week (`wage_<rarity>`): hiring pays the current
week, «Оплатить неделю» pays every unpaid member at once — an unpaid or no
longer held member gives nothing (nothing is charged behind the player's
back). Effects:
- fitness: + freshness regeneration per hour (my_player_service.regen_bonus),
  less freshness lost per «Карьера игрока» match, a smaller risk of a
  micro-injury in an intense training;
- massage: «Массаж» once a local day (+ freshness), a smaller injury chance
  in «Карьера игрока» and an injury one round shorter;
- nutrition: + % training XP;
- technique: + XP per training hit and a wider target in the drill (the
  client draws it; hits are the client's anyway, the XP is capped server-side).

The routine (`my_players.routine` JSON): {"staff": {post: {"r": resident_id,
"week": "YYYY-Www"}}, "massage_day": "YYYY-MM-DD"}. Training intensities
(INTENSITIES) trade XP against freshness; «Пик формы» is a streak of
`peak_days` daily trainings in a row — while it holds, +`peak_rating` to the
match rating (my_player_service.match_stats).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import TransactionType
from app.models.my_player import MyPlayer
from app.models.town import UserTownResident
from app.models.user import User
from app.core.timeutil import local_today
from app.services.game_config_service import get_config

RARITIES = ("common", "rare", "epic", "legendary")

# post -> (name, emoji, what it does, title keywords of the fitting professions)
POSTS: dict[str, tuple[str, str, str, tuple[str, ...]]] = {
    "fitness": (
        "Фитнес-тренер", "🏋️", "Свежесть восстанавливается быстрее, в матчах тратится меньше",
        ("фитнес", "атлет", "бегун", "спринтер", "йог", "боксёр", "боксер", "стронгмен", "пловец", "гимнаст",
         "капоэйр", "карате", "сёрф", "серф", "спасател", "танцов", "болист", "велосипед", "прыгун", "роллер",
         "байдар", "скалолаз", "скейт", "теннис", "фехтов", "солдат", "спецназ"),
    ),
    "massage": (
        "Массажист", "💆", "Массаж раз в день, реже травмы в карьере",
        ("массаж", "фельдшер", "врач", "медсест", "физиотерап", "ветеринар", "доктор"),
    ),
    "nutrition": (
        "Диетолог", "🥗", "Больше опыта за тренировку",
        ("диетолог", "повар", "пекар", "кондитер", "бариста", "бармен", "агроном", "фермер", "мороженщ", "лавк", "рынк"),
    ),
    "technique": (
        "Тренер по технике", "🎯", "Шире зона в тренировке и больше опыта за попадание",
        ("тренер", "футбол", "жонглёр", "жонглер", "судья", "смотритель поля", "газон", "фристайл", "вратар",
         "биомехан", "спортивной физики", "скаут", "спортивный директор"),
    ),
}

# (code, name, hint)
INTENSITIES: dict[str, tuple[str, str]] = {
    "recovery": ("Восстановление", "Мало опыта, много свежести"),
    "normal": ("Обычная", "Опыт и немного свежести"),
    "intense": ("Интенсивная", "Больше опыта, минус свежесть, риск микротравмы"),
}

DEFAULTS: dict[str, int] = {
    "enabled": 1,
    "offpro_pct": 50,
    "wage_common": 150, "wage_rare": 300, "wage_epic": 600, "wage_legendary": 1200,
    "fitness_regen_common": 1, "fitness_regen_rare": 2, "fitness_regen_epic": 3, "fitness_regen_legendary": 4,
    "fitness_drain_cut_common": 10, "fitness_drain_cut_rare": 15, "fitness_drain_cut_epic": 20, "fitness_drain_cut_legendary": 30,
    "fitness_risk_cut_common": 25, "fitness_risk_cut_rare": 40, "fitness_risk_cut_epic": 55, "fitness_risk_cut_legendary": 75,
    "massage_fresh_common": 10, "massage_fresh_rare": 15, "massage_fresh_epic": 20, "massage_fresh_legendary": 30,
    "massage_injury_cut_common": 10, "massage_injury_cut_rare": 20, "massage_injury_cut_epic": 30, "massage_injury_cut_legendary": 40,
    "nutrition_xp_pct_common": 5, "nutrition_xp_pct_rare": 10, "nutrition_xp_pct_epic": 15, "nutrition_xp_pct_legendary": 20,
    "technique_hit_xp_common": 1, "technique_hit_xp_rare": 2, "technique_hit_xp_epic": 3, "technique_hit_xp_legendary": 5,
    "technique_zone_pct_common": 10, "technique_zone_pct_rare": 15, "technique_zone_pct_epic": 20, "technique_zone_pct_legendary": 30,
    # Training intensity: XP % of a normal run, freshness after the run.
    "recovery_xp_pct": 50, "recovery_fresh_pct": 250, "intense_xp_pct": 160, "intense_fresh": 15,
    "intense_risk_pct": 12, "micro_injury_fresh": 20,
    # A training played in 2D (chosen in the settings or no WebGL): XP % of a 3D run.
    "training_2d_xp_pct": 70,
    # A slalom gate missed (he runs on): XP off the run, never below the base.
    "gate_miss_xp": 5,
    # «Пик формы»: daily trainings in a row → + rating in matches while the streak holds.
    "peak_days": 5, "peak_rating": 1,
}

# post -> its effects (the keys above without the rarity)
EFFECTS: dict[str, tuple[str, ...]] = {
    "fitness": ("fitness_regen", "fitness_drain_cut", "fitness_risk_cut"),
    "massage": ("massage_fresh", "massage_injury_cut"),
    "nutrition": ("nutrition_xp_pct",),
    "technique": ("technique_hit_xp", "technique_zone_pct"),
}
ZERO = {e: 0 for effects in EFFECTS.values() for e in effects}


def staff_config(config) -> dict[str, int]:
    stored = getattr(config, "my_player_staff", None) or {}
    out = dict(DEFAULTS)
    for key, value in stored.items():
        if key in DEFAULTS and isinstance(value, int) and not isinstance(value, bool):
            out[key] = max(0, value)
    return out


def validate(raw: dict) -> dict:
    out: dict = {}
    for key, value in (raw or {}).items():
        if key not in DEFAULTS:
            raise ValueError(f"неизвестный параметр «{key}»")
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValueError(f"{key}: нужно целое число ≥ 0")
        out[key] = value
    return out


def week_key(now: Optional[datetime] = None) -> str:
    year, week, _ = local_today(now).isocalendar()
    return f"{year}-W{week:02d}"


def routine_of(mp: Optional[MyPlayer]) -> dict:
    raw = dict(getattr(mp, "routine", None) or {}) if mp is not None else {}
    staff = {p: dict(v) for p, v in dict(raw.get("staff") or {}).items() if p in POSTS and isinstance(v, dict)}
    return {**raw, "staff": staff}


def fits(post: str, title: Optional[str]) -> bool:
    low = (title or "").lower().replace("ё", "е")
    return any(k.replace("ё", "е") in low for k in POSTS[post][3])


def _rarity(r) -> str:
    return r if r in RARITIES else "common"


def effect_of(cfg: dict, post: str, rarity: str, match: bool) -> dict[str, int]:
    pct = 100 if match else cfg["offpro_pct"]
    return {e: cfg[f"{e}_{_rarity(rarity)}"] * pct // 100 for e in EFFECTS[post]}


async def _held(db: AsyncSession, user_id: int, ids: list[int]) -> dict[int, UserTownResident]:
    if not ids:
        return {}
    rows = (await db.execute(select(UserTownResident).where(
        UserTownResident.user_id == user_id, UserTownResident.resident_id.in_(ids), UserTownResident.copies > 0,
    ))).scalars().all()
    return {r.resident_id: r for r in rows if r.resident.is_active}


async def members(db: AsyncSession, mp: Optional[MyPlayer], config, now: Optional[datetime] = None) -> dict[str, dict]:
    """Per post: the member, whether he fits, is paid this week and works."""
    if mp is None:
        return {}
    cfg = staff_config(config)
    staff = routine_of(mp)["staff"]
    held = await _held(db, mp.user_id, [int(v.get("r") or 0) for v in staff.values()])
    week = week_key(now)
    out = {}
    for post, entry in staff.items():
        row = held.get(int(entry.get("r") or 0))
        if row is None:
            out[post] = {"resident_id": entry.get("r"), "gone": True, "working": False}
            continue
        res = row.resident
        match = fits(post, res.title)
        paid = entry.get("week") == week
        out[post] = {
            "resident_id": res.id, "name": res.name, "title": res.title, "icon": res.icon, "image_path": res.image_path,
            "rarity": _rarity(res.rarity), "fits": match, "paid": paid, "gone": False,
            "working": bool(cfg["enabled"]) and paid, "wage": cfg[f"wage_{_rarity(res.rarity)}"],
            "effects": effect_of(cfg, post, res.rarity, match),
        }
    return out


async def effects(db: AsyncSession, user_id: int, config=None, mp: Optional[MyPlayer] = None,
                  now: Optional[datetime] = None) -> dict[str, int]:
    """The summed effects of the working members (all keys, 0 when none)."""
    config = config or await get_config(db)
    if mp is None:
        mp = (await db.execute(select(MyPlayer).where(MyPlayer.user_id == user_id))).scalar_one_or_none()
    out = dict(ZERO)
    if mp is None or not (getattr(mp, "routine", None) or {}).get("staff"):
        return out
    for m in (await members(db, mp, config, now)).values():
        if m["working"]:
            for k, v in m["effects"].items():
                out[k] += v
    return out


def peak_active(streak: int, config) -> bool:
    cfg = staff_config(config)
    return cfg["peak_days"] > 0 and streak >= cfg["peak_days"]


async def view(db: AsyncSession, mp: Optional[MyPlayer], config, streak: int, now: Optional[datetime] = None) -> dict:
    cfg = staff_config(config)
    staff = await members(db, mp, config, now)
    today = local_today(now).isoformat()
    massage = staff.get("massage")
    unpaid = sum(m["wage"] for m in staff.values() if not m["gone"] and not m["paid"])
    return {
        "enabled": bool(cfg["enabled"]),
        "week": week_key(now),
        "posts": [
            {"code": code, "name": name, "emoji": emoji, "about": about, "member": staff.get(code)}
            for code, (name, emoji, about, _) in POSTS.items()
        ],
        "unpaid_wages": unpaid,
        "offpro_pct": cfg["offpro_pct"],
        "massage_ready": bool(massage and massage["working"] and routine_of(mp).get("massage_day") != today) if mp else False,
        "intensities": [
            {"code": c, "name": n, "hint": h} for c, (n, h) in INTENSITIES.items()
        ],
        "intensity": {
            "recovery_xp_pct": cfg["recovery_xp_pct"], "intense_xp_pct": cfg["intense_xp_pct"],
            "recovery_fresh_pct": cfg["recovery_fresh_pct"], "intense_fresh": cfg["intense_fresh"],
            "intense_risk_pct": cfg["intense_risk_pct"], "micro_injury_fresh": cfg["micro_injury_fresh"],
        },
        "peak": {
            "days": cfg["peak_days"], "rating": cfg["peak_rating"], "active": peak_active(streak, config),
            "left": max(0, cfg["peak_days"] - streak),
        },
    }


# --- actions ---------------------------------------------------------------------------------

async def _locked(db: AsyncSession, user: User):
    from app.services import my_player_service, wallet_service

    config = await get_config(db)
    my_player_service._require_enabled(config)
    if not staff_config(config)["enabled"]:
        raise ConflictError("Личный штаб сейчас отключён")
    locked = await wallet_service.lock_user_for_update(db, user.id)
    mp = await my_player_service._locked_player(db, user.id)
    return config, locked, mp


async def _pay(db: AsyncSession, locked: User, mp: MyPlayer, amount: int, what: str) -> None:
    from app.services import wallet_service

    if amount > 0:
        await wallet_service.debit_coins(
            db, locked, amount, TransactionType.my_player_staff, f"Мой игрок: {what}",
            related_object_type="my_player", related_object_id=mp.id,
        )


async def hire(db: AsyncSession, user: User, post: str, resident_id: int, now: Optional[datetime] = None) -> dict:
    """Puts a held resident on a post (off any other post) and pays his
    wage for the current week."""
    from app.services import my_player_service

    if post not in POSTS:
        raise NotFoundError("Такого места в штабе нет")
    config, locked, mp = await _locked(db, user)
    row = (await _held(db, user.id, [resident_id])).get(resident_id)
    if row is None:
        raise NotFoundError("Этого жителя у тебя нет")
    routine = routine_of(mp)
    staff = {p: v for p, v in routine["staff"].items() if p != post and int(v.get("r") or 0) != resident_id}
    cfg = staff_config(config)
    await _pay(db, locked, mp, cfg[f"wage_{_rarity(row.resident.rarity)}"], f"{POSTS[post][0]} {row.resident.name}")
    staff[post] = {"r": resident_id, "week": week_key(now)}
    mp.routine = {**routine, "staff": staff}
    await db.commit()
    return await my_player_service.get_view(db, locked)


async def fire(db: AsyncSession, user: User, post: str) -> dict:
    from app.services import my_player_service

    config, locked, mp = await _locked(db, user)
    routine = routine_of(mp)
    if post not in routine["staff"]:
        raise NotFoundError("Это место и так свободно")
    mp.routine = {**routine, "staff": {p: v for p, v in routine["staff"].items() if p != post}}
    await db.commit()
    return await my_player_service.get_view(db, locked)


async def pay_week(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    """Pays this week's wage of every held, unpaid member at once."""
    from app.services import my_player_service

    config, locked, mp = await _locked(db, user)
    routine = routine_of(mp)
    staff = await members(db, mp, config, now)
    due = {p: m for p, m in staff.items() if not m["gone"] and not m["paid"]}
    if not due:
        raise ConflictError("Зарплата на эту неделю уже выплачена")
    await _pay(db, locked, mp, sum(m["wage"] for m in due.values()), "зарплата штаба")
    week = week_key(now)
    mp.routine = {**routine, "staff": {p: ({**v, "week": week} if p in due else v) for p, v in routine["staff"].items()}}
    await db.commit()
    return await my_player_service.get_view(db, locked)


async def massage(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    """«Массаж»: once a local day while the masseur works — + freshness."""
    from app.services import my_player_service

    now = now or datetime.now(timezone.utc)
    config, locked, mp = await _locked(db, user)
    routine = routine_of(mp)
    m = (await members(db, mp, config, now)).get("massage")
    if not m or not m["working"]:
        raise ConflictError("Массажиста нет в штабе или ему не заплатили за неделю")
    today = local_today(now).isoformat()
    if routine.get("massage_day") == today:
        raise ConflictError("Массаж сегодня уже был — приходи завтра")
    bonus = await my_player_service.regen_bonus(db, user.id)
    fresh = my_player_service.freshness_now(mp, config, now, bonus)
    my_player_service.set_freshness(mp, fresh + m["effects"]["massage_fresh"], now)
    mp.routine = {**routine, "massage_day": today}
    await db.commit()
    out = await my_player_service.get_view(db, locked)
    out["massage_fresh"] = m["effects"]["massage_fresh"]
    return out


async def candidates(db: AsyncSession, user: User, post: str) -> list[dict]:
    """The owner's residents for a post: fitting ones first, then by rarity."""
    if post not in POSTS:
        raise NotFoundError("Такого места в штабе нет")
    config = await get_config(db)
    cfg = staff_config(config)
    from app.services import my_player_service

    mp = await my_player_service.get_my_player(db, user.id)
    taken = {int(v.get("r") or 0): p for p, v in routine_of(mp)["staff"].items()}
    rows = (await db.execute(select(UserTownResident).where(
        UserTownResident.user_id == user.id, UserTownResident.copies > 0,
    ))).scalars().all()
    order = {r: i for i, r in enumerate(RARITIES)}
    out = []
    for row in rows:
        res = row.resident
        if not res.is_active:
            continue
        match = fits(post, res.title)
        out.append({
            "resident_id": res.id, "name": res.name, "title": res.title, "icon": res.icon, "image_path": res.image_path,
            "rarity": _rarity(res.rarity), "fits": match, "wage": cfg[f"wage_{_rarity(res.rarity)}"],
            "effects": effect_of(cfg, post, res.rarity, match), "busy_post": taken.get(res.id),
        })
    out.sort(key=lambda c: (not c["fits"], -order[c["rarity"]], c["name"]))
    return out
