"""«Еврокубок президентов» of «Менеджер»: the best clubs of the season across
the divisions.

Created with the season (`create`, from `ensure_season` after the
«Кубок менеджеров»): the `euro_clubs` strongest clubs — the highest division
first, then the frozen XI rating — split by a seeded draw into groups of
four (`GROUP`). Each group plays a single round robin (three rounds), the two
best of each group meet crosswise in the semi-finals, then the final — a
round at each of `euro_round_hours` after the preseason end, played by the
bot's sweep and lazily on reads (`resolve`, the row locked). A drawn
knockout match goes to penalties. Prizes by the stage reached, % of the
club's division grant (`euro_prizes_pct`: winner, finalist, semi-finalist,
group stage), journalled once (ref); the winner's `office["euro_titles"]`
goes to the club museum.

No table of its own: a `manager_cups` row keyed "E" + the season key
(`PREFIX`), which the «Кубок менеджеров» skips.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.timeutil import ensure_aware
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerCup
from app.models.user import User
from app.services import manager_cup as cup, manager_finance as finance, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
PREFIX = "E"
GROUP = 4
GROUP_ROUNDS = 3
# The round robin of four: (home, away) indexes of a group by round.
ROBIN = [[(0, 3), (1, 2)], [(0, 2), (3, 1)], [(0, 1), (2, 3)]]
STAGES = ("победитель", "финал", "полуфинал", "групповой этап")
HISTORY = 5


def _f(config) -> dict:
    return finance.cfg(config)


def row_key(key: str) -> str:
    return PREFIX + key


async def create(db: AsyncSession, key: str, starts: datetime, prepared: list[dict], config) -> Optional[ManagerCup]:
    f = _f(config)
    size = 2 * GROUP  # two groups → the semi-finals cross them
    if not f["euro_enabled"] or len(prepared) < size:
        return None
    best = sorted(prepared, key=lambda p: (p["club"].division, -float(p["rating"] or 0), p["club"].id))[:size]
    ids = [p["club"].id for p in best]
    random.Random(f"euro:{key}").shuffle(ids)
    groups = [ids[i:i + GROUP] for i in range(0, size, GROUP)]
    hours = [float(h) for h in f["euro_round_hours"]] or [44.0]
    total = GROUP_ROUNDS + 2
    schedule = _schedule(starts, total, hours)
    row = ManagerCup(season_key=row_key(key), status="active", state={
        "kind": "euro", "groups": groups, "rounds": [], "schedule": schedule, "total": total, "played": 0,
        "names": {str(p["club"].id): p["club"].name for p in best},
        "divisions": {str(p["club"].id): p["club"].division for p in best}, "winner": None,
    })
    try:
        async with db.begin_nested():
            db.add(row)
    except IntegrityError:
        return None
    for p in best:
        club = p["club"]
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}» в Еврокубке! 🌍",
                     "Клуб среди сильнейших сезона: группа из четырёх, потом полуфинал и финал.",
                     related_object_type=RELATED, related_object_id=club.id)
    return row


def _schedule(starts: datetime, rounds: int, hours: list[float]) -> list[str]:
    out = []
    for r in range(rounds):
        h = hours[r] if r < len(hours) else hours[-1] + 12 * (r - len(hours) + 1)
        out.append((starts + timedelta(hours=h)).astimezone(timezone.utc).isoformat())
    return out


def table(state: dict, group: list[int]) -> list[dict]:
    rows = {i: {"club_id": i, "p": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0} for i in group}
    for matches in state.get("rounds", [])[:GROUP_ROUNDS]:
        for m in matches:
            if m.get("hs") is None or m["a"] not in rows or m["b"] not in rows:
                continue
            for me, gf, ga in ((m["a"], m["hs"], m["as"]), (m["b"], m["as"], m["hs"])):
                r = rows[me]
                r["p"] += 1
                r["gf"] += gf
                r["ga"] += ga
                if gf > ga:
                    r["w"] += 1
                    r["pts"] += 3
                elif gf == ga:
                    r["d"] += 1
                    r["pts"] += 1
                else:
                    r["l"] += 1
    return sorted(rows.values(), key=lambda r: (-r["pts"], -(r["gf"] - r["ga"]), -r["gf"], r["club_id"]))


def _fixtures(state: dict, r: int) -> list[dict]:
    if r < GROUP_ROUNDS:
        return [{"a": g[h], "b": g[a], "group": gi} for gi, g in enumerate(state["groups"]) for h, a in ROBIN[r] if max(h, a) < len(g)]
    if r == GROUP_ROUNDS:
        t = [table(state, g) for g in state["groups"]]
        return [{"a": t[0][0]["club_id"], "b": t[1][1]["club_id"], "ko": True},
                {"a": t[1][0]["club_id"], "b": t[0][1]["club_id"], "ko": True}]
    semis = state["rounds"][GROUP_ROUNDS]
    return [{"a": semis[0]["w"], "b": semis[1]["w"], "ko": True}]


async def _prize(db: AsyncSession, club: ManagerClub, key: str, stage: int, config) -> int:
    pcts = [finance._num(x) for x in _f(config)["euro_prizes_pct"]]
    if stage >= len(pcts) or pcts[stage] <= 0:
        return 0
    amount = int(finance.grant_of(club.division, config) * pcts[stage] / 100)
    await finance.book(db, club, "euro", amount, key, ref=f"euro:{key}", note="Еврокубок")
    return amount


async def _out(db: AsyncSession, club: ManagerClub, key: str, stage: int, config) -> None:
    from app.services import manager_service as ms

    prize = await _prize(db, club, key, stage, config)
    await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: Еврокубок окончен 🌍",
                 f"Стадия: {STAGES[stage]}." + (f" Призовые {ms.money(prize)}" if prize else ""),
                 related_object_type=RELATED, related_object_id=club.id)


async def _play_round(db: AsyncSession, row: ManagerCup, config) -> None:
    from app.services import manager_service as ms

    state = dict(row.state)
    key = row.season_key[len(PREFIX):]
    r = int(state["played"])
    matches = _fixtures(state, r)
    clubs = await ms._lock_clubs(db, list({i for m in matches for i in (m["a"], m["b"]) if i}))
    for m in matches:
        a, b = clubs.get(m["a"]), clubs.get(m["b"])
        if a is None or b is None:
            m.update({"hs": 0 if a is None else 3, "as": 0 if b is None else 3, "w": m["a"] if a else m["b"]})
            continue
        res = await cup.play_one(db, a, b, config)
        m.update({"hs": res["hs"], "as": res["as"], "goals": res["goals"]})
        if res["hs"] != res["as"]:
            m["w"] = a.id if res["hs"] > res["as"] else b.id
        elif m.get("ko"):
            m["pens"] = list(cup._pens(random.Random(f"euro:{key}:{r}:{a.id}:{b.id}")))
            m["w"] = a.id if m["pens"][0] > m["pens"][1] else b.id
    state["rounds"] = [*state["rounds"][:r], matches]
    state["played"] = r + 1
    if r == GROUP_ROUNDS - 1:  # the groups are over: the bottom two of each are out
        for g in state["groups"]:
            for t in table(state, g)[2:]:
                club = clubs.get(t["club_id"]) or await db.get(ManagerClub, t["club_id"])
                if club is not None:
                    await _out(db, club, key, 3, config)
    elif r == GROUP_ROUNDS:
        for m in matches:
            loser = clubs.get(m["b"] if m["w"] == m["a"] else m["a"])
            if loser is not None:
                await _out(db, loser, key, 2, config)
    elif r > GROUP_ROUNDS:
        m = matches[0]
        loser = clubs.get(m["b"] if m["w"] == m["a"] else m["a"])
        champion = clubs.get(m["w"])
        if loser is not None:
            await _out(db, loser, key, 1, config)
        state["winner"] = m["w"]
        row.status, row.finished_at = "finished", datetime.now(timezone.utc)
        if champion is not None:
            prize = await _prize(db, champion, key, 0, config)
            office = staff.office(champion)
            office["euro_titles"] = int(office.get("euro_titles") or 0) + 1
            staff.save(champion, office)
            await notify(db, champion.owner_id, NotificationType.manager_event, f"«{champion.name}» выиграл Еврокубок! 🏆🌍",
                         f"Призовые {ms.money(prize)}" if prize else "Трофей в музее клуба",
                         related_object_type=RELATED, related_object_id=champion.id)
    row.state = state
    flag_modified(row, "state")


async def resolve(db: AsyncSession, now: Optional[datetime] = None) -> int:
    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    keys = (await db.execute(select(ManagerCup.season_key).where(ManagerCup.status == "active",
                                                                 ManagerCup.season_key.like(PREFIX + "%")))).scalars().all()
    played = 0
    for k in keys:
        row = (await db.execute(
            select(ManagerCup).where(ManagerCup.season_key == k).with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        )).scalar_one_or_none()
        while row is not None and row.status == "active":
            r = int(row.state["played"])
            schedule = row.state["schedule"]
            if r >= len(schedule) or ensure_aware(datetime.fromisoformat(schedule[r])) > now:
                break
            await _play_round(db, row, config)
            played += 1
        await db.commit()
    return played


def _m_out(m: dict, names: dict, mine: Optional[int]) -> dict:
    return {**cup._match_out(m, names, mine), "group": m.get("group"), "ko": bool(m.get("ko"))}


async def view(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    from app.services import manager_service as ms

    await resolve(db, now)
    config = await get_config(db)
    f = _f(config)
    club = await ms._owned_club(db, user.id)
    row = (await db.execute(select(ManagerCup).where(ManagerCup.season_key.like(PREFIX + "%"))
                            .order_by(ManagerCup.created_at.desc()).limit(1))).scalar_one_or_none()
    history = (await db.execute(
        select(ManagerCup).where(ManagerCup.season_key.like(PREFIX + "%"), ManagerCup.status == "finished")
        .order_by(ManagerCup.created_at.desc()).limit(HISTORY)
    )).scalars().all()
    grant = finance.grant_of(club.division, config) if club else 0
    pcts = [finance._num(x) for x in f["euro_prizes_pct"]]
    out = {
        "enabled": bool(f["euro_enabled"]), "clubs": 2 * GROUP,
        "prizes": [{"stage": STAGES[i], "amount": int(grant * p / 100)} for i, p in enumerate(pcts[:len(STAGES)]) if p > 0],
        "history": [{"season_key": h.season_key[len(PREFIX):], "winner": (h.state.get("names") or {}).get(str(h.state.get("winner")))}
                    for h in history if h.state.get("winner")],
        "titles": int(staff.office(club).get("euro_titles") or 0) if club else 0,
        "euro": None,
    }
    if row is None:
        return out
    state = row.state or {}
    names = state.get("names") or {}
    mine = club.id if club and str(club.id) in names else None
    played = int(state.get("played", 0))
    schedule = state.get("schedule") or []
    nxt = _fixtures(state, played) if row.status == "active" and played < int(state.get("total", 0)) else []
    out["euro"] = {
        "season_key": row.season_key[len(PREFIX):], "status": row.status, "played": played, "total": int(state.get("total", 0)),
        "next_at": schedule[played] if nxt and played < len(schedule) else None,
        "groups": [{"name": "ABCD"[gi], "table": [{**t, "name": names.get(str(t["club_id"])), "mine": t["club_id"] == mine}
                                                   for t in table(state, g)]} for gi, g in enumerate(state.get("groups") or [])],
        "results": [[_m_out(m, names, mine) for m in matches] for matches in state.get("rounds") or []],
        "next": [_m_out(m, names, mine) for m in nxt if mine in (m["a"], m["b"])],
        "in": mine is not None,
        "winner": names.get(str(state.get("winner"))) if state.get("winner") else None,
    }
    return out
