"""Contract bonuses of footballers («Переговоры»): «Бонус за гол или пас»
paid as he scores or sets one up, «Бонус за повышение» when the club goes
up a division.

A catalog footballer's bonuses are euros from the club budget (only what
the budget still holds). A user's player gets coins — the club pays their
euro worth — and his season's coins (wage + bonuses) stay inside
`manager_live_wage_max`, so bonuses never mint coins past the common cap.
"""
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models.enums import TransactionType
from app.models.manager_club import ManagerClub, ManagerContract, ManagerNpc
from app.models.player import Player
from app.services import manager_finance as finance
from app.services import wallet_service

RELATED = "manager_club"


def _paid(contract: ManagerContract, key: str) -> int:
    return int(((contract.terms or {}).get("bonus_paid") or {}).get(key, 0))


async def _pay_player(db: AsyncSession, club: ManagerClub, contract: ManagerContract, coins: int, key: str, config,
                      why: str) -> int:
    """Coins to a user's player within his season cap; the club pays their euros."""
    room = max(0, int(config.manager_live_wage_max) - min(int(contract.wage), int(config.manager_live_wage_max)) - _paid(contract, key))
    coins = min(coins, room)
    cost = coins * int(config.manager_wage_eur_per_coin)
    if coins <= 0 or cost > max(0, club.budget):
        return 0
    await finance.book(db, club, "bonuses", -cost, key, note=why)
    terms = dict(contract.terms or {})
    terms["bonus_paid"] = {key: _paid(contract, key) + coins}  # only this season's sum is kept
    contract.terms = terms
    flag_modified(contract, "terms")
    locked = await wallet_service.lock_user_for_update(db, contract.user_id)
    await wallet_service.credit_coins(db, locked, coins, TransactionType.manager_salary, f"{why} в «{club.name}»",
                                      related_object_type=RELATED, related_object_id=club.id)
    return coins


async def goal(db: AsyncSession, club: ManagerClub, kind: str, ref: Optional[int], count: int, key: str, config) -> int:
    """`count` goals + assists in a league match → his «Бонус за гол или пас»."""
    if not ref or count <= 0:
        return 0
    if kind == "npc":
        npc = await db.get(ManagerNpc, ref)
        per = int((npc.terms or {}).get("goal_bonus") or 0) if npc is not None else 0
        if not per:
            return 0
        player = await db.get(Player, npc.player_id)
        amount = min(per * count, max(0, club.budget))
        if amount:
            await finance.book(db, club, "bonuses", -amount, key, note=f"бонус за гол: {player.display_name if player else ''}")
        return amount
    contract = await db.get(ManagerContract, ref)
    per = int((contract.terms or {}).get("goal_bonus") or 0) if contract is not None else 0
    if not per:
        return 0
    return await _pay_player(db, club, contract, per * count, key, config, "Бонус за гол или пас")


async def promotion(db: AsyncSession, club: ManagerClub, key: str, config) -> int:
    """The club went up: every «Бонус за повышение» of its contracts."""
    total = 0
    npcs = (await db.execute(select(ManagerNpc).where(ManagerNpc.club_id == club.id, ManagerNpc.status == "active"))).scalars().all()
    for npc in npcs:
        amount = min(int((npc.terms or {}).get("promo_bonus") or 0), max(0, club.budget))
        if amount:
            player = await db.get(Player, npc.player_id)
            await finance.book(db, club, "bonuses", -amount, key, note=f"бонус за повышение: {player.display_name if player else ''}")
            total += amount
    contracts = (await db.execute(select(ManagerContract).where(ManagerContract.club_id == club.id,
                                                                 ManagerContract.status == "active"))).scalars().all()
    for c in contracts:
        coins = int((c.terms or {}).get("promo_bonus") or 0)
        if coins:
            total += await _pay_player(db, club, c, coins, key, config, "Бонус за повышение")
    return total
