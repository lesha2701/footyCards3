"""«Пляжный ЧМ»: the player picks a national team of the last FIFA Beach Soccer
World Cup (Seychelles 2025: its four groups, except that Russia, Ukraine and
Uzbekistan stand for Tahiti, Mauritania and El Salvador — most of the game's
players are from there, the owner's choice) and plays
the tournament through — three group matches, then the quarter-final, the
semi-final and the final. Once a week: one cup per (user, ISO week), held by
`beach_cups`' unique pair.

The player's own matches run on the phone (`lib/beach`, the opponent's strength
and the seed from here); every other match of the tournament the server plays
out itself from the teams' ratings, seeded, so the cup's draw and results are
its own. A beach match always has a winner: three points for one in normal
time, two after extra time, one on penalties.

The prize is paid once, when the player's run ends (GameConfig
beach_cup_prize_first / _second / _other): the champion, the finalist, every
other place the same. The score of the player's match is the phone's word —
the server checks only that it is a possible one and that the match lasted
(`MIN_SECONDS`); a match opened and walked out of is lost 0:3 when the next one
is opened. Between matches the player leaves and comes back as he likes: the
cup waits till the end of its week; a cup still running after it is closed on the
next read — every match left is lost 0:3 and the place reached is paid.
"""

import copy
import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import ensure_aware, local_today
from app.models.beach_cup import BeachCup
from app.models.enums import TransactionType
from app.models.user import User
from app.services.beach_service import MIN_SECONDS
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, lock_user_for_update

# (code, name, group, rating) — the rating is the engine's skill of the side (lib/beach `Setup.skill`).
TEAMS: tuple[tuple[str, str, str, float], ...] = (
    ("JPN", "Япония", "A", 0.68), ("GUA", "Гватемала", "A", 0.57), ("BLR", "Беларусь", "A", 0.78), ("SEY", "Сейшелы", "A", 0.53),
    ("IRN", "Иран", "B", 0.72), ("PAR", "Парагвай", "B", 0.69), ("UKR", "Украина", "B", 0.70), ("POR", "Португалия", "B", 0.77),
    ("SEN", "Сенегал", "C", 0.74), ("CHI", "Чили", "C", 0.60), ("RUS", "Россия", "C", 0.80), ("ESP", "Испания", "C", 0.71),
    ("BRA", "Бразилия", "D", 0.82), ("ITA", "Италия", "D", 0.73), ("UZB", "Узбекистан", "D", 0.62), ("OMA", "Оман", "D", 0.64),
)
GROUPS = ("A", "B", "C", "D")
_BY_CODE = {t[0]: t for t in TEAMS}
# Each round of a group of four (indices into the group's teams).
_ROUNDS = (((0, 1), (2, 3)), ((0, 2), (1, 3)), ((0, 3), (1, 2)))
STAGES = ("G1", "G2", "G3", "QF", "SF", "F")
STAGE_NAMES = {"G1": "1-й тур", "G2": "2-й тур", "G3": "3-й тур", "QF": "1/4 финала", "SF": "Полуфинал", "F": "Финал"}
HOW = ("reg", "et", "pen")
_POINTS = {"reg": 3, "et": 2, "pen": 1}
# Out at this stage → this place (the best of the bracket it shares).
_PLACE_OUT = {"G3": 9, "QF": 5, "SF": 3, "F": 2}
# A match opened again this soon is the same one (a retried request), not walked out of.
_REOPEN_GRACE = timedelta(seconds=15)
MAX_GOALS = 40


def _now() -> datetime:
    return datetime.now(timezone.utc)


def week_key(day=None) -> str:
    y, w, _ = (day or local_today()).isocalendar()
    return f"{y}-W{w:02d}"


def _next_week_at() -> datetime:
    """The start of the next ISO week, local midnight on Monday, as UTC."""
    from app.core.timeutil import app_timezone

    today = local_today()
    monday = today + timedelta(days=7 - today.weekday())
    return datetime(monday.year, monday.month, monday.day, tzinfo=app_timezone()).astimezone(timezone.utc)


def group_of(group: str) -> list[str]:
    return [t[0] for t in TEAMS if t[2] == group]


# --- playing out the matches the player isn't in ---------------------------------------------------

def _goals(rng: random.Random, mine: float, theirs: float) -> int:
    """A beach match is goals: about four a side between equals, more for the stronger."""
    expect = 4.0 * (mine / theirs) ** 2.2
    return sum(1 for _ in range(14) if rng.random() < expect / 14)


def sim_match(rng: random.Random, a: str, b: str) -> dict:
    ra, rb = _BY_CODE[a][3], _BY_CODE[b][3]
    ga, gb = _goals(rng, ra, rb), _goals(rng, rb, ra)
    how = "reg"
    if ga == gb:
        # Extra time: maybe one goal, more likely for the stronger; else penalties.
        if rng.random() < 0.45:
            how = "et"
            if rng.random() < ra / (ra + rb):
                ga += 1
            else:
                gb += 1
        else:
            how = "pen"
    if how == "pen":
        w = a if rng.random() < 0.5 + (ra - rb) else b
    else:
        w = a if ga > gb else b
    return {"a": a, "b": b, "ga": ga, "gb": gb, "how": how, "w": w}


# --- the tournament's state -------------------------------------------------------------------------

def _fixtures(state: dict, stage: str) -> list[tuple[str, str]]:
    if stage.startswith("G"):
        r = int(stage[1]) - 1
        out = []
        for g in GROUPS:
            teams = group_of(g)
            out += [(teams[i], teams[j]) for i, j in _ROUNDS[r]]
        return out
    return [tuple(t) for t in state.get("ties", {}).get(stage, [])]


def _result(state: dict, stage: str, a: str, b: str) -> Optional[dict]:
    for r in state["results"]:
        if r["stage"] == stage and {r["a"], r["b"]} == {a, b}:
            return r
    return None


def table(state: dict, group: str) -> list[dict]:
    rows = {c: {"code": c, "p": 0, "w": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0} for c in group_of(group)}
    for r in state["results"]:
        if not r["stage"].startswith("G") or r["a"] not in rows:
            continue
        for me, them, gm, gt in ((r["a"], r["b"], r["ga"], r["gb"]), (r["b"], r["a"], r["gb"], r["ga"])):
            row = rows[me]
            row["p"] += 1
            row["gf"] += gm
            row["ga"] += gt
            if r["w"] == me:
                row["w"] += 1
                row["pts"] += _POINTS[r["how"]]
            else:
                row["l"] += 1
    return sorted(rows.values(), key=lambda x: (-x["pts"], -(x["gf"] - x["ga"]), -x["gf"], -_BY_CODE[x["code"]][3]))


def _winner(state: dict, stage: str, a: str, b: str) -> str:
    r = _result(state, stage, a, b)
    assert r is not None
    return r["w"]


def _close_stage(state: dict, stage: str, rng: random.Random) -> None:
    """Every match of the stage not played yet is played out; the next stage's ties are drawn."""
    for a, b in _fixtures(state, stage):
        if _result(state, stage, a, b) is None:
            state["results"].append({"stage": stage, **sim_match(rng, a, b)})
    ties = state.setdefault("ties", {})
    if stage == "G3":
        t = {g: [row["code"] for row in table(state, g)] for g in GROUPS}
        ties["QF"] = [[t["A"][0], t["B"][1]], [t["B"][0], t["A"][1]], [t["C"][0], t["D"][1]], [t["D"][0], t["C"][1]]]
    elif stage == "QF":
        w = [_winner(state, "QF", a, b) for a, b in ties["QF"]]
        ties["SF"] = [[w[0], w[2]], [w[1], w[3]]]
    elif stage == "SF":
        w = [_winner(state, "SF", a, b) for a, b in ties["SF"]]
        ties["F"] = [[w[0], w[1]]]
    elif stage == "F":
        a, b = ties["F"][0]
        state["champion"] = _winner(state, "F", a, b)


def user_fixture(state: dict, team: str) -> Optional[tuple[str, str]]:
    """(stage, opponent) of the player's next match, or None when his run is over."""
    stage = state["stage"]
    if stage == "done":
        return None
    for a, b in _fixtures(state, stage):
        if team in (a, b):
            return stage, b if a == team else a
    return None


def _rng(cup: BeachCup) -> random.Random:
    return random.Random(f"{cup.state['seed']}:{len(cup.state['results'])}")


def _record(cup: BeachCup, state: dict, stage: str, opp: str, gf: int, ga: int, how: str, won: bool) -> Optional[int]:
    """The player's match goes in, the stage closes; returns the place when his run is over."""
    team = cup.team
    state["results"].append({"stage": stage, "a": team, "b": opp, "ga": gf, "gb": ga, "how": how, "w": team if won else opp,
                             "mine": True})
    rng = random.Random(f"{state['seed']}:{len(state['results'])}")
    _close_stage(state, stage, rng)
    if stage == "F":
        state["stage"] = "done"
        return 1 if won else 2
    nxt = STAGES[STAGES.index(stage) + 1]
    state["stage"] = nxt
    if user_fixture(state, team) is not None:
        return None
    # Out: the rest of the cup is played out, so the champion shows.
    place = _PLACE_OUT[stage]
    while state["stage"] != "done":
        s = state["stage"]
        _close_stage(state, s, random.Random(f"{state['seed']}:{len(state['results'])}"))
        state["stage"] = "done" if s == "F" else STAGES[STAGES.index(s) + 1]
    return place


async def _pay(db: AsyncSession, cup: BeachCup, user: User, place: int) -> None:
    config = await get_config(db)
    prize = (config.beach_cup_prize_first if place == 1 else config.beach_cup_prize_second if place == 2
             else config.beach_cup_prize_other)
    if user.game_rewards_blocked:
        prize = 0
    cup.status = "done"
    cup.place = place
    cup.reward_coins = prize
    cup.finished_at = _now()
    if prize > 0:
        await credit_coins(db, user, prize, TransactionType.game_reward, "Пляжный ЧМ: приз",
                           related_object_type="beach_cup", related_object_id=cup.id)


# --- the API ----------------------------------------------------------------------------------------

async def _current(db: AsyncSession, user_id: int, lock: bool = False) -> Optional[BeachCup]:
    """The cup in play, else this week's (finished) one."""
    q = select(BeachCup).where(BeachCup.user_id == user_id, BeachCup.status == "active").order_by(BeachCup.id.desc())
    if lock:
        q = q.with_for_update()
    cup = (await db.execute(q)).scalars().first()
    if cup is None:
        cup = (await db.execute(
            select(BeachCup).where(BeachCup.user_id == user_id, BeachCup.week == week_key())
        )).scalar_one_or_none()
    return cup


async def _close_stale(db: AsyncSession, user: User) -> None:
    """Last week's cup still running: every match left is lost 0:3, the place reached is paid."""
    cup = await _current(db, user.id)
    if cup is None or cup.status != "active" or cup.week == week_key():
        return
    locked = await lock_user_for_update(db, user.id)
    cup = await _current(db, locked.id, lock=True)
    if cup is None or cup.status != "active" or cup.week == week_key():
        await db.commit()
        return
    state = copy.deepcopy(cup.state)
    state["pending"] = None
    place = None
    while place is None:
        fx = user_fixture(state, cup.team)
        if fx is None:
            break
        place = _record(cup, state, fx[0], fx[1], 0, 3, "reg", False)
    cup.state = state
    await _pay(db, cup, locked, place or _PLACE_OUT["G3"])
    db.add(cup)
    await db.commit()


async def view(db: AsyncSession, user: User, cup: Optional[BeachCup] = None, *, load: bool = True) -> dict:
    config = await get_config(db)
    if load:
        await _close_stale(db, user)
        cup = await _current(db, user.id)
    this_week = (await db.execute(
        select(BeachCup.id).where(BeachCup.user_id == user.id, BeachCup.week == week_key())
    )).first() is not None
    out: dict = {
        "teams": [{"code": c, "name": n, "group": g, "rating": r} for c, n, g, r in TEAMS],
        "prizes": {"first": config.beach_cup_prize_first, "second": config.beach_cup_prize_second,
                   "other": config.beach_cup_prize_other},
        "can_start": not this_week and (cup is None or cup.status != "active"),
        "next_week_at": _next_week_at(),
        "cup": None,
    }
    if cup is None:
        return out
    state = cup.state
    nxt = user_fixture(state, cup.team) if cup.status == "active" else None
    pending = state.get("pending")
    out["cup"] = {
        "id": cup.id, "team": cup.team, "status": cup.status, "place": cup.place, "reward_coins": cup.reward_coins,
        "stage": state["stage"], "champion": state.get("champion"),
        "groups": [{"name": g, "table": table(state, g)} for g in GROUPS],
        "results": state["results"],
        "ties": state.get("ties", {}),
        "next": None if nxt is None else {
            "stage": nxt[0], "stage_name": STAGE_NAMES[nxt[0]], "opp": nxt[1],
            "rating": _BY_CODE[cup.team][3], "opp_rating": _BY_CODE[nxt[1]][3],
        },
        "pending": bool(pending),
    }
    return out


async def start(db: AsyncSession, user: User, team: str) -> dict:
    if team not in _BY_CODE:
        raise NotFoundError("Нет такой сборной")
    await _close_stale(db, user)
    locked = await lock_user_for_update(db, user.id)
    active = await _current(db, locked.id, lock=True)
    if active is not None and active.status == "active":
        raise ConflictError("Сначала доиграй свой чемпионат")
    week = week_key()
    if (await db.execute(select(BeachCup.id).where(BeachCup.user_id == locked.id, BeachCup.week == week))).first():
        raise ConflictError("Пляжный ЧМ — раз в неделю: новый откроется в понедельник")
    cup = BeachCup(user_id=locked.id, week=week, team=team, status="active",
                   state={"seed": random.randrange(1, 2**31), "stage": "G1", "results": [], "ties": {}, "pending": None})
    db.add(cup)
    await db.commit()
    await db.refresh(cup)
    return await view(db, locked, cup, load=False)


async def open_match(db: AsyncSession, user: User) -> dict:
    """The player's next match: the opponent, both strengths and the seed. One opened and walked out
    of (opened again after the grace) is lost 0:3 first."""
    await _close_stale(db, user)
    locked = await lock_user_for_update(db, user.id)
    cup = await _current(db, locked.id, lock=True)
    if cup is None or cup.status != "active":
        raise NotFoundError("Чемпионат не идёт")
    state = copy.deepcopy(cup.state)
    pending = state.get("pending")
    if pending and _now() - datetime.fromisoformat(pending["started"]) < _REOPEN_GRACE:
        await db.commit()
        return _match_out(cup, pending)
    if pending:
        state["pending"] = None
        place = _record(cup, state, pending["stage"], pending["opp"], 0, 3, "reg", False)
        cup.state = state
        if place is not None:
            await _pay(db, cup, locked, place)
            db.add(cup)
            await db.commit()
            raise ConflictError("Прошлый матч засчитан поражением 0:3 — чемпионат для тебя окончен")
    fx = user_fixture(state, cup.team)
    if fx is None:
        raise ConflictError("Матчей больше нет")
    rng = _rng(cup)
    pending = {"stage": fx[0], "opp": fx[1], "seed": rng.randrange(1, 2**31), "started": _now().isoformat()}
    state["pending"] = pending
    cup.state = state
    db.add(cup)
    await db.commit()
    return _match_out(cup, pending)


def _match_out(cup: BeachCup, pending: dict) -> dict:
    return {
        "stage": pending["stage"], "stage_name": STAGE_NAMES[pending["stage"]],
        "team": cup.team, "opp": pending["opp"], "seed": pending["seed"],
        "rating": _BY_CODE[cup.team][3], "opp_rating": _BY_CODE[pending["opp"]][3],
        # A knockout match can't be drawn: extra time, then penalties (a group one too — beach rules).
        "knockout": not pending["stage"].startswith("G"),
    }


async def finish_match(db: AsyncSession, user: User, goals_for: int, goals_against: int, how: str, won: bool) -> dict:
    if how not in HOW or not (0 <= goals_for <= MAX_GOALS and 0 <= goals_against <= MAX_GOALS):
        raise ConflictError("Такого счёта не бывает")
    if how == "pen" and goals_for != goals_against:
        raise ConflictError("Пенальти — только после ничьей")
    if how != "pen" and (goals_for == goals_against or won != (goals_for > goals_against)):
        raise ConflictError("Такого счёта не бывает")
    locked = await lock_user_for_update(db, user.id)
    cup = await _current(db, locked.id, lock=True)
    if cup is None or cup.status != "active":
        raise NotFoundError("Чемпионат не идёт")
    state = copy.deepcopy(cup.state)
    pending = state.get("pending")
    if not pending:
        raise ConflictError("Этот матч уже не идёт")
    if _now() - ensure_aware(datetime.fromisoformat(pending["started"])) < timedelta(seconds=MIN_SECONDS):
        raise ConflictError("Матч ещё не мог закончиться")
    state["pending"] = None
    place = _record(cup, state, pending["stage"], pending["opp"], goals_for, goals_against, how, won)
    cup.state = state
    if place is not None:
        await _pay(db, cup, locked, place)
    db.add(cup)
    db.add(locked)
    await db.commit()
    await db.refresh(locked)
    out = await view(db, locked, cup, load=False)
    out["new_balance"] = locked.balance
    return out
