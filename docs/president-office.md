# «Менеджер» → «💼 Кабинет президента»

Financial levers of a «Менеджер» club for players who like money games.
Every amount is club euros (`ManagerClub.budget`) and never becomes coins.

Code: `backend/app/services/manager_finance.py`, models `ManagerLedger`,
`ManagerDeal`, `ManagerLoan` (`models/manager_club.py`), migration
`0230_manager_finance`, routes `/manager/office*` (`routers/manager.py`);
frontend `components/manager/PresidentTab.tsx`, admin
`admin/components/ManagerFinanceFields.tsx` (Админка → Игры → «Менеджер»).

## Numbers

`GameConfig.manager_finance` stores only overrides; `manager_finance.DEFAULTS`
fills the rest (`cfg(config)`), the admin page shows the effective values.
Most sums are a % of the club's division grant (`G`), so they grow with the
division.

## Ledger and report

Every budget change in `manager_service` / `manager_shop` goes through
`manager_finance.book(db, club, kind, amount, season_key, ref=None)` under
the club row lock: it changes the budget and writes a `manager_ledger` row.
`ref` (unique per club) makes a payout happen once (grants, sponsor results,
deposits, shirt sponsor seasons). Money of the transfer window belongs to the coming
season (`upcoming_key`), money of a running league to its season. The report
groups the last 6 seasons into income, expenses and financing (loans,
deposits, the venture fund). The ledger starts empty at 0230.

The office keeps the common transfer window (`manager_finance.window_open` =
the club doesn't play and `manager_service.window_open`): deals, the loan,
the ticket price, IPO, buyback and bonds are shut for every club — one
founded too late included — from this week's season start until it is
settled. Buying and reselling shares stays open all season.

## Club value

Squad value + budget + money in deposits / the venture fund + «Клубная база»
levels × `value_per_base_level` + fans × `value_per_fan` + titles ×
`value_per_title` − the debt. Fans = merchandise buyers + `fans_bonus`
(supporters from tours; they also buy tickets at home matches).

## Deals (one of each kind per club and season — unique row)

Not stadium naming rights: the stadium name is a Stars cosmetic of the style
shop (`manager_shop`, `stadium_name`), so the club sells its shirt instead.

Signed only while the club does not play, for the coming season.

| Kind | Now | During the season | At its end | Campus multiplier |
|---|---|---|---|---|
| sponsor | upfront | bonus per win | by place / title / relegation | «Отдел маркетинга» +% to all sums |
| kit — shirt sponsor (1–3 seasons) | the first season's price | next seasons at their start | — | price = base + «Клубный магазин» level |
| tour | revenue − costs, fans | −fatigue_pct to every line in the first rounds | — | «Клубный отель» cuts costs, «Медиацентр» adds fans |
| tv | expected match income − discount | the club gets no match income | — | «Медиацентр» cuts the discount |
| deposit | stake leaves the budget | — | stake + rate | «Бухгалтерия» raises the rate |
| venture | stake (≤ % of budget) | — | ×multiplier with a chance, else 0 (seeded by deal) | — |
| farm | fee | cheaper loans of footballers, stronger academy kids | — | «Тренировочный центр» makes kids stronger |

Effects are frozen into the league team (`team["finance"]`) in
`manager_service._prepare_club`; results are paid in `_settle` once the
pyramid moves are known (relegation = really moved down).

## Bank loan

Limit = min(G × `loan_grant_pct`, club value × `loan_value_pct`), 1–3
seasons, one open loan per club (partial unique index). At every season start
while it runs the debt grows by the rate («Бухгалтерия» cuts it); the first
season start after the term collects it. Not enough budget → `overdue`: a
penalty on the debt, `ensure_can_transfer` refuses buying / loaning /
signing until it is repaid. Repay any part any time. No deposit while a loan
is open and no loan while money is on deposit (no rate arbitrage).

## Exchange (phase 2, `manager_exchange.py`, migration `0231_manager_exchange`)

Tables `manager_stocks` (one per listed club), `manager_shares` (holder
rows, unique club + holder), `manager_trades` (the tape), `manager_bonds`,
`manager_bond_holdings`. Routes `/manager/exchange*` and `/manager/bonds*`,
frontend `components/manager/ExchangePanel.tsx` («📈 Биржа» section).

- **Shares.** `shares_total` per club; the owner floats up to `ipo_max_pct`
  (always keeps control). Two markets, like a real exchange:
  - *primary* — unsold IPO shares (`unsold`): the buyer pays the issuing
    club, at most `ipo_season_cap_pct` of G per season;
  - *secondary* — a holder lists shares at an ask within ±`ask_band_pct` of
    the price (`manager_shares.listed/ask`, `POST /exchange/{id}/list`): the
    buyer pays the seller, the issuer gets nothing; or sells at once to the
    exchange at the price − `exchange_spread_pct` (`pool`; reselling pool
    shares pays nobody).
  A buy walks the offers cheapest first (at one price: holders' asks, the
  IPO, the pool). A burnt `exchange_fee_pct` on each side; one holder owns
  at most `holder_max_pct`; buyers pass `trade_guard_service.ensure_can_give`
  (no fresh multi-accounts pumping a club). What the owner gets from a high
  price: the next IPO raises more and the capitalization shows the club's
  worth; the secondary market is between investors.
- **Price.** base = club value without budget/invested money ÷ shares, ×
  form % = 100 + (ppg − 1.4)·`price_ppg_pct` + (last-5 ppg − 1.4)·
  `price_form_pct`, clamped to `price_min_pct..price_max_pct`. Set at
  listing and at every season start (`season_open`), recomputed after each
  round (`after_round`); trading never moves it, so there is nothing to
  pump. A trade first resolves the issuer's due round (`_fresh`).
- **Dividends.** At `season_end`: `dividend_pct` of the season profit
  (ledger income + expenses, excluding `dividend_out`) split per share;
  ledger refs make it pay once.
- **Buyback** (window only): unsold shares free, then pool shares at the
  price, then holders pro rata at price + `buyback_premium_pct`.
- **Bonds.** Units of `bond_unit_eur`, coupon chosen in
  `bond_rate_min_pct..bond_rate_max_pct`, 1..`bond_seasons_max` seasons,
  limit min(G × `bond_grant_pct`, value × `bond_value_pct`), one holder ≤
  `bond_holder_max_pct`. `selling` → `active` at the issuer's season start
  (unsold units dropped); coupon at every season end, principal with the
  last; can't pay → `default`, transfers blocked (`default_block`) until
  `repay_bond`.
- `exchange_enabled` switches the whole thing off.

## Phase 3: matchday, injuries, «Лучший президент» (migration `0232_manager_tickets`)

- **Ticket price** (`manager_clubs.ticket_pct`, `POST /manager/office/tickets`,
  window only, frozen into the league team's `finance.ticket_pct` at the
  season start). Attendance = 100 − (price − 100) × `ticket_elasticity`
  within `ticket_attendance_min_pct..max_pct`; a home match's tickets (the
  stadium and tour fans) × price × attendance; the home side gets
  (attendance − 100) × `ticket_support_pct` % on every line
  (`finance.support_mods`); at the season end fans change by
  (attendance − 100) × `ticket_fans_per_pct`. The money peaks around +30 %.
- **Injuries** (`manager_service._injury`, after every league match): with
  `injury_chance_pct` (cut by «Медцентр», `snap.injury_pct`) one of the
  club's live / catalog / academy players (never «Мой игрок») misses
  `injury_rounds_min..max` rounds — `league.state["injuries"][club_id][key]
  = {back, rounds, cost, name}`, the roster skips him until `back`; the
  treatment (`injury`) is `injury_treatment_pct` of his value. Seeded per
  league/round/club, so a replay is the same.
- **Insurance** — a season deal (`insurance`): the premium
  `insurance_premium_pct` of G (−`insurance_medical_cut_pct` per «Медцентр»
  level, at most −50 %); the season's treatments are paid back by
  `insurance_cover_pct` (`insurance_in`).
- **«Лучший президент»** (`GET /manager/office/rating`, `finance.rating`):
  the season's profit (income + expense groups of the report for the
  running or last season) and the capital (budget + deposits and venture +
  shares at the price + bonds held − the loan debt − own bonds sold), top
  `rating_size` and my place.

## Decisions of the president (no migration: `manager_clubs.office` JSON + ledger refs)

- **Season budget** (`manager_budget.py`, `PUT /manager/budget`, `GET /manager/decisions`):
  in the window the president splits the pot (budget + the coming grant) into
  articles `budget_articles` (wages / transfers / the club — ledger kinds per
  article), the rest is the reserve. At season end (`season_end`, after
  `finance.season_end` in `_settle`) an article overspent by more than
  `budget_tolerance_pct` costs `budget_fans_penalty` fans each; all within plan
  → `budget_bonus` of `budget_bonus_pct` of the unspent (cap
  `budget_bonus_max_pct` of the grant), ref `budget:<key>`.
- **Hands-on** (`ACTOR` ContextVar, `act()`): each decision is counted as the
  president's or the assistant's (`office["acts"]`). From `hands_on_min`
  decisions the season pays `hands_on_fans` and `hands_on_bonus_pct` of the
  grant × the president's share (ref `hands_on:<key>`).
- **Achievements** `president_achievements` (goal, `reward_pct` of the
  grant): claimed once, ledger kind `achievement`, ref `ach:<code>`.
- **Analyst finance review** (`review`, with «Аналитик» only): income /
  expense / profit, the top costs, deals' net (`DEAL_LINES`), the budget rows
  and advice.
- **Assistant fine rules**: separate `transfer_limit` / `renew_limit` within
  `limit`, `min_sale`, untouchables `keep` (`npc:<id>` / `live:<contract>`),
  `mode` "act" | "advise". In "advise" every would-be action is a log line
  with an `action`; `POST /manager/assistant/advice/{id}` runs it as the
  president's own decision.
- **Sporting director** (staff role `director`, `GET /manager/staff/director`,
  budget `POST /manager/staff/director/budget`): for empty XI places and
  expiring footballers proposes `staff_effects.director` options from the
  catalog within his budget.
- **Staff conflicts** (`manager_conflicts.py`): after `conflict_rounds`, when
  both roles of a `staff_conflicts` template are hired, an event with slot
  CONFLICT_SLOT + round.
- **Tips lead to the action**: every «Сегодня в клубе» item carries a
  `target`; the frontend (`lib/managerFocus.ts`) opens its tab and sub-section
  and lights `[data-focus=<target>]`; the home tile links `?go=<tab>:<target>`.

## «Штат»: the round table (migration `0309_manager_staff_departments`)

Ten departments sit around the table with the president at its head (his
Telegram photo): coach, sporting director, scout, academy director (rating
points to the academy kids — `academy_pts` on the filler), physio, transport
(`away_pct` to every line away), stadium director (`stadium_pct` at home),
press, marketing, finance director (`finance_pts` off the loan rate, half on
deposits). `staff_slots` by division limits the taken seats. The old
`driver` became `transport`, the old `agent` became `academy`.

- **Fleet** (`fleet`, office `fleet`): a bus and a plane bought level by level
  for club euros (`price_pct` of the grant, window only, needs the head of
  transport), `upkeep_pct` booked at the season start (`fleet_upkeep`, can't
  pay → sold), `away_pct` / `injury_pct` folded into the snapshot.
- **Orders** (`staff_orders`, `POST /manager/staff/orders/{role}`): once a
  season per department (ledger ref `order:<role>:<key>`): fans now, form for
  the next rounds of the running league, or an injured footballer back.
- Art drops into `frontend/src/assets/manager/staff/<code>.webp`:
  `council_table`, `seat_empty` and the fleet codes (`minibus`, `coach_bus`,
  `liner`, `charter`, `jet`); without a file the UI draws its own.

## «🌍 Филиал академии» (`manager_filial.py`)

- Один филиал на клуб: регион (`REGIONS`: Европа с Восточной Европой, Украиной и Россией, Южная Америка, Африка, Азия, Северная и Центральная Америка) и страна (только вид). Открытие и постройки — за монеты (`filial_open_coins`, `filial_*_coins`).
- Постройки: «Тренировочные поля» (+1 к пику за уровень), «Интернат» (+1 контракт за уровень, до 3; на последнем уровне выпуск раз в `filial_every_min` сезонов), «Скаут-офис» (+1 кандидат, затем выше потенциал), «Спортзал» (спад на сезон позже за уровень).
- Выпуск раз в `filial_every` сезонов, только пока есть свободный контракт: `filial_candidates` кандидатов (seeded по филиалу и сезону), пик скрыт, виден потенциал звёздами. Пик = рейтинг дивизиона + потенциал + поля.
- Карьера: 1 сезон = 1 год; с `filial_start_age` рост до пика к `peak_age`, держится до `decline_age`, затем −`filial_decline` за сезон; пенсия в `retire_age`. Зарплата — в начале сезона как у всех (`wage_bill`); не оплатил — рынок выкупает. Повышение клуба: пик каждого ещё растущего выпускника клуба +`filial_promotion_peak`, но не выше, чем у выпуска в новом дивизионе (рейтинг дивизиона + его потенциал + поля его филиала); вся кривая сдвигается, строка в уведомлении о повышении.
- Продажа: рынку по `manager_sell_back_pct` один раз в сезон на клуб; другим президентам — только в пределах `filial_min_price_pct`..`filial_max_price_pct` стоимости, комиссия `filial_fee_pct` сгорает, одна и та же пара клубов торгует снова через `filial_pair_cooldown_seasons` (защита от слива своим/второму аккаунту).
- Второй филиал — идея на будущее, не реализован.
- За звёзды (только удобство и вид, не сила): «Срочный выпуск» (75 ⭐, выпуск сейчас при свободном контракте, не чаще раза в интервал выпуска), «Переброс выпуска» (75 ⭐, раз на выпуск), «Скаутский отчёт» (50 ⭐, точный пик кандидатов), «Имя академии» (99 ⭐), скины шапки (49 ⭐). Покупка — кредит в `extras.credits`, применяется сразу, если можно; доставка никогда не отказывает. Цены — `filial_*_stars`.
- «Зал выпускников» — 10 лучших выпускников филиала за всё время по пику.
- Выбор региона — на карте мира (`world_map.webp`, значки `filial_pin_<регион>`; позиции — `PINS` в `FilialPanel.tsx`).

## «🔭 Скаутская миссия» (`manager_scout.py`, таблица `manager_scout_trips`)

- Задание скауту: регион и страна (`manager_filial.REGIONS`), линия (GK / DEF / MID / FWD), профиль — «Самородок» (16–17 лет, низкий рейтинг, большой потенциал; пик = рейтинг + `scout_grow_gap`) или «Готовый» (21–23 года, почти на пике; `scout_ready_gap`) — и длина: короткая или долгая (`scout_trip_hours`, `scout_dossiers`, `scout_real_pct` — пары [короткая, долгая]). Одна поездка за раз; первая в сезоне бесплатна, следующие — `scout_trip_pct` % гранта дивизиона из бюджета (статья «Скаутские поездки», `scout_trip`).
- В пути скаут пишет домой (дневник по доле пути). Вернувшись (лениво при чтении), пишет отчёт: досье — бот-футболисты страны, seeded по поездке; рейтинг — вилкой, она уже у скаута выше редкостью (житель на месте «scout» в «Штате»), потенциал звёздами (шкала `scout_potential_max`), черта характера (`TRAITS`: «Трудяга» +1 к пику, «Вундеркинд» ранний темп, «Поздний цветок» поздний темп и пик +2, «Лидер» спад на сезон позже, «Сорвиголова» пик +2 и пенсия на 2 раньше, «Тихоня») и скрытый темп роста (ранний / ровный / поздний — форма кривой к пику, `TEMPO_POWER` в `manager_filial.rating_at`; виден через `TEMPO_SHOWS` сезонов). Регион своего филиала — +1 досье и вилка уже.
- Одна находка поездки подписывается в свои места скаута (`scout_slots`, и в пределах `manager_squad_max`): строка `manager_alumni` с `source="scout"` без филиала (`scout_club_id` — чей скаут нашёл), поэтому заявка «alum», кривая карьеры, зарплата, рынок выпускников и бонус за повышение — общие с филиалом. Продажа/отпуск — через эндпоинты выпускников.
- Реальная карта «Академия» на просмотре: шанс по длине, не больше одной за сезон; страна задания (по возможности линия), только карты пути из каталога, без номерных и без событийных коллекций. Оставить — `scout_real_coins` монет (карта в коллекцию, `CardSource.game_reward`), отказаться — пропадает.
- За звёзды (только удобство): «Срочный перелёт» (`scout_rush_stars`, скаут сразу с отчётом), «Проверка досье» (`scout_check_stars`, точный рейтинг). Ключ `manager:scout:<что>`; покупка, которую сейчас нельзя применить, ждёт кредитом в `office["scout_credits"]`.
- «Зал находок» — 10 лучших находок скаута клуба за всё время по пику (и после продажи).
- API: `GET /manager/scouting`, `POST /manager/scouting/trip | sign | real` (не путать с `GET /manager/scout` «Менеджер Pro»).
- Арт: `frontend/src/assets/manager/scout/{hero,travel}.webp`, значки `assets/manager/icons/{pres_scout,scout_young,scout_ready,scout_report,scout_rush,scout_check,scout_find,scout_hall}.webp`; без файлов — градиенты и эмодзи.

## «🚪 Раздевалка» (`manager_dressing.py`, под составом во вкладке «Клуб»)

- Капитан (`office["captain"]`, `POST /manager/dressing/captain`): любой игрок состава, кроме воспитанников. Если он в старте матча лиги — +`dress_captain_pct` % всем линиям, а брожение тише на `dress_captain_calm_pct` %.
- Настроение: футболист по контракту, из каталога, выпускник или находка скаута, который `dress_bench_rounds` туров подряд не попадает в заявку (старт + скамейка матча), недоволен и просит трансфер (одно уведомление). Каждый недовольный — −`dress_unrest_pct` % всем линиям (не больше `dress_unrest_max_pct`). Серии лежат в состоянии лиги (`state["mood"]`), новый сезон начинается спокойно.
- Любимец трибун: в начале сезона лучший бомбардир клуба из тех, кого можно потерять (от `dress_fav_goals` голов, `office["favourite"]`). Если прошлогоднего любимца в составе нет (продан, отпущен — не пенсия), первые `dress_boycott_rounds` домашних матча билеты приносят на `dress_boycott_pct` % меньше (`team["dressing"]["boycott"]`).
- `GET /manager/dressing` — капитан, настроения, брожение, любимец, остаток бойкота.

## Дерби и «Сборная недели»

`manager_rivals.py`, без таблиц: `office["rivals"]` хранит личные встречи с каждым клубом
другого президента (игры, победы, мячи, серия). Клуб, с которым сыграно больше всего
(не меньше `derby_min_meetings`), — заклятый враг; матч с ним — дерби: билеты хозяина
×`derby_ticket_pct` %, оба президента получают итог, `derby_streak` побед подряд — трофей
в `office["derby_trophies"]`. После `_settle` лучшие «Мои игроки» каждой лиги по средней
оценке (от `totw_min_matches` матчей) собираются в 4-3-3 и получают `totw_xp` опыта.

## Музей клуба

`manager_museum.py`: выпускник филиала или находка скаута, завершивший карьеру в клубе
после `legend_seasons`+ сезонов, — легенда: +`legend_ticket_pct` % к домашним билетам
(до `legend_max_pct`), замораживается в команде лиги на старте сезона вместе с
«Раздевалкой». Музей показывает титулы, лучший дивизион и трофеи дерби (вкладка «Стиль»).

## Сеть скаутов

`manager_scout_net.py`: до `scout_net_max` региональных скаутов (регион → страна, линия или
любая) в `office["scout_net"]`. На старте сезона каждому платится оклад `scout_net_pct` %
бюджета дивизиона (статья «Сеть скаутов», один раз за сезон; не хватает бюджета — скаут уходит),
и каждый присылает одно досье (сид: клуб + сезон + регион, качество — главный скаут, филиал в
регионе — свой). Досье ждут до следующего старта; подписанное занимает место находки скаута.

## Аренда молодых

`manager_loans.py`, без таблиц. В трансферное окно владелец выпускника или находки скаута
не старше `loan_max_age` предлагает его на сезон клубу другого президента, с которым уже
играл или стоит в одной лиге (`office["loan_offers"]` того клуба + уведомление). Принял —
игрок сезон играет там (`club_id` = арендатор, он платит зарплату), продать, отпустить или
выставить его не может никто, а дома он продолжает занимать контракт филиала / место
скаута. На старте следующего сезона `return_due` (до подготовки клубов) возвращает его:
+`loan_peak_bonus` к пику, пока он растёт; в «Сделках» обоих клубов — запись.

## Еврокубок

`manager_euro.py`. На старте сезона (после «Кубка менеджеров») 8 сильнейших клубов —
сначала высший дивизион, потом рейтинг замороженного состава — сидом сезона делятся на две
группы по четыре. Группа играет круг (3 тура), двое лучших каждой группы — в полуфиналы
крест-накрест (A1–B2, B1–A2), затем финал; ничья в плей-офф — пенальти. Туры — в
`euro_round_hours` после конца предсезонки, бот и чтение (`resolve`). Призовые
`euro_prizes_pct` % бюджета дивизиона (победитель, финалист, полуфинал, группа) — раз за сезон;
титул в `office["euro_titles"]`, видно в музее. Своей таблицы нет: строка `manager_cups` с ключом
«E» + сезон, обычный кубок её пропускает (`NOT_EURO`).

## Стадион по секциям

`manager_stadium.py`, без таблиц: `office["stadium"]` = {"built", "build"}. Три секции —
VIP-ложи, фан-сектор, крыша; списки в GameConfig в этом порядке: `stadium_cost_pct` (% бюджета
дивизиона), `stadium_build_seasons`, `stadium_ticket_pct`, `stadium_support_pct`. Заказ — в окно,
одна стройка за раз, из свободного бюджета (статья «Стройка стадиона»). Секция открывается на
старте сезона `shift_key(upcoming, seasons)`, построенные замораживаются в `team["stadium"]`:
+% к домашним билетам (после цены, бойкота и дерби) и +% всем линиям дома (после поддержки трибун).
