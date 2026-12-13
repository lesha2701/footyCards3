# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Telegram Mini App for collecting football cards.

Main features:
- packs with staged opening animation, including themed card collections with completion rewards;
- card collection (album + "my cards"), filtering and selling;
- «Академия» path cards: diamond youngsters that level up from rewarded
  matches along staged gates and carry a situational talent
  (`path_service.py` / `path_talent_effects.py` / `path_match_service.py`,
  see docs/path-cards.md);
- «Воспитанник Академии» (`prospect_service.py`, docs/academy-prospect.md):
  one own child footballer per user, 6 → 18 years by the calendar, stage
  caps and a hidden potential; daily training, story forks, Stars extras
  (key "prospect:<purchase>"); plays «Ответка» at an age-relative rating
  and «Менеджер» (`ManagerContract.subject` = "prospect" / "graduate"), Пенальти /
  Штрафной / «1 на 1»; talents, «Выпускной» + «Династия», a weekly cohort
  tournament, friends' duels and gifts (`prospect_life.py`, bot sweep
  `/internal/prospect/sweep`);
- «Клубная база»: the player's own campus (stadium, HQ, medical, finance
  department, …) around the «Академия», one construction queue with it,
  career effects frozen per season (`club_base_service.py`, see
  docs/club-base.md);
- «Город» (`town_service.py`, module doc): houses in districts, the hotel, map places and
  «Жители города» (pack cards, one copy = one inhabitant paying rent), all in one capped rent
  clock; «🏭 Рабочие места» (`JOBS`, table `user_town_jobs`, GameConfig `town_jobs` /
  `town_job_tax_pct`): employers bought and levelled for coins, free residents (not on the
  «Менеджер» staff) fill the jobs and pay a tax on top of the rent; every default level pays
  back in ≥ `PAYBACK_MIN_DAYS` (a test checks it); the population brings `town_fans`
  (k × √population, capped) to the owner's «Менеджер» club via `manager_finance.fans_of` —
  club euros never flow back into coins;
- «Моя вилла» in the town (`town_villa_service.py`): an isometric plot laid
  out by the player (villa / garage levels, cars, yard and Stars things on a
  grid checked by `check_layout` and its TS twin `lib/villa.ts`; the grid lies
  on the meadow of `assets/town/villa/plot.webp` in strict isometry — `corner`/`unproject`; the
  buildable cells are the meadow itself, centre first (`town_villa_plot.CELLS` and its twin
  `lib/villaPlot.ts`, generated from the picture, both check `PLOT_CHECK`), a level opens the first
  `cells_<level>` of them so the plot grows outwards, a layout that no longer fits is
  repaired on read by `_repair`), residents on staff posts by profession
  (a post works only with its workplace placed, `POST_WORKPLACE`), fence sections join their neighbours of the same fence (`FENCES`, `lib/villa.ts` `fencePieces`, rot = a gate), each sprite stands on its footprint by `lib/villaSprites.ts` (generated from the cut-outs), side-by-side
  `COMBOS`, prestige → capped +% to the town's house rent,
  the chosen car on the town map, guests' villa likes and «Вилла недели»; in the game (`PERKS`):
  a building gives one perk however many stand (pitch → +1 «Мой игрок» training, court / stable and
  helipad / guest garage → «Менеджер» treatment / tours cheaper via `base_snapshot`, pavilion → trophies
  for guests), a daily income by prestige, a weekly party (guests' likes pay them) and «Вилла месяца»;
- game currency, daily rewards and a free periodic pack;
- Card Arena (`match_service.py`, `arena_moments.py`, `arena_cup_service.py`): divisions, a live
  match with a server clock on each decision (`state["live"]`; a skip or a timeout is
  `arena_moments.auto_action`), half-time style change, a late all-in, penalties in the
  3D scene replayed by `free_kick_3d_engine.py`, resume / abandon (`GET /matches/active`,
  `arena_abandon_minutes`), a defense log with revenge and the weekend cup. Chances in
  the preview come from `scripts/simulate_arena_balance.py --write`: rerun it after
  changing `arena_moments.DEFAULT_TUNING`;
- mini-games: Memory Sequence, Card Arena, Саботёр (Saboteur), Пенальти,
  Штрафной удар (Free Kick — 3D, swipe-driven; the shot is a pure function,
  `frontend/src/lib/freeKick3d/trajectory.ts`, and the server replays every
  rewarded swipe with its bit-exact Python port `free_kick_3d_engine.py` —
  change both in lockstep, a shared fixture checks them; the classic scale
  game stays at `/play/free-kick-classic`, unlinked), Футбольные буквы (a football-themed word-guessing
  game), Тактико (Tactico — turn-based squad-vs-squad, bot or friend),
  Футбольное Стратего (hidden-information board game on cards, bot or
  friend — `stratego_engine.py` holds the pure rules, `stratego_service.py`
  the DB/limits/rewards; only `_hydrate_match` may serialize a match, and
  it strips unrevealed enemy pieces), Футбольный магнат (a short
  4-seat economic board game — `magnate_engine.py` is the pure, seeded
  rules engine + bot, `magnate_service.py` the lobbies/rooms, turn timers,
  limits and rewards; see "Turn-based game state" below) and «Мяч и Магия»
  (code `magic`, bot only: a 7-day hero run on a random, point-symmetric
  isometric map (a tall band of a 28×28 grid in quick (7 camps a side, 7 days, +4 moves a day; hero XP ×0.75, captain XP 7 a battle — same pace), 60×60 in hardcore (13 camps a side, 14 days, pays like 2), 76×76 in «Приключение» `adventure` (31 days, no rival, camps stronger with distance, far quarter are lairs of the neutral Lost faction `LOST_UNITS`; the final is the boss Безликий `lost_victor` alone, hypnosis flips the player's strongest stack for 2 rounds; the army rests 20% a night; pays like 4, gold→coins ×0.25; Lost lairs and the boss fight on their own pitch `battle.pitch = "lair"`), buildings (`training` +10% damage once, `floodtower` lifts the fog far, `medic` full heal every 5 days, `tunnel` a mirrored portal pair `obj.to`, `shrine` a ward against the first hypnosis + scouts the nearest lair; `REUSABLE` objects stay after a visit), `map.shape`; old runs 16×16; a mirrored river `map.river` crosses it, the road over `map.bridges`) under fog of war (camps, chests gold-or-XP, market,
  mines; run gold → coins at the end), a final battle on an 8×5 field with
  a paid second chance; every mode has its own runs of the day — free ones, then 1 for coins, then a few for Stars, a bought run kept for that mode and day only
  (`magic_service._run_rules`, `users.magic_runs_day`; `shop_product_service` keys `magic_run:<mode>:<day>` / `magic_retry:`), hero and
  castle skins are cosmetics kinds `magic_hero` / `magic_castle` (a hero skin dresses one hero class — `engine.SKIN_CLASS`; classes knight / mage / ranger in `engine.HERO_CLASSES`, picked per run); art is SVG
  with PNG overrides registered in `components/magic/art/pngArt.ts`; the army is creature cards (`users.magic_creatures`, «Магический пак» of every race) led by footballer captains, limited by hero leadership; the fallen leave the collection after a run (half die for essence, half wounded for a day; hardcore: all die); essence buys packs, +leadership, +mana and skins; captains level up from runs and spare duplicates, a guard stack of one footballer's duplicates marches beside the army; one free revival per account — see `docs/magic-army.md`;
  `magic_engine.py` is the pure seeded
  rules engine + bot, `magic_service.py` the runs/limits/rewards, actions
  carry the run `version`; on by default, switched off with `GameConfig.magic_enabled`);
- «Атака 1 на 1» (`one_on_one_service.py`, deterministic episodes: the TS engine
  `lib/oneOnOne/engine.ts` and its port `one_on_one_engine.py`, team episodes
  `lib/oneOnOne/team.ts` ↔ `team_attack_engine.py` — change both in lockstep, a
  shared fixture checks them) and «Ответка» (`otvetka_service.py`,
  docs/otvetka.md): a match of ten signed episodes of every kind at match
  minutes, the opponent (a bot, for now) answers each, a draw → sudden-death
  penalties; the bot's answers stay in `server_state` until an episode is played;
- «Хрюкбол» (`/play/pigball`, took «Ферги Тайм»'s place and its server side — code
  `fergie`, `/games/fergie-time`, `fergie_*` config; `/play/fergie-time` redirects): arcade
  beach football 4 a side, piglets vs boars, a one-minute match (level → golden goal), boards
  instead of outs, no rules, a charged super strike per slot (cannon / zigzag / meteor), a
  watermelon / duck to run over and a crab; a pure 60 Hz engine `lib/pigball` (+ − × ÷ and
  Math.sqrt only, its own seeded generator, so a server can replay it in V8), drawn by
  instanced baked clips in `components/pigball` (the pigs are built onto the footballer
  model in `pig.ts`), sounds and music synthesised in `sfx.ts`; `fergie_service.py` records a
  match played to the end and pays a flat fee (the server can't see the score, so nothing
  may depend on it); weekly leagues of players (`pigball_league_service.py`, tables
  `pigball_league_groups` / `_members`, `users.pigball_division`): five divisions, groups of
  `fergie_league_group_size` by ISO week, `fergie_league_points` per match played to the end (not
  per win), settled lazily by the first member back — top/bottom `fergie_league_move_pct` % up/down,
  the first three's prize paid only on the owner's own claim. The 11-a-side «Ферги Тайм» (`lib/match3d`, `components/match3d`) is
  unlinked; its code stays for the arena's set-piece scene, the full game is in the branch
  `archive/fergie-time-2026-12-04`;
- «Аркада 4 на 4» (`/play/arcade` in «Играть», `arcade_service.py` — «Зверобол»'s twin: a flat
  fee for a match played to the end, `arcade_*` GameConfig caps, one more for Stars
  "arcade_match:1"; a one-minute match, `MATCH_SECONDS`, so `MIN_SECONDS` 55; dev page
  `frontend/arcade-lab.html`): a keeper and three a side, portrait, camera behind the side;
  `lib/arcade` is «Хрюкбол»'s pure 60 Hz engine grown apart (quantized input — 16
  directions, gears walk / run / sprint —, a stride cycle per man (`Player.cyc`, the clip frame
  on screen, `STRIDE` = the clip's own metres) with the ball touched on its contact frame and
  rolling free till the next one, arcade legs without momentum (`drive`), slide
  tackles that stun or leave the slider down, one super strike charged per side by passes,
  tackles and shots on target), drawn by `components/arcade` with «Ферги Тайм»'s
  footballers and a painted backdrop; meant to be replayed by a server later, so the same rules hold:
  + − × ÷ and Math.sqrt only, its own generator;
- «Зверобол» (`/play/zverobol`, `components/arcadeToon`, `zverobol_service.py`): «Аркада 3 на 3»'s
  engine in a cel-shaded cartoon look — nine original animal heroes (the guests are three of their four, by the seed — `castOf`), each with his own super strike (the bee «Жужа» flies a few metres with the ball, `Act.Fly`, and throws it from the air)
  (`Setup.tricks`, `Trick` in `lib/arcade/core.ts`), animal fans; like «Хрюкбол» the server pays a
  flat fee (`zverobol_*` in GameConfig) for a match played to the end, its own hourly and daily caps,
  one more rewarded match for Stars (key "zverobol_match:1"); the dev page `frontend/arcade-toon.html`
  (`?demo` = AI vs AI);
- clubs: squad/tournaments/league plus emblem constructor (`club_emblem_service`,
  paid layers for budget coins or Stars), «Казна за Stars» (`club_treasury_service`),
  spare-card sale/exchange (`club_market_service`), roles (vice-captain, treasurer),
  wall, shop / weekly quests / wars whose member rewards go through one claim
  mechanism (`club_reward_service`), league divisions with seasons and a trophy
  room, «Клубные матчи» (`club_derby_service.py`, docs/club-derby.md): once a week
  «Матч Академии» (each member fields an academy card / diamond / «Воспитанник»,
  duels by rating, the owner taps for his own) and «Матч сборных» (the members'
  «Мои игроки» as one XI, every member's taps add up) against another club or a
  city NPC. Quests, wars, league settlement and the matches have no scheduler of
  their own: they run lazily on reads and from bot sweeps (`/internal/clubs/...`),
  idempotent via unique rows;
- «Менеджер» (`manager_service.py`, `manager_shop.py`): every user's own club.
  Squad: his «Мой игрок» and up to two «Академия» cards (`academy_slots`; the
  second in `office["academy2"]`; all of them always start), up to
  `manager_max_live` other users' «Мои игроки» on contracts for seasons (sign
  a free agent, or buy / loan from another club — the player and the selling
  club both consent) and catalog footballers bought or loaned (`manager_npc`,
  one club at a time, partial unique index). Club money is euros (BigInteger,
  never converted to coins): a season grant by division plus a capped
  «Клубная база» bonus (stadium tickets, marketing, shop, accounting), match
  income, prizes, fans' merchandise; values follow the Transfermarkt-like
  curve `manager_value_ratings` / `manager_value_eur`. A ×2 pyramid of
  `manager_divisions` (leagues of `manager_league_size`, new clubs at the
  bottom, one division a season); a weekly season keyed by ISO week:
  preseason transfer window, then `ensure_season` (once, `manager_seasons`
  PK) pays wages, auto-loans footballers into empty slots, freezes the XIs
  and draws leagues by strength; rounds at `manager_slots`, one evening
  digest a day, `_settle` moves clubs when every league is over. Window
  deals spend only the budget above `wage_bill` (the wages the next start
  takes for the squad already signed — `free_budget` in the view); every
  move in or out goes to the club's transfer log `manager_moves` (`_move`,
  `GET /manager/moves`, «Трансферы» → «Сделки»). Runs lazily
  and from the bot's manager sweep (`/internal/manager/sweep`). A club whose
  league runs can't trade. Users' wages are coins, capped per season.
  Tactics (`manager_tactics.py`): a club formation (Card Arena's seven plus
  the manager-only `EXTRA_FORMATIONS` 4-1-4-1 and 4-3-1-2) plus one of four styles
  in a circle (Card Arena's); the engine runs with neutral settings and the
  tactics are a transparent % on each line's ratings for the match. A league
  match is the XI plus a bench of `bench_size` (`matchday_bench`): played
  phase by phase (`_Subs`, `simulate_match_controlled`), starters tire by
  `tired_pct` from `sub_minutes` and fresher subs of the same line come on
  (`subs_max`). «Главный тренер» (`manager_coach.py`): a character of twelve
  rolled at the hiring (`office["coach"]`) runs the match day — formation,
  style, «Установка на матч», substitutions; the president has no tactics at
  all (PATCH formation/style/coach_auto and `set_plan` → 409); the coach asks
  for the player the XI lacks («Сегодня в клубе»). `coach_of`: a market coach
  (`manager_coaches.py`, table `manager_coaches`: npc pool by season key, a
  user-coach's career with licences C→Pro (earned by seasons and reputation, or the
  next one for Stars `coach_licence_stars`, key "manager:coach_licence:<i>", `stats["licence_bought"]`), reputation by place vs expected,
  firing penalty `coach_fire_pct`, poaching with a release fee — only in the window and not within
  `coach_poach_lock_days` of the signing (`poach_block`); the free npc pool grows to the clubs left
  without a real coach + `coach_market_spare`, capped by `coach_market_max`) → the staff
  seat → the interim «Помощник тренера»; a club with no coach at the season
  start gets a weak board appointee (`terms.auto`, `coach_auto_pct` /
  `coach_auto_wage_pct`, fired for free). A coach contract carries a season
  goal (`GOAL_NAMES`, `goal_met`): met → reputation + a bonus
  `coach_goal_bonus_pct`, failed → reputation down and a free firing
  (`terms.goal_failed`). Footballers' contracts carry «Бонус за гол или пас» /
  «Бонус за повышение» (`manager_bonuses.py`: catalog footballers in euros
  from the budget, a user's player in coins inside `manager_live_wage_max`).
  Any user can start a coach career at once. A user-coach sets orders for the
  club he coaches (never his own; his own division is fine) and is paid coins inside
  `manager_live_wage_max` with his player's wage. «Переговоры»
  (`manager_talks.py`, table `manager_negotiations`): clauses per subject
  (coach / catalog footballer's agent / a user's player on `make_offer`),
  npc sides answer at once by hidden asks and patience, users by turns with
  a deadline; a catalog deal is signed only through it. Loans pay
  `loan_wage_premium_pct` more and count `value_loan_pct` in club value; a
  buy kept through a season start sells back at `sell_back_kept_pct`; a star
  bought (`star_gap` over the division) gets «Презентация» (`manager_show.py`,
  income + fans once). «Глубина состава» — `manager_depth.py`, GET /manager/squad: every
  formation slot is a deck (`_slots`: the starter, the queue of his line
  with the rating drop, «что если травма» = `pick_xi` again without him);
  the club view's XI uses the coach's formation too. «Состав» in the app is that one block: the
  decks with card photos, then «Контракты» — every player by lines with his
  deal and the actions of his kind (`ContractActions.tsx`: renew / sell /
  loan out «Аренда молодых» / release). «Свободные агенты»
  (`manager_free_agents.py`, `/manager/free-agents`): a seeded list per club
  and season of veterans `free_agent_gap` under the division (above the
  academy kids), signed in the window for `free_agent_fee_pct` of the value as
  `manager_alumni` rows with source "free" that retire after
  `free_agent_seasons`; never sold (market or presidents), only let go, and
  one unpaid at the season start leaves for nothing. The season grant is `grant_pct` % of the division budget.
  «Карьера тренера» (/play/career) and «Менеджер» are separate: the career plays the user's own
  cards only; a user-coach coaches the president's club inside the manager league (its squad,
  `orders`, the manager engine; `orders["lineup"]` = his starting XI, `pick_xi` puts the
  chosen first, gaps by rating) — there is no career-season link.
  A hired user-coach's season gives the president «🧢 Тренер» points in «Лучший
  президент» (`coaches.coach_points`, `office["coach_points"]`, `rating_coach_*` in DEFAULTS).
  Injuries are the head coach's call (`manager_service.INJURY_CALLS`, league `state["injuries"]`
  record `decision`): rest, «ускоренное лечение» (`injury_rush_pct` more, back `injury_rush_rounds`
  earlier, final) or «через боль» (starts, `injury_play_drop_pct` weaker on the pitch, may get worse
  `injury_play_worse_pct`); a market / staff coach decides at once by `coach.INJURY_CALL`, a
  user-coach via `POST /manager/coach/injury` (pending till then); the president only sees them.
  A coach is fired and hired any time (no window for coaches): the squad is the club's and stays,
  the new coach runs it from the next round (the assistant meanwhile). A live side's turn in
  «Переговоры» lasts `talks_turn_hours` (a countdown in the scene), `talks_remind_minutes` before
  the end it is reminded, then `manager_talks.sweep` (bot's manager sweep) expires it and tells both.
  «Личный турнир» plays the same layer (`personal_squads.style`, GameConfig
  `ptour_style_edge_pct` / `ptour_formation_effect_pct`, `GET
  /player-tournaments/tactics` shows the next opponent's style); its old
  mentality / playstyle columns are kept but no longer played.
  The style shop / merchandise / «Менеджер Pro» are cosmetics and
  convenience only (Stars via my_player_service, key "manager:<code>").
  «💼 Кабинет президента» (`manager_finance.py`, docs/president-office.md):
  every budget change goes through `manager_finance.book` into
  `manager_ledger` (report by seasons; `ref` = pay once); the club value;
  season sponsors, a bank loan (overdue → no transfers) and season deals
  (shirt sponsor, tour, TV rights, deposit, venture fund, farm club) in
  `manager_deals` / `manager_loans`, frozen into the league team at the
  season start and settled in `_settle`. «📈 Биржа» (`manager_exchange.py`):
  IPO up to 49% of a club's shares (buyers of IPO shares pay the club,
  holders resell to each other through asks or to the exchange at a spread) at a
  price set by club value × form after each round (trades never move it),
  25% holder cap, burnt fee, dividends and bond coupons at season end, bond
  default blocks transfers. «🎟 Матчдей»: the ticket price (attendance ×
  price, the home crowd's %, fans), injuries after league matches
  (`state["injuries"]`, treatment cost) and a season insurance deal;
  «🏆 Лучший президент» by season profit and capital. Between rounds:
  «Установка на матч» and «События клуба» (`manager_events.py`), the
  seasonal knockout «Кубок менеджеров» and friendlies (`manager_cup.py`),
  «Газета лиги» / «Постер чемпиона» shares (`manager_news.py`),
  «Пресс-конференция» after `press_rounds` (`manager_press.py`, an event with
  slot PRESS_SLOT + round). «👥 Штаб» (`manager_staff.py`, table
  `manager_staff`, `manager_clubs.office` JSON): the club staff are the
  owner's «Жители города» on roles (effect by rarity within `staff_caps`,
  folded into `base_snapshot`; wages at the season start, reserved in
  `wage_bill`), and two VIP Stars passes (`manager_perks.PASSES`):
  «Аналитик» (opponent breakdown, advice, last-match review, season
  forecast, deal check `POST /manager/analytics/deal`, share alerts) and
  «Помощник» (`manager_assistant.py`: by the president's rules and limit —
  sponsors, empty places, renewals, declining cheap bids in the window via
  the bot sweep; events / press / the match plan in the season; the report
  «Пока тебя не было»; a free week once). Skins of both, cars and office
  rooms (`staff_items`, coins or Stars), gifts of style items to another
  club and the stadium skins (`manager_perks.py`, cosmetics kinds
  "stands" / "poster") — convenience and style only. «Решения президента»
  (`manager_budget.py`: the season budget by articles, the hands-on bonus,
  achievements, the analyst's finance review), the assistant's fine rules and
  «только советовать» mode, the sporting director (`manager_staff.director`)
  and staff conflicts (`manager_conflicts.py`, slot CONFLICT_SLOT + round) —
  see docs/president-office.md; «Сегодня в клубе» tips carry a `target`
  (`lib/managerFocus.ts`). «Штат» is a round table of ten departments
  (`manager_staff.ROLES`) with a sheet per seat, «поручения» `staff_orders` and
  the transport department's fleet (`fleet`). «🌍 Филиал академии»
  (`manager_filial.py`, tables `manager_filials` / `manager_alumni` /
  `manager_alumni_trades`): one filial per club in a region (`REGIONS`,
  names and flags by country), buildings for coins; a seeded release of
  candidates every `filial_every` seasons while a contract is free (squad
  kind "alum"), the peak relative to the division, a career curve
  (1 season = 1 year) to retirement; the market buys back once a season,
  other presidents only within `filial_min/max_price_pct` of the value, a
  burnt fee and a pair cooldown (anti-dump); Stars (`manager:filial:<what>`,
  credits in `manager_filials.extras`): «Срочный выпуск», «Переброс»,
  «Скаутский отчёт», the academy name and header skins — never strength;
  «Зал выпускников». A second filial is a future
  idea, not built. «🔭 Скаутская миссия» (`manager_scout.py`, table
  `manager_scout_trips`, `/manager/scouting`): the chief scout travels by a
  brief (region / country / line / young or ready / length; the first trip of
  a season free, the next from the budget), a seeded report of dossiers with
  the rating as a range (narrower with the staff scout's rarity), a trait and
  a hidden growth tempo; one find signs into `scout_slots` as a
  `manager_alumni` row with source "scout" (no filial), so the alumni's
  curve, wages and market serve it; maybe a real «Академия» card on trial for
  coins (one a season); Stars rush / check only. «Сеть скаутов»
  (`manager_scout_net.py`, `office["scout_net"]`): up to `scout_net_max` regional scouts on a
  retainer paid at the season start, each sends one seeded dossier a season that signs into the
  same scout places. «Аренда молодых» (`manager_loans.py`, no table: `office["loans_out"]` /
  `["loans_in"]` / `["loan_offers"]`): in the window an alumnus up to `loan_max_age` goes for a
  season to a president's club the owner knows; nobody sells him meanwhile, his home place stays
  taken (`out_count`), `return_due` brings him back before the next season's clubs are prepared,
  +`loan_peak_bonus` peak while he grows. «Еврокубок» (`manager_euro.py`, a `manager_cups` row
  keyed "E" + the season — `manager_cup.NOT_EURO` keeps the cup off it): the 8 strongest clubs of
  a season (division, then XI rating), two seeded groups of four, crosswise semi-finals and the
  final at `euro_round_hours`; prizes `euro_prizes_pct`, `office["euro_titles"]` in the museum.
  «Стадион по секциям» (`manager_stadium.py`, `office["stadium"]`): VIP-ложи / фан-сектор / крыша
  ordered one at a time in the window from the free budget, built for `stadium_build_seasons`,
  opened at a season start and frozen into `team["stadium"]` (home tickets %, home support %). «Раздевалка» (`manager_dressing.py`, no
  table: `office["captain"]` / `office["favourite"]`, league `state["mood"]`,
  team `dressing`): the captain in the XI lifts every line and calms the
  unrest; a contract / catalog / alumnus footballer out of the matchday squad
  `dress_bench_rounds` rounds in a row asks for a transfer and costs every
  line; the club's top scorer is the fans' favourite, selling him brings a
  ticket boycott for the first home matches of the next season. «Дерби» /
  «Сборная недели» (`manager_rivals.py`, `office["rivals"]`): head-to-heads with other
  presidents' clubs, the most-met one is the sworn rival — derby tickets ×`derby_ticket_pct`,
  a win streak brings a trophy; the settled season's best «Мои игроки» (4-3-3, read from the
  leagues' `state["players"]`) get XP. «Музей клуба» (`manager_museum.py`): retired alumni /
  scout finds with `legend_seasons`+ seasons at the club are legends, capped +% to the home
  tickets. Numbers: GameConfig.manager_finance
  over `manager_finance.DEFAULTS`;
- «Мой игрок» extras (`my_player_extras.py`): a weekly «Спонсор» (one of
  three brands of `my_player_sponsors`, goals counted by hooks in the
  training, duels, `player_career_cups.record_match` and the rewarded-game
  XP hook; premium contract for Stars tops up what was paid), gifts to
  friends — Telegram Stars only — that make the sender a «Меценат», numbered
  limited style items (`my_player_limited_supply`, Stars only), walk-outs,
  trophy showcases and the all-time «Зал славы». Celebrations: only the
  simplest («Кулак вверх») sells for coins;
- player-to-player card exchanges;
- «Трансферный рынок» — player-to-player auction of specific card copies
  (`auction_service.py`): bids are escrowed off the balance and refunded
  when outbid, the market fee is burnt, the listed card is held with
  `is_locked_in_trade`; expired lots close lazily on reads and via the bot
  (`POST /internal/auction/sweep`, SKIP LOCKED like «Футбольный магнат»);
- tasks/achievements (a `played:<mode>` metric counts finished games of any mode
  from its own rows on reading the tasks, no hook in the game), referrals,
  leaderboards and profile;
- благодарность покупателям Stars (`stars_patron_service.py`): по понедельникам топ недели
  получает трофей «Покровитель недели», подарок и личное письмо (бот + окно в игре,
  `related_object_type="stars_patron"`), от `stars_praetorian_threshold` ⭐ за всё время — значок и
  трофей «Преторианец»; неделя закрывается один раз (строка place 0 в `stars_patron_awards`);
- рекламные ссылки и «Подарок за возвращение»: `t.me/<bot>?startapp=penalty_vans` ведёт в
  игру (`lib/startLink.ts`) и пишет метку в `users.acquisition_source`, итоги —
  `backend/scripts/ad_source_stats.sql`; вернувшийся после `comeback_gift_days` получает
  подарок раз в `comeback_gift_cooldown_days` (`comeback_gift_service.py`, бот предупреждает);
- Telegram bot (notifications/reminders) and a React-based administrative panel.

## Stack

- Frontend: React 18, TypeScript, Vite, Zustand, TanStack Query,
  Tailwind CSS, Framer Motion, Axios.
- Backend: Python 3.12, FastAPI, async SQLAlchemy 2, Alembic,
  PostgreSQL, Pydantic v2, PyJWT (admin sessions only).
- Bot: aiogram 3, talks to Postgres directly (not through the backend API).
- Infrastructure: Docker Compose and Nginx.
- Tests: pytest (async, in-memory SQLite) and Vitest.

## Repository structure

- `backend/` — FastAPI API, models, schemas, services and tests.
- `frontend/` — Telegram Mini App and admin panel (same React app, `/admin/*` routes).
- `bot/` — aiogram Telegram bot; reads/writes Postgres directly via its own asyncpg pool.
- `nginx/` — production reverse proxy.
- `docker-compose.yml` — development environment.
- `docker-compose.override.yml` — optional local override (e.g. exposing the
  Mini App through an SSH tunnel); if present it may replace the frontend's
  dev command with a static `build && preview`, which does **not** hot-reload —
  rebuild (`docker compose up -d --build frontend`) after frontend edits when
  this override is active.
- `docker-compose.prod.yml` — production environment.

## Architecture

- **Auth**: a single `POST /auth/session` validates Telegram `initData` (HMAC,
  see `core/security.py`) or, outside Telegram, an `X-Dev-Mode: true` header
  (only honored when `DEV_MODE=true`; the app refuses to start with
  `DEV_MODE=true` under `ENVIRONMENT=production`). The same call returns the
  user profile *and* an admin JWT if `user.is_admin` — the frontend stores
  both; regular API calls send `X-Telegram-Init-Data`/`X-Dev-Mode`, admin API
  calls (`/admin/*`) send `Authorization: Bearer <admin JWT>` instead (see
  `frontend/src/lib/api.ts`'s axios interceptor).
- **Economy config**: almost every tunable number (rewards, hourly limits,
  pack probabilities, Tactico bonuses/rewards, referral rewards, etc.) lives
  on the single `GameConfig` row (id=1), editable from the admin panel
  (`AdminGamesPage.tsx` and friends). Never hardcode economy numbers in
  services or in frontend copy — read them from `game_config_service.get_config()`
  (backend) or from the profile/API response (frontend), so admin changes
  take effect without a deploy.
- **Wallet pattern**: `wallet_service.lock_user_for_update()` does a
  `SELECT ... FOR UPDATE` with `populate_existing=True` (required — the user
  row is typically already in the session's identity map from
  `get_current_user`, so without it you'd silently read stale pre-lock data).
  `credit_coins`/`debit_coins` mutate the locked user in memory and create a
  `CoinTransaction` row; the caller still has to `db.add`/`db.commit`. Any
  coins/cards/packs/exchange mutation should go through this pattern.
- **Mini-game hourly/daily limits**: each mini-game (memory, arena/match,
  saboteur, penalty, free_kick, hangman, tactico, pairs, stratego, magnate, otvetka, fergie, magic, zverobol) has two independent
  counters on `User`: `<game>_hourly_attempts` / `<game>_hour_started_at`
  (a shared cap, `config.hourly_game_limit`, resets on a rolling 1h window —
  see `game_limits_service.py`) and `<game>_rewarded_attempts_today` /
  `<game>_attempts_reset_at` (a per-game daily cap on *rewarded* attempts —
  players can keep playing unrewarded after hitting it, they just get
  `reward_coins=0`). Adding a new mini-game means adding both pairs of
  columns (see `hangman_service.py` for the smallest example) plus an
  Alembic migration.
- **Turn-based game state**: `GameSession`/`TacticoMatch` persist a JSON
  `server_state` blob (guessed letters, per-round picks, deadlines, etc.)
  instead of dedicated tables per step, so a multi-step flow can resume
  across requests. Tactico friend matches are asynchronous: there is no
  background scheduler — stale rounds are resolved lazily by a "sweep"
  function (`_auto_play_overdue_rounds`) that runs opportunistically whenever
  either player's client calls `GET /tactico/matches` or `GET .../{id}`, and
  the frontend polls (`refetchInterval`) while waiting on the other side
  specifically to keep that sweep running promptly. «Футбольный магнат»
  is the exception with ~30 s turns: besides the lazy sweep on reads, the
  bot calls `POST /internal/magnate/sweep` every 10 s
  (`bot/services/magnate_scheduler.py`); each match is taken with
  `FOR UPDATE SKIP LOCKED` and its `next_deadline_at` re-checked under the
  lock, so both paths can run at once without double-processing, and
  client actions carry the match `version` (stale → 409).
- **Idempotency**: deduplication is enforced via DB unique constraints
  (`pack_openings.(user_id, idempotency_key)`, `daily_rewards.(user_id,
  reward_date)`), not an in-memory cache — this is what makes it safe under
  concurrent/retried requests. The `Idempotency-Key` header is plumbed
  through but the actual guarantee comes from the constraint.
- **Errors**: raise `AppError` subclasses from `core/exceptions.py`
  (`NotFoundError`, `ForbiddenError`, `ConflictError`,
  `InsufficientBalanceError`, `RateLimitedError`, `UnauthorizedError`); a
  global handler serializes them to `{"error": {"code", "message",
  "details"}}`. The frontend's axios interceptor (`lib/api.ts`) unwraps this
  into `ApiRequestError`; use `formatGameError`/`err.message` rather than
  re-deriving messages.
- **Rate limiting**: `core/rate_limit.py` is an in-memory sliding window,
  per-process only — fine for a single backend instance, would need a
  Redis-backed limiter before running multiple backend replicas.
- **Referrals**: the referrer relationship is recorded at registration, but
  the referrer's reward/count is only granted on the referred user's first
  *genuine paid* pack purchase (`pack_service.open_pack`) — crediting it at
  registration would let anyone farm rewards with disposable, never-used
  accounts.
- **Bot**: aiogram service that does not call the backend HTTP API — it reads
  and writes Postgres directly through its own `asyncpg` pool (`bot/db.py`).
  When changing a table the bot touches (users, notifications, daily
  rewards, free pack), update both the SQLAlchemy model/migration and the
  bot's raw SQL.
- **Telegram Stars payments**: the Mini App creates a `StarsInvoice`
  (price frozen on it); the bot answers `pre_checkout_query` and, on
  `successful_payment`, first inserts a `stars_payment_receipts` row
  straight into Postgres (the player is already charged — the receipt must
  survive a backend outage), then calls `POST /internal/stars-payments/deliver`
  (`stars_receipt_service.deliver_with_receipt` → idempotent
  `stars_payment_service.deliver_payment`). Every attempt updates the
  receipt (status/attempts/last_error/backoff); the bot's
  `run_stars_payment_retry_loop` retries failed ones, and admins re-deliver
  or refund (`refundStarPayment`) from Магазин → Платежи Stars. A refunded
  receipt is never delivered and a delivered one never refunded (decided
  under the receipt's row lock). Availability is enforced at pre-checkout,
  not at delivery. The bot also serves `/paysupport` and `/terms`.
- **Card locks and squads**: `UserCard.is_user_locked` is the owner's own
  «замок» (`PATCH /collection/cards/lock`, bulk) — a locked copy is never
  sold or burned as material; it still plays and trades. `UserCard.can_burn()`
  is the material check (no squad flag, no trade/admin lock, no «замок»);
  player-tournament squads have no flag on the card, so material/Forge paths
  also check `collection_service.personal_squad_card_ids`. Improving a card
  (stars, diamond feeding, path, skill) is allowed while it plays; the Forge
  destroys the stake, so a squad copy needs `confirm_leave_squad`. Lists
  (`/collection/cards`, album, `/upgrade-cards`) return squad and locked
  copies as their own tiles (`in_personal_squad` flag); the UI shades them
  (`PlayerCard inSquad / userLocked`, `lib/cardLocks.ts`).
- **Card filter**: `users.card_filter_default` (`GET/PUT
  /collection/filter-default`) is the saved default for «Мои карты», the
  album and the Forge (`lib/cardFilter.ts` `useCardFilter`,
  `CardFilterBar`); `/collection/filter-options` lists the owner's countries
  and clubs.
- **Trade anti-farming / «Антифрод»**: `trade_guard_service` gates trades
  (GameConfig `trade_send_min_*`, `trade_daily_coins_receive_cap` — the cap is
  what stops a hub collecting millions in one evening — and `trade_coin_tax_pct`);
  `GameConfig.trades_enabled` switches trading off. Admin «Антифрод»
  (`admin_antifraud_service`, `/admin/antifraud/scan|ban`) finds hubs (coins
  from >= N distinct senders), the farm accounts that fed them and
  registration bursts, and bans in bulk (payers of Stars are flagged, never
  pre-selected; admins are never banned). Admin adjustments may take a balance
  below zero (migration 0164) — used to claw back already-spent farm coins.
- **Frontend routing**: one React app serves both the Mini App (`/`, `/packs`,
  `/play/*`, `/collection`, …) and the admin panel (`/admin/*`, gated by
  `AdminGuard` client-side and `get_current_admin` server-side). State:
  Zustand for client state (`authStore`, `uiStore`, and `matchGuardStore`
  which blocks in-app navigation during a live match and also fires a
  `pagehide` keepalive `fetch` so a real tab close/reload still records a
  forfeit), TanStack Query for server state.
- **Admin analytics**: `user_daily_activity` holds one row per user per
  local day (settings.timezone), written by `activity_service.record_daily_activity`
  from the same once-a-day spot in `core/dependencies.py` that advances the
  login streak (`users.last_seen_at` alone can't answer "came back on day 7").
  `admin_analytics_service.py` (`GET /admin/dashboard/analytics`) derives DAU/
  WAU/MAU, retention cohorts, the new-player funnel, mode popularity and Stars
  monetization from it plus the per-mode tables listed in `MODE_SOURCES` —
  add a new game mode there. History before migration 0150 is backfilled from
  timestamped activity, so it's a lower bound.
- **Alembic revisions** are named sequentially (`0001_...` → current head),
  not autogenerate-hash IDs — follow that convention (`NNNN_short_description.py`)
  and bump `down_revision` to the current head.

## Mandatory rules

- Inspect existing implementation before adding new abstractions.
- Do not invent models, endpoints or fields without checking the code.
- Keep game economy, authorization and probability calculations on backend.
- Never trust values received from frontend for balances, rewards or cards.
- Preserve Telegram initData HMAC validation.
- Use async database access only.
- Any operation involving coins, cards, packs or exchanges must be atomic.
- Use row locking for race-sensitive operations.
- Preserve idempotency for pack opening and other retryable operations.
- Never read, print or edit `.env`; use `.env.example`.
- Do not run destructive Git, Docker or database commands.
- Do not commit or push unless explicitly requested.
- Do not perform unrelated refactoring.
- Update or add tests whenever behavior changes.
- Keep Telegram UI mobile-first and compatible with Telegram theme variables.
- Reuse existing components, schemas, services and error formats.

## Workflow

For tasks affecting several modules:

1. Inspect relevant code.
2. Give a short implementation plan.
3. Implement the smallest coherent change.
4. Run relevant tests and type checks.
5. Review the resulting diff.
6. Summarize changed files and any remaining risks.

Do not stop after writing code if checks are available.

## Commands

### Run development environment

```bash
docker compose up --build
docker compose exec backend python -m app.seed
```

Frontend: http://localhost:5173 · Backend Swagger: http://localhost:8000/api/docs ·
Admin panel: http://localhost:5173/admin (needs a Telegram ID from `ADMIN_TELEGRAM_IDS`,
or the dev-mode user when `DEV_MODE=true`).

### Backend checks

```bash
cd backend
pytest tests/ -v                        # full suite (in-memory SQLite, no Postgres needed)
pytest tests/test_tactico.py -v         # single file
pytest tests/test_tactico.py::test_name -v   # single test
python -c "from app.main import app"    # import/startup sanity check
```

Row-level locking (`SELECT ... FOR UPDATE`) is not exercised by the SQLite
test DB. Concurrency/locking tests that need real Postgres use the `real_pg`
fixture (`tests/conftest.py`, logic in `tests/real_postgres.py`) — use it for
any new one, never a hand-rolled `create_async_engine`:

- They write to a **separate database whose name must end in `_test`**, never
  the app's own: `REAL_POSTGRES_URL` if set, otherwise the process's
  `DATABASE_URL` with `_test` appended (inside the backend container:
  `footycards_test` on the compose `postgres`). Any other database name fails
  the test. A missing test DB is created and `alembic upgrade head`-ed once
  per pytest session; it is disposable — drop it any time.
- Each test snapshots the max primary key of every table and on teardown
  (pass or fail) deletes every row created after it, children first —
  including rows the code under test created (tournaments, transactions,
  user_cards, …). Tests don't write their own cleanup.
- Unreachable server → the tests skip, so plain SQLite runs stay green.

```bash
# inside the dev stack (writes to footycards_test on the compose postgres):
docker compose exec backend pytest tests/ -v
# from the host against the compose postgres (port 5434):
REAL_POSTGRES_URL=postgresql+asyncpg://postgres:<password>@localhost:5434/footycards_test pytest tests/ -v
```

### Database migrations

```bash
cd backend
alembic revision -m "short description"   # then hand-write op.* calls, see existing versions/
alembic upgrade head
# inside docker compose:
docker compose exec backend alembic upgrade head
```

### Frontend checks

```bash
cd frontend
npm run test        # Vitest
npm run typecheck   # tsc -b --noEmit
npm run lint        # eslint .
npm run build
```

## Definition of done

A task is complete only when:

- requested behavior is implemented;
- existing architecture is respected;
- relevant tests pass;
- TypeScript typecheck passes for frontend changes;
- no secrets or generated artifacts were added;
- final response lists modified files and verification results.
