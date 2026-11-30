"""«Скаутская миссия» of a «Менеджер» club: the chief scout travels by the
president's brief and brings finds from anywhere in the world.

- A brief: a region and a country of `manager_filial.REGIONS`, a line (GK /
  DEF / MID / FWD), a profile — «самородок» (young: 16–17, a low rating, a
  big potential) or «готовый» (ready: 21–23, plays now, little to grow) —
  and a length: short (fewer dossiers) or long (more of them, a better
  chance of a real card). One trip at a time; the first of a season is
  free, the next cost `scout_trip_pct` % of the division's season grant
  from the budget (ledger «scout_trip»).
- On the way the scout writes home (`diary`, by the share of the way).
  Back (lazily on reads, or at once for Stars), he writes the report: the
  dossiers — bot footballers of the country, seeded by the trip — with the
  rating as a range that narrows with the scout's rarity (the resident on
  the «scout» seat of the staff), the potential as stars, a character trait
  and a hidden growth tempo (early / normal / late — the shape of the curve
  to the peak, it shows after `TEMPO_SHOWS` seasons). The club's filial in
  that region knows the ground: +1 dossier and +1 to the peak.
- One find of a trip signs into the squad (one of `scout_slots` places of
  the scout's own, also within `manager_squad_max`): a `manager_alumni` row
  with source "scout" and no filial, so the alumni's squad entry, career
  curve (1 season = 1 year), wages, market (buy-back, presidents within the
  price band, the pair cooldown) and the division-promotion bonus serve him.
- A trip may bring a real «Академия» card of the country (a path card from
  the catalog, never a numbered edition, nothing an event gates) on trial:
  at most one a season; kept for `scout_real_coins` coins it goes to the
  collection (levelled in «Академия», plays in an academy slot here),
  declined — gone.
- Stars (convenience only, never the strength): «Срочный перелёт» brings
  the scout back now, «Проверка досье» shows the exact ratings. A purchase
  that can't be used now waits as a credit in `office["scout_credits"]`.

Numbers: GameConfig.manager_finance over manager_finance.DEFAULTS."""
import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.core.timeutil import ensure_aware
from app.models.enums import CardSource, TransactionType
from app.models.manager_club import ManagerClub
from app.models.manager_filial import ManagerAlumnus, ManagerScoutTrip
from app.models.player import Player
from app.models.user import User
from app.services import manager_filial as filial, manager_finance as finance, manager_staff as staff, wallet_service
from app.services.card_creation import create_user_card
from app.services.game_config_service import get_config

RELATED = "manager_scout"
PROFILES = {
    "young": {"name": "Самородок", "emoji": "🌱", "about": "16–17 лет, рейтинг пока низкий, зато большой потенциал"},
    "ready": {"name": "Готовый", "emoji": "💪", "about": "21–23 года, играет сразу, но расти почти некуда"},
}
LENGTHS = {
    "short": {"name": "Короткая поездка", "emoji": "✈️"},
    "long": {"name": "Долгая поездка", "emoji": "🧳"},
}
LINE_NAMES = {"GK": "вратарь", "DEF": "защитник", "MID": "полузащитник", "FWD": "нападающий"}
TEMPOS = {"early": ("Ранний", "⚡", 0.6), "normal": ("Ровный", "📈", 1.0), "late": ("Поздний", "🐢", 1.7)}
TEMPO_SHOWS = 2
# trait: name, emoji, what it does (applied once at the signing)
TRAITS: dict[str, dict] = {
    "workhorse": {"name": "Трудяга", "emoji": "🔨", "about": "+1 к пику"},
    "wonderkid": {"name": "Вундеркинд", "emoji": "✨", "about": "растёт быстро с первых сезонов"},
    "late_bloomer": {"name": "Поздний цветок", "emoji": "🌸", "about": "раскрывается поздно, но пик +2"},
    "leader": {"name": "Лидер", "emoji": "🎖️", "about": "держит пик на сезон дольше"},
    "daredevil": {"name": "Сорвиголова", "emoji": "🔥", "about": "пик +2, но карьера на 2 сезона короче"},
    "quiet": {"name": "Тихоня", "emoji": "🤫", "about": "без сюрпризов"},
}
TRAIT_WEIGHTS = {"workhorse": 22, "wonderkid": 12, "late_bloomer": 12, "leader": 14, "daredevil": 12, "quiet": 28}
QUALITY = {"common": 1, "rare": 2, "epic": 3, "legendary": 4}
STAR_ITEMS = {
    "rush": {"name": "Срочный перелёт", "emoji": "🛫", "about": "скаут вернётся с отчётом прямо сейчас"},
    "check": {"name": "Проверка досье", "emoji": "🔎", "about": "точный рейтинг каждого кандидата в отчёте"},
}
DIARY = [
    (0.0, "🛫 Вылетел. {country}, ищу: {line}."),
    (0.25, "🏟️ Объехал местные академии, взял список фамилий."),
    (0.5, "👀 Смотрю детский турнир — пара ребят цепляет глаз."),
    (0.75, "📞 Говорю с родителями и агентами, торгуюсь за право первого слова."),
]


def _cfg(config) -> dict:
    return finance.cfg(config)


def _pair(value, i: int, default: int) -> int:
    lst = list(value or [])
    return int(lst[min(i, len(lst) - 1)]) if lst else default


def _len_i(length: str) -> int:
    return 1 if length == "long" else 0


def trip_cost(division: int, length: str, free: bool, config) -> int:
    from app.services import manager_service as ms

    if free:
        return 0
    pct = _pair(_cfg(config)["scout_trip_pct"], _len_i(length), 5)
    return ms._nice(finance.grant_of(division, config) * pct / 100)


async def scout_quality(db: AsyncSession, club: ManagerClub) -> tuple[int, Optional[str]]:
    """(0..4 by the rarity of the resident on the «scout» seat, his name)."""
    rows = [s for s in await staff.staff_of(db, club.id) if s.role == "scout"]
    if not rows:
        return 0, None
    owned = await staff._owned_residents(db, club.owner_id)
    r = owned.get(rows[0].resident_id)
    if r is None:
        return 0, None
    return QUALITY.get(rows[0].rarity, 1), r.name


async def _filial_region(db: AsyncSession, club: ManagerClub) -> Optional[str]:
    f = await filial.filial_of(db, club.id)
    return f.region if f else None


def _credits(club: ManagerClub) -> dict:
    return {k: int(v) for k, v in (staff.office(club).get("scout_credits") or {}).items() if int(v) > 0}


def _set_credits(club: ManagerClub, credits: dict) -> None:
    data = staff.office(club)
    data["scout_credits"] = {k: v for k, v in credits.items() if v > 0}
    staff.save(club, data)


def dossiers(trip: ManagerScoutTrip, division_rating: int, quality: int, home: bool, config) -> list[dict]:
    """The bot finds of a trip — seeded by the trip, so a report never changes."""
    c = _cfg(config)
    rng = random.Random(f"scout:{trip.id}:{trip.country}:{trip.line}:{trip.profile}")
    region = filial.REGIONS.get(trip.region) or filial.REGIONS["europe"]
    flag, _w, firsts, lasts = region["countries"].get(trip.country) or next(iter(region["countries"].values()))
    count = _pair(c["scout_dossiers"], _len_i(trip.length), 2) + (1 if quality >= 3 else 0) + (1 if home else 0)
    top = int(c["scout_potential_max"])
    retire_lo, retire_hi = (list(c["filial_retire_age"]) + [35, 35])[:2]
    half = max(1, 5 - quality) + (0 if home else 1)
    out = []
    for _ in range(count):
        trait = rng.choices(list(TRAIT_WEIGHTS), weights=list(TRAIT_WEIGHTS.values()))[0]
        tempo = rng.choices(["early", "normal", "late"], weights=[30, 45, 25])[0]
        if trait == "wonderkid":
            tempo = "early"
        elif trait == "late_bloomer":
            tempo = "late"
        if trip.profile == "ready":
            start_age = rng.randint(21, 23)
            potential = rng.randint(1, max(1, top // 2))
            peak_age = start_age + rng.randint(1, 3)
            gap = int(c["scout_ready_gap"])
        else:
            start_age = rng.randint(16, 17)
            potential = min(top, max(rng.randint(0, top), rng.randint(0, top) if quality >= 4 else 0))
            peak_age = rng.randint(24, 28)
            gap = int(c["scout_grow_gap"])
        peak = division_rating + potential + (1 if home else 0)
        decline = int(c["filial_decline_age"])
        retire = rng.randint(int(retire_lo), int(retire_hi))
        if trait == "workhorse":
            peak += 1
        elif trait == "late_bloomer":
            peak += 2
        elif trait == "leader":
            decline += 1
        elif trait == "daredevil":
            peak += 2
            retire -= 2
        rating = peak - gap
        lo = rating - rng.randint(0, half)
        out.append({
            "name": f"{rng.choice(firsts)} {rng.choice(lasts)}", "country": trip.country, "flag": flag,
            "position": rng.choice(filial.POSITIONS[trip.line]), "start_age": start_age, "potential": potential,
            "peak": peak, "peak_age": peak_age, "decline_age": decline, "retire_age": max(decline + 1, retire),
            "gap": gap, "tempo": tempo, "trait": trait, "rating": rating, "lo": lo, "hi": lo + half * 2 if half else rating,
        })
    return out


async def _real_offer(db: AsyncSession, club: ManagerClub, trip: ManagerScoutTrip, config) -> Optional[dict]:
    """A real «Академия» card of the country on trial — maybe, one a season."""
    c = _cfg(config)
    rng = random.Random(f"scout-real:{trip.id}")
    if rng.randint(1, 100) > _pair(c["scout_real_pct"], _len_i(trip.length), 20):
        return None
    earlier = (await db.execute(
        select(ManagerScoutTrip).where(ManagerScoutTrip.club_id == club.id, ManagerScoutTrip.season_key == trip.season_key,
                                       ManagerScoutTrip.id != trip.id)
    )).scalars().all()
    if any((t.report or {}).get("real") for t in earlier):
        return None
    base = select(Player.id).where(
        Player.path_talent_code.is_not(None), Player.is_active.is_(True), Player.is_pack_droppable.is_(True),
        Player.edition_size.is_(None), Player.collection_id.is_(None), Player.country == trip.country,
    )
    lines = filial.POSITIONS[trip.line]
    ids = list((await db.execute(base.where(Player.position.in_(lines)).order_by(Player.id))).scalars().all())
    if not ids:
        ids = list((await db.execute(base.order_by(Player.id))).scalars().all())
    if not ids:
        return None
    return {"player_id": rng.choice(ids), "coins": int(c["scout_real_coins"]), "status": "offered"}


async def _arrive(db: AsyncSession, trip: ManagerScoutTrip, club: ManagerClub, config) -> None:
    from app.services import manager_service as ms

    quality, _name = await scout_quality(db, club)
    home = (await _filial_region(db, club)) == trip.region
    report = {"dossiers": dossiers(trip, ms._division_rating(club.division, config), quality, home, config),
              "checked": False, "signed": None, "real": await _real_offer(db, club, trip, config)}
    trip.report = report
    trip.status = "report"
    credits = _credits(club)
    if credits.get("check"):
        credits["check"] -= 1
        _set_credits(club, credits)
        trip.report = {**report, "checked": True}


async def _refresh(db: AsyncSession, club: ManagerClub, config, now: datetime) -> Optional[ManagerScoutTrip]:
    """The open trip (travel or report), brought home when its time is up."""
    trip = (await db.execute(
        select(ManagerScoutTrip).where(ManagerScoutTrip.club_id == club.id, ManagerScoutTrip.status.in_(("travel", "report")))
        .order_by(ManagerScoutTrip.id.desc()).limit(1)
    )).scalar_one_or_none()
    if trip is not None and trip.status == "travel" and ensure_aware(trip.ends_at) <= now:
        await _arrive(db, trip, club, config)
    return trip


def _decided(trip: ManagerScoutTrip) -> bool:
    rep = trip.report or {}
    real = rep.get("real")
    return rep.get("signed") is not None and (real is None or real.get("status") != "offered")


def diary(trip: ManagerScoutTrip, now: datetime) -> list[str]:
    total = max(1.0, (ensure_aware(trip.ends_at) - ensure_aware(trip.created_at)).total_seconds())
    share = 1.0 if trip.status != "travel" else min(1.0, (now - ensure_aware(trip.created_at)).total_seconds() / total)
    lines = [t.format(country=trip.country, line=LINE_NAMES.get(trip.line, trip.line)) for at, t in DIARY if share >= at]
    if trip.status != "travel":
        lines.append("📋 Вернулся, отчёт на столе.")
    return lines


async def _slots_used(db: AsyncSession, club: ManagerClub, key: str) -> int:
    from app.services import manager_loans as loans

    away = loans.out_count(club, source="scout")  # a find on loan keeps his place
    return away + sum(1 for al in await filial.club_alumni(db, club.id, key) if al.source == "scout")


def stars(potential: int, config) -> int:
    """The potential the scout reports: ★1..5 of his own scale."""
    top = max(1, int(_cfg(config)["scout_potential_max"]))
    return min(5, 1 + round(4 * potential / top))


def _dossier_out(d: dict, checked: bool) -> dict:
    t = TRAITS.get(d["trait"], TRAITS["quiet"])
    return {
        "name": d["name"], "country": d["country"], "flag": d["flag"], "position": d["position"], "age": d["start_age"],
        "rating": d["rating"] if checked else None, "lo": d["lo"], "hi": d["hi"],
        "trait": {"code": d["trait"], **t},
    }


async def view(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    from app.services import manager_service as ms

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    c = _cfg(config)
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    key = ms.season_key(now)
    trip = await _refresh(db, club, config, now)
    await db.commit()
    quality, scout_name = await scout_quality(db, club)
    trips_season = (await db.execute(
        select(func.count()).select_from(ManagerScoutTrip).where(ManagerScoutTrip.club_id == club.id, ManagerScoutTrip.season_key == key)
    )).scalar_one()
    free = trips_season == 0
    trip_out = None
    if trip is not None:
        rep = trip.report or {}
        checked = bool(rep.get("checked"))
        real = rep.get("real")
        real_out = None
        if real:
            p = await db.get(Player, real["player_id"])
            if p is not None:
                real_out = {"status": real["status"], "coins": real["coins"], "player_id": p.id, "name": p.display_name,
                            "position": p.position.value, "rating": p.rating, "country": p.country,
                            "photo": p.image_path, "rarity": p.rarity.value}
        trip_out = {
            "id": trip.id, "region": trip.region, "region_name": filial.REGIONS.get(trip.region, {}).get("name", trip.region),
            "country": trip.country, "flag": filial._flag(trip.country), "line": trip.line, "line_name": LINE_NAMES.get(trip.line),
            "profile": trip.profile, "length": trip.length, "status": trip.status, "cost": trip.cost,
            "started_at": ensure_aware(trip.created_at).isoformat(), "ends_at": ensure_aware(trip.ends_at).isoformat(),
            "diary": diary(trip, now), "checked": checked, "signed": rep.get("signed"),
            "dossiers": [{**_dossier_out(d, checked), "stars": stars(d["potential"], config)} for d in rep.get("dossiers") or []],
            "real": real_out,
        }
    finds = list((await db.execute(
        select(ManagerAlumnus).where(ManagerAlumnus.scout_club_id == club.id).order_by(ManagerAlumnus.peak.desc(), ManagerAlumnus.id).limit(10)
    )).scalars().all())
    division_rating = ms._division_rating(club.division, config)
    finds_now = [al for al in await filial.club_alumni(db, club.id, key) if al.source == "scout"]
    waiting = await filial.waiting_ids(db, club, finds_now)
    from app.services import manager_scout_net as net

    return {
        "net": net.view_part(club, key, config),
        "enabled": bool(c["scout_enabled"]),
        "scout": {"name": scout_name, "quality": quality, "range": max(1, 5 - quality) * 2},
        "home_region": await _filial_region(db, club),
        "free": free,
        "costs": {length: trip_cost(club.division, length, free, config) for length in LENGTHS},
        "hours": {length: _pair(c["scout_trip_hours"], _len_i(length), 24) for length in LENGTHS},
        "dossiers": {length: _pair(c["scout_dossiers"], _len_i(length), 2) for length in LENGTHS},
        "real_pct": {length: _pair(c["scout_real_pct"], _len_i(length), 20) for length in LENGTHS},
        "budget": club.budget, "balance": user.balance, "division_rating": division_rating,
        "slots": int(c["scout_slots"]), "slots_used": await _slots_used(db, club, key),
        "profiles": [{"code": k, **v} for k, v in PROFILES.items()],
        "lengths": [{"code": k, **v} for k, v in LENGTHS.items()],
        "lines": [{"code": k, "name": v} for k, v in LINE_NAMES.items()],
        "regions": [{"code": k, "name": r["name"], "emoji": r["emoji"],
                     "countries": [{"name": n, "flag": v[0]} for n, v in r["countries"].items()]} for k, r in filial.REGIONS.items()],
        "trip": trip_out,
        "credits": _credits(club),
        "stars": {code: {**item, "code": code, "stars": int(c[f"scout_{code}_stars"])} for code, item in STAR_ITEMS.items()},
        "traits": [{"code": k, **v} for k, v in TRAITS.items()],
        # The finds playing here now — sold / released like the filial's alumni.
        "alumni": [{**filial._al_out(al, key, config), "waits": al.id in waiting} for al in finds_now],
        "sold_this_season": staff.office(club).get("alum_sold") == key,
        "window_open": await finance.window_open(db, club, now),
        "finds": [{"id": al.id, "name": al.name, "flag": filial._flag(al.country), "position": al.position, "peak": al.peak,
                   "status": al.status, "mine": al.club_id == club.id, "trait": TRAITS.get(al.trait or "", {}).get("emoji"),
                   "age": min(filial.age_at(al, key), al.retire_age)} for al in finds],
    }


# --- actions -------------------------------------------------------------------------------------

async def _club(db: AsyncSession, user: User) -> ManagerClub:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not _cfg(config)["scout_enabled"]:
        raise ConflictError("Скаутские поездки пока закрыты")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    return club


async def send(db: AsyncSession, user: User, region: str, country: str, line: str, profile: str, length: str) -> dict:
    from app.services import manager_service as ms

    club = await _club(db, user)
    config = await get_config(db)
    now = datetime.now(timezone.utc)
    r = filial.REGIONS.get(region)
    if r is None or country not in r["countries"]:
        raise ConflictError("Такой страны в этом регионе нет")
    if line not in LINE_NAMES or profile not in PROFILES or length not in LENGTHS:
        raise ConflictError("Неверное задание")
    if await _refresh(db, club, config, now) is not None:
        raise ConflictError("Скаут уже в деле — сначала разберись с его отчётом")
    key = ms.season_key(now)
    used = (await db.execute(
        select(func.count()).select_from(ManagerScoutTrip).where(ManagerScoutTrip.club_id == club.id, ManagerScoutTrip.season_key == key)
    )).scalar_one()
    cost = trip_cost(club.division, length, used == 0, config)
    if cost > 0:
        snap = await ms.base_snapshot(db, club.owner_id, config)
        reserved = await ms.start_bill(db, club, config, snap)
        if cost > club.budget - reserved:
            raise ConflictError(ms._short_of(cost, club.budget, reserved))
        await finance.book(db, club, "scout_trip", -cost, await finance.upcoming_key(db, now), note=f"{country}: {LINE_NAMES[line]}")
    hours = _pair(_cfg(config)["scout_trip_hours"], _len_i(length), 24)
    trip = ManagerScoutTrip(club_id=club.id, season_key=key, region=region, country=country, line=line, profile=profile,
                            length=length, cost=cost, status="travel", ends_at=now + timedelta(hours=hours), created_at=now)
    db.add(trip)
    await db.flush()
    credits = _credits(club)
    if credits.get("rush"):
        credits["rush"] -= 1
        _set_credits(club, credits)
        trip.ends_at = now
        await _arrive(db, trip, club, config)
    await db.commit()
    return await view(db, user)


async def _open_report(db: AsyncSession, club: ManagerClub, config) -> ManagerScoutTrip:
    trip = await _refresh(db, club, config, datetime.now(timezone.utc))
    if trip is None or trip.status != "report":
        raise ConflictError("Отчёта скаута сейчас нет")
    return trip


def _finish(trip: ManagerScoutTrip) -> None:
    if _decided(trip):
        trip.status = "done"


async def sign_dossier(db: AsyncSession, club: ManagerClub, d: dict, config) -> None:
    """A dossier (a trip's or a regional scout's) into one of the scout's places."""
    from app.services import manager_service as ms

    now = datetime.now(timezone.utc)
    key = ms.season_key(now)
    if await _slots_used(db, club, key) >= int(_cfg(config)["scout_slots"]):
        raise ConflictError("Все места для находок скаута заняты — продай или отпусти одного")
    if await ms._squad_size(db, club) >= config.manager_squad_max:
        raise ConflictError(f"В заявке не больше {config.manager_squad_max} игроков — освободи место")
    db.add(ManagerAlumnus(
        filial_id=None, club_id=club.id, name=d["name"], country=d["country"], position=d["position"],
        potential=int(d["potential"]), peak=int(d["peak"]), peak_age=int(d["peak_age"]), decline_age=int(d["decline_age"]),
        retire_age=int(d["retire_age"]), start_age=int(d["start_age"]), joined_key=key, source="scout",
        tempo=d["tempo"], trait=d["trait"], scout_club_id=club.id,
    ))
    await ms._move(db, club, "in", "scout", {"who": d["name"], "position": d["position"], "rating": d["rating"]}, now)


async def sign(db: AsyncSession, user: User, index: Optional[int]) -> dict:
    """Signs dossier `index` of the report, or (None) lets them all go."""
    from app.services import manager_service as ms

    club = await _club(db, user)
    config = await get_config(db)
    trip = await _open_report(db, club, config)
    rep = dict(trip.report or {})
    if rep.get("signed") is not None:
        raise ConflictError("По досье уже решено")
    if index is None:
        rep["signed"] = -1
    else:
        ds = rep.get("dossiers") or []
        if not 0 <= index < len(ds):
            raise NotFoundError("Такого досье нет")
        await sign_dossier(db, club, ds[index], config)
        rep["signed"] = index
    trip.report = rep
    _finish(trip)
    await db.commit()
    return await view(db, user)


async def real(db: AsyncSession, user: User, keep: bool) -> dict:
    """The real «Академия» card on trial: keep it for coins, or let it go."""
    club = await _club(db, user)
    config = await get_config(db)
    trip = await _open_report(db, club, config)
    rep = dict(trip.report or {})
    offer = dict(rep.get("real") or {})
    if offer.get("status") != "offered":
        raise ConflictError("Карты на просмотре нет")
    if keep:
        locked = await wallet_service.lock_user_for_update(db, user.id)
        player = await db.get(Player, offer["player_id"])
        if player is None:
            raise NotFoundError("Карта больше недоступна")
        await wallet_service.debit_coins(db, locked, int(offer["coins"]), TransactionType.manager_filial,
                                         f"Скаут: {player.display_name}", related_object_type=RELATED, related_object_id=club.id)
        await create_user_card(db, user.id, player.id, CardSource.game_reward)
        offer["status"] = "kept"
    else:
        offer["status"] = "declined"
    rep["real"] = offer
    trip.report = rep
    _finish(trip)
    await db.commit()
    return await view(db, user)


# --- Telegram Stars: convenience only ---------------------------------------------------------------

async def _stars_check(db: AsyncSession, club: ManagerClub, code: str, config) -> tuple[str, str, int]:
    kind = code.split(":")[1] if ":" in code else ""
    item = STAR_ITEMS.get(kind)
    if item is None:
        raise NotFoundError("Такой покупки нет")
    if _credits(club).get(kind):
        raise ConflictError("Уже оплачено — сначала используй")
    trip = await _refresh(db, club, config, datetime.now(timezone.utc))
    if kind == "rush" and (trip is None or trip.status != "travel"):
        raise ConflictError("Скаут сейчас не в поездке")
    if kind == "check" and (trip is None or trip.status != "report" or (trip.report or {}).get("checked")):
        raise ConflictError("Сейчас нечего проверять")
    return f"Скаут: {item['name']}", f"«{club.name}»: {item['about']}", int(_cfg(config)[f"scout_{kind}_stars"])


async def stars_order(db: AsyncSession, club: ManagerClub, code: str, config) -> tuple[str, str, str, int]:
    name, about, price = await _stars_check(db, club, code, config)
    if price <= 0:
        raise ConflictError("Сейчас не продаётся")
    return f"manager:{code}", name, about, price


async def validate_stars(db: AsyncSession, club: ManagerClub, code: str, amount: int, config) -> tuple[bool, str]:
    try:
        _name, _about, price = await _stars_check(db, club, code, config)
    except (ConflictError, NotFoundError) as exc:
        return False, exc.message
    return (price > 0 and price == amount, "Цена изменилась — открой покупку заново")


async def deliver_stars(db: AsyncSession, club: ManagerClub, code: str, config) -> dict:
    """Paid already — never refuses: used at once when it can be, else kept as a credit."""
    kind = code.split(":")[1] if ":" in code else ""
    now = datetime.now(timezone.utc)
    trip = await _refresh(db, club, config, now)
    if kind == "rush" and trip is not None and trip.status == "travel":
        trip.ends_at = now
        await _arrive(db, trip, club, config)
    elif kind == "check" and trip is not None and trip.status == "report" and not (trip.report or {}).get("checked"):
        trip.report = {**(trip.report or {}), "checked": True}
    else:
        credits = _credits(club)
        credits[kind] = credits.get(kind, 0) + 1
        _set_credits(club, credits)
    return {"kind": "manager_scout", "name": STAR_ITEMS.get(kind, {}).get("name", "Скаут")}
