"""«Аренда молодых» of «Менеджер»: a growing alumnus on loan to another president.

In the transfer window the owner of a filial alumnus or a scout's find no
older than `loan_max_age` offers him for one season to a club of another
president he has met (`manager_rivals` head-to-heads) or plays in a league
with (`office["loan_offers"]` of that club, a word to its owner). Accepted
(both windows open, a place in the squad), the alumnus plays the coming
season there (`ManagerAlumnus.club_id` = the borrower, who pays his wages);
the lender keeps the place he took (`out_count` — the filial's contracts and
the scout's places count him), and neither side can sell, release or list
him (`is_loaned`). When the next season starts (`return_due`, before any
club is prepared) he comes home with the game time: +`loan_peak_bonus` to
his peak while he still grows. No table: `office["loans_out"]` /
`office["loans_in"]` / `office["loan_offers"]`.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerLeague
from app.models.manager_filial import ManagerAlumnus
from app.models.user import User
from app.services import manager_filial as filial, manager_finance as finance, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"


def _cfg(config) -> dict:
    return finance.cfg(config)


def _part(club: Optional[ManagerClub], name: str) -> dict:
    return dict(staff.office(club).get(name) or {}) if club is not None else {}


def _put(club: ManagerClub, name: str, value: dict) -> None:
    office = staff.office(club)
    office[name] = value
    staff.save(club, office)


def is_loaned(club: ManagerClub, alumnus_id: int) -> bool:
    return str(alumnus_id) in _part(club, "loans_in")


def out_count(club: Optional[ManagerClub], filial_id: Optional[int] = None, source: Optional[str] = None) -> int:
    """The club's alumni away on loan (still taking their places at home)."""
    return sum(1 for v in _part(club, "loans_out").values()
               if (filial_id is None or v.get("filial_id") == filial_id) and (source is None or v.get("source") == source))


async def targets(db: AsyncSession, club: ManagerClub) -> list[dict]:
    """Presidents' clubs the club knows: met before, or in its league."""
    ids = {int(k) for k in _part(club, "rivals")}
    if club.league_id:
        league = await db.get(ManagerLeague, club.league_id)
        for t in ((league.state or {}).get("teams") or []) if league else []:
            if t.get("club_id"):
                ids.add(int(t["club_id"]))
    ids.discard(club.id)
    if not ids:
        return []
    rows = (await db.execute(select(ManagerClub).where(ManagerClub.id.in_(ids)).order_by(ManagerClub.name))).scalars().all()
    return [{"club_id": c.id, "name": c.name, "division": c.division} for c in rows if c.owner_id != club.owner_id][:30]


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    c = _cfg(config)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    key = ms.season_key(datetime.now(timezone.utc))
    loans_in = _part(club, "loans_in")
    young = [filial._al_out(al, key, config) for al in await filial.club_alumni(db, club.id, key)
             if str(al.id) not in loans_in and filial.age_at(al, key) <= int(c["loan_max_age"])]
    return {
        "enabled": bool(c["loan_enabled"]),
        "rules": {"max_age": int(c["loan_max_age"]), "peak_bonus": int(c["loan_peak_bonus"])},
        "window_open": await finance.window_open(db, club, datetime.now(timezone.utc)),
        "young": young,
        "targets": await targets(db, club),
        "out": [{"id": int(k), **v} for k, v in _part(club, "loans_out").items()],
        "in": [{"id": int(k), **v} for k, v in loans_in.items()],
        "offers": [{"id": int(k), **v} for k, v in _part(club, "loan_offers").items()],
    }


async def _club(db: AsyncSession, user: User) -> ManagerClub:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not _cfg(config)["loan_enabled"]:
        raise ConflictError("Аренда пока закрыта")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    return club


async def offer(db: AsyncSession, user: User, alumnus_id: int, club_id: int) -> dict:
    from app.services import manager_service as ms

    club = await _club(db, user)
    config = await get_config(db)
    key = ms.season_key(datetime.now(timezone.utc))
    await ms._ensure_window(db, club)
    al = await filial._mine(db, club, alumnus_id, key)
    if is_loaned(club, al.id):
        raise ConflictError("Он сам у тебя в аренде")
    age = filial.age_at(al, key)
    if age > int(_cfg(config)["loan_max_age"]):
        raise ConflictError(f"В аренду отдают молодых — до {int(_cfg(config)['loan_max_age'])} лет")
    if club_id not in {t["club_id"] for t in await targets(db, club)}:
        raise NotFoundError("Такого клуба среди знакомых нет")
    other = await db.get(ManagerClub, club_id, with_for_update=True)
    if other is None or other.owner_id == club.owner_id:
        raise ConflictError("Сделка невозможна")
    offers = _part(other, "loan_offers")
    offers[str(al.id)] = {"from": club.id, "from_name": club.name, "name": al.name, "position": al.position,
                          "flag": filial._flag(al.country), "age": age, "rating": filial.rating_at(al, key, config),
                          "stars": filial.stars(al.potential, config)}
    _put(other, "loan_offers", offers)
    await notify(db, other.owner_id, NotificationType.manager_event, f"«{other.name}»: игрок в аренду",
                 f"«{club.name}» предлагает на сезон {al.name} ({al.position}, {age} лет) — бесплатно, ты платишь только зарплату.",
                 related_object_type=RELATED, related_object_id=other.id)
    await db.commit()
    return await view(db, user)


async def answer(db: AsyncSession, user: User, alumnus_id: int, accept: bool) -> dict:
    from app.services import manager_service as ms

    me = await _club(db, user)
    config = await get_config(db)
    offers = _part(me, "loan_offers")
    o = offers.pop(str(alumnus_id), None)
    if o is None:
        raise NotFoundError("Такого предложения нет")
    if not accept:
        _put(me, "loan_offers", offers)
        await db.commit()
        return await view(db, user)
    clubs = await ms._lock_clubs(db, [me.id, int(o["from"])])
    me, lender = clubs.get(me.id), clubs.get(int(o["from"]))
    now = datetime.now(timezone.utc)
    key = ms.season_key(now)
    al = await db.get(ManagerAlumnus, alumnus_id, with_for_update=True, populate_existing=True)
    if lender is None or al is None or al.club_id != lender.id or al.status != "club" or filial.age_at(al, key) > al.retire_age:
        _put(me, "loan_offers", offers)
        await db.commit()
        raise NotFoundError("Этот игрок уже недоступен")
    await ms._ensure_window(db, me)
    await ms._ensure_window(db, lender, "Клуб-владелец")
    if await ms._squad_size(db, me) >= config.manager_squad_max:
        raise ConflictError(f"В заявке не больше {config.manager_squad_max} игроков")
    loan_key = await finance.upcoming_key(db, now)
    rating = filial.rating_at(al, key, config)
    al.club_id, al.price = me.id, None
    loans_in = _part(me, "loans_in")
    loans_in[str(al.id)] = {"from": lender.id, "from_name": lender.name, "name": al.name, "position": al.position, "key": loan_key}
    office = staff.office(me)
    office.update({"loan_offers": offers, "loans_in": loans_in})
    staff.save(me, office)
    loans_out = _part(lender, "loans_out")
    loans_out[str(al.id)] = {"to": me.id, "to_name": me.name, "name": al.name, "position": al.position, "key": loan_key,
                             "filial_id": al.filial_id, "source": al.source or "filial"}
    _put(lender, "loans_out", loans_out)
    who = {"who": al.name, "position": al.position, "rating": rating}
    await ms._move(db, me, "in", "loan", who, now, other=lender.name)
    await ms._move(db, lender, "out", "loaned_out", who, now, other=me.name)
    await notify(db, lender.owner_id, NotificationType.manager_event, f"«{lender.name}»: аренда согласована",
                 f"{al.name} сезон играет за «{me.name}» и вернётся с игровой практикой.",
                 related_object_type=RELATED, related_object_id=lender.id)
    await db.commit()
    return await view(db, user)


async def return_due(db: AsyncSession, clubs: dict[int, ManagerClub], key: str, config) -> None:
    """Season start: every loan of an earlier season comes home (before any club is prepared)."""
    from app.services import manager_service as ms

    bonus = int(_cfg(config)["loan_peak_bonus"])
    for borrower in list(clubs.values()):
        loans_in = _part(borrower, "loans_in")
        due = {k: v for k, v in loans_in.items() if (v.get("key") or "") < key}
        if not due:
            continue
        for k, v in due.items():
            loans_in.pop(k)
            lender = clubs.get(int(v["from"])) or await db.get(ManagerClub, int(v["from"]))
            al = await db.get(ManagerAlumnus, int(k), with_for_update=True)
            if lender is not None:
                out = _part(lender, "loans_out")
                out.pop(k, None)
                _put(lender, "loans_out", out)
            if al is None or al.club_id != borrower.id:
                continue
            grew = al.status == "club" and filial.age_at(al, key) < al.peak_age and bonus > 0
            if grew:
                al.peak += bonus
            if lender is None:
                al.status, al.club_id, al.ended_at = "released", None, datetime.now(timezone.utc)
                continue
            al.club_id = lender.id
            now = datetime.now(timezone.utc)
            who = {"who": al.name, "position": al.position}
            await ms._move(db, lender, "in", "loan_back", who, now, other=borrower.name, key=key)
            await ms._move(db, borrower, "out", "loan_back", who, now, other=lender.name, key=key)
            await notify(db, lender.owner_id, NotificationType.manager_event, f"«{lender.name}»: вернулся из аренды",
                         f"{al.name} отыграл сезон за «{borrower.name}»" + (f" и подрос: пик +{bonus}." if grew else "."),
                         related_object_type=RELATED, related_object_id=lender.id)
        _put(borrower, "loans_in", loans_in)
