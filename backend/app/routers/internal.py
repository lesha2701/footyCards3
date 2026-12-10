from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import verify_internal_secret
from app.database import get_db
from app.schemas.auction import AuctionSweepResult
from app.schemas.chat_pack import ChatPackOpenIn
from app.schemas.club_league import ClubLeagueSettleResult
from app.schemas.club_war import ClubCaptainSweepResult, ClubWarSweepResult
from app.schemas.magnate import MagnateSweepResult
from app.schemas.pack import PackOpenResult
from app.schemas.stars import (
    StarsInvoiceStatusOut,
    StarsPaymentDeliverIn,
    StarsPreCheckoutValidateIn,
    StarsPreCheckoutValidateOut,
)
from app.schemas.player_tournament import PlayerTournamentReminderResult
from app.schemas.tournament import LineupReminderResult, SimulateRoundResult
from app.services import (
    match_day_auto,
    auction_service,
    career_service,
    chat_pack_service,
    club_league_service,
    magnate_service,
    player_tournament_notification_service,
    player_tournament_simulation_service,
    stars_payment_service,
    stars_receipt_service,
    tournament_notification_service,
    tournament_simulation_service,
)

router = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(verify_internal_secret)])


@router.post("/stars-payments/pre-checkout", response_model=StarsPreCheckoutValidateOut)
async def pre_checkout(payload: StarsPreCheckoutValidateIn, db: AsyncSession = Depends(get_db)):
    ok, error_message = await stars_payment_service.validate_pre_checkout(
        db, payload.payload_token, payload.total_amount
    )
    return StarsPreCheckoutValidateOut(ok=ok, error_message=error_message or None)


@router.post("/stars-payments/deliver", response_model=StarsInvoiceStatusOut)
async def deliver(payload: StarsPaymentDeliverIn, db: AsyncSession = Depends(get_db)):
    """Called by the bot on successful_payment and by its retry loop for
    receipts whose delivery failed. Every attempt is recorded on the
    payment's receipt (stars_receipt_service)."""
    return await stars_receipt_service.deliver_with_receipt(db, payload)


@router.post("/chat-pack/open", response_model=PackOpenResult)
async def open_chat_pack(payload: ChatPackOpenIn, db: AsyncSession = Depends(get_db)):
    """Called by the bot when a user sends "вкарта" in a group chat — see
    handlers/chat_pack.py. Errors (not registered / banned / cooldown) go
    through the normal AppError -> JSON error handler; the bot distinguishes
    them by HTTP status (404 / 409 / 429)."""
    return await chat_pack_service.claim_chat_pack_for_telegram_user(
        db, payload.telegram_user_id, payload.username, payload.first_name, payload.last_name
    )


@router.post("/clubs/simulate-round", response_model=SimulateRoundResult)
async def simulate_round(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by an external scheduler (cron/bot job) to advance every
    active tournament by one round. See tournament_simulation_service.
    simulate_next_round for the concurrency guarantees if this ever fires
    twice close together, and for the slot_key-based dedup that makes a
    duplicate/late fire of the same daily slot (e.g. after a bot restart)
    a genuine no-op."""
    matches = await tournament_simulation_service.simulate_next_round(db, slot_key=slot_key)
    return SimulateRoundResult(matches_simulated=len(matches))


@router.post("/clubs/lineup-reminders", response_model=LineupReminderResult)
async def lineup_reminders(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot's lineup-reminder loop, ~1h before each daily
    simulation slot. See tournament_notification_service.send_lineup_reminders
    for the slot_key-based dedup that makes a duplicate/late fire a no-op."""
    count = await tournament_notification_service.send_lineup_reminders(db, slot_key=slot_key)
    return LineupReminderResult(clubs_notified=count)


@router.post("/player-tournaments/simulate-round", response_model=SimulateRoundResult)
async def simulate_player_tournament_round(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot's player-tournament scheduler at each daily slot.
    Duplicate slot_key = no-op (see player_tournament_simulation_service)."""
    matches = await player_tournament_simulation_service.simulate_next_round(db, slot_key=slot_key)
    return SimulateRoundResult(matches_simulated=len(matches))


@router.post("/career/resolve-due", response_model=SimulateRoundResult)
async def resolve_career_rounds(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot's career scheduler at CAREER_SLOTS: plays every
    career round whose time has come. Idempotent — each season row is
    locked and a round is only played once (rounds_played advances)."""
    # «Карьера игрока» shares the career slots (player_career_service).
    from app.services import player_career_service

    total = await career_service.resolve_all_due(db) + await player_career_service.resolve_everything_due(db)
    return SimulateRoundResult(matches_simulated=total)


@router.post("/career/digest", response_model=PlayerTournamentReminderResult)
async def career_digest(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot at the career slots: the weekly «итоги недели»,
    at most once per ISO week per coach (later fires are no-ops)."""
    return PlayerTournamentReminderResult(users_notified=await career_service.send_weekly_digests(db))


@router.post("/clubs/league/settle", response_model=ClubLeagueSettleResult)
async def settle_club_league(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot at its career slots: pays out last week's «Лига
    клубов» once. Repeated calls are no-ops (club_league_weeks primary key)."""
    return ClubLeagueSettleResult(clubs_rewarded=await club_league_service.settle_due(db))


@router.post("/clubs/captains/sweep", response_model=ClubCaptainSweepResult)
async def sweep_club_captains(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot every hour: replaces captains who have been away
    for `club_captain_absent_days`. Repeated calls are no-ops."""
    from app.services import club_service

    return ClubCaptainSweepResult(transferred=await club_service.replace_absent_captains(db))


@router.post("/clubs/wars/sweep", response_model=ClubWarSweepResult)
async def sweep_club_wars(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot every few minutes: pairs this week's «Клубные войны»
    once their start time comes and settles finished ones (both idempotent)."""
    from app.services import club_war_service

    started, settled = await club_war_service.sweep(db)
    return ClubWarSweepResult(started=started, settled=settled)


@router.post("/career/reminders", response_model=PlayerTournamentReminderResult)
async def career_reminders(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot ~30 min before each career slot: "скоро тур"."""
    return PlayerTournamentReminderResult(users_notified=await career_service.send_reminders(db))


@router.post("/player-tournaments/lineup-reminders", response_model=PlayerTournamentReminderResult)
async def player_tournament_lineup_reminders(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    count = await player_tournament_notification_service.send_lineup_reminders(db, slot_key=slot_key)
    return PlayerTournamentReminderResult(users_notified=count)


@router.post("/magnate/sweep", response_model=MagnateSweepResult)
async def magnate_sweep(slot_key: str | None = None, db: AsyncSession = Depends(get_db)):
    """Called by the bot every few seconds: starts lobbies whose wait ran
    out and auto-plays expired turns, so «Футбольный магнат» tables keep
    moving even when every player has closed the app. Safe alongside the
    lazy sweep on reads — each match is taken with SKIP LOCKED and its
    deadline re-checked under the lock."""
    return MagnateSweepResult(advanced=await magnate_service.sweep_due(db))


@router.post("/manager/sweep", response_model=SimulateRoundResult)
async def manager_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every couple of minutes: starts the «Менеджер»
    season when the preseason closes and plays every due round (the manager
    slots differ from the career ones). Idempotent — the season start is
    guarded by its primary key, each league row is locked and a round is
    played once (rounds_played advances)."""
    from app.services import manager_service

    return SimulateRoundResult(matches_simulated=await manager_service.resolve_all_due(db))


@router.post("/prospect/sweep")
async def prospect_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every ten minutes: «Воспитанник Академии» — expired
    friends' duels, last week's cohort prizes and the evening digest. Each is
    once-only via prospect_ledger / the duel row lock, so a second replica or
    the lazy settlement on reads never pays twice."""
    from app.services import prospect_life

    return await prospect_life.sweep(db)


@router.post("/weekly-top/settle")
async def weekly_top_settle(db: AsyncSession = Depends(get_db)):
    """Called by the bot every few minutes: pays the closed week's «Топ
    недели» once (WeeklyTopRun primary key) — a no-op the rest of the week."""
    from app.services import weekly_top_service

    return {"paid": await weekly_top_service.settle_due(db)}


@router.post("/card-offers/remind")
async def card_offers_remind(db: AsyncSession = Depends(get_db)):
    """Called by the bot every few minutes: «осталось 3 часа» for offers
    about to end, once per offer — a no-op otherwise."""
    from app.services import card_offer_service

    return {"sent": await card_offer_service.remind_due(db)}


@router.post("/clubs/derby/sweep")
async def club_derby_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every 30 s: pairs the week's «Клубные матчи»,
    reminds before kickoff and resolves running ones. Safe alongside the
    lazy work on reads — every match is resolved under its row lock."""
    from app.services import club_derby_service

    return await club_derby_service.sweep(db)


@router.post("/notes/sweep")
async def notes_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every minute: due «Мои заметки» reminders become
    notifications (once each — note_service.sweep)."""
    from app.services import note_service

    return await note_service.sweep(db)


@router.post("/club-base/sweep")
async def club_base_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every minute: completes «Клубная база»
    constructions whose timer ran out and notifies the player. Safe
    alongside the lazy completion on reads — each base is taken with SKIP
    LOCKED and re-checked under the lock."""
    from app.services import club_base_service

    return {"completed": await club_base_service.sweep_due(db)}


@router.post("/match-day/sync")
async def match_day_sync(db: AsyncSession = Depends(get_db)):
    """Called by the bot every half hour: the automatic «Матч дня» —
    results of the bot's matches and a new one when none is open
    (match_day_auto; nothing happens while it is switched off)."""
    return await match_day_auto.sync(db)
@router.post("/auction/sweep", response_model=AuctionSweepResult)
async def auction_sweep(db: AsyncSession = Depends(get_db)):
    """Called by the bot every few seconds: settles «Трансферный рынок» lots
    whose time ran out (sale to the leader or card back to the seller).
    Safe alongside the lazy sweep on reads — each lot is taken with SKIP
    LOCKED and its status/ends_at re-checked under the lock."""
    return AuctionSweepResult(closed=await auction_service.sweep_due(db))
