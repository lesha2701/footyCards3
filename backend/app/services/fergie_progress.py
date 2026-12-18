"""«Хрюкбол» progress, all in `users.fergie_progress` (one JSON a player):

- counters: super-strike goals by who struck them (the player codes of `BREEDS`) and the
  feats (over the head, a diving header, «радуга», a back-heel, a shoulder) — the profile shows
  them;
- tasks by player: «Забей N голов суперударом «…»» at three tiers (`TASK_TIERS`); tier k pays
  k × GameConfig.fergie_task_coins once, claimed by hand;
- the league: `LEAGUE_SIZE` rising rivals one after another; a win moves on to the next, a
  defeat replays the same; the last one beaten is the cup — `fergie_cup_coins` once an ISO
  week, and the league starts again;
- the daily trial: one paid player the user hasn't bought, free for `fergie_trial_matches`
  match a day (picked by the day, the same for everyone that day);
- skins bought (the New Year hats).

The match runs on the phone: the counters, the wins and the feats are what the client says.
So the numbers are capped per match (`MAX_*`), the tasks pay once each and the cup once a
week — the whole of it is a few thousand coins at most, whoever says what.
"""

from datetime import date
from typing import Optional

from app.core.timeutil import local_today
from app.models.user import User

# The engine's breed codes (lib/pigball/core.ts BREED_*) → the players' codes.
BREEDS = ["pigs", "people", "wolves", "sharks", "bees", "girls", "penaldo", "blondes", "paras", "bears", "ninjas", "hippos"]
SUPER_NAMES = {
    "pigs": "Таран", "people": "Сухой лист", "wolves": "Зигзаг", "sharks": "Торпеда", "bees": "Жало",
    "girls": "Банан", "penaldo": "Ножницы", "blondes": "Молния", "paras": "Десант",
    "bears": "Холодильник", "ninjas": "Цепь", "hippos": "Пук",
}
FEATS = ("bicycle", "fish", "rainbow", "heel", "barge")
# A match is a minute (and a golden goal): no more than this many of each are believed.
MAX_SUPERS = 4
MAX_FEAT = 6

TASK_TIERS = (3, 10, 25)
LEAGUE_SIZE = 7


def progress_of(user: User) -> dict:
    """A copy to change and put back (`save`): a JSON column sees only a new value."""
    p = user.fergie_progress if isinstance(user.fergie_progress, dict) else {}
    return {
        "goals": dict(p.get("goals") or {}),
        "feats": dict(p.get("feats") or {}),
        "claimed": dict(p.get("claimed") or {}),
        "league": dict(p.get("league") or {}),
        "trial_day": p.get("trial_day"),
        "skins": list(p.get("skins") or []),
    }


def save(user: User, p: dict) -> None:
    user.fergie_progress = p


def week_key(day: Optional[date] = None) -> str:
    y, w, _ = (day or local_today()).isocalendar()
    return f"{y}-W{w:02d}"


def record_feats(p: dict, supers: dict, feats: dict) -> None:
    """Adds one match's super goals (by engine breed code or player code) and feats, capped."""
    left = MAX_SUPERS
    for key, n in sorted((supers or {}).items()):
        code = BREEDS[int(key)] if str(key).isdigit() and int(key) < len(BREEDS) else str(key)
        if code not in SUPER_NAMES:
            continue
        n = max(0, min(int(n or 0), left))
        left -= n
        if n:
            p["goals"][code] = int(p["goals"].get(code, 0)) + n
    for f in FEATS:
        n = max(0, min(int((feats or {}).get(f, 0) or 0), MAX_FEAT))
        if n:
            p["feats"][f] = int(p["feats"].get(f, 0)) + n


def tasks(p: dict, task_coins: int) -> list[dict]:
    """A task a player: the next tier to reach (or the last one, done)."""
    out = []
    for code in BREEDS:
        goals = int(p["goals"].get(code, 0))
        claimed = int(p["claimed"].get(code, 0))
        tier = min(claimed, len(TASK_TIERS) - 1)
        target = TASK_TIERS[tier]
        out.append({
            "breed": code, "super": SUPER_NAMES[code], "goals": goals, "target": target,
            "tier": claimed + 1 if claimed < len(TASK_TIERS) else len(TASK_TIERS),
            "tiers": len(TASK_TIERS), "done": claimed >= len(TASK_TIERS),
            "claimable": claimed < len(TASK_TIERS) and goals >= target,
            "reward": task_coins * (claimed + 1) if claimed < len(TASK_TIERS) else 0,
        })
    return out


def claim_task(p: dict, code: str, task_coins: int) -> int:
    """The next tier of `code`'s task, if reached: its coins (0: nothing to claim)."""
    if code not in SUPER_NAMES:
        return -1
    claimed = int(p["claimed"].get(code, 0))
    if claimed >= len(TASK_TIERS) or int(p["goals"].get(code, 0)) < TASK_TIERS[claimed]:
        return 0
    p["claimed"][code] = claimed + 1
    return task_coins * (claimed + 1)


def league_view(p: dict) -> dict:
    lg = p["league"]
    return {
        "stage": int(lg.get("stage", 0)), "size": LEAGUE_SIZE, "cups": int(lg.get("cups", 0)),
        "cup_paid_this_week": lg.get("cup_week") == week_key(),
    }


def league_result(p: dict, won: bool, cup_coins: int) -> tuple[bool, int]:
    """A league match played out: (the cup won now, its coins)."""
    lg = p["league"]
    stage = int(lg.get("stage", 0))
    if not won:
        return False, 0
    stage += 1
    if stage < LEAGUE_SIZE:
        lg["stage"] = stage
        return False, 0
    lg["stage"] = 0
    lg["cups"] = int(lg.get("cups", 0)) + 1
    if lg.get("cup_week") == week_key():
        return True, 0
    lg["cup_week"] = week_key()
    return True, cup_coins


def trial_breed(p: dict, owned: list[str], on_sale: dict[str, int], enabled: bool) -> tuple[Optional[str], bool]:
    """Today's free paid player (not owned, on sale) and whether today's trial is still unused."""
    if not enabled:
        return None, False
    pool = [code for code in on_sale if code not in owned]
    if not pool:
        return None, False
    today = local_today()
    return pool[today.toordinal() % len(pool)], p.get("trial_day") != today.isoformat()


def use_trial(p: dict) -> None:
    p["trial_day"] = local_today().isoformat()
