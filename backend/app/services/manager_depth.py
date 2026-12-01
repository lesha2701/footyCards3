"""«Глубина состава»: the whole squad by lines — who starts, who is on the
bench, who is out of the matchday squad — with every player's deal: kind
(own / academy / contract / bought / loan / alumnus), wage a season, seasons
left, value, the role promised in «Переговоры»; per line the depth against
the formation, and the totals (wages, owned vs loaned value)."""
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models.enums import Position
from app.models.manager_club import ManagerContract, ManagerNpc
from app.models.manager_filial import ManagerAlumnus
from app.models.user import User
from app.services import manager_coach as coach
from app.services import manager_finance as finance
from app.services import manager_tactics as tactics
from app.services.game_config_service import get_config

LINES = ("GK", "DEF", "MID", "FWD")
LINE_NAMES = {"GK": "Вратари", "DEF": "Защитники", "MID": "Полузащитники", "FWD": "Нападающие"}
KIND_LABELS = {"own": "Мой игрок", "academy": "Академия", "prospect": "Воспитанник", "graduate": "Выпускник",
               "live": "Контракт", "npc_buy": "Куплен", "npc_loan": "Аренда", "alum": "Выпускник филиала", "kid": "Дубль"}


BACKUPS = 3  # the queue shown behind a starter


def _slots(entries: list[dict], xi: list[dict], rest: list[dict], club_name: str, filler: int, formation: str) -> list[dict]:
    """Every slot of the formation as a deck: the starter, the queue behind
    him (his line, the slot's ideal position first) with the rating drop, and
    «что если травма» — the XI picked again without him: who comes in, the
    XI and the line rating after."""
    from app.services import manager_service as ms
    from app.services.lineup_service import on_ideal_position

    base = ms._avg(xi)
    xi_keys = {p["key"] for p in xi}
    by_slot = {p.get("slot"): p for p in xi}

    def line_avg(team: list[dict], line: str) -> int:
        ps = [p for p in team if p.get("position") and ms._category(Position(p["position"])) == line]
        return round(sum(p["rating"] for p in ps) / len(ps)) if ps else 0

    out = []
    for s in ms.get_formation_slots(tactics.clean_formation(formation)):
        starter = by_slot.get(s.code)
        queue = sorted((p for p in rest if p.get("position") and ms._category(Position(p["position"])) == s.category),
                       key=lambda p: (0 if on_ideal_position(Position(p["position"]), s.ideal_position) else 1,
                                      -p["rating"], p.get("key", "")))
        top = int(starter["rating"]) if starter else 0
        injury = None
        if starter is not None and starter.get("kind") != "kid":
            after, _ = ms.pick_xi([e for e in entries if e.get("key") != starter["key"]], club_name, filler, formation)
            came = next((p for p in after if p.get("key") not in xi_keys), None) or next(p for p in after if p.get("slot") == s.code)
            injury = {"in_key": came.get("key"), "in_name": came["name"], "in_rating": int(came["rating"]),
                      "kid": came.get("kind") == "kid", "xi_before": base, "xi_after": ms._avg(after),
                      "line_before": line_avg(xi, s.category), "line_after": line_avg(after, s.category)}
        out.append({"code": s.code, "line": s.category, "ideal": s.ideal_position.value,
                    "starter": starter.get("key") if starter else None,
                    "backups": [{"key": p["key"], "drop": top - int(p["rating"])} for p in queue[:BACKUPS]],
                    "injury": injury})
    return out


def _needs(formation: str) -> dict[str, int]:
    """Players a line needs in this formation (GK 1)."""
    from app.services import manager_service as ms

    try:
        slots = ms.get_formation_slots(formation)
        out = {line: 0 for line in LINES}
        for s in slots:
            pos = s.get("position") if isinstance(s, dict) else getattr(s, "position", None)
            pos = pos.value if hasattr(pos, "value") else pos
            if pos:
                out[ms._category(Position(pos))] += 1
        if sum(out.values()) == 11:
            return out
    except Exception:  # noqa: BLE001 — a formation the slots helper doesn't know
        pass
    nums = [int(x) for x in "".join(ch for ch in formation if ch.isdigit() or ch == "-").split("-") if x.isdigit()]
    if len(nums) >= 3:
        return {"GK": 1, "DEF": nums[0], "MID": sum(nums[1:-1]), "FWD": nums[-1]}
    return {"GK": 1, "DEF": 4, "MID": 3, "FWD": 3}


async def depth(db: AsyncSession, user: User) -> dict:
    from app.services import manager_filial as filial
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    entries, _ = await ms.build_pool(db, club, config)
    filler = ms._division_rating(club.division, config) - ms.FILLER_GAP
    boss = await coach.coach_of(db, club)
    formation = coach.formation_of(boss, entries, tactics.clean_formation(club.formation), tactics.FORMATIONS,
                                   lambda f: ms._avg(ms.pick_xi(entries, club.name, filler, f)[0]))
    xi, rest = ms.pick_xi(entries, club.name, filler, formation)
    bench = ms.matchday_bench(rest, int(finance.cfg(config)["bench_size"]))
    xi_keys, bench_keys = {p["key"] for p in xi}, {p["key"] for p in bench}
    snap = await ms.base_snapshot(db, club.owner_id, config)
    wage_pct = ms._pct(config.manager_division_wage_pct, club.division)
    discount = max(0, min(90, int(snap.get("discount_pct", 0))))
    contracts = {c.id: c for c in (await db.execute(select(ManagerContract).where(
        ManagerContract.club_id == club.id, ManagerContract.status == "active"))).scalars().all()}
    npcs = {n.id: n for n in (await db.execute(select(ManagerNpc).where(
        ManagerNpc.club_id == club.id, ManagerNpc.status == "active"))).scalars().all()}
    key = ms.season_key(datetime.now(timezone.utc))
    rows = []
    for e in [*xi, *[p for p in rest if p["key"] not in xi_keys]]:
        kind = e["kind"]
        wage = coins = 0
        seasons = None
        role = None
        bonus: dict = {}
        extra: dict = {}
        value = ms.value_of(e["rating"], config) if kind != "kid" else 0
        if kind == "live":
            c = contracts.get(e["ref"])
            if c is not None:
                coins = min(int(c.wage), int(config.manager_live_wage_max))
                wage = ms.wage_eur(coins, config)
                seasons = c.seasons_left
                role = (c.terms or {}).get("role")
                bonus = {k: int(v) for k, v in (c.terms or {}).items() if k in ("goal_bonus", "promo_bonus") and v}
                value = ms.live_value(e["rating"], c, config)
        elif kind == "npc":
            n = npcs.get(e["ref"])
            if n is not None:
                wage = n.wage * wage_pct // 100 * (100 - discount) // 100
                seasons = n.seasons_left
                kind = "npc_loan" if n.kind == "loan" else "npc_buy"
                bonus = {k: int(v) for k, v in (n.terms or {}).items() if k in ("goal_bonus", "promo_bonus") and v}
        elif kind == "alum":
            al = await db.get(ManagerAlumnus, e["ref"])
            if al is not None:
                wage = filial.wage_of(al, key, club, snap, config)
                seasons = max(0, int(al.retire_age) - filial.age_at(al, key))
                free = al.source == "free"
                extra = {"source": al.source,
                         "sell_back": None if free else ms._nice(value * config.manager_sell_back_pct / 100),
                         "loanable": not free and filial.age_at(al, key) <= int(finance.cfg(config)["loan_max_age"])}
        line = ms._category(Position(e["position"])) if e.get("position") else "MID"
        rows.append({
            "key": e["key"], "name": e["name"], "position": e.get("position"), "line": line, "rating": e["rating"],
            "kind": kind, "label": KIND_LABELS.get(kind, kind), "loan": bool(e.get("loan")),
            "status": "xi" if e["key"] in xi_keys else "bench" if e["key"] in bench_keys else "out",
            "wage": int(wage), "coins": int(coins), "seasons_left": seasons, "value": int(value), "role": role,
            "age": e.get("age"), "flag": e.get("flag"), "auto": bool(e.get("auto")), "bonus": bonus,
            # what the card draws and what its contract row acts on
            "ref": e.get("ref"), "photo": e.get("photo"), "appearance": e.get("appearance"), "number": e.get("number"),
            **extra,
        })
    needs = _needs(formation)
    lines = []
    for line in LINES:
        everyone = [r for r in rows if r["line"] == line]
        ps = [r for r in everyone if r["kind"] != "kid"]
        # The average of who actually plays the line, the reserve kids included.
        lines.append({"line": line, "name": LINE_NAMES[line], "need": needs.get(line, 0), "count": len(ps),
                      "kids": len(everyone) - len(ps),
                      "avg": round(sum(p["rating"] for p in everyone) / len(everyone)) if everyone else 0,
                      "thin": len(ps) < needs.get(line, 0) + (1 if line == "GK" else 2)})
    owned = sum(r["value"] for r in rows if not r["loan"])
    loaned = sum(r["value"] for r in rows if r["loan"])
    return {
        "formation": formation, "coach": boss["person"], "lines": lines, "players": rows,
        "slots": _slots(entries, xi, rest, club.name, filler, formation),
        "totals": {"wages": sum(r["wage"] for r in rows), "coins": sum(r["coins"] for r in rows), "owned_value": owned,
                   "loaned_value": loaned, "count": len([r for r in rows if r["kind"] != "kid"]),
                   "squad_max": int(config.manager_squad_max), "loans": len([r for r in rows if r["loan"]])},
    }
