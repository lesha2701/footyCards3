"""«Отвязать за ⭐»: a bound copy (card_value_service.is_bound — a legendary,
diamond or «Академия» card from a free source) becomes tradeable after a
Telegram Stars payment — one price for any of them, card_values
["unbind_stars"] (admin «Игры» → Таблица ценности), 0 = not for sale.
Keepsakes and newcomer's gifts (UserCard.bound_until) are never unbound.
Product "card_unbind:<user_card_id>" on the shared shop_product flow.
"""
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.exceptions import ConflictError, NotFoundError
from app.models.card import UserCard
from app.models.pack import StarsInvoice
from app.models.user import User
from app.services import card_value_service as cv
from app.services.game_config_service import get_config

PRODUCT = "card_unbind"


async def _card(db: AsyncSession, user_id: int, card_id: int, *, lock: bool = False):
    q = select(UserCard).where(UserCard.id == card_id, UserCard.owner_id == user_id).options(joinedload(UserCard.player))
    if lock:
        q = q.with_for_update(of=UserCard).execution_options(populate_existing=True)
    return (await db.execute(q)).unique().scalar_one_or_none()


def unbindable(card) -> bool:
    return cv.is_bound(card) and card.bound_until is None


async def price(db: AsyncSession) -> int:
    return cv.unbind_price(await get_config(db))


async def stars_order(db: AsyncSession, user: User, card_id: int) -> tuple:
    """(product, stars, title, description) for shop_product_service.create_invoice."""
    card = await _card(db, user.id, card_id)
    if card is None:
        raise NotFoundError("Карточка не найдена")
    if card.bound_until is not None:
        raise ConflictError("Памятные карточки и подарки новичку не отвязываются")
    if not cv.is_bound(card):
        raise ConflictError("Эта карточка не привязана — её и так можно обменять")
    stars = cv.unbind_price(await get_config(db))
    if stars <= 0:
        raise ConflictError("Отвязать эту карточку сейчас нельзя")
    name = card.player.display_name
    return (
        f"{PRODUCT}:{card.id}", stars, f"Отвязать «{name}»",
        f"Карточка «{name}» перестаёт быть привязанной к аккаунту: её можно обменять и выставить на рынок.",
    )


async def validate_stars(db: AsyncSession, invoice: StarsInvoice, arg: str) -> tuple[bool, str]:
    """Pre-checkout: still the user's, still bound, the price unchanged."""
    card = await _card(db, invoice.user_id, int(arg)) if arg.isdigit() else None
    if card is None:
        return False, "Карточки больше нет в коллекции"
    if not unbindable(card):
        return False, "Карточка уже отвязана"
    if cv.unbind_price(await get_config(db)) != invoice.stars_amount:
        return False, "Цена изменилась — открой покупку заново"
    return True, ""


async def deliver_stars(db: AsyncSession, user: User, arg: str) -> dict:
    """Already paid: never refuses. A copy that left the collection in between
    (sold to the system, burnt in an upgrade) simply stays as it is."""
    card = await _card(db, user.id, int(arg), lock=True) if arg.isdigit() else None
    if card is not None:
        card.from_free_source = False
    return {"kind": PRODUCT, "user_card_id": int(arg) if arg.isdigit() else None, "unbound": card is not None}
