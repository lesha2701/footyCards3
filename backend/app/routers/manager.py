from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.core.rate_limit import check_rate_limit
from app.database import get_db
from app.models.user import User
from app.schemas.manager import (
    ManagerBudgetIn,
    ManagerDirectorBudgetIn,
    ManagerStaffNameIn,
    ManagerStaffHireIn,
    ManagerDealCheckIn,
    ManagerAssistantRulesIn,
    ManagerBondBuyIn,
    ManagerBondIssueIn,
    ManagerClubUpdateIn,
    ManagerDealIn,
    ManagerEventChoiceIn,
    ManagerExtendIn,
    ManagerFoundIn,
    ManagerLoanIn,
    ManagerLookIn,
    ManagerMarketIn,
    ManagerNpcIn,
    ManagerOfferIn,
    ManagerPlanIn,
    ManagerRenewIn,
    ManagerRepayIn,
    ManagerRespondIn,
    ManagerShareListIn,
    ManagerSharesIn,
    ManagerTicketsIn,
    ManagerStadiumNameIn,
    ManagerTalkOpenIn,
    ManagerTalkOfferIn,
    ManagerFreeAgentIn,
    ManagerTalkAcceptIn,
    ManagerCoachStartIn,
    ManagerCoachSeekingIn,
    ManagerCoachInjuryIn,
    ManagerCoachOrdersIn,
    ManagerAlumnusPriceIn,
    ManagerFilialBuildIn,
    ManagerFilialNameIn,
    ManagerFilialSkinIn,
    ManagerLoanAnswerIn, ManagerLoanOfferIn, ManagerStadiumBuildIn, ManagerScoutNetFireIn, ManagerScoutNetIn, ManagerScoutNetSignIn, ManagerScoutRealIn,
    ManagerCaptainIn,
    ManagerScoutTripIn,
    ManagerFilialOpenIn,
    ManagerFilialPickIn,
)
from app.services import manager_coaches, manager_depth, manager_free_agents, manager_show, manager_talks
from app.services import manager_assistant, manager_budget, manager_dressing, manager_euro, manager_filial, manager_loans, manager_museum, manager_rivals, manager_scout, manager_scout_net, manager_stadium, manager_staff
from app.services import manager_cup, manager_events, manager_exchange, manager_finance, manager_news, manager_perks, manager_service, manager_shop, manager_today

router = APIRouter(prefix="/manager", tags=["manager"])


@router.get("")
async def get_manager(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """My club (budget, squad, contracts, footballers, requests), my contract
    as a player, offers to me, the season phase and the league (the season
    start and due rounds run first)."""
    return await manager_service.get_view(db, user)


@router.get("/summary")
async def get_summary(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """My club at a glance (the home tile, the top of the mode): the season,
    the place and next match, «Сегодня в клубе», the first-season checklist.
    Read-only: the bot's sweep runs the season."""
    return await manager_today.summary(db, user)


@router.post("/onboarding/claim")
async def claim_onboarding(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The first-season checklist bonus (once)."""
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_today.claim_onboarding(db, user)


@router.get("/events")
async def get_events(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Установка на матч» (the plans, the one set) and «События клуба» (open, recent)."""
    return await manager_events.view(db, user)


@router.post("/plan")
async def set_plan(payload: ManagerPlanIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The plan for the club's next league match ("normal" clears it)."""
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_events.set_plan(db, user, payload.code)


@router.post("/events/{event_id}")
async def choose_event(event_id: int, payload: ManagerEventChoiceIn, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_user)):
    """The decision on an event of the club (once)."""
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_events.choose(db, user, event_id, payload.option)


@router.get("/cup")
async def get_cup(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Кубок менеджеров» of the season: my path, the last rounds, prizes, past winners."""
    return await manager_cup.view(db, user)


@router.post("/friendlies/{club_id}")
async def play_friendly(club_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A friendly against another club's current squad, played at once."""
    await check_rate_limit(f"manager_friendly:{user.id}", max_calls=10, window_seconds=60)
    return await manager_cup.friendly(db, user, club_id)


@router.get("/friendlies/{club_id}")
async def friendly_h2h(club_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The head-to-head of friendlies with a club and how many are left today."""
    return await manager_cup.h2h_view(db, user, club_id)


@router.get("/news")
async def get_news(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Газета лиги»: the last match day of my club's league."""
    return await manager_news.front_page(db, user)


@router.get("/champion")
async def get_champion(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Постер чемпиона»: my club's last league title (404 without one)."""
    return await manager_news.champion(db, user)


@router.get("/analytics")
async def get_analytics(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Аналитика Pro»: the next opponent's breakdown."""
    return await manager_perks.analytics(db, user)


@router.get("/gifts/{club_id}")
async def get_gifts(club_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Style items for Stars another club doesn't have — to gift."""
    return await manager_perks.giftable(db, user, club_id)


@router.get("/market")
async def get_market(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Users' «Мои игроки»: free agents, friends and players of other clubs."""
    return await manager_service.market(db, user)


@router.get("/moves")
async def get_moves(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """My club's transfer log: who came, who left, fees, the window's totals."""
    return await manager_service.moves(db, user)


@router.get("/npc")
async def get_npc_catalog(
    line: Optional[str] = Query(default=None, max_length=3),
    q: Optional[str] = Query(default=None, max_length=40),
    offset: int = Query(default=0, ge=0, le=5000),
    afford: Optional[Literal["loan", "buy"]] = Query(default=None),
    sort: Literal["rating", "cheap"] = Query(default="rating"),
    free_only: bool = Query(default=False),
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """Footballers of the game catalog with value, wage and loan price."""
    return await manager_service.npc_catalog(db, user, line, q, offset, afford, sort, free_only)


@router.post("/club")
async def found_club(payload: ManagerFoundIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_club:{user.id}", max_calls=5, window_seconds=60)
    return await manager_service.found_club(db, user, payload.name)


@router.patch("/club")
async def update_club(payload: ManagerClubUpdateIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_club:{user.id}", max_calls=20, window_seconds=60)
    return await manager_service.update_club(
        db, user, payload.name, payload.formation, payload.style, payload.academy_card_id, payload.clear_academy,
        payload.academy_slot, payload.coach_auto, prospect_starts=payload.prospect_starts,
    )


@router.post("/offers")
async def make_offer(payload: ManagerOfferIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Sign a free agent, or ask another club for a transfer / a loan."""
    await check_rate_limit(f"manager_offer:{user.id}", max_calls=20, window_seconds=60)
    return await manager_service.make_offer(db, user, payload.user_id, payload.wage, payload.seasons, payload.fee, payload.kind,
                                          subject=payload.subject)


@router.post("/offers/{contract_id}/cancel")
async def cancel_offer(contract_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_service.cancel_offer(db, user, contract_id)


@router.post("/offers/{contract_id}/respond")
async def respond_offer(
    contract_id: int, payload: ManagerRespondIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """The player or the selling club's owner answers."""
    await check_rate_limit(f"manager_offer:{user.id}", max_calls=20, window_seconds=60)
    return await manager_service.respond_offer(db, user, contract_id, payload.accept)


@router.post("/contracts/{contract_id}/end")
async def end_contract(contract_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The player leaves or the club releases him (not during a season)."""
    return await manager_service.end_contract(db, user, contract_id)


@router.post("/contracts/{contract_id}/renew")
async def renew_contract(
    contract_id: int, payload: ManagerRenewIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """The club offers its user's player a new contract (he answers like any offer)."""
    await check_rate_limit(f"manager_offer:{user.id}", max_calls=20, window_seconds=60)
    return await manager_service.renew_offer(db, user, contract_id, payload.wage, payload.seasons)


@router.post("/market")
async def set_market(payload: ManagerMarketIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """List / unlist my «Мой игрок» as a free agent."""
    return await manager_service.set_market(db, user, payload.open, subject=payload.subject)


@router.post("/npc")
async def sign_npc(payload: ManagerNpcIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Buy a catalog footballer (1-3 seasons) or loan him for a season."""
    await check_rate_limit(f"manager_npc:{user.id}", max_calls=30, window_seconds=60)
    return await manager_service.sign_npc(db, user, payload.player_id, payload.kind, payload.seasons)


@router.post("/npc/{npc_id}/extend")
async def extend_npc(
    npc_id: int, payload: ManagerExtendIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    """Extend a bought footballer's contract, or a loan for one more season."""
    await check_rate_limit(f"manager_npc:{user.id}", max_calls=30, window_seconds=60)
    return await manager_service.extend_npc(db, user, npc_id, payload.seasons)


@router.post("/npc/{npc_id}/release")
async def release_npc(npc_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Sell a bought footballer back to the system, or end a loan."""
    return await manager_service.release_npc(db, user, npc_id)


# --- «Штаб президента»: staff, the VIP assistant and analyst ---------------------------

@router.get("/staff")
async def get_staff(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The VIP staff, the club staff from «Жители города», skins, cars and rooms."""
    return await manager_staff.view(db, user)


@router.post("/staff/hire")
async def hire_staff(payload: ManagerStaffHireIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.hire(db, user, payload.resident_id, payload.role)


@router.post("/staff/{staff_id}/fire")
async def fire_staff(staff_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_staff.fire(db, user, staff_id)


@router.post("/staff/name")
async def name_staff(payload: ManagerStaffNameIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.rename(db, user, payload.role, payload.name)


@router.post("/staff/items/{code}/buy")
async def buy_staff_item(code: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A skin, a car or a room for coins."""
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.buy_item(db, user, code)


@router.post("/staff/items/{code}/wear")
async def wear_staff_item(code: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_staff.wear(db, user, code)


@router.post("/assistant/trial")
async def assistant_trial(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The assistant's free week, once per club."""
    return await manager_assistant.start_trial(db, user)


@router.put("/assistant/rules")
async def assistant_rules(payload: ManagerAssistantRulesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_assistant.set_rules(db, user, payload.model_dump(exclude_none=True))


@router.get("/assistant")
async def assistant_report(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Пока тебя не было»: what the assistant did."""
    return await manager_assistant.office_view(db, user)


@router.post("/assistant/seen")
async def assistant_seen(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_assistant.mark_seen(db, user)


@router.post("/analytics/deal")
async def analyst_deal(payload: ManagerDealCheckIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Аналитик» on a deal before it is sent."""
    await check_rate_limit(f"manager_analyst:{user.id}", max_calls=60, window_seconds=60)
    return await manager_perks.check_deal(db, user, payload.kind, payload.target_id, payload.fee, payload.wage)



# --- style, merchandise, Pro (manager_shop) ----------------------------------------------------

@router.post("/shop/{code}")
async def buy_cosmetic(code: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A style item for coins (Stars go through /my-player/stars-invoice, purchase "manager")."""
    await check_rate_limit(f"manager_shop:{user.id}", max_calls=20, window_seconds=60)
    return await manager_shop.buy_cosmetic(db, user, code)


@router.patch("/look")
async def set_look(payload: ManagerLookIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_shop:{user.id}", max_calls=40, window_seconds=60)
    return await manager_shop.set_look(db, user, payload.model_dump(exclude_none=True))


@router.post("/stadium-name")
async def set_stadium_name(payload: ManagerStadiumNameIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_shop.set_stadium_name(db, user, payload.name)


@router.get("/clubs/{club_id}")
async def get_club_card(club_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Any club's public card: style, division, fans, merchandise."""
    return await manager_shop.club_card(db, user, club_id)


@router.post("/clubs/{club_id}/merch/{code}")
async def buy_merch(club_id: int, code: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A fan buys merchandise of another club: coins burned, euros to the club."""
    await check_rate_limit(f"manager_merch:{user.id}", max_calls=20, window_seconds=60)
    return await manager_shop.buy_merch(db, user, club_id, code)


@router.get("/popular")
async def get_popular(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Clubs with the most fans."""
    return await manager_shop.popular(db)


@router.get("/scout")
async def get_scout(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Менеджер Pro»: the market's biggest value risers."""
    return await manager_shop.scout(db, user)


# --- «Кабинет президента» (manager_finance) -------------------------------------------------------

@router.get("/office")
async def get_office(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The club's finances: value, the report by seasons, sponsors, the bank,
    deals for the coming season."""
    return await manager_finance.view(db, user)


@router.post("/office/deals/{kind}")
async def sign_deal(kind: str, payload: ManagerDealIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A sponsor, a shirt sponsor, a tour, TV rights, a deposit, the venture fund or a farm club
    for the coming season (one of each kind a season)."""
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_finance.sign(db, user, kind, payload.option, payload.seasons, payload.amount)


@router.post("/office/tickets")
async def set_tickets(payload: ManagerTicketsIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The ticket price of the coming season, % of the base."""
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_finance.set_tickets(db, user, payload.pct)


@router.get("/office/rating")
async def president_rating(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Лучший президент»: the season's profit and the capital."""
    return await manager_finance.rating(db, user)


@router.post("/office/loan")
async def take_loan(payload: ManagerLoanIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_finance.take_loan(db, user, payload.amount, payload.seasons)


@router.post("/office/loan/repay")
async def repay_loan(payload: ManagerRepayIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_office:{user.id}", max_calls=20, window_seconds=60)
    return await manager_finance.repay_loan(db, user, payload.amount)


@router.get("/exchange")
async def get_exchange(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The club exchange: listed clubs, my stock and portfolio, bonds, the tape."""
    return await manager_exchange.view(db, user)


@router.post("/exchange/ipo")
async def float_shares(payload: ManagerSharesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.ipo(db, user, payload.shares)


@router.post("/exchange/buyback")
async def buy_back(payload: ManagerSharesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.buyback(db, user, payload.shares)


@router.post("/exchange/{club_id}/buy")
async def buy_shares(club_id: int, payload: ManagerSharesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.buy(db, user, club_id, payload.shares)


@router.post("/exchange/{club_id}/sell")
async def sell_shares(club_id: int, payload: ManagerSharesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.sell(db, user, club_id, payload.shares)


@router.post("/exchange/{club_id}/list")
async def list_exchange_shares(club_id: int, payload: ManagerShareListIn, db: AsyncSession = Depends(get_db),
                               user: User = Depends(get_current_user)):
    """Offer `shares` of my holding to other clubs at `price` (0 shares = withdraw the ask)."""
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.list_shares(db, user, club_id, payload.shares, payload.price)


@router.post("/bonds")
async def issue_bond(payload: ManagerBondIssueIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.issue_bond(db, user, payload.units, payload.rate_pct, payload.seasons)


@router.post("/bonds/{bond_id}/buy")
async def buy_bond(bond_id: int, payload: ManagerBondBuyIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.buy_bond(db, user, bond_id, payload.units)


@router.post("/bonds/{bond_id}/repay")
async def repay_bond(bond_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_exchange:{user.id}", max_calls=30, window_seconds=60)
    return await manager_exchange.repay_bond(db, user, bond_id)


@router.post("/assistant/advice/{entry_id}")
async def assistant_advice(entry_id: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """Do what the assistant advised (mode «только советовать»)."""
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_assistant.do_advice(db, user, entry_id[:16])


@router.get("/staff/director")
async def staff_director(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The sporting director's replacements within his budget."""
    await check_rate_limit(f"manager_director:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.director(db, user)


@router.post("/staff/director/budget")
async def staff_director_budget(payload: ManagerDirectorBudgetIn, db: AsyncSession = Depends(get_db),
                                user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_director:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.director(db, user, payload.budget)


@router.post("/staff/fleet/{kind}/buy")
async def staff_fleet_buy(kind: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Транспортный департамент»: the next bus or plane for club euros."""
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.buy_fleet(db, user, kind[:16])


@router.post("/staff/orders/{role}")
async def staff_order(role: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """A department's «поручение» of the season."""
    await check_rate_limit(f"manager_staff:{user.id}", max_calls=30, window_seconds=60)
    return await manager_staff.order(db, user, role[:16])


@router.get("/decisions")
async def president_decisions(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """«Решения президента»: the season budget, the hands-on meter, achievements, the analyst's finance review."""
    return await manager_budget.office_view(db, user)


@router.put("/budget")
async def president_budget(payload: ManagerBudgetIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_budget:{user.id}", max_calls=30, window_seconds=60)
    return await manager_budget.set_plan(db, user, payload.alloc)


@router.post("/achievements/{code}/claim")
async def president_achievement(code: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_budget:{user.id}", max_calls=30, window_seconds=60)
    return await manager_budget.claim(db, user, code[:32])


# --- «Филиал академии» (manager_filial) ---------------------------------------------------------

@router.get("/filial")
async def get_filial(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_filial.view(db, user)


@router.post("/filial")
async def open_filial(payload: ManagerFilialOpenIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.open_filial(db, user, payload.region, payload.country)


@router.post("/filial/build")
async def build_filial(payload: ManagerFilialBuildIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.build(db, user, payload.code)


@router.post("/filial/pick")
async def pick_filial(payload: ManagerFilialPickIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.pick(db, user, payload.index)


@router.post("/filial/alumni/{alumnus_id}/sell-market")
async def sell_alumnus(alumnus_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.sell_market(db, user, alumnus_id)


@router.post("/filial/alumni/{alumnus_id}/release")
async def release_alumnus(alumnus_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.release(db, user, alumnus_id)


@router.post("/filial/alumni/{alumnus_id}/price")
async def price_alumnus(alumnus_id: int, payload: ManagerAlumnusPriceIn, db: AsyncSession = Depends(get_db),
                        user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.list_for_sale(db, user, alumnus_id, payload.price)


@router.post("/filial/name")
async def filial_name(payload: ManagerFilialNameIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.set_name(db, user, payload.name)


@router.post("/filial/skin")
async def filial_skin(payload: ManagerFilialSkinIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.set_skin(db, user, payload.code)


@router.get("/filial/market")
async def filial_market(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_filial.market(db, user)


@router.post("/filial/market/{alumnus_id}/buy")
async def buy_alumnus(alumnus_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_filial:{user.id}", max_calls=30, window_seconds=60)
    return await manager_filial.buy(db, user, alumnus_id)


# --- «Скаутская миссия» (manager_scout) ---------------------------------------------------------

@router.get("/free-agents")
async def get_free_agents(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_free_agents.view(db, user)


@router.post("/free-agents/sign")
async def sign_free_agent(payload: ManagerFreeAgentIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_free:{user.id}", max_calls=30, window_seconds=60)
    return await manager_free_agents.sign(db, user, payload.index)


@router.get("/scouting")
async def get_scouting(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_scout.view(db, user)


@router.post("/scouting/trip")
async def scout_trip(payload: ManagerScoutTripIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout.send(db, user, payload.region, payload.country, payload.line, payload.profile, payload.length)


@router.post("/scouting/sign")
async def scout_sign(payload: ManagerFilialPickIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout.sign(db, user, payload.index)


@router.post("/scouting/real")
async def scout_real(payload: ManagerScoutRealIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout.real(db, user, payload.keep)


@router.post("/scouting/net")
async def scout_net_hire(payload: ManagerScoutNetIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout_net.hire(db, user, payload.region, payload.country, payload.line)


@router.post("/scouting/net/fire")
async def scout_net_fire(payload: ManagerScoutNetFireIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout_net.fire(db, user, payload.region)


@router.post("/scouting/net/sign")
async def scout_net_sign(payload: ManagerScoutNetSignIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_scout:{user.id}", max_calls=30, window_seconds=60)
    return await manager_scout_net.sign(db, user, payload.index)


# --- «Аренда молодых» (manager_loans) ------------------------------------------------------------

@router.get("/loans")
async def get_loans(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_loans.view(db, user)


@router.post("/loans/offer")
async def loan_offer(payload: ManagerLoanOfferIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_loans:{user.id}", max_calls=30, window_seconds=60)
    return await manager_loans.offer(db, user, payload.alumnus_id, payload.club_id)


@router.post("/loans/answer")
async def loan_answer(payload: ManagerLoanAnswerIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_loans:{user.id}", max_calls=30, window_seconds=60)
    return await manager_loans.answer(db, user, payload.alumnus_id, payload.accept)


@router.get("/euro")
async def get_euro(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_euro.view(db, user)


@router.get("/stadium")
async def get_stadium(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_stadium.view(db, user)


@router.post("/stadium/build")
async def stadium_build(payload: ManagerStadiumBuildIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_stadium:{user.id}", max_calls=20, window_seconds=60)
    return await manager_stadium.build(db, user, payload.code)


# --- «Раздевалка» (manager_dressing) -------------------------------------------------------------

@router.get("/dressing")
async def get_dressing(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_dressing.view(db, user)


@router.post("/dressing/captain")
async def dressing_captain(payload: ManagerCaptainIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_dressing:{user.id}", max_calls=30, window_seconds=60)
    return await manager_dressing.set_captain(db, user, payload.key)


# --- «Дерби» и «Сборная недели» (manager_rivals) ------------------------------------------------

@router.get("/rivals")
async def get_rivals(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_rivals.view(db, user)


@router.get("/museum")
async def get_museum(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_museum.view(db, user)


# --- «Тренерский рынок», «Карьера тренера», «Переговоры», the squad depth, the star show --------

def _terms(t) -> dict:
    return {k: v for k, v in t.model_dump().items() if v is not None}


@router.get("/coaches")
async def coaches_market(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_coaches.market(db, user)


@router.post("/coaches/fire")
async def coaches_fire(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_coach_fire:{user.id}", max_calls=10, window_seconds=60)
    return await manager_coaches.fire(db, user)


@router.get("/coach/career")
async def coach_career(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_coaches.career(db, user)


@router.post("/coach/career")
async def coach_career_start(payload: ManagerCoachStartIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_coaches.start(db, user, payload.trait)


@router.post("/coach/seeking")
async def coach_seeking(payload: ManagerCoachSeekingIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_coaches.set_seeking(db, user, payload.on)


@router.post("/coach/orders")
async def coach_orders(payload: ManagerCoachOrdersIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_coach_orders:{user.id}", max_calls=30, window_seconds=60)
    return await manager_coaches.set_orders(db, user, payload.formation, payload.style, payload.plan, payload.lineup)


@router.post("/coach/injury")
async def coach_injury(payload: ManagerCoachInjuryIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_coach_injury:{user.id}", max_calls=30, window_seconds=60)
    return await manager_coaches.set_injury(db, user, payload.key, payload.decision)


@router.post("/coach/resign")
async def coach_resign(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_coaches.resign(db, user)


@router.get("/talks")
async def talks_list(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return {"talks": await manager_talks.list_for(db, user)}


@router.get("/talks/{talk_id}")
async def talks_get(talk_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_talks.get(db, user, talk_id)


@router.post("/talks")
async def talks_open(payload: ManagerTalkOpenIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_talks:{user.id}", max_calls=30, window_seconds=60)
    if payload.subject == "coach":
        return await manager_talks.open_coach(db, user, payload.ref_id, _terms(payload.terms))
    return await manager_talks.open_npc(db, user, payload.ref_id, payload.kind or "buy", _terms(payload.terms))


@router.post("/talks/{talk_id}/offer")
async def talks_offer(talk_id: int, payload: ManagerTalkOfferIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_talks:{user.id}", max_calls=30, window_seconds=60)
    return await manager_talks.offer(db, user, talk_id, _terms(payload.terms), payload.version)


@router.post("/talks/{talk_id}/accept")
async def talks_accept(talk_id: int, payload: ManagerTalkAcceptIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await check_rate_limit(f"manager_talks:{user.id}", max_calls=30, window_seconds=60)
    return await manager_talks.accept(db, user, talk_id, payload.version)


@router.post("/talks/{talk_id}/walk")
async def talks_walk(talk_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_talks.walk(db, user, talk_id)


@router.get("/squad")
async def squad_depth(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return await manager_depth.depth(db, user)


@router.post("/presentation/seen")
async def presentation_seen(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    from app.services import manager_service as ms

    club = await ms._owned_club(db, user.id, lock=True)
    if club is not None:
        manager_show.seen(club)
        await db.commit()
    return {"ok": True}
