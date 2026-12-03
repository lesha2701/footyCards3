import random
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload
from sqlalchemy.orm.attributes import flag_modified

from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError
from app.core.timeutil import ensure_aware
from app.models.card import UserCard
from app.models.enums import (
    BingoGoalType,
    MatchDifficulty,
    MatchResult,
    NotificationType,
    Rarity,
    TacticoMatchStatus,
    TacticoOpponentType,
    TransactionType,
)
from app.models.game_config import GameConfig
from app.services.player_identity import card_person
from app.models.player import Player
from app.models.tactico import TacticoMatch, TacticoQueueEntry, TacticoSquad, TacticoSquadCard
from app.models.user import User
from app.schemas.ranking import RankingMetric
from app.schemas.tactico import (
    TacticoCardOut,
    TacticoMatchOut,
    TacticoOpenChallengePreviewOut,
    TacticoRoundOut,
    TacticoSquadOut,
    TacticoStatsOut,
)
from app.services import anti_bot_service, bingo_service, league_service, ranking_service, stake_guard_service
from app.services.game_config_service import get_config
from app.services.lineup_service import CATEGORY_POSITIONS
from app.services.match_service import BOT_NAMES
from app.services.notification_service import notify
from app.services.path_service import is_path_card, is_plain_diamond
from app.services.player_stats_service import card_rating_bonus, effective_card_stats
from app.services.wallet_service import credit_coins, debit_coins, lock_user_for_update
from app.services import mascot_service

SQUAD_SIZE = 11
FRIEND_TURN_TIMEOUT_SECONDS = 15

_ATTACK_BONUS_POSITIONS = CATEGORY_POSITIONS["FWD"]
_DEFENSE_BONUS_POSITIONS = CATEGORY_POSITIONS["GK"] | CATEGORY_POSITIONS["DEF"]

_FLIP_RESULT = {MatchResult.win: MatchResult.loss, MatchResult.loss: MatchResult.win, MatchResult.draw: MatchResult.draw}
_BASE_RATING_DELTA = {MatchResult.win: 3, MatchResult.loss: -1, MatchResult.draw: 1}


# ---------------------------------------------------------------------------
# Squad
# ---------------------------------------------------------------------------

SQUAD_TEMPLATE_COUNT = 5
DEFAULT_SQUAD_TEMPLATE_NAMES = {i: f"Шаблон {i}" for i in range(1, SQUAD_TEMPLATE_COUNT + 1)}


def _squad_templates_query(user_id: int):
    return select(TacticoSquad).where(TacticoSquad.user_id == user_id).order_by(TacticoSquad.template_index)


async def _ensure_squad_templates(db: AsyncSession, user_id: int) -> list[TacticoSquad]:
    """Lazily seeds any of the 5 fixed template slots that don't exist yet
    for this user — same pattern as lineup_service._ensure_templates."""
    result = await db.execute(_squad_templates_query(user_id))
    templates = list(result.scalars().all())
    existing_indexes = {t.template_index for t in templates}
    missing = [i for i in range(1, SQUAD_TEMPLATE_COUNT + 1) if i not in existing_indexes]
    if not missing:
        return templates

    has_active = any(t.is_active for t in templates)
    try:
        async with db.begin_nested():
            for i in missing:
                db.add(TacticoSquad(
                    user_id=user_id, template_index=i, name=DEFAULT_SQUAD_TEMPLATE_NAMES[i],
                    is_active=(i == 1 and not has_active),
                ))
            await db.flush()
    except IntegrityError:
        pass

    result = await db.execute(_squad_templates_query(user_id))
    return list(result.scalars().all())


async def _get_squad_template_row(db: AsyncSession, user_id: int, template_index: int | None) -> TacticoSquad:
    templates = await _ensure_squad_templates(db, user_id)
    if template_index is None:
        return next(t for t in templates if t.is_active)
    if not 1 <= template_index <= SQUAD_TEMPLATE_COUNT:
        raise NotFoundError(f"template_index must be between 1 and {SQUAD_TEMPLATE_COUNT}")
    return next(t for t in templates if t.template_index == template_index)


async def _serialize_squad(db: AsyncSession, squad: TacticoSquad) -> TacticoSquadOut:
    config = await get_config(db)
    result = await db.execute(select(TacticoSquadCard).where(TacticoSquadCard.squad_id == squad.id))
    squad_cards = result.scalars().all()
    card_ids = [sc.user_card_id for sc in squad_cards]
    cards: list[UserCard] = []
    if card_ids:
        cards_result = await db.execute(
            select(UserCard).where(UserCard.id.in_(card_ids)).options(joinedload(UserCard.player))
        )
        # Filters out cards that left the user's ownership since being
        # squadded (e.g. an older squad set before is_in_tactico_squad
        # locking existed, since traded away) instead of surfacing a
        # phantom card the frontend can neither render nor deselect —
        # is_complete correctly drops to False so the player can just pick
        # a replacement, rather than getting a raw 403 loop on every save.
        cards = [c for c in cards_result.unique().scalars().all() if c.owner_id == squad.user_id]
    return TacticoSquadOut(
        template_index=squad.template_index, name=squad.name, is_active=squad.is_active,
        is_complete=len(cards) == SQUAD_SIZE, cards=cards,
        max_legendary=config.tactico_max_legendary_cards, max_epic=config.tactico_max_epic_cards,
        max_diamond=config.tactico_max_diamond_cards, max_path=config.tactico_max_path_cards,
    )


async def get_squad(db: AsyncSession, user: User, template_index: int | None = None) -> TacticoSquadOut:
    squad = await _get_squad_template_row(db, user.id, template_index)
    return await _serialize_squad(db, squad)


async def list_squad_templates(db: AsyncSession, user: User) -> list[TacticoSquadOut]:
    templates = await _ensure_squad_templates(db, user.id)
    return [await _serialize_squad(db, t) for t in templates]


async def rename_squad_template(db: AsyncSession, user: User, template_index: int, name: str) -> TacticoSquadOut:
    if not name.strip():
        raise ConflictError("Название не может быть пустым")
    squad = await _get_squad_template_row(db, user.id, template_index)
    squad.name = name.strip()[:64]
    db.add(squad)
    await db.commit()
    return await get_squad(db, user, template_index)


async def set_squad(
    db: AsyncSession, user: User, user_card_ids: list[int], template_index: int | None = None
) -> TacticoSquadOut:
    config = await get_config(db)
    unique_ids = list(dict.fromkeys(user_card_ids))
    if len(unique_ids) != SQUAD_SIZE:
        raise ConflictError(f"A Tactico squad must have exactly {SQUAD_SIZE} distinct cards")

    cards_result = await db.execute(
        select(UserCard).where(UserCard.id.in_(unique_ids)).options(joinedload(UserCard.player))
    )
    cards_by_id = {c.id: c for c in cards_result.unique().scalars().all()}
    if len(cards_by_id) != len(unique_ids):
        raise NotFoundError("One or more cards not found")
    for card in cards_by_id.values():
        if card.owner_id != user.id:
            raise ForbiddenError("You can only use your own cards in your Tactico squad")
        if card.is_locked_by_admin:
            raise ConflictError(f"Card #{card.serial_number} is locked and cannot be used")
        if card.is_locked_in_trade:
            raise ConflictError(f"Card #{card.serial_number} is locked in an active trade and cannot be used")
    # One footballer once: two copies (or versions) of the same player can't both play.
    if len({card_person(c) for c in cards_by_id.values()}) != len(cards_by_id):
        raise ConflictError("Один футболист не может быть в составе дважды")

    legendary_count = sum(1 for c in cards_by_id.values() if c.player.rarity == Rarity.legendary)
    epic_count = sum(1 for c in cards_by_id.values() if c.player.rarity == Rarity.epic)
    diamond_count = sum(1 for c in cards_by_id.values() if is_plain_diamond(c))
    path_count = sum(1 for c in cards_by_id.values() if is_path_card(c))
    if path_count > config.tactico_max_path_cards:
        raise ConflictError(f"Максимум {config.tactico_max_path_cards} карт «Академии» в составе Тактико")
    if legendary_count > config.tactico_max_legendary_cards:
        raise ConflictError(f"Максимум {config.tactico_max_legendary_cards} легендарных карт в составе Тактико")
    if epic_count > config.tactico_max_epic_cards:
        raise ConflictError(f"Максимум {config.tactico_max_epic_cards} эпических карт в составе Тактико")
    if diamond_count > config.tactico_max_diamond_cards:
        raise ConflictError(f"Максимум {config.tactico_max_diamond_cards} диамантовых карт в составе Тактико")

    squad = await _get_squad_template_row(db, user.id, template_index)
    old_result = await db.execute(select(TacticoSquadCard).where(TacticoSquadCard.squad_id == squad.id))
    old_squad_cards = old_result.scalars().all()
    old_card_ids = [sc.user_card_id for sc in old_squad_cards]

    # Trade/upgrade locking reflects only the ACTIVE template — editing a
    # template that isn't currently active must never touch
    # is_in_tactico_squad on any card.
    if squad.is_active and old_card_ids:
        old_cards_result = await db.execute(select(UserCard).where(UserCard.id.in_(old_card_ids)))
        for c in old_cards_result.scalars().all():
            c.is_in_tactico_squad = False
            db.add(c)
    for sc in old_squad_cards:
        await db.delete(sc)
    await db.flush()
    for card_id in unique_ids:
        if squad.is_active:
            cards_by_id[card_id].is_in_tactico_squad = True
            db.add(cards_by_id[card_id])
        db.add(TacticoSquadCard(squad_id=squad.id, user_card_id=card_id))

    await db.commit()
    return await get_squad(db, user, squad.template_index)


async def activate_squad_template(db: AsyncSession, user: User, template_index: int) -> TacticoSquadOut:
    """Mirrors lineup_service.activate_template exactly, for TacticoSquad —
    see that function's docstring for the shared-card/no-flicker reasoning."""
    templates = await _ensure_squad_templates(db, user.id)
    if not 1 <= template_index <= SQUAD_TEMPLATE_COUNT:
        raise NotFoundError(f"template_index must be between 1 and {SQUAD_TEMPLATE_COUNT}")
    new_active = next(t for t in templates if t.template_index == template_index)
    old_active = next((t for t in templates if t.is_active), None)

    if old_active is not None and old_active.id == new_active.id:
        return await get_squad(db, user, template_index)

    old_card_ids: set[int] = set()
    if old_active is not None:
        old_result = await db.execute(
            select(TacticoSquadCard.user_card_id).where(TacticoSquadCard.squad_id == old_active.id)
        )
        old_card_ids = set(old_result.scalars().all())
    new_result = await db.execute(
        select(TacticoSquadCard.user_card_id).where(TacticoSquadCard.squad_id == new_active.id)
    )
    new_card_ids = set(new_result.scalars().all())

    to_unlock = old_card_ids - new_card_ids
    to_lock = new_card_ids - old_card_ids
    touched_ids = to_unlock | to_lock
    if touched_ids:
        cards_result = await db.execute(select(UserCard).where(UserCard.id.in_(touched_ids)))
        for card in cards_result.scalars().all():
            card.is_in_tactico_squad = card.id in to_lock
            db.add(card)

    if old_active is not None:
        old_active.is_active = False
        db.add(old_active)
        # Flushed separately from setting the new row active — see
        # lineup_service.activate_template's identical comment for why
        # (SQLAlchemy doesn't guarantee same-table UPDATE ordering matches
        # db.add() call order, which can otherwise collide with the
        # partial unique index uq_tactico_squad_one_active_per_user).
        await db.flush()
    new_active.is_active = True
    db.add(new_active)

    await db.commit()
    return await get_squad(db, user, template_index)


# ---------------------------------------------------------------------------
# Stat / phase helpers
# ---------------------------------------------------------------------------

def _pick_phase() -> str:
    return random.choice(["attack", "defense"])


def _effective_stat(position: str, attack_rating: int, defense_rating: int, rating: int, phase: str, bonus_pct: float) -> float:
    """The number that actually decides a round: overall rating plus the
    phase-relevant sub-stat, with the sub-stat (never the overall rating)
    boosted by the position bonus."""
    base = attack_rating if phase == "attack" else defense_rating
    bonus_positions = _ATTACK_BONUS_POSITIONS if phase == "attack" else _DEFENSE_BONUS_POSITIONS
    stat = base * (1 + bonus_pct) if position in {p.value for p in bonus_positions} else float(base)
    return rating + stat


def _resolve_round_winner(user_snap: dict, opponent_snap: dict, phase: str, bonus_pct: float) -> str:
    user_val = _effective_stat(
        user_snap["position"], user_snap["attack_rating"], user_snap["defense_rating"], user_snap["rating"], phase, bonus_pct
    )
    opp_val = _effective_stat(
        opponent_snap["position"], opponent_snap["attack_rating"], opponent_snap["defense_rating"],
        opponent_snap["rating"], phase, bonus_pct,
    )
    if user_val > opp_val:
        return "user"
    if opp_val > user_val:
        return "opponent"
    return "draw"


def _card_snapshot(player: Player, user_card_id: Optional[int] = None, diamond_rating_bonus: int = 0) -> dict:
    rating, attack_rating, defense_rating = effective_card_stats(player, diamond_rating_bonus)
    return {
        "user_card_id": user_card_id,
        "player_id": player.id,
        "display_name": player.display_name,
        "position": player.position.value,
        "image_path": player.image_path,
        "rarity": player.rarity.value,
        "rating": rating,
        "attack_rating": attack_rating,
        "defense_rating": defense_rating,
    }


async def _synthesize_bot_squad(db: AsyncSession, avg_user_rating: int, difficulty: MatchDifficulty, config: GameConfig) -> list[dict]:
    multiplier = {
        MatchDifficulty.easy: float(config.difficulty_easy_multiplier),
        MatchDifficulty.medium: float(config.difficulty_medium_multiplier),
        MatchDifficulty.hard: float(config.difficulty_hard_multiplier),
    }[difficulty]
    target_rating = max(1, min(99, round(avg_user_rating * multiplier)))
    band = 8
    result = await db.execute(
        select(Player)
        .where(Player.is_active.is_(True), Player.rating.between(target_rating - band, target_rating + band))
        .order_by(func.random())
        .limit(SQUAD_SIZE)
    )
    players = list(result.scalars().all())
    if len(players) < SQUAD_SIZE:
        # Not enough players in the rating band (small seed data) — widen to any active player.
        result = await db.execute(
            select(Player).where(Player.is_active.is_(True)).order_by(func.random()).limit(SQUAD_SIZE)
        )
        players = list(result.scalars().all())
    if len(players) < SQUAD_SIZE:
        raise ConflictError("Not enough players available to generate a bot squad")
    return [_card_snapshot(p) for p in players]


def _bot_pick(pool: list[dict], phase: str, difficulty: MatchDifficulty, config: GameConfig, bonus_pct: float) -> dict:
    chance = {
        MatchDifficulty.easy: float(config.tactico_bot_optimal_pick_chance_easy),
        MatchDifficulty.medium: float(config.tactico_bot_optimal_pick_chance_medium),
        MatchDifficulty.hard: float(config.tactico_bot_optimal_pick_chance_hard),
    }[difficulty]
    if random.random() < chance:
        return max(
            pool,
            key=lambda c: _effective_stat(c["position"], c["attack_rating"], c["defense_rating"], c["rating"], phase, bonus_pct),
        )
    return random.choice(pool)


# ---------------------------------------------------------------------------
# Round bookkeeping (operates on the plain server_state dict)
# ---------------------------------------------------------------------------

def _record_pick(state: dict, side: str, card: UserCard) -> None:
    pool = state[f"{side}_pool"]
    if card.id not in pool:
        raise ConflictError("That card is not available for this round")
    if state.get(f"{side}_pending_card_id") is not None:
        raise ConflictError("You already submitted a card for this round")
    pool.remove(card.id)
    state[f"{side}_pending_card_id"] = card.id
    state[f"{side}_pending_snapshot"] = _card_snapshot(card.player, user_card_id=card.id, diamond_rating_bonus=card_rating_bonus(card))


def _bot_submit(state: dict, difficulty: MatchDifficulty, config: GameConfig, bonus_pct: float) -> None:
    pool = state["opponent_pool"]
    choice = _bot_pick(pool, state["current_phase"], difficulty, config, bonus_pct)
    pool.remove(choice)
    state["opponent_pending_card_id"] = None
    state["opponent_pending_snapshot"] = choice


def _finalize_current_round(state: dict, bonus_pct: float) -> None:
    user_snap = state["user_pending_snapshot"]
    opponent_snap = state["opponent_pending_snapshot"]
    phase = state["current_phase"]
    winner = _resolve_round_winner(user_snap, opponent_snap, phase, bonus_pct)
    state["rounds"].append(
        {"index": state["current_index"], "phase": phase, "user_card": user_snap, "opponent_card": opponent_snap, "winner": winner}
    )
    state["user_pending_card_id"] = None
    state["user_pending_snapshot"] = None
    state["opponent_pending_card_id"] = None
    state["opponent_pending_snapshot"] = None
    state["current_index"] += 1
    state["current_phase"] = _pick_phase() if state["current_index"] < SQUAD_SIZE else None


def _tally(state: dict) -> tuple[int, int]:
    user_wins = sum(1 for r in state["rounds"] if r["winner"] == "user")
    opponent_wins = sum(1 for r in state["rounds"] if r["winner"] == "opponent")
    return user_wins, opponent_wins


def _relabel_round(r: dict, side: str) -> dict:
    if side == "user":
        return r
    flip = {"user": "opponent", "opponent": "user", "draw": "draw", None: None}
    return {**r, "user_card": r["opponent_card"], "opponent_card": r["user_card"], "winner": flip[r["winner"]]}


# ---------------------------------------------------------------------------
# Match creation / lifecycle
# ---------------------------------------------------------------------------

async def _has_active_match(db: AsyncSession, user_id: int, exclude_match_id: Optional[int] = None) -> bool:
    conditions = [
        or_(TacticoMatch.user_id == user_id, TacticoMatch.opponent_user_id == user_id),
        TacticoMatch.status == TacticoMatchStatus.in_progress,
    ]
    if exclude_match_id is not None:
        conditions.append(TacticoMatch.id != exclude_match_id)
    result = await db.execute(select(TacticoMatch.id).where(*conditions).limit(1))
    return result.scalar_one_or_none() is not None


async def _ensure_hourly_reset(user: User) -> None:
    now = datetime.now(timezone.utc)
    started = user.tactico_hour_started_at
    if started is None or now - ensure_aware(started) >= timedelta(hours=1):
        user.tactico_hourly_attempts = 0
        user.tactico_hour_started_at = now


async def _consume_hourly_slot(db: AsyncSession, user_id: int, config: GameConfig) -> User:
    locked_user = await lock_user_for_update(db, user_id)
    await _ensure_hourly_reset(locked_user)
    if locked_user.tactico_hourly_attempts >= config.hourly_game_limit:
        remaining = timedelta(hours=1) - (datetime.now(timezone.utc) - ensure_aware(locked_user.tactico_hour_started_at))
        raise ConflictError(
            "Hourly play limit reached for this game",
            details={
                "hourly_limit": config.hourly_game_limit,
                "retry_after_seconds": max(0, int(remaining.total_seconds())),
            },
        )
    locked_user.tactico_hourly_attempts += 1
    db.add(locked_user)
    return locked_user


async def _random_bot_opponent_name(db: AsyncSession, exclude_user_id: int) -> str:
    """Borrows a real player's display name for the bot's "team" so bot
    matches don't all show the same handful of scripted names — purely
    cosmetic, the borrowed player's own rating/coins are untouched. Falls
    back to BOT_NAMES if no eligible user exists yet (e.g. a fresh install)."""
    result = await db.execute(
        select(User)
        .where(User.is_banned.is_(False), User.is_admin.is_(False), User.id != exclude_user_id)
        .order_by(func.random())
        .limit(1)
    )
    candidate = result.scalar_one_or_none()
    return candidate.full_display_name() if candidate else random.choice(BOT_NAMES)


async def create_bot_match(db: AsyncSession, user: User, difficulty: MatchDifficulty) -> TacticoMatchOut:
    # Тактико only offers "Лёгкий" (easy) and "Продвинутый" (medium,
    # relabeled) — "hard" is still a valid MatchDifficulty for Card Arena
    # (shared enum/config), just not exposed here.
    if difficulty == MatchDifficulty.hard:
        raise ConflictError("This difficulty is not available in Тактико")

    config = await get_config(db)
    if await _has_active_match(db, user.id):
        raise ConflictError("У тебя уже есть матч в Тактико в процессе — заверши его или сдайся, прежде чем начать новый")
    squad = await get_squad(db, user)
    if not squad.is_complete:
        raise ConflictError(f"Build a full {SQUAD_SIZE}-card Tactico squad before playing")

    locked_user = await _consume_hourly_slot(db, user.id, config)

    avg_rating = round(sum(c.player.rating for c in squad.cards) / len(squad.cards))
    opponent_pool = await _synthesize_bot_squad(db, avg_rating, difficulty, config)

    state = {
        "rounds": [],
        "current_index": 0,
        "current_phase": _pick_phase(),
        "current_deadline": None,
        "last_activity_at": datetime.now(timezone.utc).isoformat(),
        "user_pool": [c.id for c in squad.cards],
        "opponent_pool": opponent_pool,
        "user_pending_card_id": None,
        "user_pending_snapshot": None,
        "opponent_pending_card_id": None,
        "opponent_pending_snapshot": None,
    }
    match = TacticoMatch(
        user_id=locked_user.id,
        opponent_user_id=None,
        opponent_name=await _random_bot_opponent_name(db, user.id),
        opponent_type=TacticoOpponentType.bot,
        difficulty=difficulty,
        status=TacticoMatchStatus.in_progress,
        server_state=state,
    )
    db.add(match)
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, locked_user)


async def create_challenge(db: AsyncSession, sender: User, receiver_id: int) -> TacticoMatchOut:
    config = await get_config(db)
    if await _has_active_match(db, sender.id):
        raise ConflictError("У тебя уже есть матч в Тактико в процессе — заверши его или сдайся, прежде чем начать новый")
    squad = await get_squad(db, sender)
    if not squad.is_complete:
        raise ConflictError(f"Build a full {SQUAD_SIZE}-card Tactico squad before challenging a friend")

    receiver = await db.get(User, receiver_id)
    if not receiver:
        raise NotFoundError("User not found")
    if receiver.id == sender.id:
        raise ConflictError("You cannot challenge yourself")
    if receiver.is_banned:
        raise ConflictError("This user is banned and cannot be challenged")

    sender = await _consume_hourly_slot(db, sender.id, config)

    state = {
        "rounds": [],
        "current_index": 0,
        "current_phase": None,
        "current_deadline": None,
        "user_pool": [c.id for c in squad.cards],
        "opponent_pool": None,
        "user_pending_card_id": None,
        "user_pending_snapshot": None,
        "opponent_pending_card_id": None,
        "opponent_pending_snapshot": None,
    }
    match = TacticoMatch(
        user_id=sender.id,
        opponent_user_id=receiver.id,
        opponent_name=receiver.full_display_name(),
        opponent_type=TacticoOpponentType.friend,
        difficulty=None,
        status=TacticoMatchStatus.pending_accept,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=config.tactico_challenge_expiry_hours),
        server_state=state,
    )
    db.add(match)
    await db.flush()

    await notify(
        db, receiver.id, NotificationType.tactico_challenge_received,
        "Вызов в Тактико", f"{sender.full_display_name()} вызвал(а) вас на матч в Тактико.",
        "tactico_match", match.id,
    )
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, sender)


async def create_open_challenge(db: AsyncSession, sender: User, stake_coins: int) -> TacticoMatchOut:
    """An "open" challenge has no pre-picked opponent — it's shared as a
    link into a Telegram chat (see bot/handlers/user.py's tactico_open_
    payload), and whoever accepts it first becomes the opponent (see
    accept_open_challenge). No stake is moved yet at this point — only at
    acceptance, once a real opponent has committed (see accept_open_challenge
    and _finish_match) — so there's nothing to refund if this challenge is
    cancelled or simply never shared/accepted."""
    if stake_coins < 0:
        raise ConflictError("Stake cannot be negative")
    config = await get_config(db)
    if await _has_active_match(db, sender.id):
        raise ConflictError("У тебя уже есть матч в Тактико в процессе — заверши его или сдайся, прежде чем начать новый")
    squad = await get_squad(db, sender)
    if not squad.is_complete:
        raise ConflictError(f"Build a full {SQUAD_SIZE}-card Tactico squad before challenging a friend")
    await stake_guard_service.ensure_can_create(db, sender, stake_coins, config)
    if stake_coins > 0 and sender.balance < stake_coins:
        raise ConflictError("Не хватает монет для такой ставки")

    sender = await _consume_hourly_slot(db, sender.id, config)

    state = {
        "rounds": [],
        "current_index": 0,
        "current_phase": None,
        "current_deadline": None,
        "user_pool": [c.id for c in squad.cards],
        "opponent_pool": None,
        "user_pending_card_id": None,
        "user_pending_snapshot": None,
        "opponent_pending_card_id": None,
        "opponent_pending_snapshot": None,
    }
    match = TacticoMatch(
        user_id=sender.id,
        opponent_user_id=None,
        opponent_name="",
        opponent_type=TacticoOpponentType.chat,
        difficulty=None,
        status=TacticoMatchStatus.pending_accept,
        stake_coins=stake_coins,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=config.tactico_challenge_expiry_hours),
        server_state=state,
    )
    db.add(match)
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, sender)


async def preview_open_challenge(db: AsyncSession, viewer: User, match_id: int) -> TacticoOpenChallengePreviewOut:
    match = await _get_match_or_404(db, match_id)
    if match.opponent_type != TacticoOpponentType.chat:
        raise NotFoundError("Match not found")
    creator = await db.get(User, match.user_id)
    status = match.status
    if status == TacticoMatchStatus.pending_accept and ensure_aware(match.expires_at) <= datetime.now(timezone.utc):
        status = TacticoMatchStatus.expired
    return TacticoOpenChallengePreviewOut(
        id=match.id,
        creator_name=creator.full_display_name() if creator else "Игрок",
        stake_coins=match.stake_coins,
        status=status,
        is_own_challenge=match.user_id == viewer.id,
    )


async def accept_open_challenge(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    match = await _lock_match(db, match_id)
    if match.opponent_type != TacticoOpponentType.chat:
        raise NotFoundError("Match not found")
    if match.status != TacticoMatchStatus.pending_accept:
        raise ConflictError("This challenge is no longer available")
    if match.user_id == user.id:
        raise ConflictError("You cannot accept your own challenge")
    if ensure_aware(match.expires_at) <= datetime.now(timezone.utc):
        match.status = TacticoMatchStatus.expired
        match.resolved_at = datetime.now(timezone.utc)
        db.add(match)
        await db.commit()
        raise ConflictError("This challenge has expired")

    config = await get_config(db)
    if await _has_active_match(db, user.id, exclude_match_id=match.id):
        raise ConflictError("У тебя уже есть матч в Тактико в процессе — заверши его или сдайся, прежде чем принять вызов")
    receiver_squad = await get_squad(db, user)
    if not receiver_squad.is_complete:
        raise ConflictError(f"Build a full {SQUAD_SIZE}-card Tactico squad before accepting")

    first_id, second_id = sorted([match.user_id, user.id])
    first = await lock_user_for_update(db, first_id)
    second = await lock_user_for_update(db, second_id)
    creator = first if first.id == match.user_id else second
    acceptor = first if first.id == user.id else second
    await stake_guard_service.ensure_can_accept(db, creator, acceptor, match.stake_coins, config)
    if match.stake_coins > 0:
        if creator.balance < match.stake_coins:
            raise ConflictError("У создателя вызова больше не хватает монет на ставку")
        if acceptor.balance < match.stake_coins:
            raise ConflictError("Не хватает монет для такой ставки")
        await debit_coins(
            db, creator, match.stake_coins, TransactionType.tactico_stake_lock,
            "Ставка за вызов в Тактико", "tactico_match", match.id,
        )
        await debit_coins(
            db, acceptor, match.stake_coins, TransactionType.tactico_stake_lock,
            "Ставка за принятый вызов в Тактико", "tactico_match", match.id,
        )

    state = dict(match.server_state)
    state["opponent_pool"] = [c.id for c in receiver_squad.cards]
    state["current_phase"] = _pick_phase()
    state["current_deadline"] = (
        datetime.now(timezone.utc) + timedelta(hours=config.tactico_round_timeout_hours)
    ).isoformat()
    match.server_state = state
    flag_modified(match, "server_state")
    match.opponent_user_id = acceptor.id
    match.opponent_name = acceptor.full_display_name()
    match.status = TacticoMatchStatus.in_progress
    db.add(match)

    await notify(
        db, creator.id, NotificationType.tactico_challenge_accepted,
        "Вызов принят", f"{acceptor.full_display_name()} принял(а) ваш вызов в Тактико.",
        "tactico_match", match.id,
    )
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, acceptor)


async def _get_match_or_404(db: AsyncSession, match_id: int) -> TacticoMatch:
    match = await db.get(TacticoMatch, match_id)
    if not match:
        raise NotFoundError("Match not found")
    return match


async def accept_challenge(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    match = await _get_match_or_404(db, match_id)
    if match.opponent_user_id != user.id:
        raise ForbiddenError("Only the challenged user can accept this challenge")
    if match.status != TacticoMatchStatus.pending_accept:
        raise ConflictError("This challenge is no longer pending")
    if ensure_aware(match.expires_at) <= datetime.now(timezone.utc):
        match.status = TacticoMatchStatus.expired
        match.resolved_at = datetime.now(timezone.utc)
        db.add(match)
        await db.commit()
        raise ConflictError("This challenge has expired")

    config = await get_config(db)
    if await _has_active_match(db, user.id, exclude_match_id=match.id):
        raise ConflictError("У тебя уже есть матч в Тактико в процессе — заверши его или сдайся, прежде чем принять вызов")
    receiver_squad = await get_squad(db, user)
    if not receiver_squad.is_complete:
        raise ConflictError(f"Build a full {SQUAD_SIZE}-card Tactico squad before accepting")

    state = dict(match.server_state)
    state["opponent_pool"] = [c.id for c in receiver_squad.cards]
    state["current_phase"] = _pick_phase()
    state["current_deadline"] = (
        datetime.now(timezone.utc) + timedelta(hours=config.tactico_round_timeout_hours)
    ).isoformat()
    match.server_state = state
    flag_modified(match, "server_state")
    match.status = TacticoMatchStatus.in_progress
    db.add(match)

    await notify(
        db, match.user_id, NotificationType.tactico_challenge_accepted,
        "Вызов принят", f"{user.full_display_name()} принял(а) ваш вызов в Тактико.",
        "tactico_match", match.id,
    )
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, user)


async def decline_challenge(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    match = await _get_match_or_404(db, match_id)
    if match.opponent_user_id != user.id:
        raise ForbiddenError("Only the challenged user can decline this challenge")
    if match.status != TacticoMatchStatus.pending_accept:
        raise ConflictError("This challenge is no longer pending")

    match.status = TacticoMatchStatus.declined
    match.resolved_at = datetime.now(timezone.utc)
    db.add(match)
    await notify(
        db, match.user_id, NotificationType.tactico_challenge_declined,
        "Вызов отклонён", f"{user.full_display_name()} отклонил(а) ваш вызов в Тактико.",
        "tactico_match", match.id,
    )
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, user)


async def cancel_challenge(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    match = await _get_match_or_404(db, match_id)
    if match.user_id != user.id:
        raise ForbiddenError("Only the challenger can cancel this challenge")
    if match.status != TacticoMatchStatus.pending_accept:
        raise ConflictError("This challenge is no longer pending")

    match.status = TacticoMatchStatus.cancelled
    match.resolved_at = datetime.now(timezone.utc)
    db.add(match)
    if match.opponent_user_id is not None:
        # Open (chat-invite) challenges have no opponent yet when they're
        # cancelled — nobody accepted, so nobody to notify.
        await notify(
            db, match.opponent_user_id, NotificationType.tactico_challenge_cancelled,
            "Вызов отменён", f"{user.full_display_name()} отменил(а) вызов в Тактико.",
            "tactico_match", match.id,
        )
    await db.commit()
    await db.refresh(match)
    return await _hydrate_match(db, match, user)


# ---------------------------------------------------------------------------
# Round submission
# ---------------------------------------------------------------------------

async def _lock_match(db: AsyncSession, match_id: int) -> TacticoMatch:
    result = await db.execute(
        select(TacticoMatch).where(TacticoMatch.id == match_id).with_for_update().execution_options(populate_existing=True)
    )
    match = result.scalar_one_or_none()
    if not match:
        raise NotFoundError("Match not found")
    return match


async def _load_owned_card(db: AsyncSession, user: User, user_card_id: int) -> UserCard:
    result = await db.execute(
        select(UserCard).where(UserCard.id == user_card_id).options(joinedload(UserCard.player))
    )
    card = result.unique().scalar_one_or_none()
    if not card or card.owner_id != user.id:
        raise ConflictError("That card is not available for this round")
    return card


async def submit_round(db: AsyncSession, user: User, match_id: int, user_card_id: int) -> TacticoMatchOut:
    config = await get_config(db)
    bonus_pct = float(config.tactico_phase_bonus_pct)
    match = await _lock_match(db, match_id)
    if user.id not in (match.user_id, match.opponent_user_id):
        raise ForbiddenError("You are not part of this match")
    if match.status != TacticoMatchStatus.in_progress:
        raise ConflictError("This match is not in progress")

    side = "user" if user.id == match.user_id else "opponent"
    card = await _load_owned_card(db, user, user_card_id)

    state = dict(match.server_state)
    _record_pick(state, side, card)

    resolved = False
    if match.opponent_type == TacticoOpponentType.bot:
        state["last_activity_at"] = datetime.now(timezone.utc).isoformat()
        _bot_submit(state, match.difficulty, config, bonus_pct)
        _finalize_current_round(state, bonus_pct)
        resolved = True
    else:
        other_side = "opponent" if side == "user" else "user"
        if state.get(f"{other_side}_pending_card_id") is not None:
            _finalize_current_round(state, bonus_pct)
            resolved = True
        else:
            # One side has now committed for this round while the other
            # hasn't — give the remaining side a short window to respond
            # before a random card is auto-played on their behalf, instead of
            # the long round-start grace period.
            state["current_deadline"] = (
                datetime.now(timezone.utc) + timedelta(seconds=FRIEND_TURN_TIMEOUT_SECONDS)
            ).isoformat()

    match.server_state = state
    flag_modified(match, "server_state")
    if resolved:
        match.user_score, match.opponent_score = _tally(state)

    if len(state["rounds"]) >= SQUAD_SIZE:
        await _finish_match(db, match, state, config)
    else:
        if resolved and match.opponent_type != TacticoOpponentType.bot:
            state["current_deadline"] = (
                datetime.now(timezone.utc) + timedelta(hours=config.tactico_round_timeout_hours)
            ).isoformat()
            match.server_state = state
            flag_modified(match, "server_state")
        db.add(match)
        await db.commit()

    await db.refresh(match)
    return await _hydrate_match(db, match, user)


async def _finish_match(
    db: AsyncSession, match: TacticoMatch, state: dict, config: GameConfig, forced_loser: Optional[str] = None
) -> None:
    user_wins, opponent_wins = _tally(state)

    if forced_loser == "user":
        # Forfeit (explicit or via abandonment) — always counts as a loss for
        # the forfeiting side regardless of the round tally, so leaving
        # mid-match is never a safer bet than finishing it out.
        result = MatchResult.loss
    elif forced_loser == "opponent":
        result = MatchResult.win
    elif user_wins > opponent_wins:
        result = MatchResult.win
    elif user_wins < opponent_wins:
        result = MatchResult.loss
    else:
        result = MatchResult.draw

    user_base = _BASE_RATING_DELTA[result]
    opponent_base = _BASE_RATING_DELTA[_FLIP_RESULT[result]]
    # Rating-earning rules by opponent type:
    # - friend: zero change either side — an alt account farming rating for
    #   a main account is otherwise trivial to pull off.
    # - online (matchmaking): every outcome doubled both sides.
    # - bot: a win is cut to config.bot_win_rating_pct (+1) on any difficulty —
    #   beating the bot over and over would otherwise be the rating farm.
    if match.opponent_type == TacticoOpponentType.friend:
        user_delta, opponent_delta = 0, 0
    elif match.opponent_type == TacticoOpponentType.online:
        user_delta, opponent_delta = user_base * 2, opponent_base * 2
    elif match.opponent_type == TacticoOpponentType.bot:
        user_delta = anti_bot_service.bot_win_delta(user_base, config)
        if match.difficulty == MatchDifficulty.easy and result == MatchResult.win:
            user_delta = min(user_delta, 1)
        opponent_delta = 0
    else:
        user_delta, opponent_delta = user_base, opponent_base
    state["opponent_rating_delta"] = opponent_delta

    match.user_score, match.opponent_score = user_wins, opponent_wins
    match.result = result
    match.rating_delta = user_delta
    match.status = TacticoMatchStatus.finished
    match.resolved_at = datetime.now(timezone.utc)

    # Both `friend` and `online` matches have a real second player whose
    # rating/notification need updating — only `bot` doesn't.
    is_friend = match.opponent_type != TacticoOpponentType.bot and match.opponent_user_id is not None
    locked_opponent: Optional[User] = None
    if is_friend:
        first_id, second_id = sorted([match.user_id, match.opponent_user_id])
        first_locked = await lock_user_for_update(db, first_id)
        second_locked = await lock_user_for_update(db, second_id)
        locked_user = first_locked if first_locked.id == match.user_id else second_locked
        locked_opponent = first_locked if first_locked.id == match.opponent_user_id else second_locked
    else:
        locked_user = await lock_user_for_update(db, match.user_id)

    # Daily ranked limit / resting (anti_bot_service): the match still counts
    # as played, it just doesn't move the rating.
    if not anti_bot_service.take_ranked_slot(locked_user, config, "tactico"):
        user_delta = 0
        match.rating_delta = 0
    if locked_opponent is not None and not anti_bot_service.take_ranked_slot(locked_opponent, config, "tactico"):
        opponent_delta = 0
        state["opponent_rating_delta"] = 0
    locked_user.tactics_rating = max(0, locked_user.tactics_rating + user_delta)
    db.add(locked_user)

    reward = 0
    if match.opponent_type == TacticoOpponentType.bot:
        reward_base = {
            MatchResult.win: config.tactico_reward_win,
            MatchResult.draw: config.tactico_reward_draw,
            MatchResult.loss: config.tactico_reward_loss,
        }
        # Same difficulty_*_multiplier config Card Arena uses — "Продвинутый"
        # (MatchDifficulty.medium, multiplier 1.0) pays out more than
        # "Лёгкий" (0.85) this way, with no new config needed.
        difficulty_multiplier = {
            MatchDifficulty.easy: float(config.difficulty_easy_multiplier),
            MatchDifficulty.medium: float(config.difficulty_medium_multiplier),
            MatchDifficulty.hard: float(config.difficulty_hard_multiplier),
        }
        reward = (
            0 if locked_user.game_rewards_blocked
            else round(reward_base[result] * difficulty_multiplier[match.difficulty])
        )
        if reward > 0:
            await credit_coins(
                db, locked_user, reward, TransactionType.tactico_reward,
                f"Награда за матч Тактико ({result.value})", "tactico_match", match.id,
            )
    match.reward_coins = reward

    # Open (chat-invite) challenge stakes: both sides already paid
    # stake_coins into the pot at accept time (see accept_open_challenge) —
    # settle it here now that the result is known. A draw refunds each side
    # their own stake; otherwise the winner takes the whole pot.
    opponent_stake_payout = 0
    if match.stake_coins > 0 and locked_opponent is not None:
        pot = match.stake_coins * 2
        if result == MatchResult.draw:
            await credit_coins(
                db, locked_user, match.stake_coins, TransactionType.tactico_stake_refund,
                "Возврат ставки — ничья в Тактико", "tactico_match", match.id,
            )
            await credit_coins(
                db, locked_opponent, match.stake_coins, TransactionType.tactico_stake_refund,
                "Возврат ставки — ничья в Тактико", "tactico_match", match.id,
            )
            match.reward_coins = match.stake_coins
            opponent_stake_payout = match.stake_coins
        elif result == MatchResult.win:
            await credit_coins(
                db, locked_user, pot, TransactionType.tactico_stake_win,
                "Выигрыш ставки в Тактико", "tactico_match", match.id,
            )
            match.reward_coins = pot
        else:
            await credit_coins(
                db, locked_opponent, pot, TransactionType.tactico_stake_win,
                "Выигрыш ставки в Тактико", "tactico_match", match.id,
            )
            opponent_stake_payout = pot
    state["opponent_reward_coins"] = opponent_stake_payout

    if locked_opponent is not None:
        locked_opponent.tactics_rating = max(0, locked_opponent.tactics_rating + opponent_delta)
        db.add(locked_opponent)
        await notify(
            db, match.opponent_user_id, NotificationType.tactico_match_finished,
            "Матч Тактико завершён",
            f"Матч с {locked_user.full_display_name()} завершён — результат: {_FLIP_RESULT[result].value}.",
            "tactico_match", match.id,
        )
        await notify(
            db, match.user_id, NotificationType.tactico_match_finished,
            "Матч Тактико завершён",
            f"Матч с {locked_opponent.full_display_name()} завершён — результат: {result.value}.",
            "tactico_match", match.id,
        )

    if match.opponent_type != TacticoOpponentType.friend:
        await league_service.sync_league_rewards_for_user(db, locked_user)
        if locked_opponent is not None:
            await league_service.sync_league_rewards_for_user(db, locked_opponent)

    match.server_state = state
    flag_modified(match, "server_state")
    db.add(match)
    await db.commit()

    # Bingo of the Week: one finished match (any opponent type/result)
    # counts as one game played toward the collective goal.
    await bingo_service.increment_goal(db, BingoGoalType.tactico_matches_played, 1)


async def forfeit_match(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    """Immediately ends an in-progress match as a loss for the forfeiting
    side. Used both by an explicit "leave match" confirmation from the
    frontend and, indirectly, by the abandonment sweep below — leaving
    mid-match is never safer than finishing it, which is the whole point."""
    match = await _lock_match(db, match_id)
    if user.id not in (match.user_id, match.opponent_user_id):
        raise ForbiddenError("You are not part of this match")
    if match.status != TacticoMatchStatus.in_progress:
        raise ConflictError("This match is not in progress")

    config = await get_config(db)
    state = dict(match.server_state or {})
    forfeiting_side = "user" if user.id == match.user_id else "opponent"
    await _finish_match(db, match, state, config, forced_loser=forfeiting_side)
    await db.refresh(match)
    return await _hydrate_match(db, match, user)


# ---------------------------------------------------------------------------
# Lazy timeout sweep (mirrors trade_service._expire_if_needed / expire_stale_trades)
# ---------------------------------------------------------------------------

async def _auto_play_overdue_rounds(db: AsyncSession) -> int:
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(TacticoMatch).where(TacticoMatch.status == TacticoMatchStatus.in_progress)
    )
    matches = result.scalars().all()
    if not matches:
        return 0

    config = await get_config(db)
    bonus_pct = float(config.tactico_phase_bonus_pct)
    timeout = timedelta(hours=config.tactico_round_timeout_hours)
    swept = 0
    for match in matches:
        state = dict(match.server_state or {})

        if match.opponent_type == TacticoOpponentType.bot:
            # Bot matches have no "other side" to wait on — a match with no
            # activity for a full timeout window is simply abandoned.
            last_activity = state.get("last_activity_at")
            if last_activity and ensure_aware(datetime.fromisoformat(last_activity)) + timeout <= now:
                await _finish_match(db, match, state, config, forced_loser="user")
                swept += 1
            continue

        deadline = state.get("current_deadline")
        if not deadline or ensure_aware(datetime.fromisoformat(deadline)) > now:
            continue

        for side in ("user", "opponent"):
            if state.get(f"{side}_pending_card_id") is None and state.get(f"{side}_pool"):
                pick_id = random.choice(state[f"{side}_pool"])
                card_result = await db.execute(
                    select(UserCard).where(UserCard.id == pick_id).options(joinedload(UserCard.player))
                )
                card = card_result.unique().scalar_one_or_none()
                if card:
                    _record_pick(state, side, card)

        if state.get("user_pending_card_id") is not None and state.get("opponent_pending_card_id") is not None:
            _finalize_current_round(state, bonus_pct)
            state["current_deadline"] = (now + timedelta(hours=config.tactico_round_timeout_hours)).isoformat()
            match.user_score, match.opponent_score = _tally(state)

        match.server_state = state
        flag_modified(match, "server_state")

        if len(state["rounds"]) >= SQUAD_SIZE:
            await _finish_match(db, match, state, config)
        else:
            db.add(match)
            await db.commit()
        swept += 1
    return swept


# ---------------------------------------------------------------------------
# Reads
# ---------------------------------------------------------------------------

async def get_stats(db: AsyncSession, user: User) -> TacticoStatsOut:
    ranking = await ranking_service.get_ranking(db, RankingMetric.tactics_rating, user)
    return TacticoStatsOut(
        tactics_rating=user.tactics_rating,
        tactics_rank=ranking.me.rank if ranking.me else None,
    )


async def _hydrate_match(
    db: AsyncSession, match: TacticoMatch, viewer: User, badges: Optional[dict[int, Optional[dict]]] = None
) -> TacticoMatchOut:
    state = match.server_state or {}
    side = "user" if viewer.id == match.user_id else "opponent"

    if side == "user":
        opponent_name = match.opponent_name
        opponent_user_id = match.opponent_user_id
    else:
        challenger = await db.get(User, match.user_id)
        opponent_name = challenger.full_display_name() if challenger else match.opponent_name
        opponent_user_id = match.user_id

    rounds_out: list[TacticoRoundOut] = []
    for r in state.get("rounds", []):
        relabeled = _relabel_round(r, side)
        rounds_out.append(
            TacticoRoundOut(
                index=relabeled["index"],
                phase=relabeled["phase"],
                user_card=TacticoCardOut(**relabeled["user_card"]) if relabeled.get("user_card") else None,
                opponent_card=TacticoCardOut(**relabeled["opponent_card"]) if relabeled.get("opponent_card") else None,
                winner=relabeled.get("winner"),
            )
        )

    current_phase = state.get("current_phase") if match.status == TacticoMatchStatus.in_progress else None
    waiting_for_opponent = False
    pickable_cards: Optional[list[TacticoCardOut]] = None
    round_deadline: Optional[datetime] = None

    if match.status == TacticoMatchStatus.in_progress:
        one_side_committed = state.get("user_pending_card_id") is not None or state.get("opponent_pending_card_id") is not None
        if match.opponent_type != TacticoOpponentType.bot and one_side_committed and state.get("current_deadline"):
            round_deadline = ensure_aware(datetime.fromisoformat(state["current_deadline"]))
        if state.get(f"{side}_pending_card_id") is not None:
            waiting_for_opponent = True
        else:
            pool_ids = state.get(f"{side}_pool") or []
            if pool_ids:
                cards_result = await db.execute(
                    select(UserCard).where(UserCard.id.in_(pool_ids)).options(joinedload(UserCard.player))
                )
                cards_by_id = {c.id: c for c in cards_result.unique().scalars().all()}
                pickable_cards = [
                    TacticoCardOut(
                        **_card_snapshot(
                            cards_by_id[cid].player, user_card_id=cid,
                            diamond_rating_bonus=card_rating_bonus(cards_by_id[cid]),
                        )
                    )
                    for cid in pool_ids
                    if cid in cards_by_id
                ]

    if side == "user":
        viewer_score, other_score = match.user_score, match.opponent_score
        result_out = match.result
        reward_coins = match.reward_coins
        rating_delta = match.rating_delta
    else:
        viewer_score, other_score = match.opponent_score, match.user_score
        result_out = _FLIP_RESULT[match.result] if match.result else None
        reward_coins = state.get("opponent_reward_coins", 0)
        rating_delta = state.get("opponent_rating_delta", 0)

    return TacticoMatchOut(
        **(
            mascot_service.sides_from(badges, viewer.id, opponent_user_id)
            if badges is not None
            else await mascot_service.match_sides(db, viewer.id, opponent_user_id)
        ),
        id=match.id,
        opponent_type=match.opponent_type,
        opponent_name=opponent_name,
        opponent_user_id=opponent_user_id,
        difficulty=match.difficulty,
        status=match.status,
        viewer_side=side,
        user_score=viewer_score,
        opponent_score=other_score,
        rounds=rounds_out,
        current_phase=current_phase,
        pickable_cards=pickable_cards,
        waiting_for_opponent=waiting_for_opponent,
        round_deadline=round_deadline,
        result=result_out,
        reward_coins=reward_coins,
        rating_delta=rating_delta,
        stake_coins=match.stake_coins,
        created_at=match.created_at,
        expires_at=match.expires_at,
        resolved_at=match.resolved_at,
    )


async def list_matches(db: AsyncSession, user: User) -> list[TacticoMatchOut]:
    await _auto_play_overdue_rounds(db)
    result = await db.execute(
        select(TacticoMatch)
        .where(or_(TacticoMatch.user_id == user.id, TacticoMatch.opponent_user_id == user.id))
        .order_by(TacticoMatch.created_at.desc())
    )
    matches = result.scalars().all()
    # Everything the matches share is fetched once for the whole list, not
    # per match: the challengers (into the identity map, so _hydrate_match's
    # db.get is free) and every player's mascot badge — per-match lookups
    # stalled the event loop for players with a long Тактико history
    # (slow log 2026-12-03).
    challenger_ids = {m.user_id for m in matches if m.user_id != user.id}
    if challenger_ids:
        await db.execute(select(User).where(User.id.in_(challenger_ids)))
    player_ids = {uid for m in matches for uid in (m.user_id, m.opponent_user_id) if uid}
    badges = await mascot_service.match_badges(db, [user.id, *player_ids])
    return [await _hydrate_match(db, m, user, badges) for m in matches]


async def get_match(db: AsyncSession, user: User, match_id: int) -> TacticoMatchOut:
    await _auto_play_overdue_rounds(db)
    match = await _get_match_or_404(db, match_id)
    if user.id not in (match.user_id, match.opponent_user_id):
        raise ForbiddenError("You are not part of this match")
    return await _hydrate_match(db, match, user)


# ---------------------------------------------------------------------------
# Matchmaking
# ---------------------------------------------------------------------------

MATCHMAKING_TIMEOUT_SECONDS = 60


async def start_search(db: AsyncSession, user: User) -> TacticoQueueEntry:
    if await _has_active_match(db, user.id):
        raise ConflictError("У тебя уже есть матч в процессе — заверши его, прежде чем искать нового соперника")

    result = await db.execute(
        select(TacticoQueueEntry).where(TacticoQueueEntry.user_id == user.id)
        .with_for_update().execution_options(populate_existing=True)
    )
    existing = result.scalar_one_or_none()
    if existing is not None:
        # A queue row only ever gets cleaned up by its owner's own poll (see
        # get_search_status's two delete branches) or an explicit
        # cancel_search — a client that stops polling mid-search (page
        # refresh re-POSTing search, a backgrounded Telegram WebView, a
        # dropped connection) would otherwise leave an orphaned row behind
        # that unconditionally 409s every future search attempt forever.
        # Reclaim it instead: a row already matched (the owner never came
        # back to observe it) or one that's aged past the matchmaking
        # window is safe to replace with a fresh search.
        reclaimable = (
            existing.matched_match_id is not None
            or datetime.now(timezone.utc) - ensure_aware(existing.created_at) > timedelta(seconds=MATCHMAKING_TIMEOUT_SECONDS)
        )
        if not reclaimable:
            raise ConflictError("Ты уже ищешь соперника")
        await db.delete(existing)
        await db.flush()

    squad = await get_squad(db, user)
    if not squad.is_complete:
        raise ConflictError(f"Собери полный состав из {SQUAD_SIZE} карточек, прежде чем искать соперника")

    # Non-consuming precondition check, mirroring _consume_hourly_slot's own
    # check exactly (same error shape, so the frontend's existing
    # formatGameError special-case for details.hourly_limit already renders
    # the right message) — but this does NOT increment the counter. A
    # player over their hourly limit shouldn't be allowed to join the queue
    # at all and burn the full 60s (or get silently dropped as stale the
    # moment a candidate appears); actual slot consumption still only
    # happens in get_search_status, at real pairing time.
    config = await get_config(db)
    locked_user = await lock_user_for_update(db, user.id)
    await _ensure_hourly_reset(locked_user)
    if locked_user.tactico_hourly_attempts >= config.hourly_game_limit:
        remaining = timedelta(hours=1) - (datetime.now(timezone.utc) - ensure_aware(locked_user.tactico_hour_started_at))
        raise ConflictError(
            "Hourly play limit reached for this game",
            details={
                "hourly_limit": config.hourly_game_limit,
                "retry_after_seconds": max(0, int(remaining.total_seconds())),
            },
        )
    db.add(locked_user)

    entry = TacticoQueueEntry(user_id=user.id)
    db.add(entry)
    try:
        await db.commit()
    except IntegrityError:
        # A genuinely concurrent duplicate search request from the same user
        # (e.g. a retried network call) lost the race for the unique
        # constraint on user_id — surface it as the same clean 409 rather
        # than a raw 500.
        await db.rollback()
        raise ConflictError("Ты уже ищешь соперника")
    await db.refresh(entry)
    return entry


async def get_search_status(db: AsyncSession, user: User) -> tuple[str, Optional[int]]:
    """Also *is* the pairing attempt — every poller tries to pair itself
    with the oldest other waiting entry. See the design spec's pairing
    algorithm; there is no separate sweep."""
    result = await db.execute(
        select(TacticoQueueEntry).where(TacticoQueueEntry.user_id == user.id)
        .with_for_update().execution_options(populate_existing=True)
    )
    my_entry = result.scalar_one_or_none()
    if my_entry is None:
        return "not_searching", None

    if my_entry.matched_match_id is not None:
        # This row has done its job — the caller now has the match id in
        # hand — and start_search's "already searching" check doesn't
        # distinguish matched from unmatched rows, so leaving it around
        # would permanently block this player from ever searching again.
        # Delete it now that it's been observed (mirrors the pairing branch
        # below deleting the pairing caller's own row immediately, and
        # relies on this same branch to clean up the candidate's row the
        # first time *their* poll observes it).
        match_id = my_entry.matched_match_id
        await db.delete(my_entry)
        await db.commit()
        return "matched", match_id

    if datetime.now(timezone.utc) - ensure_aware(my_entry.created_at) > timedelta(seconds=MATCHMAKING_TIMEOUT_SECONDS):
        await db.delete(my_entry)
        await db.commit()
        # No live opponent showed up within the window — rather than strand
        # the player on a dead-end "not found" screen, drop them straight
        # into a bot match (medium difficulty, ordinary bot rating rules —
        # no online x2, no easy-mode +1 cap) so searching never wastes a
        # full minute for nothing. Falls back to a plain timeout if bot
        # creation itself fails (e.g. squad became incomplete or the hourly
        # limit was hit by other play while this player was waiting).
        try:
            bot_match = await create_bot_match(db, user, MatchDifficulty.medium)
        except ConflictError:
            return "timeout", None
        return "matched", bot_match.id

    # Exclude entries older than the matchmaking window: without this cutoff
    # an abandoned/ghost row (owner stopped polling) is still a valid — and,
    # being the oldest, *preferred* — pairing candidate, so a live searcher
    # would get paired with a ghost that never resolves instead of another
    # live searcher.
    #
    # Note on SKIP LOCKED: two pollers whose requests overlap in the same
    # instant cannot pair with each other on that exact tick — each holds
    # FOR UPDATE on its own row (acquired above) for the duration of its own
    # transaction, making it invisible to the other's SKIP LOCKED scan here.
    # This self-resolves on the next ~2s poll and is what makes the
    # algorithm safe under concurrency, but it's non-obvious enough that a
    # future reader could otherwise expect symmetric same-tick pairing.
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=MATCHMAKING_TIMEOUT_SECONDS)
    candidate_result = await db.execute(
        select(TacticoQueueEntry)
        .where(
            TacticoQueueEntry.user_id != user.id,
            TacticoQueueEntry.matched_match_id.is_(None),
            TacticoQueueEntry.created_at > cutoff,
        )
        .order_by(TacticoQueueEntry.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    candidate = candidate_result.scalar_one_or_none()
    if candidate is None:
        await db.commit()
        return "searching", None

    candidate_user = await db.get(User, candidate.user_id)
    config = await get_config(db)

    # Lock both user rows up front in sorted-by-id order — mirroring
    # _finish_match's exact `sorted([match.user_id, match.opponent_user_id])`
    # pattern — rather than "self, then candidate". Two concurrent pollers
    # pairing the same two users would otherwise lock them in opposite order
    # depending on which side is "self" for that particular request, which
    # is a textbook lock-order deadlock risk.
    first_id, second_id = sorted([user.id, candidate.user_id])
    first_locked = await lock_user_for_update(db, first_id)
    second_locked = await lock_user_for_update(db, second_id)
    locked_user = first_locked if first_locked.id == user.id else second_locked
    locked_candidate = first_locked if first_locked.id == candidate.user_id else second_locked
    await _ensure_hourly_reset(locked_user)
    await _ensure_hourly_reset(locked_candidate)
    db.add(locked_user)
    db.add(locked_candidate)

    # Re-validate everything right before creating the match — state may
    # have drifted while both entries sat in the queue. Each side is
    # checked independently; either, both, or neither may have gone stale.
    squad_a = await get_squad(db, user)
    squad_b = await get_squad(db, candidate_user)
    stale: list[TacticoQueueEntry] = []
    if (
        await _has_active_match(db, user.id)
        or not squad_a.is_complete
        or locked_user.tactico_hourly_attempts >= config.hourly_game_limit
    ):
        stale.append(my_entry)
    if (
        await _has_active_match(db, candidate.user_id)
        or not squad_b.is_complete
        or locked_candidate.tactico_hourly_attempts >= config.hourly_game_limit
    ):
        stale.append(candidate)
    if stale:
        for entry in stale:
            await db.delete(entry)
        await db.commit()
        return ("not_searching" if my_entry in stale else "searching"), None

    locked_user.tactico_hourly_attempts += 1
    locked_candidate.tactico_hourly_attempts += 1
    db.add(locked_user)
    db.add(locked_candidate)

    state = {
        "rounds": [],
        "current_index": 0,
        "current_phase": _pick_phase(),
        "current_deadline": (
            datetime.now(timezone.utc) + timedelta(hours=config.tactico_round_timeout_hours)
        ).isoformat(),
        "user_pool": [c.id for c in squad_a.cards],
        "opponent_pool": [c.id for c in squad_b.cards],
        "user_pending_card_id": None,
        "user_pending_snapshot": None,
        "opponent_pending_card_id": None,
        "opponent_pending_snapshot": None,
    }
    match = TacticoMatch(
        user_id=locked_user.id,
        opponent_user_id=locked_candidate.id,
        opponent_name=locked_candidate.full_display_name(),
        opponent_type=TacticoOpponentType.online,
        difficulty=None,
        status=TacticoMatchStatus.in_progress,
        server_state=state,
    )
    db.add(match)
    await db.flush()

    # The pairing caller (this request's `user`) already has match.id in
    # hand and is about to return it directly — their row can be deleted
    # right now. The candidate hasn't observed the match yet (they'll learn
    # about it on their own next poll, via the `matched_match_id is not
    # None` branch above), so their row must stay — with matched_match_id
    # set — until then.
    candidate.matched_match_id = match.id
    db.add(candidate)
    await db.delete(my_entry)

    # Unlike the friend-challenge flows, the candidate side of a matchmaking
    # pairing has no other signal that a match now exists — if they've left
    # the search screen they'd otherwise have no way to learn about it
    # (Tactico would then silently auto-play random cards on their behalf
    # for hours via the timeout sweep). Reuse tactico_your_turn — already
    # used elsewhere in this file for "it's your move" nudges — for "a
    # match started, go play", consistent with how this codebase already
    # reuses notification types loosely.
    await notify(
        db, candidate.user_id, NotificationType.tactico_your_turn,
        "Соперник найден!", "Начался матч в Тактико — самое время сделать первый ход.",
        "tactico_match", match.id,
    )

    await db.commit()
    return "matched", match.id


async def cancel_search(db: AsyncSession, user: User) -> None:
    result = await db.execute(
        select(TacticoQueueEntry).where(TacticoQueueEntry.user_id == user.id)
        .with_for_update().execution_options(populate_existing=True)
    )
    entry = result.scalar_one_or_none()
    if entry is None:
        raise NotFoundError("Ты не ищешь соперника")
    if entry.matched_match_id is not None:
        raise ConflictError("Соперник уже найден — матч начинается")
    await db.delete(entry)
    await db.commit()
