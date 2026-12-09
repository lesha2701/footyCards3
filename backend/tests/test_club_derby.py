"""«Клубные матчи»: «Матч Академии» (duels of path cards / diamonds /
«Воспитанник») and «Матч сборных» (the members' «Мои игроки» as one XI) —
pairing, entries, taps and the settlement."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

import app.core.rate_limit as rate_limit_module
from app.models.card import UserCard
from app.models.club import Club, ClubMember
from app.models.club_derby import ClubDerby
from app.models.club_reward import ClubRewardGrant
from app.models.enums import CardSource, Position, Rarity
from app.models.my_player import MyPlayer
from app.services import club_derby_service as svc
from app.services.club_league_service import week_start_for
from app.services.game_config_service import get_config
from tests.factories import create_player, get_user_by_telegram_id
from tests.utils import telegram_headers


@pytest.fixture(autouse=True)
async def _seed(db_session):
    rate_limit_module._hits.clear()
    for position in (Position.GK, Position.GK, Position.LB, Position.LB, Position.CB, Position.CB, Position.RB,
                     Position.RB, Position.CDM, Position.CM, Position.CAM, Position.LM, Position.RM, Position.LW,
                     Position.LW, Position.ST, Position.ST, Position.RW):
        await create_player(db_session, position=position)


async def _register(client, db_session, telegram_id, bot_token):
    headers = telegram_headers(telegram_id, bot_token)
    assert (await client.post("/api/v1/auth/session", headers=headers)).status_code == 200
    user = await get_user_by_telegram_id(db_session, telegram_id)
    user.balance = 100_000
    user.last_seen_at = datetime.now(timezone.utc)
    await db_session.commit()
    return headers, user


async def _club(client, db_session, bot_token, base_id, name, members=2):
    cap_h, captain = await _register(client, db_session, base_id, bot_token)
    club_id = (await client.post("/api/v1/clubs", headers=cap_h, json={
        "name": name, "club_type": "open", "logo_shape": "shield", "logo_color": "#FF0000",
    })).json()["id"]
    people = [(cap_h, captain)]
    for i in range(1, members):
        h, u = await _register(client, db_session, base_id + i, bot_token)
        assert (await client.post(f"/api/v1/clubs/{club_id}/join", headers=h)).status_code == 200
        people.append((h, u))
    return club_id, people


def _at(monkeypatch, moment):
    monkeypatch.setattr(svc, "_now", lambda: moment)


async def test_academy_pairing_entries_taps_and_settlement(client, db_session, bot_token, monkeypatch):
    c = svc.cfg(await get_config(db_session))
    kickoff = svc.kickoff_for(week_start_for(), "academy", c)
    _at(monkeypatch, kickoff - timedelta(hours=30))

    a_id, [(a_h, a_cap), (a2_h, a2)] = await _club(client, db_session, bot_token, 923000, "Альфа")
    b_id, [(b_h, b_cap), (b2_h, b2)] = await _club(client, db_session, bot_token, 923100, "Бета")
    for user, rating in ((a_cap, 90), (a2, 88), (b_cap, 70)):
        player = await create_player(db_session, rarity=Rarity.diamond, rating=rating)
        db_session.add(UserCard(owner_id=user.id, player_id=player.id, source=CardSource.seed))
    await db_session.commit()

    async def enter(headers):
        view = (await client.get("/api/v1/clubs/me/derby/academy", headers=headers)).json()
        pick = next(x for x in view["candidates"] if x["kind"] == "card")
        res = await client.post("/api/v1/clubs/me/derby/academy/entry", headers=headers, json={"kind": "card", "id": pick["id"]})
        assert res.status_code == 200
        return res.json()

    # Before the pairing: a placeholder, the rival not known yet — entries already open.
    view = await enter(a_h)
    assert view["rival"]["name"] is None and not view["rival"]["is_npc"]
    await enter(a2_h)
    assert (await db_session.execute(select(func.count(ClubDerby.id)))).scalar_one() == 1
    await client.get("/api/v1/clubs/me/derby/academy", headers=b2_h)  # B's own placeholder
    assert (await db_session.execute(select(func.count(ClubDerby.id)))).scalar_one() == 2

    # The pairing merges the two placeholders; A's entries move along.
    before = kickoff - timedelta(hours=1)
    _at(monkeypatch, before)
    await svc.ensure_week(db_session, "academy", c, before)
    derby = (await db_session.execute(select(ClubDerby).where(ClubDerby.kind == "academy"))).scalar_one()
    assert {derby.club_a_id, derby.club_b_id} == {a_id, b_id}
    view = await enter(b_h)
    assert view["rival"]["name"] == "Альфа" and len(view["my_lineup"]) == 1 and view["rival_entries"] == 2
    # A card that isn't a diamond / path card can't be fielded.
    common = await create_player(db_session, rarity=Rarity.common, rating=99)
    card = UserCard(owner_id=b2.id, player_id=common.id, source=CardSource.seed)
    db_session.add(card)
    await db_session.commit()
    assert (await client.post("/api/v1/clubs/me/derby/academy/entry", headers=b2_h,
                              json={"kind": "card", "id": card.id})).status_code == 404

    # Kick-off: pairs fixed, episode 0 live — its owners tap.
    _at(monkeypatch, kickoff + timedelta(seconds=2))
    view = (await client.get("/api/v1/clubs/me/derby/academy", headers=a_h)).json()
    assert view["current"]["i"] == 0 and len(view["pairs"]) == 2
    assert view["pairs"][1]["rival"]["label"] == "Запасной"
    # A filler is never stronger than whom it meets: the duel stays winnable.
    assert view["pairs"][1]["rival"]["rating"] < view["pairs"][1]["mine"]["rating"]
    first = view["pairs"][0]["mine"]["user_id"]
    tapper = a_h if first == a_cap.id else a2_h
    res = (await client.post("/api/v1/clubs/me/derby/academy/tap", headers=tapper, json={"episode": 0, "taps": 500})).json()
    assert res["accepted"] == c["tap_cap"] and res["bonus_pct"] == c["tap_bonus_pct"]
    assert (await client.post("/api/v1/clubs/me/derby/academy/tap", headers=tapper,
                              json={"episode": 0, "taps": 5})).json()["accepted"] == 0
    # Not your episode.
    other = a2_h if tapper is a_h else a_h
    assert (await client.post("/api/v1/clubs/me/derby/academy/tap", headers=other,
                              json={"episode": 0, "taps": 5})).status_code == 409

    # After the last window: everything resolved and settled once.
    after = kickoff + timedelta(seconds=c["academy_episode_seconds"] * 3)
    _at(monkeypatch, after)
    view = (await client.get("/api/v1/clubs/me/derby/academy", headers=b_h)).json()
    assert view["status"] == "finished" and len(view["episodes"]) == 2
    assert view["episodes"][0]["taps_rival"] == c["tap_cap"]
    await svc.sweep(db_session, after)
    grants = (await db_session.execute(select(ClubRewardGrant).where(ClubRewardGrant.source == "derby_acad"))).scalars().all()
    assert len(grants) == 2
    by_club = {g.club_id: g for g in grants}
    assert sorted(by_club[a_id].eligible_user_ids) == sorted([a_cap.id, a2.id])
    assert by_club[b_id].eligible_user_ids == [b_cap.id]
    a_club, b_club = await db_session.get(Club, a_id), await db_session.get(Club, b_id)
    await db_session.refresh(a_club)
    await db_session.refresh(b_club)
    assert a_club.derby_rating + b_club.derby_rating == 2000


async def test_team_match_xi_of_my_players_club_taps_and_rewards(client, db_session, bot_token, monkeypatch):
    c = svc.cfg(await get_config(db_session))
    kickoff = svc.kickoff_for(week_start_for(), "team", c)
    _at(monkeypatch, kickoff - timedelta(hours=1))
    a_id, a_people = await _club(client, db_session, bot_token, 927000, "Сборная А", 3)
    b_id, b_people = await _club(client, db_session, bot_token, 927100, "Сборная Б", 2)
    (a_h, a_cap), (a2_h, a2), (a3_h, a3) = a_people
    (b_h, b_cap), (_b2_h, _b2) = b_people
    # «Мои игроки»: two in A (a3 has none — he only cheers), one in B.
    for user, atk, pos in ((a_cap, 80, Position.ST), (a2, 70, Position.CB), (b_cap, 75, Position.CM)):
        db_session.add(MyPlayer(user_id=user.id, name=f"Игрок{user.id}", position=pos, attributes={"atk": atk, "def": atk}))
    await db_session.commit()

    view = (await client.get("/api/v1/clubs/me/derby/team", headers=a_h)).json()
    assert view["exists"] and view["rival"]["name"] == "Сборная Б"  # paired: both clubs eligible
    assert [p["user_id"] for p in view["lineup"]] == [a_cap.id, a2.id] and view["in_xi"]
    assert (await client.get("/api/v1/clubs/me/derby/team", headers=a3_h)).json()["in_xi"] is False

    # Kick-off: the XI is fixed and filled with bots; every member taps for the team.
    _at(monkeypatch, kickoff + timedelta(seconds=1))
    view = (await client.get("/api/v1/clubs/me/derby/team", headers=a3_h)).json()
    assert len(view["lineup"]) == c["team_slots"] and view["lineup"][2]["label"] == "Запасной"
    assert view["current"]["i"] == 0 and view["episodes_total"] == c["team_moments"]
    first = (await client.post("/api/v1/clubs/me/derby/team/tap", headers=a3_h, json={"episode": 0, "taps": 500})).json()
    assert first["accepted"] == c["tap_cap"] and first["club_total"] == c["tap_cap"]
    second = (await client.post("/api/v1/clubs/me/derby/team/tap", headers=a_h, json={"episode": 0, "taps": 10})).json()
    assert second["club_total"] == c["tap_cap"] + 10
    full = c["tap_cap"] * c["team_full_tappers"]
    assert second["bonus_pct"] == round((c["tap_cap"] + 10) / full * c["tap_bonus_pct"], 1)
    # A window that isn't running takes nothing.
    assert (await client.post("/api/v1/clubs/me/derby/team/tap", headers=a_h,
                              json={"episode": 3, "taps": 10})).json()["accepted"] == 0

    # The end: all moments rolled, settled once; the cheerer is paid too.
    after = kickoff + timedelta(seconds=c["team_moment_seconds"] * (c["team_moments"] + 1))
    _at(monkeypatch, after)
    view = (await client.get("/api/v1/clubs/me/derby/team", headers=b_h)).json()
    assert view["status"] == "finished" and len(view["episodes"]) == c["team_moments"]
    assert view["episodes"][0]["taps_rival"] == c["tap_cap"] + 10
    for ep in view["episodes"]:
        assert (ep["scorer"] is not None) == ep["goal"]
    assert view["score_mine"] + view["score_rival"] == sum(ep["goal"] for ep in view["episodes"])
    await svc.sweep(db_session, after)
    grants = (await db_session.execute(select(ClubRewardGrant).where(ClubRewardGrant.source == "derby_team"))).scalars().all()
    by_club = {g.club_id: g for g in grants}
    assert sorted(by_club[a_id].eligible_user_ids) == sorted([a_cap.id, a2.id, a3.id])
    assert by_club[b_id].eligible_user_ids == [b_cap.id]


async def test_latecomer_plays_an_npc_and_small_club_has_no_match(client, db_session, bot_token, monkeypatch):
    c = svc.cfg(await get_config(db_session))
    before = svc.kickoff_for(week_start_for(), "academy", c) - timedelta(hours=2)
    _at(monkeypatch, before)
    await svc.ensure_week(db_session, "academy", c, before)  # the week is paired already
    _cid, [(h, _cap), _] = await _club(client, db_session, bot_token, 924000, "Одиночки", 2)
    view = (await client.get("/api/v1/clubs/me/derby/academy", headers=h)).json()
    assert view["exists"] and view["rival"]["is_npc"]
    _cid, [(solo_h, _solo)] = await _club(client, db_session, bot_token, 924100, "Соло", 1)
    view = (await client.get("/api/v1/clubs/me/derby/academy", headers=solo_h)).json()
    assert not view["exists"] and view["min_members"] == c["min_members"]
    overview = (await client.get("/api/v1/clubs/me/derby", headers=h)).json()
    assert [m["kind"] for m in overview["matches"]] == ["academy", "team"]
    assert overview["matches"][0]["exists"] and overview["matches"][0]["my_entry"] is False


async def test_team_match_against_npc_and_empty_club_is_cancelled(client, db_session, bot_token, monkeypatch):
    c = svc.cfg(await get_config(db_session))
    kickoff = svc.kickoff_for(week_start_for(), "team", c)
    _at(monkeypatch, kickoff - timedelta(hours=2))
    await svc.ensure_week(db_session, "team", c, kickoff - timedelta(hours=2))
    _cid, [(h, cap), _] = await _club(client, db_session, bot_token, 928000, "Без игроков", 2)
    assert (await client.get("/api/v1/clubs/me/derby/team", headers=h)).json()["rival"]["is_npc"]
    _at(monkeypatch, kickoff + timedelta(seconds=1))
    view = (await client.get("/api/v1/clubs/me/derby/team", headers=h)).json()
    assert view["status"] == "cancelled"  # nobody has a «Мой игрок» — no match, no reward
    assert (await db_session.execute(select(func.count(ClubRewardGrant.id)))).scalar_one() == 0


def test_config_validation():
    assert svc.validate({"team_moments": 8})["team_moments"] == 8
    for bad in ({"nope": 1}, {"tap_cap": -1}, {"academy_hour": 30}, {"team_weekday": 7}, {"team_slots": 12},
                {"team_goal_chance_pct": 101}, {"strength_k": 0}):
        with pytest.raises(ValueError):
            svc.validate(bad)


def test_rolls_are_deterministic_and_taps_help():
    c = dict(svc.DEFAULTS)
    a = svc.roll_episode(42, 0, 80, 80, 0, 0, c)
    assert a == svc.roll_episode(42, 0, 80, 80, 0, 0, c)
    boosted = svc.roll_episode(42, 0, 80, 80, c["tap_cap"], 0, c)
    assert boosted["p_a"] > a["p_a"] == 0.5 and boosted["bonus_a"] == c["tap_bonus_pct"]

    xi = [{"name": "Форвард", "position": "ST", "rating": 70, "user_id": 1}, {"name": "Вратарь", "position": "GK", "rating": 70}]
    m = svc.roll_moment(7, 3, xi, xi, 0, 0, c)
    assert m == svc.roll_moment(7, 3, xi, xi, 0, 0, c) and m["p_a"] == 0.5
    full = c["tap_cap"] * c["team_full_tappers"]
    assert svc.roll_moment(7, 3, xi, xi, full, 0, c)["bonus_a"] == c["tap_bonus_pct"]
    assert svc.roll_moment(7, 3, xi, xi, full * 3, 0, c)["bonus_a"] == c["tap_bonus_pct"]  # capped
    # The keeper never scores.
    for i in range(40):
        m = svc.roll_moment(i, i, xi, xi, 0, 0, {**c, "team_goal_chance_pct": 100})
        assert m["goal"] and m["scorer"]["name"] == "Форвард"
    # A member's player scores far more often than a filler of the same line.
    mixed = [{"name": "Игрок", "position": "ST", "rating": 70, "user_id": 1}, svc._bot("Запасной", 50, "ST")]
    goals = [svc.roll_moment(i, i, mixed, mixed, 0, 0, {**c, "team_goal_chance_pct": 100})["scorer"]["name"]
             for i in range(200)]
    assert goals.count("Игрок") > goals.count("Запасной") * 2


async def test_prospect_gets_duel_xp_from_taps(client, db_session, bot_token):
    from types import SimpleNamespace

    from app.models.academy_prospect import AcademyProspect
    from tests.test_prospect import NEW

    c = svc.cfg(await get_config(db_session))
    cap = c["tap_cap"]
    assert svc.prospect_xp(c, False, 0) == c["academy_prospect_xp"]
    assert svc.prospect_xp(c, True, cap * 5) == (
        c["academy_prospect_xp"] + c["academy_prospect_win_xp"] + c["academy_prospect_tap_xp"])  # taps capped
    assert svc.prospect_xp(c, False, cap // 2) == c["academy_prospect_xp"] + c["academy_prospect_tap_xp"] * (cap // 2) // cap

    headers, user = await _register(client, db_session, 884100, bot_token)
    assert (await client.post("/api/v1/prospect", json=NEW, headers=headers)).status_code == 200
    uid = user.id
    prospect = (await db_session.execute(select(AcademyProspect).where(AcademyProspect.user_id == uid))).scalar_one()
    before = prospect.xp

    kid = {"user_id": uid, "name": "Кид", "rating": 40, "entry": "prospect", "label": "Воспитанник"}
    diamond = {"user_id": uid + 1, "name": "Бриллиант", "rating": 60, "entry": "card", "label": "Бриллиант"}
    derby = SimpleNamespace(
        pairs=[{"a": kid, "b": svc._bot("Запасной", 50)}, {"a": diamond, "b": svc._bot("Запасной", 50)}],
        episodes=[{"i": 0, "winner": "a", "taps_a": cap, "taps_b": 0}, {"i": 1, "winner": "a", "taps_a": cap, "taps_b": 0}],
    )
    await svc._prospect_xp(db_session, derby, c)
    await db_session.commit()
    gained = derby.episodes[0]["xp_a"]
    assert gained >= svc.prospect_xp(c, True, cap)  # plus his own % bonuses
    assert "xp_a" not in derby.episodes[1] and "xp_b" not in derby.episodes[0]  # only a «Воспитанник», never a bot
    db_session.expire_all()
    prospect = (await db_session.execute(select(AcademyProspect).where(AcademyProspect.user_id == uid))).scalar_one()
    assert prospect.xp == before + gained
