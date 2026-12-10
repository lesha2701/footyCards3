import asyncio
import logging

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError, TelegramRetryAfter

import db
from keyboards import open_app_keyboard
from services.rate_limiter import RateLimiter

logger = logging.getLogger(__name__)

POLL_INTERVAL_SECONDS = 5
BATCH_SIZE = 200
# Telegram's bot-wide soft limit is ~30 messages/sec, but capped well below
# that here — a bulk broadcast/gift send at the old 25/sec was driving the
# host's CPU load close to 100%. A concurrency cap alone does NOT bound
# throughput to this — if requests come back fast, N concurrent slots can
# produce far more than N sends/sec (confirmed locally: 300 fast-failing
# sends drained in ~1s, i.e. ~300/sec). The RateLimiter below is what
# actually keeps real send *attempts* under the limit; MAX_CONCURRENT_SENDS
# just bounds how many requests can be in-flight at once so a burst of slow
# responses doesn't pile up tasks.
TARGET_SENDS_PER_SECOND = 15.0
MAX_CONCURRENT_SENDS = 30


# related_object_type -> Mini App path prefix, for notifications about a
# specific match (challenge accepted/received, your turn, match finished).
# Lets these carry a "Перейти в игру" button straight into that match
# instead of just the generic "open the app" button every other
# notification gets.
_MATCH_PATH_PREFIXES = {
    "penalty_match": "/play/penalty/matches",
    "tactico_match": "/play/tactico/matches",
    "stratego_match": "/play/stratego/matches",
    "mordoboi_match": "/play/mordoboi/matches",
    "club_match": "/clubs/tournament",
    "auction_lot": "/market",
}


# notification `type` -> fixed Mini App path (no per-object id). Player
# tournaments have a single hub page, and the lineup reminder carries no
# related object at all, so these are keyed on the notification type.
_TYPE_PATHS = {
    "note_reminder": "/",
    "trophy_granted": "/profile",
    "player_tournament_match": "/player-tournament",
    "player_tournament_results_ready": "/player-tournament",
    "player_tournament_reminder": "/player-tournament",
    "career_invite": "/play/career",
    "career_round_result": "/play/career",
    "career_season_finished": "/play/career",
    "career_reminder": "/play/career",
    "career_digest": "/play/career",
    "player_career_round_result": "/play/player-career",
    "player_career_season_finished": "/play/player-career",
    "player_career_event": "/play/player-career",
    "manager_event": "/play/manager",
    "prospect_event": "/academy/prospect",
    "weekly_cup_result": "/weekly-cup",
    "match_day_result": "/match-day",
    "my_player_duel": "/my-player",
    "my_player_gift": "/my-player",
    "my_player_portrait": "/my-player",
    "my_player_portrait_order": "/admin/portraits",
    "club_league_reward": "/clubs/league",
    "club_donation": "/clubs/treasury",
    "club_join_request_accepted": "/clubs",
    "club_join_request_received": "/clubs",
    "club_role_changed": "/clubs",
    "club_captain_transferred": "/clubs",
    "club_member_joined": "/clubs",
    "club_announcement": "/clubs/wall",
    "club_reward_available": "/clubs/shop",
    "club_league_promoted": "/clubs/league",
    "club_league_relegated": "/clubs/league",
    "club_war_started": "/clubs/war",
    "club_war_finished": "/clubs/war",
    "club_base_built": "/base",
    "club_derby": "/clubs?sheet=derby",
    "friend_request": "/friends",
    "friend_accepted": "/friends",
    "trade_wish_available": "/trades/finder",
    "weekly_top": "/ranking",
}


# related_object_type -> fixed Mini App path (the object has no page of its own).
_RELATED_PATHS = {
    "card_offer": "/packs?tab=cards",
}

# related_object_type -> Mini App path behind a «Перейти в игру» button: the
# admin update broadcast (broadcast_service.UPDATE_OBJECT_TYPE) opens the game.
_RELATED_GAME_PATHS = {
    "app_update": "/",
}


def _keyboard_for(
    related_object_type: str | None, related_object_id: int | None, notification_type: str | None = None
):
    fixed_path = _TYPE_PATHS.get(notification_type) if notification_type else None
    if fixed_path:
        return open_app_keyboard(fixed_path, text="🎮 Перейти в игру")
    if related_object_type in _RELATED_GAME_PATHS:
        return open_app_keyboard(_RELATED_GAME_PATHS[related_object_type], text="🎮 Перейти в игру")
    if related_object_type in _RELATED_PATHS:
        return open_app_keyboard(_RELATED_PATHS[related_object_type], text="⭐ Открыть магазин")
    prefix = _MATCH_PATH_PREFIXES.get(related_object_type) if related_object_type else None
    if not prefix or related_object_id is None:
        return None
    return open_app_keyboard(f"{prefix}/{related_object_id}", text="🎮 Перейти в игру")


async def _deliver_one(bot: Bot, row, semaphore: asyncio.Semaphore, rate_limiter: "RateLimiter") -> int:
    """Returns row["id"] regardless of whether the send succeeded — the
    caller marks every attempted row as sent in one batched UPDATE (see
    run_notification_dispatcher), matching the previous per-row behavior
    (a permanently failed send was still marked sent, not retried).

    Must never raise: with the batched mark, an exception escaping here
    would make asyncio.gather() drop the whole poll batch's ids, and every
    row in it — including ones that were already successfully delivered by
    sibling tasks — would be re-sent as a duplicate on the next poll. The
    outer try/except is the backstop for anything beyond aiogram's own
    TelegramAPIError (e.g. a network-level error).
    """
    keyboard = _keyboard_for(row["related_object_type"], row["related_object_id"], row["type"])
    text = f"<b>{row['title']}</b>\n{row['body']}"
    async with semaphore:
        await rate_limiter.acquire()
        try:
            try:
                await bot.send_message(row["telegram_id"], text, reply_markup=keyboard)
            except TelegramForbiddenError:
                # User blocked the bot — not transient, no point retrying.
                # Mark it now so this (and every other queued) notification
                # for them stops being fetched/attempted going forward.
                await db.mark_bot_blocked(row["user_id"])
            except TelegramRetryAfter as exc:
                # Telegram's own flood-control backoff — wait it out and retry once,
                # rather than just dropping the message.
                await asyncio.sleep(exc.retry_after)
                await rate_limiter.acquire()
                try:
                    await bot.send_message(row["telegram_id"], text, reply_markup=keyboard)
                except TelegramForbiddenError:
                    await db.mark_bot_blocked(row["user_id"])
                except TelegramAPIError as exc2:
                    logger.warning("Failed to deliver notification %s after retry: %s", row["id"], exc2)
            except TelegramAPIError as exc:
                logger.warning("Failed to deliver notification %s: %s", row["id"], exc)
        except Exception:  # noqa: BLE001 - see docstring: must not escape and drop the whole batch
            logger.exception("Unexpected error delivering notification %s", row["id"])
    return row["id"]


async def run_notification_dispatcher(bot: Bot) -> None:
    """Delivers rows from `notifications` (written by the backend for trade
    events, etc.) as real Telegram messages, then marks them sent.

    Send *attempts* are paced by a token-bucket RateLimiter to at most
    TARGET_SENDS_PER_SECOND, which is what actually keeps this under
    Telegram's ~30 msg/sec bot-wide limit — MAX_CONCURRENT_SENDS alone
    would not (a concurrency cap bounds how many requests are in-flight,
    not how many start per second). Only sleeps between polls once a
    batch comes back short of BATCH_SIZE — a full batch means there's
    likely more backlog (e.g. a bulk admin broadcast to thousands of
    users), so the next fetch runs immediately. A purely sequential,
    one-at-a-time dispatcher took tens of minutes to drain a ~9000-row
    broadcast; this drains the same backlog in a few minutes while
    actually respecting Telegram's rate limit throughout.

    mark_notifications_sent is called once per poll with every id from the
    batch, not once per delivery — during a large broadcast that was
    thousands of individual single-row UPDATEs competing for the DB pool
    (see bot/db.py's pool-sizing comment), a real contributor to host CPU
    load alongside the send rate itself.
    """
    semaphore = asyncio.Semaphore(MAX_CONCURRENT_SENDS)
    rate_limiter = RateLimiter(TARGET_SENDS_PER_SECOND)
    while True:
        try:
            rows = await db.fetch_unsent_notifications(limit=BATCH_SIZE)
            if rows:
                sent_ids = await asyncio.gather(*(_deliver_one(bot, row, semaphore, rate_limiter) for row in rows))
                await db.mark_notifications_sent(list(sent_ids))
            if len(rows) < BATCH_SIZE:
                await asyncio.sleep(POLL_INTERVAL_SECONDS)
        except Exception:  # noqa: BLE001 - keep the dispatcher loop alive across transient DB/network errors
            logger.exception("Notification dispatcher iteration failed")
            await asyncio.sleep(POLL_INTERVAL_SECONDS)
