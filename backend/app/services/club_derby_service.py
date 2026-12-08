"""«Клубные матчи»: twice a week a club plays another club, everyone
watching at once (docs/club-derby.md). Two kinds, each on its own weekday
and hour (GameConfig.club_derby over DEFAULTS):

- «Матч Академии» (`academy`): until kickoff each member fields their own
  player — an «Академия» path card, a diamond or their «Воспитанник» (the
  rating is taken at that moment). Kickoff fixes the duels: each side's
  entries by rating, best against best, at most `academy_slots`; a missing
  player is a weak bot. Episode i is the duel of pair i; while it runs the
  player's owner taps for him.
- «Матч сборных» (`team`): no entries — at kickoff the club's XI is its
  members' «Мои игроки», best `team_slots` by rating, gaps filled by weak
  bots. The match is `team_moments` moments; in each one every member of
  the club online taps for the whole team.

Common to both:

- **Pairing**: until `pair_hours` before kickoff a club (with at least
  `min_members` members) gets a placeholder match on its first read — the
  rival not known yet. The first touch after that moment (a read or the bot
  sweep) pairs every eligible club by `Club.derby_rating`, merging the
  placeholders (entries move along); the odd one and any later club play a
  city NPC team. The `club_derby_weeks` primary key (week, kind) makes a
  concurrent second pairing roll back.
- **Taps**: the server keeps at most `tap_cap` per user and episode and
  turns them into at most +`tap_bonus_pct` % strength — being there helps,
  it never decides. In the team match the club's taps add up and reach the
  full bonus at `team_full_tappers` × `tap_cap`.
- **Resolution** is lazy (reads, taps, bot sweep) under the match row lock:
  every episode whose window has ended is rolled with a seeded RNG from the
  two strengths and stored; after the last the match settles once — the Elo,
  a reward grant for the players of each side (academy: the entrants; team:
  the members whose «Мой игрок» played or who tapped), notifications.
"""
import hashlib
import math
import random
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import app_timezone, local_today
from app.models.card import UserCard
from app.models.club import Club, ClubMember
from app.models.club_derby import KINDS, ClubDerby, ClubDerbyEntry, ClubDerbyTap, ClubDerbyWeek
from app.models.enums import NotificationType, Position, Rarity
from app.models.my_player import MyPlayer
from app.models.player import Player
from app.models.user import User
from app.services.club_league_service import week_start_for
from app.services.club_reward_service import create_grant
from app.services.game_config_service import get_config
from app.services.notification_service import notify
from app.services.reward_bundle_service import Bundle

DEFAULTS: dict = {
    "enabled": True,
    "min_members": 2,
    "pair_hours": 24,
    "remind_minutes": 30,
    "elo_k": 32,
    "strength_k": 6,
    "tap_cap": 60,
    "tap_bonus_pct": 15,
    # «Матч Академии»
    "academy_enabled": True,
    "academy_weekday": 2,
    "academy_hour": 20,
    "academy_slots": 11,
    "academy_episode_seconds": 20,
    "academy_bot_rating": 62,
    "academy_goal_chance_pct": 70,
    "academy_win_coins": 1500,
    "academy_win_pack_id": 0,
    "academy_draw_coins": 700,
    "academy_lose_coins": 300,
    # «Воспитанник» in his duel: XP for playing, for winning it and for the
    # owner's support taps (full at `tap_cap`).
    "academy_prospect_xp": 30,
    "academy_prospect_win_xp": 30,
    "academy_prospect_tap_xp": 40,
    # «Матч сборных»
    "team_enabled": True,
    "team_weekday": 6,
    "team_hour": 20,
    "team_slots": 11,
    "team_moments": 10,
    "team_moment_seconds": 25,
    "team_bot_rating": 55,
    "team_goal_chance_pct": 45,
    "team_full_tappers": 5,
    "team_win_coins": 2000,
    "team_win_pack_id": 0,
    "team_draw_coins": 900,
    "team_lose_coins": 400,
}

TITLES = {"academy": "Матч Академии", "team": "Матч сборных"}
SOURCES = {"academy": "derby_acad", "team": "derby_team"}
NPC_TEAMS = ("Портовые Волки", "Северный Завод", "Старый Город", "Речные Ястребы", "Горный Квартал", "Сити Энерджи")
NPC_PLAYERS = ("Гром", "Сокол", "Буря", "Ветров", "Лис", "Орлов", "Шторм", "Волков", "Барс", "Кедров", "Туманов", "Рысь")
# Who scores in the team match: forwards most, the keeper never.
SCORER_WEIGHT = {"FWD": 5, "MID": 3, "DEF": 1, "GK": 0}
BOT_SCORER_SHARE = 0.25


def cfg(config) -> dict:
    stored = getattr(config, "club_derby", None) or {}
    return {**DEFAULTS, **{k: v for k, v in stored.items() if k in DEFAULTS}}


def validate(raw: dict) -> dict:
    """Admin input: known keys only, non-negative numbers, sane ranges."""
    out: dict = {}
    for key, value in (raw or {}).items():
        if key not in DEFAULTS:
            raise ValueError(f"неизвестный параметр «{key}»")
        if isinstance(DEFAULTS[key], bool):
            out[key] = bool(value)
        elif isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
            raise ValueError(f"{key}: нужно неотрицательное число")
        else:
            out[key] = int(value)
    for kind in KINDS:
        if out.get(f"{kind}_weekday", 0) > 6:
            raise ValueError(f"{kind}_weekday: 0 (пн) … 6 (вс)")
        if out.get(f"{kind}_hour", 0) > 23:
            raise ValueError(f"{kind}_hour: 0 … 23")
    if "academy_slots" in out and not 1 <= out["academy_slots"] <= 20:
        raise ValueError("academy_slots: от 1 до 20")
    if "team_slots" in out and not 1 <= out["team_slots"] <= 11:
        raise ValueError("team_slots: от 1 до 11")
    if "team_moments" in out and not 1 <= out["team_moments"] <= 30:
        raise ValueError("team_moments: от 1 до 30")
    for key in ("strength_k", "tap_cap", "team_full_tappers", "academy_episode_seconds", "team_moment_seconds"):
        if key in out and out[key] < 1:
            raise ValueError(f"{key}: не меньше 1")
    for key in ("academy_goal_chance_pct", "team_goal_chance_pct"):
        if out.get(key, 0) > 100:
            raise ValueError(f"{key}: от 0 до 100")
    return out


def _check_kind(kind: str) -> str:
    if kind not in KINDS:
        raise NotFoundError("Такого клубного матча нет")
    return kind


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _on(c: dict, kind: str) -> bool:
    return bool(c["enabled"] and c[f"{kind}_enabled"])


def kickoff_for(week: date, kind: str, c: dict) -> datetime:
    day = week + timedelta(days=int(c[f"{kind}_weekday"]))
    return datetime.combine(day, time(hour=int(c[f"{kind}_hour"])), tzinfo=app_timezone()).astimezone(timezone.utc)


def pair_at(week: date, kind: str, c: dict) -> datetime:
    return kickoff_for(week, kind, c) - timedelta(hours=int(c["pair_hours"]))


def episode_seconds(kind: str, c: dict) -> int:
    return int(c["academy_episode_seconds"] if kind == "academy" else c["team_moment_seconds"])


def _seed(*parts) -> int:
    # 28 bits: the seed is stored in an INTEGER column.
    return int(hashlib.sha256(":".join(map(str, parts)).encode()).hexdigest()[:7], 16)


def _npc_name(seed: int) -> str:
    return NPC_TEAMS[seed % len(NPC_TEAMS)]


async def _member_counts(db: AsyncSession) -> dict[int, int]:
    return dict((await db.execute(select(ClubMember.club_id, func.count()).group_by(ClubMember.club_id))).all())


async def _eligible_clubs(db: AsyncSession, c: dict) -> list[Club]:
    counts = await _member_counts(db)
    clubs = (await db.execute(select(Club).where(Club.is_disbanded.is_(False)))).scalars()
    return [cl for cl in clubs if counts.get(cl.id, 0) >= c["min_members"]]


def _new_derby(club: Club, kind: str, week: date, kickoff: datetime, npc: bool) -> ClubDerby:
    """A match of one club: against a named NPC team, or a placeholder
    (npc_name None) waiting for the pairing."""
    seed = _seed(kind, club.id, week.isoformat())
    return ClubDerby(kind=kind, week_start=week, club_a_id=club.id, club_b_id=None,
                     npc_name=_npc_name(seed) if npc else None, kickoff_at=kickoff, seed=seed)


async def ensure_week(db: AsyncSession, kind: str, c: dict, now: Optional[datetime] = None) -> None:
    """Pairs this week's matches of a kind once, between pair_at and kickoff.
    Commits when it paired."""
    now = now or _now()
    week = week_start_for(now)
    kickoff = kickoff_for(week, kind, c)
    if (not _on(c, kind) or now < pair_at(week, kind, c) or now >= kickoff
            or await db.get(ClubDerbyWeek, (week, kind)) is not None):
        return
    try:
        async with db.begin_nested():
            db.add(ClubDerbyWeek(week_start=week, kind=kind))
            await db.flush()
    except IntegrityError:
        return
    existing = {d.club_a_id: d for d in (await db.execute(
        select(ClubDerby).where(ClubDerby.week_start == week, ClubDerby.kind == kind).with_for_update()
    )).scalars()}
    clubs = sorted(await _eligible_clubs(db, c), key=lambda cl: (-cl.derby_rating, cl.id))
    eligible = {cl.id for cl in clubs}
    # A placeholder of a club that is no longer eligible still plays — an NPC.
    for cid, derby in existing.items():
        if derby.club_b_id is None and derby.npc_name is None and cid not in eligible:
            derby.npc_name = _npc_name(derby.seed)
            db.add(derby)
    while len(clubs) >= 2:
        a, b = clubs.pop(0), clubs.pop(0)
        da, db_ = existing.get(a.id), existing.get(b.id)
        if da is None:
            da = _new_derby(a, kind, week, kickoff, npc=False)
            db.add(da)
            await db.flush()
        if db_ is not None:
            await db.execute(update(ClubDerbyEntry).where(ClubDerbyEntry.derby_id == db_.id).values(derby_id=da.id))
            await db.delete(db_)
            await db.flush()
        da.club_b_id, da.npc_name = b.id, None
        da.seed = _seed(kind, a.id, b.id, week.isoformat())
        db.add(da)
        await db.flush()
    for left in clubs:
        derby = existing.get(left.id)
        if derby is None:
            db.add(_new_derby(left, kind, week, kickoff, npc=True))
        elif derby.club_b_id is None and derby.npc_name is None:
            derby.npc_name = _npc_name(derby.seed)
            db.add(derby)
    await db.commit()


async def derby_of(db: AsyncSession, club_id: int, kind: str, week: date) -> Optional[ClubDerby]:
    return (await db.execute(select(ClubDerby).where(
        ClubDerby.week_start == week, ClubDerby.kind == kind,
        (ClubDerby.club_a_id == club_id) | (ClubDerby.club_b_id == club_id),
    ))).scalars().first()


async def ensure_club_derby(db: AsyncSession, club: Club, kind: str, c: dict,
                            now: Optional[datetime] = None) -> Optional[ClubDerby]:
    """This week's match of the club; a latecomer gets an NPC one before kickoff."""
    now = now or _now()
    await ensure_week(db, kind, c, now)
    week = week_start_for(now)
    derby = await derby_of(db, club.id, kind, week)
    if derby is not None or not _on(c, kind):
        return derby
    members = (await db.execute(select(func.count()).select_from(ClubMember).where(ClubMember.club_id == club.id))).scalar_one()
    if now >= kickoff_for(week, kind, c) or members < c["min_members"]:
        return None
    paired = await db.get(ClubDerbyWeek, (week, kind)) is not None
    try:
        async with db.begin_nested():
            db.add(_new_derby(club, kind, week, kickoff_for(week, kind, c), npc=paired))
            await db.flush()
    except IntegrityError:
        pass
    await db.commit()
    return await derby_of(db, club.id, kind, week)


async def _membership(db: AsyncSession, user_id: int) -> Club:
    return (await _member_row(db, user_id))[1]


async def _member_row(db: AsyncSession, user_id: int) -> tuple[ClubMember, Club]:
    row = (await db.execute(
        select(ClubMember, Club).join(Club, Club.id == ClubMember.club_id)
        .where(ClubMember.user_id == user_id, Club.is_disbanded.is_(False))
    )).first()
    if row is None:
        raise NotFoundError("Ты не в клубе")
    return row[0], row[1]


async def _rewards(db: AsyncSession, membership: ClubMember) -> list[dict]:
    """The member's unclaimed rewards of both matches (claimed through
    /clubs/me/rewards/{id}/claim like every club reward)."""
    from app.services.club_reward_service import unclaimed

    return [r.model_dump(mode="json") for r in await unclaimed(db, membership) if r.source in SOURCES.values()]


# --- «Матч Академии»: entries -------------------------------------------------------------------------

async def candidates(db: AsyncSession, user: User) -> list[dict]:
    """The user's possible players for «Матч Академии»: their «Воспитанник»
    first, then path cards and diamonds (best first)."""
    from app.services import prospect_service
    from app.services.path_service import is_path_player
    from app.services.player_stats_service import card_rating_bonus

    out = []
    rows = (await db.execute(
        select(UserCard, Player).join(Player, Player.id == UserCard.player_id).where(
            UserCard.owner_id == user.id,
            (Player.rarity == Rarity.diamond) | Player.path_talent_code.is_not(None),
        )
    )).all()
    for card, player in rows:
        out.append({
            "kind": "card", "id": card.id, "name": player.display_name, "position": player.position.value,
            "rating": player.rating + card_rating_bonus(card), "image": player.image_path,
            "label": "Академия" if is_path_player(player) else "Бриллиант",
        })
    out.sort(key=lambda x: -x["rating"])
    out = out[:30]
    pc = prospect_service.cfg(await get_config(db))
    today = local_today()
    for status in (prospect_service.GROWING, prospect_service.GRADUATE):
        prospect = (await prospect_service.prospects_of(db, [user.id], status=status)).get(user.id)
        if prospect is not None:
            out.insert(0, {
                "kind": "prospect", "id": prospect.id, "name": prospect.name, "position": prospect.position.value,
                "rating": prospect_service.club_rating(prospect, pc, today), "image": None, "label": "Воспитанник",
            })
            break
    return out


async def set_entry(db: AsyncSession, user: User, kind: str, ref_id: int) -> dict:
    c = cfg(await get_config(db))
    club = await _membership(db, user.id)
    derby = await ensure_club_derby(db, club, "academy", c)
    if derby is None:
        raise ConflictError("На этой неделе у клуба нет матча Академии")
    if _now() >= _aware(derby.kickoff_at):
        raise ConflictError("Матч уже начался — заявка закрыта")
    pick = next((x for x in await candidates(db, user) if x["kind"] == kind and x["id"] == ref_id), None)
    if pick is None:
        raise NotFoundError("Этого игрока нельзя заявить: нужна карта Академии, бриллиант или твой воспитанник")
    entry = (await db.execute(select(ClubDerbyEntry).where(
        ClubDerbyEntry.derby_id == derby.id, ClubDerbyEntry.user_id == user.id,
    ))).scalar_one_or_none()
    player = {k: pick[k] for k in ("name", "position", "image", "label")}
    if entry is None:
        try:
            async with db.begin_nested():
                db.add(ClubDerbyEntry(derby_id=derby.id, club_id=club.id, user_id=user.id, kind=kind,
                                      ref_id=ref_id, rating=pick["rating"], player=player))
                await db.flush()
        except IntegrityError:
            raise ConflictError("Заявка уже отправлена — обнови экран")
    else:
        entry.kind, entry.ref_id, entry.rating, entry.player = kind, ref_id, pick["rating"], player
        db.add(entry)
    await db.commit()
    return await get_derby(db, user, "academy")


# --- «Матч сборных»: the XI of «Мои игроки» -----------------------------------------------------------

async def team_xi(db: AsyncSession, club_id: int, c: dict) -> list[dict]:
    """The club's XI for «Матч сборных» right now: its members' «Мои
    игроки», best `team_slots` by rating."""
    from app.services import my_player_service

    config = await get_config(db)
    if not config.my_player_enabled:
        return []
    rows = (await db.execute(
        select(MyPlayer, User).join(ClubMember, ClubMember.user_id == MyPlayer.user_id)
        .join(User, User.id == MyPlayer.user_id).where(ClubMember.club_id == club_id)
    )).all()
    xi = []
    for mp, owner in rows:
        out = my_player_service.player_out(mp, config)
        xi.append({
            "user_id": owner.id, "owner": owner.full_display_name(), "name": mp.name, "number": mp.number,
            "position": mp.position.value, "rating": out["rating"], "appearance": out["appearance"],
            "accessory": out["accessory"], "background": out["background"], "label": "Мой игрок",
        })
    xi.sort(key=lambda s: (-s["rating"], s["user_id"]))
    return xi[:max(1, int(c["team_slots"]))]


def _bot(name: str, rating: int, position: Optional[str] = None) -> dict:
    return {"user_id": None, "name": name, "rating": rating, "position": position, "image": None, "label": "Запасной"}


def team_strength(xi: list[dict]) -> float:
    return sum(s["rating"] for s in xi) / len(xi) if xi else 0.0


# --- resolution ---------------------------------------------------------------------------------------

async def _fix_academy(db: AsyncSession, derby: ClubDerby, c: dict) -> None:
    entries = list((await db.execute(select(ClubDerbyEntry).where(ClubDerbyEntry.derby_id == derby.id))).scalars())
    users = {u.id: u for u in (await db.execute(
        select(User).where(User.id.in_([e.user_id for e in entries] or [0]))
    )).scalars()}

    def slot(e: ClubDerbyEntry) -> dict:
        owner = users.get(e.user_id)
        return {"user_id": e.user_id, "owner": owner.full_display_name() if owner else "", "rating": e.rating,
                "entry": e.kind, **e.player}

    slots = max(1, int(c["academy_slots"]))
    side_a = sorted((slot(e) for e in entries if e.club_id == derby.club_a_id), key=lambda s: -s["rating"])[:slots]
    rnd = random.Random(derby.seed)
    # A bot is never far stronger than whom it meets: a six-year-old
    # «Воспитанник» gets a duel his owner's taps can still win.
    if derby.club_b_id is None:
        side_b = [_bot(rnd.choice(NPC_PLAYERS), min(c["academy_bot_rating"] + rnd.randint(-3, 5), s["rating"] + rnd.randint(-3, 3)))
                  for s in side_a]
    else:
        side_b = sorted((slot(e) for e in entries if e.club_id == derby.club_b_id), key=lambda s: -s["rating"])[:slots]
    n = max(len(side_a), len(side_b))
    weak = max(40, c["academy_bot_rating"] - 4)

    def filler(rival: dict) -> dict:
        return _bot("Запасной", max(1, min(weak, rival["rating"] - 3)))

    side_a += [filler(r) for r in side_b[len(side_a):n]]
    side_b += [filler(r) for r in side_a[len(side_b):n]]
    derby.pairs = [{"a": a, "b": b} for a, b in zip(side_a, side_b)]
    if n == 0:
        derby.status = "cancelled"
        derby.finished_at = _now()


async def _fix_team(db: AsyncSession, derby: ClubDerby, c: dict) -> None:
    slots = max(1, int(c["team_slots"]))
    rnd = random.Random(derby.seed)
    weak = max(35, c["team_bot_rating"] - 5)
    positions = ["GK", "CB", "CB", "LB", "RB", "CM", "CM", "CAM", "LW", "RW", "ST"]

    def fill(xi: list[dict]) -> list[dict]:
        return xi + [_bot("Запасной", weak, positions[i % len(positions)]) for i in range(len(xi), slots)]

    side_a = await team_xi(db, derby.club_a_id, c)
    if derby.club_b_id is None:
        side_b = [_bot(rnd.choice(NPC_PLAYERS), c["team_bot_rating"] + rnd.randint(-3, 4), positions[i % len(positions)])
                  for i in range(slots)] if side_a else []
    else:
        side_b = await team_xi(db, derby.club_b_id, c)
    if not side_a and not side_b:
        derby.pairs = {"a": [], "b": []}
        derby.status = "cancelled"
        derby.finished_at = _now()
        return
    derby.pairs = {"a": fill(side_a), "b": fill(side_b)}


def episode_count(derby: ClubDerby, c: dict) -> int:
    if derby.pairs is None:
        return 0
    return len(derby.pairs) if derby.kind == "academy" else int(c["team_moments"])


def episode_window(derby: ClubDerby, i: int, c: dict) -> tuple[datetime, datetime]:
    seconds = episode_seconds(derby.kind, c)
    start = _aware(derby.kickoff_at) + timedelta(seconds=i * seconds)
    return start, start + timedelta(seconds=seconds)


def tap_bonus_pct(taps: int, c: dict, tappers: int = 1) -> float:
    """+% strength for `taps` support taps; the full bonus needs `tappers` × tap_cap."""
    full = max(1, int(c["tap_cap"]) * max(1, tappers))
    return min(taps, full) / full * c["tap_bonus_pct"]


def _p_a(sa: float, sb: float, c: dict) -> float:
    return 1 / (1 + math.exp(-(sa - sb) / max(0.1, c["strength_k"])))


def roll_episode(seed: int, i: int, rating_a: int, rating_b: int, taps_a: int, taps_b: int, c: dict) -> dict:
    """One duel of «Матч Академии»."""
    sa = rating_a * (1 + tap_bonus_pct(taps_a, c) / 100)
    sb = rating_b * (1 + tap_bonus_pct(taps_b, c) / 100)
    p_a = _p_a(sa, sb, c)
    rnd = random.Random(_seed(seed, i))
    winner = "a" if rnd.random() < p_a else "b"
    goal = rnd.random() * 100 < c["academy_goal_chance_pct"]
    return {"i": i, "winner": winner, "goal": goal, "taps_a": taps_a, "taps_b": taps_b,
            "p_a": round(p_a, 3), "bonus_a": round(tap_bonus_pct(taps_a, c), 1), "bonus_b": round(tap_bonus_pct(taps_b, c), 1)}


def _scorer(rnd: random.Random, xi: list[dict]) -> Optional[dict]:
    from app.services.my_player_service import category_of

    weights = []
    for s in xi:
        try:
            w = SCORER_WEIGHT[category_of(Position(s["position"]))] if s.get("position") else 1
        except (ValueError, StopIteration):
            w = 1
        # A filler («Запасной») scores far less often than a member's player.
        weights.append(w if s.get("user_id") else w * BOT_SCORER_SHARE)
    if not xi or sum(weights) == 0:
        return None
    pick = rnd.choices(xi, weights=weights)[0]
    return {"name": pick["name"], "owner": pick.get("owner"), "user_id": pick.get("user_id")}


def roll_moment(seed: int, i: int, xi_a: list[dict], xi_b: list[dict], taps_a: int, taps_b: int, c: dict) -> dict:
    """One moment of «Матч сборных»: who gets the chance, whether it is a
    goal and who scores. A club's taps add up."""
    full = int(c["team_full_tappers"])
    bonus_a, bonus_b = tap_bonus_pct(taps_a, c, full), tap_bonus_pct(taps_b, c, full)
    sa = team_strength(xi_a) * (1 + bonus_a / 100)
    sb = team_strength(xi_b) * (1 + bonus_b / 100)
    p_a = _p_a(sa, sb, c)
    rnd = random.Random(_seed(seed, "moment", i))
    winner = "a" if rnd.random() < p_a else "b"
    goal = rnd.random() * 100 < c["team_goal_chance_pct"]
    scorer = _scorer(rnd, xi_a if winner == "a" else xi_b) if goal else None
    return {"i": i, "winner": winner, "goal": goal, "scorer": scorer, "taps_a": taps_a, "taps_b": taps_b,
            "p_a": round(p_a, 3), "bonus_a": round(bonus_a, 1), "bonus_b": round(bonus_b, 1)}


async def _tap_rows(db: AsyncSession, derby_id: int) -> list[ClubDerbyTap]:
    return list((await db.execute(select(ClubDerbyTap).where(ClubDerbyTap.derby_id == derby_id))).scalars())


async def resolve(db: AsyncSession, derby_id: int, c: dict, now: Optional[datetime] = None) -> ClubDerby:
    """Rolls every episode whose window ended and settles the finished
    match — under the match row lock. Commits when it changed something."""
    now = now or _now()
    derby = (await db.execute(
        select(ClubDerby).where(ClubDerby.id == derby_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()
    if derby.status != "scheduled" or now < _aware(derby.kickoff_at):
        return derby
    changed = False
    if derby.pairs is None:
        await (_fix_academy if derby.kind == "academy" else _fix_team)(db, derby, c)
        changed = True
    if derby.status == "scheduled":
        episodes = list(derby.episodes or [])
        rows = await _tap_rows(db, derby.id)
        for i in range(len(episodes), episode_count(derby, c)):
            if now < episode_window(derby, i, c)[1]:
                break
            if derby.kind == "academy":
                pair = derby.pairs[i]
                ua, ub = pair["a"].get("user_id"), pair["b"].get("user_id")
                mine = {(t.user_id, t.episode): t.taps for t in rows}
                ep = roll_episode(derby.seed, i, pair["a"]["rating"], pair["b"]["rating"],
                                  mine.get((ua, i), 0) if ua else 0, mine.get((ub, i), 0) if ub else 0, c)
            else:
                taps_a = sum(t.taps for t in rows if t.episode == i and t.club_id == derby.club_a_id)
                taps_b = sum(t.taps for t in rows if t.episode == i and derby.club_b_id and t.club_id == derby.club_b_id)
                ep = roll_moment(derby.seed, i, derby.pairs["a"], derby.pairs["b"], taps_a, taps_b, c)
            episodes.append(ep)
            if ep["goal"]:
                if ep["winner"] == "a":
                    derby.score_a += 1
                else:
                    derby.score_b += 1
            changed = True
        derby.episodes = episodes
        if len(episodes) >= episode_count(derby, c):
            await _settle(db, derby, c)
            changed = True
    if changed:
        db.add(derby)
        await db.commit()
    return derby


def _elo(ra: int, rb: int, score: float, k: int) -> int:
    expected = 1 / (1 + 10 ** ((rb - ra) / 400))
    return round(k * (score - expected))


async def _players_of(db: AsyncSession, derby: ClubDerby, club_id: int) -> list[int]:
    """Who is paid for the match on a club's side."""
    side = "a" if club_id == derby.club_a_id else "b"
    if derby.kind == "academy":
        ids = [p[side]["user_id"] for p in (derby.pairs or []) if p[side].get("user_id")]
    else:
        ids = [s["user_id"] for s in (derby.pairs or {}).get(side, []) if s.get("user_id")]
        ids += [t.user_id for t in await _tap_rows(db, derby.id) if t.club_id == club_id and t.taps > 0]
    return sorted(set(ids))


async def _settle(db: AsyncSession, derby: ClubDerby, c: dict) -> None:
    derby.status = "finished"
    derby.finished_at = _now()
    a = await db.get(Club, derby.club_a_id)
    b = await db.get(Club, derby.club_b_id) if derby.club_b_id else None
    result_a = 1.0 if derby.score_a > derby.score_b else 0.5 if derby.score_a == derby.score_b else 0.0
    rating_b = b.derby_rating if b else (a.derby_rating if a else 1000)
    if a is not None:
        delta = _elo(a.derby_rating, rating_b, result_a, c["elo_k"])
        a.derby_rating += delta
        db.add(a)
        if b is not None:
            b.derby_rating -= delta
            db.add(b)
    kind = derby.kind
    if kind == "academy":
        await _prospect_xp(db, derby, c)
    sides = [(a, derby.score_a, derby.score_b, b.name if b else derby.npc_name),
             (b, derby.score_b, derby.score_a, a.name if a else "")]
    for club, mine, theirs, rival in sides:
        if club is None:
            continue
        if mine > theirs:
            bundle, word = Bundle(coins=c[f"{kind}_win_coins"], pack_id=c[f"{kind}_win_pack_id"] or None), "Победа"
        elif mine == theirs:
            bundle, word = Bundle(coins=c[f"{kind}_draw_coins"]), "Ничья"
        else:
            bundle, word = Bundle(coins=c[f"{kind}_lose_coins"]), "Поражение"
        title = f"{TITLES[kind]}: {word} {mine}:{theirs} — {rival}"
        players = await _players_of(db, derby, club.id)
        if players:
            await create_grant(db, club.id, SOURCES[kind], title[:120], bundle, source_ref_id=derby.id,
                               eligible_user_ids=players, notify_members=False)
        for member_id in (await db.execute(select(ClubMember.user_id).where(ClubMember.club_id == club.id))).scalars():
            await notify(db, member_id, NotificationType.club_derby, f"⚔️ {TITLES[kind]}", title,
                         related_object_type="club_derby", related_object_id=derby.id)


def prospect_xp(c: dict, won: bool, taps: int) -> int:
    """A «Воспитанник»'s XP for one duel: playing, winning, and the owner's
    support taps — the more he tapped, the more he learns."""
    cap = max(1, int(c["tap_cap"]))
    return (int(c["academy_prospect_xp"]) + (int(c["academy_prospect_win_xp"]) if won else 0)
            + int(c["academy_prospect_tap_xp"]) * min(max(0, taps), cap) // cap)


def _is_prospect(slot: dict) -> bool:
    return bool(slot.get("user_id")) and (slot.get("entry") == "prospect" or slot.get("label") == "Воспитанник")


async def _prospect_xp(db: AsyncSession, derby: ClubDerby, c: dict) -> None:
    """Grants every «Воспитанник» of the match his duel XP and writes it into
    the episode (`xp_a` / `xp_b`) for the screen. Runs once, from `_settle`."""
    from app.services import prospect_service

    episodes = [dict(e) for e in derby.episodes or []]
    for ep in episodes:
        pair = (derby.pairs or [])[ep["i"]] if ep["i"] < len(derby.pairs or []) else None
        if not pair:
            continue
        for side in ("a", "b"):
            slot = pair[side]
            if _is_prospect(slot):
                base = prospect_xp(c, ep["winner"] == side, int(ep.get(f"taps_{side}", 0)))
                ep[f"xp_{side}"] = await prospect_service.award_club_match(db, slot["user_id"], base, ep["winner"] == side)
    derby.episodes = episodes


# --- taps ---------------------------------------------------------------------------------------------

async def tap(db: AsyncSession, user: User, kind: str, episode: int, taps: int) -> dict:
    kind = _check_kind(kind)
    c = cfg(await get_config(db))
    club = await _membership(db, user.id)
    derby = await derby_of(db, club.id, kind, week_start_for(_now()))
    if derby is None:
        raise NotFoundError("Матч не найден")
    derby = await resolve(db, derby.id, c)
    now = _now()
    start, end = episode_window(derby, episode, c)
    if derby.status != "scheduled" or derby.pairs is None or not (0 <= episode < episode_count(derby, c)) or not (start <= now < end):
        return {"accepted": 0, "total": 0}
    if kind == "academy":
        pair = derby.pairs[episode]
        if user.id not in (pair["a"].get("user_id"), pair["b"].get("user_id")):
            raise ConflictError("Сейчас играет не твой игрок")
    cap = int(c["tap_cap"])
    taps = max(0, min(int(taps), cap))
    query = select(ClubDerbyTap).where(
        ClubDerbyTap.derby_id == derby.id, ClubDerbyTap.user_id == user.id, ClubDerbyTap.episode == episode,
    ).with_for_update()
    row = (await db.execute(query)).scalar_one_or_none()
    if row is None:
        try:
            async with db.begin_nested():
                row = ClubDerbyTap(derby_id=derby.id, club_id=club.id, user_id=user.id, episode=episode, taps=0)
                db.add(row)
                await db.flush()
        except IntegrityError:
            row = (await db.execute(query)).scalar_one()
    accepted = max(0, min(taps, cap - row.taps))
    row.taps += accepted
    db.add(row)
    await db.commit()
    out = {"accepted": accepted, "total": row.taps}
    if kind == "academy":
        out["bonus_pct"] = round(tap_bonus_pct(row.taps, c), 1)
    else:
        club_taps = (await db.execute(select(func.coalesce(func.sum(ClubDerbyTap.taps), 0)).where(
            ClubDerbyTap.derby_id == derby.id, ClubDerbyTap.club_id == club.id, ClubDerbyTap.episode == episode,
        ))).scalar_one()
        out["club_total"] = int(club_taps)
        out["bonus_pct"] = round(tap_bonus_pct(int(club_taps), c, int(c["team_full_tappers"])), 1)
    return out


# --- read ---------------------------------------------------------------------------------------------

async def overview(db: AsyncSession, user: User) -> dict:
    """Both matches of the week in brief, for the club home banner."""
    c = cfg(await get_config(db))
    membership, club = await _member_row(db, user.id)
    now = _now()
    week = week_start_for(now)
    out = []
    for kind in KINDS:
        if not _on(c, kind):
            continue
        derby = await ensure_club_derby(db, club, kind, c)
        item = {"kind": kind, "title": TITLES[kind], "kickoff_at": kickoff_for(week, kind, c).isoformat()}
        if derby is not None:
            if derby.status == "scheduled" and now >= _aware(derby.kickoff_at):
                derby = await resolve(db, derby.id, c)
            is_a = derby.club_a_id == club.id
            rival_id = derby.club_b_id if is_a else derby.club_a_id
            rival = await db.get(Club, rival_id) if rival_id else None
            item.update({
                "exists": True, "status": derby.status,
                "rival": rival.name if rival else derby.npc_name,
                "score_mine": derby.score_a if is_a else derby.score_b,
                "score_rival": derby.score_b if is_a else derby.score_a,
            })
            if kind == "academy":
                item["my_entry"] = (await db.execute(select(func.count()).select_from(ClubDerbyEntry).where(
                    ClubDerbyEntry.derby_id == derby.id, ClubDerbyEntry.user_id == user.id,
                ))).scalar_one() > 0
        else:
            item["exists"] = False
        out.append(item)
    return {"matches": out, "min_members": c["min_members"], "rewards": await _rewards(db, membership)}


async def get_derby(db: AsyncSession, user: User, kind: str) -> dict:
    kind = _check_kind(kind)
    c = cfg(await get_config(db))
    membership, club = await _member_row(db, user.id)
    now = _now()
    base = {
        "kind": kind, "title": TITLES[kind], "my_user_id": user.id, "now": now.isoformat(),
        "episode_seconds": episode_seconds(kind, c), "tap_cap": c["tap_cap"], "tap_bonus_pct": c["tap_bonus_pct"],
        "full_tappers": c["team_full_tappers"] if kind == "team" else 1,
        "prospect_xp": {"play": c["academy_prospect_xp"], "win": c["academy_prospect_win_xp"],
                        "taps": c["academy_prospect_tap_xp"]} if kind == "academy" else None,
        "prizes": {"win": c[f"{kind}_win_coins"], "draw": c[f"{kind}_draw_coins"], "lose": c[f"{kind}_lose_coins"]},
    }
    derby = await ensure_club_derby(db, club, kind, c) if _on(c, kind) else None
    if derby is not None:
        # Settle first: the reply with the final whistle carries its reward.
        derby = await resolve(db, derby.id, c)
    base["me"] = {"club": club.name, "rating": club.derby_rating}
    base["rewards"] = await _rewards(db, membership)
    if derby is None:
        return {**base, "exists": False, "enabled": _on(c, kind), "min_members": c["min_members"],
                "kickoff_at": kickoff_for(week_start_for(now), kind, c).isoformat(),
                "candidates": await candidates(db, user) if kind == "academy" else [],
                "lineup": await team_xi(db, club.id, c) if kind == "team" else []}
    is_a = derby.club_a_id == club.id
    rival_id = derby.club_b_id if is_a else derby.club_a_id
    rival = await db.get(Club, rival_id) if rival_id else None
    before = derby.status == "scheduled" and now < _aware(derby.kickoff_at)

    def flip(side: str) -> str:
        return side if is_a else ("b" if side == "a" else "a")

    episodes = [{**e, "winner": "mine" if e["winner"] == flip("a") else "rival",
                 "taps_mine": e[f"taps_{flip('a')}"], "taps_rival": e[f"taps_{flip('b')}"],
                 "bonus_mine": e[f"bonus_{flip('a')}"], "bonus_rival": e[f"bonus_{flip('b')}"],
                 "xp_mine": e.get(f"xp_{flip('a')}"), "xp_rival": e.get(f"xp_{flip('b')}")}
                for e in derby.episodes or []]
    current = None
    if derby.status == "scheduled" and derby.pairs is not None:
        i = len(derby.episodes or [])
        if i < episode_count(derby, c):
            start, end = episode_window(derby, i, c)
            current = {"i": i, "starts_at": start.isoformat(), "ends_at": end.isoformat()}
    rows = await _tap_rows(db, derby.id)
    out = {
        **base, "exists": True, "id": derby.id, "status": derby.status,
        "kickoff_at": _aware(derby.kickoff_at).isoformat(), "pair_at": pair_at(derby.week_start, kind, c).isoformat(),
        "rival": {"name": rival.name if rival else derby.npc_name, "is_npc": rival is None and derby.npc_name is not None,
                  "rating": rival.derby_rating if rival else None},
        "score_mine": derby.score_a if is_a else derby.score_b,
        "score_rival": derby.score_b if is_a else derby.score_a,
        "episodes": episodes, "episodes_total": episode_count(derby, c) if derby.pairs is not None else None,
        "current": current,
        "my_taps": {t.episode: t.taps for t in rows if t.user_id == user.id},
    }
    if kind == "academy":
        entries = list((await db.execute(select(ClubDerbyEntry).where(ClubDerbyEntry.derby_id == derby.id))).scalars())
        mine = next((e for e in entries if e.user_id == user.id), None)
        out.update({
            "my_entry": {"kind": mine.kind, "id": mine.ref_id, "rating": mine.rating, **mine.player} if mine else None,
            "my_lineup": sorted(({"user_id": e.user_id, "rating": e.rating, **e.player}
                                 for e in entries if e.club_id == club.id), key=lambda x: -x["rating"]),
            "rival_entries": sum(1 for e in entries if e.club_id != club.id),
            "pairs": [{"mine": p[flip("a")], "rival": p[flip("b")]} for p in (derby.pairs or [])],
            "candidates": await candidates(db, user) if before else [],
        })
    else:
        fixed = derby.pairs is not None
        lineup = (derby.pairs or {}).get(flip("a"), []) if fixed else await team_xi(db, club.id, c)
        rival_xi = (derby.pairs or {}).get(flip("b"), []) if fixed else []
        club_taps = {}
        for t in rows:
            if t.club_id == club.id:
                club_taps[t.episode] = club_taps.get(t.episode, 0) + t.taps
        out.update({
            "lineup": lineup, "rival_lineup": rival_xi,
            "strength_mine": round(team_strength(lineup), 1) if lineup else None,
            "strength_rival": round(team_strength(rival_xi), 1) if rival_xi else None,
            "in_xi": any(s.get("user_id") == user.id for s in lineup),
            "club_taps": club_taps,
        })
    return out


async def sweep(db: AsyncSession, now: Optional[datetime] = None) -> dict:
    """Bot sweep: pair the week, remind before kickoff, resolve running matches."""
    c = cfg(await get_config(db))
    if not c["enabled"]:
        return {"resolved": 0, "reminded": 0}
    now = now or _now()
    for kind in KINDS:
        await ensure_week(db, kind, c, now)
    reminded = 0
    soon = now + timedelta(minutes=int(c["remind_minutes"]))
    for derby in (await db.execute(select(ClubDerby).where(
        ClubDerby.status == "scheduled", ClubDerby.reminded.is_(False), ClubDerby.kickoff_at <= soon,
    ))).scalars().all():
        derby.reminded = True
        db.add(derby)
        text = ("Заяви своего игрока Академии или воспитанника и приходи болеть — тапы помогут ему в дуэли"
                if derby.kind == "academy" else
                "Сборная клуба из «Моих игроков» выходит на поле — приходи тапать за команду")
        for cid in (derby.club_a_id, derby.club_b_id):
            if cid is None:
                continue
            for uid in (await db.execute(select(ClubMember.user_id).where(ClubMember.club_id == cid))).scalars():
                await notify(db, uid, NotificationType.club_derby, f"⚔️ Скоро {TITLES[derby.kind]}!", text,
                             related_object_type="club_derby", related_object_id=derby.id)
        reminded += 1
    if reminded:
        await db.commit()
    resolved = 0
    for derby_id in list((await db.execute(select(ClubDerby.id).where(
        ClubDerby.status == "scheduled", ClubDerby.kickoff_at <= now,
    ))).scalars()):
        await resolve(db, derby_id, c, now)
        resolved += 1
    return {"resolved": resolved, "reminded": reminded}
