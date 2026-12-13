"""«Хрюкбол»: weekly leagues of players with promotion and relegation.

Five divisions (`TIERS`, 0 «Бронза» … 4 «Алмаз»; a player's own is `users.pigball_division`).
A week is an ISO week (`fergie_progress.week_key`). The first match of the week played to the
end puts a player into a group of his division (one with room, else a new one, up to
`fergie_league_group_size`); every match played to the end adds `fergie_league_points`.

The server can't see the score (CLAUDE.md, «Хрюкбол»), so points come from matches played
out, not from wins — the hourly and the length checks of `fergie_service` bound them.

No scheduler: a past week's group is settled lazily (`_settle`, under the group's row lock,
once — `settled`) by whichever of its members comes first afterwards — his places, the top
`fergie_league_move_pct` % up a division, the bottom as many down (a group of `MIN_DROP`+ only),
the first three a prize. A prize is paid only to its owner, under his own lock, when he claims
it (`claim`): settling never touches another user's wallet, so two settlements can't deadlock.
"""
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError
from app.core.timeutil import app_timezone, local_today
from app.models.enums import TransactionType
from app.models.game_config import GameConfig
from app.models.pigball_league import PigballLeagueGroup, PigballLeagueMember
from app.models.user import User
from app.services.fergie_progress import week_key
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, lock_user_for_update

TIERS = ("Бронза", "Серебро", "Золото", "Платина", "Алмаз")
TOP = len(TIERS) - 1
# A group smaller than this sends nobody down (two or three players: no one should drop for it).
MIN_DROP = 5
# The first three's share of the prize, %; each division up pays half as much again.
PLACE_PCT = (100, 60, 30)


def prize_of(config: GameConfig, tier: int, place: int) -> int:
    if place < 1 or place > len(PLACE_PCT):
        return 0
    return config.fergie_league_prize_coins * PLACE_PCT[place - 1] * (2 + tier) // 200


def movers(config: GameConfig, size: int) -> int:
    """How many go up (and down) in a group of `size`."""
    if size <= 1 or config.fergie_league_move_pct <= 0:
        return 0
    return max(1, size * config.fergie_league_move_pct // 100)


def week_ends_at(today: Optional[date] = None) -> datetime:
    """The end of the current ISO week (next Monday 00:00, the app's time zone), UTC."""
    today = today or local_today()
    monday = today + timedelta(days=7 - today.weekday())
    return datetime.combine(monday, time(0), tzinfo=app_timezone()).astimezone(timezone.utc)


async def _settle(db: AsyncSession, config: GameConfig, group_id: int) -> None:
    group = (await db.execute(
        select(PigballLeagueGroup).where(PigballLeagueGroup.id == group_id).with_for_update()
    )).scalar_one()
    if group.settled:
        return
    members = (await db.execute(
        select(PigballLeagueMember).where(PigballLeagueMember.group_id == group.id)
        .order_by(PigballLeagueMember.points.desc(), PigballLeagueMember.updated_at, PigballLeagueMember.id)
    )).scalars().all()
    n = len(members)
    k = movers(config, n)
    for i, m in enumerate(members):
        place = i + 1
        move = 0
        if group.tier < TOP and place <= k and m.points > 0:
            move = 1
        elif group.tier > 0 and n >= MIN_DROP and place > n - k:
            move = -1
        m.place, m.move, m.prize = place, move, prize_of(config, group.tier, place) if m.points > 0 else 0
        db.add(m)
        if move:
            # Another user's row, one atomic statement (no lock taken on him — see the module doc).
            await db.execute(
                update(User).where(User.id == m.user_id)
                .values(pigball_division=max(0, min(TOP, group.tier + move)))
            )
    group.settled = True
    db.add(group)


async def _settle_mine(db: AsyncSession, config: GameConfig, user: User) -> None:
    """Every past week's group of his not settled yet; his division is fresh after it."""
    now = week_key()
    pending = (await db.execute(
        select(PigballLeagueMember.group_id)
        .join(PigballLeagueGroup, PigballLeagueGroup.id == PigballLeagueMember.group_id)
        .where(PigballLeagueMember.user_id == user.id, PigballLeagueMember.week != now, PigballLeagueGroup.settled.is_(False))
    )).scalars().all()
    for gid in pending:
        await _settle(db, config, gid)
    if pending:
        await db.flush()
        await db.refresh(user, ["pigball_division"])


async def add_match(db: AsyncSession, config: GameConfig, user: User) -> int:
    """A match played to the end: into this week's group if not yet, + the points. The caller holds
    the user's lock and commits. Returns the points given."""
    if config.fergie_league_points <= 0:
        return 0
    await _settle_mine(db, config, user)
    week = week_key()
    me = (await db.execute(
        select(PigballLeagueMember).where(PigballLeagueMember.user_id == user.id, PigballLeagueMember.week == week)
    )).scalar_one_or_none()
    if me is None:
        tier = max(0, min(TOP, user.pigball_division))
        group = (await db.execute(
            select(PigballLeagueGroup)
            .where(PigballLeagueGroup.week == week, PigballLeagueGroup.tier == tier,
                   PigballLeagueGroup.size < config.fergie_league_group_size)
            .order_by(PigballLeagueGroup.id).limit(1).with_for_update(skip_locked=True)
        )).scalar_one_or_none()
        if group is None:
            group = PigballLeagueGroup(week=week, tier=tier, size=0)
            db.add(group)
            await db.flush()
        group.size += 1
        db.add(group)
        me = PigballLeagueMember(group_id=group.id, user_id=user.id, week=week, tier=tier, points=0, matches=0)
    me.points += config.fergie_league_points
    me.matches += 1
    me.updated_at = datetime.now(timezone.utc)
    db.add(me)
    return config.fergie_league_points


def _zone(config: GameConfig, tier: int, size: int, place: int) -> str:
    k = movers(config, size)
    if tier < TOP and place <= k:
        return "up"
    if tier > 0 and size >= MIN_DROP and place > size - k:
        return "down"
    return ""


async def view(db: AsyncSession, user: User) -> dict:
    """His division, this week's group table, the week's end and the last result not claimed."""
    config = await get_config(db)
    await _settle_mine(db, config, user)
    await db.commit()
    week = week_key()
    me = (await db.execute(
        select(PigballLeagueMember).where(PigballLeagueMember.user_id == user.id, PigballLeagueMember.week == week)
    )).scalar_one_or_none()
    table: list[dict] = []
    if me is not None:
        rows = (await db.execute(
            select(PigballLeagueMember, User)
            .join(User, User.id == PigballLeagueMember.user_id)
            .where(PigballLeagueMember.group_id == me.group_id)
            .order_by(PigballLeagueMember.points.desc(), PigballLeagueMember.updated_at, PigballLeagueMember.id)
        )).all()
        n = len(rows)
        for i, (m, u) in enumerate(rows):
            table.append({
                "place": i + 1, "name": u.full_display_name()[:32], "points": m.points, "matches": m.matches,
                "me": m.user_id == user.id, "zone": _zone(config, m.tier, n, i + 1),
            })
    result = (await db.execute(
        select(PigballLeagueMember)
        .where(PigballLeagueMember.user_id == user.id, PigballLeagueMember.week != week,
               PigballLeagueMember.place.is_not(None), PigballLeagueMember.paid.is_(False))
        .order_by(PigballLeagueMember.id.desc()).limit(1)
    )).scalar_one_or_none()
    tier = max(0, min(TOP, user.pigball_division))
    return {
        "tier": tier, "tiers": list(TIERS), "week": week, "ends_at": week_ends_at(),
        "points_per_match": config.fergie_league_points, "group_size": config.fergie_league_group_size,
        "prizes": [prize_of(config, tier, p) for p in range(1, len(PLACE_PCT) + 1)],
        "table": table,
        "result": None if result is None else {
            "week": result.week, "tier": result.tier, "place": result.place, "move": result.move,
            "prize": 0 if user.game_rewards_blocked else result.prize, "points": result.points,
        },
    }


async def claim(db: AsyncSession, user: User) -> dict:
    """The settled weeks' prizes not taken yet (and the result seen): paid once each."""
    config = await get_config(db)
    locked = await lock_user_for_update(db, user.id)
    await _settle_mine(db, config, locked)
    rows = (await db.execute(
        select(PigballLeagueMember)
        .where(PigballLeagueMember.user_id == locked.id, PigballLeagueMember.place.is_not(None),
               PigballLeagueMember.paid.is_(False))
        .with_for_update()
    )).scalars().all()
    if not rows:
        await db.commit()
        raise ConflictError("Нечего забирать")
    coins = 0
    for m in rows:
        m.paid = True
        db.add(m)
        coins += m.prize
    if coins > 0 and not locked.game_rewards_blocked:
        await credit_coins(
            db, locked, coins, TransactionType.game_reward, "Хрюкбол: призы лиги",
            related_object_type="pigball_league", related_object_id=rows[-1].id,
        )
    else:
        coins = 0
    db.add(locked)
    await db.commit()
    await db.refresh(locked)
    return {"reward_coins": coins, "new_balance": locked.balance}
