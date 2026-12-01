"""«Презентация звезды»: a footballer bought for good (a catalog buy, a
user's player transferred or signed) whose rating is `star_gap` above the
division's is presented at the stadium — a one-off income of `star_show_pct`
% of his value (shirts sold that day) and `star_show_fans` new fans. A loan
never gets one. The show waits in `office["shows"]` until the president has
watched it (`POST /manager/presentation/seen`)."""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.manager_club import ManagerClub
from app.services import manager_finance as finance
from app.services import manager_staff as staff

KEEP = 5


async def star_signed(db: AsyncSession, club: ManagerClub, name: str, rating: int, position: Optional[str], value: int,
                      key: str, config, photo: Optional[str] = None, appearance: Optional[dict] = None) -> Optional[dict]:
    """A buy of the (locked) club: a star → the show, the income and the fans."""
    from app.services import manager_service as ms

    f = finance.cfg(config)
    if rating < ms._division_rating(club.division, config) + int(f["star_gap"]):
        return None
    income = ms._nice(value * finance._num(f["star_show_pct"]) / 100) if value else 0
    fans = int(f["star_show_fans"])
    ref = f"show:{key}:{name}:{rating}"
    if any(s.get("ref") == ref for s in staff.office(club).get("shows") or []):
        return None  # one show per star and season
    if income:
        await finance.book(db, club, "presentation", income, key, ref=ref, note=name)
    club.fans_bonus = int(club.fans_bonus or 0) + fans
    data = staff.office(club)
    shows = list(data.get("shows") or [])
    shows.append({"name": name, "rating": rating, "position": position, "value": value, "income": income, "fans": fans,
                  "photo": photo, "appearance": appearance, "stadium": club.stadium_name, "club": club.name, "ref": ref,
                  "at": datetime.now(timezone.utc).isoformat(), "seen": False})
    data["shows"] = shows[-KEEP:]
    staff.save(club, data)
    return shows[-1]


def pending(club: ManagerClub) -> Optional[dict]:
    return next((s for s in staff.office(club).get("shows") or [] if not s.get("seen")), None)


def seen(club: ManagerClub) -> None:
    data = staff.office(club)
    data["shows"] = [{**s, "seen": True} for s in data.get("shows") or []]
    staff.save(club, data)
