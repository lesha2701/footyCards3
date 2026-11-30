"""«Сеть скаутов» of «Менеджер»: regional scouts on a retainer.

The president hires up to `scout_net_max` regional scouts
(`office["scout_net"]`: region → country, line or "any"). At every season
start each is paid `scout_net_pct` % of the division's grant (ledger
«scout_net», once per season and region; not enough budget → he leaves with
a word) and sends one dossier of his country — seeded by the club, season
and region, made by `manager_scout.dossiers` with the chief scout's quality
and the filial's home ground. The dossiers wait in `office["scout_net_inbox"]`
until the next season start replaces them; one signs into the scout's own
places like a trip's find (`manager_scout.sign_dossier`).

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
import random
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub
from app.models.user import User
from app.services import manager_filial as filial, manager_finance as finance, manager_scout as scout, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_scout"
LINES = ("GK", "DEF", "MID", "FWD")


def _cfg(config) -> dict:
    return finance.cfg(config)


def seats(club: ManagerClub) -> dict:
    return dict(staff.office(club).get("scout_net") or {})


def retainer(division: int, config) -> int:
    from app.services import manager_service as ms

    return ms._nice(finance.grant_of(division, config) * int(_cfg(config)["scout_net_pct"]) / 100)


def dossier(club: ManagerClub, key: str, region: str, seat: dict, quality: int, home: bool, config) -> Optional[dict]:
    from app.services import manager_service as ms

    rng = random.Random(f"scout-net:{club.id}:{key}:{region}")
    line = seat.get("line") if seat.get("line") in LINES else rng.choice(LINES)
    trip = SimpleNamespace(id=f"net:{club.id}:{key}:{region}", region=region, country=seat["country"], line=line,
                           profile="young", length="short")
    found = scout.dossiers(trip, ms._division_rating(club.division, config), quality, home, config)
    return {**found[0], "region": region, "key": key} if found else None


async def season_start(db: AsyncSession, club: ManagerClub, key: str, config) -> list[dict]:
    """Pays the retainers and collects a dossier from every regional scout (once a season)."""
    office = staff.office(club)
    if not _cfg(config)["scout_enabled"] or not office.get("scout_net") or office.get("scout_net_key") == key:
        return list(office.get("scout_net_inbox") or [])
    quality, _name = await scout.scout_quality(db, club)
    home_region = await scout._filial_region(db, club)
    cost = retainer(club.division, config)
    kept, inbox, gone = {}, [], []
    for region, seat in seats(club).items():
        if cost > club.budget:
            gone.append(seat["country"])
            continue
        await finance.book(db, club, "scout_net", -cost, key, ref=f"scout_net:{club.id}:{key}:{region}", note=seat["country"])
        kept[region] = seat
        d = dossier(club, key, region, seat, quality, home_region == region, config)
        if d:
            inbox.append(d)
    office = staff.office(club)
    office.update({"scout_net": kept, "scout_net_inbox": inbox, "scout_net_key": key})
    staff.save(club, office)
    if inbox:
        names = ", ".join(f"{filial._flag(d['country'])} {d['name']}" for d in inbox)
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: досье от сети скаутов 🔭",
                     f"Региональные скауты прислали: {names}. Подпиши лучшего до конца сезона.",
                     related_object_type=RELATED, related_object_id=club.id)
    if gone:
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: скаут ушёл",
                     f"Не хватило бюджета на оклад — ушли скауты: {', '.join(gone)}.",
                     related_object_type=RELATED, related_object_id=club.id)
    return inbox


def view_part(club: ManagerClub, key: str, config) -> dict:
    c = _cfg(config)
    office = staff.office(club)
    inbox = [d for d in office.get("scout_net_inbox") or [] if d.get("key") == key]
    return {
        "max": int(c["scout_net_max"]), "retainer": retainer(club.division, config), "pct": int(c["scout_net_pct"]),
        "seats": [{"region": r, "region_name": filial.REGIONS.get(r, {}).get("name", r), "emoji": filial.REGIONS.get(r, {}).get("emoji"),
                   "country": s["country"], "flag": filial._flag(s["country"]), "line": s.get("line") or "any"}
                  for r, s in seats(club).items()],
        "inbox": [{**scout._dossier_out(d, False), "stars": scout.stars(d["potential"], config), "region": d["region"]}
                  for d in inbox],
    }


def _save_seats(club: ManagerClub, current: dict) -> None:
    office = staff.office(club)
    office["scout_net"] = current
    staff.save(club, office)


async def hire(db: AsyncSession, user: User, region: str, country: str, line: str) -> dict:
    club = await scout._club(db, user)
    config = await get_config(db)
    r = filial.REGIONS.get(region)
    if r is None or country not in r["countries"]:
        raise ConflictError("Такой страны в этом регионе нет")
    if line not in (*LINES, "any"):
        raise ConflictError("Неверная линия")
    current = seats(club)
    if region not in current and len(current) >= int(_cfg(config)["scout_net_max"]):
        raise ConflictError("Вся сеть занята — сначала отпусти одного скаута")
    current[region] = {"country": country, "line": line}
    _save_seats(club, current)
    await db.commit()
    return await scout.view(db, user)


async def fire(db: AsyncSession, user: User, region: str) -> dict:
    club = await scout._club(db, user)
    current = seats(club)
    if current.pop(region, None) is None:
        raise NotFoundError("Такого скаута в сети нет")
    _save_seats(club, current)
    await db.commit()
    return await scout.view(db, user)


async def sign(db: AsyncSession, user: User, index: int) -> dict:
    from app.services import manager_service as ms

    club = await scout._club(db, user)
    config = await get_config(db)
    key = ms.season_key(datetime.now(timezone.utc))
    inbox = list(staff.office(club).get("scout_net_inbox") or [])
    current = [i for i, d in enumerate(inbox) if d.get("key") == key]
    if not 0 <= index < len(current):
        raise NotFoundError("Такого досье нет")
    await scout.sign_dossier(db, club, inbox[current[index]], config)
    inbox.pop(current[index])
    office = staff.office(club)
    office["scout_net_inbox"] = inbox
    staff.save(club, office)
    await db.commit()
    return await scout.view(db, user)
