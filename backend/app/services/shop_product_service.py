"""Telegram Stars products of the monetization features, all on one
StarsInvoice column (`shop_product`) so they share the standard flow:
invoice (price frozen) → pre-checkout (availability) → receipt → delivery
(stars_payment_service.deliver_payment → `deliver` here, under the
invoice's row lock) → admin Магазин → Платежи Stars.

Keys: "calendar_catchup:<YYYY-MM-DD>", "cosmetic:<id>", "club_pass",
"club_pass_renewal" (created by delivery for each auto-renewal),
"season_premium:<season_id>", "starter_offer",
"club_emblem:<club_id>:<item_id>", "club_donation:<club_id>:<coins>",
"club_stars:<club_id>", "muse_accessory:<user_muse_id>:<accessory_id>",
"free_kick_refill:<YYYY-MM-DD>", "agent_license", "streak_save:<saved days>",
"magic_run:<mode>:<YYYY-MM-DD>", "magic_retry:<run_id>", "magic_pack:1", "magic_heal:1",
"lucky_board:1", "mascot_species:<id>", "mascot_food:<id>", "mascot_outfit:<id>",
"mascot_background:<id>", "card_unbind:<user_card_id>", "pigball_match:1", "range_run:1", "zverobol_match:1", "arcade_match:1", "beach_match:1",
"pigball_arena:<code>", "pigball_kick:1", "pigball_breed:<code>" (or "pigball_breed:gang"), "pigball_skin:<code>"."""
import secrets
from datetime import date
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models.pack import StarsInvoice
from app.models.user import User
from app.schemas.monetization import ShopInvoiceStatusOut
from app.schemas.stars import StarsInvoiceCreateOut

# Telegram's only supported subscription period: 30 days.
SUBSCRIPTION_PERIOD_SECONDS = 2592000

LABELS = {
    "calendar_catchup": "Календарь: догнать день",
    "cosmetic": "Косметика",
    "club_pass": "Клубный абонемент",
    "club_pass_renewal": "Клубный абонемент: продление",
    "season_premium": "Сезонный пропуск",
    "starter_offer": "Стартовое предложение",
    "artifact": "Артефакты",
    "artifact_gift": "Артефакты в подарок",
    "gift_transfer": "Передача подарка",
    "gift_batch": "Передача подарков",
    "equipment": "Экипировка",
    "muse_accessory": "Подарки музам",
    "club_emblem": "Эмблема клуба",
    "club_donation": "Казна клуба",
    "club_stars": "Звёзды клуба",
    "kontra_chest": "Контратака: сундук комплекта",
    "card_offer": "Карты за звёзды",
    "free_kick_refill": "Штрафной: ещё серия",
    "streak_save": "Страховка серии",
    "agent_license": "Агентская лицензия",
    "card_unbind": "Отвязка карточки",
    "magic_run": "Мяч и Магия: ещё поход",
    "pigball_match": "Хрюкбол: ещё матч",
    "pigball_arena": "Хрюкбол: арена",
    "pigball_kick": "Хрюкбол: удар с ноги",
    "pigball_breed": "Хрюкбол: игрок",
    "pigball_skin": "Хрюкбол: наряд",
    "range_run": "Мимолёт: ещё заход",
    "zverobol_match": "Зверобол: ещё матч",
    "arcade_match": "Аркада 4 на 4: ещё матч",
    "beach_match": "Пляжный футбол: ещё матч",
    "magic_retry": "Мяч и Магия: второй шанс",
    "magic_pack": "Мяч и Магия: магический пак",
    "magic_heal": "Мяч и Магия: лечение раненых",
    "lucky_board": "Табло удачи",
    "mascot_species": "Талисманы",
    "mascot_food": "Талисманы: угощения",
    "mascot_outfit": "Талисманы: наряды",
    "mascot_background": "Талисманы: фоны",
}


def _split(product: str) -> tuple[str, str]:
    kind, _, arg = product.partition(":")
    return kind, arg


def label(product: str) -> str:
    return LABELS.get(_split(product)[0], "Другое")


async def create_invoice(
    db: AsyncSession, user: User, product: str, stars: int, title: str, description: str,
) -> StarsInvoiceCreateOut:
    """`description` is what Telegram shows on the payment sheet — callers
    list exactly what the purchase contains (legal: shown before paying)."""
    from app.services.stars_payment_service import _request_telegram_invoice_link

    token = secrets.token_urlsafe(16)
    db.add(StarsInvoice(user_id=user.id, payload_token=token, stars_amount=stars, shop_product=product))
    await db.flush()
    if product == "club_pass":
        link = await _request_telegram_invoice_link(
            token, title, description, stars, subscription_period=SUBSCRIPTION_PERIOD_SECONDS,
        )
    else:
        link = await _request_telegram_invoice_link(token, title, description, stars)
    await db.commit()
    return StarsInvoiceCreateOut(invoice_link=link, payload_token=token, stars_amount=stars)


async def get_status(db: AsyncSession, user: User, payload_token: str) -> ShopInvoiceStatusOut:
    invoice = (await db.execute(
        select(StarsInvoice).where(StarsInvoice.payload_token == payload_token)
    )).scalar_one_or_none()
    if invoice is None or invoice.user_id != user.id or not invoice.shop_product:
        raise NotFoundError("Invoice not found")
    return ShopInvoiceStatusOut(
        status="completed" if invoice.completed_at is not None else "pending", product=invoice.shop_product,
    )


async def validate(db: AsyncSession, invoice: StarsInvoice) -> tuple[bool, str]:
    from app.services import (
        club_pass_service,
        cosmetic_service,
        daily_reward_service,
        season_pass_service,
        starter_offer_service,
    )

    kind, arg = _split(invoice.shop_product)
    if kind == "calendar_catchup":
        return await daily_reward_service.validate_stars(db, invoice.user_id, date.fromisoformat(arg), invoice.stars_amount)
    if kind == "cosmetic":
        return await cosmetic_service.validate_stars(db, invoice.user_id, int(arg), invoice.stars_amount)
    if kind == "club_pass":
        return await club_pass_service.validate_stars(db, invoice.user_id, invoice.stars_amount)
    if kind == "season_premium":
        return await season_pass_service.validate_stars(db, invoice.user_id, int(arg), invoice.stars_amount)
    if kind == "starter_offer":
        return await starter_offer_service.validate_stars(db, invoice.user_id, invoice.stars_amount)
    if kind == "artifact":
        from app.services import artifact_service

        return await artifact_service.validate_stars(db, invoice.user_id, int(arg), invoice.stars_amount)
    if kind == "artifact_gift":
        from app.services import artifact_service

        return await artifact_service.validate_stars_gift(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "gift_transfer":
        from app.services import gift_service

        return await gift_service.validate_transfer_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "gift_batch":
        from app.services import gift_service

        return await gift_service.validate_batch_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "equipment":
        from app.services import equipment_service

        return await equipment_service.validate_stars(db, invoice.user_id, int(arg), invoice.stars_amount)
    if kind == "muse_accessory":
        from app.services import muse_service

        return await muse_service.validate_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "club_emblem":
        from app.services import club_emblem_service

        return await club_emblem_service.validate_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "club_donation":
        from app.services import club_treasury_service

        return await club_treasury_service.validate_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "club_stars":
        from app.services import club_treasury_service

        return await club_treasury_service.validate_club_stars(db, invoice.user_id, arg)
    if kind == "kontra_chest":
        from app.services import kontra_service

        return await kontra_service.validate_stars(db, invoice.user_id, invoice.stars_amount)
    if kind == "card_offer":
        from app.services import card_offer_service

        return await card_offer_service.validate_stars(db, invoice, int(arg))
    if kind == "free_kick_refill":
        from app.services import free_kick_service

        return await free_kick_service.validate_refill_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "streak_save":
        from app.services import loyalty_service

        return await loyalty_service.validate_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "card_unbind":
        from app.services import card_unbind_service

        return await card_unbind_service.validate_stars(db, invoice, arg)
    if kind == "agent_license":
        from app.services import agent_license_service

        return await agent_license_service.validate_stars(db, invoice.user_id, invoice.stars_amount)
    if kind == "magic_run":
        from app.services import magic_service

        return await magic_service.validate_extra_run_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "pigball_match":
        from app.services import fergie_service

        return await fergie_service.validate_extra_stars(db, invoice.stars_amount)
    if kind == "pigball_arena":
        from app.services import fergie_service

        return await fergie_service.validate_arena_stars(db, arg, invoice.stars_amount)
    if kind == "pigball_kick":
        from app.services import fergie_service

        return await fergie_service.validate_kick_stars(db, invoice.stars_amount)
    if kind == "pigball_breed":
        from app.services import fergie_service

        return await fergie_service.validate_breed_stars(db, arg, invoice.stars_amount, invoice.user_id)
    if kind == "pigball_skin":
        from app.services import fergie_service

        return await fergie_service.validate_skin_stars(db, arg, invoice.stars_amount)
    if kind == "range_run":
        from app.services import target_range_service

        return await target_range_service.validate_extra_stars(db, invoice.stars_amount)
    if kind == "zverobol_match":
        from app.services import zverobol_service

        return await zverobol_service.validate_extra_stars(db, invoice.stars_amount)
    if kind == "arcade_match":
        from app.services import arcade_service

        return await arcade_service.validate_extra_stars(db, invoice.stars_amount)
    if kind == "beach_match":
        from app.services import beach_service

        return await beach_service.validate_extra_stars(db, invoice.stars_amount)
    if kind == "magic_retry":
        from app.services import magic_service

        return await magic_service.validate_retry_stars(db, invoice.user_id, arg, invoice.stars_amount)
    if kind == "magic_pack":
        from app.services import magic_service

        return await magic_service.validate_creature_pack_stars(db, invoice.stars_amount)
    if kind == "magic_heal":
        from app.services import magic_service

        return await magic_service.validate_heal_stars(db, invoice.user_id, invoice.stars_amount)
    if kind == "lucky_board":
        from app.services import lucky_board_service

        return await lucky_board_service.validate_stars(db, invoice)
    if kind in ("mascot_species", "mascot_food", "mascot_outfit", "mascot_background"):
        from app.services import mascot_service

        return await mascot_service.validate_stars(db, invoice)
    return False, "Unknown order"


async def deliver(
    db: AsyncSession, user: User, invoice: StarsInvoice, charge_id: str,
    subscription_expiration: Optional[int] = None,
) -> dict:
    """Called by deliver_payment under the invoice row lock; the payment is
    already taken, so delivery never refuses on soft limits. The caller
    commits."""
    from app.services import (
        club_pass_service,
        cosmetic_service,
        daily_reward_service,
        season_pass_service,
        starter_offer_service,
    )

    kind, arg = _split(invoice.shop_product)
    if kind == "calendar_catchup":
        return await daily_reward_service.deliver_stars(db, user, date.fromisoformat(arg))
    if kind == "cosmetic":
        return await cosmetic_service.deliver_stars(db, user, int(arg))
    if kind in ("club_pass", "club_pass_renewal"):
        return await club_pass_service.deliver_payment(
            db, user, charge_id, subscription_expiration, is_renewal=kind == "club_pass_renewal",
        )
    if kind == "season_premium":
        return await season_pass_service.deliver_stars(db, user, int(arg))
    if kind == "starter_offer":
        return await starter_offer_service.deliver_stars(db, user, invoice)
    if kind == "artifact":
        from app.services import artifact_service

        return await artifact_service.deliver_stars(db, user, int(arg))
    if kind == "artifact_gift":
        from app.services import artifact_service

        return await artifact_service.deliver_stars_gift(db, user, arg)
    if kind == "gift_transfer":
        from app.services import gift_service

        return await gift_service.deliver_transfer_stars(db, user, arg)
    if kind == "gift_batch":
        from app.services import gift_service

        return await gift_service.deliver_batch_stars(db, user, arg)
    if kind == "equipment":
        from app.services import equipment_service

        return await equipment_service.deliver_stars(db, user, int(arg))
    if kind == "muse_accessory":
        from app.services import muse_service

        return await muse_service.deliver_stars(db, user, arg)
    if kind == "club_emblem":
        from app.services import club_emblem_service

        return await club_emblem_service.deliver_stars(db, user, arg)
    if kind == "club_donation":
        from app.services import club_treasury_service

        return await club_treasury_service.deliver_stars(db, user, invoice)
    if kind == "club_stars":
        from app.services import club_treasury_service

        return await club_treasury_service.deliver_club_stars(db, user, invoice)
    if kind == "kontra_chest":
        from app.services import kontra_service

        return await kontra_service.deliver_stars(db, user, invoice)
    if kind == "card_offer":
        from app.services import card_offer_service

        return await card_offer_service.deliver_stars(db, user, invoice)
    if kind == "free_kick_refill":
        from app.services import free_kick_service

        return await free_kick_service.deliver_refill_stars(db, user)
    if kind == "streak_save":
        from app.services import loyalty_service

        return await loyalty_service.deliver_stars(db, user)
    if kind == "card_unbind":
        from app.services import card_unbind_service

        return await card_unbind_service.deliver_stars(db, user, arg)
    if kind == "agent_license":
        from app.services import agent_license_service

        return await agent_license_service.deliver_stars(db, user, invoice)
    if kind == "magic_run":
        from app.services import magic_service

        return await magic_service.deliver_extra_run_stars(db, user, arg)
    if kind == "pigball_match":
        from app.services import fergie_service

        return await fergie_service.deliver_extra_stars(db, user)
    if kind == "pigball_arena":
        from app.services import fergie_service

        return await fergie_service.deliver_arena_stars(db, user, arg)
    if kind == "pigball_kick":
        from app.services import fergie_service

        return await fergie_service.deliver_kick_stars(db, user)
    if kind == "pigball_breed":
        from app.services import fergie_service

        return await fergie_service.deliver_breed_stars(db, user, arg)
    if kind == "pigball_skin":
        from app.services import fergie_service

        return await fergie_service.deliver_skin_stars(db, user, arg)
    if kind == "range_run":
        from app.services import target_range_service

        return await target_range_service.deliver_extra_stars(db, user)
    if kind == "zverobol_match":
        from app.services import zverobol_service

        return await zverobol_service.deliver_extra_stars(db, user)
    if kind == "arcade_match":
        from app.services import arcade_service

        return await arcade_service.deliver_extra_stars(db, user)
    if kind == "beach_match":
        from app.services import beach_service

        return await beach_service.deliver_extra_stars(db, user)
    if kind == "magic_retry":
        from app.services import magic_service

        return await magic_service.deliver_retry_stars(db, user)
    if kind == "magic_pack":
        from app.services import magic_service

        return await magic_service.deliver_creature_pack_stars(db, user)
    if kind == "magic_heal":
        from app.services import magic_service

        return await magic_service.deliver_heal_stars(db, user)
    if kind == "lucky_board":
        from app.services import lucky_board_service

        return await lucky_board_service.deliver_stars(db, user)
    if kind in ("mascot_species", "mascot_food", "mascot_outfit", "mascot_background"):
        from app.services import mascot_service

        return await mascot_service.deliver_stars(db, user, invoice)
    raise NotFoundError("Unknown product")
