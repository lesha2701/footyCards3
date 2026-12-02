"""One-off: even out home games in the running «Менеджер» leagues (the old
calendar left one club of every league away all season). Played rounds and
the next round (it may already be prepared or live) stay as they are; in the
rounds after it each pair's home side becomes the club with fewer home games
so far — never three home or away games in a row where it can be helped.

    dry run:  docker compose -f docker-compose.prod.yml exec -T backend python - < backend/scripts/rebalance_manager_home.py
    apply:    docker compose -f docker-compose.prod.yml exec -T -e APPLY=1 backend python - < backend/scripts/rebalance_manager_home.py
"""
import asyncio
import os

from sqlalchemy import select
from sqlalchemy.orm.attributes import flag_modified

from app.database import AsyncSessionLocal
from app.models.manager_club import ManagerLeague

APPLY = os.environ.get("APPLY") == "1"


def rebalance(fixtures: list, first_free: int) -> tuple[list, list[int], list[int]]:
    """(new fixtures, home games before, after) — rounds from `first_free` re-sided."""
    size = 1 + max(t for r in fixtures for p in r for t in p)
    before = [0] * size
    for r in fixtures:
        for a, _b in r:
            before[a] += 1
    home = [0] * size
    run: list[tuple[bool, int]] = [(False, 0)] * size  # (at home?, streak)

    def step(t: int, at_home: bool) -> None:
        last, n = run[t]
        run[t] = (at_home, n + 1 if last == at_home and n else 1)
        home[t] += at_home

    out = []
    for i, r in enumerate(fixtures):
        pairs = []
        for a, b in r:
            if i >= first_free:
                def cost(h: int, g: int) -> tuple:
                    hot = (run[h][0] and run[h][1] >= 2) + ((not run[g][0]) and run[g][1] >= 2)
                    return (hot, home[h] - home[g], h)
                a, b = min((a, b), (b, a), key=lambda hg: cost(*hg))
            step(a, True)
            step(b, False)
            pairs.append([a, b])
        out.append(pairs)
    return out, before, home


async def main() -> None:
    async with AsyncSessionLocal() as db:
        leagues = (await db.execute(
            select(ManagerLeague).where(ManagerLeague.status == "active").with_for_update()
        )).scalars().all()
        changed = 0
        for lg in leagues:
            state = dict(lg.state or {})
            fixtures = state.get("fixtures") or []
            first_free = int(lg.rounds_played or 0) + 1
            if not fixtures or first_free >= len(fixtures):
                continue
            new, before, after = rebalance(fixtures, first_free)
            if new == fixtures:
                continue
            names = [t.get("name", "?") for t in state.get("teams") or []]
            worst = min(range(len(before)), key=lambda t: before[t])
            print(f"Лига {lg.id} (Д{lg.division}, сыграно {lg.rounds_played}/{len(fixtures)}): "
                  f"домашних было {min(before)}–{max(before)}, станет {min(after)}–{max(after)}; "
                  f"«{names[worst] if worst < len(names) else worst}» {before[worst]} → {after[worst]}")
            if APPLY:
                state["fixtures"] = new
                lg.state = state
                flag_modified(lg, "state")
            changed += 1
        if APPLY:
            await db.commit()
        print(f"{'Изменено' if APPLY else 'Будет изменено (APPLY=1 — применить)'}: {changed} лиг из {len(leagues)}")


asyncio.run(main())
