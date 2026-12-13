from fastapi import APIRouter, Depends, WebSocket
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.game import (
    Penalty3DResultOut,
    Penalty3DSaveRequest,
    Penalty3DStartOut,
    FreeKick3DRefillOut,
    FreeKick3DShotOut,
    FreeKick3DShotRequest,
    FreeKick3DStartOut,
    FreeKickChallengeOut,
    FreeKickChallengeShotOut,
    FreeKickChallengeStartOut,
    FreeKickClaimOut,
    FreeKickKickOut,
    FreeKickKickRequest,
    FreeKickStartOut,
    FreeKickStartRequest,
    GameLimitsOut,
    HangmanClaimOut,
    HangmanGuessOut,
    HangmanGuessRequest,
    HangmanStartOut,
    MemoryClaimOut,
    MemoryLeaderboardEntry,
    MemoryStartOut,
    MemorySubmitOut,
    MemorySubmitRequest,
    OneOnOneAttackRequest,
    OneOnOneClaimOut,
    OneOnOneResultOut,
    OneOnOneStartOut,
    OtvetkaClaimOut,
    OtvetkaEpisodeRequest,
    OtvetkaResultOut,
    OtvetkaStartRequest,
    OtvetkaStartOut,
    FergieFinishIn,
    FergieFinishOut,
    FergieStartIn,
    FergieStartOut,
    FergieTaskClaimOut,
    FergieStatusOut,
    PigballLeagueClaimOut,
    PigballLeagueOut,
    ZverobolFinishOut,
    ArcadeFinishOut,
    ZverobolStartOut,
    ArcadeStartOut,
    ZverobolStatusOut,
    ArcadeStatusOut,
    BeachCupFinishIn,
    BeachCupMatchOut,
    BeachCupOut,
    BeachCupStartIn,
    BeachFinishOut,
    BeachStartOut,
    BeachStatusOut,
    ZamesFinishIn,
    ZamesFinishOut,
    ZamesInfoOut,
    ZamesStartIn,
    ZamesStartOut,
    PairsClaimOut,
    PairsFlipOut,
    PairsFlipRequest,
    PairsStartOut,
    PenaltyClaimOut,
    PenaltyForfeitOut,
    PenaltyKickOut,
    PenaltyKickRequest,
    PenaltyStartOut,
    PenaltyStartRequest,
    PenaltyStatsOut,
    SaboteurClaimOut,
    SaboteurRevealOut,
    SaboteurRevealRequest,
    SaboteurStartOut,
    SaboteurStartRequest,
)
from app.schemas.fut_draft import (
    FutDraftCardArenaActionRequest,
    FutDraftClaimOut,
    FutDraftCoinFlipRequest,
    FutDraftConfigOut,
    FutDraftFormationRequest,
    FutDraftLeaderboardEntry,
    FutDraftOpenSlotRequest,
    FutDraftPenaltyKickRequest,
    FutDraftPickRequest,
    FutDraftRoundOut,
    FutDraftStartOut,
    FutDraftStateOut,
    FutDraftSwapSlotsRequest,
    FutDraftTacticoChoiceRequest,
)
from app.schemas.stars import StarsInvoiceCreateOut
from app.services import (
    free_kick_challenge_service,
    free_kick_service,
    fut_draft_service,
    game_limits_service,
    hangman_service,
    memory_game_service,
    one_on_one_service,
    fergie_service,
    zverobol_service,
    arcade_service,
    beach_cup_service,
    beach_service,
    zames_service,
    target_range_service,
    otvetka_service,
    pairs_service,
    penalty_service,
    saboteur_service,
    shop_product_service,
)
from app.services.game_config_service import get_config

router = APIRouter(prefix="/games", tags=["games"])


@router.get("/limits", response_model=GameLimitsOut)
async def get_game_limits(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    config = await get_config(db)
    return game_limits_service.get_remaining_plays(user, config)


@router.post("/memory/start", response_model=MemoryStartOut)
async def memory_start(
    muse_date: bool = False, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"memory_start:{user.id}", max_calls=20, window_seconds=60)
    return await memory_game_service.start_session(db, user, muse_date)


@router.post("/memory/{session_id}/submit", response_model=MemorySubmitOut)
async def memory_submit(
    session_id: int,
    payload: MemorySubmitRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await memory_game_service.submit_round(db, user, session_id, payload.answer)


@router.post("/memory/{session_id}/end", response_model=MemorySubmitOut)
async def memory_end(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await memory_game_service.end_session(db, user, session_id)


@router.post("/memory/{session_id}/claim", response_model=MemoryClaimOut)
async def memory_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await memory_game_service.claim_reward(db, user, session_id)


@router.get("/memory/leaderboard", response_model=list[MemoryLeaderboardEntry])
async def memory_leaderboard(db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)):
    return await memory_game_service.leaderboard(db)


# --- Saboteur ---

@router.post("/saboteur/start", response_model=SaboteurStartOut)
async def saboteur_start(payload: SaboteurStartRequest = SaboteurStartRequest(), db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"saboteur_start:{user.id}", max_calls=20, window_seconds=60)
    return await saboteur_service.start_session(db, user, payload.steward_count)


@router.post("/saboteur/{session_id}/reveal", response_model=SaboteurRevealOut)
async def saboteur_reveal(session_id: int, payload: SaboteurRevealRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await saboteur_service.reveal_cell(db, user, session_id, payload.cell_index)


@router.post("/saboteur/{session_id}/end", response_model=SaboteurRevealOut)
async def saboteur_end(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await saboteur_service.end_session(db, user, session_id)


@router.post("/saboteur/{session_id}/claim", response_model=SaboteurClaimOut)
async def saboteur_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await saboteur_service.claim_reward(db, user, session_id)


# --- Penalty ---

@router.get("/penalty/stats", response_model=PenaltyStatsOut)
async def penalty_stats(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await penalty_service.get_stats(db, user)


@router.post("/penalty/start", response_model=PenaltyStartOut)
async def penalty_start(payload: PenaltyStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"penalty_start:{user.id}", max_calls=20, window_seconds=60)
    return await penalty_service.start_session(db, user, payload.user_card_id, prospect=payload.prospect)


@router.post("/penalty/{session_id}/kick", response_model=PenaltyKickOut)
async def penalty_kick(session_id: int, payload: PenaltyKickRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await penalty_service.resolve_kick(db, user, session_id, payload.direction)


# The 3D bot shootout (the menu's «Пенальти»); claimed and forfeited with the
# classic /penalty/{session_id}/claim and /forfeit.

@router.post("/penalty-3d/start", response_model=Penalty3DStartOut)
async def penalty_3d_start(payload: PenaltyStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"penalty_start:{user.id}", max_calls=20, window_seconds=60)
    return await penalty_service.start_3d(db, user, payload.user_card_id, prospect=payload.prospect)


@router.post("/penalty-3d/{session_id}/shot", response_model=Penalty3DResultOut)
async def penalty_3d_shot(session_id: int, payload: FreeKick3DShotRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"penalty_3d_kick:{user.id}", max_calls=40, window_seconds=60)
    return await penalty_service.shoot_3d(db, user, session_id, payload)


@router.post("/penalty-3d/{session_id}/save", response_model=Penalty3DResultOut)
async def penalty_3d_save(session_id: int, payload: Penalty3DSaveRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"penalty_3d_kick:{user.id}", max_calls=40, window_seconds=60)
    return await penalty_service.save_3d(db, user, session_id, payload.dive)


@router.post("/penalty/{session_id}/claim", response_model=PenaltyClaimOut)
async def penalty_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await penalty_service.claim_reward(db, user, session_id)


@router.post("/penalty/{session_id}/forfeit", response_model=PenaltyForfeitOut)
async def penalty_forfeit(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await penalty_service.forfeit_session(db, user, session_id)


# --- Free Kick ---

@router.post("/free-kick/start", response_model=FreeKickStartOut)
async def free_kick_start(payload: FreeKickStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_start:{user.id}", max_calls=20, window_seconds=60)
    return await free_kick_service.start_session(db, user, payload.user_card_id, prospect=payload.prospect)


@router.post("/free-kick/{session_id}/kick", response_model=FreeKickKickOut)
async def free_kick_kick(session_id: int, payload: FreeKickKickRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await free_kick_service.resolve_kick(db, user, session_id, payload.elapsed_ms)


@router.post("/free-kick/{session_id}/claim", response_model=FreeKickClaimOut)
async def free_kick_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await free_kick_service.claim_reward(db, user, session_id)


# The 3D free kick (the mode in the menu); its series is claimed with the
# same /free-kick/{session_id}/claim as the classic one.

@router.post("/free-kick-3d/start", response_model=FreeKick3DStartOut)
async def free_kick_3d_start(payload: FreeKickStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_start:{user.id}", max_calls=20, window_seconds=60)
    return await free_kick_service.start_3d(db, user, payload.user_card_id, prospect=payload.prospect)


@router.post("/free-kick-3d/{session_id}/shot", response_model=FreeKick3DShotOut)
async def free_kick_3d_shot(session_id: int, payload: FreeKick3DShotRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_3d_shot:{user.id}", max_calls=30, window_seconds=60)
    return await free_kick_service.shoot_3d(db, user, session_id, payload)


# «Испытание дня»: one attempt a day, the same positions for everyone.

@router.get("/free-kick-3d/challenge", response_model=FreeKickChallengeOut)
async def free_kick_challenge(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await free_kick_challenge_service.overview(db, user)


@router.post("/free-kick-3d/challenge/start", response_model=FreeKickChallengeStartOut)
async def free_kick_challenge_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_start:{user.id}", max_calls=20, window_seconds=60)
    return await free_kick_challenge_service.start(db, user)


@router.post("/free-kick-3d/challenge/{session_id}/shot", response_model=FreeKickChallengeShotOut)
async def free_kick_challenge_shot(
    session_id: int, payload: FreeKick3DShotRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"free_kick_3d_shot:{user.id}", max_calls=30, window_seconds=60)
    return await free_kick_challenge_service.shoot(db, user, session_id, payload)


@router.get("/free-kick-3d/refill", response_model=FreeKick3DRefillOut)
async def free_kick_3d_refill_status(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await free_kick_service.refill_status(db, user)


@router.post("/free-kick-3d/refill", response_model=FreeKick3DRefillOut)
async def free_kick_3d_refill_coins(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_refill:{user.id}", max_calls=10, window_seconds=60)
    return await free_kick_service.refill_with_coins(db, user)


@router.post("/free-kick-3d/refill/stars-invoice", response_model=StarsInvoiceCreateOut)
async def free_kick_3d_refill_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"free_kick_refill:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await free_kick_service.refill_stars_order(db, user))


# --- Football Hangman ---

@router.post("/hangman/start", response_model=HangmanStartOut)
async def hangman_start(
    muse_date: bool = False, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"hangman_start:{user.id}", max_calls=20, window_seconds=60)
    return await hangman_service.start_session(db, user, muse_date)


@router.post("/hangman/{session_id}/guess", response_model=HangmanGuessOut)
async def hangman_guess(session_id: int, payload: HangmanGuessRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await hangman_service.guess_letter(db, user, session_id, payload.letter)


@router.post("/hangman/{session_id}/claim", response_model=HangmanClaimOut)
async def hangman_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await hangman_service.claim_reward(db, user, session_id)


# --- «Атака 1 на 1» ---

@router.post("/one-on-one/start", response_model=OneOnOneStartOut)
async def one_on_one_start(payload: FreeKickStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"one_on_one_start:{user.id}", max_calls=20, window_seconds=60)
    return await one_on_one_service.start(db, user, payload.user_card_id, prospect=payload.prospect)


@router.post("/one-on-one/{session_id}/attack", response_model=OneOnOneResultOut)
async def one_on_one_attack(
    session_id: int, payload: OneOnOneAttackRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"one_on_one_attack:{user.id}", max_calls=30, window_seconds=60)
    return await one_on_one_service.play_attack(db, user, session_id, payload)


@router.post("/one-on-one/{session_id}/claim", response_model=OneOnOneClaimOut)
async def one_on_one_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await one_on_one_service.claim_reward(db, user, session_id)


# --- «Ответка» ---

@router.post("/otvetka/start", response_model=OtvetkaStartOut)
async def otvetka_start(payload: OtvetkaStartRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"otvetka_start:{user.id}", max_calls=20, window_seconds=60)
    return await otvetka_service.start(db, user, payload.user_card_id, prospect=payload.prospect or payload.duel_id is not None,
                                       duel_id=payload.duel_id)


@router.post("/otvetka/{session_id}/episode", response_model=OtvetkaResultOut)
async def otvetka_episode(
    session_id: int, payload: OtvetkaEpisodeRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"otvetka_episode:{user.id}", max_calls=30, window_seconds=60)
    return await otvetka_service.play_episode(db, user, session_id, payload)


@router.post("/otvetka/{session_id}/claim", response_model=OtvetkaClaimOut)
async def otvetka_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await otvetka_service.claim_reward(db, user, session_id)


# --- «Зверобол» ---

@router.get("/zverobol/status", response_model=ZverobolStatusOut)
async def zverobol_status(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await zverobol_service.status(db, user)


@router.post("/zverobol/stars-invoice", response_model=StarsInvoiceCreateOut)
async def zverobol_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"zverobol_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await zverobol_service.extra_stars_order(db, user))


@router.post("/zverobol/start", response_model=ZverobolStartOut)
async def zverobol_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"zverobol_start:{user.id}", max_calls=20, window_seconds=60)
    return await zverobol_service.start(db, user)


@router.post("/zverobol/{session_id}/finish", response_model=ZverobolFinishOut)
async def zverobol_finish(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"zverobol_finish:{user.id}", max_calls=20, window_seconds=60)
    return await zverobol_service.finish(db, user, session_id)


@router.get("/arcade/status", response_model=ArcadeStatusOut)
async def arcade_status(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await arcade_service.status(db, user)


@router.post("/arcade/stars-invoice", response_model=StarsInvoiceCreateOut)
async def arcade_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"arcade_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await arcade_service.extra_stars_order(db, user))


@router.post("/arcade/start", response_model=ArcadeStartOut)
async def arcade_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"arcade_start:{user.id}", max_calls=20, window_seconds=60)
    return await arcade_service.start(db, user)


@router.post("/arcade/{session_id}/finish", response_model=ArcadeFinishOut)
async def arcade_finish(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"arcade_finish:{user.id}", max_calls=20, window_seconds=60)
    return await arcade_service.finish(db, user, session_id)


@router.get("/beach/status", response_model=BeachStatusOut)
async def beach_status(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await beach_service.status(db, user)


@router.post("/beach/stars-invoice", response_model=StarsInvoiceCreateOut)
async def beach_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await beach_service.extra_stars_order(db, user))


@router.post("/beach/start", response_model=BeachStartOut)
async def beach_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_start:{user.id}", max_calls=20, window_seconds=60)
    return await beach_service.start(db, user)


@router.post("/beach/{session_id}/finish", response_model=BeachFinishOut)
async def beach_finish(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_finish:{user.id}", max_calls=20, window_seconds=60)
    return await beach_service.finish(db, user, session_id)


@router.get("/beach-cup", response_model=BeachCupOut)
async def beach_cup(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await beach_cup_service.view(db, user)


@router.post("/beach-cup/start", response_model=BeachCupOut)
async def beach_cup_start(payload: BeachCupStartIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_cup:{user.id}", max_calls=20, window_seconds=60)
    return await beach_cup_service.start(db, user, payload.team)


@router.post("/beach-cup/match", response_model=BeachCupMatchOut)
async def beach_cup_match(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_cup:{user.id}", max_calls=20, window_seconds=60)
    return await beach_cup_service.open_match(db, user)


@router.post("/beach-cup/match/finish", response_model=BeachCupOut)
async def beach_cup_finish(payload: BeachCupFinishIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"beach_cup:{user.id}", max_calls=20, window_seconds=60)
    return await beach_cup_service.finish_match(db, user, payload.goals_for, payload.goals_against, payload.how, payload.won)


# --- «Ферги Тайм» ---

@router.get("/fergie-time/status", response_model=FergieStatusOut)
async def fergie_status(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await fergie_service.status(db, user)


@router.get("/fergie-time/league", response_model=PigballLeagueOut)
async def fergie_league(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    from app.services import pigball_league_service
    return await pigball_league_service.view(db, user)


@router.post("/fergie-time/league/claim", response_model=PigballLeagueClaimOut)
async def fergie_league_claim(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"pigball_league:{user.id}", max_calls=10, window_seconds=60)
    from app.services import pigball_league_service
    return await pigball_league_service.claim(db, user)


@router.post("/fergie-time/stars-invoice", response_model=StarsInvoiceCreateOut)
async def fergie_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await fergie_service.extra_stars_order(db, user))


@router.post("/fergie-time/arena-invoice/{arena}", response_model=StarsInvoiceCreateOut)
async def fergie_arena_stars(arena: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await fergie_service.arena_order(db, user, arena))


@router.post("/fergie-time/breed-invoice/{breed}", response_model=StarsInvoiceCreateOut)
async def fergie_breed_stars(breed: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await fergie_service.breed_order(db, user, breed))


@router.post("/fergie-time/duel")
async def fergie_duel_create(user: User = Depends(get_current_user)):
    """«Хрюкбол» с другом: a room (a code to share) and the host's ticket for the relay."""
    await check_rate_limit(f"fergie_duel:{user.id}", max_calls=20, window_seconds=60)
    from app.services import pigball_duel_service

    return await pigball_duel_service.create(user)


@router.post("/fergie-time/duel/{code}/join")
async def fergie_duel_join(code: str, user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_duel:{user.id}", max_calls=20, window_seconds=60)
    from app.services import pigball_duel_service

    return await pigball_duel_service.join(user, code)


@router.websocket("/fergie-time/duel/ws")
async def fergie_duel_ws(ws: WebSocket, ticket: str = ""):
    """The relay between the two phones of a room (the ticket says which side this is)."""
    from app.services import pigball_duel_service

    await pigball_duel_service.relay(ws, ticket)


@router.post("/fergie-time/kick-invoice", response_model=StarsInvoiceCreateOut)
async def fergie_kick_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await fergie_service.kick_order(db, user))


@router.post("/fergie-time/start", response_model=FergieStartOut)
async def fergie_start(body: FergieStartIn | None = None, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_start:{user.id}", max_calls=20, window_seconds=60)
    return await fergie_service.start(db, user, body)


@router.post("/fergie-time/tasks/{breed}/claim", response_model=FergieTaskClaimOut)
async def fergie_task_claim(breed: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_task:{user.id}", max_calls=20, window_seconds=60)
    return await fergie_service.claim_task(db, user, breed)


@router.post("/fergie-time/skin-invoice/{skin}", response_model=StarsInvoiceCreateOut)
async def fergie_skin_stars(skin: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fergie_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await fergie_service.skin_order(db, user, skin))


@router.post("/fergie-time/{session_id}/finish", response_model=FergieFinishOut)
async def fergie_finish(
    session_id: int, body: FergieFinishIn | None = None,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"fergie_finish:{user.id}", max_calls=20, window_seconds=60)
    return await fergie_service.finish(db, user, session_id, body)



# --- «Замес» ---

@router.get("/zames/info", response_model=ZamesInfoOut)
async def zames_info(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await zames_service.info(db, user)


@router.post("/zames/start", response_model=ZamesStartOut)
async def zames_start(
    payload: ZamesStartIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"zames_start:{user.id}", max_calls=20, window_seconds=60)
    return await zames_service.start(db, user, payload.mode)


@router.post("/zames/{session_id}/finish", response_model=ZamesFinishOut)
async def zames_finish(
    session_id: int, payload: ZamesFinishIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"zames_finish:{user.id}", max_calls=20, window_seconds=60)
    return await zames_service.finish(db, user, session_id, payload)

# --- «Мимолёт» ---

class TargetRangeShotIn(FreeKick3DShotRequest):
    # The run's clock at the kick (ms since the run began) — places the moving targets.
    clock_ms: int = Field(ge=0, le=3_600_000)


@router.get("/target-range/info")
async def target_range_info(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await target_range_service.info(db, user)


@router.post("/target-range/stars-invoice", response_model=StarsInvoiceCreateOut)
async def target_range_stars(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"target_range_stars:{user.id}", max_calls=10, window_seconds=60)
    return await shop_product_service.create_invoice(db, user, *await target_range_service.extra_stars_order(db, user))


@router.post("/target-range/start")
async def target_range_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"target_range_start:{user.id}", max_calls=20, window_seconds=60)
    return await target_range_service.start(db, user)


@router.post("/target-range/{session_id}/shot")
async def target_range_shot(
    session_id: int, payload: TargetRangeShotIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"target_range_shot:{user.id}", max_calls=60, window_seconds=60)
    return await target_range_service.shoot(db, user, session_id, payload, payload.clock_ms)


# --- Найди пару (card pairs memory match) ---

@router.post("/pairs/start", response_model=PairsStartOut)
async def pairs_start(
    muse_date: bool = False, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    await check_rate_limit(f"pairs_start:{user.id}", max_calls=20, window_seconds=60)
    return await pairs_service.start_session(db, user, muse_date)


@router.post("/pairs/{session_id}/flip", response_model=PairsFlipOut)
async def pairs_flip(session_id: int, payload: PairsFlipRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await pairs_service.flip_card(db, user, session_id, payload.position)


@router.post("/pairs/{session_id}/claim", response_model=PairsClaimOut)
async def pairs_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await pairs_service.claim_reward(db, user, session_id)


# --- FUT Draft ---

@router.get("/fut-draft/config", response_model=FutDraftConfigOut)
async def fut_draft_config(db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)):
    return await fut_draft_service.get_public_config(db)


@router.get("/fut-draft/leaderboard", response_model=list[FutDraftLeaderboardEntry])
async def fut_draft_leaderboard(db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)):
    return await fut_draft_service.leaderboard(db)


@router.post("/fut-draft/start", response_model=FutDraftStartOut)
async def fut_draft_start(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"fut_draft_start:{user.id}", max_calls=20, window_seconds=60)
    return await fut_draft_service.start_draft(db, user)


@router.post("/fut-draft/{session_id}/formation", response_model=FutDraftStateOut)
async def fut_draft_choose_formation(
    session_id: int, payload: FutDraftFormationRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.choose_formation(db, user, session_id, payload.formation)


@router.post("/fut-draft/{session_id}/slot", response_model=FutDraftStateOut)
async def fut_draft_open_slot(
    session_id: int, payload: FutDraftOpenSlotRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.open_slot(db, user, session_id, payload.slot_code)


@router.post("/fut-draft/{session_id}/pick", response_model=FutDraftStateOut)
async def fut_draft_pick(
    session_id: int, payload: FutDraftPickRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.submit_pick(db, user, session_id, payload.player_id)


@router.post("/fut-draft/{session_id}/swap", response_model=FutDraftStateOut)
async def fut_draft_swap_slots(
    session_id: int, payload: FutDraftSwapSlotsRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.swap_slots(db, user, session_id, payload.slot_code_a, payload.slot_code_b)


@router.post("/fut-draft/{session_id}/match/start", response_model=FutDraftRoundOut)
async def fut_draft_start_match(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await fut_draft_service.start_match(db, user, session_id)


@router.post("/fut-draft/{session_id}/card-arena/action", response_model=FutDraftRoundOut)
async def fut_draft_card_arena_action(
    session_id: int, payload: FutDraftCardArenaActionRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.submit_card_arena_action(db, user, session_id, payload.action)


@router.post("/fut-draft/{session_id}/tactico/phase", response_model=FutDraftRoundOut)
async def fut_draft_tactico_phase(
    session_id: int, payload: FutDraftTacticoChoiceRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.submit_tactico_phase(db, user, session_id, payload.choice)


@router.post("/fut-draft/{session_id}/penalty/kick", response_model=FutDraftRoundOut)
async def fut_draft_penalty_kick(
    session_id: int, payload: FutDraftPenaltyKickRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.submit_penalty_kick(db, user, session_id, payload.direction)


@router.post("/fut-draft/{session_id}/coin-flip", response_model=FutDraftRoundOut)
async def fut_draft_coin_flip(
    session_id: int, payload: FutDraftCoinFlipRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return await fut_draft_service.submit_coin_flip(db, user, session_id, payload.choice)


@router.post("/fut-draft/{session_id}/claim", response_model=FutDraftClaimOut)
async def fut_draft_claim(session_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await fut_draft_service.claim_reward(db, user, session_id)
