"""«Переговоры»: a contract bargained over in turns, staged as a meeting in
the president's office.

Subjects (`ManagerNegotiation.subject`, `ref_id`):
- "coach" — a coach of the market (an npc answers at once) or a user on his
  coach career (he answers in his own time); ManagerCoach.id;
- "player" — a user's «Мой игрок» / «Воспитанник» the club made an offer to
  (manager_service.make_offer opens it; the player answers); ManagerContract.id;
- "npc" — a catalog footballer through his agent (answers at once); Player.id,
  `terms["kind"]` buy | loan.

Clauses (all ints in `terms`): wage (coach npc / catalog — euros a season,
a catalog one at the base rate; users — coins a season), seasons 1–3,
signing (euros once: a coach's signing-on fee, an agent's fee), title_bonus
(a coach, paid if the league is won), release (euros: the fee at which his
club must let him go — 0 = none), budget (a coach: the transfer money he is
promised for the window), role (a user's player: 2 starter, 1 rotation, 0 any).

An npc has hidden demands (`hidden`): the ask and the floor of every clause,
its weights (by the coach's character / the agent's greed), the preferred
length, and patience. Each offer is scored 0..1.3 per clause; ≥ 0.97 overall
(and never under the wage floor) is a deal. Otherwise he gives in
`talks_concede_pct` % of the gap, loses a point of patience (two if the offer
got worse) and says what bothers him most; at zero patience he walks out.
Users bargain freely: accept, counter, walk; after `talks_rounds` club offers
the last word is accept or walk. A turn waits `talks_turn_hours`, then the
talks expire (lazily, on reads).
"""
import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerCoach, ManagerContract, ManagerNegotiation
from app.models.player import Player
from app.models.user import User
from app.services import manager_coach as coach
from app.services import manager_coaches as coaches
from app.services import manager_finance as finance
from app.services.game_config_service import get_config
from app.services.notification_service import notify

RELATED = "manager_club"
SUBJECTS = ("coach", "player", "npc")
MORE = ("wage", "signing", "title_bonus", "budget", "goal_bonus", "promo_bonus")  # the other side wants more
CLAUSE_LABELS = {
    "wage": "Зарплата за сезон", "seasons": "Срок", "signing": "Подъёмные", "title_bonus": "Бонус за чемпионство",
    "release": "Отступные", "budget": "Трансферный бюджет", "role": "Роль в команде",
    "goal_bonus": "Бонус за гол или пас", "promo_bonus": "Бонус за повышение", "goal": "Цель на сезон",
}
GOALS = {0: "Без цели", 1: "Верхняя половина", 2: "Повышение", 3: "Чемпионство"}
# A coach about a season goal: most want an easy one, the ambitious like a big one.
GOAL_SAT = {"default": [1.0, 0.94, 0.84, 0.72], "ambitious": [0.9, 1.0, 1.06, 1.12]}
AMBITIOUS = {"gambler", "portuguese", "motivator", "german", "englishman"}
ROLES = {2: "Игрок основы", 1: "Ротация", 0: "Без обещаний"}

# Character → what matters to the coach (weights; the rest 1).
TRAIT_WEIGHTS = {
    "portuguese": {"wage": 5, "budget": 3, "signing": 2},
    "spaniard": {"budget": 3, "seasons": 2},
    "frenchman": {"seasons": 2, "release": 2},
    "englishman": {"wage": 3, "seasons": 2},
    "german": {"budget": 2, "title_bonus": 2},
    "italian": {"wage": 3, "release": 2},
    "strategist": {"seasons": 2, "budget": 2},
    "motivator": {"title_bonus": 3, "signing": 2},
    "iron": {"seasons": 3},
    "gambler": {"signing": 3, "title_bonus": 2},
    "mentor": {"seasons": 4, "release": 2},
    "pragmatist": {"wage": 4, "title_bonus": 2},
}
TRAIT_SEASONS = {"mentor": 3, "iron": 3, "gambler": 1, "portuguese": 2, "englishman": 2, "strategist": 3}
GREEDY = {"portuguese": 0.35, "gambler": 0.3, "pragmatist": 0.25, "italian": 0.2}

LINES = {
    "accept": ["По рукам! Где подписать?", "Договорились. Жму руку.", "Отличные условия — я в деле!"],
    "wage": ["Деньги — главное. Нужно {ask}.", "За такую зарплату я не работаю. Хочу {ask}.", "Зарплата слабая: {ask} — и обсуждаем."],
    "signing": ["Без подъёмных не обойтись: {ask}.", "Подъёмные {ask} — моё условие."],
    "title_bonus": ["Добавьте бонус за чемпионство — {ask}.", "Я играю на победу. Бонус {ask} за титул."],
    "budget": ["Мне нужны деньги на трансферы: {ask}.", "Без трансферного бюджета {ask} я не потяну этот клуб."],
    "release": ["Отступные слишком высокие — не хочу быть заложником. Максимум {ask}.", "Снизьте отступные до {ask}."],
    "seasons": ["Хочу контракт на {ask} сез.", "Мне нужен срок {ask} сез."],
    "role": ["Мне нужно место в основе.", "Пообещайте игровое время."],
    "goal_bonus": ["Он забивает — пусть получает за каждый гол: {ask}.", "Бонус за гол или пас — {ask}, и обсуждаем."],
    "promo_bonus": ["Выйдете в дивизион выше — {ask} сверху.", "Бонус за повышение {ask} — обязательно."],
    "goal": ["Цель «{ask}» — слишком смело для этого состава.", "Давайте реальную цель: «{ask}»."],
    "worse": ["Вы ухудшили предложение?! Это неуважение.", "Шаг назад? Так не договариваются."],
    "bluff": ["Мне звонили из другого клуба — думайте быстрее.", "У меня есть ещё варианты."],
    "walk": ["Мне это неинтересно. До свидания.", "Мы зря тратим время. Я ухожу."],
    "last": ["Это моё последнее слово.", "Больше уступать не буду."],
}


def _cfg(config) -> dict:
    return finance.cfg(config)


def _pick(lines: list[str], rng: random.Random, **kw) -> str:
    return rng.choice(lines).format(**kw)


def _money_text(key: str, value: int, users_coins: bool) -> str:
    from app.services import manager_service as ms

    if key == "seasons":
        return f"{value}"
    if key == "role":
        return ROLES.get(value, "")
    if key == "goal":
        return GOALS.get(value, "")
    if key in ("goal_bonus", "promo_bonus") and users_coins:
        return f"{value} мон."
    if key == "wage" and users_coins:
        return f"{value} мон."
    return ms.money(value)


# --- clause specs ------------------------------------------------------------------------------

def clauses(n: ManagerNegotiation, config) -> list[dict]:
    """The clauses of these talks with their ranges (for the UI and the checks)."""
    base = dict((n.hidden or {}).get("base") or {})
    coins = bool((n.hidden or {}).get("coins"))
    wage_max = int(base.get("wage_max") or 0)
    out = []

    def add(key, kind, lo, hi, step):
        out.append({"key": key, "label": CLAUSE_LABELS[key], "kind": kind, "min": int(lo), "max": int(max(lo, hi)), "step": int(max(1, step))})

    if n.subject == "coach":
        w = int(base.get("wage") or 1)
        add("wage", "coins" if coins else "money", 0, wage_max or w * 3, max(1, w // 20) if not coins else 25)
        add("seasons", "seasons", 1, 3, 1)
        if not coins:
            add("signing", "money", 0, w * 2, max(1, w // 10))
        add("title_bonus", "coins" if coins else "money", 0, (wage_max // 2) if coins else w, max(1, w // 10) if not coins else 25)
        rel = int(base.get("release") or w * 2)
        add("release", "money", 0, rel * 3, max(1, rel // 10))
        add("budget", "money", 0, int(base.get("grant") or w * 10), max(1, int(base.get("grant") or w * 10) // 40))
        add("goal", "goal", 0, 3, 1)
    elif n.subject == "player":
        add("wage", "coins", 0, wage_max, 25)
        add("goal_bonus", "coins", 0, max(5, wage_max * int(_cfg(config)["bonus_goal_max_pct"]) // 100), 5)
        add("promo_bonus", "coins", 0, max(25, wage_max * int(_cfg(config)["bonus_promo_max_pct"]) // 100), 25)
        if (n.terms or {}).get("kind") != "loan":
            add("seasons", "seasons", 1, 3, 1)
        add("role", "role", 0, 2, 1)
        if (n.terms or {}).get("kind") != "loan":
            v = int(base.get("value") or 1_000_000)
            add("release", "money", 0, v * 5, max(1, v // 10))
    else:  # npc
        w = int(base.get("wage") or 1)
        add("wage", "money", w * 7 // 10, w * 2, max(1, w // 20))
        if (n.terms or {}).get("kind") == "buy":
            add("seasons", "seasons", 1, 3, 1)
        v = int(base.get("value") or w * 10)
        add("signing", "money", 0, max(1, v // 5), max(1, v // 100))
        add("goal_bonus", "money", 0, max(1, w * 2 * int(_cfg(config)["bonus_goal_max_pct"]) // 100), max(1, w // 400))
        add("promo_bonus", "money", 0, max(1, w * 2 * int(_cfg(config)["bonus_promo_max_pct"]) // 100), max(1, w // 40))
    return out


def _clean(n: ManagerNegotiation, raw: dict, config) -> dict:
    """The offer within the clauses' ranges (unknown keys dropped)."""
    terms = {"kind": (n.terms or {}).get("kind")} if (n.terms or {}).get("kind") else {}
    for c in clauses(n, config):
        v = raw.get(c["key"], (n.terms or {}).get(c["key"], c["min"]))
        try:
            v = int(v)
        except (TypeError, ValueError):
            raise ConflictError(f"{c['label']}: нужно число") from None
        if not c["min"] <= v <= c["max"]:
            raise ConflictError(f"{c['label']}: от {c['min']} до {c['max']}")
        terms[c["key"]] = v
    return terms


# --- an npc's demands ---------------------------------------------------------------------------

def _hidden_coach(row: ManagerCoach, club: ManagerClub, config, rng: random.Random) -> dict:
    w = coaches.ask_wage(row, club.division, config)
    greed = 1.1 + rng.random() * 0.25 + GREEDY.get(row.trait, 0) + coaches.stars(row.reputation) * 0.03
    grant = finance.grant_of(club.division, config)
    release_default = coaches.wage_eur(row, config) * 2 if row.wage else w * 2 * int(_cfg(config)["coach_release_x"])
    weights = {"wage": 3, "seasons": 1, "signing": 1, "title_bonus": 1, "release": 1, "budget": 1, "goal": 2,
               **TRAIT_WEIGHTS.get(row.trait, {})}
    ambitious = row.trait in AMBITIOUS
    return {
        "npc": True, "coins": False, "trait": row.trait,
        "base": {"wage": w, "grant": grant, "release": release_default},
        "ask": {"wage": int(w * greed), "signing": int(w * rng.uniform(0.0, 0.6)), "title_bonus": int(w * rng.uniform(0.1, 0.5)),
                "budget": int(grant * rng.uniform(0.03, 0.25)), "release": int(release_default * 0.6),
                "goal": 2 if ambitious else rng.randint(0, 1)},
        "floor": {"wage": int(w * 0.85), "signing": 0, "title_bonus": 0, "budget": 0},
        "goal_sat": GOAL_SAT["ambitious" if ambitious else "default"],
        "release_hi": int(release_default * 1.6),
        "seasons": TRAIT_SEASONS.get(row.trait, rng.randint(1, 3)),
        "weights": weights,
        "patience": rng.randint(*[int(x) for x in (_cfg(config)["talks_patience"] + [3, 5])[:2]]),
        "score": 0.0,
    }


def _hidden_agent(player: Player, kind: str, base_wage: int, value: int, division_rating: int, config, rng: random.Random) -> dict:
    lo, hi = [float(x) for x in (_cfg(config)["talks_agent_fee_pct"] + [0, 8])[:2]]
    star = player.rating >= division_rating + 3
    greed = 1.05 + rng.random() * 0.2 + (0.1 if star else 0)
    weights = {"wage": 3, "signing": 2, "seasons": 1 if kind == "buy" else 0, "goal_bonus": 1, "promo_bonus": 1}
    attacker = player.position.value in ("ST", "CF", "LW", "RW", "CAM")
    return {
        "npc": True, "coins": False, "agent": True,
        "base": {"wage": base_wage, "value": value},
        "ask": {"wage": int(base_wage * greed), "signing": int(value * rng.uniform(lo, hi) / 100),
                "goal_bonus": int(base_wage * rng.uniform(0.01, 0.04) * (1.5 if attacker else 0.5)),
                "promo_bonus": int(base_wage * rng.uniform(0.1, 0.4))},
        "floor": {"wage": int(base_wage * 0.85), "signing": 0, "goal_bonus": 0, "promo_bonus": 0},
        "seasons": 3 if star else rng.randint(1, 3),
        "weights": weights,
        "patience": rng.randint(*[int(x) for x in (_cfg(config)["talks_patience"] + [3, 5])[:2]]),
        "score": 0.0,
    }


def _sat(key: str, v: int, h: dict) -> float:
    ask, floor = h["ask"], h["floor"]
    if key in MORE:
        a, f = int(ask.get(key, 0)), int(floor.get(key, 0))
        if a <= f:
            return 1.0 if v >= a else 0.0
        return max(0.0, min(1.3, (v - f) / (a - f)))
    if key == "release":
        hi, a = int(h.get("release_hi", 0)), int(ask.get("release", 0))
        if v <= 0:
            return 1.3
        if hi <= a:
            return 1.0 if v <= a else 0.0
        return max(0.0, min(1.3, (hi - v) / (hi - a)))
    if key == "seasons":
        return max(0.0, 1.0 - 0.35 * abs(int(v) - int(h.get("seasons", 2))))
    if key == "goal":
        sat = list(h.get("goal_sat") or GOAL_SAT["default"])
        return float(sat[max(0, min(len(sat) - 1, int(v)))])
    return 1.0


def score(terms: dict, h: dict) -> tuple[float, Optional[str]]:
    """(0..1.3, the clause that bothers him most)."""
    weights = {k: float(w) for k, w in (h.get("weights") or {}).items() if w and k in terms}
    if not weights:
        return 1.0, None
    sats = {k: _sat(k, int(terms[k]), h) for k in weights}
    total = sum(weights[k] * sats[k] for k in weights) / sum(weights.values())
    worst = min(weights, key=lambda k: (sats[k] - 1) * weights[k])
    return round(total, 3), (worst if sats[worst] < 0.95 else None)


def _concede(h: dict, terms: dict, config) -> None:
    pct = float(_cfg(config)["talks_concede_pct"]) / 100
    for k in MORE:
        if k in h["ask"]:
            target = max(int(h["floor"].get(k, 0)), int(terms.get(k, 0)))
            h["ask"][k] = int(h["ask"][k] - (h["ask"][k] - target) * pct) if h["ask"][k] > target else h["ask"][k]
    if "release" in h["ask"] and "release_hi" in h:
        h["ask"]["release"] = int(h["ask"]["release"] + (h["release_hi"] - h["ask"]["release"]) * pct / 2)


def _counter(n: ManagerNegotiation, h: dict, config) -> dict:
    out = dict(n.terms or {})
    for k in h["ask"]:
        if k in out:
            out[k] = int(h["ask"][k])
    if "seasons" in out and h.get("weights", {}).get("seasons"):
        out["seasons"] = int(h.get("seasons", out["seasons"]))
    return _clamp(n, out, config)


def _clamp(n: ManagerNegotiation, terms: dict, config) -> dict:
    out = dict(terms)
    for c in clauses(n, config):
        if c["key"] in out:
            out[c["key"]] = max(c["min"], min(c["max"], int(out[c["key"]])))
    return out


def _npc_answer(n: ManagerNegotiation, config, rng: random.Random) -> None:
    """An npc weighs the offer on the table: a deal, a counter, or he walks."""
    h = dict(n.hidden or {})
    h["ask"], h["floor"] = dict(h["ask"]), dict(h["floor"])
    s, worst = score(n.terms, h)
    below = "wage" in n.terms and int(n.terms["wage"]) < int(h["floor"].get("wage", 0))
    prev = float(h.get("score") or 0.0)
    n.mood = max(0, min(100, int(s * 80)))
    if s >= 0.97 and not below:
        n.status = "agreed"
        _say(n, "other", _pick(LINES["accept"], rng), n.terms)
        h["score"] = s
        n.hidden = h
        return
    h["patience"] = int(h.get("patience", 3)) - (2 if n.round > 1 and s < prev - 0.02 else 1)
    h["score"] = s
    if h["patience"] <= 0 or n.round >= int(_cfg(config)["talks_rounds"]) + 1:
        n.status = "walked"
        _say(n, "other", _pick(LINES["walk"], rng), None)
        n.hidden = h
        return
    _concede(h, n.terms, config)
    n.ask = _counter(n, h, config)
    worse = n.round > 1 and s < prev - 0.02
    key = "wage" if below else (worst or "wage")
    text = _pick(LINES["worse"], rng) + " " if worse else ""
    text += _pick(LINES.get(key, LINES["wage"]), rng, ask=_money_text(key, int(n.ask.get(key, 0)), bool(h.get("coins"))))
    if h["patience"] == 1:
        text += " " + _pick(LINES["last"], rng)
    elif rng.random() < 0.25:
        text += " " + _pick(LINES["bluff"], rng)
    _say(n, "other", text, n.ask)
    n.turn = "club"
    n.hidden = h


def _say(n: ManagerNegotiation, who: str, text: str, terms: Optional[dict]) -> None:
    n.history = [*(n.history or []), {"who": who, "text": text, "terms": dict(terms) if terms else None,
                                      "at": datetime.now(timezone.utc).isoformat()}][-30:]
    flag_modified(n, "history")


# --- reading -----------------------------------------------------------------------------------

async def _expire(db: AsyncSession, rows: list[ManagerNegotiation], now: Optional[datetime] = None) -> None:
    """The turn's time is up: the talks end; both sides are told who kept
    silent (an offer to a user's player is withdrawn with them)."""
    now = now or datetime.now(timezone.utc)
    changed = False
    for n in rows:
        if n.status == "open" and n.deadline is not None and _aware(n.deadline) < now:
            n.status = "expired"
            _say(n, n.turn, "⏱ Время на ответ вышло.", None)
            n.version += 1
            n.updated_at = now
            changed = True
            await _expired_told(db, n, now)
    if changed:
        await db.flush()


async def _expired_told(db: AsyncSession, n: ManagerNegotiation, now: datetime) -> None:
    club = await db.get(ManagerClub, n.club_id)
    if n.subject == "player":
        contract = await db.get(ManagerContract, n.ref_id)
        if contract is not None and contract.status == "offered":
            contract.status = "cancelled"
            contract.decided_at = now
    name = club.name if club else "Клуб"
    silent = "клуб" if n.turn == "club" else "собеседник"
    for uid in {club.owner_id if club else None, n.user_id} - {None}:
        await notify(db, uid, NotificationType.manager_event, "⏱ Переговоры истекли",
                     f"«{name}»: {silent} не ответил вовремя — переговоры закрыты", related_object_type=RELATED,
                     related_object_id=n.club_id)


async def sweep(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """The bot's manager sweep: expire the talks whose turn ran out and remind
    the side to move shortly before (once a turn). Returns expired talks."""
    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    rows = (await db.execute(
        select(ManagerNegotiation).where(ManagerNegotiation.status == "open", ManagerNegotiation.deadline.is_not(None))
        .with_for_update(skip_locked=True)
    )).scalars().all()
    due = [n for n in rows if _aware(n.deadline) < now]
    await _expire(db, due, now)
    soon = now + timedelta(minutes=float(_cfg(config)["talks_remind_minutes"]))
    for n in rows:
        if n.status != "open" or _aware(n.deadline) > soon:
            continue
        hidden = dict(n.hidden or {})
        mark = f"{n.round}:{n.turn}"
        if hidden.get("reminded") == mark:
            continue
        club = await db.get(ManagerClub, n.club_id)
        uid = (club.owner_id if club else None) if n.turn == "club" else n.user_id
        if uid:
            left = max(1, int((_aware(n.deadline) - now).total_seconds() // 60))
            await notify(db, uid, NotificationType.manager_event, "⏱ Переговоры: твой ход",
                         f"«{club.name if club else 'Клуб'}»: осталось {left} мин — ответь, иначе переговоры закроются",
                         related_object_type=RELATED, related_object_id=n.club_id)
        n.hidden = {**hidden, "reminded": mark}
    await db.commit()
    return len(due)


def _aware(at: datetime) -> datetime:
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


async def _who(db: AsyncSession, n: ManagerNegotiation) -> dict:
    """The person across the table."""
    from app.services import manager_service as ms

    if n.subject == "coach":
        row = await db.get(ManagerCoach, n.ref_id)
        t = coach.TRAITS.get(row.trait if row else "", coach.TRAITS[coach.INTERIM])
        return {"name": row.name if row else "Тренер", "kind": "coach", "trait": row.trait if row else None,
                "title": t["title"], "emoji": t["emoji"], "nation": t["name"], "quote": t["quote"],
                "stars": coaches.stars(row.reputation) if row else 1, "user": bool(row and row.kind == "user")}
    if n.subject == "player":
        c = await db.get(ManagerContract, n.ref_id)
        user = await db.get(User, c.user_id) if c else None
        mp = await ms._person(db, c.user_id, ms._subject(c), await get_config(db)) if c else None
        return {"name": mp.name if mp else ms._name(user), "kind": "player", "user": True, "rating": mp.rating if mp else None,
                "position": (mp.position.value if hasattr(mp.position, "value") else mp.position) if mp else None,
                "owner": ms._name(user), "emoji": "⚽"}
    p = await db.get(Player, n.ref_id)
    return {"name": "Агент " + (p.display_name if p else "футболиста"), "kind": "agent", "user": False,
            "player": p.display_name if p else None, "rating": p.rating if p else None,
            "position": p.position.value if p else None, "photo": p.image_path if p else None, "emoji": "💼"}


async def out(db: AsyncSession, n: ManagerNegotiation, viewer: User, config) -> dict:
    club = await db.get(ManagerClub, n.club_id)
    side = "club" if club is not None and club.owner_id == viewer.id else "other"
    h = n.hidden or {}
    return {
        "id": n.id, "subject": n.subject, "ref_id": n.ref_id, "status": n.status, "turn": n.turn, "round": n.round,
        "rounds": int(_cfg(config)["talks_rounds"]), "terms": dict(n.terms or {}), "ask": dict(n.ask or {}),
        "mood": n.mood, "patience": int(h.get("patience", 0)) if h.get("npc") else None,
        "history": list(n.history or []), "clauses": clauses(n, config), "version": n.version,
        "deadline": _aware(n.deadline).isoformat() if n.deadline else None, "side": side,
        "my_turn": n.status == "open" and n.turn == side, "club": {"id": club.id, "name": club.name, "look": club.look} if club else None,
        "who": await _who(db, n), "coins": bool(h.get("coins")),
        "last_word": n.round > int(_cfg(config)["talks_rounds"]),
    }


async def list_for(db: AsyncSession, user: User, subject: Optional[str] = None, side_only: bool = False) -> list[dict]:
    """Open and recent talks of the user's club and the ones he is the other
    side of (`side_only`: just those — a user-coach's offers, not his own
    club's talks with other coaches)."""
    from app.services import manager_service as ms

    config = await get_config(db)
    club = None if side_only else await ms._owned_club(db, user.id)
    cond = [ManagerNegotiation.user_id == user.id]
    if club is not None:
        cond.append(ManagerNegotiation.club_id == club.id)
    stmt = select(ManagerNegotiation).where(or_(*cond)).order_by(ManagerNegotiation.id.desc()).limit(20)
    if subject:
        stmt = stmt.where(ManagerNegotiation.subject == subject)
    rows = list((await db.execute(stmt)).scalars().all())
    await _expire(db, rows)
    await db.commit()
    return [await out(db, n, user, config) for n in rows if n.status == "open" or _recent(n)]


def _recent(n: ManagerNegotiation) -> bool:
    return (datetime.now(timezone.utc) - _aware(n.updated_at)) < timedelta(days=2)


async def get(db: AsyncSession, user: User, nid: int) -> dict:
    config = await get_config(db)
    n = await _mine(db, user, nid)
    await _expire(db, [n])
    await db.commit()
    return await out(db, n, user, config)


async def _mine(db: AsyncSession, user: User, nid: int, lock: bool = False) -> ManagerNegotiation:
    stmt = select(ManagerNegotiation).where(ManagerNegotiation.id == nid)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    n = (await db.execute(stmt)).scalar_one_or_none()
    if n is None:
        raise NotFoundError("Переговоры не найдены")
    club = await db.get(ManagerClub, n.club_id)
    if n.user_id != user.id and (club is None or club.owner_id != user.id):
        raise NotFoundError("Переговоры не найдены")
    return n


# --- opening -----------------------------------------------------------------------------------

async def _open_one(db: AsyncSession, club: ManagerClub, subject: str, ref_id: int) -> Optional[ManagerNegotiation]:
    """Talks already open with this side (one at a time): «Пригласить» again just returns to the table."""
    rows = (await db.execute(select(ManagerNegotiation).where(
        ManagerNegotiation.club_id == club.id, ManagerNegotiation.subject == subject,
        ManagerNegotiation.ref_id == ref_id, ManagerNegotiation.status == "open"))).scalars().all()
    await _expire(db, list(rows))
    return next((n for n in rows if n.status == "open"), None)


def _turn_hours(config) -> str:
    h = float(_cfg(config)["talks_turn_hours"])
    return f"{int(h * 60)} мин" if h < 1 else f"{h:g} ч"


def _deadline(config) -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=float(_cfg(config)["talks_turn_hours"]))


async def open_coach(db: AsyncSession, user: User, coach_id: int, raw: dict) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    if not coaches.enabled(config):
        raise ConflictError("Тренерский рынок выключен")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    row = await db.get(ManagerCoach, coach_id)  # a coach is hired any time, mid-season too
    if row is None or (row.kind == "user" and row.user_id == user.id):
        raise NotFoundError("Тренер не найден")
    if row.club_id == club.id:
        raise ConflictError("Он и так тренирует твой клуб")
    if row.club_id is None and not row.seeking:
        raise ConflictError("Тренер сейчас не ищет работу")
    why = await coaches.can_coach(db, row, club, config) or await coaches.poach_block(db, row, club, config)
    if why:
        raise ConflictError(why)
    if (open_ := await _open_one(db, club, "coach", row.id)) is not None:
        await db.commit()
        return await out(db, open_, user, config)
    rng = random.Random(f"talks:{club.id}:{row.id}:{datetime.now(timezone.utc).isoformat()}")
    n = ManagerNegotiation(club_id=club.id, subject="coach", ref_id=row.id, status="open", turn="other", round=1,
                           terms={}, ask={}, history=[], mood=60)
    if row.kind == "user":
        n.user_id = row.user_id
        n.hidden = {"npc": False, "coins": True, "base": {"wage": coaches.ask_wage(row, club.division, config),
                                                          "wage_max": int(config.manager_live_wage_max),
                                                          "release": coaches.ask_wage(row, club.division, config) * int(config.manager_wage_eur_per_coin) * 4,
                                                          "grant": finance.grant_of(club.division, config)}}
    else:
        n.hidden = _hidden_coach(row, club, config, rng)
    n.terms = _clean(n, raw, config)
    db.add(n)
    await db.flush()
    await _after_club_offer(db, n, club, config, rng, first=True)
    await db.commit()
    return await out(db, n, user, config)


async def open_npc(db: AsyncSession, user: User, player_id: int, kind: str, raw: dict) -> dict:
    from app.services import manager_service as ms

    config = await get_config(db)
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    if kind not in ("buy", "loan"):
        raise ConflictError("Купить или взять в аренду")
    await ms._ensure_window(db, club)
    player = await db.get(Player, player_id)
    if player is None or not player.is_active or player.path_talent_code is not None:
        raise NotFoundError("Футболист не найден")
    if player_id in await ms._taken_players(db):
        raise ConflictError("Он уже играет за другой клуб")
    if (open_ := await _open_one(db, club, "npc", player.id)) is not None:
        await db.commit()
        return await out(db, open_, user, config)
    terms_base = ms.npc_terms(player.rating, config, club.division)
    base_wage = ms.npc_base_wage(terms_base, kind, config)
    rng = random.Random(f"agent:{club.id}:{player.id}:{datetime.now(timezone.utc).isoformat()}")
    n = ManagerNegotiation(club_id=club.id, subject="npc", ref_id=player.id, status="open", turn="other", round=1,
                           terms={"kind": kind}, ask={}, history=[], mood=60)
    n.hidden = _hidden_agent(player, kind, base_wage, terms_base["value"], ms._division_rating(club.division, config), config, rng)
    n.terms = _clean(n, {"wage": base_wage, "seasons": 2, "signing": 0, **raw}, config)
    db.add(n)
    await db.flush()
    await _after_club_offer(db, n, club, config, rng, first=True)
    await db.commit()
    return await out(db, n, user, config)


async def open_player(db: AsyncSession, club: ManagerClub, contract: ManagerContract, value: int, wage_max: int, config) -> None:
    """manager_service.make_offer made an offer: the player answers in the talks (no commit)."""
    n = ManagerNegotiation(club_id=club.id, subject="player", ref_id=contract.id, user_id=contract.user_id, status="open",
                           turn="other", round=1, ask={}, history=[], mood=60,
                           hidden={"npc": False, "coins": True, "base": {"wage_max": wage_max, "value": value}})
    n.terms = {"kind": contract.kind, "wage": int(contract.wage), "seasons": int(contract.seasons_total), "role": 1, "release": 0,
               "goal_bonus": 0, "promo_bonus": 0}
    n.terms = _clamp(n, n.terms, config)
    n.deadline = _deadline(config)
    _say(n, "club", "Мы хотим видеть тебя в команде. Вот наши условия.", n.terms)
    db.add(n)
    await db.flush()


# --- moves ---------------------------------------------------------------------------------------

async def _after_club_offer(db: AsyncSession, n: ManagerNegotiation, club: ManagerClub, config, rng, first=False) -> None:
    _say(n, "club", "Наше предложение." if not first else "Рады встрече. Вот что мы предлагаем.", n.terms)
    n.turn = "other"
    if (n.hidden or {}).get("npc"):
        _npc_answer(n, config, rng)
        if n.status == "agreed":
            await _execute(db, n, config)
    else:
        n.deadline = _deadline(config)
        if n.user_id:
            await notify(db, n.user_id, NotificationType.manager_event, f"🤝 Переговоры: «{club.name}»",
                         f"Клуб сделал предложение — ответь за {_turn_hours(config)}", related_object_type=RELATED,
                         related_object_id=club.id)
    n.updated_at = datetime.now(timezone.utc)
    n.version += 1


def _check(n: ManagerNegotiation, version: Optional[int]) -> None:
    if n.status != "open":
        raise ConflictError("Переговоры уже закончены")
    if version is not None and int(version) != n.version:
        raise ConflictError("Пока ты думал, условия изменились — посмотри ещё раз")


async def offer(db: AsyncSession, user: User, nid: int, raw: dict, version: Optional[int] = None) -> dict:
    """The side whose turn it is puts terms on the table (the club: an
    offer; a user on the other side: a counter-offer)."""
    config = await get_config(db)
    n = await _mine(db, user, nid, lock=True)
    await _expire(db, [n])
    _check(n, version)
    club = (await db.execute(select(ManagerClub).where(ManagerClub.id == n.club_id).with_for_update()
                             .execution_options(populate_existing=True))).scalar_one()
    side = "club" if club.owner_id == user.id else "other"
    if n.turn != side:
        raise ConflictError("Сейчас ход другой стороны — ждём ответа")
    terms = _clean(n, raw, config)
    rng = random.Random(f"talks:{n.id}:{n.round}:{n.version}")
    if side == "club":
        if n.round > int(_cfg(config)["talks_rounds"]):
            raise ConflictError("Раунды закончились — прими условия или уходи")
        n.round += 1
        n.terms = terms
        await _after_club_offer(db, n, club, config, rng)
    else:
        if n.round > int(_cfg(config)["talks_rounds"]):
            raise ConflictError("Это последний раунд — прими условия или откажись")
        n.ask = terms
        _say(n, "other", (raw.get("text") or "Мои условия такие.")[:140], terms)
        n.turn = "club"
        n.deadline = _deadline(config)
        n.version += 1
        n.updated_at = datetime.now(timezone.utc)
        await notify(db, club.owner_id, NotificationType.manager_event, "🤝 Встречное предложение",
                     f"Открой переговоры и ответь за {_turn_hours(config)}", related_object_type=RELATED, related_object_id=club.id)
    await db.commit()
    return await out(db, n, user, config)


async def accept(db: AsyncSession, user: User, nid: int, version: Optional[int] = None) -> dict:
    """Agree to what the other side put on the table."""
    config = await get_config(db)
    n = await _mine(db, user, nid, lock=True)
    await _expire(db, [n])
    _check(n, version)
    club = (await db.execute(select(ManagerClub).where(ManagerClub.id == n.club_id).with_for_update()
                             .execution_options(populate_existing=True))).scalar_one()
    side = "club" if club.owner_id == user.id else "other"
    if n.turn != side:
        raise ConflictError("Сейчас ход другой стороны")
    if side == "club":
        if not n.ask:
            raise ConflictError("Принимать нечего — сделай предложение")
        n.terms = dict(n.ask)
        _say(n, "club", "Принимаем ваши условия.", n.terms)
    else:
        _say(n, "other", "Согласен!", n.terms)
    n.status = "agreed"
    n.version += 1
    n.updated_at = datetime.now(timezone.utc)
    await _execute(db, n, config)
    await db.commit()
    return await out(db, n, user, config)


async def walk(db: AsyncSession, user: User, nid: int) -> dict:
    """Leave the table (the other side is told)."""
    from app.services import manager_service as ms

    config = await get_config(db)
    n = await _mine(db, user, nid, lock=True)
    if n.status != "open":
        raise ConflictError("Переговоры уже закончены")
    club = await db.get(ManagerClub, n.club_id)
    side = "club" if club is not None and club.owner_id == user.id else "other"
    n.status = "walked" if side == "other" else "cancelled"
    _say(n, side, "Мы не договоримся." if side == "club" else "Я отказываюсь.", None)
    n.version += 1
    n.updated_at = datetime.now(timezone.utc)
    if n.subject == "player":
        contract = await db.get(ManagerContract, n.ref_id)
        if contract is not None and contract.status == "offered":
            if side == "other":
                await db.commit()
                return await _decline_player(db, user, contract, n, config)
            contract.status = "cancelled"
            contract.decided_at = datetime.now(timezone.utc)
    other = n.user_id if side == "club" else (club.owner_id if club else None)
    if other:
        await notify(db, other, NotificationType.manager_event, "🤝 Переговоры сорваны",
                     f"«{club.name if club else 'Клуб'}»: стороны не договорились", related_object_type=RELATED,
                     related_object_id=n.club_id)
    await db.commit()
    _ = ms
    return await out(db, n, user, config)


async def _decline_player(db: AsyncSession, user: User, contract: ManagerContract, n: ManagerNegotiation, config) -> dict:
    from app.services import manager_service as ms

    await ms.respond_offer(db, user, contract.id, False)
    n = await _mine(db, user, n.id)
    return await out(db, n, user, config)


# --- the deal ------------------------------------------------------------------------------------

async def _execute(db: AsyncSession, n: ManagerNegotiation, config) -> None:
    """Agreed: sign the coach / the footballer / the player's contract. A
    deal that can't happen (the budget, the window) raises — nothing is kept."""
    from app.services import manager_service as ms

    club = await db.get(ManagerClub, n.club_id)
    owner = await db.get(User, club.owner_id)
    if n.subject == "coach":
        row = (await db.execute(select(ManagerCoach).where(ManagerCoach.id == n.ref_id).with_for_update()
                                .execution_options(populate_existing=True))).scalar_one()
        if row.club_id is None and not row.seeking:
            raise ConflictError("Тренер уже не ищет работу")
        await coaches.sign(db, club, row, n.terms, config)
    elif n.subject == "npc":
        await ms.sign_npc(db, owner, n.ref_id, n.terms.get("kind", "buy"), int(n.terms.get("seasons") or 1),
                          wage_base=int(n.terms.get("wage") or 0), signing=int(n.terms.get("signing") or 0), commit=False,
                          bonuses={k: int(n.terms.get(k) or 0) for k in ("goal_bonus", "promo_bonus")})
    else:
        contract = (await db.execute(select(ManagerContract).where(ManagerContract.id == n.ref_id).with_for_update()
                                     .execution_options(populate_existing=True))).scalar_one()
        if contract.status != "offered":
            raise ConflictError("Предложение уже неактуально")
        seasons = int(n.terms.get("seasons") or contract.seasons_total)
        contract.wage = int(n.terms.get("wage") or 0)
        contract.seasons_total = contract.seasons_left = seasons
        contract.terms = {k: int(n.terms[k]) for k in ("role", "release", "goal_bonus", "promo_bonus") if int(n.terms.get(k) or 0) > 0}
        await db.flush()
        player = await db.get(User, contract.user_id)
        await ms.respond_offer(db, player, contract.id, True, commit=False)
    n.status = "agreed"


def is_star(rating: int, division_rating: int, config) -> bool:
    return rating >= division_rating + int(_cfg(config)["star_gap"])


__all__ = ["SUBJECTS", "list_for", "get", "open_coach", "open_npc", "open_player", "offer", "accept", "walk",
           "clauses", "score", "is_star", "ForbiddenError"]
