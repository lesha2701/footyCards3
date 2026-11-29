"""«Стадион по секциям» of «Менеджер»: the club builds its stadium section by section.

Three sections (`SECTIONS`): VIP-ложи (more ticket money), фан-сектор (the
home crowd pushes every line) and крыша (a bit of both). In the transfer
window the president orders one at a time for `stadium_cost_pct` % of the
division's grant from the free budget (ledger «stadium_build»); it is built
for `stadium_build_seasons` seasons and opens at the season start
(`season_start`, a word to the owner). The built sections are frozen into the
league team (`team["stadium"]`): +`stadium_ticket_pct` % to the home tickets
and +`stadium_support_pct` % to every line at home. No table:
`office["stadium"]` = {"built": [codes], "build": {"code", "ready"}}.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS (lists in
the order of `SECTIONS`)."""
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub
from app.models.user import User
from app.services import manager_filial as filial, manager_finance as finance, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
SECTIONS = {
    "vip": {"emoji": "🥂", "name": "VIP-ложи", "about": "Богатые гости платят за матч втридорога"},
    "fan": {"emoji": "📣", "name": "Фан-сектор", "about": "Стоячая трибуна ультрас — дома команда бежит быстрее"},
    "roof": {"emoji": "⛱", "name": "Крыша", "about": "Полные трибуны в любую погоду и гул, который не уходит в небо"},
}


def _cfg(config) -> dict:
    return finance.cfg(config)


def _at(config, name: str, code: str) -> int:
    lst = list(_cfg(config)[name] or [])
    i = list(SECTIONS).index(code)
    return int(lst[min(i, len(lst) - 1)]) if lst else 0


def state(club: ManagerClub) -> dict:
    s = dict(staff.office(club).get("stadium") or {})
    return {"built": list(s.get("built") or []), "build": s.get("build")}


def _save(club: ManagerClub, s: dict) -> None:
    office = staff.office(club)
    office["stadium"] = s
    staff.save(club, office)


def cost(code: str, division: int, config) -> int:
    from app.services import manager_service as ms

    return ms._nice(finance.grant_of(division, config) * _at(config, "stadium_cost_pct", code) / 100)


def effects(built: list[str], config) -> dict:
    return {"ticket_pct": sum(_at(config, "stadium_ticket_pct", c) for c in built if c in SECTIONS),
            "support_pct": sum(_at(config, "stadium_support_pct", c) for c in built if c in SECTIONS)}


async def season_start(db: AsyncSession, club: ManagerClub, key: str, config) -> dict:
    """Opens a section whose build is over; the season's frozen effects."""
    s = state(club)
    b = s.get("build")
    if b and (b.get("ready") or "") <= key:
        s["built"] = [*s["built"], b["code"]]
        s["build"] = None
        _save(club, s)
        sec = SECTIONS.get(b["code"], {})
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: открыта новая трибуна 🏟",
                     f"{sec.get('emoji', '')} {sec.get('name', b['code'])} готова — работает с этого сезона.",
                     related_object_type=RELATED, related_object_id=club.id)
    if not _cfg(config)["stadium_enabled"]:
        return {"ticket_pct": 0, "support_pct": 0}
    return effects(s["built"], config)


def ticket_pct(team: dict) -> int:
    return 100 + int((team.get("stadium") or {}).get("ticket_pct", 0))


def support_mods(mods: dict, team: dict) -> dict:
    pct = int((team.get("stadium") or {}).get("support_pct", 0))
    if not pct:
        return mods
    return {line: mods.get(line, 0) + pct for line in ("GK", "DEF", "MID", "FWD")}


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    s = state(club)
    now = datetime.now(timezone.utc)
    return {
        "enabled": bool(_cfg(config)["stadium_enabled"]),
        "window_open": await finance.window_open(db, club, now),
        "free_budget": club.budget - await ms.start_bill(db, club, config),
        "effects": effects(s["built"], config),
        "build": ({**s["build"], **SECTIONS.get(s["build"]["code"], {}),
                   "seasons_left": max(0, filial.seasons_between(ms.season_key(now), s["build"]["ready"]))} if s["build"] else None),
        "sections": [{"code": code, **meta, "built": code in s["built"], "cost": cost(code, club.division, config),
                      "seasons": _at(config, "stadium_build_seasons", code),
                      "ticket_pct": _at(config, "stadium_ticket_pct", code), "support_pct": _at(config, "stadium_support_pct", code)}
                     for code, meta in SECTIONS.items()],
    }


async def build(db: AsyncSession, user: User, code: str) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not _cfg(config)["stadium_enabled"]:
        raise ConflictError("Стройка стадиона пока закрыта")
    if code not in SECTIONS:
        raise NotFoundError("Такой секции нет")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    await ms._ensure_window(db, club)
    s = state(club)
    if code in s["built"]:
        raise ConflictError("Эта секция уже построена")
    if s["build"]:
        raise ConflictError("Строители заняты — одна секция за раз")
    now = datetime.now(timezone.utc)
    price = cost(code, club.division, config)
    reserved = await ms.start_bill(db, club, config)
    if price > club.budget - reserved:
        raise ConflictError(ms._short_of(price, club.budget, reserved))
    up = await finance.upcoming_key(db, now)
    await finance.book(db, club, "stadium_build", -price, up, note=SECTIONS[code]["name"])
    seasons = max(1, _at(config, "stadium_build_seasons", code))
    # Paid in the window before season `up`: it opens at the start of season up + seasons.
    s["build"] = {"code": code, "ready": finance.shift_key(up, seasons), "cost": price}
    _save(club, s)
    await db.commit()
    return await view(db, user)
