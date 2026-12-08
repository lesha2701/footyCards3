import asyncio
import logging

import aiohttp

from services.tournament_scheduler import _HEADERS, _TIMEOUT, settings

logger = logging.getLogger(__name__)

# Episodes of «Клубные матчи» are 20–25 s long: resolving them is lazy on the
# players' reads, the sweep pairs the week, settles a match nobody watched
# and sends the "скоро матч" reminder — every 30 s is plenty.
CLUB_DERBY_SWEEP_INTERVAL_SECONDS = 30


async def run_club_derby_sweep_loop() -> None:
    """«Клубные матчи»: POST /internal/clubs/derby/sweep. The backend resolves
    each match under its row lock, so this loop and the players' own reads
    never settle one twice."""
    while True:
        try:
            async with aiohttp.ClientSession(timeout=_TIMEOUT) as session:
                async with session.post(
                    f"{settings.internal_backend_url}/internal/clubs/derby/sweep", headers=_HEADERS,
                ) as resp:
                    resp.raise_for_status()
                    data = await resp.json()
            if data.get("resolved") or data.get("reminded"):
                logger.info("Club derby sweep: %s", data)
        except Exception:  # noqa: BLE001 - keep the loop alive across transient HTTP/network errors
            logger.exception("Club derby sweep loop iteration failed")
        await asyncio.sleep(CLUB_DERBY_SWEEP_INTERVAL_SECONDS)
