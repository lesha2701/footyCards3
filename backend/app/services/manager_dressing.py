"""«Раздевалка» of a «Менеджер» club: the captain, the players' mood and
the fans' favourite.

- The captain (`office["captain"]` = a squad entry key) is chosen by the
  president from the squad at any time. When he is in the XI of a league
  match every line gets +`dress_captain_pct` %, and he calms the dressing
  room: the unrest is cut by `dress_captain_calm_pct` %.
- Mood: a footballer of the squad (a contract, a catalog footballer, an
  alumnus or a scout's find — not the owner's own people) who is left out
  of the matchday squad (XI + bench) for `dress_bench_rounds` league rounds
  in a row is unhappy and asks for a transfer (one notification). Every
  unhappy one costs the team `dress_unrest_pct` % on every line (at most
  `dress_unrest_max_pct`). The streaks live in the league state
  (`state["mood"][club][key]`), so a new season starts calm.
- The fans' favourite: at a season start the squad's top scorer for the
  club (≥ `dress_fav_goals` goals) becomes the favourite
  (`office["favourite"]`). If last season's favourite is gone (sold,
  released — not retired) the fans boycott the first `dress_boycott_rounds`
  home matches of the new season: tickets bring `dress_boycott_pct` % less.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerContract, ManagerLeague, ManagerNpc
from app.models.manager_filial import ManagerAlumnus
from app.models.user import User
from app.services import manager_finance as finance, manager_staff as staff
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
LINES = ("GK", "DEF", "MID", "FWD")
# Who has a mood (and may be the favourite): footballers the club can lose.
MOODY = ("live", "npc", "alum")
# Who may wear the armband: anybody who plays but the academy kids.
CAPTAINS = ("own", "academy", "prospect", "graduate", "live", "npc", "alum")


def _cfg(config) -> dict:
    return finance.cfg(config)


def captain_key(club: ManagerClub) -> Optional[str]:
    return staff.office(club).get("captain")


def unhappy_keys(streaks: dict, config) -> list[str]:
    need = max(1, int(_cfg(config)["dress_bench_rounds"]))
    return sorted(k for k, n in (streaks or {}).items() if int(n) >= need)


def unrest_pct(unhappy: int, captain_plays: bool, config) -> float:
    c = _cfg(config)
    pct = min(float(c["dress_unrest_max_pct"]), unhappy * float(c["dress_unrest_pct"]))
    if captain_plays:
        pct = pct * (100 - float(c["dress_captain_calm_pct"])) / 100
    return round(pct, 2)


def match_mods(mods: dict, plan: dict) -> dict:
    """The captain on the pitch and the unrest of the squad, on every line."""
    pct = float(plan.get("dress_pct") or 0)
    if not pct:
        return mods
    return {line: mods.get(line, 0) + pct for line in LINES}


async def before_round(db: AsyncSession, club: ManagerClub, state: dict, roster: list[dict], xi: list[dict],
                       bench: list[dict], config) -> float:
    """The round's lineup is picked: the % for this match (from the moods so
    far), then the streaks move on — the one left out of the matchday squad
    sulks one round more, the one in it is fine again."""
    if not _cfg(config)["dress_enabled"]:
        return 0.0
    moods = state.setdefault("mood", {}).setdefault(str(club.id), {})
    in_squad = {p.get("key") for p in (*xi, *bench)}
    xi_keys = {p.get("key") for p in xi}
    cap = captain_key(club)
    captain_plays = bool(cap) and cap in {p.get("key") for p in xi}
    present = {e.get("key") for e in roster if e.get("kind") in MOODY}
    unhappy = [k for k in unhappy_keys(moods, config) if k in present]
    pct = (float(_cfg(config)["dress_captain_pct"]) if captain_plays else 0.0) - unrest_pct(len(unhappy), captain_plays, config)
    need = max(1, int(_cfg(config)["dress_bench_rounds"]))
    for e in roster:
        key = e.get("key")
        if e.get("kind") not in MOODY or not key:
            continue
        # «Переговоры»: a player promised a place in the XI (role 2) sulks the
        # first round he doesn't start; the others when left out of the squad.
        promised = int(e.get("role") or 0) >= 2
        if key in (xi_keys if promised else in_squad):
            moods[key] = 0
            continue
        moods[key] = max(need - 1, int(moods.get(key, 0))) + 1 if promised else int(moods.get(key, 0)) + 1
        if moods[key] == need:
            await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: игрок недоволен 😤",
                         f"{e.get('name') or 'Игрок'} {need} тура не попадает в заявку и просит трансфер. "
                         "Недовольные портят атмосферу в раздевалке — продай его в межсезонье или дай играть.",
                         related_object_type=RELATED, related_object_id=club.id)
    return round(pct, 2)


async def _goals_of(db: AsyncSession, entry: dict) -> int:
    kind, ref = entry.get("kind"), entry.get("ref")
    model = {"live": ManagerContract, "npc": ManagerNpc, "alum": ManagerAlumnus}.get(kind or "")
    if model is None or ref is None:
        return 0
    row = await db.get(model, ref)
    return int(getattr(row, "goals", 0) or 0) if row is not None else 0


async def _retired(db: AsyncSession, key: str) -> bool:
    kind, _, ref = key.partition(":")
    if kind != "alum" or not ref.isdigit():
        return False
    al = await db.get(ManagerAlumnus, int(ref))
    return al is not None and al.status == "retired"


async def season_start(db: AsyncSession, club: ManagerClub, entries: list[dict], key: str, config) -> dict:
    """The season's favourite and, if the last one was sold off, the fans' boycott."""
    from app.services import manager_museum as museum

    c = _cfg(config)
    legend = await museum.season_start(db, club, config)  # «Музей клуба»: the legends' tickets
    if not c["dress_enabled"]:
        return {"legend_pct": legend}
    office = staff.office(club)
    present = {e.get("key") for e in entries}
    boycott = 0
    old = office.get("favourite") or None
    if old and old.get("key") not in present and not await _retired(db, old["key"]):
        boycott = int(c["dress_boycott_rounds"])
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: болельщики бойкотируют 📢",
                     f"Фанаты не простили уход любимца — {old.get('name')}. Первые {boycott} домашних матча трибуны "
                     f"полупустые: билеты принесут на {int(c['dress_boycott_pct'])}% меньше.",
                     related_object_type=RELATED, related_object_id=club.id)
    best, best_goals = None, 0
    for e in entries:
        if e.get("kind") not in MOODY:
            continue
        goals = await _goals_of(db, e)
        if goals > best_goals or (goals == best_goals and best is not None and e.get("key", "") < best.get("key", "")):
            best, best_goals = e, goals
    fav = ({"key": best["key"], "name": best.get("name"), "goals": best_goals, "since": key}
           if best is not None and best_goals >= int(c["dress_fav_goals"]) else None)
    office["favourite"] = fav
    staff.save(club, office)
    return {"boycott": boycott, "favourite": fav, "legend_pct": legend}


def ticket_pct(team: dict, config) -> int:
    """A home match: the legends' bonus and the boycott's cut of the tickets (one boycott match spent)."""
    d = team.get("dressing") or {}
    pct = 100 + int(d.get("legend_pct", 0))
    if int(d.get("boycott", 0)) <= 0:
        return pct
    d["boycott"] = int(d["boycott"]) - 1
    team["dressing"] = d
    return pct * (100 - int(_cfg(config)["dress_boycott_pct"])) // 100


# --- the view and the captain --------------------------------------------------------------------

async def _running(db: AsyncSession, club: ManagerClub) -> Optional[ManagerLeague]:
    if not club.league_id:
        return None
    league = await db.get(ManagerLeague, club.league_id)
    return league if league is not None and league.status == "active" else None


async def view(db: AsyncSession, user: User) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    c = _cfg(config)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    squad = await ms.squad_view(db, club, config)
    league = await _running(db, club)
    lstate = (league.state or {}) if league else {}
    moods = (lstate.get("mood") or {}).get(str(club.id)) or {}
    team = next((t for t in lstate.get("teams") or [] if t.get("club_id") == club.id), None)
    need = max(1, int(c["dress_bench_rounds"]))
    cap = captain_key(club)
    players = []
    for p in (*squad["xi"], *squad["bench"]):
        if p.get("kind") not in CAPTAINS:
            continue
        streak = int(moods.get(p.get("key"), 0)) if p.get("kind") in MOODY else 0
        players.append({
            "key": p["key"], "kind": p["kind"], "name": p.get("name"), "position": p.get("position"), "rating": p.get("rating"),
            "starter": p in squad["xi"], "moody": p.get("kind") in MOODY, "bench_streak": streak,
            "mood": "unhappy" if streak >= need else "doubt" if streak >= max(1, need - 1) and streak > 0 else "ok",
        })
    present = {p["key"] for p in players}
    unhappy = [p for p in players if p["mood"] == "unhappy"]
    captain = next((p for p in players if p["key"] == cap), None)
    office = staff.office(club)
    fav = office.get("favourite")
    return {
        "enabled": bool(c["dress_enabled"]),
        "captain": {"key": captain["key"], "name": captain["name"], "starter": captain["starter"]} if captain else None,
        "players": players,
        "unhappy": len(unhappy),
        "unrest_pct": unrest_pct(len(unhappy), bool(captain and captain["starter"]), config),
        "captain_pct": float(c["dress_captain_pct"]),
        "rules": {"bench_rounds": need, "unrest_pct": float(c["dress_unrest_pct"]), "unrest_max_pct": float(c["dress_unrest_max_pct"]),
                  "captain_calm_pct": float(c["dress_captain_calm_pct"]), "fav_goals": int(c["dress_fav_goals"]),
                  "boycott_rounds": int(c["dress_boycott_rounds"]), "boycott_pct": int(c["dress_boycott_pct"])},
        "favourite": {**fav, "here": fav.get("key") in present} if fav else None,
        "boycott_left": int(((team or {}).get("dressing") or {}).get("boycott", 0)),
        "season_running": league is not None,
    }


async def set_captain(db: AsyncSession, user: User, key: Optional[str]) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not _cfg(config)["dress_enabled"]:
        raise ConflictError("Раздевалка пока закрыта")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    office = staff.office(club)
    if key is None:
        office.pop("captain", None)
    else:
        squad = await ms.squad_view(db, club, config)
        if not any(p.get("key") == key and p.get("kind") in CAPTAINS for p in (*squad["xi"], *squad["bench"])):
            raise NotFoundError("Такого игрока в составе нет")
        office["captain"] = key
    staff.save(club, office)
    await db.commit()
    return await view(db, user)
