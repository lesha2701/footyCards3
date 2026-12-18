from types import SimpleNamespace
import random
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.core.exceptions import ConflictError, NotFoundError
from app.models.card import UserCard
from app.models.card_collection import CardCollection
from app.models.mixins import utcnow
from app.models.coach import Coach
from app.models.enums import RARITY_ORDER, BingoGoalType, CardSource, NotificationType, Rarity, TransactionType
from app.models.pack import Pack, PackOpening, PackOpeningCard, PackRarityProbability
from app.models.player import Player
from app.models.stadium import Stadium
from app.models.user import User
from app.models.user_coach_card import UserCoachCard
from app.models.user_stadium_card import UserStadiumCard
from app.schemas.pack import (
    OpenedCardOut,
    OpenedCoachCardOut,
    OpenedMuseOut,
    OpenedSkillTokenOut,
    OpenedStadiumCardOut,
    PackBulkOpenResult,
    PackOpenResult,
    PackOut,
)
from app.services import bingo_service, card_skill_service, collection_service, notification_service, task_service
from app.services.card_creation import create_user_card, create_user_coach_card, create_user_stadium_card
from app.services.game_config_service import get_config
from app.services.wallet_service import credit_coins, debit_coins, lock_user_for_update

# Hard ceiling on a single bulk-open request, independent of anything the
# frontend sends — matches the largest quick-pick preset in the UI. Keeps a
# single request's card-creation work (each card does a row-locked
# read-increment-write on its Player, see card_creation.create_user_card)
# bounded, and keeps one commit's blast radius sane if something goes wrong.
MAX_BULK_PACK_QUANTITY = 100


async def _get_pack_or_404(db: AsyncSession, pack_id: int) -> Pack:
    result = await db.execute(
        select(Pack).where(Pack.id == pack_id).options(joinedload(Pack.rarity_probabilities))
    )
    pack = result.unique().scalar_one_or_none()
    if not pack:
        raise NotFoundError("Pack not found")
    return pack


def _assert_pack_available(pack: Pack) -> None:
    if not pack.is_active:
        raise ConflictError("This pack is not currently available")
    if pack.stars_price is not None:
        raise ConflictError("This pack can only be purchased with Telegram Stars")
    if not is_on_sale(pack):
        raise ConflictError("This pack is not on sale now")


PATH_POOL_EMPTY = "В паке пока нет карточек «Академии» — администратор ещё не добавил игроков"


async def path_pool_ready(db: AsyncSession) -> bool:
    """At least one «Академия» player can drop (same filter as
    pick_random_player for a path-pool diamond slot)."""
    row = (await db.execute(
        select(Player.id).outerjoin(CardCollection, Player.collection_id == CardCollection.id)
        .where(
            Player.rarity == Rarity.diamond, Player.path_talent_code.is_not(None), Player.is_active.is_(True),
            Player.is_pack_droppable.is_(True), _collection_active_filter(),
        ).limit(1)
    )).first()
    return row is not None


def _needs_path_pool(pack: Pack) -> bool:
    return (getattr(pack, "player_pool", "default") or "default") == "path" and any(
        rp.rarity == Rarity.diamond and float(rp.probability) > 0 for rp in pack.rarity_probabilities
    )


COLLECTION_POOL_EMPTY = "В этом паке пока нет карточек — коллекция ещё не готова"


async def collection_pool_ready(db: AsyncSession, pack: Pack) -> bool:
    """A themed pack (player_pool "collection:<id>") has at least one card to
    drop (same filter as _pick_collection_player); other packs: True."""
    pool = getattr(pack, "player_pool", "default") or "default"
    if not pool.startswith("collection:"):
        return True
    row = (await db.execute(
        select(Player.id).where(
            Player.collection_id == int(pool.split(":", 1)[1] or 0), Player.is_active.is_(True),
            Player.path_talent_code.is_(None),
        ).limit(1)
    )).first()
    return row is not None


def is_on_sale(pack: Pack, now: Optional[datetime] = None) -> bool:
    """Inside its sale window (available_from / available_until), if any."""
    now = now or datetime.now(timezone.utc)
    start = pack.available_from
    end = pack.available_until
    if start is not None and start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end is not None and end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    return not ((start and now < start) or (end and now > end))


async def assert_pool_ready(db: AsyncSession, pack: Pack) -> None:
    """Refuse BEFORE any payment: a path pack whose diamond slot has nothing
    to drop, or a themed pack whose collection is still empty, would only
    fail mid-opening."""
    if _needs_path_pool(pack) and not await path_pool_ready(db):
        raise ConflictError(PATH_POOL_EMPTY, details={"reason": "path_pool_empty"})
    if not await collection_pool_ready(db, pack):
        raise ConflictError(COLLECTION_POOL_EMPTY, details={"reason": "collection_pool_empty"})


async def today_count(db: AsyncSession, pack_id: int, user_id: int) -> int:
    """Openings of this pack by the player since local midnight."""
    from app.core.timeutil import app_timezone

    # In UTC: SQLite (tests) drops the offset of a bound datetime and compares
    # wall times, so a local midnight would miss the evening's openings.
    midnight = datetime.now(app_timezone()).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    return (await db.execute(
        select(func.count(PackOpening.id)).where(
            PackOpening.pack_id == pack_id, PackOpening.user_id == user_id, PackOpening.created_at >= midnight,
        )
    )).scalar_one()


async def assert_daily_limit(db: AsyncSession, pack: Pack, user_id: int, quantity: int = 1) -> None:
    if not pack.daily_limit_per_user:
        return
    if await today_count(db, pack.id, user_id) + quantity > pack.daily_limit_per_user:
        raise ConflictError(
            f"«{pack.name}» можно открыть {pack.daily_limit_per_user} раз в день — приходи завтра",
            details={"reason": "daily_limit"},
        )


async def _assert_purchase_limit(db: AsyncSession, pack: Pack, user_id: int, quantity: int = 1) -> None:
    await assert_daily_limit(db, pack, user_id, quantity)
    if pack.purchase_limit_per_user is None:
        return
    count = (
        await db.execute(
            select(func.count(PackOpening.id)).where(
                PackOpening.pack_id == pack.id, PackOpening.user_id == user_id
            )
        )
    ).scalar_one()
    if count + quantity > pack.purchase_limit_per_user:
        raise ConflictError("Purchase limit reached for this pack")


def roll_rarities(probabilities: list[PackRarityProbability], card_count: int, guaranteed_min_rarity: Optional[Rarity]) -> list[Rarity]:
    rarities = [p.rarity for p in probabilities]
    weights = [float(p.probability) for p in probabilities]
    if not rarities or sum(weights) <= 0:
        rarities, weights = [Rarity.common], [1.0]

    rolled = random.choices(rarities, weights=weights, k=card_count)

    if guaranteed_min_rarity is not None:
        min_order = RARITY_ORDER[guaranteed_min_rarity]
        if not any(RARITY_ORDER[r] >= min_order for r in rolled):
            eligible = [(r, w) for r, w in zip(rarities, weights) if RARITY_ORDER[r] >= min_order]
            if not eligible:
                eligible = [(guaranteed_min_rarity, 1.0)]
            forced_rarity = random.choices([r for r, _ in eligible], weights=[w for _, w in eligible], k=1)[0]
            rolled[-1] = forced_rarity

    return rolled


def scout_adjusted(probabilities, bonus: float) -> list:
    """Rarity shares with the diamond share raised by `bonus` (absolute,
    0..1) and the rest scaled down proportionally — the total stays the
    same. A pack with no diamond row is returned unchanged."""
    rows = list(probabilities)
    total = sum(float(p.probability) for p in rows)
    diamond = next((p for p in rows if p.rarity == Rarity.diamond), None)
    if bonus <= 0 or diamond is None or total <= 0:
        return rows
    d = float(diamond.probability) / total
    new_d = min(1.0, d + bonus)
    scale = (1 - new_d) / (1 - d) if d < 1 else 0.0
    return [
        SimpleNamespace(rarity=p.rarity, probability=(new_d if p is diamond else float(p.probability) / total * scale) * total)
        for p in rows
    ]


def collection_drops_open():
    """A limited-time collection (CardCollection.available_until) drops
    nothing once its window is over."""
    return or_(CardCollection.available_until.is_(None), CardCollection.available_until > utcnow())


def _collection_active_filter():
    return or_(Player.collection_id.is_(None), and_(CardCollection.is_active.is_(True), collection_drops_open()))


def edition_open_filter():
    """A numbered edition (Player.edition_size) stops dropping once its
    tirage is out — card_creation would refuse the copy after it."""
    return or_(Player.edition_size.is_(None), Player.next_serial_number <= Player.edition_size)


async def pick_random_player(db: AsyncSession, rarity: Rarity, pool: str = "default") -> Player:
    """A random active, pack-droppable player of `rarity`. pool="default"
    (every source except the «Академия» pack) never drops a «Академия»
    card; pool="path" (Pack.player_pool) drops ONLY «Академия» cards in a
    diamond slot — other rarities stay regular players. pool="collection:<id>"
    (a themed pack, e.g. «Ночь живых Легенд») drops only that collection's
    active players — pack-droppable or not, so they can stay out of the
    regular packs — the rolled rarity first, any of them when it has none."""
    if pool.startswith("collection:"):
        return await _pick_collection_player(db, rarity, int(pool.split(":", 1)[1] or 0))
    path_slot = pool == "path" and rarity == Rarity.diamond
    path_filter = Player.path_talent_code.is_not(None) if path_slot else Player.path_talent_code.is_(None)
    result = await db.execute(
        select(Player)
        .outerjoin(CardCollection, Player.collection_id == CardCollection.id)
        .where(
            Player.rarity == rarity, Player.is_active.is_(True), Player.is_pack_droppable.is_(True),
            _collection_active_filter(), path_filter, edition_open_filter(),
        )
        .order_by(func.random())
        .limit(1)
    )
    player = result.scalar_one_or_none()
    if player is None and path_slot:
        raise ConflictError("В паке пока нет карточек «Академии»")
    if player is None:
        # Fall back to any active, pack-droppable player (in an active collection) if this rarity has none configured.
        result = await db.execute(
            select(Player)
            .outerjoin(CardCollection, Player.collection_id == CardCollection.id)
            .where(
                Player.is_active.is_(True), Player.is_pack_droppable.is_(True), _collection_active_filter(),
                Player.path_talent_code.is_(None), edition_open_filter(),
            )
            .order_by(func.random())
            .limit(1)
        )
        player = result.scalar_one_or_none()
    if player is None:
        raise ConflictError("No active players configured; cannot open packs")
    return player


async def _pick_collection_player(db: AsyncSession, rarity: Rarity, collection_id: int) -> Player:
    base = select(Player).where(
        Player.collection_id == collection_id, Player.is_active.is_(True), Player.path_talent_code.is_(None),
        edition_open_filter(),
    )
    player = (await db.execute(base.where(Player.rarity == rarity).order_by(func.random()).limit(1))).scalar_one_or_none()
    if player is None:
        player = (await db.execute(base.order_by(func.random()).limit(1))).scalar_one_or_none()
    if player is None:
        raise ConflictError("В этом паке пока нет карточек")
    return player


# ---- «Скаутский пак» ---------------------------------------------------------

FOCUS_REQUIRED = "Выбери коллекцию, которую будет искать скаут"
FOCUS_UNAVAILABLE = "Скаут не ищет эту коллекцию — выбери другую"


def is_focus_pack(pack: Pack) -> bool:
    return float(getattr(pack, "focus_chance", 0) or 0) > 0


def _focus_player_filter():
    """The cards a scout may bring: exactly the ones a regular pack can drop
    (pack-droppable, not «Академия», edition still open) — so an event or
    themed-only card never leaks out through the scout."""
    return and_(
        Player.is_active.is_(True), Player.is_pack_droppable.is_(True), Player.path_talent_code.is_(None),
        edition_open_filter(),
    )


async def _themed_on_sale_ids(db: AsyncSession, now: Optional[datetime] = None) -> set[int]:
    """Collections sold right now in a themed pack of their own (a fresh or
    event release): the scout leaves them to that pack."""
    rows = (await db.execute(
        select(Pack).where(Pack.is_active.is_(True), Pack.player_pool.like("collection:%"))
    )).scalars().all()
    out: set[int] = set()
    for pack in rows:
        if is_on_sale(pack, now):
            try:
                out.add(int(pack.player_pool.split(":", 1)[1]))
            except ValueError:
                continue
    return out


async def focus_collections(db: AsyncSession, user_id: Optional[int] = None) -> list[dict]:
    """The collections a «Скаутский пак» can search: every active one (and
    not switched off for the scout, CardCollection.scout_enabled) with a
    card a regular pack drops — so not an event's own — and not sold in its
    own themed pack now. Rarities the pack doesn't roll (commons in a pack
    without them) simply never come: the slot stays a regular card. With the
    player's progress over those cards."""
    excluded = await _themed_on_sale_ids(db)
    reachable = _focus_player_filter()
    totals = {cid: n for cid, n in (await db.execute(
        select(CardCollection.id, func.count(Player.id))
        .join(Player, Player.collection_id == CardCollection.id)
        .where(CardCollection.is_active.is_(True), CardCollection.scout_enabled.is_(True), collection_drops_open(), reachable)
        .group_by(CardCollection.id)
    )).all() if cid not in excluded}
    if not totals:
        return []
    owned: dict[int, int] = {}
    if user_id is not None:
        owned = dict((await db.execute(
            select(Player.collection_id, func.count(func.distinct(Player.id)))
            .join(UserCard, UserCard.player_id == Player.id)
            .where(UserCard.owner_id == user_id, Player.collection_id.in_(list(totals)), reachable)
            .group_by(Player.collection_id)
        )).all())
    cols = (await db.execute(
        select(CardCollection).where(CardCollection.id.in_(list(totals)))
        .order_by(CardCollection.sort_order.desc(), CardCollection.id.desc())
    )).scalars().all()
    return [
        {"id": c.id, "name": c.name, "image_path": c.image_path, "owned": owned.get(c.id, 0), "total": totals[c.id]}
        for c in cols
    ]


async def resolve_focus(db: AsyncSession, pack: Pack, collection_id: Optional[int]) -> Optional[int]:
    """Before any payment: a «Скаутский пак» needs an eligible collection;
    any other pack ignores the field."""
    if not is_focus_pack(pack):
        return None
    if collection_id is None:
        raise ConflictError(FOCUS_REQUIRED, details={"reason": "focus_required"})
    if collection_id not in {c["id"] for c in await focus_collections(db)}:
        raise ConflictError(FOCUS_UNAVAILABLE, details={"reason": "focus_unavailable"})
    return collection_id


async def _pick_focus_player(db: AsyncSession, rarity: Rarity, collection_id: int) -> Optional[Player]:
    """A card of the chosen collection at the rolled rarity, or None (the
    slot then stays a regular one — the rarity is never changed)."""
    return (await db.execute(
        select(Player).join(CardCollection, Player.collection_id == CardCollection.id)
        .where(
            Player.collection_id == collection_id, Player.rarity == rarity, CardCollection.is_active.is_(True),
            CardCollection.scout_enabled.is_(True), collection_drops_open(), _focus_player_filter(),
        )
        .order_by(func.random()).limit(1)
    )).scalar_one_or_none()


async def pick_random_coach(db: AsyncSession, rarity: Rarity) -> Coach:
    # `selectinload(Coach.boosts)` — like admin_coaches.py's own list query — since
    # CoachOut nests boosts and callers serialize the returned Coach straight into
    # a response without a further query.
    result = await db.execute(
        select(Coach)
        .where(Coach.rarity == rarity, Coach.is_active.is_(True), Coach.is_pack_droppable.is_(True))
        .options(selectinload(Coach.boosts))
        .order_by(func.random())
        .limit(1)
    )
    coach = result.scalar_one_or_none()
    if coach is None:
        # Fall back to any active, pack-droppable coach of this rarity tier or
        # LOWER if this rarity has none configured — never higher, or an empty
        # roster tier (the expected state right after this ships, since
        # seed.py creates no coaches) could mint e.g. a legendary coach for a
        # common-tier pack slot, worth a permanent +8 Arena bonus.
        eligible_rarities = [r for r, order in RARITY_ORDER.items() if order <= RARITY_ORDER[rarity]]
        result = await db.execute(
            select(Coach)
            .where(Coach.rarity.in_(eligible_rarities), Coach.is_active.is_(True), Coach.is_pack_droppable.is_(True))
            .options(selectinload(Coach.boosts))
            .order_by(func.random())
            .limit(1)
        )
        coach = result.scalar_one_or_none()
    if coach is None:
        raise ConflictError("No active coaches configured; cannot resolve this pack's coach slot")
    return coach


async def pick_random_stadium(db: AsyncSession, rarity: Rarity) -> Stadium:
    # Mirrors pick_random_coach exactly, minus `selectinload(Coach.boosts)` —
    # Stadium has no such relationship (UserStadiumCard/ClubStadiumCard eager-load
    # `stadium` via `lazy="joined"` instead, see app/models/user_stadium_card.py).
    result = await db.execute(
        select(Stadium)
        .where(Stadium.rarity == rarity, Stadium.is_active.is_(True), Stadium.is_pack_droppable.is_(True))
        .order_by(func.random())
        .limit(1)
    )
    stadium = result.scalar_one_or_none()
    if stadium is None:
        # Fall back to any active, pack-droppable stadium of this rarity tier or
        # LOWER if this rarity has none configured — never higher, mirrors
        # pick_random_coach's identical fallback-rarity-ceiling fix.
        eligible_rarities = [r for r, order in RARITY_ORDER.items() if order <= RARITY_ORDER[rarity]]
        result = await db.execute(
            select(Stadium)
            .where(Stadium.rarity.in_(eligible_rarities), Stadium.is_active.is_(True), Stadium.is_pack_droppable.is_(True))
            .order_by(func.random())
            .limit(1)
        )
        stadium = result.scalar_one_or_none()
    if stadium is None:
        raise ConflictError("No active stadiums configured; cannot resolve this pack's stadium slot")
    return stadium


async def get_opening_result(db: AsyncSession, user: User, opening: PackOpening) -> PackOpenResult:
    pack = await _get_pack_or_404(db, opening.pack_id)
    result = await db.execute(
        select(PackOpeningCard)
        .where(PackOpeningCard.opening_id == opening.id)
        .options(joinedload(PackOpeningCard.opening))
        .order_by(PackOpeningCard.id)
    )
    opening_cards = result.unique().scalars().all()

    card_ids = [oc.user_card_id for oc in opening_cards if oc.user_card_id is not None]
    cards_result = await db.execute(
        select(UserCard).where(UserCard.id.in_(card_ids)).options(joinedload(UserCard.player))
    ) if card_ids else None
    cards_by_id = {c.id: c for c in cards_result.unique().scalars().all()} if cards_result else {}

    coach_card_ids = [oc.user_coach_card_id for oc in opening_cards if oc.user_coach_card_id is not None]
    coach_cards_result = await db.execute(
        select(UserCoachCard).where(UserCoachCard.id.in_(coach_card_ids)).options(joinedload(UserCoachCard.coach).selectinload(Coach.boosts))
    ) if coach_card_ids else None
    coach_cards_by_id = {c.id: c for c in coach_cards_result.unique().scalars().all()} if coach_cards_result else {}

    stadium_card_ids = [oc.user_stadium_card_id for oc in opening_cards if oc.user_stadium_card_id is not None]
    stadium_cards_result = await db.execute(
        select(UserStadiumCard).where(UserStadiumCard.id.in_(stadium_card_ids))
    ) if stadium_card_ids else None
    stadium_cards_by_id = {c.id: c for c in stadium_cards_result.unique().scalars().all()} if stadium_cards_result else {}

    dup_counts = await _duplicate_counts_snapshot(db, user.id)
    coach_dup_counts = await _duplicate_coach_counts_snapshot(db, user.id)
    stadium_dup_counts = await _duplicate_stadium_counts_snapshot(db, user.id)

    items: list[OpenedCardOut] = []
    coach_items: list[OpenedCoachCardOut] = []
    stadium_items: list[OpenedStadiumCardOut] = []
    for oc in opening_cards:
        if oc.user_card_id is not None:
            card = cards_by_id[oc.user_card_id]
            items.append(
                OpenedCardOut(
                    card=card,
                    is_new=oc.is_new,
                    duplicate_count=dup_counts.get(card.player_id, 1),
                )
            )
        elif oc.skill_code is not None or oc.user_muse_id is not None or oc.user_town_resident_id is not None:
            continue  # token, Muse and resident slots are listed separately below
        elif oc.user_coach_card_id is not None:
            coach_card = coach_cards_by_id[oc.user_coach_card_id]
            coach_items.append(
                OpenedCoachCardOut(
                    card=coach_card,
                    is_new=oc.is_new,
                    duplicate_count=coach_dup_counts.get(coach_card.coach_id, 1),
                )
            )
        else:
            stadium_card = stadium_cards_by_id[oc.user_stadium_card_id]
            stadium_items.append(
                OpenedStadiumCardOut(
                    card=stadium_card,
                    is_new=oc.is_new,
                    duplicate_count=stadium_dup_counts.get(stadium_card.stadium_id, 1),
                )
            )
    items.sort(key=lambda item: RARITY_ORDER[item.card.player.rarity])
    coach_items.sort(key=lambda item: RARITY_ORDER[item.card.coach.rarity])
    stadium_items.sort(key=lambda item: RARITY_ORDER[item.card.stadium.rarity])
    token_items = [
        OpenedSkillTokenOut(skill_code=oc.skill_code, quantity=oc.skill_token_quantity)
        for oc in opening_cards if oc.skill_code is not None
    ]
    muse_items: list[OpenedMuseOut] = []
    muse_slots = [oc for oc in opening_cards if oc.user_muse_id is not None]
    if muse_slots:
        from app.models.muse import UserMuse
        from app.services import muse_service
        from app.services.game_config_service import get_config as _muse_config

        muse_config = await _muse_config(db)
        for oc in muse_slots:
            user_muse = await db.get(UserMuse, oc.user_muse_id)
            if user_muse is not None:
                muse_items.append(OpenedMuseOut(
                    muse=muse_service.muse_out(user_muse.muse, muse_config, user_muse), is_new=oc.is_new,
                    copies=user_muse.copies,
                ))
    resident_slots = [oc for oc in opening_cards if oc.user_town_resident_id is not None]
    if resident_slots:
        from app.models.town import UserTownResident
        from app.services import town_service
        from app.services.game_config_service import get_config as _town_config

        town_config = await _town_config(db)
        for oc in resident_slots:
            owned = await db.get(UserTownResident, oc.user_town_resident_id)
            if owned is not None:
                muse_items.append(OpenedMuseOut(
                    muse=town_service.resident_out(owned.resident, town_config, owned), is_new=oc.is_new,
                    copies=owned.copies, kind="resident",
                ))
    return PackOpenResult(
        opening_id=opening.id, pack=PackOut.model_validate(pack), cards=items, coach_cards=coach_items,
        stadium_cards=stadium_items, skill_tokens=token_items, muses=muse_items,
        new_balance=user.balance,
    )


async def _duplicate_counts_snapshot(db: AsyncSession, user_id: int) -> dict[int, int]:
    result = await db.execute(
        select(UserCard.player_id, func.count(UserCard.id)).where(UserCard.owner_id == user_id).group_by(UserCard.player_id)
    )
    return {player_id: count for player_id, count in result.all()}


async def _duplicate_coach_counts_snapshot(db: AsyncSession, user_id: int) -> dict[int, int]:
    result = await db.execute(
        select(UserCoachCard.coach_id, func.count(UserCoachCard.id))
        .where(UserCoachCard.user_id == user_id)
        .group_by(UserCoachCard.coach_id)
    )
    return {coach_id: count for coach_id, count in result.all()}


async def _duplicate_stadium_counts_snapshot(db: AsyncSession, user_id: int) -> dict[int, int]:
    result = await db.execute(
        select(UserStadiumCard.stadium_id, func.count(UserStadiumCard.id))
        .where(UserStadiumCard.user_id == user_id)
        .group_by(UserStadiumCard.stadium_id)
    )
    return {stadium_id: count for stadium_id, count in result.all()}


def pity_eligible(pack: Pack) -> bool:
    """The legendary pity counts paid packs — for coins or Stars — that can
    drop a legendary at all (a starter pack without one never forces it),
    unless switched off on the pack (Pack.pity_enabled; off on the coin
    «Скаутский пак», migration 0345)."""
    return bool(getattr(pack, "pity_enabled", True)) and any(
        rp.rarity == Rarity.legendary and float(rp.probability) > 0 for rp in pack.rarity_probabilities
    )


def apply_pity(user: User, pack: Pack, rolled: list[Rarity], pity_packs: int) -> list[Rarity]:
    """GameConfig.pity_packs > 0: the paid eligible pack that comes after
    pity_packs - 1 such packs without a legendary turns its lowest slot
    legendary. Any legendary (or better) resets User.pity_counter; `user`
    must be the row-locked buyer — the counter changes in the same
    transaction as the debit."""
    if pity_packs <= 0 or not pity_eligible(pack):
        return rolled
    legendary = RARITY_ORDER[Rarity.legendary]
    hit = any(RARITY_ORDER[r] >= legendary for r in rolled)
    if not hit and (user.pity_counter or 0) + 1 >= pity_packs and rolled:
        rolled = list(rolled)
        lowest = min(range(len(rolled)), key=lambda i: RARITY_ORDER[rolled[i]])
        rolled[lowest] = Rarity.legendary
        hit = True
    user.pity_counter = 0 if hit else (user.pity_counter or 0) + 1
    return rolled


async def roll_and_create_cards(
    db: AsyncSession,
    user: User,
    pack: Pack,
    opening: PackOpening,
    dup_counts: dict[int, int],
    source: CardSource,
    pity_packs: int = 0,
    focus_collection_id: Optional[int] = None,
) -> tuple[
    list[OpenedCardOut], list[OpenedCoachCardOut], list[OpenedStadiumCardOut], list[OpenedSkillTokenOut], list[OpenedMuseOut],
]:
    seen_this_opening: set[int] = set()
    seen_coaches_this_opening: set[int] = set()
    seen_stadiums_this_opening: set[int] = set()
    probabilities = pack.rarity_probabilities
    if (getattr(pack, "player_pool", "default") or "default") == "path":
        # «Академия» building, scout wing: +pp to the «Академия» (diamond) share
        # of each slot, the other rarities scaled down to keep the total.
        from app.services.academy_service import user_effects
        from app.services.game_config_service import get_config as _get_config

        bonus = (await user_effects(db, user.id, await _get_config(db)))["scout"] / 100
        probabilities = scout_adjusted(probabilities, bonus)
    rolled_rarities = roll_rarities(probabilities, pack.card_count, pack.guaranteed_min_rarity)
    # Paid opens only (open_pack / open_pack_bulk pass pity_packs).
    rolled_rarities = apply_pity(user, pack, rolled_rarities, pity_packs)

    # Each slot is an independent coin flip against the pack's coach_drop_chance
    # and stadium_drop_chance — not a fixed count of coach/stadium slots — mirrors
    # club_pack_service.open_club_pack exactly. A diamond-rarity slot is always
    # forced down the player path: both `Coach` and `Stadium` have a DB check
    # constraint forbidding Rarity.diamond, so neither can structurally be diamond.
    # The two chances share a single roll (checked coach first, then stadium) so
    # coach_drop_chance=0.1, stadium_drop_chance=0.1 means "20% chance of a bonus
    # card, split evenly" rather than two independent draws that could both fire.
    coach_drop_chance = float(pack.coach_drop_chance)
    stadium_drop_chance = float(pack.stadium_drop_chance)
    # Card-skill tokens join the same single roll, checked last: with
    # coach=0.1, stadium=0.1, tokens=0.1 a slot is 10/10/10% bonus, 70% player.
    # No droppable skill configured (or tokens unsupported) -> player slot.
    token_drop_chance = float(pack.skill_token_drop_chance or 0)
    token_table = await card_skill_service.pack_token_drop_table(db) if token_drop_chance > 0 else []
    if not token_table:
        token_drop_chance = 0.0
    # «Музы» join the same roll, checked last (the «Музы» pack: 0.1 per slot).
    # Switched off or no droppable Muse -> player slot.
    from app.services import muse_service
    from app.services.game_config_service import get_config as _muse_config

    muse_drop_chance = float(getattr(pack, "muse_drop_chance", 0) or 0)
    muse_pool = []
    if muse_drop_chance > 0:
        muse_config = await _muse_config(db)
        muse_pool = await muse_service.droppable(db) if muse_config.muses_enabled else []
    if not muse_pool:
        muse_drop_chance = 0.0
    # «Жители города» come last on the same roll (the «Жители» packs: 1.0).
    # Ride the `muses` list with kind "resident" (OpenedMuseOut).
    from app.services import town_service

    resident_drop_chance = float(getattr(pack, "resident_drop_chance", 0) or 0)
    resident_pool = []
    if resident_drop_chance > 0:
        town_config = await _muse_config(db)
        resident_pool = await town_service.droppable(db) if town_config.town_residents_enabled else []
    if not resident_pool:
        resident_drop_chance = 0.0
    coach_dup_counts = await _duplicate_coach_counts_snapshot(db, user.id) if coach_drop_chance > 0 else {}
    stadium_dup_counts = await _duplicate_stadium_counts_snapshot(db, user.id) if stadium_drop_chance > 0 else {}

    opened_items: list[OpenedCardOut] = []
    opened_coach_items: list[OpenedCoachCardOut] = []
    opened_stadium_items: list[OpenedStadiumCardOut] = []
    opened_token_items: list[OpenedSkillTokenOut] = []
    opened_muse_items: list[OpenedMuseOut] = []
    for rarity in rolled_rarities:
        # Short-circuit: only burn a draw from Python's global, unseeded `random`
        # module when either chance is actually configured — the overwhelming
        # majority of packs have both at 0.0, and an unconditional draw here would
        # shift downstream unseeded-random test behavior (e.g. statistical-
        # threshold tests elsewhere in the same process) for every pack open, not
        # just stadium/coach-enabled ones. A roll of 1.0 never satisfies either
        # `roll < chance` comparison below, for any valid 0..1 chance value.
        roll = random.random() if (
            coach_drop_chance > 0 or stadium_drop_chance > 0 or token_drop_chance > 0 or muse_drop_chance > 0
            or resident_drop_chance > 0
        ) else 1.0
        if coach_drop_chance > 0 and rarity != Rarity.diamond and roll < coach_drop_chance:
            coach = await pick_random_coach(db, rarity)
            is_new = coach_dup_counts.get(coach.id, 0) == 0 and coach.id not in seen_coaches_this_opening
            seen_coaches_this_opening.add(coach.id)
            coach_dup_counts[coach.id] = coach_dup_counts.get(coach.id, 0) + 1

            user_coach_card = await create_user_coach_card(db, user.id, coach.id, source, opening.id)

            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=None, user_coach_card_id=user_coach_card.id,
                user_stadium_card_id=None, is_new=is_new,
            ))
            user_coach_card.coach = coach
            opened_coach_items.append(
                OpenedCoachCardOut(card=user_coach_card, is_new=is_new, duplicate_count=coach_dup_counts[coach.id])
            )
        elif stadium_drop_chance > 0 and rarity != Rarity.diamond and roll < coach_drop_chance + stadium_drop_chance:
            stadium = await pick_random_stadium(db, rarity)
            is_new = stadium_dup_counts.get(stadium.id, 0) == 0 and stadium.id not in seen_stadiums_this_opening
            seen_stadiums_this_opening.add(stadium.id)
            stadium_dup_counts[stadium.id] = stadium_dup_counts.get(stadium.id, 0) + 1

            user_stadium_card = await create_user_stadium_card(db, user.id, stadium.id, source, opening.id)

            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=None, user_coach_card_id=None,
                user_stadium_card_id=user_stadium_card.id, is_new=is_new,
            ))
            user_stadium_card.stadium = stadium
            opened_stadium_items.append(
                OpenedStadiumCardOut(card=user_stadium_card, is_new=is_new, duplicate_count=stadium_dup_counts[stadium.id])
            )
        elif (
            token_drop_chance > 0 and rarity != Rarity.diamond
            and roll < coach_drop_chance + stadium_drop_chance + token_drop_chance
        ):
            skill_code, quantity = card_skill_service.pick_pack_token(token_table)
            await card_skill_service.grant_tokens(
                db, user, skill_code, quantity, "grant_pack",
                related_object_type="pack_opening", related_object_id=opening.id, reason=f"Пак «{pack.name}»",
            )
            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=None, user_coach_card_id=None, user_stadium_card_id=None,
                skill_code=skill_code, skill_token_quantity=quantity, is_new=False,
            ))
            opened_token_items.append(OpenedSkillTokenOut(skill_code=skill_code, quantity=quantity))
        elif (
            muse_drop_chance > 0
            and roll < coach_drop_chance + stadium_drop_chance + token_drop_chance + muse_drop_chance
        ):
            muse = muse_service.pick_random_muse(muse_pool, rarity)
            user_muse, is_new = await muse_service.grant(db, user.id, muse, "pack")
            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=None, user_coach_card_id=None, user_stadium_card_id=None,
                user_muse_id=user_muse.id, is_new=is_new,
            ))
            opened_muse_items.append(OpenedMuseOut(
                muse=muse_service.muse_out(muse, muse_config, user_muse), is_new=is_new, copies=user_muse.copies,
            ))
        elif (
            resident_drop_chance > 0
            and roll < coach_drop_chance + stadium_drop_chance + token_drop_chance + muse_drop_chance
            + resident_drop_chance
        ):
            resident = town_service.pick_random_resident(resident_pool, rarity)
            owned, is_new = await town_service.grant(db, user.id, resident, "pack")
            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=None, user_coach_card_id=None, user_stadium_card_id=None,
                user_town_resident_id=owned.id, is_new=is_new,
            ))
            opened_muse_items.append(OpenedMuseOut(
                muse=town_service.resident_out(resident, town_config, owned), is_new=is_new, copies=owned.copies,
                kind="resident",
            ))
        else:
            player = None
            if focus_collection_id is not None and random.random() < float(pack.focus_chance or 0):
                player = await _pick_focus_player(db, rarity, focus_collection_id)
            if player is None:
                player = await pick_random_player(db, rarity, getattr(pack, "player_pool", "default") or "default")
            is_new = dup_counts.get(player.id, 0) == 0 and player.id not in seen_this_opening
            seen_this_opening.add(player.id)
            dup_counts[player.id] = dup_counts.get(player.id, 0) + 1

            user_card = await create_user_card(db, user.id, player.id, source, opening.id)

            db.add(PackOpeningCard(
                opening_id=opening.id, user_card_id=user_card.id, user_coach_card_id=None,
                user_stadium_card_id=None, is_new=is_new,
            ))
            user_card.player = player
            opened_items.append(
                OpenedCardOut(card=user_card, is_new=is_new, duplicate_count=dup_counts[player.id])
            )

    opened_items.sort(key=lambda item: RARITY_ORDER[item.card.player.rarity])
    opened_coach_items.sort(key=lambda item: RARITY_ORDER[item.card.coach.rarity])
    opened_stadium_items.sort(key=lambda item: RARITY_ORDER[item.card.stadium.rarity])
    return opened_items, opened_coach_items, opened_stadium_items, opened_token_items, opened_muse_items


async def track_pack_opened_tasks(db: AsyncSession, user: User, dup_counts: dict[int, int]) -> None:
    total_openings = (
        await db.execute(select(func.count(PackOpening.id)).where(PackOpening.user_id == user.id))
    ).scalar_one()
    await task_service.evaluate_metric_progress(db, user, "packs_opened", total_openings)
    await task_service.evaluate_metric_progress(db, user, "unique_players", len(dup_counts))


async def grant_bonus_pack_opening(
    db: AsyncSession, user: User, pack_id: int, idempotency_prefix: str, source: CardSource = CardSource.task,
    focus_collection_id: Optional[int] = None, pity_packs: int = 0,
) -> Optional[PackOpenResult]:
    """Server-initiated pack grant with no payment or purchase-limit checks —
    shared by task rewards, collection-completion rewards, league-tier
    rewards, and wheel-of-fortune bonus packs. Precondition: `user` must
    already be a row-locked User (this function does not lock it itself).
    pity_packs only for a paid Stars pack (gifts never move the pity)."""
    result = await db.execute(
        select(Pack).where(Pack.id == pack_id).options(joinedload(Pack.rarity_probabilities))
    )
    pack = result.unique().scalar_one_or_none()
    if not pack:
        return None

    opening = PackOpening(
        user_id=user.id, pack_id=pack.id, price_paid=0,
        idempotency_key=f"{idempotency_prefix}-{datetime.now(timezone.utc).timestamp()}",
        created_at=datetime.now(timezone.utc),
    )
    db.add(opening)
    await db.flush()

    dup_counts = await _duplicate_counts_snapshot(db, user.id)
    opened_items, opened_coach_items, opened_stadium_items, opened_token_items, opened_muse_items = await roll_and_create_cards(
        db, user, pack, opening, dup_counts, source, pity_packs=pity_packs, focus_collection_id=focus_collection_id,
    )
    referral_bonus_coins = None

    return PackOpenResult(
        opening_id=opening.id, pack=PackOut.model_validate(pack), cards=opened_items, coach_cards=opened_coach_items,
        stadium_cards=opened_stadium_items, skill_tokens=opened_token_items, muses=opened_muse_items,
        new_balance=user.balance, referral_bonus_coins=referral_bonus_coins,
    )


async def open_pack(
    db: AsyncSession, user: User, pack_id: int, idempotency_key: Optional[str], daily_offer: bool = False,
    focus_collection_id: Optional[int] = None,
) -> PackOpenResult:
    if idempotency_key:
        existing = (
            await db.execute(
                select(PackOpening).where(
                    PackOpening.user_id == user.id, PackOpening.idempotency_key == idempotency_key
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return await get_opening_result(db, user, existing)

    pack = await _get_pack_or_404(db, pack_id)
    _assert_pack_available(pack)
    await assert_pool_ready(db, pack)
    focus = await resolve_focus(db, pack, focus_collection_id)
    await _assert_purchase_limit(db, pack, user.id)

    locked_user = await lock_user_for_update(db, user.id)

    price = pack.price
    if daily_offer:
        # Discount and once-a-day rule are enforced server-side, under the
        # user row lock, in the same transaction as the debit.
        from app.services import shop_offer_service

        price = await shop_offer_service.claim_offer_price(db, locked_user, pack)

    await debit_coins(
        db,
        locked_user,
        price,
        TransactionType.pack_purchase,
        f"Открытие пака «{pack.name}»" + (" (предложение дня)" if daily_offer else ""),
        related_object_type="pack",
        related_object_id=pack.id,
    )

    opening = PackOpening(
        user_id=locked_user.id,
        pack_id=pack.id,
        price_paid=price,
        idempotency_key=idempotency_key,
        created_at=datetime.now(timezone.utc),
    )
    db.add(opening)
    await db.flush()

    dup_counts = await _duplicate_counts_snapshot(db, locked_user.id)
    opened_items, opened_coach_items, opened_stadium_items, opened_token_items, opened_muse_items = await roll_and_create_cards(
        db, locked_user, pack, opening, dup_counts, CardSource.pack, pity_packs=(await get_config(db)).pity_packs,
        focus_collection_id=focus,
    )
    await track_pack_opened_tasks(db, locked_user, dup_counts)
    collection_rewards = await collection_service.grant_collection_rewards_for_new_cards(
        db, locked_user, [item.card.player.id for item in opened_items],
        collection_ids=await collection_service.staff_collection_ids(
            db, [i.card.coach.id for i in opened_coach_items], [i.card.stadium.id for i in opened_stadium_items],
            [i.muse["id"] for i in opened_muse_items if i.kind == "muse"],
        ),
    )

    # Referral rewards come from the friend's activity now (referral_service), not packs.
    referral_bonus_coins: Optional[int] = None

    try:
        await db.commit()
    except IntegrityError:
        # Two concurrent requests raced with the same idempotency key (e.g. a
        # duplicated client-side submit): the loser rolls back and returns the
        # winner's already-committed result instead of erroring or double-charging.
        await db.rollback()
        if idempotency_key:
            existing = (
                await db.execute(
                    select(PackOpening).where(
                        PackOpening.user_id == user.id, PackOpening.idempotency_key == idempotency_key
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return await get_opening_result(db, user, existing)
        raise
    await db.refresh(locked_user)

    # Bingo of the Week: counted only for a real player-initiated open (not
    # grant_bonus_pack_opening's server-granted packs, e.g. Bingo's own
    # reward or task/collection rewards) — self-contained, own commit, runs
    # after this open is durably committed.
    await bingo_service.increment_goal(db, BingoGoalType.packs_opened, 1)
    rarity_counts: dict[Rarity, int] = {}
    for item in opened_items:
        rarity_counts[item.card.player.rarity] = rarity_counts.get(item.card.player.rarity, 0) + 1
    await bingo_service.increment_goal(db, BingoGoalType.rare_drops, rarity_counts.get(Rarity.rare, 0))
    await bingo_service.increment_goal(db, BingoGoalType.epic_drops, rarity_counts.get(Rarity.epic, 0))
    await bingo_service.increment_goal(db, BingoGoalType.legendary_drops, rarity_counts.get(Rarity.legendary, 0))

    return PackOpenResult(
        opening_id=opening.id,
        pack=PackOut.model_validate(pack),
        cards=opened_items,
        coach_cards=opened_coach_items,
        stadium_cards=opened_stadium_items,
        skill_tokens=opened_token_items, muses=opened_muse_items,
        new_balance=locked_user.balance,
        referral_bonus_coins=referral_bonus_coins,
        collection_rewards=collection_rewards,
    )


BULK_DISCOUNT_MIN_QUANTITY = 10


def bulk_total_price(price: int, quantity: int, discount_pct: int) -> tuple[int, int]:
    """(total, applied %) for opening `quantity` copies at once —
    GameConfig.bulk10_discount_pct applies from 10 copies, rounded down in
    the player's favour."""
    pct = discount_pct if quantity >= BULK_DISCOUNT_MIN_QUANTITY and discount_pct > 0 else 0
    gross = price * quantity
    return gross - gross * pct // 100, pct


def _bulk_sub_key(idempotency_key: Optional[str], index: int) -> Optional[str]:
    # Each pack in the batch gets its own real PackOpening row (same shape
    # every other reader of pack_openings already expects) with its own
    # derived idempotency key — sub-key #0 existing is what a retry checks
    # to decide "this whole batch already went through" (see open_pack_bulk):
    # since every sub-key is written in the SAME transaction as the single
    # commit below, either all `quantity` of them exist or none do.
    return f"{idempotency_key}:{index}" if idempotency_key else None


async def _get_bulk_opening_result(
    db: AsyncSession, user: User, pack: Pack, quantity: int, idempotency_key: str
) -> PackBulkOpenResult:
    sub_keys = [_bulk_sub_key(idempotency_key, i) for i in range(quantity)]
    result = await db.execute(
        select(PackOpening).where(PackOpening.user_id == user.id, PackOpening.idempotency_key.in_(sub_keys))
    )
    openings_by_key = {o.idempotency_key: o for o in result.scalars().all()}
    if len(openings_by_key) != quantity:
        # Atomicity means this should never happen (all sub-keys are written
        # in one transaction) — surfacing a clear error beats silently
        # returning a partial/wrong result if it somehow ever does.
        raise ConflictError("This bulk pack opening is incomplete — please retry")
    ordered = [openings_by_key[k] for k in sub_keys]

    all_items: list[OpenedCardOut] = []
    all_coach_items: list[OpenedCoachCardOut] = []
    all_stadium_items: list[OpenedStadiumCardOut] = []
    all_token_items: list[OpenedSkillTokenOut] = []
    all_muse_items: list[OpenedMuseOut] = []
    for opening in ordered:
        single = await get_opening_result(db, user, opening)
        all_items.extend(single.cards)
        all_coach_items.extend(single.coach_cards)
        all_stadium_items.extend(single.stadium_cards)
        all_token_items.extend(single.skill_tokens)
        all_muse_items.extend(single.muses)
    all_items.sort(key=lambda item: RARITY_ORDER[item.card.player.rarity])
    all_coach_items.sort(key=lambda item: RARITY_ORDER[item.card.coach.rarity])
    all_stadium_items.sort(key=lambda item: RARITY_ORDER[item.card.stadium.rarity])

    return PackBulkOpenResult(
        pack=PackOut.model_validate(pack), quantity=quantity, opening_ids=[o.id for o in ordered],
        cards=all_items, coach_cards=all_coach_items, stadium_cards=all_stadium_items, skill_tokens=all_token_items,
        muses=all_muse_items, new_balance=user.balance,
        total_price_paid=sum(o.price_paid for o in ordered),
    )


async def open_pack_bulk(
    db: AsyncSession, user: User, pack_id: int, quantity: int, idempotency_key: Optional[str],
    focus_collection_id: Optional[int] = None,
) -> PackBulkOpenResult:
    """Opens `quantity` copies of the same pack in one atomic request —
    quantity is validated here regardless of what the frontend already
    enforces (never trust the client for anything balance-affecting). Every
    pack in the batch is its own real PackOpening row (so history, stats and
    per-pack idempotency all keep working exactly like a single open), but
    the whole batch is one debit and one commit: either every pack in the
    batch is granted or none are, never a partial charge."""
    if quantity < 1 or quantity > MAX_BULK_PACK_QUANTITY:
        raise ConflictError(f"Quantity must be between 1 and {MAX_BULK_PACK_QUANTITY}")

    pack = await _get_pack_or_404(db, pack_id)

    if idempotency_key:
        existing_first = (
            await db.execute(
                select(PackOpening).where(
                    PackOpening.user_id == user.id, PackOpening.idempotency_key == _bulk_sub_key(idempotency_key, 0)
                )
            )
        ).scalar_one_or_none()
        if existing_first is not None:
            return await _get_bulk_opening_result(db, user, pack, quantity, idempotency_key)

    _assert_pack_available(pack)
    await assert_pool_ready(db, pack)
    focus = await resolve_focus(db, pack, focus_collection_id)
    await _assert_purchase_limit(db, pack, user.id, quantity=quantity)

    locked_user = await lock_user_for_update(db, user.id)

    config = await get_config(db)
    total_price, discount_pct = bulk_total_price(pack.price, quantity, config.bulk10_discount_pct)
    await debit_coins(
        db, locked_user, total_price, TransactionType.pack_purchase,
        f"Открытие {quantity}× пака «{pack.name}»" + (f" (скидка {discount_pct}%)" if discount_pct else ""),
        related_object_type="pack", related_object_id=pack.id,
    )
    # Each opening records its share of the (possibly discounted) total;
    # the first one takes the rounding remainder so they sum exactly.
    share, remainder = divmod(total_price, quantity)

    dup_counts = await _duplicate_counts_snapshot(db, locked_user.id)
    opening_ids: list[int] = []
    all_opened_items: list[OpenedCardOut] = []
    all_opened_coach_items: list[OpenedCoachCardOut] = []
    all_opened_stadium_items: list[OpenedStadiumCardOut] = []
    all_opened_token_items: list[OpenedSkillTokenOut] = []
    all_opened_muse_items: list[OpenedMuseOut] = []
    for i in range(quantity):
        opening = PackOpening(
            user_id=locked_user.id, pack_id=pack.id, price_paid=share + (remainder if i == 0 else 0),
            idempotency_key=_bulk_sub_key(idempotency_key, i),
            created_at=datetime.now(timezone.utc),
        )
        db.add(opening)
        await db.flush()
        opened_items, opened_coach_items, opened_stadium_items, opened_token_items, opened_muse_items = await roll_and_create_cards(
            db, locked_user, pack, opening, dup_counts, CardSource.pack, pity_packs=config.pity_packs,
            focus_collection_id=focus,
        )
        opening_ids.append(opening.id)
        all_opened_items.extend(opened_items)
        all_opened_coach_items.extend(opened_coach_items)
        all_opened_stadium_items.extend(opened_stadium_items)
        all_opened_token_items.extend(opened_token_items)
        all_opened_muse_items.extend(opened_muse_items)

    await track_pack_opened_tasks(db, locked_user, dup_counts)
    collection_rewards = await collection_service.grant_collection_rewards_for_new_cards(
        db, locked_user, [item.card.player.id for item in all_opened_items],
        collection_ids=await collection_service.staff_collection_ids(
            db, [i.card.coach.id for i in all_opened_coach_items], [i.card.stadium.id for i in all_opened_stadium_items],
            [i.muse["id"] for i in all_opened_muse_items if i.kind == "muse"],
        ),
    )

    # Referral rewards come from the friend's activity now (referral_service), not packs.
    referral_bonus_coins: Optional[int] = None

    try:
        await db.commit()
    except IntegrityError:
        # Mirrors open_pack's own race handling: a duplicated client-side
        # submit racing itself hits the sub-key-0 unique constraint — the
        # loser rolls back and returns the winner's already-committed batch
        # instead of erroring or double-charging.
        await db.rollback()
        if idempotency_key:
            existing_first = (
                await db.execute(
                    select(PackOpening).where(
                        PackOpening.user_id == user.id,
                        PackOpening.idempotency_key == _bulk_sub_key(idempotency_key, 0),
                    )
                )
            ).scalar_one_or_none()
            if existing_first is not None:
                return await _get_bulk_opening_result(db, user, pack, quantity, idempotency_key)
        raise
    await db.refresh(locked_user)

    await bingo_service.increment_goal(db, BingoGoalType.packs_opened, quantity)
    rarity_counts: dict[Rarity, int] = {}
    for item in all_opened_items:
        rarity_counts[item.card.player.rarity] = rarity_counts.get(item.card.player.rarity, 0) + 1
    await bingo_service.increment_goal(db, BingoGoalType.rare_drops, rarity_counts.get(Rarity.rare, 0))
    await bingo_service.increment_goal(db, BingoGoalType.epic_drops, rarity_counts.get(Rarity.epic, 0))
    await bingo_service.increment_goal(db, BingoGoalType.legendary_drops, rarity_counts.get(Rarity.legendary, 0))

    all_opened_items.sort(key=lambda item: RARITY_ORDER[item.card.player.rarity])
    all_opened_coach_items.sort(key=lambda item: RARITY_ORDER[item.card.coach.rarity])
    all_opened_stadium_items.sort(key=lambda item: RARITY_ORDER[item.card.stadium.rarity])

    return PackBulkOpenResult(
        pack=PackOut.model_validate(pack),
        quantity=quantity,
        opening_ids=opening_ids,
        cards=all_opened_items,
        coach_cards=all_opened_coach_items,
        stadium_cards=all_opened_stadium_items,
        skill_tokens=all_opened_token_items,
        muses=all_opened_muse_items,
        new_balance=locked_user.balance,
        total_price_paid=total_price,
        referral_bonus_coins=referral_bonus_coins,
        collection_rewards=collection_rewards,
    )


async def list_available_packs(db: AsyncSession, user_id: Optional[int] = None) -> list[PackOut]:
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(Pack).where(Pack.is_active.is_(True)).options(joinedload(Pack.rarity_probabilities)).order_by(Pack.sort_order)
    )
    packs = result.unique().scalars().all()
    from app.services.pack_value_service import pack_rarity_breakdown, rarity_quick_sell_averages

    averages = await rarity_quick_sell_averages(db)
    pool_ready = await path_pool_ready(db) if any(_needs_path_pool(p) for p in packs) else True
    config = await get_config(db)
    pity_counter = 0
    if user_id is not None and config.pity_packs > 0:
        pity_counter = (await db.execute(select(User.pity_counter).where(User.id == user_id))).scalar_one_or_none() or 0
    out = []
    for pack in packs:
        # A seasonal pack (e.g. «Юбилейный пак») shows only inside its sale
        # window, and a themed one only once its collection has cards.
        if not is_on_sale(pack, now) or not await collection_pool_ready(db, pack):
            continue
        purchase_count = 0
        if user_id is not None and pack.purchase_limit_per_user is not None:
            purchase_count = (
                await db.execute(
                    select(func.count(PackOpening.id)).where(
                        PackOpening.pack_id == pack.id, PackOpening.user_id == user_id
                    )
                )
            ).scalar_one()
        is_available_now = True  # outside the window it isn't listed at all
        unavailable_reason = None
        if _needs_path_pool(pack) and not pool_ready:
            is_available_now = False
            unavailable_reason = "Скоро: игроки «Академии» ещё не добавлены"
        item = PackOut.model_validate(pack)
        item.user_purchase_count = purchase_count
        if user_id is not None and pack.daily_limit_per_user:
            item.user_today_count = await today_count(db, pack.id, user_id)
        item.is_available_now = is_available_now
        item.unavailable_reason = unavailable_reason
        # The players' card value means nothing for a pack of town residents only.
        residents_only = float(pack.resident_drop_chance or 0) >= 1
        item.expected_value = None if residents_only else pack_rarity_breakdown(pack, averages)[0]
        item.bulk10_discount_pct = config.bulk10_discount_pct if pack.stars_price is None else 0
        if user_id is not None and config.pity_packs > 0 and pity_eligible(pack):
            item.pity_left = max(1, config.pity_packs - pity_counter)
        out.append(item)
    return out


async def recent_purchases(db: AsyncSession, user_id: int, limit: int = 8) -> list[dict]:
    """The player's most recently opened distinct packs (newest first) for
    the shop's "Недавние покупки" — one row per pack, so repeat buys of the
    same pack don't push everything else out."""
    rows = (await db.execute(
        select(PackOpening.pack_id, func.max(PackOpening.created_at), func.count(PackOpening.id))
        .where(PackOpening.user_id == user_id)
        .group_by(PackOpening.pack_id)
        .order_by(func.max(PackOpening.created_at).desc())
        .limit(limit)
    )).all()
    if not rows:
        return []
    packs = {
        p.id: p for p in (await db.execute(
            select(Pack).where(Pack.id.in_([r[0] for r in rows])).options(joinedload(Pack.rarity_probabilities))
        )).unique().scalars().all()
    }
    return [
        {"pack": PackOut.model_validate(packs[pid]), "opened_at": last, "times_opened": count}
        for pid, last, count in rows if pid in packs
    ]
