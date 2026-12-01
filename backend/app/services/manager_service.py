"""«Менеджер»: every user may run his own club.

Squad (4-3-3; the owner's own «Мой игрок» and his «Академия» card always
start, the best of the rest fill the XI, others sit on the bench):
- the owner's «Мой игрок» (free; not while under contract at another club);
- one card of the owner's «Академия» (a path card, `academy_card_id`);
- up to config.manager_max_live other users' «Мои игроки» on contracts for
  1-3 seasons: a free agent is signed, a player of another club is bought
  (transfer) or borrowed for a season (loan) — the player always consents,
  and the selling club too;
- footballers of the game catalog (manager_npc), bought for 1-3 seasons or
  loaned for one; a footballer plays for one club at a time.

Money: club euros (`ManagerClub.budget`), never converted to coins. A season
grant from the division (config.manager_division_budget) plus a «Клубная
база» bonus (per base level, «Отдел маркетинга» sponsors, «Клубный магазин»
merchandise — capped at config.manager_base_bonus_cap_pct of the grant),
match income and home ticket sales («Стадион» level, «Клубный отель» /
ticket prices %), prizes, fans' merchandise (manager_shop). Transfer fees go
budget to budget. Catalog wages are a sink (scaled by division, cut by
«Бухгалтерия»); users' players get coins per season (capped), the club pays
their euro equivalent. Values follow the Transfermarkt-like curve
config.manager_value_ratings / manager_value_eur.

Pyramid: divisions 1..N (config.manager_divisions), division d holds
league_size × 2^(d-1) clubs in leagues of config.manager_league_size (the
lowest one has no limit); every new club starts in the lowest division and
climbs one division a season at most. Season = one ISO week (key "2026-W43"): preseason
(transfer window) from Monday 00:00 for config.manager_preseason_hours; then
`ensure_season` (once per key) ends expired contracts, pays the grant and
wages, loans footballers into empty XI slots, freezes the XIs and draws each
division into leagues by strength (bots near the league's average fill
them); league_size − 1 rounds at config.manager_slots. When every league
has finished, `_settle` moves clubs one division at most: with a full
division above, config.manager_promote clubs per league go up and twice as
many per league come down (the pyramid stays ×2); while the division above
has room (at the start the upper divisions are empty), the best of each
league (up to its top half) fill it — climbing is quicker early on. Promoted clubs get a
bonus, relegated ones a parachute. One transfer window for every club: from
the season's start until it is settled nobody trades — neither the clubs
whose league runs nor the ones founded too late to join it (`window_open`).

No scheduler of its own: the season start and the rounds run lazily on
reads and from the bot's manager sweep (`resolve_all_due`). The owners get
one evening digest a day, not a notification per match.
"""
import copy
import math
import random
from datetime import date, datetime, time, timedelta, timezone
from types import SimpleNamespace
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified

from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from app.core.timeutil import app_timezone, ensure_aware, local_today
from app.models.card import UserCard
from app.models.card_path import UserAcademy
from app.models.club_base import UserClubBase
from app.models.enums import NotificationType, Position, Rarity, TransactionType
from app.models.manager_filial import ManagerAlumnus
from app.models.manager_club import (
    ManagerClub,
    ManagerContract,
    ManagerLeague,
    ManagerMove,
    ManagerNpc,
    ManagerSeason,
    ManagerStock,
    ManagerValueHistory,
)
from app.models.academy_prospect import AcademyProspect
from app.models.my_player import MyPlayer
from app.models.player import Player
from app.models.user import User
from app.services import club_base_service, my_player_service, player_career_clubs as pcc, prospect_service, tournament_match_engine
from app.services import manager_staff as staff
from app.services import manager_assistant as assistant, manager_conflicts as conflicts, manager_press as press
from app.services import manager_budget
from app.services import manager_coach as coach
from app.services import manager_bonuses as bonuses
from app.services import manager_coaches as coaches
from app.services import manager_show as show
from app.services import manager_dressing as dressing
from app.services import manager_scout_net as scout_net
from app.services import manager_loans as loans
from app.services import manager_euro as euro
from app.services import manager_stadium as stadium
from app.services import manager_rivals as rivals
from app.services import manager_filial as filial
from app.services import manager_career
from app.services import manager_cup as cup, manager_events as events, manager_perks as perks, manager_exchange as exchange, manager_finance as finance, manager_tactics as tactics, trade_guard_service, wallet_service
from app.services.manager_tactics import DEFAULT_FORMATION
from app.services.career_service import standings
from app.services.club_formation_service import get_formation_slots
from app.services.club_tactical_matchup_service import build_side
from app.services.game_config_service import get_config
from app.services.lineup_service import CATEGORY_POSITIONS, on_ideal_position
from app.services.notification_service import notify
from app.services.player_identity import person_key
from app.services.player_tournament_simulation_service import _EngineCard, _engine_card

CONTRACT_SEASONS = (1, 2, 3)
# An offered row of this kind is the club's new contract for its own player
# (`from_contract_id`): only the player answers, and it changes that contract.
RENEW = "renew"
LINES = ("GK", "DEF", "MID", "FWD")
NAME_MIN, NAME_MAX = 3, 32
FIRST_ROUND_LEAD = timedelta(hours=1)
FILLER_GAP = 8  # academy kids play this far below the division rating
AUTO_RANGE = 4  # automatic signings: division rating ± this
RELATED = "manager_club"
DEFAULT_SLOTS = ((13, 0), (17, 0), (21, 0))


def _name(user: Optional[User]) -> str:
    return (user.first_name or user.username or "Игрок") if user else "Игрок"


def _level(user: User, config) -> int:
    return my_player_service.level_info(user.my_player_xp or 0, config)[0]


def _category(position: Position) -> str:
    return next(cat for cat, positions in CATEGORY_POSITIONS.items() if position in positions)


def _pick(values, index: int, default: int = 0) -> int:
    values = list(values or [])
    return int(values[max(0, min(len(values) - 1, index))]) if values else default


def division_name(division: int) -> str:
    return f"Дивизион {division}"


def league_size(config) -> int:
    size = max(4, int(config.manager_league_size or 16))
    return size - size % 2


def rounds_of(config) -> int:
    return league_size(config) - 1


def _pct(values, division: int) -> int:
    return _pick(values, division - 1, 100)


async def _users(db: AsyncSession, ids) -> dict[int, User]:
    ids = set(ids)
    if not ids:
        return {}
    return {u.id: u for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()}


async def _my_players(db: AsyncSession, ids) -> dict[int, MyPlayer]:
    ids = set(ids)
    if not ids:
        return {}
    return {mp.user_id: mp for mp in (await db.execute(select(MyPlayer).where(MyPlayer.user_id.in_(ids)))).scalars().all()}


PLAYER, PROSPECT, GRADUATE = "player", "prospect", "graduate"
SUBJECTS = (PLAYER, PROSPECT, GRADUATE)
# A user's «Воспитанник Академии» (growing) and his graduate: rows of
# academy_prospects by status.
YOUTH = (PROSPECT, GRADUATE)
_STATUS = {PROSPECT: prospect_service.GROWING, GRADUATE: prospect_service.GRADUATE}


async def _youth_of(db: AsyncSession, user_ids) -> dict[tuple[int, str], "AcademyProspect"]:
    """Growing prospects and active graduates by (user id, subject)."""
    ids = set(user_ids)
    out: dict[tuple[int, str], AcademyProspect] = {}
    for subject in YOUTH:
        for uid, row in (await prospect_service.prospects_of(db, ids, _STATUS[subject])).items():
            out[(uid, subject)] = row
    return out


def _wage_max(subject: str, config) -> int:
    """Coins a season: «Мои игроки» up to manager_live_wage_max, the
    prospect and the graduate up to their own (lower) cap."""
    if subject == PLAYER:
        return config.manager_live_wage_max
    return min(config.manager_live_wage_max, int(prospect_service.cfg(config)["manager_wage_max"]))


async def _youth_locked(db: AsyncSession, user_id: int, subject: str):
    model = AcademyProspect if subject in YOUTH else MyPlayer
    q = select(model).where(model.user_id == user_id)
    if subject in YOUTH:
        q = q.where(AcademyProspect.status == _STATUS[subject])
    return (await db.execute(q.with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()


def _subject(contract) -> str:
    """Whose footballer a contract is about: «Мой игрок» or the prospect."""
    return getattr(contract, "subject", None) or PLAYER


async def _person(db: AsyncSession, user_id: int, subject: str, config) -> Optional[SimpleNamespace]:
    """A user's footballer of either kind: name, position, rating, looks,
    the market flag and whether he may play for clubs at all."""
    if subject in YOUTH:
        p = await prospect_service.get_prospect(db, user_id, _STATUS[subject])
        if p is None:
            return None
        c = prospect_service.cfg(config)
        today = local_today()
        return SimpleNamespace(
            obj=p, name=p.name, position=p.position, rating=prospect_service.club_rating(p, c, today),
            appearance=dict(p.appearance or {}), number=p.number, market_open=bool(p.market_open),
            eligible=prospect_service.can_play_clubs(p, c, today),
            age=prospect_service.age_of(prospect_service.age_days(p, today), c), value_pct=prospect_service.value_pct(p),
        )
    mp = await my_player_service.get_my_player(db, user_id)
    if mp is None:
        return None
    return SimpleNamespace(
        obj=mp, name=mp.name, position=mp.position, rating=my_player_service.rating_of(mp, config),
        appearance=dict(mp.appearance or {}), number=mp.number, market_open=bool(mp.market_open), eligible=True, age=None,
        value_pct=0,
    )


async def _subject_card(db: AsyncSession, user_id: int, subject: str, config):
    if subject in YOUTH:
        return await prospect_service.engine_card(db, user_id, config, _STATUS[subject])
    return await my_player_service.engine_card(db, user_id, config)


def _enabled(config) -> None:
    if not config.manager_enabled:
        raise ConflictError("Режим «Менеджер» сейчас выключен")


# --- calendar ------------------------------------------------------------------------

def slots_of(config) -> list[tuple[int, int]]:
    out = []
    for raw in config.manager_slots or []:
        try:
            hour, minute = (int(x) for x in str(raw).split(":", 1))
        except ValueError:
            continue
        if 0 <= hour < 24 and 0 <= minute < 60:
            out.append((hour, minute))
    return sorted(set(out)) or list(DEFAULT_SLOTS)


def week_start(now: datetime) -> datetime:
    """Monday 00:00 (local) of `now`'s week, as an aware datetime."""
    local = ensure_aware(now).astimezone(app_timezone())
    monday = local.date() - timedelta(days=local.weekday())
    return datetime.combine(monday, time(0, 0), tzinfo=app_timezone())


def season_key(now: datetime) -> str:
    year, week, _ = week_start(now).date().isocalendar()
    return f"{year}-W{week:02d}"


def preseason_end(now: datetime, config) -> datetime:
    """When this week's transfer window closes: Monday + manager_preseason_hours,
    or later for a season with a one-off `window_until` (local time)."""
    end = week_start(now) + timedelta(hours=config.manager_preseason_hours)
    until = (finance.cfg(config).get("window_until") or {}).get(season_key(now))
    if until:
        try:
            moved = datetime.fromisoformat(str(until))
        except ValueError:
            return end
        moved = moved if moved.tzinfo else moved.replace(tzinfo=app_timezone())
        return max(end, moved)
    return end


def season_schedule(start: datetime, config) -> list[str]:
    """The season's rounds at the manager slots, the first at least
    FIRST_ROUND_LEAD after `start`."""
    tz = app_timezone()
    earliest = ensure_aware(start).astimezone(tz) + FIRST_ROUND_LEAD
    day: date = earliest.date()
    out: list[datetime] = []
    total = rounds_of(config)
    while len(out) < total:
        for hour, minute in slots_of(config):
            at = datetime.combine(day, time(hour, minute), tzinfo=tz)
            if at >= earliest and len(out) < total:
                out.append(at)
        day += timedelta(days=1)
    return [t.astimezone(timezone.utc).isoformat() for t in out]


def circle_round_robin(teams: int) -> list[list[list[int]]]:
    """Single round robin (circle method), home/away alternating."""
    order = list(range(teams))
    rounds = []
    for r in range(teams - 1):
        pairs = []
        for i in range(teams // 2):
            a, b = order[i], order[teams - 1 - i]
            pairs.append([a, b] if (r + i) % 2 == 0 else [b, a])
        rounds.append(pairs)
        order = [order[0], order[-1], *order[1:-1]]
    return rounds


# --- money ---------------------------------------------------------------------------

def _nice(amount: float) -> int:
    """Two significant digits: 3 456 789 → 3 500 000."""
    if amount <= 0:
        return 0
    step = 10 ** max(0, int(math.floor(math.log10(amount))) - 1)
    return int(round(amount / step) * step)


def value_of(rating: int, config) -> int:
    """Transfer value (club euros) of a footballer of this rating: log-linear
    between the configured points (Transfermarkt-like), flat beyond them."""
    points = sorted(zip(list(config.manager_value_ratings or []), list(config.manager_value_eur or [])))
    points = [(int(r), max(1, int(v))) for r, v in points]
    if not points:
        return 100_000
    if rating <= points[0][0]:
        return _nice(points[0][1])
    if rating >= points[-1][0]:
        return _nice(points[-1][1])
    for (r1, v1), (r2, v2) in zip(points, points[1:]):
        if r1 <= rating <= r2:
            share = (rating - r1) / (r2 - r1) if r2 != r1 else 0
            return _nice(math.exp(math.log(v1) + (math.log(v2) - math.log(v1)) * share))
    return _nice(points[-1][1])


def npc_terms(rating: int, config, division: Optional[int] = None, discount_pct: int = 0, loan_cut_pct: int = 0) -> dict:
    """value, the base wage per season, the wage this club pays in its
    division, the season loan fee (a farm club cuts it) and the sell-back
    price."""
    value = value_of(rating, config)
    wage = value * config.manager_wage_pct // 100
    pay = wage * (_pct(config.manager_division_wage_pct, division) if division else 100) // 100
    pay = pay * (100 - max(0, min(90, discount_pct))) // 100
    return {
        "value": value, "wage": wage, "wage_now": pay,
        "loan_fee": _nice(value * config.manager_loan_fee_pct / 100 * (100 - max(0, min(90, loan_cut_pct))) / 100), "sell_back": _nice(value * config.manager_sell_back_pct / 100),
        # A loan's wage carries the lender's premium (finance loan_wage_premium_pct).
        "loan_wage_now": pay * (100 + int(finance.cfg(config)["loan_wage_premium_pct"])) // 100,
    }


def npc_base_wage(terms: dict, kind: str, config) -> int:
    """The base wage a catalog footballer asks: a loan's carries the lender's premium."""
    if kind != "loan":
        return int(terms["wage"])
    return int(terms["wage"]) * (100 + int(finance.cfg(config)["loan_wage_premium_pct"])) // 100


def squad_worth(squad: dict, config) -> int:
    """What the squad adds to the club value: loaned players count only
    `value_loan_pct` % — they are not the club's."""
    pct = int(finance.cfg(config)["value_loan_pct"])
    return sum(int(p.get("value", 0) or 0) * (pct if p.get("loan") else 100) // 100 for p in (*squad["xi"], *squad["bench"]))


async def sell_back_of(db: AsyncSession, npc: ManagerNpc, rating: int, config) -> int:
    """A bought footballer kept through a season start sells back for
    `sell_back_kept_pct`, one bought this window for manager_sell_back_pct."""
    last = (await db.execute(select(func.max(ManagerSeason.started_at)))).scalar_one_or_none()
    kept = last is not None and ensure_aware(npc.created_at) < ensure_aware(last)
    pct = int(finance.cfg(config)["sell_back_kept_pct"]) if kept else int(config.manager_sell_back_pct)
    return _nice(value_of(rating, config) * pct / 100)


def live_value(rating: int, contract: Optional[ManagerContract], config, extra_pct: int = 0) -> int:
    """A user's player: the value of his rating plus form at his club (plus
    `extra_pct`: a prospect's deficit position, prospect_service.value_pct)."""
    involvement = (contract.goals + contract.assists) if contract else 0
    form = min(config.manager_form_bonus_cap, config.manager_form_bonus_pct * involvement)
    return _nice(value_of(rating, config) * (100 + form + max(0, extra_pct)) / 100)


def wage_eur(coins: int, config) -> int:
    return max(0, coins) * config.manager_wage_eur_per_coin


async def base_snapshot(db: AsyncSession, owner_id: int, config) -> dict:
    """What the owner's «Клубная база» gives the club: building levels that
    matter and the (capped) effects."""
    base = await db.get(UserClubBase, owner_id)
    levels = club_base_service.effective_levels(base)
    effects = club_base_service.effects_from_levels(levels, config)
    academy = (await db.execute(select(UserAcademy.total_level).where(UserAcademy.user_id == owner_id))).scalar_one_or_none() or 0
    snap = {
        "level": sum(int(v) for v in levels.values()) + int(academy),
        "stadium": int(levels.get("stadium", 0)), "marketing": int(levels.get("marketing", 0)), "shop": int(levels.get("shop", 0)),
        **{code: int(levels.get(code, 0)) for code in ("hotel", "media", "accounting", "training", "medical")},
        "matchday_pct": int(effects.get("matchday_pct", 0)), "discount_pct": int(effects.get("discount_pct", 0)),
        "injury_pct": int(effects.get("injury_pct", 0)),
        "capacity": club_base_service.value_at(config, "stadium", "capacity", int(levels.get("stadium", 0)))
        if levels.get("stadium") else 0,
    }
    # «Моя вилла»: the tennis court / the stable treat injuries cheaper, the helipad / the guest garage
    # make tours cheaper (town_villa_service.PERKS).
    from app.services import town_villa_service

    snap.update(await town_villa_service.manager_perks(db, config, owner_id))
    # «Штаб президента»: the club staff's effects on top, within the caps.
    return staff.fold(snap, await staff.effects(db, owner_id, config), config)


def season_grant(division: int, snap: dict, config) -> dict:
    base = _pick(config.manager_division_budget, division - 1, 2_000_000)
    # Above the division budget: the XI and most of a matchday bench (bench_size) in the first season.
    grant = _nice(base * int(finance.cfg(config)["grant_pct"]) / 100)
    raw =config.manager_budget_per_base_level * snap["level"] + config.manager_sponsor_eur_per_level * snap["marketing"] \
        + config.manager_merch_eur_per_level * snap["shop"]
    bonus = min(raw, base * config.manager_base_bonus_cap_pct // 100)
    return {"grant": grant, "bonus": bonus, "bonus_raw": raw, "total": grant + bonus}


def ticket_income(division: int, snap: dict, config) -> int:
    per_match = config.manager_ticket_eur_per_level * snap.get("stadium", 0) * _pct(config.manager_division_income_pct, division) // 100
    return per_match * (100 + snap.get("matchday_pct", 0)) // 100


async def _grant_budget(db: AsyncSession, club: ManagerClub, key: str, config) -> int:
    """The season grant, once per season key (the club row is locked)."""
    if club.budget_season == key:
        return 0
    amount = season_grant(club.division, await base_snapshot(db, club.owner_id, config), config)["total"]
    await finance.book(db, club, "grant", amount, key, ref=f"grant:{key}")
    club.budget_season = key
    return amount


# --- pyramid -----------------------------------------------------------------------------

def capacity(division: int, config) -> int:
    return league_size(config) * 2 ** (division - 1)


def depth_of(config) -> int:
    return max(1, int(config.manager_divisions or 1))


def entry_division(config) -> int:
    """Every new club starts at the bottom of the pyramid."""
    return depth_of(config)


# --- clubs -----------------------------------------------------------------------------

async def _owned_club(db: AsyncSession, owner_id: int, lock: bool = False) -> Optional[ManagerClub]:
    stmt = select(ManagerClub).where(ManagerClub.owner_id == owner_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one_or_none()


async def _lock_clubs(db: AsyncSession, ids) -> dict[int, ManagerClub]:
    """Row-locks clubs in id order (the lock order everywhere: clubs, then users)."""
    out = {}
    for club_id in sorted(set(i for i in ids if i)):
        club = (await db.execute(
            select(ManagerClub).where(ManagerClub.id == club_id).with_for_update().execution_options(populate_existing=True)
        )).scalar_one_or_none()
        if club is None:
            raise NotFoundError("Клуб не найден")
        out[club_id] = club
    return out


async def is_playing(db: AsyncSession, club: ManagerClub) -> bool:
    if not club.league_id:
        # «Карьера тренера»: a club played there is in its season until it is settled.
        link = manager_career.link_of(club, season_key(datetime.now(timezone.utc)))
        return bool(link and not link.get("settled"))
    status = (await db.execute(select(ManagerLeague.status).where(ManagerLeague.id == club.league_id))).scalar_one_or_none()
    return status == "active"


async def window_open(db: AsyncSession, now: Optional[datetime] = None) -> bool:
    """The transfer window is the same for every club: shut from the moment
    this week's season starts until it is settled, and while any league
    still plays (last week's season running into this week's preseason)."""
    now = now or datetime.now(timezone.utc)
    row = (await db.execute(
        select(ManagerSeason.settled_at).where(ManagerSeason.key == season_key(now))
    )).first()
    if row is not None and row[0] is None:
        return False
    active = (await db.execute(select(ManagerLeague.id).where(ManagerLeague.status == "active").limit(1))).first()
    return active is None


async def _ensure_window(db: AsyncSession, club: ManagerClub, whose: str = "Твой клуб") -> None:
    if await is_playing(db, club):
        raise ConflictError(f"{whose} играет сезон — трансферы откроются в предсезонку")
    if not await window_open(db):
        raise ConflictError("Идёт сезон — трансферное окно у всех клубов откроется после последнего тура")


async def _active_contract(db: AsyncSession, user_id: int, subject: str = PLAYER) -> Optional[ManagerContract]:
    """The club the player plays for now (a loan contract while on loan)."""
    return (await db.execute(
        select(ManagerContract).where(ManagerContract.user_id == user_id, ManagerContract.subject == subject,
                                      ManagerContract.status == "active").limit(1)
    )).scalar_one_or_none()


async def _contracts(db: AsyncSession, club_id: int, statuses: tuple[str, ...] = ("active",)) -> list[ManagerContract]:
    return list((await db.execute(
        select(ManagerContract).where(ManagerContract.club_id == club_id, ManagerContract.status.in_(statuses))
        .order_by(ManagerContract.id)
    )).scalars().all())


async def _npcs(db: AsyncSession, club_id: int) -> list[ManagerNpc]:
    return list((await db.execute(
        select(ManagerNpc).where(ManagerNpc.club_id == club_id, ManagerNpc.status == "active").order_by(ManagerNpc.id)
    )).scalars().all())


async def _npc_persons(db: AsyncSession, club_id: int) -> set[str]:
    """Footballers the club's catalog players are (one version of each)."""
    players = (await db.execute(
        select(Player).join(ManagerNpc, ManagerNpc.player_id == Player.id)
        .where(ManagerNpc.club_id == club_id, ManagerNpc.status == "active")
    )).scalars().all()
    return {person_key(p) for p in players}


def academy_ids(club: ManagerClub, config) -> list[Optional[int]]:
    """The «Академия» cards chosen for the slots: the first in the club row,
    the second in the office JSON (`office["academy2"]`)."""
    slots = max(1, int(finance.cfg(config)["academy_slots"]))
    ids = [club.academy_card_id, staff.office(club).get("academy2")]
    return [int(i) if i else None for i in ids[:slots]]


async def _academy_cards(db: AsyncSession, club: ManagerClub, config) -> list[UserCard]:
    ids = [i for i in dict.fromkeys(academy_ids(club, config)) if i]
    if not ids:
        return []
    cards = {c.id: c for c in (await db.execute(
        select(UserCard).options(selectinload(UserCard.player)).where(UserCard.id.in_(ids))
    )).scalars().all()}
    return [c for c in (cards.get(i) for i in ids)
            if c is not None and c.owner_id == club.owner_id and c.player is not None and c.player.path_talent_code is not None]


ACADEMY_OPTIONS_MAX = 500


async def academy_options(db: AsyncSession, owner_id: int) -> list[UserCard]:
    """Every «Академия» card of the owner (the picker searches them). No short
    cut by the base rating: a levelled-up youngster has a low one and would
    drop out of the list — even when he is the one already chosen."""
    return list((await db.execute(
        select(UserCard).join(Player, Player.id == UserCard.player_id).options(selectinload(UserCard.player))
        .where(UserCard.owner_id == owner_id, Player.path_talent_code.is_not(None))
        .order_by(Player.rating.desc(), UserCard.id).limit(ACADEMY_OPTIONS_MAX)
    )).scalars().all())


def _card_rating(card: UserCard, config) -> int:
    return _engine_card(card, config).player.rating


# --- squad -----------------------------------------------------------------------------

def _filler(club_name: str, slot, rating: int, n: int) -> dict:
    kid = pcc._academy(f"mgr:{club_name}", slot, rating, n)
    return {"slot": slot.code, "key": f"kid:{slot.code}", "kind": "kid", "ref": None, "name": kid["name"],
            "position": kid["position"], "rating": kid["rating"]}


async def build_pool(db: AsyncSession, club: ManagerClub, config) -> tuple[list[dict], dict]:
    """Everyone who may play: (entries, engine cards by entry key). Entries
    carry what the pitch draws: `appearance` / `number` of a «Мой игрок»,
    `photo` (static path) of a card."""
    entries: list[dict] = []
    cards: dict[str, SimpleNamespace] = {}
    contracts = await _contracts(db, club.id)
    mps = await _my_players(db, {club.owner_id, *(c.user_id for c in contracts)})
    pros = await _youth_of(db, {club.owner_id, *(c.user_id for c in contracts if _subject(c) in YOUTH)})

    def looks(uid: int, subject: str = PLAYER) -> dict:
        mp = pros.get((uid, subject)) if subject in YOUTH else mps.get(uid)
        return {"appearance": dict(mp.appearance or {}), "number": mp.number} if mp else {}

    owner_contract = await _active_contract(db, club.owner_id)
    if owner_contract is None or owner_contract.club_id == club.id:
        card = await my_player_service.engine_card(db, club.owner_id, config)
        if card is not None:
            entries.append({"key": f"own:{club.owner_id}", "kind": "own", "ref": club.owner_id, "user_id": club.owner_id,
                            "name": card.player.display_name, "position": card.player.position.value, "rating": card.player.rating,
                            **looks(club.owner_id)})
            cards[f"own:{club.owner_id}"] = card
    for academy in await _academy_cards(db, club, config):
        engine = _engine_card(academy, config)
        entries.append({"key": f"academy:{academy.id}", "kind": "academy", "ref": academy.id, "name": engine.player.display_name,
                        "position": engine.player.position.value, "rating": engine.player.rating,
                        "photo": academy.player.image_path})
        cards[f"academy:{academy.id}"] = engine
    # The owner's «Воспитанник Академии»: free, unless another club has him.
    pros_contract = await _active_contract(db, club.owner_id, PROSPECT)
    if pros_contract is None or pros_contract.club_id == club.id:
        card = await prospect_service.engine_card(db, club.owner_id, config)
        if card is not None:
            key = f"prospect:{club.owner_id}"
            entries.append({"key": key, "kind": "prospect", "ref": club.owner_id, "user_id": club.owner_id, "subject": PROSPECT,
                            "name": card.player.display_name, "position": card.player.position.value, "rating": card.player.rating,
                            "starts": bool(club.prospect_starts), **looks(club.owner_id, PROSPECT)})
            cards[key] = card
    # ... and his graduate: frozen at his peak, a regular candidate for the XI.
    grad_contract = await _active_contract(db, club.owner_id, GRADUATE)
    if grad_contract is None or grad_contract.club_id == club.id:
        card = await prospect_service.engine_card(db, club.owner_id, config, prospect_service.GRADUATE)
        if card is not None:
            key = f"graduate:{club.owner_id}"
            entries.append({"key": key, "kind": "graduate", "ref": club.owner_id, "user_id": club.owner_id, "subject": GRADUATE,
                            "name": card.player.display_name, "position": card.player.position.value, "rating": card.player.rating,
                            **looks(club.owner_id, GRADUATE)})
            cards[key] = card
    users = await _users(db, [c.user_id for c in contracts])
    for c in contracts:
        if c.user_id == club.owner_id:
            continue
        card = await _subject_card(db, c.user_id, _subject(c), config)
        if card is None:
            continue
        key = f"live:{c.id}"
        entries.append({"key": key, "kind": "live", "ref": c.id, "user_id": c.user_id, "owner_name": _name(users.get(c.user_id)),
                        "name": card.player.display_name, "position": card.player.position.value, "rating": card.player.rating,
                        "loan": c.kind == "loan", "subject": _subject(c), "role": (c.terms or {}).get("role"),
                        **looks(c.user_id, _subject(c))})
        cards[key] = card
    npcs = await _npcs(db, club.id)
    players = {p.id: p for p in (await db.execute(select(Player).where(Player.id.in_({n.player_id for n in npcs} or {0})))).scalars().all()}
    for n in npcs:
        p = players.get(n.player_id)
        if p is None:
            continue
        entries.append({"key": f"npc:{n.id}", "kind": "npc", "ref": n.id, "player_id": p.id, "name": p.display_name,
                        "position": p.position.value, "rating": p.rating, "loan": n.kind == "loan", "auto": n.auto,
                        "photo": p.image_path})
    # «Филиал академии»: the alumni at their age's rating this season.
    for al in await filial.club_alumni(db, club.id, season_key(datetime.now(timezone.utc))):
        entries.append(filial.entry(al, season_key(datetime.now(timezone.utc)), config))
    return entries, cards


def pick_xi(entries: list[dict], club_name: str, filler_rating: int, formation: str = DEFAULT_FORMATION) -> tuple[list[dict], list[dict]]:
    """The formation's XI: the owner's own player and his academy card always
    start (at the best free slot of their line), then the strongest of the
    rest (ideal position first); the others sit on the bench; empty slots
    get academy kids."""
    slots = get_formation_slots(tactics.clean_formation(formation))
    taken: dict[str, dict] = {}
    bench = []
    priority = {"own": 0, "academy": 1}

    def rank(x: dict) -> int:
        # The prospect always starts only when the owner said so.
        return 1 if x["kind"] == "prospect" and x.get("starts") else priority.get(x["kind"], 2)

    # .get: academy kids frozen into season state before they carried a key.
    for e in sorted(entries, key=lambda x: (rank(x), -x["rating"], x.get("key", ""))):
        position = Position(e["position"])
        free = [s for s in slots if s.category == _category(position) and s.code not in taken]
        ideal = [s for s in free if on_ideal_position(position, s.ideal_position)]
        slot = (ideal or free or [None])[0]
        if slot is None:
            bench.append(e)
        else:
            taken[slot.code] = {**e, "slot": slot.code}
    for n, slot in enumerate(s for s in slots if s.code not in taken):
        taken[slot.code] = _filler(club_name, slot, filler_rating, n)
    return [taken[s.code] for s in slots], bench


def matchday_bench(bench: list[dict], size: int) -> list[dict]:
    """The substitutes of a match: the best of each line first (a keeper, a
    defender, …), then the strongest of the rest; the others are not in the
    matchday squad."""
    ranked = sorted(bench, key=lambda e: (-e["rating"], e.get("key", "")))
    picked: list[dict] = []
    for line in ("GK", "DEF", "MID", "FWD"):
        best = next((e for e in ranked if _category(Position(e["position"])) == line), None)
        if best is not None:
            picked.append(best)
    picked += [e for e in ranked if e not in picked]
    return picked[:max(0, size)]


def _avg(xi: list[dict]) -> int:
    return round(sum(p["rating"] for p in xi) / len(xi)) if xi else 50


def _division_rating(division: int, config) -> int:
    return _pick(config.manager_division_rating, division - 1, 62)


async def squad_view(db: AsyncSession, club: ManagerClub, config) -> dict:
    entries, _ = await build_pool(db, club, config)
    filler = _division_rating(club.division, config) - FILLER_GAP
    # The head coach picks the formation (the president has no tactics), as on match day.
    boss = await coach.coach_of(db, club)
    formation = coach.formation_of(boss, entries, tactics.clean_formation(club.formation), tactics.FORMATIONS,
                                   lambda f: _avg(pick_xi(entries, club.name, filler, f)[0]))
    xi, bench = pick_xi(entries, club.name, filler, formation)
    contracts = {c.id: c for c in await _contracts(db, club.id)}
    for p in (*xi, *bench):
        if p["kind"] == "live":
            p["value"] = live_value(p["rating"], contracts.get(p["ref"]), config)  # form at the club counts
        elif p["kind"] != "kid":
            p["value"] = value_of(p["rating"], config)
    fc = finance.cfg(config)
    size = int(fc["bench_size"])
    subs = matchday_bench(bench, size)
    # The matchday substitutes first, then the ones left out of the squad.
    bench = [*({**p, "sub": True} for p in subs), *(p for p in bench if p not in subs)]
    return {"xi": xi, "bench": bench, "rating": _avg(xi), "kids": sum(1 for p in xi if p["kind"] == "kid"),
            "formation": formation, "bench_size": size,
            "subs_max": int(fc["subs_max"]), "sub_from": int((fc["sub_minutes"] or [60])[0])}


# What a frozen season roster keeps of an entry (no pictures, no engine cards).
ROSTER_KEYS = ("key", "kind", "ref", "user_id", "player_id", "name", "position", "rating", "loan", "auto", "subject", "starts")


def _engine_for(entry: dict, cards: dict, index: int, i: int, club_name: str, line: str, mods: dict, config):
    mine = cards.get(entry.get("key")) if entry["kind"] in ("own", "live", "prospect", "graduate") else None
    if mine is not None:
        card = _engine_card(mine, config)
        card.boosts = getattr(mine, "boosts", None)
        card.player.rating = tactics.apply(card.player.rating, line, mods)
        return card
    player = SimpleNamespace(
        display_name=entry["name"], position=Position(entry["position"]), rating=tactics.apply(entry["rating"], line, mods),
        rarity=Rarity.common, club=club_name, country="", attack_rating=None, defense_rating=None,
    )
    return _EngineCard(id=-(500_000 + index * 100 + i + 1), player_id=entry.get("player_id") or 0, player=player)


def _side_from(xi: list[dict], cards: dict, index: int, club_name: str, formation: str, mods: dict, config,
               tired: int = 0, fresh: frozenset = frozenset()):
    """Engine side with the neutral engine tactics; the club's own tactics
    are already in the ratings (`mods`, manager_tactics.modifiers). `tired`
    % comes off everyone but the `fresh` (substitutes' keys); a substitute
    keeps his own engine id (`_n`)."""
    slots = {s.code: s for s in get_formation_slots(tactics.clean_formation(formation))}
    with_slots = []
    for i, p in enumerate(xi):
        card = _engine_for(p, cards, index, p.get("_n", i), club_name, slots[p["slot"]].category, mods, config)
        if tired and p.get("key") not in fresh:
            card.player.rating = max(1, card.player.rating * (100 - tired) // 100)
        if p.get("pain"):  # «через боль»
            card.player.rating = max(1, card.player.rating * (100 - int(p["pain"])) // 100)
        with_slots.append((card, slots[p["slot"]]))
    side = build_side(with_slots, tactics.ENGINE_MENTALITY, tactics.ENGINE_PLAYSTYLE)
    lineup = [
        {"club_card_id": c.id, "player_id": c.player_id, "name": c.player.display_name, "rating": c.player.rating,
         "position": c.player.position.value, "category": slot.category, **({"skill": c.skill} if c.skill else {}),
         **({"boosts": c.boosts} if getattr(c, "boosts", None) else {})}
        for c, slot in with_slots
    ]
    return side, lineup


class _Subs(tournament_match_engine.MatchController):
    """A league match phase by phase: from each of `sub_minutes` the starters
    are `tired_pct` % down, and each side's coach brings on the bench player
    who beats a tired starter of his line by the most (one a window, at most
    `subs_max`)."""

    def __init__(self, specs: dict, config):
        fc = finance.cfg(config)
        self.specs, self.config = specs, config
        self.minutes = [int(m) for m in fc["sub_minutes"]]
        self.tired = [int(t) for t in fc["tired_pct"]] or [0]
        # A coach's character moves his windows and adds substitutions (manager_coach.sub_rules).
        self.windows = {k: sorted(int(m) for m in (sp.get("minutes") or self.minutes)) for k, sp in specs.items()}
        self.max = {k: int(sp["subs_max"]) if sp.get("subs_max") is not None else int(fc["subs_max"]) for k, sp in specs.items()}
        self.next = {k: 0 for k in specs}
        self.step = -1
        self.on = {k: [dict(p) for p in sp["xi"]] for k, sp in specs.items()}
        self.bench = {k: [{**dict(p), "_n": 11 + j} for j, p in enumerate(sp.get("bench") or [])] for k, sp in specs.items()}
        self.fresh: dict[str, set] = {k: set() for k in specs}
        self.subs: list[dict] = []
        self.built = {k: self._build(k) for k in specs}
        self.first = {k: list(self.built[k][1]) for k in specs}

    def _tired(self) -> int:
        return 0 if self.step < 0 else self.tired[min(self.step, len(self.tired) - 1)]

    def _build(self, k: str):
        sp = self.specs[k]
        return _side_from(self.on[k], sp["cards"], sp["index"], sp["name"], sp["formation"], sp["mods"], self.config,
                          tired=self._tired(), fresh=frozenset(self.fresh[k]))

    def _sub(self, k: str, minute: int) -> list[dict]:
        if sum(1 for x in self.subs if x["side"] == k) >= self.max[k] or not self.bench[k]:
            return []
        keep = (100 - self._tired()) / 100
        best = None
        for i, p in enumerate(self.on[k]):
            if p.get("key") in self.fresh[k]:
                continue
            line = _category(Position(p["position"]))
            for b in self.bench[k]:
                gain = b["rating"] - p["rating"] * keep
                if _category(Position(b["position"])) == line and gain > 0 and (best is None or gain > best[0]):
                    best = (gain, i, b)
        if best is None:
            return []
        _gain, i, b = best
        out = self.on[k][i]
        self.bench[k].remove(b)
        self.on[k][i] = {**b, "slot": out["slot"]}
        self.fresh[k].add(b.get("key"))
        self.subs.append({"side": k, "minute": minute, "in": b["name"], "out": out["name"]})
        return [{"minute": minute, "event_type": "substitution", "team": k,
                 "payload": {"in": b["name"], "out": out["name"]}, "description": f"🔄 {b['name']} вместо {out['name']}"}]

    def before_phase(self, minute: int, score_a: int, score_b: int) -> tuple:
        events: list[dict] = []
        moved = False
        while self.step + 1 < len(self.minutes) and minute >= self.minutes[self.step + 1]:
            self.step += 1
            moved = True
        for k in self.specs:
            windows = self.windows[k]
            while self.next[k] < len(windows) and minute >= windows[self.next[k]]:
                self.next[k] += 1
                made = self._sub(k, minute)
                events += made
                moved = moved or bool(made)
        if moved:
            self.built = {k: self._build(k) for k in self.specs}
        (sa, la), (sb, lb) = self.built["a"], self.built["b"]
        return sa, sb, la, lb, events

    def played(self, k: str) -> list[tuple[dict, dict]]:
        """(entry, engine lineup card) of everyone who played: the starters,
        then the substitutes who came on."""
        pairs = list(zip(self.specs[k]["xi"], self.first[k]))
        final = self._build(k)[1]
        pairs += [(p, card) for p, card in zip(self.on[k], final) if p.get("key") in self.fresh[k]]
        return pairs


# --- club ------------------------------------------------------------------------------

def _clean_name(name: str) -> str:
    name = " ".join((name or "").split())
    if not NAME_MIN <= len(name) <= NAME_MAX:
        raise ConflictError(f"Название клуба — от {NAME_MIN} до {NAME_MAX} символов")
    return name


async def found_club(db: AsyncSession, user: User, name: str, now: Optional[datetime] = None) -> dict:
    config = await get_config(db)
    _enabled(config)
    now = now or datetime.now(timezone.utc)
    name = _clean_name(name)
    locked = await wallet_service.lock_user_for_update(db, user.id)
    if await _owned_club(db, user.id):
        raise ConflictError("У тебя уже есть клуб")
    if await my_player_service.get_my_player(db, user.id) is None:
        raise ConflictError("Сначала создай «Моего игрока»")
    if _level(locked, config) < config.manager_min_level:
        raise ConflictError(f"Клуб можно основать с {config.manager_min_level} уровня «Моего игрока»")
    if locked.is_trade_banned:
        raise ForbiddenError("Тебе закрыты выплаты другим игрокам — клуб основать нельзя")
    if reason := await trade_guard_service.give_block_reason(db, locked, config):
        raise ConflictError(f"Клуб платит зарплаты другим игрокам, поэтому для него действуют правила обменов. {reason}")
    division = entry_division(config)
    club = ManagerClub(owner_id=user.id, name=name, division=division, best_division=division, budget=0, look={})
    db.add(club)
    await db.flush()
    await _grant_budget(db, club, season_key(now), config)
    if config.manager_found_cost > 0:
        await wallet_service.debit_coins(
            db, locked, config.manager_found_cost, TransactionType.manager_club_found, f"Основание клуба «{name}»",
            related_object_type=RELATED, related_object_id=club.id,
        )
    await db.commit()
    return await get_view(db, user, now)


async def update_club(
    db: AsyncSession, user: User, name: Optional[str], formation: Optional[str], style: Optional[str],
    academy_card_id: Optional[int] = None, clear_academy: bool = False, academy_slot: int = 1,
    coach_auto: Optional[bool] = None, prospect_starts: Optional[bool] = None,
) -> dict:
    """Name, the academy cards of the slots and «the prospect always starts»
    (only between seasons). Tactics belong to the head coach (manager_coach)."""
    club = await _owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("У тебя нет клуба")
    if name is not None:
        club.name = _clean_name(name)
    if formation is not None or style is not None or coach_auto is not None:
        raise ConflictError("Тактику ставит главный тренер — схему, стиль и установку выбирает он")
    if academy_card_id is not None or clear_academy:
        config = await get_config(db)
        ids = academy_ids(club, config)
        if not 1 <= academy_slot <= len(ids):
            raise ConflictError(f"Игроков академии в составе — не больше {len(ids)}")
        await _ensure_window(db, club)
        if clear_academy:
            ids[academy_slot - 1] = None
        else:
            card = (await db.execute(
                select(UserCard).options(selectinload(UserCard.player)).where(UserCard.id == academy_card_id)
            )).scalar_one_or_none()
            if card is None or card.owner_id != user.id or card.player is None or card.player.path_talent_code is None:
                raise ConflictError("Это не карточка твоей «Академии»")
            # The same card in the other slot moves here.
            ids = [None if i == card.id else i for i in ids]
            ids[academy_slot - 1] = card.id
        club.academy_card_id = ids[0]
        data = staff.office(club)
        if len(ids) > 1 and ids[1]:
            data["academy2"] = ids[1]
        else:
            data.pop("academy2", None)
        staff.save(club, data)
    if prospect_starts is not None:
        await _ensure_window(db, club)
        club.prospect_starts = bool(prospect_starts)
    await db.commit()
    return await get_view(db, user)


# --- users' players: offers & transfers ------------------------------------------------------

async def _live_count(db: AsyncSession, club_id: int, owner_id: int) -> int:
    rows = await _contracts(db, club_id, ("active", "offered"))
    return sum(1 for c in rows if c.user_id != owner_id and c.kind != RENEW)


async def _squad_size(db: AsyncSession, club: ManagerClub) -> int:
    alumni = await filial.count(db, club.id, season_key(datetime.now(timezone.utc)))  # «Филиал академии»
    return await _live_count(db, club.id, club.owner_id) + len(await _npcs(db, club.id)) + alumni


async def make_offer(
    db: AsyncSession, user: User, target_id: int, wage: int, seasons: int, fee: int = 0, kind: Optional[str] = None,
    subject: str = PLAYER,
) -> dict:
    """Sign a free agent, or offer another club a transfer / a season loan
    for its player (fee in euros to its budget) — with the player's terms
    (coins per season). `subject`: the user's «Мой игрок» or his
    «Воспитанник Академии» (the user answers for either)."""
    from app.services.friend_service import friend_ids

    config = await get_config(db)
    _enabled(config)
    if subject not in SUBJECTS:
        raise ConflictError("Неизвестный игрок")
    if target_id == user.id:
        raise ConflictError("Твой «Мой игрок» и так играет за твой клуб" if subject == PLAYER
                            else "Твой выпускник и так играет за твой клуб" if subject == GRADUATE
                            else "Твой воспитанник и так играет за твой клуб")
    club = await _owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    await _ensure_window(db, club)
    await finance.ensure_can_transfer(db, club)
    target = await wallet_service.lock_user_for_update(db, target_id)
    mp = await _person(db, target_id, subject, config)
    if mp is None or target.is_banned:
        raise NotFoundError("Игрок не найден")
    if subject == PLAYER and _level(target, config) < config.manager_min_level:
        raise ConflictError(f"Подписывать можно игроков с {config.manager_min_level} уровня")
    if not mp.eligible:
        raise ConflictError("Воспитанник ещё мал для взрослого клуба")
    current = await _active_contract(db, target_id, subject)
    if current is not None and current.club_id == club.id:
        raise ConflictError("Он уже играет за тебя")
    # An owner's own «Мой игрок» without a contract is a free agent for everyone else.
    seller = await db.get(ManagerClub, current.club_id) if current else None
    kind = kind or ("sign" if current is None else "transfer")
    if current is None:
        if kind != "sign":
            raise ConflictError("Игрок свободен — ему можно просто предложить контракт")
        fee = 0
        if not mp.market_open and target_id not in set(await friend_ids(db, user.id)):
            raise ConflictError("Игрок не ищет клуб — предложить контракт можно только другу")
    else:
        if kind not in ("transfer", "loan"):
            raise ConflictError("Игрок в клубе — его можно купить или взять в аренду")
        if current.kind == "loan":
            raise ConflictError("Игрок в аренде — подожди, пока он вернётся в свой клуб")
        await _ensure_window(db, seller, f"Клуб «{seller.name}»")
        value = live_value(mp.rating, current, config, mp.value_pct)
        low, high = (value // 2, value * 3) if kind == "transfer" else (0, value)
        if not low <= fee <= high:
            raise ConflictError(f"Сумма {'трансфера' if kind == 'transfer' else 'аренды'} — от {money(low)} до {money(high)}")
        if kind == "loan":
            seasons = 1
    if seasons not in CONTRACT_SEASONS:
        raise ConflictError("Контракт — на 1, 2 или 3 сезона")
    wage = int(wage)
    if not 0 <= wage <= _wage_max(subject, config):
        raise ConflictError(f"Зарплата — от 0 до {_wage_max(subject, config)} монет за сезон")
    if target.is_trade_banned and wage > 0:
        raise ConflictError("Этому игроку нельзя платить зарплату — только контракт за 0")
    pending = await _contracts(db, club.id, ("offered",))
    if any(c.user_id == target_id and _subject(c) == subject for c in pending):
        raise ConflictError("Этому игроку уже отправлено предложение")
    if await _live_count(db, club.id, club.owner_id) >= config.manager_max_live:
        raise ConflictError(f"В клубе не больше {config.manager_max_live} игроков других пользователей вместе с предложениями")
    if await _squad_size(db, club) >= config.manager_squad_max:
        raise ConflictError(f"В заявке не больше {config.manager_squad_max} игроков")
    need = fee + wage_eur(wage, config)
    reserved = await start_bill(db, club, config)
    if need > club.budget - reserved:
        raise ConflictError(_short_of(need, club.budget, reserved))
    # «Отступные»: a fee at the release clause of his contract — his club can't say no.
    release = int((current.terms or {}).get("release") or 0) if current is not None else 0
    by_clause = kind == "transfer" and release > 0 and fee >= release
    contract = ManagerContract(
        club_id=club.id, user_id=target_id, subject=subject, kind=kind, status="offered", fee=fee, wage=wage,
        seasons_total=seasons, seasons_left=seasons, club_agreed=current is None or by_clause,
        from_contract_id=current.id if current else None,
    )
    db.add(contract)
    await db.flush()
    from app.services import manager_talks as talks  # «Переговоры»: the player answers, or bargains

    await talks.open_player(db, club, contract, live_value(mp.rating, current, config, mp.value_pct),
                            _wage_max(subject, config), config)
    terms = f"{wage} монет за сезон, {seasons} сез."
    await notify(
        db, target_id, NotificationType.manager_event, f"«{club.name}» хочет тебя ✍️",
        f"{_name(user)} предлагает {mp.name} " + ({"sign": "контракт", "transfer": "переход", "loan": "аренду"}[kind]) + f": {terms}",
        related_object_type=RELATED, related_object_id=club.id,
    )
    if seller is not None:
        await notify(
            db, seller.owner_id, NotificationType.manager_event, f"Запрос на {mp.name} 💰",
            (f"«{club.name}» заплатил отступные {money(fee)} — клуб не может отказать, решает игрок" if by_clause else
             f"«{club.name}» предлагает {money(fee)} за {'переход' if kind == 'transfer' else 'аренду на сезон'}"),
            related_object_type=RELATED, related_object_id=seller.id,
        )
    await db.commit()
    return await get_view(db, user)


def money(eur: int) -> str:
    """€4,5 млн / €800 тыс."""
    if abs(eur) >= 1_000_000:
        return f"€{eur / 1_000_000:.1f}".rstrip("0").rstrip(".").replace(".", ",") + " млн"
    if abs(eur) >= 1_000:
        return f"€{round(eur / 1000)} тыс"
    return f"€{eur}"


async def cancel_offer(db: AsyncSession, user: User, contract_id: int) -> dict:
    club = await _owned_club(db, user.id, lock=True)
    contract = await db.get(ManagerContract, contract_id)
    if club is None or contract is None or contract.club_id != club.id:
        raise NotFoundError("Предложение не найдено")
    if contract.status != "offered":
        raise ConflictError("Предложение уже неактуально")
    contract.status = "cancelled"
    contract.decided_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_view(db, user)


async def renew_offer(db: AsyncSession, user: User, contract_id: int, wage: int, seasons: int) -> dict:
    """The club offers its user's player a new contract: `seasons` from now
    (not shorter than what is left) at a new wage. Only the player answers;
    the club's consent is the offer itself."""
    config = await get_config(db)
    _enabled(config)
    club = await _owned_club(db, user.id, lock=True)
    contract = await db.get(ManagerContract, contract_id)
    if club is None or contract is None or contract.club_id != club.id or contract.status != "active":
        raise NotFoundError("Контракт не найден")
    if contract.kind == "loan":
        raise ConflictError("Игрок в аренде — новый контракт ему предлагает его клуб")
    if seasons not in CONTRACT_SEASONS:
        raise ConflictError("Контракт — на 1, 2 или 3 сезона")
    if seasons < contract.seasons_left:
        raise ConflictError(f"У него ещё {contract.seasons_left} сез. — новый контракт не короче")
    wage = int(wage)
    if not 0 <= wage <= _wage_max(_subject(contract), config):
        raise ConflictError(f"Зарплата — от 0 до {_wage_max(_subject(contract), config)} монет за сезон")
    if seasons == contract.seasons_left and wage == contract.wage:
        raise ConflictError("Это те же условия — измени срок или зарплату")
    target = await wallet_service.lock_user_for_update(db, contract.user_id)
    if target.is_trade_banned and wage > 0:
        raise ConflictError("Этому игроку нельзя платить зарплату — только контракт за 0")
    pending = await _contracts(db, club.id, ("offered",))
    if any(c.kind == RENEW and c.from_contract_id == contract.id for c in pending):
        raise ConflictError("Новый контракт уже предложен — дождись ответа или отзови")
    # The next season start pays the new wage instead of the old one (or at
    # all, when the old contract runs out with this season).
    old = wage_eur(min(contract.wage, config.manager_live_wage_max), config) if contract.seasons_left > 0 else 0
    need = max(0, wage_eur(wage, config) - old)
    reserved = await start_bill(db, club, config)
    if need > club.budget - reserved:
        raise ConflictError(_short_of(need, club.budget, reserved))
    db.add(ManagerContract(
        club_id=club.id, user_id=contract.user_id, subject=_subject(contract), kind=RENEW, status="offered", fee=0, wage=wage,
        seasons_total=seasons, seasons_left=seasons, club_agreed=True, from_contract_id=contract.id,
    ))
    await db.flush()
    await notify(
        db, contract.user_id, NotificationType.manager_event, f"«{club.name}» предлагает новый контракт ✍️",
        f"{wage} монет за сезон, {seasons} сез. (сейчас {contract.wage} монет, осталось {contract.seasons_left} сез.)",
        related_object_type=RELATED, related_object_id=club.id,
    )
    manager_budget.act(club, await finance.upcoming_key(db, datetime.now(timezone.utc)))
    await db.commit()
    return await get_view(db, user)


async def _answer_renew(db: AsyncSession, user: User, found: ManagerContract, accept: bool) -> dict:
    """The player takes or turns down his club's new contract."""
    if found.user_id != user.id:
        raise NotFoundError("Предложение не найдено")
    club = (await _lock_clubs(db, [found.club_id]))[found.club_id]
    offer = (await db.execute(
        select(ManagerContract).where(ManagerContract.id == found.id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()
    if offer.status != "offered":
        raise ConflictError("Предложение уже неактуально")
    parent = (await db.execute(
        select(ManagerContract).where(ManagerContract.id == offer.from_contract_id).with_for_update()
        .execution_options(populate_existing=True)
    )).scalar_one_or_none() if offer.from_contract_id else None
    now = datetime.now(timezone.utc)
    offer.decided_at = now
    mp = await _person(db, user.id, _subject(offer), await get_config(db))
    name = mp.name if mp else _name(user)
    if not accept:
        offer.status = "declined"
        await notify(db, club.owner_id, NotificationType.manager_event, f"{name}: отказ",
                     f"{name} не стал подписывать новый контракт с «{club.name}»",
                     related_object_type=RELATED, related_object_id=club.id)
        await db.commit()
        return await get_view(db, user)
    if parent is None or parent.status != "active" or parent.club_id != club.id:
        offer.status = "cancelled"
        await db.commit()
        raise ConflictError("Контракт уже закончился — предложение неактуально")
    if user.is_trade_banned and offer.wage > 0:
        raise ConflictError("Тебе нельзя получать зарплату от других игроков")
    config = await get_config(db)
    old = wage_eur(min(parent.wage, config.manager_live_wage_max), config) if parent.seasons_left > 0 else 0
    need = max(0, wage_eur(offer.wage, config) - old)
    if need > club.budget - await start_bill(db, club, config):
        raise ConflictError(f"У «{club.name}» не хватает свободного бюджета на новую зарплату")
    parent.seasons_total += max(0, offer.seasons_left - parent.seasons_left)
    parent.seasons_left = max(parent.seasons_left, offer.seasons_left)
    parent.wage = offer.wage
    offer.status = "accepted"
    await notify(db, club.owner_id, NotificationType.manager_event, f"{name} продлил контракт ✍️",
                 f"«{club.name}»: {parent.wage} монет за сезон, ещё {parent.seasons_left} сез.",
                 related_object_type=RELATED, related_object_id=club.id)
    await db.commit()
    return await get_view(db, user)


async def _close_talks(db: AsyncSession, contract_id: int, status: str) -> None:
    """The offer is decided: its «Переговоры» end too."""
    from app.models.manager_club import ManagerNegotiation

    for n in (await db.execute(select(ManagerNegotiation).where(
            ManagerNegotiation.subject == "player", ManagerNegotiation.ref_id == contract_id,
            ManagerNegotiation.status == "open"))).scalars().all():
        n.status = status
        n.version += 1


async def respond_offer(db: AsyncSession, user: User, contract_id: int, accept: bool, commit: bool = True) -> dict:
    """The player answers, or — for a transfer/loan — the selling club's
    owner. Both yes → the deal is done."""
    config = await get_config(db)
    found = await db.get(ManagerContract, contract_id)
    if found is None:
        raise NotFoundError("Предложение не найдено")
    if found.kind == RENEW:
        return await _answer_renew(db, user, found, accept)
    parent = await db.get(ManagerContract, found.from_contract_id) if found.from_contract_id else None
    clubs = await _lock_clubs(db, [found.club_id, parent.club_id if parent else None])
    buyer = clubs[found.club_id]
    seller = clubs.get(parent.club_id) if parent else None
    as_player = found.user_id == user.id
    as_seller = seller is not None and seller.owner_id == user.id
    if not as_player and not as_seller:
        raise NotFoundError("Предложение не найдено")
    player_user = await wallet_service.lock_user_for_update(db, found.user_id)
    contract = (await db.execute(
        select(ManagerContract).where(ManagerContract.id == contract_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()
    if contract.status != "offered":
        raise ConflictError("Предложение уже неактуально")
    now = datetime.now(timezone.utc)
    mp = await _person(db, contract.user_id, _subject(contract), config)
    player_name = mp.name if mp else _name(player_user)
    if not accept:
        contract.status = "declined"
        contract.decided_at = now
        await _close_talks(db, contract.id, "walked")
        who = player_name if as_player else f"«{seller.name}»"
        await notify(
            db, buyer.owner_id, NotificationType.manager_event, f"{who}: отказ",
            f"Сделка по {player_name} с «{buyer.name}» не состоялась", related_object_type=RELATED, related_object_id=buyer.id,
        )
        if not commit:
            await db.flush()
            return {}
        await db.commit()
        return await get_view(db, user)
    if as_seller:
        contract.club_agreed = True
    if as_player:
        contract.player_agreed = True
        await _close_talks(db, contract.id, "agreed")
    if not (contract.club_agreed and contract.player_agreed):
        if as_seller:
            await notify(
                db, buyer.owner_id, NotificationType.manager_event, f"«{seller.name}» согласен ✅",
                f"Клуб отпускает {player_name}. Осталось согласие игрока", related_object_type=RELATED, related_object_id=buyer.id,
            )
            await notify(
                db, contract.user_id, NotificationType.manager_event, f"Твой клуб согласен на переход в «{buyer.name}»",
                "Решение за тобой", related_object_type=RELATED, related_object_id=buyer.id,
            )
        if not commit:
            await db.flush()
            return {}
        await db.commit()
        return await get_view(db, user)
    await _execute(db, contract, buyer, seller, parent, player_user, player_name, config, now)
    if not commit:
        await db.flush()
        return {}
    await db.commit()
    return await get_view(db, user)


async def _execute(db, contract, buyer, seller, parent, player_user, player_name, config, now) -> None:
    _enabled(config)
    await _ensure_window(db, buyer, f"Клуб «{buyer.name}»")
    if seller is not None:
        await _ensure_window(db, seller, f"Клуб «{seller.name}»")
        if parent is None or parent.status != "active" or parent.club_id != seller.id:
            raise ConflictError("Игрок уже не в том клубе — сделка неактуальна")
    elif await _active_contract(db, contract.user_id, _subject(contract)):
        raise ConflictError("У игрока уже есть клуб")
    if player_user.is_trade_banned and contract.wage > 0:
        raise ConflictError("Этому игроку нельзя получать зарплату от других игроков")
    await finance.ensure_can_transfer(db, buyer)
    # Checked again now: the buyer may have spent since the offer.
    need = contract.fee + wage_eur(min(contract.wage, config.manager_live_wage_max), config)
    if need > buyer.budget - await start_bill(db, buyer, config):
        raise ConflictError(f"У «{buyer.name}» не хватает свободного бюджета на сделку (сумма + зарплата за сезон)")
    if contract.fee:
        key = await finance.upcoming_key(db, now)
        await finance.book(db, buyer, "transfer_out", -contract.fee, key, note=player_name)
        await finance.book(db, seller, "transfer_in", contract.fee, key, note=player_name)
    if parent is not None:
        parent.status = "on_loan" if contract.kind == "loan" else "ended"
        parent.decided_at = now
    contract.status = "active"
    contract.decided_at = now
    contract.club_agreed = True
    mp = await _youth_locked(db, contract.user_id, _subject(contract))
    if mp is not None:
        mp.market_open = False
    for other in (await db.execute(
        select(ManagerContract).where(ManagerContract.user_id == contract.user_id, ManagerContract.subject == _subject(contract),
                                      ManagerContract.status == "offered", ManagerContract.id != contract.id)
    )).scalars().all():
        other.status = "declined"
        other.decided_at = now
    who = await _live_who(db, contract.user_id, _subject(contract))
    await _move(db, buyer, "in", contract.kind, who, now, fee=contract.fee, other=seller.name if seller else None)
    if seller is not None:
        await _move(db, seller, "out", "sold" if contract.kind == "transfer" else "loaned_out", who, now,
                    fee=contract.fee, other=buyer.name)
    if contract.kind != "loan" and who.get("rating"):  # «Презентация звезды»
        await show.star_signed(db, buyer, who.get("who") or player_name, int(who["rating"]), who.get("position"),
                               value_of(int(who["rating"]), config), await finance.upcoming_key(db, now), config)
    await _close_talks(db, contract.id, "agreed")
    what = {"sign": "подписал контракт с", "transfer": "перешёл в", "loan": "ушёл в аренду в"}[contract.kind]
    text = f"{player_name} {what} «{buyer.name}»" + (f" за {money(contract.fee)}" if contract.fee else "")
    for target in {buyer.owner_id, contract.user_id, *([seller.owner_id] if seller else [])}:
        await notify(db, target, NotificationType.manager_event, "Here we go! ✍️", text,
                     related_object_type="manager_contract", related_object_id=contract.id)


async def graduation_block(db: AsyncSession, user_id: int) -> Optional[str]:
    """Why the user's prospect can't graduate right now: his club, the club
    he plays for or the club of the graduate who retires is in a running
    league (the XIs are frozen there) — wait for the transfer window."""
    clubs = []
    own = await _owned_club(db, user_id)
    if own is not None:
        clubs.append(own)
    for subject in YOUTH:
        contract = await _active_contract(db, user_id, subject)
        if contract is not None:
            clubs.append(await db.get(ManagerClub, contract.club_id))
    for club in clubs:
        if club is not None and club.league_id and await is_playing(db, club):
            return f"Выпускной — в трансферное окно: «{club.name}» доигрывает сезон"
    return None


async def on_graduation(db: AsyncSession, user_id: int, retired: bool, now: datetime, carry: bool = True) -> None:
    """`retired`: the old graduate leaves his clubs, his offers are
    cancelled (called before his row retires, so the log names him).
    `carry`: the prospect who just graduated keeps his contracts (subject
    "graduate", same club and terms). The caller commits."""
    if retired:
        for c in (await db.execute(
            select(ManagerContract).where(ManagerContract.user_id == user_id, ManagerContract.subject == GRADUATE,
                                          ManagerContract.status.in_(("active", "offered", "on_loan")))
            .with_for_update().execution_options(populate_existing=True)
        )).scalars().all():
            if c.status == "offered":
                c.status = "cancelled"
                c.decided_at = now
            else:
                await _close_contract(db, c, now)
    if not carry:
        return
    for c in (await db.execute(
        select(ManagerContract).where(ManagerContract.user_id == user_id, ManagerContract.subject == PROSPECT,
                                      ManagerContract.status.in_(("active", "offered", "on_loan")))
        .with_for_update().execution_options(populate_existing=True)
    )).scalars().all():
        c.subject = GRADUATE


async def end_contract(db: AsyncSession, user: User, contract_id: int) -> dict:
    """The player leaves or the club releases him — not during a season.
    Ending a loan sends him back to his club."""
    found = await db.get(ManagerContract, contract_id)
    if found is None:
        raise NotFoundError("Контракт не найден")
    clubs = await _lock_clubs(db, [found.club_id])
    club = clubs[found.club_id]
    contract = (await db.execute(
        select(ManagerContract).where(ManagerContract.id == contract_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one()
    is_owner = club.owner_id == user.id
    if not is_owner and contract.user_id != user.id:
        raise ForbiddenError("Это не твой контракт")
    if contract.status != "active":
        raise ConflictError("Контракт уже закончился")
    await _ensure_window(db, club, f"Клуб «{club.name}»")
    now = datetime.now(timezone.utc)
    await _close_contract(db, contract, now)
    other = contract.user_id if is_owner else club.owner_id
    mp = await _person(db, contract.user_id, _subject(contract), await get_config(db))
    name = mp.name if mp else "Игрок"
    await notify(
        db, other, NotificationType.manager_event,
        f"«{club.name}» отпустил {name}" if is_owner else f"{name} ушёл из «{club.name}»",
        "Контракт расторгнут", related_object_type=RELATED, related_object_id=club.id,
    )
    await db.commit()
    return await get_view(db, user)


async def _close_contract(db: AsyncSession, contract: ManagerContract, now: datetime, reason: str = "release",
                          key: Optional[str] = None) -> None:
    """`reason` goes to the transfer log: release | expired | unpaid."""
    contract.status = "ended"
    contract.decided_at = now
    for offer in (await db.execute(
        select(ManagerContract).where(ManagerContract.from_contract_id == contract.id, ManagerContract.kind == RENEW,
                                      ManagerContract.status == "offered")
    )).scalars().all():
        offer.status = "cancelled"
        offer.decided_at = now
    club = await db.get(ManagerClub, contract.club_id)
    who = await _live_who(db, contract.user_id, _subject(contract))
    parent = None
    if contract.kind == "loan" and contract.from_contract_id:
        parent = (await db.execute(
            select(ManagerContract).where(ManagerContract.id == contract.from_contract_id).with_for_update()
            .execution_options(populate_existing=True)
        )).scalar_one_or_none()
        if parent is not None and parent.status == "on_loan":
            parent.status = "active" if parent.seasons_left > 0 else "ended"
            parent.decided_at = now
    home = await db.get(ManagerClub, parent.club_id) if parent is not None and parent.status == "active" else None
    if club is not None and contract.user_id != club.owner_id:
        await _move(db, club, "out", "loan_back" if home else reason, who, now, other=home.name if home else None, key=key)
    if home is not None:
        await _move(db, home, "in", "loan_back", who, now, other=club.name if club else None, key=key)


async def _live_who(db: AsyncSession, user_id: int, subject: str = PLAYER) -> dict:
    """A user's player for the transfer log: name, position, rating."""
    mp = await _person(db, user_id, subject, await get_config(db))
    if mp is None:
        return {"who": _name(await db.get(User, user_id))}
    return {"who": mp.name, "position": mp.position.value, "rating": mp.rating}


def _npc_who(player: Optional[Player]) -> dict:
    if player is None:
        return {"who": "Футболист"}
    return {"who": player.display_name, "position": player.position.value, "rating": player.rating}


async def _move_key(db: AsyncSession, club: ManagerClub, now: datetime) -> str:
    """The season a move is for: the running league's, else the coming one."""
    if club.league_id:
        league = await db.get(ManagerLeague, club.league_id)
        if league is not None and league.status == "active":
            return league.season_key
    key = season_key(now)
    # This week's preseason is over (its season may not be drawn yet): the window is for the next one.
    if now >= preseason_end(now, await get_config(db)) or await db.get(ManagerSeason, key) is not None:
        key = season_key(week_start(now) + timedelta(days=7))
    return key


async def _move(db: AsyncSession, club: ManagerClub, direction: str, kind: str, who: dict, now: datetime,
                fee: int = 0, other: Optional[str] = None, key: Optional[str] = None) -> None:
    db.add(ManagerMove(
        club_id=club.id, season_key=key or await _move_key(db, club, now), direction=direction, kind=kind,
        who=str(who.get("who") or "Игрок")[:64], position=who.get("position"), rating=who.get("rating"),
        fee=max(0, int(fee)), other_club=(other or None) and other[:32], created_at=now,
    ))


MOVES_SHOWN = 60


async def moves(db: AsyncSession, user: User) -> dict:
    """The club's transfer log, the newest first, with the window's totals."""
    club = await _owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    rows = (await db.execute(
        select(ManagerMove).where(ManagerMove.club_id == club.id).order_by(ManagerMove.id.desc()).limit(MOVES_SHOWN)
    )).scalars().all()
    key = await _move_key(db, club, datetime.now(timezone.utc))
    window = [m for m in rows if m.season_key == key]
    return {
        "season_key": key,
        "spent": sum(m.fee for m in window if m.direction == "in"),
        "earned": sum(m.fee for m in window if m.direction == "out"),
        "came": sum(1 for m in window if m.direction == "in" and m.kind != "extend"),  # an extension is no new player
        "left": sum(1 for m in window if m.direction == "out"),
        "moves": [
            {"id": m.id, "season_key": m.season_key, "direction": m.direction, "kind": m.kind, "who": m.who,
             "position": m.position, "rating": m.rating, "fee": m.fee, "other_club": m.other_club,
             "at": ensure_aware(m.created_at).isoformat()}
            for m in rows
        ],
    }


async def set_market(db: AsyncSession, user: User, open_: bool, subject: str = PLAYER) -> dict:
    """«Ищу клуб» for the user's «Мой игрок» or his «Воспитанник Академии»."""
    if subject not in SUBJECTS:
        raise ConflictError("Неизвестный игрок")
    mp = await _youth_locked(db, user.id, subject)
    if mp is None:
        raise ConflictError("Сначала создай «Моего игрока»" if subject == PLAYER
                            else "Выпускника ещё нет" if subject == GRADUATE else "Сначала создай воспитанника")
    if open_ and subject == PROSPECT and not prospect_service.can_play_clubs(mp, prospect_service.cfg(await get_config(db))):
        raise ConflictError("Воспитанник ещё мал для взрослого клуба")
    if open_ and await _active_contract(db, user.id, subject):
        raise ConflictError("Ты уже в клубе — уйти можно в предсезонку" if subject == PLAYER
                            else "Он уже в клубе — уйти можно в предсезонку")
    mp.market_open = open_
    await db.commit()
    return await get_view(db, user)


# --- catalog footballers ----------------------------------------------------------------------

async def _taken_players(db: AsyncSession) -> dict[int, int]:
    return {pid: cid for pid, cid in (await db.execute(
        select(ManagerNpc.player_id, ManagerNpc.club_id).where(ManagerNpc.status == "active")
    )).all()}


async def wage_bill(db: AsyncSession, club: ManagerClub, config, snap: Optional[dict] = None) -> int:
    """What the next season start takes for wages of the squad already
    signed (the same sums `_prepare_club` pays). Deals in the window spend
    only the budget above it — otherwise the start can't pay and players leave."""
    snap = snap or await base_snapshot(db, club.owner_id, config)
    live = sum(wage_eur(min(c.wage, config.manager_live_wage_max), config)
               for c in await _contracts(db, club.id) if c.seasons_left > 0)
    wage_pct = _pct(config.manager_division_wage_pct, club.division)
    npcs = sum(n.wage * wage_pct // 100 * (100 - snap["discount_pct"]) // 100
               for n in await _npcs(db, club.id) if n.seasons_left > 0)
    alumni = await filial.wage_total(db, club, season_key(datetime.now(timezone.utc)), snap, config)
    return live + npcs + alumni + await staff.wages(db, club.id) + await coaches.wage_reserved(db, club, config)


async def start_bill(db: AsyncSession, club: ManagerClub, config, snap: Optional[dict] = None) -> int:
    """All the next season start takes: the squad's wages and a loan due."""
    return await wage_bill(db, club, config, snap) + await finance.loan_due(db, club)


def _short_of(need: int, budget: int, reserved: int) -> str:
    return (f"Не хватает бюджета: нужно {money(need)} (сумма + зарплата за сезон), свободно {money(max(0, budget - reserved))}"
            + (f" — ещё {money(reserved)} отложено на старт сезона (зарплаты, кредит)" if reserved else ""))


CATALOG_PAGE = 40


async def _farm_loan_cut(db: AsyncSession, club: ManagerClub, now: Optional[datetime] = None) -> int:
    """A farm club for the coming season and the staff's scout make loans cheaper."""
    farm = await finance.farm_for(db, club.id, await finance.upcoming_key(db, now or datetime.now(timezone.utc)))
    scout = (await base_snapshot(db, club.owner_id, await get_config(db))).get("scout_pct", 0)
    return min(90, int((farm or {}).get("loan_cut_pct", 0)) + int(scout))


def affordable_rating(budget: int, deal: str, config, division: Optional[int], discount_pct: int, loan_cut_pct: int = 0) -> int:
    """The highest rating whose price (the fee + a season's wage) fits the
    budget; 0 when nobody does. Prices only grow with the rating."""
    best = 0
    for rating in range(1, 100):
        terms = npc_terms(rating, config, division, discount_pct, loan_cut_pct)
        if (terms["value"] if deal == "buy" else terms["loan_fee"]) + terms["wage_now"] > budget:
            break
        best = rating
    return best


async def npc_catalog(
    db: AsyncSession, user: User, line: Optional[str], query: Optional[str], offset: int = 0,
    afford: Optional[str] = None, sort: str = "rating", free_only: bool = False,
) -> dict:
    """The game's footballers with their prices for this club. `afford`
    ("loan" / "buy") keeps only those the club's budget pays for, `sort`
    "cheap" starts from the weakest, `free_only` hides those other clubs hold."""
    config = await get_config(db)
    mine = await _owned_club(db, user.id)
    discount = (await base_snapshot(db, mine.owner_id, config))["discount_pct"] if mine else 0
    loan_cut = await _farm_loan_cut(db, mine) if mine else 0
    taken = await _taken_players(db)
    stmt = select(Player).where(Player.is_active.is_(True), Player.path_talent_code.is_(None))
    if line in LINES:
        stmt = stmt.where(Player.position.in_(CATEGORY_POSITIONS[line]))
    if query:
        stmt = stmt.where(Player.display_name.ilike(f"%{query.strip()[:40]}%"))
    max_rating = None
    if afford in ("loan", "buy") and mine:
        max_rating = affordable_rating(mine.budget - await start_bill(db, mine, config), afford, config, mine.division, discount, loan_cut)
        stmt = stmt.where(Player.rating <= max_rating)
    if free_only and taken:
        stmt = stmt.where(Player.id.notin_(list(taken)))
    order = (Player.rating.asc(), Player.id) if sort == "cheap" else (Player.rating.desc(), Player.id)
    rows = (await db.execute(stmt.order_by(*order).offset(max(0, offset)).limit(CATALOG_PAGE + 1))).scalars().all()
    more = len(rows) > CATALOG_PAGE
    rows = rows[:CATALOG_PAGE]
    club_names = {c.id: c.name for c in (await db.execute(
        select(ManagerClub).where(ManagerClub.id.in_(set(taken.values()) or {0}))
    )).scalars().all()}
    return {"max_rating": max_rating, "more": more, "players": [
        {"player_id": p.id, "name": p.display_name, "position": p.position.value, "rating": p.rating, "club": p.club,
         "country": p.country, **npc_terms(p.rating, config, mine.division if mine else None, discount, loan_cut),
         "taken_by": club_names.get(taken[p.id]) if p.id in taken else None,
         "mine": bool(mine and taken.get(p.id) == mine.id)}
        for p in rows
    ]}


async def sign_npc(db: AsyncSession, user: User, player_id: int, kind: str, seasons: int = 1,
                   wage_base: Optional[int] = None, signing: int = 0, commit: bool = True,
                   bonuses: Optional[dict] = None) -> dict:
    """Buy (1-3 seasons) or loan (one season) a catalog footballer. From
    «Переговоры» (manager_talks) come the agreed base wage and the agent's
    fee; without them he signs at his asking wage (a loan's with the premium)."""
    config = await get_config(db)
    _enabled(config)
    if kind not in ("buy", "loan"):
        raise ConflictError("Купить или взять в аренду")
    seasons = 1 if kind == "loan" else seasons
    if seasons not in CONTRACT_SEASONS:
        raise ConflictError("Контракт — на 1, 2 или 3 сезона")
    club = await _owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    await _ensure_window(db, club)
    await finance.ensure_can_transfer(db, club)
    player = await db.get(Player, player_id)
    if player is None or not player.is_active or player.path_talent_code is not None:
        raise NotFoundError("Футболист не найден")
    if player_id in await _taken_players(db):
        raise ConflictError("Он уже играет за другой клуб")
    if person_key(player) in await _npc_persons(db, club.id):
        raise ConflictError(f"{player.display_name} уже есть в твоей заявке — один футболист только раз")
    if await _squad_size(db, club) >= config.manager_squad_max:
        raise ConflictError(f"В заявке не больше {config.manager_squad_max} игроков")
    snap = await base_snapshot(db, club.owner_id, config)
    terms = npc_terms(player.rating, config, club.division, snap["discount_pct"], await _farm_loan_cut(db, club))
    fee = terms["value"] if kind == "buy" else terms["loan_fee"]
    base = int(wage_base) if wage_base else npc_base_wage(terms, kind, config)
    wage_now = base * _pct(config.manager_division_wage_pct, club.division) // 100 * (100 - max(0, min(90, snap["discount_pct"]))) // 100
    signing = max(0, int(signing))
    reserved = await start_bill(db, club, config, snap)
    if fee + signing + wage_now > club.budget - reserved:
        raise ConflictError(_short_of(fee + signing + wage_now, club.budget, reserved))
    key = await finance.upcoming_key(db, datetime.now(timezone.utc))
    await finance.book(db, club, "npc_buy" if kind == "buy" else "npc_loan", -fee, key, note=player.display_name)
    if signing:
        await finance.book(db, club, "agent_fee", -signing, key, note=player.display_name)
    try:
        async with db.begin_nested():
            db.add(ManagerNpc(club_id=club.id, player_id=player.id, kind=kind, fee=fee, wage=base, seasons_left=seasons,
                              terms={k: int(v) for k, v in (bonuses or {}).items() if int(v or 0) > 0} or None))
    except IntegrityError:
        raise ConflictError("Его только что забрал другой клуб")
    await _move(db, club, "in", kind, _npc_who(player), datetime.now(timezone.utc), fee=fee)
    manager_budget.act(club, key)
    if kind == "buy":  # a star bought for good gets his presentation at the stadium
        await show.star_signed(db, club, player.display_name, player.rating, player.position.value, terms["value"], key, config,
                               photo=player.image_path)
    if not commit:
        await db.flush()
        return {}
    await db.commit()
    return await get_view(db, user)


async def extend_npc(db: AsyncSession, user: User, npc_id: int, seasons: int = 1) -> dict:
    """Keep a catalog footballer: a bought one gets a contract of `seasons`
    from now (not shorter than what is left); a loan — one more season for
    a new loan fee (an automatic loan becomes the club's own choice)."""
    config = await get_config(db)
    _enabled(config)
    club = await _owned_club(db, user.id, lock=True)
    npc = await db.get(ManagerNpc, npc_id)
    if club is None or npc is None or npc.club_id != club.id or npc.status != "active":
        raise NotFoundError("Футболист не найден")
    await _ensure_window(db, club)
    await finance.ensure_can_transfer(db, club)
    player = await db.get(Player, npc.player_id)
    if player is None:
        raise NotFoundError("Футболист не найден")
    if npc.kind == "loan":
        seasons = 1
        if npc.seasons_left >= 1:
            raise ConflictError("Аренда и так на весь следующий сезон")
    elif seasons not in CONTRACT_SEASONS:
        raise ConflictError("Контракт — на 1, 2 или 3 сезона")
    elif seasons <= npc.seasons_left:
        raise ConflictError(f"У него ещё {npc.seasons_left} сез. — новый контракт должен быть длиннее")
    snap = await base_snapshot(db, club.owner_id, config)
    terms = npc_terms(player.rating, config, club.division, snap["discount_pct"], await _farm_loan_cut(db, club))
    fee = terms["loan_fee"] if npc.kind == "loan" else 0
    # A contract that ran out is not in the next start's wages yet.
    need = fee + (terms["wage_now"] if npc.seasons_left <= 0 else 0)
    reserved = await start_bill(db, club, config, snap)
    if need > club.budget - reserved:
        raise ConflictError(_short_of(need, club.budget, reserved))
    now = datetime.now(timezone.utc)
    if fee:
        await finance.book(db, club, "npc_loan", -fee, await finance.upcoming_key(db, now), note=player.display_name)
        npc.fee = fee
    npc.seasons_left = seasons
    npc.auto = False
    await _move(db, club, "in", "extend", _npc_who(player), now, fee=fee)
    manager_budget.act(club, await finance.upcoming_key(db, now))
    await db.commit()
    return await get_view(db, user)


async def release_npc(db: AsyncSession, user: User, npc_id: int) -> dict:
    """Sell a bought footballer back (config.manager_sell_back_pct of his
    value) or end a loan early (no refund)."""
    config = await get_config(db)
    club = await _owned_club(db, user.id, lock=True)
    npc = await db.get(ManagerNpc, npc_id)
    if club is None or npc is None or npc.club_id != club.id or npc.status != "active":
        raise NotFoundError("Футболист не найден")
    await _ensure_window(db, club)
    player = await db.get(Player, npc.player_id)
    refund = await sell_back_of(db, npc, player.rating, config) if npc.kind == "buy" and player else 0
    if refund:
        await finance.book(db, club, "npc_sale", refund, await finance.upcoming_key(db, datetime.now(timezone.utc)),
                           note=player.display_name)
    npc.status = "ended"
    npc.ended_at = datetime.now(timezone.utc)
    await _move(db, club, "out", "sold" if npc.kind == "buy" else "release", _npc_who(player), npc.ended_at, fee=refund)
    await db.commit()
    return await get_view(db, user)


async def value_trends(db: AsyncSession, user_ids, current: dict[int, int]) -> dict[int, Optional[int]]:
    """% change of each value against the last recorded season start."""
    if not user_ids:
        return {}
    last: dict[int, int] = {}
    rows = (await db.execute(
        select(ManagerValueHistory).where(ManagerValueHistory.user_id.in_(set(user_ids)))
        .order_by(ManagerValueHistory.user_id, ManagerValueHistory.season_key.desc())
    )).scalars().all()
    for r in rows:
        last.setdefault(r.user_id, r.value)
    return {uid: (round((current[uid] - last[uid]) * 100 / last[uid]) if last.get(uid) else None) for uid in current}


async def market(db: AsyncSession, user: User) -> dict:
    """Users' players: free agents («Ищу клуб»), friends without a club and
    players of other clubs (transfer or loan)."""
    from app.services.friend_service import friend_ids

    config = await get_config(db)
    friends = set(await friend_ids(db, user.id))
    all_active = (await db.execute(select(ManagerContract).where(ManagerContract.status == "active"))).scalars().all()
    contracts = {c.user_id: c for c in all_active if _subject(c) == PLAYER}
    youth_contracts = {(c.user_id, _subject(c)): c for c in all_active if _subject(c) in YOUTH}
    clubs = {c.id: c for c in (await db.execute(
        select(ManagerClub).where(ManagerClub.id.in_({c.club_id for c in all_active} or {0}))
    )).scalars().all()}
    rows = (await db.execute(
        select(MyPlayer, User).join(User, User.id == MyPlayer.user_id)
        .where((MyPlayer.market_open.is_(True)) | (MyPlayer.user_id.in_((friends | set(contracts)) or {0})),
               MyPlayer.user_id != user.id, User.is_banned.is_(False))
    )).all()
    mine = await _owned_club(db, user.id)
    sent = await _contracts(db, mine.id, ("offered",)) if mine else []
    offered = {c.user_id for c in sent if _subject(c) == PLAYER}
    out = []
    for mp, u in rows:
        level = _level(u, config)
        if level < config.manager_min_level:
            continue
        c = contracts.get(mp.user_id)
        club = clubs.get(c.club_id) if c else None
        if club is not None and mine is not None and club.id == mine.id:
            continue
        rating = my_player_service.rating_of(mp, config)
        out.append({
            "user_id": mp.user_id, "player_name": mp.name, "owner_name": _name(u), "position": mp.position.value,
            "rating": rating, "level": level, "value": live_value(rating, c, config), "is_friend": mp.user_id in friends,
            "looking": bool(mp.market_open), "offered": mp.user_id in offered,
            "club": {"name": club.name, "seasons_left": c.seasons_left, "on_loan": c.kind == "loan", "division": club.division}
            if club else None,
        })
    trends = await value_trends(db, [p["user_id"] for p in out], {p["user_id"]: p["value"] for p in out})
    for p in out:
        p["trend_pct"] = trends.get(p["user_id"])
        p["subject"] = PLAYER
    # «Воспитанники Академии»: looking for a club, friends' ones and those at other clubs.
    pc = prospect_service.cfg(config)
    if pc["enabled"]:
        offered_youth = {(c.user_id, _subject(c)) for c in sent if _subject(c) in YOUTH}
        today = local_today()
        for pr, u in (await db.execute(
            select(AcademyProspect, User).join(User, User.id == AcademyProspect.user_id)
            .where((AcademyProspect.market_open.is_(True))
                   | (AcademyProspect.user_id.in_((friends | {uid for uid, _ in youth_contracts}) or {0})),
                   AcademyProspect.status.in_([_STATUS[s] for s in YOUTH]),
                   AcademyProspect.user_id != user.id, User.is_banned.is_(False))
        )).all():
            subject = GRADUATE if pr.status == prospect_service.GRADUATE else PROSPECT
            if not prospect_service.can_play_clubs(pr, pc, today):
                continue
            c = youth_contracts.get((pr.user_id, subject))
            if c is None and not pr.market_open and pr.user_id not in friends:
                continue
            club = clubs.get(c.club_id) if c else None
            if club is not None and mine is not None and club.id == mine.id:
                continue
            rating = prospect_service.club_rating(pr, pc, today)
            value = live_value(rating, c, config, prospect_service.value_pct(pr))
            out.append({
                "user_id": pr.user_id, "subject": subject, "player_name": pr.name, "owner_name": _name(u),
                "position": pr.position.value, "rating": rating, "level": None,
                "age": prospect_service.age_of(prospect_service.age_days(pr, today), pc),
                "value": value, "is_friend": pr.user_id in friends,
                "looking": bool(pr.market_open), "offered": (pr.user_id, subject) in offered_youth,
                "trend_pct": youth_trend(pr, value),
                "club": {"name": club.name, "seasons_left": c.seasons_left, "on_loan": c.kind == "loan", "division": club.division}
                if club else None,
            })
    out.sort(key=lambda p: (p["club"] is not None, not p["is_friend"], -p["rating"], p["user_id"]))
    return {"players": out[:80]}


# --- season start ------------------------------------------------------------------------

async def _expire(db: AsyncSession, club: ManagerClub, now: datetime, key: Optional[str] = None) -> None:
    """Contracts and footballers whose seasons ran out leave (loans go back)."""
    for c in await _contracts(db, club.id):
        if c.seasons_left <= 0:
            await _close_contract(db, c, now, "expired", key)
            await notify(
                db, c.user_id, NotificationType.manager_event, f"Контракт с «{club.name}» закончился",
                f"{c.matches_played} матчей, ⚽ {c.goals}, заработано {c.earned} монет. Ты снова свободен",
                related_object_type=RELATED, related_object_id=club.id,
            )
    for c in await _contracts(db, club.id, ("on_loan",)):
        if c.seasons_left <= 0:
            c.status = "ended"
            c.decided_at = now
    for n in await _npcs(db, club.id):
        if n.seasons_left <= 0:
            n.status = "ended"
            n.ended_at = now
            await _move(db, club, "out", "expired", _npc_who(await db.get(Player, n.player_id)), now, key=key)


async def _prepare_club(db: AsyncSession, club: ManagerClub, key: str, now: datetime, taken: set[int], pool_by_line, config) -> dict:
    """Season start for one (locked) club: expiries, grant, wages,
    automatic signings, the frozen XI. Returns the team entry."""
    await _expire(db, club, now, key)
    await _grant_budget(db, club, key, config)
    snap = await base_snapshot(db, club.owner_id, config)
    assistant_note = await perks.assistant_season_start(db, club, key, snap, config)  # «Аналитик» / «Помощник»: a forgotten sponsor
    money_state = await finance.season_start(db, club, key, snap, config)
    await exchange.bonds_start(db, club, key)
    await exchange.season_open(db, club, key, config)  # a listed club is re-valued
    notes = list(money_state.pop("notes", [])) + ([assistant_note] if assistant_note else [])
    farm = await finance.farm_for(db, club.id, key) or {}
    for c in await _contracts(db, club.id):
        wage = min(c.wage, config.manager_live_wage_max)
        cost = wage_eur(wage, config)
        if cost > club.budget:
            await _close_contract(db, c, now, "unpaid", key)
            notes.append("не хватило бюджета на зарплату — контракт с игроком расторгнут")
            await notify(db, c.user_id, NotificationType.manager_event, f"«{club.name}» не смог платить",
                         "Клуб не выплатил зарплату — контракт расторгнут, ты свободен",
                         related_object_type=RELATED, related_object_id=club.id)
            continue
        if wage > 0:
            await finance.book(db, club, "wages", -cost, key)
            c.earned += wage
            locked = await wallet_service.lock_user_for_update(db, c.user_id)
            await wallet_service.credit_coins(
                db, locked, wage, TransactionType.manager_salary, f"Зарплата в «{club.name}» за сезон",
                related_object_type=RELATED, related_object_id=club.id,
            )
        c.seasons_left -= 1
    for c in await _contracts(db, club.id, ("on_loan",)):
        c.seasons_left -= 1
    wage_pct = _pct(config.manager_division_wage_pct, club.division)
    for n in await _npcs(db, club.id):
        pay = n.wage * wage_pct // 100 * (100 - snap["discount_pct"]) // 100
        if pay > club.budget:
            # A bought one is sold back, not lost with the fee paid for him.
            player = await db.get(Player, n.player_id)
            refund = await sell_back_of(db, n, player.rating, config) if n.kind == "buy" and player else 0
            if refund:
                await finance.book(db, club, "npc_sale", refund, key, note=player.display_name)
            n.status = "ended"
            n.ended_at = now
            await _move(db, club, "out", "unpaid", _npc_who(player), now, fee=refund, key=key)
            notes.append(f"{player.display_name if player else 'футболисту'}: не хватило на зарплату — ушёл"
                         + (f", выкуп {money(refund)} в бюджет" if refund else ""))
            continue
        await finance.book(db, club, "wages", -pay, key)
        n.seasons_left -= 1
    notes += await filial.pay_wages(db, club, key, snap, config, now)  # «Филиал академии»
    notes += await coaches.season_start(db, club, key, config)  # the head coach: contract, wage, promises
    notes += await staff.pay(db, club, key, config)  # «Штаб президента»
    target = _division_rating(club.division, config)
    # A farm club's kids are stronger (up to the division's own rating).
    filler = target - max(0, FILLER_GAP - int(farm.get("kid_bonus", 0)))
    entries, _ = await build_pool(db, club, config)
    xi, _bench = pick_xi(entries, club.name, filler, club.formation)
    signed = 0
    slots = {s.code: s for s in get_formation_slots(tactics.clean_formation(club.formation))}
    persons = await _npc_persons(db, club.id)
    for i, p in enumerate(xi):
        if p["kind"] != "kid":
            continue
        slot = slots[p["slot"]]
        options = [pl for pl in pool_by_line.get(slot.category, [])
                   if pl.id not in taken and person_key(pl) not in persons and abs(pl.rating - target) <= AUTO_RANGE]
        options.sort(key=lambda pl: (not on_ideal_position(pl.position, slot.ideal_position), abs(pl.rating - target), pl.id))
        for pl in options[:6]:
            terms = npc_terms(pl.rating, config, club.division, snap["discount_pct"], int(farm.get("loan_cut_pct", 0)))
            cost = terms["loan_fee"] + terms["wage_now"]
            if cost > club.budget:
                continue
            await finance.book(db, club, "npc_loan", -terms["loan_fee"], key, note=pl.display_name)
            await finance.book(db, club, "wages", -terms["wage_now"], key)
            taken.add(pl.id)
            persons.add(person_key(pl))
            npc = ManagerNpc(club_id=club.id, player_id=pl.id, kind="loan", fee=terms["loan_fee"], wage=terms["wage"],
                             seasons_left=0, auto=True)
            db.add(npc)
            await db.flush()
            await _move(db, club, "in", "auto", _npc_who(pl), now, fee=terms["loan_fee"], key=key)
            xi[i] = {"slot": slot.code, "key": f"npc:{npc.id}", "kind": "npc", "ref": npc.id, "player_id": pl.id,
                     "name": pl.display_name, "position": pl.position.value, "rating": pl.rating, "loan": True, "auto": True}
            entries.append(xi[i])
            signed += 1
            break
    if signed:
        notes.append(f"система взяла в аренду {signed} футбол.")
    kids = sum(1 for p in xi if p["kind"] == "kid")
    if kids:
        notes.append(f"{kids} мест заняли воспитанники")
    # The season roster is frozen (no trading during a season); the XI is
    # picked from it every round with the club's formation of that moment.
    roster = [{k: e[k] for k in ROSTER_KEYS if k in e} for e in entries]
    dress = await dressing.season_start(db, club, entries, key, config)  # «Раздевалка»: the favourite, a boycott
    await scout_net.season_start(db, club, key, config)  # «Сеть скаутов»: the retainers, a dossier from each
    arena = await stadium.season_start(db, club, key, config)  # «Стадион по секциям»: the built sections' effects
    return {"club": club, "xi": [{k: p[k] for k in (*ROSTER_KEYS, "slot") if k in p} for p in xi], "roster": roster,
            "filler": filler, "rating": _avg(xi), "notes": notes, "base": snap, "finance": money_state, "dressing": dress, "stadium": arena}


def _bot_team(index: int, club: dict) -> dict:
    rng = random.Random(pcc._seed(f"manager-bot:{club['key']}"))
    return {
        "index": index, "club_id": None, "owner_id": None, "owner_name": None, "key": club["key"], "name": club["name"],
        "rating": club["rating"], "players": club["squad"], "formation": "4-3-3", "style": rng.choice(tactics.STYLES),
    }


def youth_trend(p, value: int) -> Optional[int]:
    """% change of a prospect's / graduate's value against the last
    recorded season start (academy_prospects.value_history)."""
    history = dict(p.value_history or {})
    if not history:
        return None
    last = history[max(history)]
    return round((value - last) * 100 / last) if last else None


async def _record_values(db: AsyncSession, key: str, config) -> None:
    """Every «Мой игрок»'s value at the season start (the ▲/▼ trend); the
    prospects' and graduates' go into their own rows."""
    pc = prospect_service.cfg(config)
    today = local_today()
    youth_contracts = {(c.user_id, _subject(c)): c for c in (await db.execute(
        select(ManagerContract).where(ManagerContract.status == "active", ManagerContract.subject.in_(YOUTH))
    )).scalars().all()}
    for pr in (await db.execute(select(AcademyProspect).where(
        AcademyProspect.status.in_([_STATUS[s] for s in YOUTH])
    ))).scalars().all():
        if key in (pr.value_history or {}) or not prospect_service.can_play_clubs(pr, pc, today):
            continue
        subject = GRADUATE if pr.status == prospect_service.GRADUATE else PROSPECT
        history = dict(pr.value_history or {})
        history[key] = live_value(prospect_service.club_rating(pr, pc, today), youth_contracts.get((pr.user_id, subject)), config,
                                  prospect_service.value_pct(pr))
        pr.value_history = dict(sorted(history.items())[-8:])
    done = set((await db.execute(select(ManagerValueHistory.user_id).where(ManagerValueHistory.season_key == key))).scalars().all())
    contracts = {c.user_id: c for c in (await db.execute(
        select(ManagerContract).where(ManagerContract.status == "active", ManagerContract.subject == PLAYER)
    )).scalars().all()}
    for mp in (await db.execute(select(MyPlayer))).scalars().all():
        if mp.user_id in done:
            continue
        rating = my_player_service.rating_of(mp, config)
        db.add(ManagerValueHistory(user_id=mp.user_id, season_key=key, value=live_value(rating, contracts.get(mp.user_id), config),
                                   rating=rating))


async def ensure_season(db: AsyncSession, now: Optional[datetime] = None) -> bool:
    """Starts this week's season once its preseason is over. True if it
    started now."""
    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    if not config.manager_enabled or now < preseason_end(now, config):
        return False
    key = season_key(now)
    if await db.get(ManagerSeason, key) is not None:
        return False
    await pcc.prepare(db, config)  # commits — before any lock
    # In UTC: SQLite compares timestamps as text, so a local-offset bound
    # would let clubs founded after the preseason into this season.
    starts = preseason_end(now, config).astimezone(timezone.utc)
    club_ids = (await db.execute(
        select(ManagerClub.id).where(ManagerClub.created_at < starts).order_by(ManagerClub.id)
    )).scalars().all()
    try:
        async with db.begin_nested():
            db.add(ManagerSeason(key=key, started_at=now, depth=depth_of(config)))
    except IntegrityError:
        return False
    size = league_size(config)
    schedule = season_schedule(max(now, starts), config)
    clubs = await _lock_clubs(db, club_ids)
    taken = set(await _taken_players(db))
    pool_by_line: dict[str, list[Player]] = {}
    for p in (await db.execute(
        select(Player).where(Player.is_active.is_(True), Player.path_talent_code.is_(None)).order_by(Player.rating.desc(), Player.id)
    )).scalars().all():
        pool_by_line.setdefault(_category(p.position), []).append(p)
    await loans.return_due(db, clubs, key, config)  # «Аренда молодых»: last season's loans come home first
    prepared = [await _prepare_club(db, club, key, now, taken, pool_by_line, config) for club in clubs.values()]
    catalog = await pcc.club_catalog(db, config)
    owners = await _users(db, [p["club"].owner_id for p in prepared])
    # «Карьера тренера»: a club whose user-coach plays it there takes its results
    # from that career league — no presidents' league for it this season.
    in_career: set[int] = set()
    for p in prepared:
        link = await manager_career.link_at_season_start(db, p["club"], key)
        if link is not None:
            in_career.add(p["club"].id)
            p["club"].league_id = None
            team = {k: p[k] for k in ("base", "finance", "dressing", "stadium") if k in p}
            manager_career.save_link(p["club"], {**link, "team": team, "rating": p["rating"]})
            await notify(
                db, p["club"].owner_id, NotificationType.manager_event, f"«{p['club'].name}»: сезон начался ⚽",
                f"Тренер ведёт клуб в «Карьере тренера»: матчи и таблица — там, итоги и аналитика — здесь"
                + (f". {'; '.join(p['notes'])}" if p["notes"] else ""),
                related_object_type=RELATED, related_object_id=p["club"].id,
            )
    for division in sorted({p["club"].division for p in prepared if p["club"].id not in in_career}):
        group_all = sorted((p for p in prepared if p["club"].division == division and p["club"].id not in in_career),
                           key=lambda p: (-p["rating"], p["club"].id))
        for start in range(0, len(group_all), size):
            group = group_all[start:start + size]
            teams = []
            for p in group:
                club = p["club"]
                teams.append({
                    "index": len(teams), "club_id": club.id, "owner_id": club.owner_id,
                    "owner_name": _name(owners.get(club.owner_id)), "key": f"mc:{club.id}", "name": club.name,
                    "rating": p["rating"], "players": None, "xi": p["xi"], "roster": p["roster"], "filler": p["filler"],
                    "base": p["base"], "finance": p["finance"], "dressing": p.get("dressing") or {}, "stadium": p.get("stadium") or {},
                })
            names = {t["name"] for t in teams}
            # Bots as strong as the league's own clubs — not the division's «ideal».
            target = round(sum(t["rating"] for t in teams) / len(teams))
            bots = sorted((c for c in catalog if c["name"] not in names), key=lambda c: (abs(c["rating"] - target), c["key"]))
            for bot in bots[: size - len(teams)]:
                teams.append(_bot_team(len(teams), bot))
            while len(teams) < size:
                filler = pcc.academy_fillers({"key": f"mgr:{key}:{division}:{start}:{len(teams)}", "rating": target,
                                              "league": None, "level": None},
                                             1, {t["name"] for t in teams}, config)[0]
                teams.append(_bot_team(len(teams), filler))
            league = ManagerLeague(season_key=key, division=division, status="active", started_at=now, state={
                "teams": teams, "fixtures": circle_round_robin(size), "schedule": schedule,
                "results": [], "players": {},
            })
            db.add(league)
            await db.flush()
            first = ensure_aware(datetime.fromisoformat(schedule[0])).astimezone(app_timezone())
            for p in group:
                club = p["club"]
                club.league_id = league.id
                await notify(
                    db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: сезон начался ⚽",
                    f"{division_name(division)}, {rounds_of(config)} туров, первый — {first.strftime('%d.%m %H:%M')}"
                    + (f". {'; '.join(p['notes'])}" if p["notes"] else ""),
                    related_object_type=RELATED, related_object_id=club.id,
                )
    await cup.create(db, key, starts, [p["club"] for p in prepared], config)  # «Кубок менеджеров» of the season
    await euro.create(db, key, starts, prepared, config)  # «Еврокубок»: the strongest clubs across the divisions
    await _record_values(db, key, config)
    await db.commit()
    return True


# --- rounds ------------------------------------------------------------------------------

async def _lock_league(db: AsyncSession, league_id: int) -> ManagerLeague:
    league = (await db.execute(
        select(ManagerLeague).where(ManagerLeague.id == league_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if league is None:
        raise NotFoundError("Лига не найдена")
    return league


def _goal_events(match, lineups: dict[str, list[dict]]) -> list[dict]:
    names = {side: {p["club_card_id"]: p["name"] for p in lineup} for side, lineup in lineups.items()}
    out = []
    for e in match.event_log:
        if e.get("event_type") != "goal":
            continue
        side = e.get("team")
        shooter = (e.get("payload") or {}).get("shooter_id")
        out.append({"team": side, "minute": e.get("minute"), "name": names.get(side, {}).get(shooter, "")})
    return out


async def _live_cards(db: AsyncSession, xi: list[dict], config) -> dict:
    cards = {}
    for p in xi:
        if p["kind"] in ("own", "live", "prospect", "graduate") and p.get("user_id"):
            card = await _subject_card(db, p["user_id"], p.get("subject") or PLAYER, config)
            if card is not None:
                cards[p["key"]] = card
    return cards


async def _play_round(db: AsyncSession, league: ManagerLeague, round_index: int, config) -> None:
    from app.services import player_career_cups as cups
    from app.services.player_career_service import _match_rating

    state = copy.deepcopy(league.state)
    teams = state["teams"]
    schedule = state.get("schedule") or []
    at = ensure_aware(datetime.fromisoformat(schedule[round_index])) if round_index < len(schedule) else datetime.now(timezone.utc)
    clubs = await _lock_clubs(db, [t["club_id"] for t in teams if t["club_id"]])
    plan: dict[int, dict] = {}
    for t in teams:
        if t["club_id"]:
            # The frozen roster, today's form of the «Мои игроки», the club's
            # formation and style of this moment (tactics may change mid-season).
            club = clubs[t["club_id"]]
            # An empty roster is a real «nobody but academy kids» squad — only
            # states frozen before rosters existed fall back to the XI.
            roster = [dict(e) for e in (t["roster"] if "roster" in t else t["xi"])]
            # The injured sit out (`state["injuries"]`: club → key → the round they are back).
            # The coach's call («через боль») keeps one in, weaker.
            hurt = (state.get("injuries") or {}).get(str(t["club_id"])) or {}
            roster = [e for e in roster if _injury_fit(hurt.get(e.get("key") or ""), round_index)]
            live = await _live_cards(db, roster, config)
            for e in roster:
                if e.get("key") in live:
                    e["rating"] = live[e["key"]].player.rating
                if int((hurt.get(e.get("key") or "") or {}).get("back", 0)) > round_index:
                    # He starts (the coach's call), weaker on the pitch (_side_from).
                    e["pain"] = int(finance._num(finance.cfg(config)["injury_play_drop_pct"]))
            filler = t.get("filler", 50) + int((t.get("base") or {}).get("academy_pts", 0))
            # «Главный тренер» runs the match day: a user-coach's own orders, else his character.
            boss = await coach.coach_of(db, club)
            trait = boss["trait"]
            formation = coach.formation_of(boss, roster, tactics.clean_formation(club.formation), tactics.FORMATIONS,
                                           lambda f, r=roster, n=club.name, fl=filler: _avg(pick_xi(r, n, fl, f)[0]))
            own_style = coach.fixed_style(boss)
            xi, bench = pick_xi(roster, club.name, filler, formation)
            t["xi"] = xi
            fc = finance.cfg(config)
            minutes, subs_max = coach.sub_rules(trait, [int(m) for m in fc["sub_minutes"]], int(fc["subs_max"]))
            subs_bench = matchday_bench(bench, int(fc["bench_size"]))
            # «Раздевалка»: the captain on the pitch, the unrest of the ones left out.
            dress_pct = await dressing.before_round(db, club, state, roster, xi, subs_bench, config)
            plan[t["index"]] = {"xi": xi, "bench": subs_bench, "cards": live, "dress_pct": dress_pct,
                                "formation": formation, "style": own_style or tactics.clean_style(club.style), "name": club.name,
                                "trait": None if own_style else trait, "minutes": minutes, "subs_max": subs_max}
            await coaches.after_round(db, club)
        else:
            plan[t["index"]] = {"xi": [{**p, "kind": "bot"} for p in t["players"]], "cards": {},
                                "formation": t.get("formation") or DEFAULT_FORMATION,
                                "style": tactics.clean_style(t.get("style")), "name": t["name"]}
    rng = random.Random(league.id * 7919 + round_index)
    results = []
    for home, away in state["fixtures"][round_index]:
        hc, ac = teams[home]["club_id"], teams[away]["club_id"]
        derby = bool(hc and ac) and rivals.is_derby(clubs[hc], clubs[ac], config)  # «Дерби»: the club's sworn rival
        specs = {}
        for idx, opp in ((home, away), (away, home)):
            p = dict(plan[idx])
            if p.get("trait"):  # the coach's style for this opponent
                p["style"] = coach.style_for(p["trait"], p["style"], plan[opp]["style"])
            mods = tactics.modifiers(p["style"], p["formation"], plan[opp]["style"], config)
            mods = finance.fatigue_mods(mods, teams[idx].get("finance") or {}, round_index)  # a preseason tour's tired legs
            if teams[idx]["club_id"]:  # «Установка на матч» and the events' form
                mods = events.match_mods(mods, clubs[teams[idx]["club_id"]], league.id, round_index, config)
                mods = staff.coach_mods(mods, teams[idx].get("base") or {}, idx == home)  # head coach, stadium / transport
                mods = dressing.match_mods(mods, p)  # «Раздевалка»: the captain, the unrest
            if idx == home and teams[idx]["club_id"]:
                mods = finance.support_mods(mods, teams[idx].get("finance") or {}, config)  # the home crowd (ticket price)
                mods = stadium.support_mods(mods, teams[idx])  # the fan sector / the roof
            specs["a" if idx == home else "b"] = {**p, "index": idx, "mods": mods}
        subs = _Subs(specs, config)
        match = tournament_match_engine.simulate_match_controlled(subs, config, teams[home]["name"], teams[away]["name"])
        played = {k: subs.played(k) for k in ("a", "b")}
        results.append({
            "home": home, "away": away, "hs": match.score_a, "as": match.score_b,
            "goals": _goal_events(match, {k: [card for _p, card in played[k]] for k in played}),
            "subs": [{"team": home if x["side"] == "a" else away, "minute": x["minute"], "in": x["in"], "out": x["out"]}
                     for x in subs.subs],
            "styles": [specs["a"]["style"], specs["b"]["style"]],
            "formations": [specs["a"]["formation"], specs["b"]["formation"]],
            **({"derby": True} if derby else {}),
        })
        for idx, side in ((home, "a"), (away, "b")):
            t = teams[idx]
            if not t["club_id"]:
                continue
            await _settle_match(db, clubs[t["club_id"]], t, played[side], match, side, idx == home, league.division,
                                at, rng, config, state, _match_rating, cups, league.season_key,
                                derby_pct=rivals.ticket_pct(derby, config))
            await _pain_after(db, clubs[t["club_id"]], plan[idx]["xi"], league, round_index, state, config)
            await _injury(db, clubs[t["club_id"]], t, plan[idx]["xi"], league, round_index, state, config,
                          events.injury_factor(clubs[t["club_id"]], league.id, round_index, config))
        if hc and ac:  # the two presidents' head-to-head
            await rivals.after_match(db, clubs[hc], clubs[ac], match.score_a, match.score_b, league.season_key, derby, config)
    state["results"].append(results)
    league.state = state
    flag_modified(league, "state")
    league.rounds_played = round_index + 1
    prices = dict((await db.execute(
        select(ManagerStock.club_id, ManagerStock.price).where(ManagerStock.club_id.in_([t["club_id"] for t in state["teams"] if t.get("club_id")]))
    )).all())
    await exchange.after_round(db, league, state)  # listed clubs' share prices follow the form
    await perks.price_alerts(db, league, prices, config)  # «Аналитика Pro»
    for club in clubs.values():
        await events.after_round(db, club, league, config)  # «События клуба» after the set rounds
        await press.after_round(db, club, league, config)  # «Пресс-конференция»
        await conflicts.after_round(db, club, league, config)  # «Конфликты в штабе»
        await _coach_after_round(db, club, league, config)  # «Главный тренер»: the next «Установка на матч»
        await assistant.after_round(db, club, league, config)  # «Помощник»: the next plan, answers left open
    if league.rounds_played >= len(state["fixtures"]):
        await _finish(db, league, config)
    elif _local_day(schedule, round_index) != _local_day(schedule, round_index + 1):
        # The day's last round: one digest (the season's last day ends with the final message).
        today = sum(1 for i in range(league.rounds_played) if _local_day(schedule, i) == _local_day(schedule, round_index))
        await _daily_digest(db, league, today)


INJURABLE = ("live", "npc", "academy", "alum")


async def _injury(db, club: ManagerClub, team: dict, xi: list[dict], league: ManagerLeague, round_index: int, state: dict,
                  config, factor: float = 1.0) -> None:
    """After a match: maybe one of the club's players is hurt — he misses a
    few rounds, the treatment costs a part of his value, the insurance of
    the season pays its share. Own «Мой игрок» is never hurt here."""
    f = finance.cfg(config)
    rng = random.Random(f"injury:{league.id}:{round_index}:{club.id}")
    if rng.random() * 100 >= finance.injury_chance(team.get("base") or {}, config) * factor:
        return
    hurt = state.setdefault("injuries", {}).setdefault(str(club.id), {})
    pool = [p for p in xi if p.get("kind") in INJURABLE and p.get("key")
            and int((hurt.get(p["key"]) or {}).get("back", 0)) <= round_index]
    if not pool:
        return
    p = rng.choice(sorted(pool, key=lambda x: x["key"]))
    low = int(finance._num(f["injury_rounds_min"], 1))
    rounds = rng.randint(low, max(low, int(finance._num(f["injury_rounds_max"], 1))))
    cost = value_of(int(p.get("rating", 50)), config) * int(finance._num(f["injury_treatment_pct"])) // 100
    cost = cost * (100 - int((team.get("base") or {}).get("villa_treat_pct", 0))) // 100  # «Моя вилла»
    record = {"name": p.get("name") or "игрок", "back": round_index + 1 + rounds, "rounds": rounds, "cost": cost,
              "value": value_of(int(p.get("rating", 50)), config), "decision": "rest"}
    hurt[p["key"]] = record
    key = league.season_key
    if cost:
        await finance.book(db, club, "injury", -cost, key, note=p.get("name"))
        cover = cost * int(finance._num((team.get("finance") or {}).get("insured_pct"))) // 100
        if cover:
            await finance.book(db, club, "insurance_in", cover, key, note=p.get("name"))
    # «Травмы» are the head coach's: a user-coach decides himself (rested till then),
    # any other coach at once by his character.
    boss = await coach.coach_of(db, club)
    record["by"] = boss.get("person")
    star = p["key"] in {x.get("key") for x in sorted(xi, key=lambda x: -int(x.get("rating", 0)))[:3]}
    if boss.get("source") == "user" and boss.get("user_id"):
        record["pending"] = True
        await notify(db, boss["user_id"], NotificationType.manager_event, f"«{club.name}»: травма — решать тебе 🩺",
                     f"{record['name']} выбыл на {rounds} тур(а): отдых, ускоренное лечение или через боль",
                     related_object_type=RELATED, related_object_id=club.id)
    else:
        await _apply_injury_call(db, club, record, coach.injury_call(boss["trait"], star, rounds), round_index + 1, key, config)
    await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: травма 🚑",
                 f"{p.get('name') or 'Игрок'} — {rounds} тур(а). Лечение {money(cost)}"
                 + (" — оплатила страховка" if (team.get("finance") or {}).get("insured_pct") else "")
                 + (f". Решает тренер {record['by']}" if record.get("pending")
                    else f". Тренер: {CALL_NAMES[record['decision']]}"),
                 related_object_type=RELATED, related_object_id=club.id)


INJURY_CALLS = ("rest", "rush", "play")
CALL_NAMES = {"rest": "отдыхает", "rush": "ускоренное лечение", "play": "играет через боль"}


def _injury_fit(record: Optional[dict], round_index: int) -> bool:
    """Plays this round: not hurt, back already, or the coach plays him through the pain."""
    return not record or int(record.get("back", 0)) <= round_index or record.get("decision") == "play"


def rush_cost(record: dict, config) -> int:
    return int(record.get("value", 0)) * int(finance._num(finance.cfg(config)["injury_rush_pct"])) // 100


def can_rush(record: dict, next_round: int, config) -> bool:
    """Earlier back only while he would still miss more than the rush saves."""
    return (record.get("decision") != "rush"
            and int(record.get("back", 0)) - int(finance._num(finance.cfg(config)["injury_rush_rounds"], 1)) > next_round)


async def _apply_injury_call(db, club: ManagerClub, record: dict, call: str, next_round: int, key: str, config) -> None:
    """The coach's call on one injury: rest (wait), rush (pay more, back
    earlier — once, final) or play (in the XI, weaker, may get worse)."""
    if record.get("decision") == "rush" and call != "rush":
        raise ConflictError("Он уже на ускоренном лечении")
    if call == "rush" and record.get("decision") != "rush":
        if not can_rush(record, next_round, config):
            raise ConflictError("Ускорять уже нечего — он скоро вернётся")
        cost = rush_cost(record, config)
        if cost:
            await finance.book(db, club, "injury", -cost, key, note=f"{record.get('name')}: ускоренное лечение")
        record["back"] = int(record["back"]) - int(finance._num(finance.cfg(config)["injury_rush_rounds"], 1))
        record["cost"] = int(record.get("cost", 0)) + cost
    record["decision"] = call
    record.pop("pending", None)


async def _pain_after(db, club: ManagerClub, xi: list[dict], league: ManagerLeague, round_index: int, state: dict, config) -> None:
    """Played through the pain: maybe it got worse — out for the longest spell."""
    hurt = (state.get("injuries") or {}).get(str(club.id)) or {}
    f = finance.cfg(config)
    for p in xi:
        record = hurt.get(p.get("key") or "")
        if not p.get("pain") or not record or record.get("decision") != "play":
            continue
        rng = random.Random(f"pain:{league.id}:{round_index}:{club.id}:{p['key']}")
        if rng.random() * 100 >= finance._num(f["injury_play_worse_pct"]):
            continue
        rounds = int(finance._num(f["injury_rounds_max"], 1))
        record.update({"back": round_index + 1 + rounds, "rounds": rounds, "decision": "rest", "worse": True})
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: травма усугубилась 🚑",
                     f"{record.get('name')} играл через боль — теперь выбыл на {rounds} тур(а)",
                     related_object_type=RELATED, related_object_id=club.id)


async def set_injury_call(db: AsyncSession, club: ManagerClub, player_key: str, call: str, by: str, config) -> None:
    """A user-coach's call on an injury of the club he coaches (the president has none)."""
    if call not in INJURY_CALLS:
        raise ConflictError("Неизвестное решение")
    league = (await db.execute(
        select(ManagerLeague).where(ManagerLeague.id == club.league_id).with_for_update().execution_options(populate_existing=True)
    )).scalar_one_or_none() if club.league_id else None
    if league is None or league.status != "active":
        raise ConflictError("Сейчас сезон не идёт")
    state = copy.deepcopy(league.state)
    record = ((state.get("injuries") or {}).get(str(club.id)) or {}).get(player_key)
    played = int(league.rounds_played or 0)
    if record is None or int(record.get("back", 0)) <= played:
        raise NotFoundError("Такой травмы нет")
    await _apply_injury_call(db, club, record, call, played, league.season_key, config)
    record["by"] = by
    league.state = state
    flag_modified(league, "state")


async def injuries_of(db: AsyncSession, club: ManagerClub) -> list[dict]:
    """The club's players out injured in its running league."""
    if not club.league_id:
        return []
    league = await db.get(ManagerLeague, club.league_id)
    if league is None or league.status != "active":
        return []
    hurt = ((league.state or {}).get("injuries") or {}).get(str(club.id)) or {}
    played = int(league.rounds_played or 0)
    config = await get_config(db)
    return [{"key": k, "name": v.get("name"), "rounds_left": int(v.get("back", 0)) - played, "cost": int(v.get("cost", 0)),
             "decision": v.get("decision", "rest"), "pending": bool(v.get("pending")), "by": v.get("by"),
             "worse": bool(v.get("worse")), "rush_cost": rush_cost(v, config), "can_rush": can_rush(v, played, config)}
            for k, v in hurt.items() if int(v.get("back", 0)) > played]


async def _settle_match(db, club, team, lineup, match, side, home, division, at, rng, config, state, match_rating, cups,
                        key: str, derby_pct: int = 100) -> None:
    own, opp = (match.score_a, match.score_b) if side == "a" else (match.score_b, match.score_a)
    income = config.manager_income_win if own > opp else config.manager_income_draw if own == opp else config.manager_income_loss
    if home:
        ticket_pct = int((team.get("finance") or {}).get("ticket_pct", 100))
        boycott = dressing.ticket_pct(team, config)  # «Раздевалка»: the fans boycott after their favourite was sold
        await finance.book(db, club, "tickets",
                           ticket_income(division, team.get("base") or {}, config) * finance.ticket_factor(ticket_pct, config) // 100
                           * boycott // 100 * derby_pct // 100 * stadium.ticket_pct(team) // 100, key)
    # The match income (unless the TV rights were sold), tour fans' tickets, the sponsor's win bonus.
    await finance.match_money(db, club, team.get("finance") or {}, key, own > opp, home, division,
                              income * _pct(config.manager_division_income_pct, division) // 100, config)
    for p, line_card in lineup:  # (entry, engine card) of everyone who played (_Subs.played)
        card_id = line_card["club_card_id"]
        goals = sum(1 for e in match.event_log if e.get("event_type") == "goal" and e.get("team") == side
                    and (e.get("payload") or {}).get("shooter_id") == card_id)
        assists = sum(1 for e in match.event_log if e.get("event_type") == "goal" and e.get("team") == side
                      and (e.get("payload") or {}).get("assist_id") == card_id)
        if p["kind"] == "npc" and goals:
            npc = await db.get(ManagerNpc, p["ref"])
            if npc is not None:
                npc.goals += goals
        if p["kind"] in ("npc", "live") and goals + assists:
            await bonuses.goal(db, club, p["kind"], p["ref"], goals + assists, key, config)
        if p["kind"] == "alum" and goals:
            alum = await db.get(ManagerAlumnus, p["ref"])
            if alum is not None:
                alum.goals += goals
        if p["kind"] not in ("own", "live", "prospect", "graduate"):
            continue
        uid = p["user_id"]
        subject = p.get("subject") or PLAYER
        line = line_card["category"]
        rating = match_rating(goals, assists, own, opp, rng, line)
        totals = state["players"].setdefault(str(uid) if subject == PLAYER else f"{subject}:{uid}", {
            "name": p["name"], "team_index": team["index"], "matches": 0, "goals": 0, "assists": 0, "rating_sum": 0.0,
        })
        totals.setdefault("line", line)  # «Сборная недели» picks by line
        totals["matches"] += 1
        totals["goals"] += goals
        totals["assists"] += assists
        totals["rating_sum"] = round(totals["rating_sum"] + rating, 2)
        if p["kind"] == "live":
            contract = await db.get(ManagerContract, p["ref"])
            if contract is not None:
                contract.matches_played += 1
                contract.goals += goals
                contract.assists += assists
        if subject in YOUTH:
            # His own XP (daily cap; a graduate only counts the match);
            # «Мой игрок»'s freshness and cups are not his.
            await prospect_service.award_manager(db, uid, goals, _STATUS[subject])
            continue
        locked = await wallet_service.lock_user_for_update(db, uid)
        my_player_service.add_xp(locked, config.manager_match_xp, config, bonus_pct=await my_player_service.xp_bonus_pct(db, uid))
        if config.manager_freshness_cost > 0:
            mp = (await db.execute(
                select(MyPlayer).where(MyPlayer.user_id == uid).with_for_update().execution_options(populate_existing=True)
            )).scalar_one_or_none()
            if mp is not None:
                fresh = my_player_service.freshness_now(mp, config, at, await my_player_service.regen_bonus(db, uid))
                my_player_service.set_freshness(mp, fresh - config.manager_freshness_cost, at)
        await cups.record_match(db, uid, at, goals, assists, rating, clean_sheet=opp == 0, line=line, won=own > opp)


def _local_day(schedule: list[str], index: int) -> Optional[date]:
    if index >= len(schedule):
        return None
    return ensure_aware(datetime.fromisoformat(schedule[index])).astimezone(app_timezone()).date()


async def _daily_digest(db: AsyncSession, league: ManagerLeague, per_day: int) -> None:
    """One evening summary for every owner instead of a message per match."""
    state = league.state
    teams = state["teams"]
    table = standings(state)
    place_of = {row["team_index"]: n for n, row in enumerate(table, start=1)}
    today = state["results"][-per_day:]
    for t in teams:
        if not t["club_id"]:
            continue
        w = d = l = 0
        for results in today:
            for m in results:
                if t["index"] not in (m["home"], m["away"]):
                    continue
                own, opp = (m["hs"], m["as"]) if m["home"] == t["index"] else (m["as"], m["hs"])
                w, d, l = (w + 1, d, l) if own > opp else (w, d + 1, l) if own == opp else (w, d, l + 1)
        await notify(
            db, t["owner_id"], NotificationType.manager_event, f"«{t['name']}»: итоги дня",
            f"Сегодня {w}-{d}-{l}, {place_of[t['index']]} место после {league.rounds_played} туров",
            related_object_type=RELATED, related_object_id=t["club_id"],
        )


async def _club_season_end(db: AsyncSession, club: ManagerClub, place: int, expected: int, division: int, key: str,
                           depth: int, config, now: datetime, where: Optional[str] = None) -> bool:
    """One (locked) club's season is over at `place`: the coach's verdict, the
    promotion bonuses, the prize, the expiries. True for the champion."""
    zone = zone_of(place, division, depth, config)
    await coaches.season_end(db, club, place, expected, zone, key, division, config)
    if zone == "up":  # «Бонус за повышение» from the contracts
        await bonuses.promotion(db, club, key, config)
    pct = _pct(config.manager_division_income_pct, division)
    places = list(config.manager_place_rewards or [])
    budgets = list(config.manager_place_budget or [])
    coins = int(places[place - 1]) * pct // 100 if place - 1 < len(places) else 0
    budget = int(budgets[place - 1]) * pct // 100 if place - 1 < len(budgets) else 0
    if coins > 0:
        locked = await wallet_service.lock_user_for_update(db, club.owner_id)
        await wallet_service.credit_coins(
            db, locked, coins, TransactionType.manager_reward, f"«Менеджер»: {place} место с «{club.name}»",
            related_object_type=RELATED, related_object_id=club.id,
        )
    await finance.book(db, club, "prize", budget, key, note=f"{place} место")
    club.seasons_played += 1
    if place == 1:
        club.titles += 1
    await _expire(db, club, now, key)
    prize = ", ".join(x for x in (f"+{coins} монет тебе" if coins else "", f"+{money(budget)} в бюджет" if budget else "") if x)
    await notify(
        db, club.owner_id, NotificationType.manager_event, f"Сезон окончен: {place} место",
        f"«{club.name}» — {place} место в {where or division_name(division)}" + (f" · {prize}" if prize else ""),
        related_object_type=RELATED, related_object_id=club.id,
    )
    return place == 1


async def _career_season_end(db: AsyncSession, key: str, config) -> dict[int, tuple]:
    """«Карьера тренера»: the clubs played there this season end at their
    place in the career table (scaled to a league of ours) — once. Their
    ranks for the pyramid."""
    from app.models.career import CareerSeason

    rank: dict[int, tuple] = {}
    size = league_size(config)
    season_row = await db.get(ManagerSeason, key)
    depth = season_row.depth if season_row else depth_of(config)
    now = datetime.now(timezone.utc)
    for club in (await db.execute(select(ManagerClub).where(ManagerClub.league_id.is_(None)))).scalars().all():
        link = manager_career.link_of(club, key)
        if link is None:
            continue
        season = await db.get(CareerSeason, link["season_id"])
        at = manager_career.place_of(season, int(link["team_index"])) if season is not None else None
        if at is None:
            continue
        place = max(1, min(size, math.ceil(at["place"] * size / max(1, at["teams"]))))
        rank[club.id] = (place, -at["points"], -at["gd"], -at["gf"])
        if link.get("settled"):
            continue
        club = (await _lock_clubs(db, [club.id]))[club.id]
        expected = max(1, math.ceil(size / 2))
        await _club_season_end(db, club, place, expected, club.division, key, depth, config, now,
                               where=f"«Карьере тренера» ({at['place']} из {at['teams']})")
        manager_career.save_link(club, {**link, "settled": True, "place": at["place"], "teams": at["teams"]})
    return rank


async def _finish(db: AsyncSession, league: ManagerLeague, config) -> None:
    state = league.state
    teams = state["teams"]
    now = datetime.now(timezone.utc)
    champion = None
    season_row = await db.get(ManagerSeason, league.season_key)
    depth = season_row.depth if season_row else 1
    for place, row in enumerate(standings(state), start=1):
        team = teams[row["team_index"]]
        if not team["club_id"]:
            continue
        club = (await _lock_clubs(db, [team["club_id"]]))[team["club_id"]]
        # «Тренерский рынок»: the coach's reputation by the place the squads' rating promised.
        expected = 1 + sum(1 for t in teams if int(t.get("rating") or 0) > int(team.get("rating") or 0))
        if await _club_season_end(db, club, place, expected, league.division, league.season_key, depth, config, now):
            champion = club.name
    league.state = {**state, "champion": champion}
    flag_modified(league, "state")
    league.status = "finished"
    league.finished_at = now
    await db.flush()
    still = (await db.execute(
        select(func.count(ManagerLeague.id)).where(ManagerLeague.season_key == league.season_key, ManagerLeague.status == "active")
    )).scalar_one()
    if still == 0:
        await _settle(db, league.season_key, config)


async def _settle(db: AsyncSession, key: str, config) -> None:
    """Promotion and relegation once every league of the season is over —
    one division at most per season, the pyramid kept ×2."""
    season = (await db.execute(
        select(ManagerSeason).where(ManagerSeason.key == key).with_for_update().execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if season is None or season.settled_at is not None:
        return
    size = league_size(config)
    promote = max(1, config.manager_promote)
    leagues = (await db.execute(select(ManagerLeague).where(ManagerLeague.season_key == key))).scalars().all()
    rank: dict[int, tuple] = await _career_season_end(db, key, config)
    league_count: dict[int, int] = {}
    for lg in leagues:
        league_count[lg.division] = league_count.get(lg.division, 0) + 1
        for place, row in enumerate(standings(lg.state), start=1):
            team = lg.state["teams"][row["team_index"]]
            if team["club_id"]:
                rank[team["club_id"]] = (place, -row["points"], -(row["gf"] - row["ga"]), -row["gf"])
    clubs = await _lock_clubs(db, (await db.execute(select(ManagerClub.id))).scalars().all())
    depth = depth_of(config)
    for club in clubs.values():
        club.division = min(club.division, depth)  # the admin may have cut the pyramid
    members: dict[int, list[ManagerClub]] = {}
    for club in clubs.values():
        members.setdefault(club.division, []).append(club)
    unranked = (99, 0, 0, 0)

    def key_of(c: ManagerClub) -> tuple:
        return (*rank.get(c.id, unranked), c.id)

    moves: dict[int, int] = {}
    for d in range(1, depth):
        here = sorted(members.get(d, []), key=key_of)
        below = sorted(members.get(d + 1, []), key=key_of)
        cap = capacity(d, config)
        leagues_here = max(league_count.get(d, 0), math.ceil(len(here) / size))
        relegate = 2 * promote * leagues_here if len(here) >= cap else 0
        relegate = min(len(here), max(relegate, len(here) - cap))
        if relegate:
            for c in here[-relegate:]:
                moves[c.id] = d + 1
        vacancies = cap - (len(here) - relegate)
        candidates = [c for c in below if rank.get(c.id, unranked)[0] <= size // 2]
        for c in candidates[:max(0, vacancies)]:
            moves[c.id] = d
    now = datetime.now(timezone.utc)
    relegated = {club_id for club_id, new in moves.items() if new > clubs[club_id].division}
    for club_id, new in moves.items():
        club = clubs[club_id]
        old = club.division
        if new == old:
            continue
        old_grant = _pick(config.manager_division_budget, old - 1)
        new_grant = _pick(config.manager_division_budget, new - 1)
        club.division = new
        if new < old:
            bonus = new_grant * config.manager_promotion_bonus_pct // 100
            await finance.book(db, club, "promotion", bonus, key)
            club.best_division = min(club.best_division or new, new)
            title, text = "повышение ⬆️", f"Теперь {division_name(new)}. Бонус {money(bonus)} в бюджет"
            # The alumni still growing aim higher with the club (`filial.on_promotion`).
            grown = await filial.on_promotion(db, club, key, config)
            if grown:
                text += ". Выпускники метят выше: " + ", ".join(f"{name} +{n}" for name, n in grown)
        else:
            parachute = max(0, old_grant - new_grant) * config.manager_parachute_pct // 100
            await finance.book(db, club, "parachute", parachute, key)
            title, text = "вылет ⬇️", f"Теперь {division_name(new)}. Компенсация {money(parachute)}"
        await notify(db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: {title}",
                     text, related_object_type=RELATED, related_object_id=club.id)
    for club in clubs.values():
        # Sponsors' season results, deposits, the venture fund («Кабинет президента»).
        await finance.season_end(db, club, key, rank[club.id][0] if club.id in rank else None, club.id in relegated, config)
        await manager_budget.season_end(db, club, key, config)  # the budget plan and the hands-on bonus
    await rivals.season_end(db, key, config)  # «Сборная недели»
    season.depth = depth
    season.settled_at = now


async def _settle_without_leagues(db: AsyncSession, now: Optional[datetime] = None) -> None:
    """A season whose every club played in «Карьера тренера» has no league to
    finish: it settles once its rounds' time is over."""
    now = now or datetime.now(timezone.utc)
    key = season_key(now)
    row = await db.get(ManagerSeason, key)
    if row is None or row.settled_at is not None:
        return
    if (await db.execute(select(func.count(ManagerLeague.id)).where(ManagerLeague.season_key == key))).scalar_one():
        return
    config = await get_config(db)
    schedule = season_schedule(ensure_aware(row.started_at), config)
    if schedule and ensure_aware(datetime.fromisoformat(schedule[-1])) <= now:
        await _settle(db, key, config)
        await db.commit()


async def resolve_league(db: AsyncSession, league_id: int, now: Optional[datetime] = None) -> int:
    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    league = await _lock_league(db, league_id)
    played = 0
    schedule = (league.state or {}).get("schedule") or []
    total = len((league.state or {}).get("fixtures") or [])
    while league.status == "active" and league.rounds_played < min(total, len(schedule)):
        if ensure_aware(datetime.fromisoformat(schedule[league.rounds_played])) > now:
            break
        await _play_round(db, league, league.rounds_played, config)
        played += 1
    await db.commit()
    return played


async def resolve_all_due(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """The season start and every due round (the bot's manager sweep)."""
    await ensure_season(db, now)
    ids = (await db.execute(select(ManagerLeague.id).where(ManagerLeague.status == "active"))).scalars().all()
    played = sum([await resolve_league(db, league_id, now) for league_id in ids])
    await _settle_without_leagues(db, now)
    await perks.remind(db, now)
    await assistant.window_sweep(db, now)  # «Помощник»: the window's chores before it closes
    return played + await cup.resolve(db, now) + await euro.resolve(db, now)


# --- view -----------------------------------------------------------------------------------

def _contract_out(c: ManagerContract, mps: dict, users: dict, clubs: dict, config,
                  basis: Optional[ManagerContract] = None, pros: Optional[dict] = None) -> dict:
    """`basis` = the contract whose form sets the value (an offer for a
    player of another club is valued by his current contract). `pros`: the
    prospects and graduates by (user id, subject) — _youth_of."""
    club = clubs.get(c.club_id)
    if _subject(c) in YOUTH:
        mp = (pros or {}).get((c.user_id, _subject(c)))
        rating = prospect_service.club_rating(mp, prospect_service.cfg(config), local_today()) if mp else None
    else:
        mp = mps.get(c.user_id)
        rating = my_player_service.rating_of(mp, config) if mp else None
    return {
        "id": c.id, "user_id": c.user_id, "subject": _subject(c), "kind": c.kind, "status": c.status, "fee": c.fee, "wage": c.wage,
        "wage_eur": wage_eur(c.wage, config),
        "seasons_total": c.seasons_total, "seasons_left": c.seasons_left, "club_agreed": c.club_agreed,
        "player_agreed": c.player_agreed,
        "matches_played": c.matches_played, "goals": c.goals, "assists": c.assists, "earned": c.earned,
        "player_name": mp.name if mp else "Игрок", "owner_name": _name(users.get(c.user_id)),
        "position": mp.position.value if mp else None, "rating": rating,
        "value": live_value(rating, basis or c, config, prospect_service.value_pct(mp) if _subject(c) in YOUTH and mp else 0)
        if rating else None,
        "club_name": club.name if club else None, "club_owner": _name(users.get(club.owner_id)) if club else None,
    }


async def next_match(db: AsyncSession, league: ManagerLeague, club: ManagerClub, config) -> Optional[dict]:
    """The club's next opponent with both styles and who has the edge."""
    state = league.state or {}
    teams = state.get("teams") or []
    if league.status != "active" or league.rounds_played >= len(state.get("fixtures") or []):
        return None
    mine = next((t for t in teams if t["club_id"] == club.id), None)
    if mine is None:
        return None
    pair = next(((h, a) for h, a in state["fixtures"][league.rounds_played] if mine["index"] in (h, a)), None)
    if pair is None:
        return None
    other = teams[pair[1] if pair[0] == mine["index"] else pair[0]]
    if other["club_id"]:
        rival = await db.get(ManagerClub, other["club_id"])
        style, formation = tactics.clean_style(rival.style), tactics.clean_formation(rival.formation)
    else:
        style, formation = tactics.clean_style(other.get("style")), other.get("formation") or DEFAULT_FORMATION
    boss = await coach.coach_of(db, club)
    my_style = coach.fixed_style(boss) or coach.style_for(boss["trait"], tactics.clean_style(club.style), style)
    roster = [dict(e) for e in (mine.get("roster") or mine.get("xi") or [])]
    filler = mine.get("filler", 50)
    my_formation = coach.formation_of(boss, roster, tactics.clean_formation(club.formation), tactics.FORMATIONS,
                                      lambda f: _avg(pick_xi(roster, club.name, filler, f)[0])) if roster else tactics.clean_formation(club.formation)
    schedule = state.get("schedule") or []
    return {
        "opponent": other["name"], "owner_name": other.get("owner_name"), "rating": other.get("rating"),
        "home": pair[0] == mine["index"], "at": schedule[league.rounds_played] if league.rounds_played < len(schedule) else None,
        "style": style, "formation": formation, "edge": tactics.edge(my_style, style),
        "mods": tactics.modifiers(my_style, my_formation, style, config),
        "my_style": my_style, "my_formation": my_formation, "by_coach": True, "coach_name": boss["person"],
        "derby": bool(other["club_id"]) and rivals.is_derby(club, rival, config),
    }


async def _coach_view(db: AsyncSession, club: ManagerClub, squad: dict) -> Optional[dict]:
    """The head coach for the club page: his character and what he asks for."""
    boss = await coach.coach_of(db, club)
    ask = coach.request(boss["trait"], squad["xi"], lambda p: _category(Position(p["position"])))
    return {**coach.out(boss), "ask": ask}


async def _coach_after_round(db: AsyncSession, club: ManagerClub, league: ManagerLeague, config) -> None:
    """The head coach sets the «Установка на матч» of the next round by his
    character (inside the round, no commit). His choice — a plan or none —
    is marked `by: coach`, and «Помощник» leaves it."""
    from app.services import manager_assistant as assistant

    boss = await coach.coach_of(db, club)
    state = league.state or {}
    nxt = league.rounds_played
    if nxt >= len(state.get("fixtures") or []):
        return
    current = club.match_plan or {}
    if current.get("league_id") == league.id and current.get("round") == nxt:
        return  # the president (or the coach) already chose
    teams = state.get("teams") or []
    mine = next((t for t in teams if t.get("club_id") == club.id), None)
    pair = next(((h, a) for h, a in state["fixtures"][nxt] if mine and mine["index"] in (h, a)), None)
    if mine is None or pair is None:
        return
    other = teams[pair[1] if pair[0] == mine["index"] else pair[0]]
    code, why = coach.plan_for(boss["trait"], int(mine.get("rating") or 0), int(other.get("rating") or 0),
                               {p["code"] for p in events.plans(config)})
    club.match_plan = {"league_id": league.id, "round": nxt, "code": code, "by": "coach"}
    flag_modified(club, "match_plan")
    plan = events._plan(code, config) if code else None
    text = (f"Установка на «{other['name']}»: {plan['name']} — {why}" if plan
            else f"На «{other['name']}» без особой установки — {why}" if why else f"На «{other['name']}» играем от схемы")
    assistant.log(club, "🧢", f"{boss['person']} ({boss['title']}): {text}", config)


def zone_of(place: int, division: int, depth: int, config) -> Optional[str]:
    size = league_size(config)
    promote = max(1, config.manager_promote)
    if division > 1 and place <= promote:
        return "up"
    if division < depth and place > size - 2 * promote:
        return "down"
    return None


def _league_out(league: ManagerLeague, my_club_ids: set[int], depth: int, config) -> dict:
    state = league.state or {}
    teams = state.get("teams") or []
    schedule = state.get("schedule") or []
    results = state.get("results") or []
    rounds = []
    for r, fixtures in enumerate(state.get("fixtures") or []):
        played = results[r] if r < len(results) else None
        matches = []
        for h, a in fixtures:
            # The mode shows my matches only: the others stay out of the payload.
            if not {teams[h]["club_id"], teams[a]["club_id"]} & my_club_ids:
                continue
            m = next((x for x in played or [] if x["home"] == h), None)
            matches.append({
                "home": teams[h]["name"], "away": teams[a]["name"],
                "mine": bool({teams[h]["club_id"], teams[a]["club_id"]} & my_club_ids),
                "live": bool(teams[h]["club_id"] and teams[a]["club_id"]),
                **({"hs": m["hs"], "away_score": m["as"],
                    "goals": [{**g, "home": g["team"] == "a"} for g in m.get("goals") or []],
                    "subs": [{"minute": x["minute"], "in": x["in"], "out": x["out"], "home": x["team"] == h}
                             for x in m.get("subs") or []],
                    "styles": m.get("styles"), "formations": m.get("formations")} if m else {}),
            })
        rounds.append({"index": r, "at": schedule[r] if r < len(schedule) else None, "matches": matches})
    players = state.get("players") or {}
    table = standings(state)
    total = len(state.get("fixtures") or [])
    return {
        "id": league.id, "season_key": league.season_key, "division": league.division, "division_name": division_name(league.division),
        "status": league.status, "rounds_played": league.rounds_played, "total_rounds": total,
        "next_round_at": schedule[league.rounds_played] if league.status == "active" and league.rounds_played < len(schedule) else None,
        "table": [
            {**row, "name": teams[row["team_index"]]["name"], "owner_name": teams[row["team_index"]]["owner_name"],
             "club_id": teams[row["team_index"]]["club_id"],
             "is_mine": teams[row["team_index"]]["club_id"] in my_club_ids, "is_live": bool(teams[row["team_index"]]["club_id"]),
             "zone": zone_of(i + 1, league.division, depth, config)}
            for i, row in enumerate(table)
        ],
        "rounds": rounds,
        "players": sorted(
            ({"name": p["name"], "team": teams[p["team_index"]]["name"], "matches": p["matches"], "goals": p["goals"],
              "assists": p["assists"], "avg_rating": round(p["rating_sum"] / p["matches"], 2) if p["matches"] else None}
             for p in players.values()),
            key=lambda p: (-p["goals"], -p["assists"], p["name"]),
        ),
        "champion": state.get("champion"),
    }


async def pyramid(db: AsyncSession, config) -> list[dict]:
    counts = dict((await db.execute(select(ManagerClub.division, func.count(ManagerClub.id)).group_by(ManagerClub.division))).all())
    depth = depth_of(config)
    return [
        {"division": d, "name": division_name(d), "clubs": int(counts.get(d, 0)), "capacity": capacity(d, config) if d < depth else None,
         "grant": _pick(config.manager_division_budget, d - 1), "rating": _division_rating(d, config)}
        for d in range(1, depth + 1)
    ]


async def _kit_sponsor(db: AsyncSession, club: ManagerClub, now: Optional[datetime] = None) -> Optional[str]:
    """The brand on the club's shirt («Кабинет президента»): this season's, else the coming one's."""
    deal = await finance.kit_covering(db, club.id, await finance.club_key(db, club, now))
    return deal.option if deal else None


async def _prospect_block(db: AsyncSession, user: User, p, mps: dict, users: dict, clubs: dict, config,
                          subject: str = PROSPECT) -> Optional[dict]:
    """The user's «Воспитанник Академии» (or his graduate) in «Менеджер»:
    may he play for clubs yet, «Ищу клуб», his club (a contract elsewhere),
    value and its trend."""
    c = prospect_service.cfg(config)
    if p is None or not c["enabled"]:
        return None
    today = local_today()
    contract = await _active_contract(db, user.id, subject)
    if contract is not None and contract.club_id not in clubs:
        clubs[contract.club_id] = await db.get(ManagerClub, contract.club_id)
    rating = prospect_service.club_rating(p, c, today)
    stage = len(prospect_service.STAGES) - 1 if subject == GRADUATE else prospect_service.stage_of(p, c, today)
    value = live_value(rating, contract, config, prospect_service.value_pct(p))
    return {
        "subject": subject, "trend_pct": youth_trend(p, value), "generation": p.generation,
        "name": p.name, "position": p.position.value, "rating": rating,
        "age": prospect_service.age_of(prospect_service.age_days(p, today), c),
        "eligible": prospect_service.can_play_clubs(p, c, today),
        "min_stage": prospect_service.STAGES[min(int(c["manager_min_stage"]), len(prospect_service.STAGES) - 1)]["name"],
        "stage": prospect_service.STAGES[stage]["name"],
        "market_open": bool(p.market_open), "value": value,
        "contract": _contract_out(contract, mps, users, clubs, config, pros={(user.id, subject): p}) if contract else None,
        "appearance": dict(p.appearance or {}), "number": p.number,
    }


async def get_view(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    from app.services import manager_shop

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    await ensure_season(db, now)
    club = await _owned_club(db, user.id)
    contract = await _active_contract(db, user.id)
    playing_club = await db.get(ManagerClub, contract.club_id) if contract else None
    for c in (club, playing_club):
        if c is not None and c.league_id and await is_playing(db, c):
            await resolve_league(db, c.league_id, now)
    key = season_key(now)
    if club is not None:
        club = await _owned_club(db, user.id, lock=True)
        if club.budget_season != key and not await is_playing(db, club):
            await _grant_budget(db, club, key, config)
        await db.commit()
        club = await _owned_club(db, user.id)
    contract = await _active_contract(db, user.id)
    playing_club = await db.get(ManagerClub, contract.club_id) if contract else None
    mp = await my_player_service.get_my_player(db, user.id)

    offers_to_me = list((await db.execute(
        select(ManagerContract).where(ManagerContract.user_id == user.id, ManagerContract.status == "offered")
        .order_by(ManagerContract.id.desc())
    )).scalars().all())
    club_contracts = await _contracts(db, club.id, ("active", "offered", "on_loan")) if club else []
    incoming = []
    if club is not None:
        mine_ids = [c.id for c in club_contracts if c.status == "active"]
        incoming = list((await db.execute(
            select(ManagerContract).where(ManagerContract.from_contract_id.in_(mine_ids or [0]), ManagerContract.status == "offered",
                                          ManagerContract.kind != RENEW)
        )).scalars().all())
    parents = {c.id: c for c in club_contracts}
    all_contracts = [*offers_to_me, *club_contracts, *incoming, *([contract] if contract else [])]
    clubs = {c.id: c for c in (await db.execute(
        select(ManagerClub).where(ManagerClub.id.in_({c.club_id for c in all_contracts} | ({club.id} if club else set()) or {0}))
    )).scalars().all()}
    ids = {user.id, *(c.user_id for c in all_contracts), *(c.owner_id for c in clubs.values())}
    users = await _users(db, ids)
    mps = await _my_players(db, ids)
    pros = await _youth_of(db, ids)
    levels = await pyramid(db, config)
    depth = len(levels)

    club_out = None
    if club is not None:
        playing = await is_playing(db, club)
        trade_locked = playing or not await window_open(db, now)
        squad = await squad_view(db, club, config)
        npcs = await _npcs(db, club.id)
        players = {p.id: p for p in (await db.execute(select(Player).where(Player.id.in_({n.player_id for n in npcs} or {0})))).scalars().all()}
        snap = await base_snapshot(db, club.owner_id, config)
        academy = await academy_options(db, club.owner_id)
        grant = season_grant(club.division, snap, config)
        wage_pct = _pct(config.manager_division_wage_pct, club.division)
        reserved = await wage_bill(db, club, config, snap)
        due = await finance.loan_due(db, club)
        loan_cut = await _farm_loan_cut(db, club)
        club_out = {
            "id": club.id, "name": club.name, "formation": tactics.clean_formation(club.formation),
            "style": tactics.clean_style(club.style), "budget": club.budget,
            "division": club.division, "division_name": division_name(club.division), "playing": playing,
            "trade_locked": trade_locked,
            "seasons_played": club.seasons_played, "titles": club.titles, "best_division": club.best_division,
            "base": snap, "next_grant": grant, "ticket_per_home_match": ticket_income(club.division, snap, config),
            "squad": squad,
            "contracts": [_contract_out(c, mps, users, clubs, config, pros=pros) for c in club_contracts if c.status in ("active", "on_loan")],
            "offers_sent": [_contract_out(c, mps, users, clubs, config, pros=pros) for c in club_contracts if c.status == "offered"],
            "incoming": [_contract_out(c, mps, users, clubs, config, basis=parents.get(c.from_contract_id), pros=pros) for c in incoming],
            "npcs": [
                {"id": n.id, "player_id": n.player_id, "name": players[n.player_id].display_name, "position": players[n.player_id].position.value,
                 "rating": players[n.player_id].rating, "kind": n.kind, "auto": n.auto, "seasons_left": n.seasons_left,
                 "wage": n.wage * wage_pct // 100 * (100 - snap["discount_pct"]) // 100, "goals": n.goals,
                 **{k: v for k, v in npc_terms(players[n.player_id].rating, config).items() if k in ("value", "sell_back")},
                 # What one more season of a loan costs now (`extend_npc`).
                 "loan_fee": npc_terms(players[n.player_id].rating, config, club.division, snap["discount_pct"], loan_cut)["loan_fee"]}
                for n in npcs if n.player_id in players
            ],
            # What the next season start pays for the squad already signed:
            # the window's deals spend only the budget above it.
            "wages_per_season": reserved, "loan_due": due, "free_budget": max(0, club.budget - reserved - due),
            "squad_value": squad_worth(squad, config), "next_match": None,
            "live_count": sum(1 for c in club_contracts if c.status in ("active", "offered") and c.user_id != club.owner_id and c.kind != RENEW),
            "academy_card_id": club.academy_card_id,
            "prospect_starts": bool(club.prospect_starts),
            # Every slot, chosen card or None (the first one is academy_card_id).
            "academy_card_ids": academy_ids(club, config),
            "coach": await _coach_view(db, club, squad),
            "presentation": show.pending(club),
            # «Карьера тренера»: the season his coach plays there — results and analytics, no match.
            "career": await manager_career.view(db, club),
            "kit_sponsor": await _kit_sponsor(db, club, now),
            "academy_options": [
                {"card_id": c.id, "name": c.player.display_name, "position": c.player.position.value, "rating": _card_rating(c, config)}
                for c in academy
            ],
            **(await manager_shop.club_style(db, club, config, now)),
        }
    league = None
    league_club = club if club is not None and club.league_id else playing_club if playing_club is not None and playing_club.league_id else None
    if league_club is not None:
        row = await db.get(ManagerLeague, league_club.league_id)
        if row is not None:
            league = _league_out(row, {x.id for x in (club, playing_club) if x is not None}, depth, config)
            if club_out is not None and league_club is club:
                club_out["next_match"] = await next_match(db, row, club, config)
    pre_end = preseason_end(now, config)
    started = await db.get(ManagerSeason, season_key(now)) is not None
    transfers_open = await window_open(db, now)
    # One calendar for everybody: preseason → season (no club trades) →
    # offseason once every league is over (the window reopens for all).
    phase = "preseason" if not started else "offseason" if transfers_open else "season"
    next_pre_end = pre_end if now < pre_end else preseason_end(week_start(now) + timedelta(days=7), config)
    my_rating = my_player_service.rating_of(mp, config) if mp else None
    my_value = live_value(my_rating, contract, config) if mp else None
    my_trend = (await value_trends(db, [user.id], {user.id: my_value}))[user.id] if mp else None
    return {
        "enabled": bool(config.manager_enabled),
        "has_player": mp is not None,
        "balance": user.balance,
        "level": _level(user, config),
        "market_open": bool(mp and mp.market_open),
        "my_value": my_value, "my_rating": my_rating, "my_trend_pct": my_trend,
        "season": {
            "key": season_key(now), "phase": phase, "transfers_open": transfers_open,
            "preseason_ends_at": next_pre_end.astimezone(timezone.utc).isoformat(),
            "first_round_at": season_schedule(next_pre_end, config)[0],
            "slots": [f"{h:02d}:{m:02d}" for h, m in slots_of(config)], "rounds": rounds_of(config),
        },
        "pyramid": levels,
        "rules": {
            "found_cost": config.manager_found_cost, "min_level": config.manager_min_level,
            "max_live": config.manager_max_live, "squad_max": config.manager_squad_max,
            "live_wage_max": config.manager_live_wage_max, "wage_eur_per_coin": config.manager_wage_eur_per_coin,
            "contract_seasons": list(CONTRACT_SEASONS), "league_size": league_size(config), "promote": max(1, config.manager_promote),
            "place_rewards": list(config.manager_place_rewards or []), "place_budget": list(config.manager_place_budget or []),
            "rounds": rounds_of(config), "divisions": max(1, config.manager_divisions),
            "promotion_bonus_pct": config.manager_promotion_bonus_pct, "parachute_pct": config.manager_parachute_pct,
            "tactics": tactics.rules_out(config),
        },
        "club": club_out,
        "contract": _contract_out(contract, mps, users, clubs, config) if contract else None,
        "offers": [_contract_out(o, mps, users, clubs, config, pros=pros) for o in offers_to_me],
        "prospect": await _prospect_block(db, user, pros.get((user.id, PROSPECT)), mps, users, clubs, config),
        "graduate": await _prospect_block(db, user, pros.get((user.id, GRADUATE)), mps, users, clubs, config, GRADUATE),
        "youth_wage_max": _wage_max(PROSPECT, config),
        "league": league,
        "shop": await manager_shop.shop_out(db, user, club, config),
    }
