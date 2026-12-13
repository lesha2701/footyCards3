"""«Мой игрок»: «Личный штаб» from the town's residents (wages per week,
effects by rarity and profession, the massage), training loads and «Пик
формы»."""
import random
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

import app.core.rate_limit as rate_limit_module
from app.models.transaction import CoinTransaction
from app.models.enums import TransactionType
from app.models.my_player import MyPlayer
from app.models.town import TownResident, UserTownResident
from app.models.user import User
from app.services import my_player_service, my_player_staff
from app.services.game_config_service import get_config
from tests.test_my_player import API, _create, _login


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit_module._hits.clear()
    yield


async def _resident(db_session, uid, title, rarity="rare", name="Житель"):
    row = TownResident(name=name, title=title, rarity=rarity, is_active=True)
    db_session.add(row)
    await db_session.flush()
    db_session.add(UserTownResident(user_id=uid, resident_id=row.id, copies=1, source="pack"))
    await db_session.commit()
    return row.id


async def _rich(db_session, uid, coins=10_000):
    user = await db_session.get(User, uid)
    user.balance = coins
    await db_session.commit()


async def test_hire_pays_the_week_massage_once_a_day_and_profession_matters(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880001)
    await _create(client, headers)
    await _rich(db_session, uid)
    masseur = await _resident(db_session, uid, "массажист", "epic", "Ольга")
    cook = await _resident(db_session, uid, "рыбак с Пляжа", "rare", "Пётр")
    assert not my_player_staff.fits("massage", "пилот спасательного вертолёта")
    assert my_player_staff.fits("massage", "массажистка из Таиланда") and my_player_staff.fits("fitness", "Пляжный спасатель")
    cfg = my_player_staff.DEFAULTS

    cands = (await client.get(f"{API}/my-player/staff/massage/candidates", headers=headers)).json()["candidates"]
    assert [c["resident_id"] for c in cands][0] == masseur and cands[0]["fits"] and not cands[1]["fits"]

    view = (await client.post(f"{API}/my-player/staff/massage/hire", headers=headers, json={"resident_id": masseur})).json()
    assert view["balance"] == 10_000 - cfg["wage_epic"]
    post = next(p for p in view["staff"]["posts"] if p["code"] == "massage")
    assert post["member"]["working"] and post["member"]["effects"]["massage_fresh"] == cfg["massage_fresh_epic"]
    assert view["staff"]["massage_ready"]
    tx = (await db_session.execute(select(CoinTransaction).where(
        CoinTransaction.user_id == uid, CoinTransaction.type == TransactionType.my_player_staff,
    ))).scalars().all()
    assert len(tx) == 1

    # A resident of another trade works at offpro_pct of the effect.
    view = (await client.post(f"{API}/my-player/staff/fitness/hire", headers=headers, json={"resident_id": cook})).json()
    fit = next(p for p in view["staff"]["posts"] if p["code"] == "fitness")["member"]
    assert not fit["fits"] and fit["effects"]["fitness_regen"] == cfg["fitness_regen_rare"] * cfg["offpro_pct"] // 100

    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    mp.freshness, mp.freshness_at = 40, datetime.now(timezone.utc)
    await db_session.commit()
    view = (await client.post(f"{API}/my-player/staff/massage", headers=headers)).json()
    assert view["massage_fresh"] == cfg["massage_fresh_epic"]
    assert view["freshness"]["value"] >= 40 + cfg["massage_fresh_epic"]
    assert not view["staff"]["massage_ready"]
    assert (await client.post(f"{API}/my-player/staff/massage", headers=headers)).status_code == 409

    # Moving the masseur to another post frees his old one; firing frees the post.
    view = (await client.post(f"{API}/my-player/staff/fitness/hire", headers=headers, json={"resident_id": masseur})).json()
    assert next(p for p in view["staff"]["posts"] if p["code"] == "massage")["member"] is None
    view = (await client.post(f"{API}/my-player/staff/fitness/fire", headers=headers)).json()
    assert all(p["member"] is None for p in view["staff"]["posts"])
    assert (await client.post(f"{API}/my-player/staff/fitness/fire", headers=headers)).status_code == 404


async def test_unpaid_or_sold_member_gives_nothing_and_pay_week(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880002)
    await _create(client, headers)
    await _rich(db_session, uid)
    coach = await _resident(db_session, uid, "фитнес-инструктор", "common")
    assert (await client.post(f"{API}/my-player/staff/fitness/hire", headers=headers, json={"resident_id": 999})).status_code == 404
    await client.post(f"{API}/my-player/staff/fitness/hire", headers=headers, json={"resident_id": coach})
    config = await get_config(db_session)
    assert (await my_player_staff.effects(db_session, uid, config))["fitness_regen"] == my_player_staff.DEFAULTS["fitness_regen_common"]

    # Next week: unpaid → no effect until «Оплатить неделю».
    later = datetime.now(timezone.utc) + timedelta(days=8)
    assert (await my_player_staff.effects(db_session, uid, config, now=later))["fitness_regen"] == 0
    user = await db_session.get(User, uid)
    await my_player_staff.pay_week(db_session, user, now=later)
    db_session.expire_all()
    config = await get_config(db_session)
    assert (await my_player_staff.effects(db_session, uid, config, now=later))["fitness_regen"] > 0
    assert (await db_session.get(User, uid)).balance == 10_000 - 2 * my_player_staff.DEFAULTS["wage_common"]

    # Sold (no copies left) → gone, nothing works.
    row = (await db_session.execute(select(UserTownResident).where(UserTownResident.user_id == uid))).scalar_one()
    row.copies = 0
    await db_session.commit()
    view = (await client.get(f"{API}/my-player", headers=headers)).json()
    assert next(p for p in view["staff"]["posts"] if p["code"] == "fitness")["member"]["gone"]
    assert (await my_player_staff.effects(db_session, uid)) == my_player_staff.ZERO


async def _run(db_session, uid, intensity, hits=3, rng=None, at=None):
    user = await db_session.get(User, uid)
    start = at or datetime.now(timezone.utc)
    await my_player_service.training_start(db_session, user, now=start, intensity=intensity)
    user = await db_session.get(User, uid)
    return await my_player_service.training_finish(db_session, user, hits, now=start + timedelta(seconds=10), rng=rng)


class _Always:
    def random(self):
        return 0.0


async def test_training_loads_and_staff_boosts(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880003)
    await _create(client, headers)
    config = await get_config(db_session)
    base = config.my_player_training_xp_base + 3 * config.my_player_training_xp_per_hit
    cfg = my_player_staff.DEFAULTS
    assert (await client.post(f"{API}/my-player/training/start", headers=headers, json={"intensity": "crazy"})).status_code == 409

    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    mp.extra_training_credits = 5
    mp.freshness, mp.freshness_at = 50, datetime.now(timezone.utc)
    await db_session.commit()

    view = await _run(db_session, uid, "recovery")
    report = view["training_report"]
    assert report["intensity"] == "recovery" and view["training_xp"] == base * cfg["recovery_xp_pct"] // 100
    assert report["fresh_after"] - report["fresh_before"] == config.my_player_freshness_training * cfg["recovery_fresh_pct"] // 100

    view = await _run(db_session, uid, "intense", rng=_Always())
    report = view["training_report"]
    assert view["training_xp"] == base * cfg["intense_xp_pct"] // 100 and report["micro_injury"]
    assert report["fresh_before"] - report["fresh_after"] == cfg["intense_fresh"] + cfg["micro_injury_fresh"]

    # Nutritionist (+XP %) and technique coach (+XP a hit), fitting professions.
    await _rich(db_session, uid)
    for post, title in (("nutrition", "повар"), ("technique", "тренер по жонглированию")):
        rid = await _resident(db_session, uid, title, "legendary")
        await client.post(f"{API}/my-player/staff/{post}/hire", headers=headers, json={"resident_id": rid})
    view = await _run(db_session, uid, "normal", rng=random.Random(1))
    raw = config.my_player_training_xp_base + 3 * (config.my_player_training_xp_per_hit + cfg["technique_hit_xp_legendary"])
    assert view["training_xp"] == raw * (100 + cfg["nutrition_xp_pct_legendary"]) // 100
    assert view["training"]["zone_pct"] == cfg["technique_zone_pct_legendary"]


async def test_peak_form_after_a_streak(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880004)
    await _create(client, headers)
    config = await get_config(db_session)
    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    before = await my_player_service.match_stats(db_session, mp, config)
    assert before["peak"] == 0
    mp.training_streak = my_player_staff.DEFAULTS["peak_days"]
    mp.training_day = datetime.now(timezone.utc).date()
    from app.core.timeutil import local_today

    mp.training_day = local_today()
    await db_session.commit()
    after = await my_player_service.match_stats(db_session, mp, config)
    assert after["peak"] == my_player_staff.DEFAULTS["peak_rating"]
    assert after["rating"] == before["rating"] + after["peak"]
    view = (await client.get(f"{API}/my-player", headers=headers)).json()
    assert view["staff"]["peak"]["active"] and view["staff"]["peak"]["left"] == 0


async def test_training_in_2d_pays_less_and_is_counted(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880009)
    view = (await _create(client, headers)).json()
    assert view["training"]["view"] == "3d"  # 3D unless switched in the settings
    config = await get_config(db_session)
    base = config.my_player_training_xp_base + 3 * config.my_player_training_xp_per_hit
    pct = my_player_staff.DEFAULTS["training_2d_xp_pct"]
    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    mp.extra_training_credits = 5
    await db_session.commit()

    view = await _run(db_session, uid, "normal", rng=random.Random(1))
    assert view["training_xp"] == base and view["training_report"]["view"] == "3d"

    bad = await client.put(f"{API}/my-player/training/view", headers=headers, json={"view": "4d"})
    assert bad.status_code == 409
    resp = await client.put(f"{API}/my-player/training/view", headers=headers, json={"view": "2d"})
    assert resp.status_code == 200 and resp.json()["training"]["view"] == "2d"
    view = await _run(db_session, uid, "normal", rng=random.Random(1))
    assert view["training_xp"] == base * pct // 100 and view["training_report"]["view"] == "2d"

    # A 3D run that fell back to 2D on the way pays like 2D too.
    await client.put(f"{API}/my-player/training/view", headers=headers, json={"view": "3d"})
    user = await db_session.get(User, uid)
    start = datetime.now(timezone.utc)
    await my_player_service.training_start(db_session, user, now=start)
    user = await db_session.get(User, uid)
    view = await my_player_service.training_finish(
        db_session, user, 3, now=start + timedelta(seconds=10), rng=random.Random(1), view="2d",
    )
    assert view["training_xp"] == base * pct // 100
    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    await db_session.refresh(mp)
    assert (mp.trainings_3d, mp.trainings_2d) == (1, 2)


async def test_missed_slalom_gates_cost_xp_but_not_the_base(client, db_session, bot_token):
    uid, headers = await _login(client, db_session, bot_token, 880010)
    await _create(client, headers)
    config = await get_config(db_session)
    per = my_player_staff.DEFAULTS["gate_miss_xp"]
    mp = (await db_session.execute(select(MyPlayer).where(MyPlayer.user_id == uid))).scalar_one()
    mp.extra_training_credits = 5
    await db_session.commit()

    async def run(hits, missed):
        user = await db_session.get(User, uid)
        start = datetime.now(timezone.utc)
        await my_player_service.training_start(db_session, user, now=start)
        user = await db_session.get(User, uid)
        return await my_player_service.training_finish(
            db_session, user, hits, now=start + timedelta(seconds=10), rng=random.Random(1), gates_missed=missed,
        )

    full = config.my_player_training_xp_base + 3 * config.my_player_training_xp_per_hit
    view = await run(3, 2)
    assert view["training_xp"] == full - 2 * per and view["training_report"]["gates_missed"] == 2
    view = await run(0, 9)
    assert view["training_xp"] == config.my_player_training_xp_base
    bad = await client.post(f"{API}/my-player/training/finish", headers=headers, json={"hits": 1, "gates_missed": 10})
    assert bad.status_code == 422
