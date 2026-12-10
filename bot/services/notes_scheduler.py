import asyncio
import logging

from services.tournament_scheduler import _post_internal

logger = logging.getLogger(__name__)

# «Напомнить через час / вечером / завтра»: a minute late is fine.
NOTES_SWEEP_INTERVAL_SECONDS = 60


async def run_notes_sweep_loop() -> None:
    """«Мои заметки»: due reminders become notifications (the dispatcher
    sends them). The backend stamps each note under SKIP LOCKED, so a
    reminder goes once even with a second bot replica."""
    while True:
        try:
            data = await _post_internal("/notes/sweep", "tick")
            if data.get("sent"):
                logger.info("Notes sweep queued %s reminder(s)", data["sent"])
        except Exception:  # noqa: BLE001 - keep the loop alive across transient HTTP/network errors
            logger.exception("Notes sweep loop iteration failed")
        await asyncio.sleep(NOTES_SWEEP_INTERVAL_SECONDS)
