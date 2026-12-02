"""«Менеджер» → «Кабинет президента»: the club's money as a game of its own.

Every euro is club money (`ManagerClub.budget`) and never becomes coins.
Numbers come from GameConfig.manager_finance over DEFAULTS; most amounts are
a % of the club's division grant (`G`), so they grow with the division.

- Ledger (`manager_ledger`): every change of the budget, by season, kind
  and an optional `ref` that makes a payout happen once — the income and
  expense report.
- Club value: the squad, the budget, deposits, «Клубная база» levels, fans
  and titles, minus the debt.
- Sponsor for a season, one of three types: safe (all at once), bonus (a
  little now, per win and for the top places), ambitious (big for the
  title, nothing on relegation). «Отдел маркетинга» raises them.
- Bank loan: a limit by the division grant and the club value, interest on
  the debt at every season start while it is outstanding, collected at the
  first season start after its term; not enough budget → overdue: a
  penalty and no transfers until it is repaid. «Бухгалтерия» cuts the rate.
- Deals (not buildings — the campus levels are their multipliers): a
  shirt sponsor for 1-3 seasons («Клубный магазин» raises the price; the
  stadium name stays the owner's — it is a Stars cosmetic), a preseason tour (income
  and fans, tired legs in the first rounds; «Клубный отель» cuts its costs,
  «Медиацентр» brings more fans), TV rights sold forward at a discount
  (the season's match income goes to the buyer; «Медиацентр» cuts the
  discount), a season deposit («Бухгалтерия» raises the rate; not while in
  debt), a venture fund (a chance to multiply, else lost; a share of the
  budget at most), a farm club (cheaper loans of footballers, stronger
  academy kids; «Тренировочный центр» makes them stronger still).

Deals are signed in the transfer window for the coming season (unique row
per club, kind and season). Their effects are frozen into the league state
at the season start (`season_start`), played per match (`match_money`) and
paid out when the season is settled (`season_end`) — all inside
manager_service's season flow, so lazily on reads and in the bot's sweep.
"""
import random
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.enums import NotificationType
from app.models.manager_club import ManagerClub, ManagerDeal, ManagerLedger, ManagerLoan, ManagerMerch, ManagerSeason
from app.models.user import User
from app.services.game_config_service import get_config
from app.services.notification_service import notify

DEFAULTS: dict = {
    "enabled": True,
    # Squad: the season grant is grant_pct % of the division budget (the
    # division budget G itself stays the base of every other %) — enough for
    # the XI and most of a pro bench in the first season; up to academy_slots
    # «Академия» cards start; a matchday squad is the XI plus bench_size (23
    # as in UEFA competitions); from each of sub_minutes the starters are
    # tired by tired_pct (same index) % and the coach brings on a fresher one
    # of the same line, one a window, at most subs_max a match (5, as in pro
    # football).
    "grant_pct": 170, "academy_slots": 2, "bench_size": 12, "subs_max": 5,
    "sub_minutes": [60, 65, 70, 75, 80], "tired_pct": [3, 4, 5, 6, 7],
    # A one-off longer transfer window: season key → local "YYYY-MM-DDTHH:MM"
    # it closes at instead of Monday + manager_preseason_hours (never earlier).
    # 2026-W47: the update came on Tuesday — open till an hour before round 1.
    "window_until": {"2026-W47": "2026-11-18T12:00"},
    # «Филиал академии» (manager_filial): opened and built for coins; a
    # «выпуск» every filial_every seasons (filial_every_min with the
    # «Интернат» at its top level) while a contract is free (filial_contracts,
    # +1 per «Интернат» level); a pick of filial_candidates (+1 with the
    # «Скаут-офис»). An alumnus comes at filial_start_age, 1 season = 1 year:
    # peak = the club's division rating + potential 0..filial_potential_max
    # + «Поля» (+1 a level) at an age in filial_peak_age, filial_grow_gap
    # under the peak at the start, a decline of filial_decline per season
    # from filial_decline_age (+1 season per «Спортзал» level), retirement at
    # an age in filial_retire_age; a promotion of the club adds
    # filial_promotion_peak to the peak of an alumnus still growing (never
    # above a release in the new division). The market buys him back at
    # manager_sell_back_pct once a season; other presidents pay
    # filial_min_price_pct..filial_max_price_pct of his value (no dumping),
    # filial_fee_pct of it is burnt, and one pair of clubs trades again only
    # after filial_pair_cooldown_seasons.
    # «Скаутская миссия» (manager_scout): the chief scout's trips by the
    # president's brief. A trip costs scout_trip_pct % of the division's
    # season grant (short, long) — the first of a season is free — and lasts
    # scout_trip_hours; he brings scout_dossiers bot finds (+1 with a strong
    # scout or the club's filial in the region), the rating as a range that
    # narrows with the scout's rarity; a find signs into one of scout_slots
    # places of his own. A young find: peak = division rating +
    # 0..scout_potential_max (+1 with the filial there), scout_grow_gap
    # under it at 16–17; a ready one: scout_ready_gap under the peak at
    # 21–23. A trip may also bring a real «Академия» card of the country on
    # trial (scout_real_pct % short / long, one a season): kept for
    # scout_real_coins coins, declined — gone. Stars (convenience only):
    # scout_rush_stars brings him back now, scout_check_stars shows the exact
    # ratings.
    "legend_seasons": 5, "legend_ticket_pct": 3, "legend_max_pct": 15,
    "derby_enabled": True, "derby_min_meetings": 2, "derby_ticket_pct": 200, "derby_streak": 3,
    "totw_min_matches": 3, "totw_xp": 50,
    "dress_enabled": True, "dress_captain_pct": 2, "dress_captain_calm_pct": 50, "dress_bench_rounds": 3,
    "dress_unrest_pct": 1, "dress_unrest_max_pct": 4, "dress_fav_goals": 3, "dress_boycott_rounds": 3, "dress_boycott_pct": 50,
    # «Сеть скаутов» (manager_scout_net): up to scout_net_max regional scouts on
    # a retainer of scout_net_pct % of the division's grant each, paid at the
    # season start (not enough budget -> he leaves); each sends one dossier a season.
    "scout_net_max": 3, "scout_net_pct": 2,
    # «Аренда молодых» (manager_loans): an alumnus up to loan_max_age goes for a
    # season to another president's club and comes back with +loan_peak_bonus peak.
    "loan_enabled": True, "loan_max_age": 21, "loan_peak_bonus": 2,
    # «Еврокубок» (manager_euro): the 8 strongest clubs of a season, two groups of
    # four, semi-finals and the final at euro_round_hours after the preseason end;
    # prizes % of the division grant: winner, finalist, semi-finalist, group stage.
    # «Стадион по секциям» (manager_stadium): lists in the order vip / fan / roof —
    # the cost (% of the division grant), the build in seasons, the effects.
    # «Тренерский рынок» (manager_coaches): free coaches on the market, the coach's
    # % to every line by his stars (1–5, capped by staff_caps.coach_pct), his wage
    # (% of the hiring division's grant per season by stars), reputation per place
    # above the expected one (by the squads' rating) / title / promotion /
    # relegation, firing = coach_fire_pct % of the wage left, default release fee
    # = wage × seasons left × coach_release_x. Users' careers: licences C/B/A/Pro by
    # seasons coached and reputation, the top division each licence may coach,
    # pay halves under coach_active_pct % of the rounds with his own tactics.
    "coaches_enabled": True, "coach_market_size": 8,
    # Poaching a coach under contract: only in the transfer window and not within
    # coach_poach_lock_days of his signing; the free npc pool covers the clubs left
    # without a real coach plus coach_market_spare, up to coach_market_max.
    "coach_poach_lock_days": 6, "coach_market_spare": 6, "coach_market_max": 80, "coach_star_pct": [1, 2, 3, 4, 5],
    "coach_wage_pct": [1, 2, 3, 4, 6], "coach_rep_place": 4, "coach_rep_title": 8, "coach_rep_up": 5,
    "coach_rep_down": 6, "coach_fire_pct": 50, "coach_release_x": 2, "coach_licence_seasons": [0, 2, 4, 7],
    "coach_licence_rep": [0, 25, 45, 65], "coach_licence_div": [4, 3, 2, 1],
    # A user-coach may buy his next licence for Stars (index = the licence; 0 = not sold).
    "coach_licence_stars": [0, 49, 99, 199], "coach_active_pct": 50,
    "coach_user_wage": [300, 600, 1000, 1500],
    # No coach hired by the season start: the board appoints a weak one for the season —
    # a malus on every line, a wage of coach_auto_wage_pct % of a 1-star ask.
    "coach_auto_pct": -3,
    # «Цель на сезон» in a coach's contract (0 none, 1 top half, 2 promotion / top 3 in the
    # top division, 3 the title): met → reputation + a bonus of a season's wage %, failed →
    # reputation − and he may be fired for free in the next window.
    "coach_goal_rep": 6,
    "coach_goal_bonus_pct": [0, 15, 30, 50],
    # Player bonuses: a goal/assist bonus and a promotion bonus, % of the wage the ranges allow.
    "bonus_goal_max_pct": 5,
    "bonus_promo_max_pct": 50,
    "coach_auto_wage_pct": 60,
    # «Переговоры» (manager_talks): rounds, hours a turn, an npc's patience range,
    # how far he gives in a round (% of the gap), an agent's fee (% of value) range.
    # A turn of a live side (a president, a user) lasts talks_turn_hours; talks_remind_minutes
    # before its end the side is reminded; then the talks expire (the bot's sweep, or a read).
    "talks_rounds": 5, "talks_turn_hours": 3, "talks_remind_minutes": 30, "talks_patience": [3, 5], "talks_concede_pct": 25,
    "talks_agent_fee_pct": [0, 8],
    # Buy vs loan: a loaned footballer's wage +loan_wage_premium_pct; a bought one
    # kept through a season start sells back for sell_back_kept_pct of his value;
    # loaned players count value_loan_pct % in the club value. A star (rating ≥ the
    # division's + star_gap) bought or signed gets a presentation: star_show_pct % of
    # his value as a one-off income and star_show_fans new fans.
    "loan_wage_premium_pct": 50, "sell_back_kept_pct": 70, "value_loan_pct": 20,
    "star_gap": 6, "star_show_pct": 4, "star_show_fans": 300,
    "stadium_enabled": True, "stadium_cost_pct": [15, 10, 25], "stadium_build_seasons": [2, 1, 3],
    "stadium_ticket_pct": [12, 0, 8], "stadium_support_pct": [0, 2, 1],
    "euro_enabled": True, "euro_round_hours": [44, 68, 92, 104, 116], "euro_prizes_pct": [50, 25, 12, 5],
    "scout_enabled": True, "scout_trip_pct": [3, 8], "scout_trip_hours": [24, 72], "scout_dossiers": [2, 3],
    # «Свободные агенты» (manager_free_agents): generated veterans a line, under the division's level.
    "free_agents_enabled": True, "free_agent_per_line": 3, "free_agent_gap": [7, 3], "free_agent_age": [28, 33],
    "free_agent_fee_pct": 40, "free_agent_seasons": 2,
    "scout_slots": 2, "scout_potential_max": 8, "scout_grow_gap": 14, "scout_ready_gap": 3,
    "scout_real_pct": [15, 40], "scout_real_coins": 3000, "scout_rush_stars": 49, "scout_check_stars": 39,
    "filial_enabled": True, "filial_open_coins": 8000,
    "filial_fields_coins": [5000, 10000, 15000], "filial_internat_coins": [5000, 15000],
    "filial_scout_coins": [5000, 15000], "filial_gym_coins": [5000, 15000],
    # Stars (convenience and style only): «Срочный выпуск», «Переброс», «Скаутский отчёт», name, a header skin.
    "filial_rush_stars": 75, "filial_reroll_stars": 75, "filial_report_stars": 50, "filial_name_stars": 99, "filial_skin_stars": 49,
    "filial_every": 4, "filial_every_min": 3, "filial_contracts": 1, "filial_candidates": 2,
    "filial_start_age": 17, "filial_potential_max": 6, "filial_grow_gap": 12, "filial_promotion_peak": 2,
    "filial_peak_age": [25, 28], "filial_decline_age": 30, "filial_decline": 1.5, "filial_retire_age": [33, 37],
    "filial_min_price_pct": 90, "filial_max_price_pct": 300, "filial_fee_pct": 5, "filial_pair_cooldown_seasons": 4,
    # Sponsors: % of G. place_pct = by place (index 0 = champion); rest_pct =
    # any other place that is not relegated; relegated_pct = relegated.
    "sponsors": [
        {"code": "safe", "name": "Надёжный", "emoji": "🛡️", "brand": "Northbay Bank",
         "upfront_pct": 25, "win_pct": 0, "place_pct": [], "rest_pct": 0, "relegated_pct": 0},
        {"code": "bonus", "name": "Бонусный", "emoji": "🎯", "brand": "Volt Energy",
         "upfront_pct": 8, "win_pct": 2.5, "place_pct": [15, 10, 5], "rest_pct": 0, "relegated_pct": 0},
        {"code": "ambitious", "name": "Амбициозный", "emoji": "🚀", "brand": "Rocket Telecom",
         "upfront_pct": 0, "win_pct": 0, "place_pct": [80, 25, 25], "rest_pct": 10, "relegated_pct": 0},
    ],
    "sponsor_marketing_pct_per_level": 2,
    # Bank loan.
    "loan_grant_pct": 100, "loan_value_pct": 30, "loan_min_eur": 100_000, "loan_seasons_max": 3,
    "loan_rate_pct": 12, "loan_rate_cut_per_level": 0.16, "loan_rate_min_pct": 6, "loan_penalty_pct": 10,
    # Club value.
    "value_per_base_level": 300_000, "value_per_fan": 20_000, "value_per_title": 5_000_000,
    # Fans won on tours buy tickets: € per fan per home match (× % of the division).
    "fan_ticket_eur": 100,
    # Fans' merchandise (manager_shop): the club gets merch_eur_pct_per_1000_coins %
    # of its division grant G per 1000 coins the fan burns (the same rate for every
    # item), at most merch_cap_pct % of G a season.
    "merch_eur_pct_per_1000_coins": 0.6, "merch_cap_pct": 30,
    # Shirt sponsor: € per season = base + per «Клубный магазин» level (× % of the
    # division), +% per season beyond the first.
    "kit_base_eur": 300_000, "kit_eur_per_level": 60_000, "kit_long_bonus_pct": 10, "kit_seasons_max": 3,
    "kit_brands": ["Volt Energy", "Northbay Bank", "Pulse Mobile", "Golazo Pizza", "Tempo Watches", "Strike Boots"],
    # Preseason tours: revenue / costs in % of G; tired legs: −fatigue_pct to
    # every line in the first fatigue_rounds rounds.
    "tours": [
        {"code": "europe", "name": "Турне по Европе", "emoji": "🏰", "revenue_pct": 12, "cost_pct": 5,
         "fans": 150, "fatigue_pct": 2, "fatigue_rounds": 2},
        {"code": "usa", "name": "Турне по США", "emoji": "🗽", "revenue_pct": 22, "cost_pct": 9,
         "fans": 400, "fatigue_pct": 4, "fatigue_rounds": 3},
        {"code": "asia", "name": "Турне по Азии", "emoji": "🏯", "revenue_pct": 35, "cost_pct": 14,
         "fans": 900, "fatigue_pct": 6, "fatigue_rounds": 4},
    ],
    "tour_hotel_cut_per_level": 2, "tour_media_fans_pct_per_level": 4,
    # TV rights sold forward: the season's expected match income (draws) minus a discount.
    "tv_discount_pct": 30, "tv_media_cut_per_level": 0.8, "tv_discount_min_pct": 10,
    # Deposit for a season.
    "deposit_rate_pct": 4, "deposit_rate_per_level": 0.12, "deposit_max_budget_pct": 80, "deposit_min_eur": 100_000,
    # Venture fund.
    "venture_win_pct": 40, "venture_multiplier": 3, "venture_max_budget_pct": 20, "venture_min_eur": 100_000,
    # Farm club: fee in % of G, cheaper loans, stronger academy kids.
    "farm_fee_pct": 6, "farm_loan_cut_pct": 30, "farm_kid_rating": 3, "farm_kid_per_training_level": 0.2,
    # Exchange (manager_exchange): shares per club, IPO up to ipo_max_pct, one
    # holder up to holder_max_pct of a club, fee burnt on every trade, IPO
    # money per season up to ipo_season_value_pct % of the club's capitalisation
    # (price × shares_total). ipo_season_cap_pct (% of G) is the old cap, no longer
    # played: G is far below a club's value, so most IPO shares could never sell.
    "exchange_enabled": True, "shares_total": 1000, "ipo_max_pct": 49, "holder_max_pct": 25, "exchange_fee_pct": 2,
    "buyback_premium_pct": 10, "ipo_season_cap_pct": 50, "ipo_season_value_pct": 25, "exchange_spread_pct": 5, "ask_band_pct": 15,
    # Price = the club value without its budget / shares × the form: +price_ppg_pct
    # per point a game above 1.4 (the season), +price_form_pct per point above
    # 1.4 (the last 5 games), within price_min_pct..price_max_pct.
    "price_ppg_pct": 20, "price_form_pct": 10, "price_min_pct": 50, "price_max_pct": 200,
    # Dividends: this % of the season's profit (income − expenses), per share.
    "dividend_pct": 20,
    # Bonds: coupon a season chosen within the range, sold in units; the
    # club owes at most min(G × bond_grant_pct, value × bond_value_pct).
    "bond_rate_min_pct": 4, "bond_rate_max_pct": 25, "bond_unit_eur": 100_000, "bond_grant_pct": 60,
    "bond_value_pct": 20, "bond_seasons_max": 3, "bond_holder_max_pct": 25,
    # Ticket price (% of the base): attendance = 100 − (price − 100) × elasticity
    # (within ticket_attendance_min..max %); home matches give every line
    # (attendance − 100) × ticket_support_pct % (a full stadium pushes, an empty
    # one doesn't); at the season end fans change by (attendance − 100) × ticket_fans_per_pct.
    "ticket_min_pct": 50, "ticket_max_pct": 200, "ticket_elasticity": 0.6, "ticket_attendance_min_pct": 20,
    "ticket_attendance_max_pct": 130, "ticket_support_pct": 0.1, "ticket_fans_per_pct": 20,
    # Injuries: after a match a club's player gets injured with this chance
    # («Медцентр» of «Клубная база» cuts it), misses injury_rounds_min..max
    # rounds; the treatment costs injury_treatment_pct of his value.
    "injury_chance_pct": 8, "injury_rounds_min": 1, "injury_rounds_max": 3, "injury_treatment_pct": 5,
    # The head coach's call on an injury (manager_service.INJURY_CALLS): «ускоренное
    # лечение» costs injury_rush_pct more of his value and brings him back
    # injury_rush_rounds earlier; «через боль» he plays injury_play_drop_pct
    # weaker and each match gets worse with injury_play_worse_pct chance.
    "injury_rush_pct": 5, "injury_rush_rounds": 1, "injury_play_drop_pct": 15, "injury_play_worse_pct": 30,
    # Insurance for a season: the premium in % of G (−insurance_medical_cut_pct
    # per «Медцентр» level, at most −50 %), it pays insurance_cover_pct of treatments.
    "insurance_premium_pct": 3, "insurance_medical_cut_pct": 4, "insurance_cover_pct": 100,
    # «Лучший президент»: clubs shown.
    "rating_size": 20,
    # «Лучший президент» → «Тренер»: points for the coach the president hired
    # (the board's appointee earns none): a point per place above the bottom,
    # over the place the squad promised, a title, a promotion, the season goal met.
    "rating_coach_place_pts": 5, "rating_coach_over_pts": 10, "rating_coach_title_pts": 50,
    "rating_coach_up_pts": 30, "rating_coach_goal_pts": 30,
    # «Первый сезон»: the checklist bonus to the club budget (manager_today).
    "onboarding_bonus_eur": 500_000,
    # «Установка на матч» (manager_events): % on the lines for the next match only, × the injury chance of it.
    "match_plans": [
        {"code": "press", "name": "Высокий прессинг", "emoji": "🔥", "about": "Давим с первой минуты: атака сильнее, но ноги устают",
         "mods": {"GK": 0, "DEF": 0, "MID": 4, "FWD": 4}, "injury_x": 1.5},
        {"code": "bus", "name": "Автобус", "emoji": "🚌", "about": "Все назад: оборона крепче, впереди пусто",
         "mods": {"GK": 3, "DEF": 5, "MID": 0, "FWD": -5}, "injury_x": 1},
        {"code": "rotate", "name": "Ротация", "emoji": "🔄", "about": "Бережём лидеров: чуть слабее, зато без травм",
         "mods": {"GK": -2, "DEF": -2, "MID": -2, "FWD": -2}, "injury_x": 0},
    ],
    # «Кубок менеджеров» (manager_cup): rounds at these hours after the preseason end
    # (Thu–Sun 19:00 and 22:00); prizes = % of the club's division grant by stage
    # (winner, finalist, semi-finalists, quarter-finalists…).
    "cup_enabled": True, "cup_min_clubs": 4,
    "cup_round_hours": [43, 46, 67, 70, 91, 94, 115, 118],
    "cup_prizes_pct": [40, 20, 10, 5],
    # Friendlies (manager_cup.friendly): a club may call this many a day.
    "friendly_per_day": 3,
    # «Аналитика Pro» (manager_perks, Stars, 0 = not sold): the next opponent's breakdown,
    # share price alerts (a move of price_alert_pct % or more after a round), the best
    # sponsor signed for a forgetful club and a reminder remind_hours before the window closes.
    "analytics_stars": 129, "analytics_days": 30, "price_alert_pct": 8, "remind_hours": 24,
    # «Штаб президента» (manager_staff): club jobs for the owner's «Жители города».
    # Places by division (top first); the effect by the resident's rarity; the
    # wage a season in % of the division grant; caps together with «Клубная база».
    "staff_slots": [10, 9, 8, 7, 6, 5, 4, 4],
    "staff_effects": {
        "coach": {"common": 1, "rare": 2, "epic": 3, "legendary": 4},
        "physio": {"common": 10, "rare": 20, "epic": 30, "legendary": 40},
        "marketing": {"common": 4, "rare": 8, "epic": 12, "legendary": 18},
        "scout": {"common": 5, "rare": 10, "epic": 15, "legendary": 20},
        "press": {"common": 25, "rare": 50, "epic": 75, "legendary": 100},
        # the finance director: percentage points off the bank loan rate (half of it on deposits)
        "finance": {"common": 1, "rare": 2, "epic": 3, "legendary": 4},
        # the academy director: rating points to the academy kids on empty places
        "academy": {"common": 2, "rare": 4, "epic": 6, "legendary": 8},
        # the stadium director: % to every line at home
        "stadium": {"common": 1, "rare": 1, "epic": 2, "legendary": 3},
        # the head of transport: % to every line away (plus the fleet's)
        "transport": {"common": 1, "rare": 1, "epic": 2, "legendary": 2},
        # how many replacements the sporting director brings for each need
        "director": {"common": 1, "rare": 2, "epic": 3, "legendary": 4},
    },
    # «Конфликты в штабе» (manager_conflicts, a «События клуба» event): after these
    # rounds, when both roles of a template are hired, they argue and the president decides.
    "conflict_rounds": [4, 10],
    "staff_conflicts": [
        {"code": "conflict_injury", "roles": ["physio", "coach"], "emoji": "🩺", "title": "Врач против тренера",
         "text": "{physio} не пускает лидера на поле после ушиба, {coach} требует его в старт: «Это ключевой матч!»",
         "options": [{"code": "physio", "label": "Прав врач — пусть восстановится", "form_pct": -1, "form_rounds": 1, "fans": -50},
                     {"code": "coach", "label": "Прав тренер — играем", "form_pct": 3, "form_rounds": 1, "money_pct": -2}]},
        {"code": "conflict_money", "roles": ["finance", "marketing"], "emoji": "💼", "title": "Финансист против маркетолога",
         "text": "{marketing} хочет потратить деньги на рекламу с игроками, {finance} — сэкономить.",
         "options": [{"code": "marketing", "label": "Рекламная кампания", "money_pct": -2, "fans": 350},
                     {"code": "finance", "label": "Экономим", "money_pct": 2, "fans": -100}]},
        {"code": "conflict_academy", "roles": ["academy", "director"], "emoji": "🌱", "title": "Академия против спортивного директора",
         "text": "{academy} просит место в составе для воспитанника, {director} нашёл опытного игрока в аренду.",
         "options": [{"code": "academy", "label": "Даём шанс воспитаннику", "fans": 250, "form_pct": -1, "form_rounds": 1},
                     {"code": "director", "label": "Берём опытного", "money_pct": -2, "form_pct": 2, "form_rounds": 1}]},
        {"code": "conflict_youth", "roles": ["scout", "coach"], "emoji": "🔭", "title": "Скаут против тренера",
         "text": "{scout} нашёл молодого таланта и просит дать ему матч, {coach} не хочет рисковать результатом.",
         "options": [{"code": "scout", "label": "Дать шанс молодому", "form_pct": -1, "form_rounds": 1, "fans": 200},
                     {"code": "coach", "label": "Играют проверенные", "form_pct": 2, "form_rounds": 1}]},
        {"code": "conflict_press", "roles": ["press", "coach"], "emoji": "🎙", "title": "Пресс-атташе против тренера",
         "text": "{press} устроил открытую тренировку для журналистов, {coach} возмущён: «Соперник всё увидит!»",
         "options": [{"code": "press", "label": "Открытая тренировка", "fans": 300, "form_pct": -1, "form_rounds": 1},
                     {"code": "coach", "label": "Закрыть тренировку", "form_pct": 2, "form_rounds": 1, "fans": -50}]},
        {"code": "conflict_trip", "roles": ["transport", "physio"], "emoji": "🚌", "title": "Транспорт против врача",
         "text": "{transport} предлагает ехать на выезд ночью, чтобы сэкономить на отеле, {physio} против: игроки не выспятся.",
         "options": [{"code": "transport", "label": "Едем ночью", "money_pct": 2, "form_pct": -2, "form_rounds": 1},
                     {"code": "physio", "label": "Ночуем в отеле", "money_pct": -1, "form_pct": 1, "form_rounds": 1}]},
    ],
    # «Бюджет сезона» (manager_budget): the president splits the season's money by
    # articles (ledger kinds); spending an article more than `budget_tolerance_pct` over
    # its plan costs `budget_fans_penalty` fans, a season inside every article pays
    # `budget_bonus_pct` % of the unspent plan (capped at `budget_bonus_max_pct` % of the grant).
    "budget_articles": [
        {"code": "wages", "name": "Зарплаты", "emoji": "💼", "kinds": ["wages", "staff_wages"]},
        {"code": "transfers", "name": "Трансферы и аренды", "emoji": "🔁", "kinds": ["transfer_out", "npc_buy", "npc_loan"]},
        {"code": "club", "name": "Клуб и матчдей", "emoji": "🏟", "kinds": ["injury", "insurance", "tour_cost", "farm", "event_out",
                                                                    "fleet", "fleet_upkeep", "staff_order"]},
    ],
    # «Транспортный департамент» (manager_staff): vehicles bought for club euros
    # (`price_pct` of the division grant), `upkeep_pct` a season, `away_pct` to every
    # line away, `injury_pct` off the injury chance — they work with a head of transport.
    "fleet": {
        "bus": [
            {"code": "minibus", "name": "Микроавтобус", "emoji": "🚐", "price_pct": 5, "upkeep_pct": 1, "away_pct": 1, "injury_pct": 0},
            {"code": "coach_bus", "name": "Клубный автобус", "emoji": "🚌", "price_pct": 12, "upkeep_pct": 2, "away_pct": 2, "injury_pct": 0},
            {"code": "liner", "name": "Люкс-лайнер", "emoji": "🚍", "price_pct": 25, "upkeep_pct": 3, "away_pct": 3, "injury_pct": 5},
        ],
        "plane": [
            {"code": "charter", "name": "Чартерный самолёт", "emoji": "🛩", "price_pct": 20, "upkeep_pct": 4, "away_pct": 1, "injury_pct": 10},
            {"code": "jet", "name": "Клубный джет", "emoji": "✈️", "price_pct": 45, "upkeep_pct": 6, "away_pct": 2, "injury_pct": 20},
        ],
    },
    # «Поручения» of the staff: once a season per department, `cost_pct` of the grant;
    # `fans`, `form_pct` for `form_rounds` (in a running league), `heal` injured back now.
    "staff_orders": {
        "coach": {"emoji": "🏕", "title": "Тренировочный сбор", "about": "Команда в тонусе на ближайшие туры",
                  "cost_pct": 3, "form_pct": 3, "form_rounds": 2},
        "physio": {"emoji": "💉", "title": "Ускоренное лечение", "about": "Травмированный игрок сразу возвращается в строй",
                   "cost_pct": 3, "heal": 1},
        "marketing": {"emoji": "🎉", "title": "Промо-акция", "about": "Реклама в городе — новые болельщики", "cost_pct": 2, "fans": 400},
        "press": {"emoji": "📸", "title": "Медиа-день", "about": "Интервью и съёмки с игроками", "cost_pct": 1, "fans": 150},
        "stadium": {"emoji": "🏟", "title": "День открытых дверей", "about": "Экскурсии по стадиону для горожан", "cost_pct": 2, "fans": 300},
        "academy": {"emoji": "🌱", "title": "Турнир академии", "about": "Воспитанники играют на главной арене",
                    "cost_pct": 1, "fans": 150, "form_pct": 1, "form_rounds": 1},
        "transport": {"emoji": "🛫", "title": "Чартер на выезд", "about": "Команда летит на ближайший выезд без усталости",
                      "cost_pct": 3, "form_pct": 2, "form_rounds": 1},
    },
    "budget_tolerance_pct": 10, "budget_fans_penalty": 150, "budget_bonus_pct": 10, "budget_bonus_max_pct": 5,
    # «Стиль управления»: decisions made by the president himself vs the assistant in a
    # season; at its end a club with `hands_on_min` decisions or more gets up to
    # `hands_on_fans` fans and `hands_on_bonus_pct` % of the grant — by the share made by hand.
    "hands_on_min": 5, "hands_on_fans": 300, "hands_on_bonus_pct": 3,
    # «Достижения президента» (manager_budget): claimed once, the reward = % of the grant.
    "president_achievements": [
        {"code": "first_profit", "emoji": "📈", "name": "Первая прибыль", "about": "Закончи сезон в плюсе", "goal": 1, "reward_pct": 3},
        {"code": "profit_3", "emoji": "💰", "name": "Три сезона в плюс", "about": "Три прибыльных сезона", "goal": 3, "reward_pct": 8},
        {"code": "no_loan", "emoji": "🛡", "name": "Без долгов", "about": "Сыграй 3 сезона и ни разу не возьми кредит", "goal": 3, "reward_pct": 6},
        {"code": "ipo", "emoji": "🔔", "name": "Звонок на бирже", "about": "Выведи клуб на IPO", "goal": 1, "reward_pct": 5},
        {"code": "budget_keeper", "emoji": "📒", "name": "Бюджет под контролем", "about": "Уложись в план бюджета 3 сезона", "goal": 3, "reward_pct": 8},
        {"code": "hands_on", "emoji": "✋", "name": "Сам себе помощник", "about": "Сезон, где все решения принял сам (от 5)", "goal": 1, "reward_pct": 4},
        {"code": "full_staff", "emoji": "👥", "name": "Полный штаб", "about": "Займи все места в штабе клуба", "goal": 1, "reward_pct": 3},
        {"code": "promotion", "emoji": "⬆️", "name": "Вверх по лестнице", "about": "Выйди в дивизион выше", "goal": 1, "reward_pct": 5},
        {"code": "investor", "emoji": "🏦", "name": "Инвестор", "about": "Получи депозит с процентами или доход венчура", "goal": 1, "reward_pct": 3},
        {"code": "big_sale", "emoji": "🤑", "name": "Сделка века", "about": "Продай игрока за 1 млн € или дороже", "goal": 1000000, "reward_pct": 5},
    ],
    "staff_wage_pct": {"common": 1, "rare": 2, "epic": 3, "legendary": 5},
    "staff_caps": {"matchday_pct": 40, "discount_pct": 40, "injury_pct": 80, "coach_pct": 5, "scout_pct": 30,
                   "away_pct": 6, "stadium_pct": 4, "academy_pts": 10, "finance_pts": 5},
    # The VIP staff for Stars: «Помощник» (manager_assistant; «Аналитик» = analytics_*),
    # both at once, the one-time free week of the assistant, the report size,
    # what the assistant may spend in a window by default (% of the division grant).
    "assistant_stars": 149, "assistant_days": 30, "staff_bundle_stars": 229, "assistant_trial_days": 7,
    "assistant_log_size": 30, "assistant_limit_pct": 25, "assistant_hours": 3,
    # Skins of the VIP staff, the president's cars and office rooms (coins or Stars,
    # both 0 = free default); `art` draws them in the app.
    "staff_items": [
        {"code": "skin_assistant_classic", "kind": "skin", "role": "assistant", "name": "Деловой костюм", "about": "Строгий тёмный костюм",
         "art": {"skin": "#f1c7a5", "hair": "#3b2416", "hair_style": "bun", "outfit": "#1f2a44", "accent": "#c6e63a"}, "coins": 0, "stars": 0},
        {"code": "skin_assistant_red", "kind": "skin", "role": "assistant", "name": "Красное платье", "about": "Вечерний приём у спонсора",
         "art": {"skin": "#e9b892", "hair": "#111111", "hair_style": "long", "outfit": "#b3122e", "accent": "#f5d06f"}, "coins": 0, "stars": 79},
        {"code": "skin_assistant_blonde", "kind": "skin", "role": "assistant", "name": "Блонд и жемчуг", "about": "Светлый жакет и жемчужные серьги",
         "art": {"skin": "#f6d2b8", "hair": "#e8c46a", "hair_style": "bob", "outfit": "#f2ede4", "accent": "#d9d2c3"}, "coins": 0, "stars": 99},
        {"code": "skin_assistant_tech", "kind": "skin", "role": "assistant", "name": "Неон-тех", "about": "Гарнитура и неоновый жакет",
         "art": {"skin": "#c98c64", "hair": "#6a2bd1", "hair_style": "pony", "outfit": "#0e1b2c", "accent": "#00e5ff"}, "coins": 0, "stars": 129},
        {"code": "skin_assistant_gold", "kind": "skin", "role": "assistant", "name": "Золотой сезон", "about": "Для президента-чемпиона",
         "art": {"skin": "#8d5a3b", "hair": "#2a1a10", "hair_style": "curls", "outfit": "#141414", "accent": "#f2c14e"}, "coins": 0, "stars": 199},
        {"code": "skin_analyst_classic", "kind": "skin", "role": "analyst", "name": "Ноутбук и кофе", "about": "Худи и вечный дедлайн",
         "art": {"skin": "#f0c6a0", "hair": "#4a3426", "hair_style": "short", "outfit": "#33475b", "accent": "#7fd1ff", "glasses": True}, "coins": 0, "stars": 0},
        {"code": "skin_analyst_board", "kind": "skin", "role": "analyst", "name": "Тактическая доска", "about": "Рубашка, маркер и схемы",
         "art": {"skin": "#d9a37c", "hair": "#1d1d1d", "hair_style": "side", "outfit": "#eef1f5", "accent": "#1565c0", "glasses": True}, "coins": 0, "stars": 79},
        {"code": "skin_analyst_data", "kind": "skin", "role": "analyst", "name": "Дата-центр", "about": "Очки с графиками и светящийся планшет",
         "art": {"skin": "#a66b48", "hair": "#c0c0c0", "hair_style": "short", "outfit": "#0b2e2a", "accent": "#3dffa8", "glasses": True}, "coins": 0, "stars": 99},
        {"code": "skin_analyst_tablet", "kind": "skin", "role": "analyst", "name": "Тренировочная база", "about": "Клубный костюм и планшет у поля",
         "art": {"skin": "#d9a37c", "hair": "#2a1a10", "hair_style": "short", "outfit": "#1c1f22", "accent": "#2ecc71"}, "coins": 0, "stars": 89},
        {"code": "skin_analyst_scout", "kind": "skin", "role": "analyst", "name": "Главный скаут", "about": "Пиджак, закат и тепловая карта",
         "art": {"skin": "#e0b08a", "hair": "#8a5a2b", "hair_style": "side", "outfit": "#2b2b30", "accent": "#ff7a3d"}, "coins": 0, "stars": 129},
        {"code": "skin_analyst_boardroom", "kind": "skin", "role": "analyst", "name": "Ложа директоров", "about": "Галстук, очки и вид на поле",
         "art": {"skin": "#f0c6a0", "hair": "#3b2416", "hair_style": "side", "outfit": "#1a2540", "accent": "#1f8a7a", "glasses": True}, "coins": 0, "stars": 149},
        {"code": "car_hatch", "kind": "car", "name": "Городской хэтчбек", "about": "Скромно, но со вкусом",
         "art": {"body": "#9aa4b1", "shape": "hatch"}, "coins": 0, "stars": 0},
        {"code": "car_sedan", "kind": "car", "name": "Бизнес-седан", "about": "Чёрный седан с водителем",
         "art": {"body": "#1b1f27", "shape": "sedan"}, "coins": 15000, "stars": 0},
        {"code": "car_suv", "kind": "car", "name": "Внедорожник клуба", "about": "Большой и надёжный",
         "art": {"body": "#1f8a4c", "shape": "suv"}, "coins": 30000, "stars": 0},
        {"code": "car_sport", "kind": "car", "name": "Спорткар", "about": "Президент приезжает первым",
         "art": {"body": "#c62828", "shape": "sport"}, "coins": 0, "stars": 149},
        {"code": "car_limo", "kind": "car", "name": "Лимузин", "about": "Для финала кубка",
         "art": {"body": "#f5f5f5", "shape": "limo"}, "coins": 0, "stars": 249},
        {"code": "room_basic", "kind": "room", "name": "Кабинет у раздевалки", "about": "Стол, шарф и кофемашина",
         "art": {"wall": "#20303f", "floor": "#3a2c22", "window": "#88a9c3"}, "coins": 0, "stars": 0},
        {"code": "room_glass", "kind": "room", "name": "Стеклянный офис", "about": "Вид на поле",
         "art": {"wall": "#0f2236", "floor": "#2b3542", "window": "#3fae6a"}, "coins": 20000, "stars": 0},
        {"code": "room_classic", "kind": "room", "name": "Кабинет с трофеями", "about": "Дерево, кожа и витрина кубков",
         "art": {"wall": "#3b1f14", "floor": "#24140d", "window": "#d9a441"}, "coins": 0, "stars": 99},
        {"code": "room_penthouse", "kind": "room", "name": "Пентхаус над стадионом", "about": "Ночной город и огни стадиона",
         "art": {"wall": "#0b0b1a", "floor": "#14142b", "window": "#6a5cff"}, "coins": 0, "stars": 199},
    ],
    # «Пресс-конференция» (manager_press, a «События клуба» event): after these rounds,
    # a question by the last result; options as events (money_pct, fans, form).
    "press_rounds": [2, 5, 9, 13],
    "press_questions": [
        {"code": "press_win", "when": "win", "emoji": "🎙", "title": "Пресс-конференция: победа",
         "text": "Журналисты спрашивают: это начало чемпионской гонки?",
         "options": [{"code": "bold", "label": "Да, мы идём за титулом!", "fans": 300, "form_pct": -1, "form_rounds": 1},
                     {"code": "calm", "label": "Это только один матч", "form_pct": 2, "form_rounds": 2},
                     {"code": "team", "label": "Хвалю команду и болельщиков", "fans": 150, "form_pct": 1, "form_rounds": 2}]},
        {"code": "press_draw", "when": "draw", "emoji": "🎙", "title": "Пресс-конференция: ничья",
         "text": "Соседи по таблице уходят вперёд. Что скажете?",
         "options": [{"code": "ref", "label": "Судья украл у нас победу", "fans": 200, "money_pct": -1},
                     {"code": "work", "label": "Будем работать, впереди длинный сезон", "form_pct": 1, "form_rounds": 2},
                     {"code": "young", "label": "Дам шанс молодым в следующем туре", "form_pct": 1, "form_rounds": 1, "fans": 100}]},
        {"code": "press_loss", "when": "loss", "emoji": "🎙", "title": "Пресс-конференция: поражение",
         "text": "Болельщики свистели после матча. Кто виноват?",
         "options": [{"code": "me", "label": "Это моя ответственность", "fans": 100, "form_pct": 2, "form_rounds": 2},
                     {"code": "players", "label": "Игроки не выполнили установку", "form_pct": -2, "form_rounds": 2, "fans": 50},
                     {"code": "promise", "label": "Обещаю усиление — купим игрока", "fans": 250, "money_pct": -2}]},
    ],
    # «События клуба»: after these rounds of the season an event comes (one each).
    "event_rounds": [3, 7, 11],
    # Options: money_pct = % of the division grant (+ income, − expense), fans, form_pct for form_rounds next rounds.
    "events": [
        {"code": "raise", "emoji": "💰", "title": "Звезда просит прибавку",
         "text": "Лидер команды намекает агенту, что в другом клубе ему заплатят больше.",
         "options": [{"code": "pay", "label": "Поднять зарплату", "money_pct": -4, "form_pct": 3, "form_rounds": 3},
                     {"code": "refuse", "label": "Отказать", "form_pct": -2, "form_rounds": 2}]},
        {"code": "prices", "emoji": "📣", "title": "Фанаты недовольны ценами",
         "text": "Ультрас вывесили баннер про дорогие билеты и грозят бойкотом.",
         "options": [{"code": "discount", "label": "Раздать билеты на матч", "money_pct": -2, "fans": 300, "form_pct": 1, "form_rounds": 1},
                     {"code": "ignore", "label": "Не обращать внимания", "fans": -200}]},
        {"code": "shoot", "emoji": "🎬", "title": "Рекламная съёмка",
         "text": "Спонсор хочет снять ролик с игроками прямо перед матчем.",
         "options": [{"code": "yes", "label": "Согласиться", "money_pct": 5, "form_pct": -2, "form_rounds": 2},
                     {"code": "no", "label": "Отказать — сначала футбол"}]},
        {"code": "press", "emoji": "🎙️", "title": "Пресс-конференция",
         "text": "Журналист спрашивает про следующего соперника.",
         "options": [{"code": "respect", "label": "Похвалить соперника", "form_pct": 1, "form_rounds": 2},
                     {"code": "provoke", "label": "Задеть соперника", "fans": 250, "form_pct": -1, "form_rounds": 1}]},
        {"code": "camp", "emoji": "⛺", "title": "Тренировочный сбор",
         "text": "Тренеры предлагают выездной сбор посреди сезона.",
         "options": [{"code": "go", "label": "Провести сбор", "money_pct": -3, "form_pct": 3, "form_rounds": 3},
                     {"code": "rest", "label": "Дать отдохнуть"}]},
        {"code": "charity", "emoji": "❤️", "title": "Благотворительный матч",
         "text": "Город просит сыграть товарищеский матч в пользу детской больницы.",
         "options": [{"code": "play", "label": "Сыграть", "fans": 400, "form_pct": -1, "form_rounds": 1},
                     {"code": "decline", "label": "Отказаться", "fans": -100}]},
    ],
}

DEAL_KINDS = ("sponsor", "kit", "tour", "tv", "deposit", "venture", "farm", "insurance")

# Report lines: kind → (group, label). Groups: income, expense, finance.
KINDS: dict[str, tuple[str, str]] = {
    "grant": ("income", "Грант и «Клубная база»"),
    "match": ("income", "Доход за матчи"),
    "tickets": ("income", "Билеты"),
    "prize": ("income", "Призовые"),
    "promotion": ("income", "Бонус за повышение"),
    "parachute": ("income", "Компенсация за вылет"),
    "merch": ("income", "Мерч болельщиков"),
    "transfer_in": ("income", "Продажа игроков"),
    "npc_sale": ("income", "Продажа футболистов"),
    "sponsor": ("income", "Спонсор"),
    "kit": ("income", "Спонсор на форме"),
    "tour": ("income", "Турне"),
    "tv": ("income", "ТВ-права"),
    "wages": ("expense", "Зарплаты"),
    "transfer_out": ("expense", "Покупка игроков"),
    "npc_buy": ("expense", "Покупка футболистов"),
    "npc_loan": ("expense", "Аренда футболистов"),
    "tour_cost": ("expense", "Расходы на турне"),
    "farm": ("expense", "Фарм-клуб"),
    "injury": ("expense", "Лечение травм"),
    "insurance": ("expense", "Страховка игроков"),
    "insurance_in": ("income", "Страховые выплаты"),
    "loan_in": ("finance", "Кредит банка"),
    "loan_repay": ("finance", "Погашение кредита"),
    "deposit_out": ("finance", "Вклад на депозит"),
    "deposit_in": ("finance", "Депозит с процентами"),
    "venture_out": ("finance", "Венчурный фонд"),
    "venture_in": ("finance", "Доход венчура"),
    "ipo": ("finance", "Продажа акций (IPO)"),
    "buyback": ("finance", "Выкуп своих акций"),
    "shares_buy": ("finance", "Покупка акций"),
    "shares_sell": ("finance", "Продажа акций"),
    "dividend_in": ("income", "Дивиденды"),
    "dividend_out": ("expense", "Дивиденды акционерам"),
    "bond_in": ("finance", "Облигации клуба"),
    "bond_buy": ("finance", "Покупка облигаций"),
    "coupon_in": ("income", "Купоны облигаций"),
    "coupon_out": ("expense", "Купоны по облигациям"),
    "bond_back": ("finance", "Погашение облигаций (получено)"),
    "bond_repay": ("finance", "Погашение своих облигаций"),
    "onboarding": ("income", "Бонус первого сезона"),
    "event_in": ("income", "События клуба"),
    "cup": ("income", "Кубок менеджеров"),
    "event_out": ("expense", "События клуба"),
    "staff_wages": ("expense", "Зарплаты штаба"),
    "coach_wages": ("expense", "Зарплата главного тренера"),
    "coach_bonus": ("expense", "Премии тренера"),
    "coach_signing": ("expense", "Подъёмные тренеру"),
    "coach_fire": ("expense", "Неустойка тренеру"),
    "coach_release": ("expense", "Отступные за тренера"),
    "coach_sold": ("income", "Отступные за нашего тренера"),
    "agent_fee": ("expense", "Подъёмные и комиссия агента"),
    "free_agent": ("expense", "Свободные агенты"),
    "bonuses": ("expense", "Бонусы игроков"),
    "presentation": ("income", "Презентация звезды"),
    "fleet": ("expense", "Транспорт клуба"),
    "fleet_upkeep": ("expense", "Содержание транспорта"),
    "staff_order": ("expense", "Поручения штаба"),
    "scout_trip": ("expense", "Скаутские поездки"),
    "scout_net": ("expense", "Сеть скаутов"),
    "euro": ("income", "Еврокубок"),
    "stadium_build": ("expense", "Стройка стадиона"),
    "budget_bonus": ("income", "Бонус за бюджет сезона"),
    "hands_on": ("income", "Бонус ручного управления"),
    "achievement": ("income", "Достижения президента"),
}
REPORT_SEASONS = 6


def cfg(config) -> dict:
    stored = getattr(config, "manager_finance", None) or {}
    return {**DEFAULTS, **{k: v for k, v in stored.items() if k in DEFAULTS}}


def _num(value, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def validate(raw: dict) -> dict:
    """Admin input: known keys only, numbers non-negative, lists of objects
    for sponsors / tours."""
    out = {}
    for key, value in (raw or {}).items():
        if key not in DEFAULTS:
            raise ValueError(f"неизвестный параметр «{key}»")
        default = DEFAULTS[key]
        if isinstance(default, bool):
            out[key] = bool(value)
        elif isinstance(default, (int, float)):
            number = _num(value, -1)
            if number < 0:
                raise ValueError(f"{key}: нужно неотрицательное число")
            out[key] = number if isinstance(value, float) and not number.is_integer() else int(number)
        elif key in ("sponsors", "tours"):
            if not isinstance(value, list) or not 1 <= len(value) <= 6 or not all(isinstance(x, dict) and x.get("code") for x in value):
                raise ValueError(f"{key}: нужен список из 1–6 объектов с code")
            out[key] = value
        elif key in ("match_plans", "events"):
            if not isinstance(value, list) or not value or not all(isinstance(x, dict) and x.get("code") for x in value):
                raise ValueError(f"{key}: нужен список объектов с code")
            out[key] = value
        elif key in ("cup_round_hours", "cup_prizes_pct", "euro_round_hours", "euro_prizes_pct", "stadium_cost_pct",
                     "stadium_build_seasons", "stadium_ticket_pct", "stadium_support_pct", "sub_minutes", "tired_pct", "filial_fields_coins",
                     "filial_internat_coins", "filial_scout_coins", "filial_gym_coins", "filial_peak_age", "filial_retire_age",
                     "scout_trip_pct", "scout_trip_hours", "scout_dossiers", "scout_real_pct",
                     "coach_star_pct", "coach_wage_pct", "coach_licence_seasons", "coach_licence_rep", "coach_licence_div", "coach_licence_stars",
                     "coach_user_wage", "talks_patience", "talks_agent_fee_pct", "coach_goal_bonus_pct",
                     "free_agent_gap", "free_agent_age"):
            if not isinstance(value, list) or not value or not all(isinstance(x, (int, float)) and x >= 0 for x in value):
                raise ValueError(f"{key}: нужен список неотрицательных чисел")
            out[key] = value
        elif key == "event_rounds":
            if not isinstance(value, list) or not all(isinstance(x, int) and x > 0 for x in value):
                raise ValueError("event_rounds: нужен список номеров туров")
            out[key] = sorted(set(value))
        elif key == "window_until":
            if not isinstance(value, dict):
                raise ValueError("window_until: нужен объект {\"2026-W47\": \"2026-11-18T12:00\"}")
            for k, v in value.items():
                try:
                    datetime.fromisoformat(str(v))
                except ValueError:
                    raise ValueError(f"window_until: «{v}» — не дата YYYY-MM-DDTHH:MM") from None
            out[key] = {str(k): str(v) for k, v in value.items()}
        elif key == "kit_brands":
            if not isinstance(value, list) or not value:
                raise ValueError("kit_brands: нужен список названий")
            out[key] = [str(x)[:24] for x in value]
    return out


# --- seasons -------------------------------------------------------------------------------

def shift_key(key: str, weeks: int) -> str:
    year, week = key.split("-W")
    day = date.fromisocalendar(int(year), int(week), 1) + timedelta(weeks=weeks)
    y, w, _ = day.isocalendar()
    return f"{y}-W{w:02d}"


def keys_from(key: str, seasons: int) -> list[str]:
    return [shift_key(key, i) for i in range(max(1, seasons))]


async def upcoming_key(db: AsyncSession, now: datetime) -> str:
    """The season a club out of play prepares for: this week's, unless it has
    already started (then next week's)."""
    from app.services import manager_service as ms

    key = ms.season_key(now)
    return shift_key(key, 1) if await db.get(ManagerSeason, key) is not None else key


async def club_key(db: AsyncSession, club: ManagerClub, now: Optional[datetime] = None) -> str:
    """The season money of this moment belongs to: the league's while it
    runs, the coming one otherwise."""
    from app.services import manager_service as ms
    from app.models.manager_club import ManagerLeague

    if club.league_id:
        row = (await db.execute(
            select(ManagerLeague.season_key, ManagerLeague.status).where(ManagerLeague.id == club.league_id)
        )).first()
        if row is not None and row.status == "active":
            return row.season_key
    return await upcoming_key(db, now or datetime.now(timezone.utc))


# --- money -------------------------------------------------------------------------------------

async def book(
    db: AsyncSession, club: ManagerClub, kind: str, amount: int, key: str, ref: Optional[str] = None, note: Optional[str] = None,
) -> bool:
    """Changes the (locked) club's budget and journals it. With `ref` the
    entry happens once per club; False = it already did."""
    amount = int(amount)
    if ref is not None:
        exists = (await db.execute(
            select(ManagerLedger.id).where(ManagerLedger.club_id == club.id, ManagerLedger.ref == ref)
        )).first()
        if exists is not None:
            return False
    if amount == 0 and ref is None:
        return True
    club.budget += amount
    db.add(ManagerLedger(club_id=club.id, season_key=key, kind=kind, amount=amount, ref=ref, note=(note or None) and note[:120]))
    return True


def grant_of(division: int, config) -> int:
    from app.services import manager_service as ms

    return ms._pick(config.manager_division_budget, division - 1, 2_000_000)


def _division_pct(division: int, config) -> int:
    from app.services import manager_service as ms

    return ms._pct(config.manager_division_income_pct, division)


def _share(grant: int, pct) -> int:
    from app.services import manager_service as ms

    return ms._nice(grant * _num(pct) / 100)


def _lvl(snap: dict, code: str) -> int:
    return int((snap or {}).get(code, 0) or 0)


def sponsor_terms(club: ManagerClub, snap: dict, config) -> list[dict]:
    f = cfg(config)
    grant = grant_of(club.division, config)
    boost = 100 + _num(f["sponsor_marketing_pct_per_level"]) * _lvl(snap, "marketing")
    out = []
    for s in f["sponsors"]:
        def eur(pct) -> int:
            return _share(grant, _num(pct) * boost / 100)

        out.append({
            "code": str(s["code"]), "name": str(s.get("name") or s["code"]), "emoji": str(s.get("emoji") or "🤝"),
            "brand": str(s.get("brand") or ""), "upfront": eur(s.get("upfront_pct")), "per_win": eur(s.get("win_pct")),
            "places": [eur(p) for p in (s.get("place_pct") or [])], "rest": eur(s.get("rest_pct")),
            "relegated": eur(s.get("relegated_pct")),
        })
    return out


def loan_rate_bp(snap: dict, config) -> int:
    f = cfg(config)
    rate = max(_num(f["loan_rate_min_pct"]), _num(f["loan_rate_pct"]) - _num(f["loan_rate_cut_per_level"]) * _lvl(snap, "accounting"))
    rate = max(1.0, rate - _num((snap or {}).get("finance_pts")))  # the staff's finance director
    return int(round(rate * 100))


def deposit_rate_bp(snap: dict, config) -> int:
    f = cfg(config)
    rate = _num(f["deposit_rate_pct"]) + _num(f["deposit_rate_per_level"]) * _lvl(snap, "accounting")
    return int(round((rate + _num((snap or {}).get("finance_pts")) / 2) * 100))


def tv_discount_pct(snap: dict, config) -> float:
    f = cfg(config)
    return max(_num(f["tv_discount_min_pct"]), _num(f["tv_discount_pct"]) - _num(f["tv_media_cut_per_level"]) * _lvl(snap, "media"))


def tv_estimate(division: int, config) -> int:
    from app.services import manager_service as ms

    return ms.rounds_of(config) * config.manager_income_draw * _division_pct(division, config) // 100


def kit_price(division: int, snap: dict, seasons: int, config) -> int:
    """€ per season, frozen when signed."""
    from app.services import manager_service as ms

    f = cfg(config)
    base = (int(_num(f["kit_base_eur"])) + int(_num(f["kit_eur_per_level"])) * _lvl(snap, "shop")) * _division_pct(division, config) // 100
    return ms._nice(base * (100 + _num(f["kit_long_bonus_pct"]) * (seasons - 1)) / 100)


def tour_terms(division: int, snap: dict, config) -> list[dict]:
    f = cfg(config)
    grant = grant_of(division, config)
    hotel_cut = min(90.0, _num(f["tour_hotel_cut_per_level"]) * _lvl(snap, "hotel"))
    fans_boost = 100 + _num(f["tour_media_fans_pct_per_level"]) * _lvl(snap, "media")
    out = []
    for t in f["tours"]:
        cost = _share(grant, _num(t.get("cost_pct")) * (100 - hotel_cut) / 100)
        cost = cost * (100 - int(snap.get("villa_tour_pct", 0))) // 100  # «Моя вилла»: own transport
        out.append({
            "code": str(t["code"]), "name": str(t.get("name") or t["code"]), "emoji": str(t.get("emoji") or "✈️"),
            "revenue": _share(grant, t.get("revenue_pct")), "cost": cost, "fans": int(_num(t.get("fans")) * fans_boost / 100),
            "fatigue_pct": _num(t.get("fatigue_pct")), "fatigue_rounds": int(_num(t.get("fatigue_rounds"))),
        })
    return out


def farm_terms(division: int, snap: dict, config) -> dict:
    f = cfg(config)
    return {
        "fee": _share(grant_of(division, config), f["farm_fee_pct"]), "loan_cut_pct": int(_num(f["farm_loan_cut_pct"])),
        "kid_bonus": int(round(_num(f["farm_kid_rating"]) + _num(f["farm_kid_per_training_level"]) * _lvl(snap, "training"))),
    }


# --- club value & loans ------------------------------------------------------------------------

async def fans_of(db: AsyncSession, club: ManagerClub) -> int:
    buyers = (await db.execute(
        select(func.count(func.distinct(ManagerMerch.user_id))).where(ManagerMerch.club_id == club.id)
    )).scalar_one()
    # The town's population cheers for its owner's club (town_service.town_fans);
    # imported here — town_service reads the manager tables.
    from app.services import town_service

    return int(buyers) + int(club.fans_bonus or 0) + await town_service.town_fans(db, club.owner_id, await get_config(db))


async def open_loan(db: AsyncSession, club_id: int, lock: bool = False) -> Optional[ManagerLoan]:
    stmt = select(ManagerLoan).where(ManagerLoan.club_id == club_id, ManagerLoan.status != "repaid")
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one_or_none()


async def loan_due(db: AsyncSession, club: ManagerClub) -> int:
    """The debt the next season start collects (the last season of the term,
    or an overdue loan) — set aside in the window like the squad's wages."""
    loan = await open_loan(db, club.id)
    if loan is None or (loan.status == "active" and loan.seasons_left > 0):
        return 0
    return int(loan.debt)


async def _invested(db: AsyncSession, club_id: int, kinds: tuple[str, ...] = ("deposit", "venture")) -> int:
    """Money parked in deposits and the venture fund that has not come back."""
    return int((await db.execute(
        select(func.coalesce(func.sum(ManagerDeal.amount), 0)).where(
            ManagerDeal.club_id == club_id, ManagerDeal.kind.in_(kinds), ManagerDeal.status == "active",
        )
    )).scalar_one())


async def club_value(db: AsyncSession, club: ManagerClub, config, squad_value: Optional[int] = None, snap: Optional[dict] = None) -> dict:
    from app.services import manager_service as ms

    f = cfg(config)
    if squad_value is None:
        squad = await ms.squad_view(db, club, config)
        squad_value = ms.squad_worth(squad, config)
    snap = snap or await ms.base_snapshot(db, club.owner_id, config)
    loan = await open_loan(db, club.id)
    parts = {
        "squad": int(squad_value), "budget": max(0, int(club.budget)), "invested": await _invested(db, club.id),
        "base": int(_num(f["value_per_base_level"])) * int(snap.get("level", 0)),
        "fans": int(_num(f["value_per_fan"])) * await fans_of(db, club),
        "titles": int(_num(f["value_per_title"])) * int(club.titles or 0),
        "debt": -int(loan.debt) if loan else 0,
    }
    return {"total": max(0, sum(parts.values())), "parts": parts}


def loan_limit(division: int, value: int, config) -> int:
    from app.services import manager_service as ms

    f = cfg(config)
    by_grant = grant_of(division, config) * _num(f["loan_grant_pct"]) / 100
    by_value = value * _num(f["loan_value_pct"]) / 100
    return ms._nice(max(0.0, min(by_grant, by_value)))


async def transfer_block(db: AsyncSession, club: ManagerClub) -> Optional[str]:
    from app.services import manager_exchange

    if reason := await manager_exchange.default_block(db, club):
        return reason
    loan = await open_loan(db, club.id)
    if loan is not None and loan.status == "overdue":
        from app.services import manager_service as ms

        return f"Кредит просрочен — трансферы закрыты, пока не погасишь долг {ms.money(loan.debt)}"
    return None


async def ensure_can_transfer(db: AsyncSession, club: ManagerClub) -> None:
    if reason := await transfer_block(db, club):
        raise ConflictError(reason)


# --- season flow (called by manager_service under the club locks) ---------------------------------

async def _deals(db: AsyncSession, club_id: int, key: Optional[str] = None, status: str = "active") -> list[ManagerDeal]:
    stmt = select(ManagerDeal).where(ManagerDeal.club_id == club_id, ManagerDeal.status == status)
    if key is not None:
        stmt = stmt.where(ManagerDeal.season_key == key)
    return list((await db.execute(stmt.order_by(ManagerDeal.id))).scalars().all())


async def farm_for(db: AsyncSession, club_id: int, key: str) -> Optional[dict]:
    deal = (await db.execute(
        select(ManagerDeal).where(ManagerDeal.club_id == club_id, ManagerDeal.kind == "farm", ManagerDeal.season_key == key)
    )).scalar_one_or_none()
    return dict(deal.data or {}) if deal is not None and deal.status in ("active", "done") else None


async def _process_loan(db: AsyncSession, club: ManagerClub, key: str, config) -> list[str]:
    from app.services import manager_service as ms

    loan = await open_loan(db, club.id, lock=True)
    if loan is None or loan.last_season == key:
        return []
    loan.last_season = key
    if loan.status == "active" and loan.seasons_left > 0:
        loan.debt += loan.debt * loan.rate_bp // 10_000
        loan.seasons_left -= 1
        return []
    if club.budget >= loan.debt:
        await book(db, club, "loan_repay", -loan.debt, key, ref=f"loan:{loan.id}:{key}", note="Кредит погашен")
        loan.debt = 0
        loan.status = "repaid"
        loan.closed_at = datetime.now(timezone.utc)
        return ["кредит погашен"]
    loan.debt += loan.debt * int(_num(cfg(config)["loan_penalty_pct"])) // 100
    loan.status = "overdue"
    await notify(
        db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: кредит просрочен ⚠️",
        f"Не хватило бюджета. Штраф — долг теперь {ms.money(loan.debt)}, трансферы закрыты до погашения",
        related_object_type=ms.RELATED, related_object_id=club.id,
    )
    return ["кредит просрочен — трансферы закрыты"]


async def season_start(db: AsyncSession, club: ManagerClub, key: str, snap: dict, config) -> dict:
    """At the club's season start (after the grant, before wages): the
    shirt sponsor's money of this season, the loan; returns the season's frozen finance
    effects (stored in the league team)."""
    out: dict = {"notes": []}
    for deal in await _deals(db, club.id):
        keys = (deal.data or {}).get("keys") or [deal.season_key]
        if deal.kind == "kit" and key in keys:
            await book(db, club, "kit", deal.amount, key, ref=f"kit:{deal.id}:{key}", note=deal.option)
        if deal.season_key != key:
            continue
        data = deal.data or {}
        if deal.kind == "sponsor":
            out["sponsor_win"] = int(data.get("per_win", 0))
            out["sponsor_deal"] = deal.id
        elif deal.kind == "tour":
            out["fatigue_pct"] = _num(data.get("fatigue_pct"))
            out["fatigue_rounds"] = int(data.get("fatigue_rounds", 0))
        elif deal.kind == "tv":
            out["tv_sold"] = True
        elif deal.kind == "insurance":
            out["insured_pct"] = _num(data.get("cover_pct"))
    out["ticket_pct"] = int(club.ticket_pct or 100)
    out["notes"] += await _process_loan(db, club, key, config)
    out["fans"] = int(club.fans_bonus or 0)
    return out


def attendance_pct(ticket_pct: int, config) -> float:
    f = cfg(config)
    att = 100 - (int(ticket_pct) - 100) * _num(f["ticket_elasticity"])
    return max(_num(f["ticket_attendance_min_pct"]), min(_num(f["ticket_attendance_max_pct"]), att))


def ticket_factor(ticket_pct: int, config) -> int:
    """% of the base ticket money a home match brings: price × attendance."""
    return round(int(ticket_pct) * attendance_pct(ticket_pct, config) / 100)


def support_pct(ticket_pct: int, config) -> float:
    """% to every line of the home side: the crowd."""
    return round((attendance_pct(ticket_pct, config) - 100) * _num(cfg(config)["ticket_support_pct"]), 2)


def support_mods(mods: dict, finance: dict, config) -> dict:
    pct = support_pct(int((finance or {}).get("ticket_pct", 100)), config)
    if not pct:
        return mods
    return {line: mods.get(line, 0) + pct for line in ("GK", "DEF", "MID", "FWD")}


def insurance_premium(division: int, snap: dict, config) -> int:
    from app.services import manager_service as ms

    f = cfg(config)
    cut = min(50.0, _num(f["insurance_medical_cut_pct"]) * int(snap.get("medical", 0)))
    return ms._nice(grant_of(division, config) * _num(f["insurance_premium_pct"]) / 100 * (100 - cut) / 100)


def injury_chance(snap: dict, config) -> float:
    return _num(cfg(config)["injury_chance_pct"]) * (100 - min(90, int(snap.get("injury_pct", 0)))) / 100


async def set_tickets(db: AsyncSession, user: User, pct: int, now: Optional[datetime] = None) -> dict:
    """The ticket price for the coming season (in the window)."""
    config = await get_config(db)
    f = cfg(config)
    club = await _locked_club(db, user, config)
    await _window(db, club, now)
    low, high = int(_num(f["ticket_min_pct"])), int(_num(f["ticket_max_pct"]))
    pct = int(pct)
    if not low <= pct <= high:
        raise ConflictError(f"Цена билета — от {low}% до {high}% базовой")
    club.ticket_pct = pct
    await db.commit()
    return await view(db, user, now)


async def rating(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    """«Лучший президент»: the season's profit (income − expenses of the
    report, financing aside) and the capital (budget + deposits and venture +
    shares at the price + bonds held − the loan − own bonds)."""
    from app.models.manager_club import ManagerBond, ManagerBondHolding, ManagerShare, ManagerStock
    from app.services import manager_service as ms, manager_shop

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    size = int(_num(cfg(config)["rating_size"], 20)) or 20
    me = await ms._owned_club(db, user.id)
    week = ms.season_key(now)
    key = week if await db.get(ManagerSeason, week) is not None else shift_key(week, -1)
    kinds = [k for k, (group, _l) in KINDS.items() if group in ("income", "expense")]
    profit = dict((await db.execute(
        select(ManagerLedger.club_id, func.sum(ManagerLedger.amount))
        .where(ManagerLedger.season_key == key, ManagerLedger.kind.in_(kinds)).group_by(ManagerLedger.club_id)
    )).all())
    clubs = {c.id: c for c in (await db.execute(select(ManagerClub))).scalars().all()}
    capital = {cid: max(0, int(c.budget)) for cid, c in clubs.items()}
    for d in (await db.execute(select(ManagerDeal).where(ManagerDeal.status == "active", ManagerDeal.kind.in_(("deposit", "venture"))))).scalars():
        capital[d.club_id] = capital.get(d.club_id, 0) + int(d.amount)
    prices = dict((await db.execute(select(ManagerStock.club_id, ManagerStock.price))).all())
    for h in (await db.execute(select(ManagerShare).where(ManagerShare.shares > 0))).scalars():
        capital[h.holder_club_id] = capital.get(h.holder_club_id, 0) + h.shares * int(prices.get(h.club_id, 0))
    live = {b.id: b for b in (await db.execute(select(ManagerBond).where(ManagerBond.status.in_(("selling", "active", "default"))))).scalars()}
    for b in live.values():
        capital[b.club_id] = capital.get(b.club_id, 0) - b.units_sold * b.unit_eur
    for h in (await db.execute(select(ManagerBondHolding).where(ManagerBondHolding.units > 0))).scalars():
        b = live.get(h.bond_id)
        if b is not None:
            capital[h.holder_club_id] = capital.get(h.holder_club_id, 0) + h.units * b.unit_eur
    for loan in (await db.execute(select(ManagerLoan).where(ManagerLoan.status.in_(("active", "overdue"))))).scalars():
        capital[loan.club_id] = capital.get(loan.club_id, 0) - int(loan.debt)

    def table(scores: dict[int, int]) -> dict:
        ranked = sorted(((v, cid) for cid, v in scores.items() if cid in clubs), key=lambda x: (-x[0], x[1]))
        place = next((i + 1 for i, (_v, cid) in enumerate(ranked) if me and cid == me.id), None)
        rows = [{"place": i + 1, "club_id": cid, "name": clubs[cid].name, "division": clubs[cid].division,
                 "look": manager_shop.resolve_look(clubs[cid]), "score": int(v), "mine": bool(me and cid == me.id)}
                for i, (v, cid) in enumerate(ranked[:size])]
        return {"rows": rows, "my_place": place, "my_score": int(scores.get(me.id, 0)) if me else 0, "total": len(ranked)}

    from app.services import manager_staff as staff

    coach = {cid: int((staff.office(c).get("coach_points") or {}).get(key, 0)) for cid, c in clubs.items()}
    return {"season_key": key, "profit": table({cid: int(v) for cid, v in profit.items()}), "capital": table(capital),
            "coach": table({cid: v for cid, v in coach.items() if v > 0})}


def fatigue_mods(mods: dict, finance: dict, round_index: int) -> dict:
    pct = _num((finance or {}).get("fatigue_pct"))
    if pct <= 0 or round_index >= int((finance or {}).get("fatigue_rounds", 0)):
        return mods
    return {line: mods.get(line, 0) - pct for line in ("GK", "DEF", "MID", "FWD")}


async def match_money(db: AsyncSession, club: ManagerClub, finance: dict, key: str, won: bool, home: bool,
                      division: int, income: int, config) -> None:
    """A league match's money beyond the tickets of the stadium: the match
    income (unless the TV rights were sold), the fans on tours, the
    sponsor's win bonus."""
    finance = finance or {}
    if not finance.get("tv_sold"):
        await book(db, club, "match", income, key)
    if home and finance.get("fans"):
        fans_eur = int(finance["fans"]) * int(_num(cfg(config)["fan_ticket_eur"])) * _division_pct(division, config) // 100
        await book(db, club, "tickets", fans_eur * ticket_factor(int(finance.get("ticket_pct", 100)), config) // 100, key)
    if won and finance.get("sponsor_win"):
        await book(db, club, "sponsor", int(finance["sponsor_win"]), key, note="бонус за победу")


async def season_end(db: AsyncSession, club: ManagerClub, key: str, place: Optional[int], relegated: bool, config) -> None:
    """Settles the season's deals once the pyramid moves are known (the club
    is locked by manager_service._settle)."""
    from app.services import manager_service as ms

    now = datetime.now(timezone.utc)
    lines = []
    for deal in await _deals(db, club.id):
        data = deal.data or {}
        keys = data.get("keys") or [deal.season_key]
        if deal.kind == "kit":
            if keys[-1] == key:
                deal.status, deal.settled_at = "done", now
            continue
        if deal.season_key != key:
            continue
        payout = 0
        if deal.kind == "sponsor":
            places = data.get("places") or []
            if relegated:
                payout = int(data.get("relegated", 0))
            elif place is not None and place <= len(places):
                payout = int(places[place - 1])
            else:
                payout = int(data.get("rest", 0))
            if payout:
                await book(db, club, "sponsor", payout, key, ref=f"sponsor:{deal.id}", note="итог сезона")
                lines.append(f"спонсор {ms.money(payout)}")
        elif deal.kind == "deposit":
            payout = deal.amount + deal.amount * int(data.get("rate_bp", 0)) // 10_000
            await book(db, club, "deposit_in", payout, key, ref=f"deposit:{deal.id}")
            lines.append(f"депозит {ms.money(payout)}")
        elif deal.kind == "venture":
            rng = random.Random(f"venture:{deal.id}:{deal.season_key}")
            won = rng.random() * 100 < _num(data.get("win_pct"))
            payout = int(deal.amount * _num(data.get("multiplier"))) if won else 0
            if payout:
                await book(db, club, "venture_in", payout, key, ref=f"venture:{deal.id}")
            lines.append(f"венчур {'×' + str(data.get('multiplier')) if won else 'прогорел'}")
            deal.status = "done" if won else "lost"
        deal.result = payout
        if deal.status == "active":
            deal.status = "done"
        deal.settled_at = now
    # The crowd of the season: cheap tickets win fans, dear ones lose them.
    att = attendance_pct(int(club.ticket_pct or 100), config)
    delta = round((att - 100) * _num(cfg(config)["ticket_fans_per_pct"]))
    if delta:
        club.fans_bonus = max(0, int(club.fans_bonus or 0) + delta)
        lines.append(f"болельщиков {'+' if delta > 0 else ''}{delta}")
    from app.services import manager_exchange

    lines += await manager_exchange.season_end(db, club, key, config)
    if lines:
        await notify(
            db, club.owner_id, NotificationType.manager_event, f"«{club.name}»: финансы сезона 💼",
            ", ".join(lines).capitalize(), related_object_type=ms.RELATED, related_object_id=club.id,
        )


# --- actions -----------------------------------------------------------------------------------

async def _locked_club(db: AsyncSession, user: User, config) -> ManagerClub:
    from app.services import manager_service as ms

    ms._enabled(config)
    if not cfg(config)["enabled"]:
        raise ConflictError("«Кабинет президента» сейчас закрыт")
    club = await ms._owned_club(db, user.id, lock=True)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    return club


async def window_open(db: AsyncSession, club: ManagerClub, now: Optional[datetime] = None) -> bool:
    """The office keeps the transfer window: shut while the club plays and
    while this week's season runs for anybody (a club founded too late too)."""
    from app.services import manager_service as ms

    return not await ms.is_playing(db, club) and await ms.window_open(db, now)


async def _window(db: AsyncSession, club: ManagerClub, now: Optional[datetime] = None) -> None:
    if not await window_open(db, club, now):
        raise ConflictError("Идёт сезон — сделки заключаются в межсезонье")


async def _add_deal(db: AsyncSession, deal: ManagerDeal) -> None:
    try:
        async with db.begin_nested():
            db.add(deal)
    except IntegrityError:
        raise ConflictError("На этот сезон такая сделка уже заключена")


async def _taken(db: AsyncSession, club_id: int, kind: str, key: str) -> bool:
    return (await db.execute(
        select(ManagerDeal.id).where(ManagerDeal.club_id == club_id, ManagerDeal.kind == kind, ManagerDeal.season_key == key)
    )).first() is not None


async def kit_covering(db: AsyncSession, club_id: int, key: str) -> Optional[ManagerDeal]:
    """The shirt sponsor whose contract covers this season."""
    for deal in await _deals(db, club_id):
        if deal.kind == "kit" and key in ((deal.data or {}).get("keys") or [deal.season_key]):
            return deal
    return None


def _amount(value, low: int, high: int, what: str) -> int:
    from app.services import manager_service as ms

    amount = int(value or 0)
    if high < low:
        raise ConflictError(f"{what}: сейчас недоступно — нужно хотя бы {ms.money(low)}")
    if not low <= amount <= high:
        raise ConflictError(f"{what}: от {ms.money(low)} до {ms.money(high)}")
    return amount


async def sign(db: AsyncSession, user: User, kind: str, option: Optional[str] = None, seasons: int = 1,
               amount: Optional[int] = None, now: Optional[datetime] = None) -> dict:
    """Signs a deal for the coming season."""
    from app.services import manager_service as ms

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    if kind not in DEAL_KINDS:
        raise NotFoundError("Такой сделки нет")
    club = await _locked_club(db, user, config)
    await _window(db, club, now)
    key = await upcoming_key(db, now)
    if await _taken(db, club.id, kind, key):
        raise ConflictError("На этот сезон такая сделка уже заключена")
    f = cfg(config)
    snap = await ms.base_snapshot(db, club.owner_id, config)
    grant = grant_of(club.division, config)
    # Spending deals use the budget above what the next season start takes (wages, a loan due).
    free = max(0, club.budget - await ms.start_bill(db, club, config, snap))
    deal = ManagerDeal(club_id=club.id, kind=kind, season_key=key, seasons=1, option=option, data={"keys": [key]})
    if kind == "sponsor":
        terms = next((s for s in sponsor_terms(club, snap, config) if s["code"] == option), None)
        if terms is None:
            raise NotFoundError("Такого спонсора нет")
        deal.option = terms["code"]
        deal.amount = terms["upfront"]
        deal.data = {"keys": [key], "brand": terms["brand"], "name": terms["name"], "per_win": terms["per_win"],
                     "places": terms["places"], "rest": terms["rest"], "relegated": terms["relegated"]}
        await _add_deal(db, deal)
        await book(db, club, "sponsor", terms["upfront"], key, ref=f"sponsor_up:{deal.id}", note=terms["brand"])
    elif kind == "kit":
        seasons = int(seasons or 1)
        if not 1 <= seasons <= int(_num(f["kit_seasons_max"], 3)):
            raise ConflictError(f"Контракт — на 1–{int(_num(f['kit_seasons_max'], 3))} сезона")
        brands = [str(b) for b in f["kit_brands"]]
        if option not in brands:
            raise NotFoundError("Такого спонсора нет")
        if await kit_covering(db, club.id, key):
            raise ConflictError("Спонсор на форме уже есть на этот сезон")
        price = kit_price(club.division, snap, seasons, config)
        deal.seasons, deal.amount = seasons, price
        deal.data = {"keys": keys_from(key, seasons), "shop": _lvl(snap, "shop")}
        await _add_deal(db, deal)
        await book(db, club, "kit", price, key, ref=f"kit:{deal.id}:{key}", note=option)
    elif kind == "tour":
        terms = next((t for t in tour_terms(club.division, snap, config) if t["code"] == option), None)
        if terms is None:
            raise NotFoundError("Такого турне нет")
        if free < terms["cost"]:
            raise ConflictError(f"На турне нужно {ms.money(terms['cost'])}, свободно {ms.money(free)} (зарплаты состава отложены)")
        deal.amount = terms["cost"]
        deal.result = terms["revenue"]
        deal.data = {"keys": [key], **{k: terms[k] for k in ("name", "revenue", "cost", "fans", "fatigue_pct", "fatigue_rounds")}}
        await _add_deal(db, deal)
        await book(db, club, "tour_cost", -terms["cost"], key, ref=f"tour_cost:{deal.id}", note=terms["name"])
        await book(db, club, "tour", terms["revenue"], key, ref=f"tour:{deal.id}", note=terms["name"])
        club.fans_bonus = int(club.fans_bonus or 0) + terms["fans"]
    elif kind == "tv":
        estimate = tv_estimate(club.division, config)
        discount = tv_discount_pct(snap, config)
        advance = ms._nice(estimate * (100 - discount) / 100)
        deal.amount = advance
        deal.data = {"keys": [key], "estimate": estimate, "discount_pct": discount}
        await _add_deal(db, deal)
        await book(db, club, "tv", advance, key, ref=f"tv:{deal.id}")
    elif kind == "deposit":
        if await open_loan(db, club.id):
            raise ConflictError("Банк не открывает депозит, пока у клуба есть кредит")
        high = free * int(_num(f["deposit_max_budget_pct"])) // 100
        stake = _amount(amount, int(_num(f["deposit_min_eur"])), high, "Депозит")
        deal.amount = stake
        deal.data = {"keys": [key], "rate_bp": deposit_rate_bp(snap, config)}
        await _add_deal(db, deal)
        await book(db, club, "deposit_out", -stake, key, ref=f"deposit_out:{deal.id}")
    elif kind == "venture":
        high = free * int(_num(f["venture_max_budget_pct"])) // 100
        stake = _amount(amount, int(_num(f["venture_min_eur"])), high, "Венчурный фонд")
        deal.amount = stake
        deal.data = {"keys": [key], "win_pct": _num(f["venture_win_pct"]), "multiplier": _num(f["venture_multiplier"])}
        await _add_deal(db, deal)
        await book(db, club, "venture_out", -stake, key, ref=f"venture_out:{deal.id}")
    elif kind == "insurance":
        premium = insurance_premium(club.division, snap, config)
        if free < premium:
            raise ConflictError(f"Страховка стоит {ms.money(premium)}, свободно {ms.money(free)} (зарплаты состава отложены)")
        deal.amount = premium
        deal.data = {"keys": [key], "cover_pct": _num(f["insurance_cover_pct"])}
        await _add_deal(db, deal)
        await book(db, club, "insurance", -premium, key, ref=f"insurance:{deal.id}")
    elif kind == "farm":
        terms = farm_terms(club.division, snap, config)
        if free < terms["fee"]:
            raise ConflictError(f"Фарм-клуб стоит {ms.money(terms['fee'])}, свободно {ms.money(free)} (зарплаты состава отложены)")
        deal.amount = terms["fee"]
        deal.data = {"keys": [key], "loan_cut_pct": terms["loan_cut_pct"], "kid_bonus": terms["kid_bonus"]}
        await _add_deal(db, deal)
        await book(db, club, "farm", -terms["fee"], key, ref=f"farm:{deal.id}")
    from app.services import manager_budget

    manager_budget.act(club, key)
    await db.commit()
    return await view(db, user, now)


async def take_loan(db: AsyncSession, user: User, amount: int, seasons: int, now: Optional[datetime] = None) -> dict:
    from app.services import manager_service as ms

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    club = await _locked_club(db, user, config)
    await _window(db, club, now)
    f = cfg(config)
    seasons = int(seasons or 1)
    if not 1 <= seasons <= int(_num(f["loan_seasons_max"], 3)):
        raise ConflictError(f"Кредит — на 1–{int(_num(f['loan_seasons_max'], 3))} сезона")
    if await open_loan(db, club.id):
        raise ConflictError("Сначала погаси текущий кредит")
    if await _invested(db, club.id, ("deposit",)):
        raise ConflictError("Пока деньги на депозите, банк кредит не даст")
    snap = await ms.base_snapshot(db, club.owner_id, config)
    value = (await club_value(db, club, config, snap=snap))["total"]
    principal = _amount(amount, int(_num(f["loan_min_eur"])), loan_limit(club.division, value, config), "Кредит")
    try:
        async with db.begin_nested():
            loan = ManagerLoan(club_id=club.id, principal=principal, debt=principal, rate_bp=loan_rate_bp(snap, config),
                               seasons_total=seasons, seasons_left=seasons, status="active")
            db.add(loan)
    except IntegrityError:
        raise ConflictError("Сначала погаси текущий кредит")
    await db.flush()
    key = await upcoming_key(db, now)
    await book(db, club, "loan_in", principal, key, ref=f"loan_in:{loan.id}")
    await db.commit()
    return await view(db, user, now)


async def repay_loan(db: AsyncSession, user: User, amount: Optional[int] = None, now: Optional[datetime] = None) -> dict:
    """Any part of the debt, any time; an overdue loan opens transfers again
    when it is fully repaid."""
    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    club = await _locked_club(db, user, config)
    loan = await open_loan(db, club.id, lock=True)
    if loan is None:
        raise NotFoundError("Кредита нет")
    pay = loan.debt if amount is None else max(0, min(int(amount), loan.debt))
    if pay <= 0:
        raise ConflictError("Сумма погашения — больше нуля")
    if pay > club.budget:
        raise ConflictError("В бюджете столько нет")
    await book(db, club, "loan_repay", -pay, await club_key(db, club, now))
    loan.debt -= pay
    if loan.debt <= 0:
        loan.status = "repaid"
        loan.closed_at = now
    await db.commit()
    return await view(db, user, now)


# --- view --------------------------------------------------------------------------------------

async def report(db: AsyncSession, club: ManagerClub) -> list[dict]:
    rows = (await db.execute(
        select(ManagerLedger.season_key, ManagerLedger.kind, func.sum(ManagerLedger.amount))
        .where(ManagerLedger.club_id == club.id).group_by(ManagerLedger.season_key, ManagerLedger.kind)
    )).all()
    seasons: dict[str, dict] = {}
    for key, kind, total in rows:
        group, label = KINDS.get(kind, ("finance", kind))
        s = seasons.setdefault(key, {"key": key, "income": 0, "expense": 0, "finance": 0, "lines": []})
        s[group] += int(total)
        s["lines"].append({"kind": kind, "label": label, "group": group, "amount": int(total)})
    out = sorted(seasons.values(), key=lambda s: s["key"], reverse=True)[:REPORT_SEASONS]
    for s in out:
        s["lines"].sort(key=lambda line: (("income", "expense", "finance").index(line["group"]), -abs(line["amount"])))
        s["profit"] = s["income"] + s["expense"]
    return out


def _deal_out(deal: ManagerDeal) -> dict:
    return {"id": deal.id, "kind": deal.kind, "season_key": deal.season_key, "seasons": deal.seasons, "option": deal.option,
            "amount": deal.amount, "result": deal.result, "status": deal.status, "data": deal.data or {}}


async def view(db: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    from app.services import manager_service as ms, manager_shop

    now = now or datetime.now(timezone.utc)
    config = await get_config(db)
    f = cfg(config)
    club = await ms._owned_club(db, user.id)
    if club is None:
        raise NotFoundError("Сначала основай клуб")
    snap = await ms.base_snapshot(db, club.owner_id, config)
    value = await club_value(db, club, config, snap=snap)
    key = await upcoming_key(db, now)
    playing = not await window_open(db, club, now)
    current = await club_key(db, club, now)
    deals = list((await db.execute(
        select(ManagerDeal).where(ManagerDeal.club_id == club.id).order_by(ManagerDeal.id.desc()).limit(40)
    )).scalars().all())
    taken = {d.kind for d in deals if d.season_key == key}
    kit_now = await kit_covering(db, club.id, key)
    kit_worn = await kit_covering(db, club.id, current)
    loan = await open_loan(db, club.id)
    division = club.division
    grant = grant_of(division, config)
    estimate = tv_estimate(division, config)
    discount = tv_discount_pct(snap, config)
    free = max(0, club.budget - await ms.start_bill(db, club, config, snap))
    return {
        "enabled": bool(f["enabled"]),
        "club_id": club.id, "name": club.name, "look": manager_shop.resolve_look(club), "division": division, "budget": club.budget, "free_budget": free, "grant": grant,
        "window_open": not playing, "season_key": key, "current_key": current,
        "value": value, "fans": await fans_of(db, club),
        "levels": {code: _lvl(snap, code) for code in ("stadium", "hotel", "media", "marketing", "accounting", "training", "shop")},
        "report": await report(db, club),
        "sponsors": {"taken": "sponsor" in taken, "offers": sponsor_terms(club, snap, config),
                     "marketing_pct": _num(f["sponsor_marketing_pct_per_level"]) * _lvl(snap, "marketing")},
        "loan": {
            "open": {"id": loan.id, "principal": loan.principal, "debt": loan.debt, "rate_pct": loan.rate_bp / 100,
                     "seasons_total": loan.seasons_total, "seasons_left": loan.seasons_left, "status": loan.status} if loan else None,
            "limit": loan_limit(division, value["total"], config), "min": int(_num(f["loan_min_eur"])),
            "rate_pct": loan_rate_bp(snap, config) / 100, "base_rate_pct": _num(f["loan_rate_pct"]),
            "seasons_max": int(_num(f["loan_seasons_max"], 3)), "penalty_pct": _num(f["loan_penalty_pct"]),
        },
        "offers": {
            "kit": {"taken": kit_now is not None, "shop": _lvl(snap, "shop"), "brands": [str(b) for b in f["kit_brands"]],
                    "worn": (kit_worn or kit_now).option if (kit_worn or kit_now) else None,
                    "prices": [kit_price(division, snap, n, config) for n in range(1, int(_num(f["kit_seasons_max"], 3)) + 1)]},
            "tour": {"taken": "tour" in taken, "options": tour_terms(division, snap, config),
                     "hotel_cut_pct": min(90.0, _num(f["tour_hotel_cut_per_level"]) * _lvl(snap, "hotel")),
                     "media_fans_pct": _num(f["tour_media_fans_pct_per_level"]) * _lvl(snap, "media"),
                     "villa_cut_pct": int(snap.get("villa_tour_pct", 0))},
            "tv": {"taken": "tv" in taken, "estimate": estimate, "discount_pct": discount,
                   "advance": ms._nice(estimate * (100 - discount) / 100)},
            "deposit": {"taken": "deposit" in taken, "rate_pct": deposit_rate_bp(snap, config) / 100,
                        "min": int(_num(f["deposit_min_eur"])), "max": free * int(_num(f["deposit_max_budget_pct"])) // 100,
                        "blocked": loan is not None},
            "venture": {"taken": "venture" in taken, "win_pct": _num(f["venture_win_pct"]), "multiplier": _num(f["venture_multiplier"]),
                        "min": int(_num(f["venture_min_eur"])), "max": free * int(_num(f["venture_max_budget_pct"])) // 100,
                        "max_pct": _num(f["venture_max_budget_pct"])},
            "farm": {"taken": "farm" in taken, **farm_terms(division, snap, config)},
            "insurance": {"taken": "insurance" in taken, "premium": insurance_premium(division, snap, config),
                          "cover_pct": _num(f["insurance_cover_pct"]), "medical": int(snap.get("medical", 0)),
                          "chance_pct": round(injury_chance(snap, config), 2), "treatment_pct": _num(f["injury_treatment_pct"]),
                          "rounds": [int(_num(f["injury_rounds_min"])), int(_num(f["injury_rounds_max"]))]},
        },
        "tickets": {
            "pct": int(club.ticket_pct or 100), "min": int(_num(f["ticket_min_pct"])), "max": int(_num(f["ticket_max_pct"])),
            "elasticity": _num(f["ticket_elasticity"]), "attendance_min": _num(f["ticket_attendance_min_pct"]),
            "attendance_max": _num(f["ticket_attendance_max_pct"]), "support_per_pct": _num(f["ticket_support_pct"]),
            "fans_per_pct": _num(f["ticket_fans_per_pct"]),
            "base_per_match": ms.ticket_income(division, snap, config), "capacity": int(snap.get("capacity", 0)),
        },
        "injuries": await ms.injuries_of(db, club),
        "deals": [_deal_out(d) for d in deals],
    }
