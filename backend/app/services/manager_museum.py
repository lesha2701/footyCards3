"""«Музей клуба» of «Менеджер»: the club's legends and trophies.

A filial alumnus or a scout's find who ended his career at the club after
at least `legend_seasons` seasons there (counted from his signing, or from
the season another president sold him to the club) is a legend of the
club. Each legend brings +`legend_ticket_pct` % to the home tickets (at
most `legend_max_pct` %, frozen into the league team at the season start
with the «Раздевалка» numbers); a new legend is announced once
(`office["legends_seen"]`). The museum also shows the titles, the best
division and the derby trophies.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumniTrade, ManagerAlumnus
from app.models.user import User
from app.services import manager_filial as filial, manager_finance as finance, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"


def _cfg(config) -> dict:
    return finance.cfg(config)


def _key_of(at) -> str:
    from app.services import manager_service as ms

    return ms.season_key(at if at.tzinfo else at.replace(tzinfo=timezone.utc))


async def legends(db: AsyncSession, club: ManagerClub, config) -> list[dict]:
    need = max(1, int(_cfg(config)["legend_seasons"]))
    rows = list((await db.execute(
        select(ManagerAlumnus).where(ManagerAlumnus.club_id == club.id, ManagerAlumnus.status == "retired")
        .order_by(ManagerAlumnus.peak.desc(), ManagerAlumnus.id)
    )).scalars().all())
    if not rows:
        return []
    bought = {}
    for t in (await db.execute(
        select(ManagerAlumniTrade).where(ManagerAlumniTrade.buyer_club_id == club.id,
                                         ManagerAlumniTrade.alumnus_id.in_([al.id for al in rows]))
    )).scalars().all():
        bought[t.alumnus_id] = max(bought.get(t.alumnus_id, ""), t.season_key)
    out = []
    for al in rows:
        start = bought.get(al.id) or al.joined_key
        end = _key_of(al.ended_at) if al.ended_at else _key_of(datetime.now(timezone.utc))
        seasons = filial.seasons_between(start, end)
        if seasons < need:
            continue
        out.append({"id": al.id, "name": al.name, "flag": filial._flag(al.country), "position": al.position, "peak": al.peak,
                    "goals": al.goals, "seasons": seasons, "source": al.source or "filial"})
    return out


def legend_pct(count: int, config) -> int:
    c = _cfg(config)
    return min(int(c["legend_max_pct"]), count * int(c["legend_ticket_pct"]))


async def season_start(db: AsyncSession, club: ManagerClub, config) -> int:
    """The legends' ticket bonus for the season; a new legend is announced once."""
    found = await legends(db, club, config)
    office = staff.office(club)
    seen = set(office.get("legends_seen") or [])
    for lg in found:
        if lg["id"] in seen:
            continue
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: новая легенда 🏛",
                     f"{lg['name']} завершил карьеру после {lg['seasons']} сезонов в клубе — его место в музее. "
                     f"Трибуны помнят: +{int(_cfg(config)['legend_ticket_pct'])}% к билетам.",
                     related_object_type=RELATED, related_object_id=club.id)
        seen.add(lg["id"])
    if len(seen) != len(office.get("legends_seen") or []):
        office["legends_seen"] = sorted(seen)
        staff.save(club, office)
    return legend_pct(len(found), config)


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    c = _cfg(config)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    found = await legends(db, club, config)
    office = staff.office(club)
    return {
        "legends": found,
        "legend_pct": legend_pct(len(found), config),
        "rules": {"seasons": int(c["legend_seasons"]), "ticket_pct": int(c["legend_ticket_pct"]), "max_pct": int(c["legend_max_pct"])},
        "titles": int(club.titles or 0),
        "euro_titles": int(office.get("euro_titles") or 0),
        "seasons_played": int(club.seasons_played or 0),
        "best_division": ms.division_name(club.best_division) if club.best_division else None,
        "derby_trophies": list(reversed(office.get("derby_trophies") or [])),
    }
