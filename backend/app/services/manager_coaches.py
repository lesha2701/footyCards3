"""«Тренерский рынок» and «Карьера тренера» of «Менеджер».

The head coach owns the match day: formation, style, «Установка на матч»,
substitutions (manager_coach). A club's coach is, in this order:

- a row of `manager_coaches` with `club_id` = the club: a coach of the
  market (`kind` npc — generated with a character of manager_coach.TRAITS and
  a reputation) or a real user on his coach career (`kind` user);
- the owner's town resident on the «Главный тренер» seat of «Штат»;
- nobody hired: the assistant coach stands in (manager_coach.INTERIM).

Reputation 0–100 (stars 1–5) moves at the end of every season by the place
against the one the squads' rating promised (a weak club over-achieving is
worth as much as a title), plus the title / promotion / relegation. The stars
set his % to every line (`coach_star_pct`, within staff_caps.coach_pct) and
his asking wage.

Hiring goes through «Переговоры» (manager_talks): wage, seasons, a signing
bonus, a title bonus, the release fee (another president who pays it takes
him), the promised transfer budget. Firing costs `coach_fire_pct` % of the
wage still owed. An npc's wage is euros at every season start (reserved in
the wage bill). A user-coach is paid coins at the end of the season inside
the common per-season wage cap (his own player contract's coins count) —
nothing when he set the tactics in fewer than `coach_active_pct` % of
the rounds. A user may coach one club, never his own nor one of his own
club's division, and only up to the division his licence (C/B/A/Pro by
seasons coached and reputation) allows.
"""
import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import ensure_aware
from app.models.manager_club import ManagerClub, ManagerCoach, ManagerContract, ManagerLedger, ManagerStaff
from app.models.enums import NotificationType, TransactionType
from app.models.user import User
from app.services import manager_coach as coach
from app.services import manager_finance as finance
from app.services import wallet_service
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
LICENCES = ("C", "B", "A", "Pro")
# Free user-coaches shown on a club's market (all of them, before the npc pool).
MARKET_USERS = 100
CONTRACT_SEASONS = (1, 2, 3)
SPENT_KINDS = ("npc_buy", "npc_loan", "transfer_out", "alumni_buy", "coach_release")

# Names of the market's coaches by their character's school.
_FIRST = {
    "spaniard": ["Хави", "Пеп", "Луис", "Унаи", "Висенте", "Рафа", "Хулен"],
    "portuguese": ["Жозе", "Руй", "Нуну", "Паулу", "Андре", "Жорже", "Витор"],
    "frenchman": ["Арсен", "Дидье", "Клод", "Лоран", "Зинедин", "Рюди", "Кристоф"],
    "englishman": ["Гарри", "Рой", "Сэм", "Стив", "Шон", "Эдди", "Грэм"],
    "german": ["Юрген", "Томас", "Ханс", "Юлиан", "Феликс", "Оттмар", "Ральф"],
    "italian": ["Карло", "Антонио", "Массимилиано", "Клаудио", "Роберто", "Стефано", "Лучано"],
}
_LAST = {
    "spaniard": ["Эрнандес", "Гарсия", "Альварес", "Морено", "Эмери", "Бенитес", "Лопетеги"],
    "portuguese": ["Соуза", "Фонсека", "Сантуш", "Перейра", "Виллаш", "Жезуш", "Мендеш"],
    "frenchman": ["Дюбуа", "Лефевр", "Блан", "Гарсия", "Дешан", "Пюэль", "Жиро"],
    "englishman": ["Хэрроу", "Ходжсон", "Аллардайс", "Брюс", "Дайч", "Хау", "Поттер"],
    "german": ["Шмидт", "Мюллер", "Нагель", "Флик", "Тухель", "Рангник", "Хитцфельд"],
    "italian": ["Анчелотти", "Конти", "Раньери", "Аллегри", "Пиоли", "Спаллетти", "Гаттузо"],
}
_GENERIC_FIRST = ["Виктор", "Олег", "Мирча", "Станислав", "Леонид", "Валерий", "Ежи", "Драган", "Милош", "Курбан"]
_GENERIC_LAST = ["Гончаренко", "Луческу", "Семин", "Слуцкий", "Бердыев", "Божович", "Петреску", "Федотов", "Карпин", "Галицкий"]


def _cfg(config) -> dict:
    return finance.cfg(config)


def _list(config, key: str) -> list:
    return [x for x in (_cfg(config).get(key) or [])]


def _at(values: list, i: int, default=0):
    if not values:
        return default
    return values[max(0, min(len(values) - 1, i))]


def enabled(config) -> bool:
    return bool(_cfg(config)["coaches_enabled"])


def stars(reputation: int) -> int:
    return 1 + min(4, max(0, int(reputation)) // 20)


def is_auto(row: Optional[ManagerCoach]) -> bool:
    """Appointed by the board because the president hired nobody."""
    return row is not None and bool((row.terms or {}).get("auto"))


def pct_of(row: ManagerCoach, config) -> int:
    """His % to every line (within staff_caps.coach_pct); the board's
    appointee plays with a malus."""
    if is_auto(row):
        return int(finance._num(_cfg(config)["coach_auto_pct"]))
    cap = finance._num((_cfg(config).get("staff_caps") or {}).get("coach_pct"), 5)
    return int(min(cap, finance._num(_at(_list(config, "coach_star_pct"), stars(row.reputation) - 1, 0))))


def _bought(row: ManagerCoach) -> int:
    """The licence he paid Stars for. `stats` keeps it, but every signing and
    season used to wipe `stats` whole, so it is also read back from the
    purchase line in his history (the only trace those wipes left)."""
    best = int((row.stats or {}).get("licence_bought", 0))
    for line in row.history or []:
        for i, code in enumerate(LICENCES):
            if line == f"🎫 Лицензия {code} куплена":
                best = max(best, i)
    return best


def _fresh_stats(row: ManagerCoach, fresh: dict) -> dict:
    """New per-contract/per-season counters that keep what he bought."""
    bought = _bought(row)
    return {**({"licence_bought": bought} if bought else {}), **fresh}


def licence(row: ManagerCoach, config) -> int:
    """A user's licence 0..3 (C, B, A, Pro): earned by seasons coached and
    reputation, or bought for Stars (`stats["licence_bought"]`, the higher
    wins); an npc counts as Pro."""
    if row.kind != "user":
        return len(LICENCES) - 1
    seasons, reps = _list(config, "coach_licence_seasons"), _list(config, "coach_licence_rep")
    best = 0
    for i in range(len(LICENCES)):
        if row.seasons >= int(_at(seasons, i, 0)) and row.reputation >= int(_at(reps, i, 0)):
            best = i
    return min(len(LICENCES) - 1, max(best, _bought(row)))


def licence_rules(row: ManagerCoach, config) -> list[dict]:
    """Every licence: how it is earned, where it lets him coach, its Stars
    price — only the next one is for sale."""
    have = licence(row, config)
    seasons, reps = _list(config, "coach_licence_seasons"), _list(config, "coach_licence_rep")
    divs, prices = _list(config, "coach_licence_div"), _list(config, "coach_licence_stars")
    return [{"code": code, "seasons": int(_at(seasons, i, 0)), "reputation": int(_at(reps, i, 0)),
             "top_division": int(_at(divs, i, 1)), "have": i <= have,
             "stars": int(_at(prices, i, 0)) if i == have + 1 and int(_at(prices, i, 0)) > 0 else None}
            for i, code in enumerate(LICENCES)]


def _licence_for_sale(row: Optional[ManagerCoach], code: str, config) -> tuple[int, int]:
    """"coach_licence:<i>" → (i, stars) if it is his next licence, else ConflictError."""
    if row is None or row.kind != "user":
        raise ConflictError("Сначала начни карьеру тренера")
    tail = code.split(":", 1)[1] if ":" in code else ""
    if not tail.isdigit():
        raise ConflictError("Нет такой лицензии")
    level = int(tail)
    rule = next((r for i, r in enumerate(licence_rules(row, config)) if i == level), None)
    if rule is None or rule["have"]:
        raise ConflictError("Эта лицензия у тебя уже есть")
    if rule["stars"] is None:
        raise ConflictError("Сначала нужна предыдущая лицензия")
    return level, rule["stars"]


async def licence_stars_order(db: AsyncSession, user_id: int, code: str, config) -> tuple[str, str, str, int]:
    row = await career_of(db, user_id)
    level, price = _licence_for_sale(row, code, config)
    div = top_division_at(level, config)
    return (f"manager:coach_licence:{level}", f"Лицензия тренера {LICENCES[level]}",
            f"Тренируй клубы до дивизиона {div}", price)


async def licence_validate_stars(db: AsyncSession, invoice, config) -> tuple[bool, str]:
    code = invoice.my_player_purchase.split(":", 1)[1]
    try:
        _level, price = _licence_for_sale(await career_of(db, invoice.user_id), code, config)
    except ConflictError as exc:
        return False, exc.message
    return (price == invoice.stars_amount, "Цена изменилась — открой покупку заново")


async def licence_deliver_stars(db: AsyncSession, user: User, invoice, config) -> dict:
    """Paid already — never refuses."""
    code = invoice.my_player_purchase.split(":", 1)[1]
    level = int(code.split(":", 1)[1])
    row = await career_of(db, user.id, lock=True)
    if row is not None:
        row.stats = {**(row.stats or {}), "licence_bought": max(level, _bought(row))}
        flag_modified(row, "stats")
        row.history = [*(row.history or []), f"🎫 Лицензия {LICENCES[level]} куплена"][-30:]
        flag_modified(row, "history")
    return {"kind": "manager_coach_licence", "name": f"Лицензия тренера {LICENCES[level]}"}


def top_division_at(level: int, config) -> int:
    return int(_at(_list(config, "coach_licence_div"), level, 1))


def top_division(row: ManagerCoach, config) -> int:
    """The highest division (1 = the top) he may coach."""
    return int(_at(_list(config, "coach_licence_div"), licence(row, config), 1))


def wage_eur(row: ManagerCoach, config) -> int:
    """What the club pays a season, in euros."""
    if row.kind == "user":
        return max(0, int(row.wage)) * int(config.manager_wage_eur_per_coin)
    return max(0, int(row.wage))


def ask_wage(row: ManagerCoach, division: int, config) -> int:
    """His asking wage at a club of `division`: euros (npc) or coins (user)."""
    if row.kind == "user":
        return int(_at(_list(config, "coach_user_wage"), licence(row, config), 300))
    from app.services import manager_service as ms

    grant = finance.grant_of(division, config)
    return ms._nice(grant * finance._num(_at(_list(config, "coach_wage_pct"), stars(row.reputation) - 1, 1)) / 100)


def release_fee(row: ManagerCoach, config) -> int:
    """What another president pays his club to take him."""
    agreed = int((row.terms or {}).get("release") or 0)
    if agreed > 0:
        return agreed
    return wage_eur(row, config) * max(1, row.seasons_left) * int(_cfg(config)["coach_release_x"])


GOAL_NAMES = {1: "верхняя половина таблицы", 2: "повышение", 3: "чемпионство"}


def goal_met(goal: int, place: int, zone: Optional[str], division: int, config) -> bool:
    """«Цель на сезон»: 1 top half, 2 promotion (top 3 in the top division), 3 the title."""
    from app.services import manager_service as ms

    if goal <= 0:
        return True
    if goal == 1:
        return place <= ms.league_size(config) // 2
    if goal == 2:
        return zone == "up" or (division == 1 and place <= 3)
    return place == 1


def fire_cost(row: ManagerCoach, config) -> int:
    if is_auto(row) or (row.terms or {}).get("goal_failed"):
        return 0  # the board's appointee / a coach who failed his season goal goes for free
    return wage_eur(row, config) * max(1, row.seasons_left) * int(_cfg(config)["coach_fire_pct"]) // 100


async def coach_row(db: AsyncSession, club_id: int, lock: bool = False) -> Optional[ManagerCoach]:
    stmt = select(ManagerCoach).where(ManagerCoach.club_id == club_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one_or_none()


async def career_of(db: AsyncSession, user_id: int, lock: bool = False) -> Optional[ManagerCoach]:
    stmt = select(ManagerCoach).where(ManagerCoach.user_id == user_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one_or_none()


# --- the market's pool ---------------------------------------------------------------------

def _generate(rng: random.Random, key: str) -> ManagerCoach:
    trait = rng.choice(coach.CODES)
    first, last = _FIRST.get(trait, _GENERIC_FIRST), _LAST.get(trait, _GENERIC_LAST)
    # Most coaches are journeymen; a few have a name.
    reputation = rng.choice([5, 10, 15, 20, 25, 30, 35, 40, 45, 55, 65, 80])
    seasons = max(0, reputation // 8 + rng.randint(-1, 3))
    return ManagerCoach(kind="npc", name=f"{rng.choice(first)} {rng.choice(last)}", trait=trait, reputation=reputation,
                        seasons=seasons, titles=rng.randint(0, max(0, reputation // 30)), seeking=True, market_key=key,
                        terms={}, orders={}, stats={}, history=[])


async def ensure_market(db: AsyncSession, key: str, config) -> None:
    """Keep enough free npc coaches on the market (new ones seeded by the
    season key): `coach_market_size`, or every club left without a real coach
    (none, or the board's appointee) plus `coach_market_spare`, up to
    `coach_market_max`."""
    f = _cfg(config)
    appointees = sum(1 for t in (await db.execute(
        select(ManagerCoach.terms).where(ManagerCoach.club_id.is_not(None), ManagerCoach.kind == "npc")
    )).scalars().all() if (t or {}).get("auto"))
    demand = await clubs_seeking_coach_count(db) + appointees + int(finance._num(f["coach_market_spare"]))
    size = max(int(f["coach_market_size"]), min(demand, int(finance._num(f["coach_market_max"], 80))))
    free = (await db.execute(
        select(func.count(ManagerCoach.id)).where(ManagerCoach.kind == "npc", ManagerCoach.club_id.is_(None))
    )).scalar_one()
    if free >= size:
        return
    made = (await db.execute(select(func.count(ManagerCoach.id)).where(ManagerCoach.market_key == key))).scalar_one()
    rng = random.Random(f"coach-market:{key}:{made}")
    for _ in range(size - free):
        db.add(_generate(rng, key))
    await db.flush()


def card(row: ManagerCoach, config, division: Optional[int] = None, club_name: Optional[str] = None) -> dict:
    """A coach for the market / the profile."""
    t = coach.TRAITS.get(row.trait) or coach.TRAITS[coach.INTERIM]
    out = coach.out({**t, "trait": row.trait, "person": row.name, "auto": True}) or {}
    return {
        **out, "id": row.id, "kind": row.kind, "user_id": row.user_id, "reputation": row.reputation,
        "stars": stars(row.reputation), "pct": pct_of(row, config), "seasons_coached": row.seasons, "titles": row.titles,
        "licence": LICENCES[licence(row, config)], "top_division": top_division(row, config),
        "club_id": row.club_id, "club_name": club_name, "seeking": row.seeking,
        "ask_wage": ask_wage(row, division, config) if division else None,
        "wage": row.wage, "wage_eur": wage_eur(row, config), "seasons_left": row.seasons_left,
        "release_fee": release_fee(row, config) if row.club_id else None,
        "terms": dict(row.terms or {}), "history": list(row.history or [])[-12:],
        "subs": {"shift": int(t.get("sub_shift", 0)), "extra": int(t.get("subs", 0))},
        "plan": t.get("plan"), "wants": t.get("wants"),
    }


async def _club_names(db: AsyncSession, ids) -> dict[int, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    return dict((await db.execute(select(ManagerClub.id, ManagerClub.name).where(ManagerClub.id.in_(ids)))).all())


# --- eligibility -------------------------------------------------------------------------------

async def can_coach(db: AsyncSession, row: ManagerCoach, club: ManagerClub, config) -> Optional[str]:
    """Why this coach may not coach this club, or None."""
    if row.kind != "user":
        return None
    if club.owner_id == row.user_id:
        return "Свой клуб тренируешь как президент — тренер нужен другому клубу"
    if club.division < top_division(row, config):
        return f"Лицензия {LICENCES[licence(row, config)]} — только до дивизиона {top_division(row, config)}"
    return None


async def poach_block(db: AsyncSession, row: ManagerCoach, club: ManagerClub, config,
                     now: Optional[datetime] = None) -> Optional[str]:
    """Why another club's coach can't be poached now, or None. A free coach is
    hired any time; one under contract only in the transfer window and not
    right after he signed (`coach_poach_lock_days`)."""
    if not row.club_id or row.club_id == club.id or is_auto(row):
        return None
    now = now or datetime.now(timezone.utc)
    if not await finance.window_open(db, club, now):
        return "Переманить тренера с контрактом можно только в трансферное окно"
    days = float(finance._num(_cfg(config)["coach_poach_lock_days"]))
    if row.hired_at is not None and now - ensure_aware(row.hired_at) < timedelta(days=days):
        return "Только что подписал контракт — переманить можно в следующее окно"
    return None


# --- the market view -----------------------------------------------------------------------

async def market(db: AsyncSession, user: User) -> dict:
    """The club's coach, his firing cost, and who can be invited."""
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    key = await finance.upcoming_key(db, datetime.now(timezone.utc))
    await ensure_market(db, key, config)
    mine = await coach_row(db, club.id)
    # Players seeking a club come first and all of them: ranked together with
    # the npc pool (up to coach_market_max, reputations up to 80) a new
    # user-coach (reputation 10) never made the top 30 and nobody could hire him.
    free_users = (await db.execute(
        select(ManagerCoach).where(ManagerCoach.club_id.is_(None), ManagerCoach.seeking.is_(True),
                                   ManagerCoach.kind == "user")
        .order_by(ManagerCoach.reputation.desc(), ManagerCoach.id).limit(MARKET_USERS)
    )).scalars().all()
    free_npc = (await db.execute(
        select(ManagerCoach).where(ManagerCoach.club_id.is_(None), ManagerCoach.seeking.is_(True),
                                   ManagerCoach.kind != "user")
        .order_by(ManagerCoach.reputation.desc(), ManagerCoach.id).limit(30)
    )).scalars().all()
    free = [*free_users, *free_npc]
    hired = (await db.execute(
        select(ManagerCoach).where(ManagerCoach.club_id.is_not(None), ManagerCoach.club_id != club.id)
        .order_by(ManagerCoach.reputation.desc(), ManagerCoach.id).limit(8)
    )).scalars().all()
    names = await _club_names(db, [c.club_id for c in hired] + [club.id])
    rows = []
    for c in [*free, *hired]:
        if c.kind == "user" and c.user_id == user.id:
            continue
        why = await can_coach(db, c, club, config) or await poach_block(db, c, club, config)
        rows.append({**card(c, config, club.division, names.get(c.club_id)), "blocked": why})
    boss = await coach.coach_of(db, club)
    window = await finance.window_open(db, club)
    await db.commit()  # the market's new coaches are kept
    return {
        "enabled": enabled(config), "window_open": window,
        "coach": {**(card(mine, config, club.division, club.name) if mine else coach.out(boss) or {}),
                  "source": boss.get("source"), "fire_cost": fire_cost(mine, config) if mine else 0},
        "market": rows,
    }


# --- signing / firing ----------------------------------------------------------------------

async def _drop_resident_coach(db: AsyncSession, club: ManagerClub) -> None:
    from app.services import manager_staff as staff

    for s in await staff.staff_of(db, club.id):
        if s.role == "coach":
            await db.delete(s)
    data = staff.office(club)
    if data.pop("coach", None) is not None:
        staff.save(club, data)


async def sign(db: AsyncSession, club: ManagerClub, row: ManagerCoach, terms: dict, config, now: Optional[datetime] = None) -> None:
    """«Переговоры» agreed: he takes the (locked) club. Inside the caller's
    transaction; raises when the deal can't happen any more."""
    from app.services import manager_service as ms

    now = now or datetime.now(timezone.utc)
    # A coach is hired any time — mid-season he takes over from the round it is at.
    why = await can_coach(db, row, club, config) or await poach_block(db, row, club, config, now)
    if why:
        raise ConflictError(why)
    current = await coach_row(db, club.id, lock=True)
    if is_auto(current):  # the board's appointee steps aside for the president's choice
        await _leave(db, current, "")
        current = None
    if current is not None and current.id != row.id:
        raise ConflictError(f"У клуба уже есть тренер — {current.name}. Сначала уволь его")
    key = await finance.upcoming_key(db, now)
    seasons = int(terms.get("seasons") or 1)
    if seasons not in CONTRACT_SEASONS:
        raise ConflictError("Контракт тренера — на 1, 2 или 3 сезона")
    wage = max(0, int(terms.get("wage") or 0))
    if row.kind == "user":
        wage = min(wage, int(config.manager_live_wage_max))
    signing = max(0, int(terms.get("signing") or 0)) if row.kind != "user" else 0
    release = 0
    old_club = None
    if row.club_id and row.club_id != club.id:  # poached: his club gets the release fee
        release = release_fee(row, config)
        old_club = await db.get(ManagerClub, row.club_id)
    week = wage if row.kind != "user" else wage * int(config.manager_wage_eur_per_coin)
    reserved = await ms.start_bill(db, club, config)
    need = signing + release + week
    if need > club.budget - reserved:
        raise ConflictError(ms._short_of(need, club.budget, reserved))
    if signing:
        await finance.book(db, club, "coach_signing", -signing, key, note=row.name)
    if release and old_club is not None:
        await finance.book(db, club, "coach_release", -release, key, note=row.name)
        locked = (await ms._lock_clubs(db, [old_club.id]))[old_club.id]
        await finance.book(db, locked, "coach_sold", release, key, note=row.name)
        await notify(db, locked.owner_id, NotificationType.manager_event, f"«{club.name}» переманил тренера",
                     f"{row.name} уходит: клуб заплатил отступные {ms.money(release)}. Найди нового тренера на рынке",
                     related_object_type=RELATED, related_object_id=locked.id)
    await _drop_resident_coach(db, club)
    row.club_id = club.id
    row.wage = wage
    row.seasons_left = seasons
    row.terms = {k: int(terms[k]) for k in ("title_bonus", "release", "budget", "goal") if int(terms.get(k) or 0) > 0}
    row.orders = {}
    row.stats = _fresh_stats(row, {})
    flag_modified(row, "stats")
    row.seeking = False
    row.hired_at = now
    flag_modified(row, "terms")
    await db.flush()
    if row.kind == "user":
        await notify(db, row.user_id, NotificationType.manager_event, f"🧢 Ты — главный тренер «{club.name}»",
                     "Тактика на каждый матч — твоя: схема, стиль, установка. «Менеджер» → «Я» → «Карьера тренера»",
                     related_object_type=RELATED, related_object_id=club.id)


async def _leave(db: AsyncSession, row: ManagerCoach, why: str) -> None:
    club_id = row.club_id
    row.club_id = None
    row.seasons_left = 0
    row.seeking = True
    row.orders = {}
    await db.flush()
    if row.kind == "user" and club_id:
        await notify(db, row.user_id, NotificationType.manager_event, "🧢 Ты больше не тренер клуба", why,
                     related_object_type=RELATED, related_object_id=club_id)


async def fire(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    row = await coach_row(db, club.id, lock=True)
    if row is None:
        from app.services import manager_staff as staff

        if any(s.role == "coach" for s in await staff.staff_of(db, club.id)):
            raise ConflictError("Своего жителя с поста тренера убирают в «Штате»")
        raise NotFoundError("У клуба нет тренера")
    cost = fire_cost(row, config)
    if cost > club.budget:
        raise ConflictError(f"Неустойка тренеру {ms.money(cost)} — в бюджете не хватает")
    key = await finance.upcoming_key(db, datetime.now(timezone.utc))
    await finance.book(db, club, "coach_fire", -cost, key, note=row.name)
    await _leave(db, row, f"«{club.name}» расторг контракт. Ищи новый клуб на тренерском рынке")
    await db.commit()
    return await market(db, user)


# --- the season ------------------------------------------------------------------------------

async def window_spent(db: AsyncSession, club: ManagerClub, key: str) -> int:
    rows = (await db.execute(
        select(func.coalesce(func.sum(ManagerLedger.amount), 0)).where(
            ManagerLedger.club_id == club.id, ManagerLedger.season_key == key, ManagerLedger.kind.in_(SPENT_KINDS))
    )).scalar_one()
    return -int(rows or 0)


async def season_start(db: AsyncSession, club: ManagerClub, key: str, config) -> list[str]:
    """The (locked) club's season start: the coach's contract (see
    _season_row); then a club left with no head coach at all (no market
    coach, no resident on the seat) gets one appointed by the board — a
    weak journeyman with a malus, for this season only."""
    notes = await _season_row(db, club, key, config)
    if not enabled(config) or await coach_row(db, club.id) is not None:
        return notes
    from app.services import manager_staff as staff

    if any(s.role == "coach" for s in await staff.staff_of(db, club.id)):
        return notes
    rng = random.Random(f"auto-coach:{club.id}:{key}")
    row = _generate(rng, key)
    row.reputation, row.seasons, row.titles, row.seeking, row.market_key = 0, 0, 0, False, None
    wage = ms_nice(ask_wage(row, club.division, config) * finance._num(_cfg(config)["coach_auto_wage_pct"]) / 100)
    wage = min(wage, max(0, int(club.budget)))
    row.club_id, row.wage, row.seasons_left = club.id, wage, 0
    row.terms = {"auto": True}
    row.hired_at = datetime.now(timezone.utc)
    row.stats = _fresh_stats(row, {"key": key, "rounds": 0, "set": 0, "owed": 0})
    db.add(row)
    if wage:
        await finance.book(db, club, "coach_wages", -wage, key, note=row.name)
    await db.flush()
    await notify(db, club.owner_id, NotificationType.manager_event, "🧢 Клуб назначил тренера",
                 f"Ты не нанял главного тренера — совет директоров поставил {row.name}. "
                 f"Он слабый ({int(finance._num(_cfg(config)['coach_auto_pct']))}% ко всем линиям); в следующее окно найми своего.",
                 related_object_type=RELATED, related_object_id=club.id)
    return notes + [f"тренера не наняли — клуб назначил {row.name} (слабый, на сезон)"]


def ms_nice(v: float) -> int:
    from app.services import manager_service as ms

    return ms._nice(v)


async def _season_row(db: AsyncSession, club: ManagerClub, key: str, config) -> list[str]:
    """A coach whose contract ran out or who can't be paid leaves; a broken
    transfer promise lets an npc go; a user-coach of the club's division
    leaves (conflict of interest); the rest are paid (npc euros now, a
    user's coins owed till the season end)."""
    row = await coach_row(db, club.id, lock=True)
    if row is None:
        return []
    if (row.terms or {}).get("goal_failed"):  # the free firing lasted one window
        row.terms = {k: v for k, v in row.terms.items() if k != "goal_failed"}
        flag_modified(row, "terms")
    if row.seasons_left <= 0:
        await _leave(db, row, f"Контракт с «{club.name}» закончился")
        return [f"контракт тренера {row.name} закончился — найди тренера на рынке"]
    if row.kind == "user" and await can_coach(db, row, club, config):
        await _leave(db, row, f"«{club.name}» теперь в одном дивизионе с твоим клубом — контракт закрыт")
        return [f"{row.name}: клубы в одном дивизионе — тренер ушёл"]
    promise = int((row.terms or {}).get("budget") or 0)
    if promise and row.kind != "user" and await window_spent(db, club, key) < promise:
        await _leave(db, row, "")
        return [f"{row.name} ушёл: обещанный трансферный бюджет не потрачен"]
    cost = wage_eur(row, config)
    if cost > club.budget:
        await _leave(db, row, f"«{club.name}» не смог заплатить тренеру")
        return [f"не хватило на зарплату тренеру {row.name} — он ушёл"]
    if cost:
        await finance.book(db, club, "coach_wages", -cost, key, note=row.name)
    row.seasons_left -= 1
    row.stats = _fresh_stats(row, {"key": key, "rounds": 0, "set": 0, "owed": int(row.wage) if row.kind == "user" else 0})
    flag_modified(row, "stats")
    return []


async def wage_reserved(db: AsyncSession, club: ManagerClub, config) -> int:
    row = await coach_row(db, club.id)
    return wage_eur(row, config) if row is not None and row.seasons_left > 0 else 0


async def after_round(db: AsyncSession, club: ManagerClub) -> None:
    """A round of his club is played: count it, and whether a user-coach
    gave the orders himself since the last one."""
    row = await coach_row(db, club.id)
    if row is None:
        return
    stats = dict(row.stats or {})
    stats["rounds"] = int(stats.get("rounds", 0)) + 1
    orders = dict(row.orders or {})
    if orders.pop("fresh", False):
        stats["set"] = int(stats.get("set", 0)) + 1
        row.orders = orders
        flag_modified(row, "orders")
    row.stats = stats
    flag_modified(row, "stats")


async def _player_wage(db: AsyncSession, user_id: int) -> int:
    rows = (await db.execute(
        select(ManagerContract.wage).where(ManagerContract.user_id == user_id, ManagerContract.status == "active")
    )).scalars().all()
    return sum(int(w or 0) for w in rows)


async def season_end(db: AsyncSession, club: ManagerClub, place: int, expected: int, zone: Optional[str],
                     key: str, division: int, config) -> None:
    """The league is over: his reputation, history, bonuses — and a
    user-coach's coins (inside the common wage cap)."""
    row = await coach_row(db, club.id, lock=True)
    if row is None:
        return
    c = _cfg(config)
    delta = (expected - place) * int(c["coach_rep_place"])
    if place == 1:
        delta += int(c["coach_rep_title"])
        row.titles += 1
    if zone == "up":
        delta += int(c["coach_rep_up"])
    elif zone == "down":
        delta -= int(c["coach_rep_down"])
    row.reputation = max(0, min(100, row.reputation + delta))
    row.seasons += 1
    goal_ok = bool(int((row.terms or {}).get("goal") or 0)) and goal_met(int(row.terms["goal"]), place, zone, division, config)
    if not is_auto(row):  # «Лучший президент» → «Тренер»: a hired coach's success is the president's
        _rate_president(club, key, place, expected, zone, goal_ok, config)
    stats = dict(row.stats or {})
    row.history = [*(row.history or []), {"key": key, "club": club.name, "division": division, "place": place,
                                          "expected": expected, "rep": delta, "rounds": stats.get("rounds", 0),
                                          "set": stats.get("set", 0)}][-30:]
    flag_modified(row, "history")
    bonus = int((row.terms or {}).get("title_bonus") or 0) if place == 1 else 0
    goal = int((row.terms or {}).get("goal") or 0)
    if goal:
        terms = dict(row.terms or {})
        if goal_met(goal, place, zone, division, config):
            gain = int(c["coach_goal_rep"])
            pct = _at(_list(config, "coach_goal_bonus_pct"), goal, 0)
            bonus += (int(row.wage) if row.kind == "user" else wage_eur(row, config)) * int(finance._num(pct)) // 100
            terms.pop("goal_failed", None)
        else:
            gain = -int(c["coach_goal_rep"])
            terms["goal_failed"] = key
        row.reputation = max(0, min(100, row.reputation + gain))
        row.history[-1] = {**row.history[-1], "goal": goal, "goal_met": gain > 0, "rep": delta + gain}
        flag_modified(row, "history")
        row.terms = terms
        flag_modified(row, "terms")
        if gain < 0:
            await notify(db, club.owner_id, NotificationType.manager_event, f"🎯 {row.name} провалил цель сезона",
                         f"Цель — {GOAL_NAMES.get(goal, '')}, итог — {place} место. В трансферное окно его можно уволить без неустойки.",
                         related_object_type=RELATED, related_object_id=club.id)
    if row.kind != "user":
        if bonus:
            await finance.book(db, club, "coach_bonus", -min(bonus, max(0, club.budget)), key, note=row.name)
        return
    owed = int(stats.get("owed", 0)) + bonus
    rounds, done = int(stats.get("rounds", 0)), int(stats.get("set", 0))
    if rounds and done * 100 < rounds * int(c["coach_active_pct"]):
        owed = 0  # he hardly coached: no pay (idle accounts can't farm coins)
    room = max(0, int(config.manager_live_wage_max) - await _player_wage(db, row.user_id))
    pay = min(owed, room)
    stats["owed"] = 0
    row.stats = stats
    flag_modified(row, "stats")
    if pay > 0:
        locked = await wallet_service.lock_user_for_update(db, row.user_id)
        await wallet_service.credit_coins(db, locked, pay, TransactionType.manager_salary, f"Зарплата тренера «{club.name}» за сезон",
                                          related_object_type=RELATED, related_object_id=club.id)
    await notify(db, row.user_id, NotificationType.manager_event, f"🧢 Сезон с «{club.name}»: {place} место",
                 f"Репутация {'+' if delta >= 0 else ''}{delta} · зарплата {pay} мон."
                 + (f" (тактику ставил в {done} из {rounds} туров — без зарплаты)" if rounds and done * 100 < rounds * int(c['coach_active_pct']) else ""),
                 related_object_type=RELATED, related_object_id=club.id)


def coach_points(place: int, expected: int, zone: Optional[str], goal_ok: bool, config) -> int:
    """The president's points for the season of the coach he hired."""
    from app.services import manager_service as ms

    c = _cfg(config)
    size = ms.league_size(config)
    return int(int(c["rating_coach_place_pts"]) * max(0, size + 1 - place)
               + int(c["rating_coach_over_pts"]) * max(0, expected - place)
               + (int(c["rating_coach_title_pts"]) if place == 1 else 0)
               + (int(c["rating_coach_up_pts"]) if zone == "up" else 0)
               + (int(c["rating_coach_goal_pts"]) if goal_ok else 0))


def _rate_president(club: ManagerClub, key: str, place: int, expected: int, zone: Optional[str], goal_ok: bool, config) -> None:
    from app.services import manager_staff as staff

    office = staff.office(club)
    points = {**(office.get("coach_points") or {}), key: coach_points(place, expected, zone, goal_ok, config)}
    staff.save(club, {**office, "coach_points": dict(list(points.items())[-10:])})


# --- a user's coach career -----------------------------------------------------------------

async def career(db: AsyncSession, user: User) -> dict:
    from app.services import manager_talks as talks

    config = await get_config(db)
    row = await career_of(db, user.id)
    out: dict = {"enabled": enabled(config), "licences": list(LICENCES),
                 "licence_rules": licence_rules(row, config) if row is not None else None,
                 "traits": [{"code": k, **{f: v[f] for f in ("name", "title", "emoji", "about", "quote")},
                             **(coach.out({**v, "trait": k, "person": "", "auto": True}) or {})}
                            for k, v in coach.TRAITS.items()],
                 "can_start": True, "career": None, "club": None, "talks": []}
    if row is None:
        return out
    club = await db.get(ManagerClub, row.club_id) if row.club_id else None
    out["career"] = card(row, config, club.division if club else None, club.name if club else None)
    out["career"]["stats"] = dict(row.stats or {})
    out["career"]["orders"] = {k: v for k, v in (row.orders or {}).items() if k != "fresh"}
    if club is not None:
        out["club"] = await coached_club(db, club, row, config)
    out["talks"] = await talks.list_for(db, user, subject="coach", side_only=True)
    return out


async def coached_club(db: AsyncSession, club: ManagerClub, row: ManagerCoach, config) -> dict:
    """What the user-coach sees of the club he coaches: the squad, the next
    match and what he set for it."""
    from app.models.manager_club import ManagerLeague
    from app.services import manager_events as events
    from app.services import manager_service as ms
    from app.services import manager_tactics as tactics

    squad = await ms.squad_view(db, club, config)
    league = await db.get(ManagerLeague, club.league_id) if club.league_id else None
    nxt = await ms.next_match(db, league, club, config) if league is not None else None
    plan = (club.match_plan or {}) if league is not None else {}
    return {
        "id": club.id, "name": club.name, "division": club.division, "look": club.look,
        "rating": squad["rating"], "xi": squad["xi"], "bench": squad["bench"], "formation": squad["formation"],
        "next": nxt, "plans": [{k: p.get(k) for k in ("code", "name", "emoji", "about")} for p in events.plans(config)],
        "plan": plan.get("code") if plan.get("league_id") == (league.id if league else None)
        and plan.get("round") == (league.rounds_played if league else None) else None,
        "formations": list(tactics.FORMATIONS), "styles": list(tactics.STYLES),
        "orders": {k: v for k, v in (row.orders or {}).items() if k != "fresh"},
        # «Травмы»: his calls (the president only sees them).
        "injuries": await ms.injuries_of(db, club),
    }


async def set_injury(db: AsyncSession, user: User, player_key: str, call: str) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    row = await career_of(db, user.id, lock=True)
    if row is None or row.club_id is None:
        raise ConflictError("Ты сейчас не тренируешь клуб")
    club = (await db.execute(
        select(ManagerClub).where(ManagerClub.id == row.club_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()
    await ms.set_injury_call(db, club, player_key, call, row.name, config)
    await db.commit()
    return await career(db, user)


async def start(db: AsyncSession, user: User, trait: str) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not enabled(config):
        raise ConflictError("Тренерская карьера выключена")
    if trait not in coach.TRAITS:
        raise NotFoundError("Такой философии нет")
    # No own club needed: a user may only coach. Farming coins with idle
    # accounts is stopped by the pay rule (no tactics set → no wage).
    if await career_of(db, user.id) is not None:
        raise ConflictError("Карьера тренера уже начата")
    db.add(ManagerCoach(kind="user", user_id=user.id, name=ms._name(user)[:64], trait=trait, reputation=10,
                        seeking=True, terms={}, orders={}, stats={}, history=[]))
    await db.commit()
    return await career(db, user)


async def set_seeking(db: AsyncSession, user: User, on: bool) -> dict:
    row = await career_of(db, user.id, lock=True)
    if row is None:
        raise NotFoundError("Карьера тренера не начата")
    row.seeking = bool(on)
    await db.commit()
    return await career(db, user)


async def set_orders(db: AsyncSession, user: User, formation: Optional[str], style: Optional[str],
                     plan: Optional[str], lineup: Optional[list[str]] = None) -> dict:
    """A user-coach's tactics for his club: the formation, the style and the
    starting XI (`lineup`: entry keys of the club's squad, [] = by rating)
    stay till he changes them, the plan is for the next round."""
    from app.models.manager_club import ManagerLeague
    from app.services import manager_events as events
    from app.services import manager_tactics as tactics

    config = await get_config(db)
    row = await career_of(db, user.id, lock=True)
    if row is None or row.club_id is None:
        raise ConflictError("Ты сейчас не тренируешь клуб")
    orders = dict(row.orders or {})
    if formation is not None:
        if formation not in tactics.FORMATIONS:
            raise ConflictError("Неизвестная схема")
        orders["formation"] = formation
    if style is not None:
        if style not in tactics.STYLES:
            raise ConflictError("Неизвестный стиль")
        orders["style"] = style
    if lineup is not None:
        keys = list(dict.fromkeys(str(k) for k in lineup))
        if len(keys) > 11:
            raise ConflictError("В старте — 11 игроков")
        if keys:
            from app.services import manager_service as ms

            club = await db.get(ManagerClub, row.club_id)
            entries, _ = await ms.build_pool(db, club, config)
            known = {e.get("key") for e in entries}
            if any(k not in known for k in keys):
                raise ConflictError("Этого игрока нет в составе клуба")
            orders["lineup"] = keys
        else:
            orders.pop("lineup", None)
    if plan is not None:
        club = (await db.execute(
            select(ManagerClub).where(ManagerClub.id == row.club_id).with_for_update().execution_options(populate_existing=True)
        )).scalar_one()
        league = await db.get(ManagerLeague, club.league_id) if club.league_id else None
        if league is None or league.status != "active" or league.rounds_played >= len((league.state or {}).get("fixtures") or []):
            raise ConflictError("Установка — на следующий матч сезона, а его сейчас нет")
        if plan != events.NORMAL and events._plan(plan, config) is None:
            raise NotFoundError("Такой установки нет")
        club.match_plan = {"league_id": league.id, "round": league.rounds_played,
                           "code": None if plan == events.NORMAL else plan, "by": "coach"}
        flag_modified(club, "match_plan")
    orders["fresh"] = True
    row.orders = orders
    flag_modified(row, "orders")
    await db.commit()
    return await career(db, user)


async def resign(db: AsyncSession, user: User) -> dict:
    row = await career_of(db, user.id, lock=True)
    if row is None or row.club_id is None:
        raise ConflictError("Ты сейчас не тренируешь клуб")
    club = await db.get(ManagerClub, row.club_id)
    if not await finance.window_open(db, club):
        raise ConflictError("Уйти можно в трансферное окно")
    if club is not None:
        await notify(db, club.owner_id, NotificationType.manager_event, f"🧢 {row.name} ушёл в отставку",
                     "Найди нового тренера на рынке — пока командой руководит помощник",
                     related_object_type=RELATED, related_object_id=club.id)
    await _leave(db, row, "")
    await db.commit()
    return await career(db, user)


async def clubs_seeking_coach_count(db: AsyncSession) -> int:
    """Clubs with no coach of the market and none on the staff seat."""
    hired = select(ManagerCoach.club_id).where(ManagerCoach.club_id.is_not(None))
    seats = select(ManagerStaff.club_id).where(ManagerStaff.role == "coach")
    return int((await db.execute(
        select(func.count(ManagerClub.id)).where(ManagerClub.id.not_in(hired), ManagerClub.id.not_in(seats))
    )).scalar_one())
