"""«Свободные агенты»: generated veterans for the gaps in a squad.

Every club sees its own list each season (seeded by the club and the
season key), `free_agent_per_line` a line, so nobody can snap them up before
a newcomer and the cheap option never runs out. They play a bit under the
division's level (`free_agent_gap` below its rating — still above the academy
kids at FILLER_GAP), are 28+ and leave after `free_agent_seasons` seasons
(retire). Signing takes a fee (`free_agent_fee_pct` of the value) plus the
reserved wage, in the transfer window, from the free budget.

They are `manager_alumni` rows with source "free" — the squad, wages and
curve of the alumni serve them — but never sold: neither the market's
buy-back nor another president (a cheap signing must not turn into money);
let go («Отпустить») is the way out, and one the club can't pay at the season
start leaves for nothing.
"""
import random
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumnus
from app.models.user import User
from app.services import manager_filial as filial
from app.services import manager_finance as finance
from app.services import manager_staff as staff
from app.services.game_config_service import get_config

SOURCE = "free"
LINES = ("GK", "DEF", "MID", "FWD")
LINE_NAMES = {"GK": "Вратари", "DEF": "Защитники", "MID": "Полузащитники", "FWD": "Нападающие"}


def _cfg(config) -> dict:
    return finance.cfg(config)


def enabled(config) -> bool:
    return bool(_cfg(config)["free_agents_enabled"])


def candidates(club_id: int, key: str, division_rating: int, config) -> list[dict]:
    """The season's list of the club — seeded, so it never changes within a season."""
    c = _cfg(config)
    rng = random.Random(f"free:{club_id}:{key}")
    gap_hi, gap_lo = (list(c["free_agent_gap"]) + [7, 3])[:2]
    age_lo, age_hi = (list(c["free_agent_age"]) + [28, 33])[:2]
    countries = [(name, data) for region in filial.REGIONS.values() for name, data in region["countries"].items()]
    out = []
    for line in LINES:
        for _ in range(max(1, int(c["free_agent_per_line"]))):
            country, (flag, _w, firsts, lasts) = rng.choice(countries)
            age = rng.randint(int(age_lo), int(age_hi))
            rating = max(40, division_rating - rng.randint(int(gap_lo), int(gap_hi)))
            out.append({"name": f"{rng.choice(firsts)} {rng.choice(lasts)}", "country": country, "flag": flag,
                        "position": rng.choice(filial.POSITIONS[line]), "line": line, "age": age, "rating": rating})
    return out


def _state(club: ManagerClub, key: str) -> dict:
    s = staff.office(club).get("free_agents") or {}
    return s if s.get("key") == key else {"key": key, "signed": []}


def fee_of(rating: int, config) -> int:
    from app.services import manager_service as ms

    return ms._nice(ms.value_of(rating, config) * int(_cfg(config)["free_agent_fee_pct"]) / 100)


def _row(d: dict, club: ManagerClub, key: str, config) -> ManagerAlumnus:
    """The alumni row of a free agent: at his peak now, declining after, gone
    after `free_agent_seasons` seasons."""
    seasons = max(1, int(_cfg(config)["free_agent_seasons"]))
    return ManagerAlumnus(
        filial_id=None, club_id=club.id, name=d["name"], country=d["country"], position=d["position"],
        potential=0, peak=int(d["rating"]), peak_age=int(d["age"]), decline_age=int(d["age"]),
        retire_age=int(d["age"]) + seasons - 1, start_age=int(d["age"]), joined_key=key, source=SOURCE,
    )


async def _club(db: AsyncSession, user: User) -> ManagerClub:
    from app.services import manager_service as ms

    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    return club


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    key = ms.season_key(datetime.now(timezone.utc))
    signed = set(_state(club, key)["signed"])
    snap = await ms.base_snapshot(db, club.owner_id, config)
    wage_pct = ms._pct(config.manager_division_wage_pct, club.division)
    agents = []
    for i, d in enumerate(candidates(club.id, key, ms._division_rating(club.division, config), config)):
        value = ms.value_of(d["rating"], config)
        wage = value * config.manager_wage_pct // 100 * wage_pct // 100 * (100 - snap.get("discount_pct", 0)) // 100
        agents.append({**d, "index": i, "signed": i in signed, "fee": fee_of(d["rating"], config), "wage": int(wage),
                       "seasons": max(1, int(_cfg(config)["free_agent_seasons"]))})
    window = await ms.window_open(db) and not await ms.is_playing(db, club)
    return {"enabled": enabled(config), "agents": agents, "lines": LINE_NAMES, "window_open": window,
            "kid_rating": ms._division_rating(club.division, config) - ms.FILLER_GAP,
            "division_rating": ms._division_rating(club.division, config)}


async def sign(db: AsyncSession, user: User, index: int) -> dict:
    """Signs agent `index` of the season's list: the fee now, the wage reserved for the start."""
    from app.services import manager_service as ms

    config = await get_config(db)
    if not enabled(config):
        raise ConflictError("Свободные агенты пока закрыты")
    club = await _club(db, user)
    await ms._ensure_window(db, club)
    now = datetime.now(timezone.utc)
    key = ms.season_key(now)
    state = _state(club, key)
    pool = candidates(club.id, key, ms._division_rating(club.division, config), config)
    if not 0 <= index < len(pool):
        raise NotFoundError("Такого игрока нет")
    if index in state["signed"]:
        raise ConflictError("Он уже подписан")
    if await ms._squad_size(db, club) >= config.manager_squad_max:
        raise ConflictError(f"В заявке не больше {config.manager_squad_max} игроков — освободи место")
    d = pool[index]
    fee = fee_of(d["rating"], config)
    row = _row(d, club, key, config)
    snap = await ms.base_snapshot(db, club.owner_id, config)
    wage = filial.wage_of(row, key, club, snap, config)
    reserved = await ms.start_bill(db, club, config, snap)
    if fee + wage > club.budget - reserved:
        raise ConflictError(ms._short_of(fee + wage, club.budget, reserved))
    if fee:
        await finance.book(db, club, "free_agent", -fee, await finance.upcoming_key(db, now), note=d["name"])
    db.add(row)
    staff.save(club, {**staff.office(club), "free_agents": {"key": key, "signed": [*state["signed"], index]}})
    await ms._move(db, club, "in", SOURCE, {"who": d["name"], "position": d["position"], "rating": d["rating"]}, now, fee=fee)
    await db.commit()
    return await view(db, user)
