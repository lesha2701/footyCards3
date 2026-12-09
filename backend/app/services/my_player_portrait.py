"""«Портрет на заказ»: the player orders a portrait of his «Мой игрок» for
Telegram Stars (GameConfig.my_player_portrait_stars); an admin draws it
(the order view carries a ready prompt built from the avatar) and uploads
it, and it replaces the drawn avatar on the card.

Flow: `save_draft` keeps the wishes and an optional photo of the player
himself (one draft per user, a new one replaces it) → a Stars invoice
"portrait:<order id>" (my_player_service.create_stars_invoice) →
`deliver_stars` marks it paid and tells every admin → `complete` (the
uploaded art) or `refund` (Telegram refundStarPayment). The photo lives in
the order row only and is dropped when the order closes.

Limits: one open order per player, `my_player_portrait_weekly_limit` paid
orders a week for everyone (checked at the invoice and at pre-checkout;
a payment that still slips through is honoured).
"""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.my_player import MyPlayer
from app.models.my_player_extras import MyPlayerPortraitOrder
from app.models.user import User
from app.services.image_service import optimize_image
from app.services.my_player_extras import week_key
from app.services.notification_service import notify

WISHES_MAX = 500
PHOTO_MAX_BYTES = 5 * 1024 * 1024
PHOTO_SIDE = 1024
PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
OPEN = "paid"

# The avatar options, in words for the prompt (indexes of my_player_service.APPEARANCE_OPTIONS).
SKIN = ("very fair", "fair", "light tan", "tan", "brown", "dark brown")
HAIR = (
    "buzz cut", "short hair", "quiff", "curly hair", "long hair", "mohawk", "afro", "bald",
    "undercut", "dreadlocks", "man bun", "slicked-back hair", "side part", "braids",
)
HAIR_COLOR = ("black", "dark brown", "brown", "dark blond", "blond", "red", "grey")
BEARD = ("clean-shaven", "stubble", "goatee", "full beard", "moustache")
EYES = ("brown", "dark", "blue", "green", "grey", "hazel")
KIT = ("red", "blue", "sky-blue", "green", "yellow", "orange", "purple", "black", "white", "maroon")
KIT_PATTERN = ("plain", "vertical stripes", "horizontal hoops", "a diagonal sash")
POSITION_POSE = {
    "GK": "a goalkeeper in gloves, diving save pose",
    "DEF": "a defender, determined tackle-ready stance",
    "MID": "a midfielder, controlling the ball mid-stride",
    "FWD": "a striker, striking the ball",
}


def _pick(options: tuple, index) -> str:
    return options[index] if isinstance(index, int) and 0 <= index < len(options) else options[0]


def prompt_for(mp: MyPlayer, wishes: str, has_photo: bool) -> str:
    """The prompt the admin pastes into the image tool: the avatar in words,
    the player's wishes, the card format."""
    from app.services.my_player_service import category_of

    a = mp.appearance or {}
    look = (
        f"{_pick(SKIN, a.get('skin'))} skin, {_pick(HAIR_COLOR, a.get('hair_color'))} {_pick(HAIR, a.get('hair'))}, "
        f"{_pick(BEARD, a.get('beard'))}, {_pick(EYES, a.get('eye_color'))} eyes"
    )
    kit = f"{_pick(KIT, a.get('kit'))} football kit with {_pick(KIT_PATTERN, a.get('kit_pattern'))}, number {mp.number}"
    parts = [
        "Portrait art for a collectible football card, vertical 3:4, full-bleed (the picture is the whole card, "
        "background included), the player from the waist up, painterly semi-realistic style, dramatic lighting.",
        "Do not draw any text, numbers of rating, names, frames or card borders, and no logos of real clubs or brands: "
        "the game puts the rating and position in the top-left corner, a badge in the top-right corner and the name "
        "with stats over the bottom quarter, so keep the face and key details in the middle, away from those areas.",
        f"The player: {POSITION_POSE.get(category_of(mp.position), 'a footballer')}; {look}; {kit}.",
    ]
    if has_photo:
        parts.append("Use the attached photo for the face likeness.")
    if wishes:
        parts.append(f"Player's wishes (in Russian), they come first, the background too: {wishes}")
    else:
        parts.append("Background: a stadium at night under floodlights.")
    return "\n".join(parts)


async def _player(db: AsyncSession, user_id: int) -> MyPlayer:
    mp = (await db.execute(select(MyPlayer).where(MyPlayer.user_id == user_id))).scalar_one_or_none()
    if mp is None:
        raise NotFoundError("Игрок ещё не создан")
    return mp


async def _paid_this_week(db: AsyncSession) -> int:
    return (await db.execute(
        select(func.count(MyPlayerPortraitOrder.id)).where(
            MyPlayerPortraitOrder.week == week_key(), MyPlayerPortraitOrder.status.in_(("paid", "done")),
        )
    )).scalar_one()


async def _open_order(db: AsyncSession, user_id: int) -> Optional[MyPlayerPortraitOrder]:
    return (await db.execute(
        select(MyPlayerPortraitOrder).where(MyPlayerPortraitOrder.user_id == user_id, MyPlayerPortraitOrder.status == OPEN)
    )).scalars().first()


async def _check_orderable(db: AsyncSession, user_id: int, config) -> None:
    if config.my_player_portrait_stars <= 0:
        raise ConflictError("Портреты сейчас не заказываются")
    if await _open_order(db, user_id) is not None:
        raise ConflictError("Твой портрет уже рисуется — дождись его")
    if await _paid_this_week(db) >= config.my_player_portrait_weekly_limit:
        raise ConflictError("Заказы на эту неделю разобраны — загляни в понедельник")


def _order_out(order: Optional[MyPlayerPortraitOrder]) -> Optional[dict]:
    if order is None:
        return None
    return {
        "id": order.id, "status": order.status, "wishes": order.wishes, "has_photo": order.photo is not None,
        "stars": order.stars, "image_path": order.image_path,
        "paid_at": order.paid_at.isoformat() if order.paid_at else None,
    }


async def view(db: AsyncSession, user: User, config) -> dict:
    mp = await _player(db, user.id)
    last = (await db.execute(
        select(MyPlayerPortraitOrder).where(MyPlayerPortraitOrder.user_id == user.id, MyPlayerPortraitOrder.status != "draft")
        .order_by(MyPlayerPortraitOrder.id.desc()).limit(1)
    )).scalars().first()
    left = max(0, config.my_player_portrait_weekly_limit - await _paid_this_week(db))
    return {
        "stars": config.my_player_portrait_stars, "slots_left": left,
        "portrait_path": mp.portrait_path, "order": _order_out(last),
    }


def clean_photo(contents: bytes, content_type: Optional[str]) -> bytes:
    """A photo the player attached: an image of a known type, at most 5 MB,
    shrunk to PHOTO_SIDE and re-encoded (drops the EXIF, location included)."""
    if content_type not in PHOTO_TYPES:
        raise ConflictError("Фото — только JPG, PNG или WebP")
    if not contents or len(contents) > PHOTO_MAX_BYTES:
        raise ConflictError("Фото должно быть не больше 5 МБ")
    out, extension = optimize_image(contents, PHOTO_TYPES[content_type], PHOTO_SIDE)
    if extension != "webp":
        raise ConflictError("Не удалось прочитать фото — попробуй другое")
    return out


async def save_draft(db: AsyncSession, user: User, wishes: str, photo: Optional[bytes], config) -> dict:
    """The wishes and the optional photo before the payment; one draft per
    player, a new one replaces it. Returns the order to pay."""
    await _player(db, user.id)
    await _check_orderable(db, user.id, config)
    wishes = " ".join((wishes or "").split())[:WISHES_MAX]
    if not wishes and photo is None:
        raise ConflictError("Опиши пожелания или приложи фото")
    order = (await db.execute(
        select(MyPlayerPortraitOrder).where(MyPlayerPortraitOrder.user_id == user.id, MyPlayerPortraitOrder.status == "draft")
        .with_for_update()
    )).scalars().first()
    if order is None:
        order = MyPlayerPortraitOrder(user_id=user.id, status="draft")
        db.add(order)
    order.wishes, order.photo = wishes, photo
    order.stars = config.my_player_portrait_stars
    order.created_at = datetime.now(timezone.utc)
    await db.flush()
    await db.commit()
    return {"order_id": order.id, "stars": order.stars}


async def stars_order(db: AsyncSession, user_id: int, order_id: Optional[int], config) -> tuple[str, str, str, int]:
    order = await db.get(MyPlayerPortraitOrder, order_id) if order_id else None
    if order is None or order.user_id != user_id or order.status != "draft":
        raise NotFoundError("Заказ не найден — заполни его заново")
    await _check_orderable(db, user_id, config)
    stars = config.my_player_portrait_stars
    return f"portrait:{order.id}", "Портрет на заказ", "Портрет твоего игрока для карточки — нарисуем по твоим пожеланиям", stars


async def validate_stars(db: AsyncSession, invoice, config) -> tuple[bool, str]:
    order = await db.get(MyPlayerPortraitOrder, int(invoice.my_player_purchase.split(":", 1)[1]))
    if order is None or order.user_id != invoice.user_id or order.status != "draft":
        return False, "Заказ не найден — заполни его заново"
    if config.my_player_portrait_stars != invoice.stars_amount:
        return False, "Цена портрета изменилась — открой заказ заново"
    try:
        await _check_orderable(db, invoice.user_id, config)
    except ConflictError as exc:
        return False, exc.message
    return True, ""


async def _admin_ids(db: AsyncSession) -> list[int]:
    telegram_ids = get_settings().admin_ids
    rows = await db.execute(select(User.id).where(or_(
        User.is_admin.is_(True), User.telegram_id.in_(telegram_ids) if telegram_ids else false(),
    )))
    return [r[0] for r in rows.all()]


async def deliver_stars(db: AsyncSession, user: User, invoice, config) -> dict:
    """Under the invoice lock (stars_payment_service): the draft joins the
    queue and every admin gets a notification. The caller commits."""
    order = (await db.execute(
        select(MyPlayerPortraitOrder).where(MyPlayerPortraitOrder.id == int(invoice.my_player_purchase.split(":", 1)[1]))
        .with_for_update()
    )).scalar_one_or_none()
    if order is None:
        raise NotFoundError("Заказ портрета не найден")
    if order.status == "draft":
        order.status = OPEN
        order.stars = invoice.stars_amount
        order.week = week_key()
        order.paid_at = datetime.now(timezone.utc)
        order.payload_token = invoice.payload_token
        mp = await _player(db, user.id)
        what = order.wishes[:200] or "без пожеланий"
        for admin_id in await _admin_ids(db):
            await notify(
                db, admin_id, NotificationType.my_player_portrait_order, "🎨 Новый заказ портрета",
                f"{user.full_display_name()} заказал портрет игрока {mp.name} за {order.stars} ⭐"
                f"{' · есть фото' if order.photo else ''}.\nПожелания: {what}",
                related_object_type="portrait_order", related_object_id=order.id,
            )
    return {"kind": "portrait", "name": "Портрет на заказ"}


# --- admin --------------------------------------------------------------------------------------

async def admin_list(db: AsyncSession, status: str) -> list[dict]:
    rows = (await db.execute(
        select(MyPlayerPortraitOrder, User, MyPlayer)
        .join(User, User.id == MyPlayerPortraitOrder.user_id)
        .join(MyPlayer, MyPlayer.user_id == MyPlayerPortraitOrder.user_id)
        .where(MyPlayerPortraitOrder.status == status)
        .order_by(MyPlayerPortraitOrder.paid_at.asc() if status == OPEN else MyPlayerPortraitOrder.id.desc())
        .limit(100)
    )).all()
    return [
        {
            **_order_out(order), "user_id": user.id, "user_name": user.full_display_name(), "username": user.username,
            "player_name": mp.name, "number": mp.number, "position": mp.position.value,
            "appearance": mp.appearance or {}, "prompt": prompt_for(mp, order.wishes, order.photo is not None),
            "closed_at": order.closed_at.isoformat() if order.closed_at else None,
        }
        for order, user, mp in rows
    ]


async def _locked_order(db: AsyncSession, order_id: int) -> MyPlayerPortraitOrder:
    order = (await db.execute(
        select(MyPlayerPortraitOrder).where(MyPlayerPortraitOrder.id == order_id)
        .with_for_update().execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if order is None:
        raise NotFoundError("Заказ не найден")
    return order


async def photo_of(db: AsyncSession, order_id: int) -> bytes:
    order = await db.get(MyPlayerPortraitOrder, order_id)
    if order is None or order.photo is None:
        raise NotFoundError("Фото нет")
    return order.photo


async def complete(db: AsyncSession, order_id: int, image_path: str) -> dict:
    """The drawn portrait: on the order and on the card; the photo is
    dropped and the player told. A done order may be redrawn (the new art
    replaces the old one). Returns the old portrait path to delete."""
    order = await _locked_order(db, order_id)
    if order.status not in (OPEN, "done"):
        raise ConflictError("Этот заказ закрыт")
    mp = (await db.execute(select(MyPlayer).where(MyPlayer.user_id == order.user_id).with_for_update())).scalar_one()
    old = mp.portrait_path
    first = order.status == OPEN
    order.status, order.image_path, order.photo = "done", image_path, None
    order.closed_at = datetime.now(timezone.utc)
    mp.portrait_path = image_path
    if first:
        await notify(
            db, order.user_id, NotificationType.my_player_portrait, "🎨 Твой портрет готов",
            f"Портрет игрока {mp.name} уже на его карточке. Загляни в «Мой игрок»!",
            related_object_type="portrait_order", related_object_id=order.id,
        )
    await db.commit()
    return {"old_path": old}


async def find_user(db: AsyncSession, who: str) -> User:
    """A player by «@username», a Telegram ID or the user id."""
    who = who.strip().lstrip("@").strip()
    if not who:
        raise NotFoundError("Укажи @username, Telegram ID или id игрока")
    if who.isdigit():
        query = select(User).where(or_(User.telegram_id == int(who), User.id == int(who)))
        users = (await db.execute(query)).scalars().all()
        # A Telegram ID wins over a user id that happens to be the same number.
        user = next((u for u in users if u.telegram_id == int(who)), users[0] if users else None)
    else:
        user = (await db.execute(
            select(User).where(func.lower(User.username) == who.lower()).limit(1)
        )).scalar_one_or_none()
    if user is None:
        raise NotFoundError(f"Игрок «{who}» не найден")
    return user


async def give_direct(db: AsyncSession, who: str, image_path: str) -> dict:
    """A portrait the admin drew outside the in-game order (agreed and paid
    in person): straight on the card, recorded as a closed order with 0 ⭐
    (no week — it never takes a slot of the weekly limit), the player told.
    Returns the old portrait path to delete."""
    user = await find_user(db, who)
    mp = (await db.execute(
        select(MyPlayer).where(MyPlayer.user_id == user.id).with_for_update()
    )).scalar_one_or_none()
    if mp is None:
        raise NotFoundError("Этот игрок ещё не создал «Мой игрок»")
    now = datetime.now(timezone.utc)
    order = MyPlayerPortraitOrder(
        user_id=user.id, status="done", wishes="Загружен админом напрямую", stars=0,
        image_path=image_path, paid_at=now, closed_at=now,
    )
    db.add(order)
    old = mp.portrait_path
    mp.portrait_path = image_path
    await db.flush()
    await notify(
        db, user.id, NotificationType.my_player_portrait, "🎨 Твой портрет готов",
        f"Портрет игрока {mp.name} уже на его карточке. Загляни в «Мой игрок»!",
        related_object_type="portrait_order", related_object_id=order.id,
    )
    await db.commit()
    return {"old_path": old, "order_id": order.id, "player_name": mp.name, "user_name": user.full_display_name()}


async def refund(db: AsyncSession, order_id: int) -> None:
    """Cancels a paid order and returns the Stars through Telegram. The
    portrait was never given, so the receipt goes to «refunded» although it
    was delivered — the one exception to stars_receipt_service's rule, made
    under the order's and the receipt's row locks."""
    from app.models.stars_payment_receipt import StarsPaymentReceipt
    from app.services.stars_receipt_service import _request_telegram_refund

    order = await _locked_order(db, order_id)
    if order.status != OPEN:
        raise ConflictError("Вернуть звёзды можно только за ещё не нарисованный портрет")
    receipt = (await db.execute(
        select(StarsPaymentReceipt).where(StarsPaymentReceipt.payload_token == order.payload_token)
        .with_for_update().execution_options(populate_existing=True)
    )).scalar_one_or_none()
    if receipt is None or receipt.status == "refunded":
        raise ConflictError("Платёж не найден или уже возвращён")
    await _request_telegram_refund(receipt.telegram_user_id, receipt.telegram_payment_charge_id)
    now = datetime.now(timezone.utc)
    receipt.status, receipt.refunded_at, receipt.next_attempt_at = "refunded", now, None
    order.status, order.photo, order.closed_at = "refunded", None, now
    await notify(
        db, order.user_id, NotificationType.my_player_portrait, "Заказ портрета отменён",
        f"Мы не смогли нарисовать портрет и вернули {order.stars} ⭐ на твой счёт в Telegram.",
        related_object_type="portrait_order", related_object_id=order.id,
    )
    await db.commit()
