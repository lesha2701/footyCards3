from typing import Literal

from typing import Optional

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.my_player import (
    MyPlayerCosmeticBuyIn,
    MyPlayerCosmeticEquipIn,
    MyPlayerCreateIn,
    MyPlayerDuelIn,
    MyPlayerDuelPlayOut,
    MyPlayerDuelsOut,
    MyPlayerLeaderboardOut,
    MyPlayerPublicOut,
    MyPlayerRoleIn,
    MyPlayerSkillIn,
    MyPlayerSponsorClaimIn,
    MyPlayerSponsorSignIn,
    MyPlayerStarsInvoiceIn,
    MyPlayerStaffHireIn,
    MyPlayerStarsInvoiceOut,
    MyPlayerTrainIn,
    MyPlayerTrainingFinishIn,
    MyPlayerTrainingStartIn,
    MyPlayerTrainingStartOut,
    MyPlayerTrainingViewIn,
    MyPlayerUpdateIn,
    MyPlayerViewOut,
)
from app.schemas.stars import StarsInvoiceStatusOut
from app.core.exceptions import ConflictError
from app.services import my_player_extras, my_player_portrait, my_player_service, my_player_staff, stars_payment_service
from app.services.game_config_service import get_config

router = APIRouter(prefix="/my-player", tags=["my-player"])


@router.get("", response_model=MyPlayerViewOut)
async def get_my_player(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await my_player_service.get_view(db, user)


@router.post("", response_model=MyPlayerViewOut)
async def create_my_player(payload: MyPlayerCreateIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_create:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.create(
        db, user, payload.name, payload.number, payload.position, payload.appearance, payload.country,
    )


@router.patch("", response_model=MyPlayerViewOut)
async def update_my_player(payload: MyPlayerUpdateIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_update:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.update(
        db, user, payload.name, payload.number, payload.position, payload.appearance,
        payload.country, country_set="country" in payload.model_fields_set,
    )


@router.post("/train", response_model=MyPlayerViewOut)
async def train_my_player(payload: MyPlayerTrainIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_train:{user.id}", max_calls=60, window_seconds=60)
    return await my_player_service.train(db, user, payload.attr, payload.points)


@router.get("/users/{user_id}", response_model=MyPlayerPublicOut)
async def get_public_my_player(user_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)):
    return await my_player_service.public_view(db, user_id)


@router.put("/skill", response_model=MyPlayerViewOut)
async def set_my_player_skill(payload: MyPlayerSkillIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_skill:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.set_skill(db, user, payload.code)


@router.put("/training/view", response_model=MyPlayerViewOut)
async def set_training_view(
    payload: MyPlayerTrainingViewIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """Settings: trainings in 3D (default) or 2D (less XP)."""
    await check_rate_limit(f"my_player_settings:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.set_training_view(db, user, payload.view)


@router.post("/training/start", response_model=MyPlayerTrainingStartOut)
async def start_training(
    payload: Optional[MyPlayerTrainingStartIn] = None,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"my_player_training:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.training_start(
        db, user, intensity=(payload.intensity if payload else "normal"), view=(payload.view if payload else None),
    )


# --- «Личный штаб» ---------------------------------------------------------------------------

@router.get("/staff/{post}/candidates")
async def staff_candidates(post: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return {"candidates": await my_player_staff.candidates(db, user, post)}


@router.post("/staff/{post}/hire", response_model=MyPlayerViewOut)
async def staff_hire(
    post: str, payload: MyPlayerStaffHireIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"my_player_staff:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_staff.hire(db, user, post, payload.resident_id)


@router.post("/staff/{post}/fire", response_model=MyPlayerViewOut)
async def staff_fire(post: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_staff:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_staff.fire(db, user, post)


@router.post("/staff/pay", response_model=MyPlayerViewOut)
async def staff_pay(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_staff:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_staff.pay_week(db, user)


@router.post("/staff/massage", response_model=MyPlayerViewOut)
async def staff_massage(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_staff:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_staff.massage(db, user)


@router.post("/training/finish", response_model=MyPlayerViewOut)
async def finish_training(
    payload: MyPlayerTrainingFinishIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"my_player_training:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.training_finish(db, user, payload.hits, view=payload.view, gates_missed=payload.gates_missed)


@router.post("/cosmetics/buy", response_model=MyPlayerViewOut)
async def buy_cosmetic(payload: MyPlayerCosmeticBuyIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_cosmetic:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.buy_cosmetic(db, user, payload.code)


@router.put("/cosmetics/equip", response_model=MyPlayerViewOut)
async def equip_cosmetic(payload: MyPlayerCosmeticEquipIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_cosmetic:{user.id}", max_calls=30, window_seconds=60)
    return await my_player_service.equip_cosmetic(db, user, payload.kind, payload.code)


@router.get("/leaderboard", response_model=MyPlayerLeaderboardOut)
async def get_leaderboard(
    scope: Literal["all", "friends"] = Query("all"),
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await my_player_service.leaderboard(db, user, scope)


@router.post("/skill/upgrade", response_model=MyPlayerViewOut)
async def upgrade_my_player_skill(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_skill:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.upgrade_skill(db, user)


@router.post("/extra-training/buy", response_model=MyPlayerViewOut)
async def buy_extra_training(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_extra:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.buy_extra_training(db, user)


@router.post("/stars-invoice", response_model=MyPlayerStarsInvoiceOut)
async def create_stars_invoice(
    payload: MyPlayerStarsInvoiceIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"my_player_stars:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.create_stars_invoice(
        db, user, payload.purchase, payload.item_id, code=payload.code, position=payload.position,
    )


@router.get("/stars-invoices/{payload_token}", response_model=StarsInvoiceStatusOut)
async def get_stars_invoice_status(payload_token: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await stars_payment_service.get_invoice_status(db, user, payload_token)


@router.post("/level-seen", response_model=MyPlayerViewOut)
async def ack_level_up(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The level-up screen was shown for the current level."""
    await check_rate_limit(f"my_player_level_seen:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_service.ack_level_up(db, user)


@router.post("/role", response_model=MyPlayerViewOut)
async def change_role(payload: MyPlayerRoleIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Смена амплуа» for coins (Stars: /stars-invoice with purchase=role)."""
    await check_rate_limit(f"my_player_role:{user.id}", max_calls=5, window_seconds=60)
    return await my_player_service.change_role(db, user, payload.position)


@router.get("/duels", response_model=MyPlayerDuelsOut)
async def get_duels(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await my_player_service.duels_view(db, user)


@router.post("/duels", response_model=MyPlayerDuelPlayOut)
async def play_duel(payload: MyPlayerDuelIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_duel:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_service.play_duel(db, user, payload.opponent_user_id)


# --- «Спонсор», gifts, «Зал славы» (my_player_extras) ------------------------------------

@router.get("/sponsor")
async def sponsor_view(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """This week's sponsor offers or contract (premium: /stars-invoice purchase=sponsor)."""
    return await my_player_extras.sponsor_view(db, user)


@router.post("/sponsor")
async def sponsor_sign(payload: MyPlayerSponsorSignIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_sponsor:{user.id}", max_calls=10, window_seconds=60)
    return await my_player_extras.sign_sponsor(db, user, payload.brand)


@router.post("/sponsor/claim")
async def sponsor_claim(payload: MyPlayerSponsorClaimIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"my_player_sponsor:{user.id}", max_calls=20, window_seconds=60)
    return await my_player_extras.claim_sponsor(db, user, payload.goal)


@router.get("/gifts")
async def gifts_view(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Friends to give to, gifts received and the «Меценат» level."""
    return await my_player_extras.gifts_view(db, user)


@router.get("/gifts/{friend_id}")
async def gift_options(friend_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """What can be given to this friend (paid with /stars-invoice purchase=gift)."""
    return await my_player_extras.gift_options(db, user, friend_id)


@router.get("/hall-of-fame")
async def hall_of_fame(
    metric: str = Query(default="goals", max_length=16), db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await my_player_extras.hall_of_fame(db, user, metric)


@router.get("/portrait")
async def portrait_view(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Портрет на заказ»: the price, orders left this week, the last order."""
    return await my_player_portrait.view(db, user, await get_config(db))


@router.post("/portrait")
async def portrait_draft(
    wishes: str = Form(default="", max_length=2000),
    own_photo: bool = Form(default=False),
    photo: Optional[UploadFile] = File(default=None),
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """The wishes and an optional photo of the player himself, before the
    Stars payment (/stars-invoice purchase=portrait, item_id = order_id)."""
    await check_rate_limit(f"my_player_portrait:{user.id}", max_calls=6, window_seconds=60)
    picture = None
    if photo is not None and photo.filename:
        if not own_photo:
            raise ConflictError("Подтверди, что на фото ты сам")
        picture = my_player_portrait.clean_photo(await photo.read(my_player_portrait.PHOTO_MAX_BYTES + 1), photo.content_type)
    return await my_player_portrait.save_draft(db, user, wishes, picture, await get_config(db))
