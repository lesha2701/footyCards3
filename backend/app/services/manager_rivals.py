"""«Дерби» and «Сборная недели» of «Менеджер».

- Every league match between two presidents' clubs goes into both clubs'
  head-to-head (`office["rivals"][other_id]`: played, won, drawn, lost,
  goals, the current streak). The club met most often (at least
  `derby_min_meetings` times; ties → the latest meeting) is the club's
  «заклятый враг». A match of two clubs where either is the other's
  rival is a derby: the home side's tickets bring `derby_ticket_pct` %,
  both presidents get the result, and `derby_streak` derby wins in a row
  over the same rival bring a trophy (`office["derby_trophies"]`).
- «Сборная недели»: once a season is settled, the best «Мои игроки» of every
  league by the average match rating (at least `totw_min_matches` matches)
  make a 4-3-3 of the week; each gets `totw_xp` XP for his «Мой игрок» and
  a notification. It is read back from the leagues' states — no table.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerLeague, ManagerSeason
from app.models.user import User
from app.services import manager_finance as finance, manager_staff as staff, my_player_service, wallet_service
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
# A 4-3-3 of the week by line.
TOTW_SHAPE = {"GK": 1, "DEF": 4, "MID": 3, "FWD": 3}


def _cfg(config) -> dict:
    return finance.cfg(config)


def records(club: Optional[ManagerClub]) -> dict:
    return dict(staff.office(club).get("rivals") or {})


def rival_id(club: Optional[ManagerClub], config) -> Optional[int]:
    """The club met most often (the latest of equals), once met often enough."""
    need = max(1, int(_cfg(config)["derby_min_meetings"]))
    best = None
    for other, r in records(club).items():
        if int(r.get("p", 0)) < need:
            continue
        rank = (int(r.get("p", 0)), r.get("last") or "", int(r.get("n", 0)))
        if best is None or rank > best[0]:
            best = (rank, int(other))
    return best[1] if best else None


def is_derby(a: ManagerClub, b: ManagerClub, config) -> bool:
    if not _cfg(config)["derby_enabled"]:
        return False
    return rival_id(a, config) == b.id or rival_id(b, config) == a.id


def ticket_pct(derby: bool, config) -> int:
    return int(_cfg(config)["derby_ticket_pct"]) if derby else 100


async def after_match(db: AsyncSession, home: ManagerClub, away: ManagerClub, hs: int, as_: int, key: str,
                      derby: bool, config) -> None:
    """Both clubs' head-to-head; a derby's result and the streak trophy."""
    for me, other, gf, ga in ((home, away, hs, as_), (away, home, as_, hs)):
        office = staff.office(me)
        rivals = dict(office.get("rivals") or {})
        r = dict(rivals.get(str(other.id)) or {"p": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "streak": 0, "n": 0})
        r["name"] = other.name
        r["p"] += 1
        r["gf"] += gf
        r["ga"] += ga
        r["n"] = int(r.get("n", 0)) + 1
        r["last"] = key
        if gf > ga:
            r["w"] += 1
            r["streak"] = max(0, int(r.get("streak", 0))) + 1
        elif gf < ga:
            r["l"] += 1
            r["streak"] = min(0, int(r.get("streak", 0))) - 1
        else:
            r["d"] += 1
            r["streak"] = 0
        rivals[str(other.id)] = r
        office["rivals"] = rivals
        if derby:
            need = max(1, int(_cfg(config)["derby_streak"]))
            if r["streak"] > 0 and r["streak"] % need == 0:
                trophies = list(office.get("derby_trophies") or [])
                trophies.append({"vs": other.name, "season": key, "streak": r["streak"]})
                office["derby_trophies"] = trophies[-20:]
                await notify(db, me.owner_id, NotificationType.manager_event, f"«{me.name}»: хозяин дерби 🏆",
                             f"{r['streak']} победы подряд над «{other.name}» — трофей в музей клуба!",
                             related_object_type=RELATED, related_object_id=me.id)
            else:
                verdict = "победа" if gf > ga else "поражение" if gf < ga else "ничья"
                await notify(db, me.owner_id, NotificationType.manager_event, f"«{me.name}»: дерби 🔥",
                             f"{gf}:{ga} против «{other.name}» — {verdict}. Личные встречи: {r['w']}-{r['d']}-{r['l']}",
                             related_object_type=RELATED, related_object_id=me.id)
        staff.save(me, office)


# --- «Сборная недели» -------------------------------------------------------------------------------

def team_of_week(leagues: list[ManagerLeague], config) -> list[dict]:
    need = max(1, int(_cfg(config)["totw_min_matches"]))
    pool: dict[str, list[dict]] = {line: [] for line in TOTW_SHAPE}
    for lg in leagues:
        teams = (lg.state or {}).get("teams") or []
        for pkey, p in ((lg.state or {}).get("players") or {}).items():
            line = p.get("line")
            if line not in pool or int(p.get("matches", 0)) < need or ":" in pkey:
                continue  # only «Мои игроки» (the youth are other keys) with their line recorded
            team = teams[p["team_index"]] if 0 <= int(p.get("team_index", -1)) < len(teams) else {}
            avg = round(float(p.get("rating_sum", 0)) / int(p["matches"]), 2)
            pool[line].append({"user_id": int(pkey), "name": p.get("name"), "line": line, "avg": avg,
                               "goals": int(p.get("goals", 0)), "club": team.get("name"), "division": lg.division})
    out = []
    for line, n in TOTW_SHAPE.items():
        out += sorted(pool[line], key=lambda x: (-x["avg"], -x["goals"], x["user_id"]))[:n]
    return out


async def season_end(db: AsyncSession, key: str, config) -> list[dict]:
    """The settled season's «Сборная недели»: XP and a word to each of them."""
    if not _cfg(config)["derby_enabled"]:
        return []
    leagues = list((await db.execute(select(ManagerLeague).where(ManagerLeague.season_key == key))).scalars().all())
    xi = team_of_week(leagues, config)
    xp = int(_cfg(config)["totw_xp"])
    for p in xi:
        if xp > 0:
            locked = await wallet_service.lock_user_for_update(db, p["user_id"])
            my_player_service.add_xp(locked, xp, config)
        await notify(db, p["user_id"], NotificationType.manager_event, "Ты в сборной недели ⭐",
                     f"Средняя оценка {p['avg']} за «{p['club']}» — место в символической сборной сезона"
                     + (f" и +{xp} опыта «Моему игроку»" if xp > 0 else ""),
                     related_object_type=RELATED)
    return xi


async def _last_settled(db: AsyncSession) -> Optional[str]:
    return (await db.execute(
        select(ManagerSeason.key).where(ManagerSeason.settled_at.is_not(None)).order_by(ManagerSeason.key.desc()).limit(1)
    )).scalar_one_or_none()


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    c = _cfg(config)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    recs = records(club)
    rid = rival_id(club, config)
    rows = sorted(({"club_id": int(k), **v} for k, v in recs.items()), key=lambda r: (-int(r.get("p", 0)), r.get("name") or ""))[:6]
    key = await _last_settled(db)
    leagues = list((await db.execute(select(ManagerLeague).where(ManagerLeague.season_key == key))).scalars().all()) if key else []
    return {
        "enabled": bool(c["derby_enabled"]),
        "rival": next(({"club_id": r["club_id"], **{k: r.get(k) for k in ("name", "p", "w", "d", "l", "gf", "ga", "streak")}}
                       for r in rows if r["club_id"] == rid), None),
        "rows": [{k: r.get(k) for k in ("club_id", "name", "p", "w", "d", "l", "gf", "ga", "streak")} for r in rows],
        "trophies": list(reversed(staff.office(club).get("derby_trophies") or [])),
        "rules": {"min_meetings": int(c["derby_min_meetings"]), "ticket_pct": int(c["derby_ticket_pct"]),
                  "streak": int(c["derby_streak"]), "totw_xp": int(c["totw_xp"]), "totw_min_matches": int(c["totw_min_matches"])},
        "team_of_week": {"season": key, "players": team_of_week(leagues, config)} if key else None,
    }
