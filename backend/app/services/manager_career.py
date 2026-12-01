"""«Карьера тренера» × «Менеджер»: a user-coach plays the president's club he
coaches in his own «Карьера тренера» — the career stays as it is (its league
of bots, matches, tactics, morale), only the squad is the club's.

- A career season started while he coaches a club carries the club
  (`CareerParticipant.manager_club_id`); `career_service._career_cards`
  then hands the career the club's players instead of his own cards:
  catalog footballers and the president's «Академия» cards as cards,
  the «Мои игроки» / youth / alumni as stand-ins (`club_cards`).
- At the «Менеджер» season start (`manager_service.ensure_season`) a club
  whose coach runs such a career season is linked to it
  (`office["career_link"]`) and drawn into no presidents' league: its
  results come from the career. Every career round of a linked club books
  its match money and players' stats through the manager's own
  `_settle_match` (`after_round`); `manager_service._settle` takes its place
  from the career table (`place_of`) for the pyramid and the season's end.
- The president sees results and analytics only (`view`).
"""
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models.career import CareerParticipant, CareerSeason
from app.models.enums import CardSource, Position, Rarity
from app.models.manager_club import ManagerClub
from app.models.player import Player
from app.services.club_formation_service import get_formation_slots

NPC_BASE = 20_000_000
ALUM_BASE = 30_000_000
KID_BASE = 40_000_000
LINK = "career_link"
ACTIVE = ("pending", "active")


def npc_card_id(npc_id: int) -> int:
    """A catalog footballer's stand-in card id: negative, never a UserCard's,
    a career bot's (-1..-816) or a «Мой игрок»'s (-1_000_000 - user id)."""
    return -(NPC_BASE + npc_id)


def alum_card_id(alum_id: int) -> int:
    return -(ALUM_BASE + alum_id)


def rarity_of(rating: int) -> Rarity:
    """Card rarity by rating: legendary 90+, epic 85–89, rare 80–84."""
    return Rarity.legendary if rating >= 90 else Rarity.epic if rating >= 85 else Rarity.rare if rating >= 80 else Rarity.common


def _card(card_id: int, player, key: str) -> SimpleNamespace:
    """A UserCard-shaped stand-in (UserCardOut validates it) for a club player."""
    return SimpleNamespace(
        id=card_id, player_id=getattr(player, "id", card_id), player=player, serial_number=0,
        acquired_at=datetime(2026, 1, 1, tzinfo=timezone.utc), source=CardSource.admin_grant, finish=None,
        is_locked_by_admin=False, is_locked_in_trade=False, is_in_lineup=False, is_in_tactico_squad=False,
        hidden_from_trade=True, is_user_locked=False, is_main=False, bound_until=None, in_personal_squad=False,
        diamond_rating_bonus=0, stars=0, star_progress=0, star_rating_bonus=0, skill_code=None, skill_level=None,
        path_level=0, path_stage=0, path_rating_bonus=0, from_free_source=False, boosts=None,
        manager_key=key, club_player=True,
    )


def _fake_player(entry: dict, club_name: str) -> SimpleNamespace:
    """The Player of a generated footballer (an alumnus, a scout find, a free agent)."""
    name = str(entry["name"])
    first, _, last = name.partition(" ")
    rating = int(entry["rating"])
    return SimpleNamespace(
        id=0, first_name=first, last_name=last or first, display_name=name, rating=rating,
        attack_rating=rating, defense_rating=rating, rarity=rarity_of(rating), country=entry.get("country") or "",
        club=club_name, position=Position(entry["position"]), image_path=None, quick_sell_price=0, is_active=True,
        is_pack_droppable=False, collection_id=None, collection_name=None, collection_skin=None, edition_size=None,
        chemistry_shield=False, path_talent_code=None, person_key=f"alum:{entry['ref']}", duel_style=None,
        duel_style_auto=None, character_trait="none", character_trait_auto=None,
    )


async def club_cards(db: AsyncSession, club: ManagerClub, config) -> tuple[list, dict[int, dict]]:
    """The club's squad as career cards, and the manager entry of every card id."""
    from app.models.manager_club import ManagerNpc
    from app.services import manager_service as ms

    entries, engine = await ms.build_pool(db, club, config)
    academy = {c.id: c for c in await ms._academy_cards(db, club, config)}
    npcs = {n.id: n for n in (await db.execute(select(ManagerNpc).where(
        ManagerNpc.club_id == club.id, ManagerNpc.status == "active"))).scalars().all()}
    players = {p.id: p for p in (await db.execute(
        select(Player).where(Player.id.in_({n.player_id for n in npcs.values()} or {0})))).scalars().all()}
    cards, by_id = [], {}
    for e in entries:
        kind, card = e["kind"], None
        if kind == "academy" and e["ref"] in academy:
            card = academy[e["ref"]]
        elif kind == "npc":
            p = players.get(npcs[e["ref"]].player_id) if e["ref"] in npcs else None
            if p is not None:
                card = _card(npc_card_id(e["ref"]), p, e["key"])
        elif kind == "alum":
            card = _card(alum_card_id(e["ref"]), _fake_player(e, club.name), e["key"])
        elif e["key"] in engine:  # «Мой игрок», a user's player on contract, the youth
            src = engine[e["key"]]
            card = SimpleNamespace(**{**vars(src), "is_my_player": True, "manager_key": e["key"], "club_player": True})
        if card is not None:
            cards.append(card)
            by_id[card.id] = e
    # The career needs every 4-3-3 position: a hole gets an academy kid, as the club's own XI would.
    filler = ms._division_rating(club.division, config) - ms.FILLER_GAP
    xi, _bench = ms.pick_xi([e for e in entries if any(c is not None and by_id.get(c.id) is e for c in cards)],
                            club.name, filler, "4-3-3")
    for n, e in enumerate(k for k in xi if k["kind"] == "kid"):
        kid = {**e, "ref": f"{club.id}:{n}", "country": ""}
        card = _card(-(KID_BASE + club.id * 100 + n), _fake_player(kid, club.name), e["key"])
        cards.append(card)
        by_id[card.id] = kid
    return cards, by_id


async def coached_club(db: AsyncSession, user_id: int) -> Optional[ManagerClub]:
    """The president's club this user coaches now (his «Менеджер» coach career)."""
    from app.services import manager_coaches as mc

    row = await mc.career_of(db, user_id)
    if row is None or not row.club_id:
        return None
    return await db.get(ManagerClub, row.club_id)


async def participation_club(db: AsyncSession, user_id: int) -> Optional[ManagerClub]:
    """The club the user's current career season plays with, if any."""
    part = (await db.execute(
        select(CareerParticipant).join(CareerSeason).where(
            CareerParticipant.user_id == user_id, CareerParticipant.status.in_(("invited", "accepted")),
            CareerSeason.status.in_(ACTIVE),
        ).order_by(CareerParticipant.id.desc()).limit(1)
    )).scalar_one_or_none()
    if part is None or not part.manager_club_id:
        return None
    return await db.get(ManagerClub, part.manager_club_id)


# --- the «Менеджер» side -----------------------------------------------------------------

def link_of(club: ManagerClub, key: Optional[str] = None) -> Optional[dict]:
    from app.services import manager_staff as staff

    link = staff.office(club).get(LINK)
    if not link or (key is not None and link.get("key") != key):
        return None
    return link


async def link_at_season_start(db: AsyncSession, club: ManagerClub, key: str) -> Optional[dict]:
    """Links the club to its coach's running career season (one with this
    club's squad); the caller keeps it out of the presidents' leagues."""
    from app.services import manager_coaches as mc
    from app.services import manager_staff as staff

    row = await mc.coach_row(db, club.id)
    if row is None or row.kind != "user" or not row.user_id:
        return None
    part = (await db.execute(
        select(CareerParticipant).join(CareerSeason).where(
            CareerParticipant.user_id == row.user_id, CareerParticipant.manager_club_id == club.id,
            CareerParticipant.status == "accepted", CareerSeason.status.in_(ACTIVE),
        ).order_by(CareerParticipant.id.desc()).limit(1)
    )).scalar_one_or_none()
    if part is None:
        return None
    link = {"key": key, "season_id": part.season_id, "team_index": part.team_index, "user_id": row.user_id,
            "rounds": [], "players": {}}
    save_link(club, link)
    return link


def save_link(club: ManagerClub, link: dict) -> None:
    from app.services import manager_staff as staff

    staff.save(club, {**staff.office(club), LINK: link})


def place_of(season: CareerSeason, team_index: int) -> Optional[dict]:
    from app.services.career_service import standings

    for place, row in enumerate(standings(season.state or {}), start=1):
        if row["team_index"] == team_index:
            return {"place": place, "points": row["points"], "gd": row["gf"] - row["ga"], "gf": row["gf"],
                    "played": row.get("played", 0), "teams": len((season.state or {}).get("teams") or [])}
    return None


async def after_round(db: AsyncSession, season: CareerSeason, round_index: int, config) -> None:
    """A career round is played: every linked club's match goes into the
    «Менеджер» — money, the players' stats and bonuses — as its own league
    match would (`manager_service._settle_match`)."""
    import random

    from app.services import manager_coaches as mc
    from app.services import manager_service as ms
    from app.services import manager_staff as staff
    from app.services import player_career_cups as cups
    from app.services.player_career_service import _match_rating

    results = ((season.state or {}).get("results") or [])
    if round_index >= len(results):
        return
    now = datetime.now(timezone.utc)
    for part in season.participants:
        if not part.manager_club_id or part.status != "accepted":
            continue
        club = (await ms._lock_clubs(db, [part.manager_club_id])).get(part.manager_club_id)
        link = link_of(club) if club is not None else None
        if (link is None or link.get("season_id") != season.id or link.get("settled")
                or round_index in link.get("rounds", [])):
            continue
        coach = await mc.coach_row(db, club.id)
        if coach is None or coach.user_id != part.user_id:
            continue  # he no longer coaches it: the career goes on with his squad, the club's season stands still
        match = next((m for m in results[round_index] if part.team_index in (m["home"], m["away"])), None)
        if match is None:
            continue
        home = match["home"] == part.team_index
        side = "a" if home else "b"
        _cards, by_id = await club_cards(db, club, config)
        record = (match.get("lineups") or {}).get(side) or {}
        categories = {s.code: s.category for s in get_formation_slots(record.get("formation") or "4-3-3")}
        lineup = [(by_id[int(x[0])], {"club_card_id": int(x[0]), "category": categories.get(x[2], "MID")})
                  for x in (record.get("xi") or []) if int(x[0]) in by_id]
        events = match.get("events") or []
        engine_match = SimpleNamespace(score_a=match["hs"], score_b=match["as"], event_log=events)
        team = link.get("team") or {"finance": {}, "base": {}}
        rng = random.Random(season.id * 7919 + round_index)
        await ms._settle_match(db, club, {**team, "index": part.team_index}, lineup, engine_match, side, home, club.division,
                               now, rng, config, {"players": {}}, _match_rating, cups, link["key"])
        # The president's analytics: every footballer who played, of any kind.
        own_goals, opp_goals = (match["hs"], match["as"]) if home else (match["as"], match["hs"])
        players = dict(link.get("players") or {})
        for entry, line_card in lineup:
            cid = line_card["club_card_id"]
            goals = sum(1 for e in events if e.get("event_type") == "goal" and e.get("team") == side
                        and (e.get("payload") or {}).get("shooter_id") == cid)
            assists = sum(1 for e in events if e.get("event_type") == "goal" and e.get("team") == side
                          and (e.get("payload") or {}).get("assist_id") == cid)
            k = f"{entry['kind']}:{entry.get('ref') or entry.get('user_id') or cid}"
            t = dict(players.get(k) or {"name": entry.get("name"), "kind": entry["kind"], "line": line_card["category"],
                                        "matches": 0, "goals": 0, "assists": 0, "rating_sum": 0.0})
            t["matches"] += 1
            t["goals"] += goals
            t["assists"] += assists
            t["rating_sum"] = round(t["rating_sum"] + _match_rating(goals, assists, own_goals, opp_goals, rng, line_card["category"]), 2)
            players[k] = t
        stats = {"players": players}
        await mc.after_round(db, club)
        coach = await mc.coach_row(db, club.id)
        if coach is not None:  # he played the match himself in the career — that's coaching
            st = dict(coach.stats or {})
            st["set"] = int(st.get("set", 0)) + 1
            coach.stats = st
            flag_modified(coach, "stats")
        own, opp = (match["hs"], match["as"]) if home else (match["as"], match["hs"])
        link = {**link, "rounds": [*link.get("rounds", []), round_index], "players": stats["players"],
                "form": [*link.get("form", []), "W" if own > opp else "D" if own == opp else "L"][-10:]}
        staff.save(club, {**staff.office(club), LINK: link})


async def view(db: AsyncSession, club: ManagerClub) -> Optional[dict]:
    """For the president: the career league his coach plays — the table, the
    results, who scores — no match to watch."""
    from app.services.career_service import standings

    link = link_of(club)
    if link is None:
        return None
    season = await db.get(CareerSeason, link["season_id"])
    if season is None:
        return None
    state = season.state or {}
    teams = state.get("teams") or []
    names = {i: (t.get("name") or f"Команда {i + 1}") for i, t in enumerate(teams)}
    me = int(link["team_index"])
    names[me] = club.name
    table = [{"place": n, "name": names.get(r["team_index"], ""), "mine": r["team_index"] == me,
              **{k: r.get(k, 0) for k in ("played", "won", "drawn", "lost", "gf", "ga", "points")}}
             for n, r in enumerate(standings(state), start=1)]
    results = []
    for r, round_results in enumerate(state.get("results") or []):
        m = next((x for x in round_results if me in (x["home"], x["away"])), None)
        if m is None:
            continue
        home = m["home"] == me
        own, opp = (m["hs"], m["as"]) if home else (m["as"], m["hs"])
        results.append({"round": r + 1, "opponent": names.get(m["away"] if home else m["home"], ""), "home": home,
                        "own": own, "opp": opp, "outcome": "W" if own > opp else "D" if own == opp else "L"})
    players = sorted(({"name": p.get("name"), "kind": p.get("kind"), "line": p.get("line"), "matches": p.get("matches", 0), "goals": p.get("goals", 0),
                       "assists": p.get("assists", 0),
                       "rating": round(p.get("rating_sum", 0) / p["matches"], 1) if p.get("matches") else None}
                      for p in (link.get("players") or {}).values()), key=lambda p: (-p["goals"], -p["matches"]))
    return {"key": link["key"], "season_id": season.id, "status": season.status, "rounds": len(state.get("fixtures") or []),
            "played": season.rounds_played, "table": table, "results": results[::-1], "players": players[:10],
            "form": link.get("form", [])}


async def club_brief(db: AsyncSession, club_id: Optional[int]) -> Optional[dict]:
    """The coached club on the career page: name and division."""
    club = await db.get(ManagerClub, club_id) if club_id else None
    return {"id": club.id, "name": club.name, "division": club.division} if club is not None else None
