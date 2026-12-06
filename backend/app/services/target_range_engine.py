"""«Мимолёт» — a 3D shooting gallery with a football: the physics.

Server-only: the client sends the swipe, this module flies the ball through
the yard (the flight model of «Штрафной 3D» — free_kick_3d_engine.swipe_to_kick,
the same drag / Magnus / bounces) and decides every hit; the client only
plays back the sampled path and the hits it is handed.

World: metres, y up. The ball starts at (0, r, BALL_Z) and is kicked towards
−z. A goal stands on z = 0 (its bar is a target), the yard's back wall —
a house with the neighbour's window — on z = BACK_Z. Targets are spheres or
vertical capsules; moving ones slide along x by a sine of the run's clock
(seconds since the run began — the client shows them on the same formula).
"""

import math
import random
from dataclasses import dataclass, field

from app.services import free_kick_3d_engine as fk

R = fk.BALL_RADIUS
BALL_Z = 14.0
# The goal stands at the back of the yard, the house behind it.
GOAL_Z = -5.0
BACK_Z = -9.0
BACK_HEIGHT = 4.15  # the painted house wall, up to the gutter
SIDE_X = 15.0
# The house wall's window (the anti-target), on z = BACK_Z.
# On the house wall right of the goal, just above the crossbar as the player sees it.
# The painted backdrop: the fence top on both sides of the house and the roof ridge.
FENCE_TOP = 3.3
FENCE_BOTTLES_X = (6.6, 8.3)
RIDGE_Y = 6.27
RIDGE_X = (-3.0, 1.8)  # clear of the chimney
# The spider hangs 1.1 m in from the post, 1.28 m under the bar (as drawn:
# a glowing web 2.2 m across, the spider ~0.5 m).
SPIDER_X = fk.GOAL_HALF_WIDTH - 0.06 - 1.10
SPIDER_Y = fk.GOAL_HEIGHT - 1.28
WINDOW = {"x0": 2.8, "x1": 4.6, "y0": 2.45, "y1": 3.65}
# Swipe lean → aim, fitted to the camera: a swipe pointed at a target on the
# screen sends the ball to it. The yard's camera sees the ground from above, so a
# target looks further to the side than it is (the gong, 4.6 m right at 13 m,
# sits at a lean of 0.56): 2.8 sent such a swipe 2.4 m wide. 1.88 lands the near
# and middle rows within ~0.2 m (the targets players aim at most); the fence
# bottles, far up on the backdrop, want a swipe a touch wider (~0.6 m).
AIM_SCALE = 1.88
DT = fk.SIM_DT
MAX_TIME = 3.0
SAMPLE_EVERY = 4  # 240 Hz physics → 60 Hz path for the client

BALLS = 10
CROSSBAR_POINTS = 40
POST_POINTS = 30
# «В крестовину»: where the post meets the bar, within CORNER m of the joint.
CORNER_POINTS = 80
CORNER = 0.3
RICOCHET_BONUS = 25
PERFECT_BONUS = 100

# kind → (points, behaviour). behaviour: "soft" the ball flies on (slowed),
# "hard" it bounces off, "catch" it stays there, "anti" a penalty.
KINDS: dict[str, dict] = {
    "melon": {"points": 30, "hit": "soft", "keep": 0.7},
    # The whole folding table with the coach's cup: the ball knocks it over.
    "coffee": {"points": 40, "hit": "hard", "bounce": 0.35},
    "gong": {"points": 25, "hit": "hard", "bounce": 0.35, "repeat": True},
    "dummy": {"points": 10, "hit": "hard", "bounce": 0.3},
    "pin": {"points": 8, "hit": "soft", "keep": 0.85},
    "bin": {"points": 60, "hit": "catch"},
    "spidercam": {"points": 80, "hit": "hard", "bounce": 0.3},
    "bus": {"points": 70, "hit": "catch"},
    "bus_body": {"points": 0, "hit": "hard", "bounce": 0.3, "repeat": True},
    "mascot": {"points": 50, "hit": "hard", "bounce": 0.5},
    "duck": {"points": 150, "hit": "soft", "keep": 0.8},
    "drone": {"points": 100, "hit": "hard", "bounce": 0.3},
    # Knocked out of its pool: the ball bounces off it, not through.
    "rubber_duck": {"points": 25, "hit": "hard", "bounce": 0.45},
    # Knocked flying: points by how far it lands (chicken_points).
    "chicken": {"points": 0, "hit": "launch", "bounce": 0.25},
    # On the backdrop: far and small, so they pay well.
    "fence_bottle": {"points": 35, "hit": "soft", "keep": 0.8},
    "roof_pigeon": {"points": 60, "hit": "soft", "keep": 0.9},
    # A web in a top corner of the goal with a spider on a thread under it:
    # the spider or the web — down they both come.
    "spider": {"points": 100, "hit": "soft", "keep": 0.8},
    "cat": {"points": -10, "hit": "anti"},
    "pigeon": {"points": 0, "hit": "anti"},
}
WINDOW_POINTS = -30
STRIKE_BONUS = 40  # all the bottles down
DOMINO_BONUS = 20  # the whole wall of dummies down

# A gallery, not a scatter: two stands in the near row (~10 m), two in the
# middle row (~13 m), the bus crossing in front of the goal (~16 m), the goal
# and the house at the back. Only what stands on each spot changes daily.
SPOTS = [(-2.1, 4.5), (2.1, 4.5), (-4.6, 1.0), (4.6, 1.0)]
STANDING = ["melon", "coffee", "gong", "dummies", "pins", "bin"]
# Besides the bus (always there): one of these.
MOVING = ["spidercam", "mascot"]


def _t(id_: str, kind: str, x: float, y: float, z: float, r: float, **extra) -> dict:
    return {"id": id_, "kind": kind, "x": round(x, 3), "y": round(y, 3), "z": round(z, 3), "r": r, **extra}


def _standing(group: str, x: float, z: float, rnd: random.Random) -> list[dict]:
    if group == "melon":
        # The melon on its cone: hitting the cone knocks it off too.
        return [_t("melon", "melon", x, 0.0, z, 0.27, h=1.02)]
    if group == "coffee":
        # A box over the table (1 m wide, up to the top of the cup).
        return [_t("coffee", "coffee", x, 0.55, z, 0.5, w=1.0, h=1.1, d=0.6)]
    if group == "gong":
        return [_t("gong", "gong", x, 0.95, z, 0.58)]
    if group == "bin":
        # The mouth; the lid opens and shuts (open half the time, sin > 0).
        return [_t("bin", "bin", x, 1.0, z, 0.38, period=2.4, phase=round(rnd.uniform(0, 6.28), 2))]
    if group == "dummies":
        # A row of five «wall» dummies across x: knock one, it and the ones
        # beyond it (away from the middle) go down like dominoes.
        # Centred on the spot; row 0 is the outer end — hit it and all five go.
        step = 0.5 if x < 0 else -0.5
        return [_t(f"dummy{i}", "dummy", x + step * (i - 2), 0.0, z, 0.22, h=1.8, row=i) for i in range(5)]
    if group == "pins":
        out, i = [], 0
        for row in range(3):
            for k in range(row + 1):
                out.append(_t(f"pin{i}", "pin", x + (k - row / 2) * 0.24, 0.0, z - row * 0.24, 0.07, h=0.34))
                i += 1
        return out
    raise ValueError(group)


def _moving(kind: str, rnd: random.Random) -> list[dict]:
    phase = round(rnd.uniform(0, 6.28), 2)
    if kind == "spidercam":
        return [_t("spidercam", "spidercam", 0, 4.0, 1.5, 0.45, amp=4.0, period=6.0, phase=phase)]
    if kind == "mascot":
        # Runs between the middle-row stands.
        return [_t("mascot", "mascot", 0, 1.2, 1.5, 0.5, amp=2.2, period=3.6, phase=phase)]
    if kind == "bus":
        # «Parks» in front of the goal, door to the player: the open doorway
        # (the target, a box over the drawn opening) and the body (it bounces)
        # move together.
        return [
            _t("bus", "bus", 0.53, 1.1, -2.25, 0.35, amp=4.5, period=16.0, phase=phase, w=0.62, h=1.6, d=0.3),
            # The drawn bus has its door near the front: the body reaches back from it.
            _t("bus_body", "bus_body", -1.6, 1.3, -3.2, 1.25, amp=4.5, period=16.0, phase=phase, w=6.0, h=2.6),
        ]
    raise ValueError(kind)


def chicken_points(distance: float) -> int:
    """The farther the chicken flies, the more: 10 + 8 a metre, up to 200."""
    return min(200, 10 + round(8 * distance))


def fly_chicken(start: tuple[float, float, float], ball_v: tuple[float, float, float]) -> tuple[list[list[float]], float]:
    """The chicken's flight after the ball hits it: most of the ball's
    momentum plus a hop, then gravity and a lot of air drag (feathers).
    Samples at 60 Hz and the distance (m, on the ground) it covered."""
    x, y, z = start
    vx, vy, vz = ball_v[0] * 0.75, abs(ball_v[1]) * 0.5 + 3.5 + 0.12 * math.hypot(ball_v[0], ball_v[2]), ball_v[2] * 0.75
    path = [[round(x, 3), round(y, 3), round(z, 3)]]
    drag = 0.08
    step = 0
    while step < 240 * 4:
        step += 1
        speed = math.sqrt(vx * vx + vy * vy + vz * vz)
        vx -= drag * speed * vx * DT
        vy -= (fk.GRAVITY + drag * speed * vy) * DT
        vz -= drag * speed * vz * DT
        x, y, z = x + vx * DT, y + vy * DT, z + vz * DT
        if z < BACK_Z + 0.3:  # the house wall
            z, vz = BACK_Z + 0.3, -vz * 0.3
        if abs(x) > SIDE_X - 0.3:
            x, vx = math.copysign(SIDE_X - 0.3, x), -vx * 0.3
        if y <= 0.3:
            y = 0.3
            if step % SAMPLE_EVERY:
                path.append([round(x, 3), round(y, 3), round(z, 3)])
            break
        if step % SAMPLE_EVERY == 0:
            path.append([round(x, 3), round(y, 3), round(z, 3)])
    path[-1][1] = 0.3
    return path, math.hypot(x - start[0], z - start[2])


def day_layout(day_key: str) -> list[dict]:
    """The day's yard — the same for every player."""
    rnd = random.Random(f"target-range:{day_key}")
    standing = rnd.sample(STANDING, len(SPOTS))
    targets: list[dict] = []
    for group, (x, z) in zip(standing, SPOTS):
        targets += _standing(group, x, z, rnd)
    targets += _moving("bus", rnd) + _moving(rnd.choice(MOVING), rnd)
    # Always there: the rubber duck in its paddling pool right in front, and
    # the chicken strolling a figure eight between the rows.
    targets.append(_t("rubber_duck", "rubber_duck", rnd.choice((-1, 1)) * 0.6, 0.48, 8.6, 0.3))
    targets.append(_t("chicken", "chicken", 0, 0.32, 2.8, 0.3, ax=3.4, az=0.9, period=14.0, phase=round(rnd.uniform(0, 6.28), 2)))
    # Always there at the back: bottles on the fence and a pigeon on the ridge.
    for side in (-1, 1):
        for i, x in enumerate(FENCE_BOTTLES_X):
            targets.append(_t(f"fence_bottle{'l' if side < 0 else 'r'}{i}", "fence_bottle", side * x, FENCE_TOP + 0.5, BACK_Z + 0.3, 0.3))
    targets.append(_t("roof_pigeon", "roof_pigeon", round(rnd.uniform(*RIDGE_X), 2), RIDGE_Y + 0.22, BACK_Z + 0.3, 0.34))
    if rnd.random() < 0.6:
        # On the fence top between the two bottles of its side.
        rnd.uniform(1.0, 5.0)  # (keeps the day's later draws as they were)
        cat_x = rnd.choice((-1, 1)) * sum(FENCE_BOTTLES_X) / 2
        targets.append(_t("cat", "cat", cat_x, FENCE_TOP + 0.3, BACK_Z + 0.3, 0.25))
    if rnd.random() < 0.6:
        targets.append(_t("pigeon", "pigeon", rnd.choice((-1, 1)) * rnd.uniform(0.8, 2.8), fk.GOAL_HEIGHT + 0.2, GOAL_Z, 0.17))
    # The spider in a top corner of the goal (the side changes by the day):
    # the target is the spider; `wx/wy/wr` — the web above, toward the corner.
    side = rnd.choice((-1, 1))
    targets.append(_t(
        "spider", "spider", side * SPIDER_X, SPIDER_Y, GOAL_Z + 0.05, 0.25,
        wx=side * 0.51, wy=0.72, wr=0.53,
    ))
    return targets


def session_extras(seed: int) -> tuple[list[dict], int | None]:
    """A run's rare guests: the golden duck (one run in ten) and the drone
    (on one ball of a run in three; index of that ball)."""
    rnd = random.Random(seed)
    extra = []
    if rnd.random() < 0.1:
        extra.append(_t("duck", "duck", rnd.choice((-1, 1)) * rnd.uniform(0.8, 1.6), 0.82, 6.5, 0.38))
    drone_ball = None
    if rnd.random() < 0.35:
        drone_ball = rnd.randrange(2, 8)
        extra.append(_t("drone", "drone", 0, 3.4, 3.0, 0.4, amp=4.0, period=4.0, phase=round(rnd.uniform(0, 6.28), 2)))
    return extra, drone_ball


def position(target: dict, clock: float) -> tuple[float, float, float]:
    if target.get("ax"):
        # A figure eight: x swings once, z twice per lap.
        a = 2 * math.pi * clock / target["period"] + target["phase"]
        return target["x"] + target["ax"] * math.sin(a), target["y"], target["z"] + target["az"] * math.sin(2 * a)
    amp = target.get("amp")
    if not amp:
        return target["x"], target["y"], target["z"]
    x = target["x"] + amp * math.sin(2 * math.pi * clock / target["period"] + target["phase"])
    return x, target["y"], target["z"]


def bin_open(target: dict, clock: float) -> bool:
    return math.sin(2 * math.pi * clock / target["period"] + target["phase"]) > 0.0


@dataclass
class Shot:
    path: list[list[float]]
    hits: list[dict] = field(default_factory=list)
    bounces: list[float] = field(default_factory=list)
    end: str = "out"  # out | net | caught | stop


def _touch(p, target: dict, clock: float):
    """Contact normal, or None."""
    cx, cy, cz = position(target, clock)
    if target["kind"] == "spider":
        return fk._hit_sphere(p, cx, cy, cz, target["r"]) or fk._hit_sphere(
            p, cx + target["wx"], cy + target["wy"], cz, target["wr"])
    if target["kind"] in ("bus_body", "bus", "coffee") and "w" in target:
        # A box: w × h, d deep (the bus 1.6 m).
        hx, hy, hz = target["w"] / 2, target["h"] / 2, target.get("d", 1.6) / 2
        qx = min(max(p[0], cx - hx), cx + hx)
        qy = min(max(p[1], cy - hy), cy + hy)
        qz = min(max(p[2], cz - hz), cz + hz)
        dx, dy, dz = p[0] - qx, p[1] - qy, p[2] - qz
        d2 = dx * dx + dy * dy + dz * dz
        if d2 >= R * R:
            return None
        d = math.sqrt(d2) or 1
        return (dx / d, dy / d, dz / d) if d2 > 0 else (0.0, 0.0, 1.0)
    if "h" in target:
        return fk._hit_vertical_capsule(p, cx, cz, cy + target["r"], cy + target["h"] - target["r"], target["r"])
    return fk._hit_sphere(p, cx, cy, cz, target["r"])


# Short swipes rise gently: the low targets (melon, duck, pins, coffee) get a
# band of ~100 px of swipe length instead of ~40; from 340 px on, as before.
LIFT_CURVE = ((0.0, 0.0), (0.10, 0.115), (0.26, 0.175), (0.34, 0.34))


def fly(swipe: fk.Swipe, rating: int, targets: list[dict], alive: set[str], clock0: float) -> Shot:
    """One kick through the yard. `alive` — ids still standing (this shot
    knocks out the ones it hits); `clock0` — the run's clock at the kick."""
    setup = fk.Setup(
        seed=0, edge=fk.rating_edge(rating), ball=(0.0, R, BALL_Z), wall=[], wall_jump_at=99.0,
        keeper_x=0.0, keeper_reaction=99.0, keeper_speed=0.0, aim_scale=AIM_SCALE, lift_curve=LIFT_CURVE,
    )
    (vx, vy, vz), (sx, sy, sz) = fk.swipe_to_kick(setup, swipe)
    px, py, pz = setup.ball
    shot = Shot(path=[[round(px, 3), round(py, 3), round(pz, 3)]])
    last_hit: dict[str, float] = {}
    max_steps = round(MAX_TIME / DT)
    step = 0
    while step < max_steps:
        step += 1
        t = step * DT
        clock = clock0 + t
        speed = math.sqrt(vx * vx + vy * vy + vz * vz)
        mx = fk.MAGNUS_K * (sy * vz - sz * vy)
        my = fk.MAGNUS_K * (sz * vx - sx * vz)
        mz = fk.MAGNUS_K * (sx * vy - sy * vx)
        vx += (-fk.DRAG_K * speed * vx + mx) * DT
        vy += (-fk.GRAVITY - fk.DRAG_K * speed * vy + my) * DT
        vz += (-fk.DRAG_K * speed * vz + mz) * DT
        prev_z = pz
        px, py, pz = px + vx * DT, py + vy * DT, pz + vz * DT
        decay = 1 - fk.SPIN_DECAY_PER_S * DT
        sx, sy, sz = sx * decay, sy * decay, sz * decay

        if py < R:
            py = R
            if vy < -0.5:
                shot.bounces.append(round(t, 3))
                vx, vy, vz = vx * fk.GROUND_FRICTION, -vy * fk.GROUND_RESTITUTION, vz * fk.GROUND_FRICTION
            else:
                roll = 1 - 3 * fk.ROLL_DECAY_PER_S * DT
                vx, vy, vz = vx * roll, 0.0, vz * roll

        p = (px, py, pz)
        stop = False
        for target in targets:
            tid = target["id"]
            if tid not in alive:
                continue
            spec = KINDS[target["kind"]]
            if t - last_hit.get(tid, -9) < 0.35:
                continue
            normal = _touch(p, target, clock)
            if normal is None:
                continue
            kind = target["kind"]
            if kind == "bin" and not bin_open(target, clock):
                vx, vy, vz = fk._reflect((vx, vy, vz), normal, 0.4)
                shot.hits.append({"t": round(t, 3), "id": tid, "kind": "bin_lid"})
                last_hit[tid] = t  # the shut lid only clanks
                continue
            last_hit[tid] = t
            if kind != "bus_body":
                shot.hits.append({"t": round(t, 3), "id": tid, "kind": kind})
            if not spec.get("repeat"):
                alive.discard(tid)
            behaviour = spec["hit"]
            if behaviour == "soft":
                k = spec["keep"]
                vx, vy, vz = vx * k, vy * k, vz * k
            elif behaviour in ("hard", "anti"):
                vx, vy, vz = fk._reflect((vx, vy, vz), normal, spec.get("bounce", 0.3))
            elif behaviour == "launch":
                flight, distance = fly_chicken(position(target, clock), (vx, vy, vz))
                shot.hits[-1].update(flight=flight, distance=round(distance, 1))
                vx, vy, vz = fk._reflect((vx * 0.6, vy * 0.6, vz * 0.6), normal, spec["bounce"])
            elif behaviour == "catch":
                shot.end = "caught"
                stop = True
                break
        if stop:
            shot.path.append([round(px, 3), round(py, 3), round(pz, 3)])
            break

        frame = fk._hit_frame((px, py, pz - GOAL_Z))
        if frame:
            normal, push = frame
            px, py, pz = px + normal[0] * push, py + normal[1] * push, pz + normal[2] * push
            after = fk._reflect((vx, vy, vz), normal, fk.POST_RESTITUTION)
            if after != (vx, vy, vz) and t - last_hit.get("frame", -9) > 0.2:
                last_hit["frame"] = t
                on_bar = normal[1] != 0 and abs(normal[0]) < 1e-9
                corner = py > fk.GOAL_HEIGHT - CORNER and abs(px) > fk.GOAL_HALF_WIDTH - CORNER
                part = "corner" if corner else "crossbar" if on_bar else "post"
                shot.hits.append({"t": round(t, 3), "id": part, "kind": part})
            vx, vy, vz = after

        # Into the net: it stays there.
        if prev_z > GOAL_Z - R and pz <= GOAL_Z - R and abs(px) < fk.GOAL_HALF_WIDTH - fk.POST_RADIUS and py < fk.GOAL_HEIGHT - fk.POST_RADIUS:
            shot.end = "net"
            shot.path.append([round(px, 3), round(py, 3), round(pz, 3)])
            break

        # The house wall: the window breaks, the rest bounces.
        if pz <= BACK_Z + R and vz < 0 and py < BACK_HEIGHT and abs(px) < SIDE_X:
            if WINDOW["x0"] <= px <= WINDOW["x1"] and WINDOW["y0"] <= py <= WINDOW["y1"] and "window" in alive:
                alive.discard("window")
                shot.hits.append({"t": round(t, 3), "id": "window", "kind": "window"})
                vx, vy, vz = vx * 0.3, vy * 0.3, -vz * 0.2
            else:
                vx, vy, vz = fk._reflect((vx, vy, vz), (0.0, 0.0, 1.0), 0.45)
            pz = BACK_Z + R

        if step % SAMPLE_EVERY == 0:
            shot.path.append([round(px, 3), round(py, 3), round(pz, 3)])
        if abs(px) > SIDE_X + 3 or pz > BALL_Z + 4 or pz < BACK_Z - 3:
            shot.end = "out"
            break
        if py <= R + 1e-6 and vx * vx + vz * vz < 6.0:
            shot.end = "stop"
            break
    return shot


def domino_falls(targets: list[dict], first: dict, alive: set[str]) -> list[str]:
    """The dummies beyond the one hit (same row, higher index) fall too."""
    return [
        t["id"] for t in targets
        if t["kind"] == "dummy" and t["row"] > first["row"] and t["id"] in alive
    ]


def pin_falls(targets: list[dict], hit_ids: list[str], alive: set[str]) -> list[str]:
    """A falling bottle takes its neighbours (within 0.3 m) down with it — once."""
    pins = {t["id"]: t for t in targets if t["kind"] == "pin"}
    down = []
    for hid in hit_ids:
        h = pins[hid]
        for pid, p in pins.items():
            if pid in alive and pid not in down and math.hypot(p["x"] - h["x"], p["z"] - h["z"]) < 0.3:
                down.append(pid)
    return down
