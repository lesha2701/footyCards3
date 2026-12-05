/** What lies about on the beach: a watermelon (the super strike at once), a
 * rubber duck (legs like a seagull's for a few seconds) — whoever runs over one
 * first has it — and the crab, who crosses the pitch now and then sideways and
 * pinches anyone in his way off his feet. All seeded, so a match replays. */
import { Act, CRAB_WAIT, HALF_L, HALF_W, HZ, Item, Phase, rnd, type MatchState, type Player } from "./core";
import { fell } from "./actions";


/** One thing at most on the sand at a time, this often (ticks), lying this long. */
const ITEM_EVERY = HZ * 11;
const ITEM_LIFE = HZ * 12;
/** He takes it this near (m). */
const TAKE = 0.95;
/** The duck's legs: this much faster, this long. */
export const BOOST = 1.28;
export const BOOST_TICKS = HZ * 6;
/** The crab walks this fast, waits this long between walks, pinches this near. */
const CRAB_PACE = 2.2;
const PINCH = 0.65;

function free(s: MatchState, x: number, z: number) {
  for (const p of s.players) {
    const dx = p.x - x, dz = p.z - z;
    if (dx * dx + dz * dz < 9) return false;
  }
  return true;
}

export function stepItems(s: MatchState, charge: (p: Player) => void) {
  if (s.phase !== Phase.Play) return;
  for (const p of s.players) if (p.boost > 0) p.boost -= 1;

  // Something new on the sand, away from the goals and from everybody.
  if (s.items.length === 0 && s.tick % ITEM_EVERY === 0 && s.tick > 0) {
    for (let k = 0; k < 6; k++) {
      const x = (rnd(s) * 2 - 1) * (HALF_L - 7), z = (rnd(s) * 2 - 1) * (HALF_W - 2.5);
      if (free(s, x, z)) {
        const kind = rnd(s) < 0.5 ? Item.Melon : Item.Duck;
        s.items.push({ kind, x, z, left: ITEM_LIFE });
        s.ev.push({ t: "item", kind, x, z });
        break;
      }
    }
  }
  for (let i = s.items.length - 1; i >= 0; i--) {
    const it = s.items[i];
    it.left -= 1;
    let taker: Player | null = null;
    for (const p of s.players) {
      if (p.role === "GK" || p.act === Act.Down || p.act === Act.Getup) continue;
      const dx = p.x - it.x, dz = p.z - it.z;
      if (dx * dx + dz * dz < TAKE * TAKE) { taker = p; break; }
    }
    if (taker) {
      if (it.kind === Item.Melon) charge(taker);
      else taker.boost = BOOST_TICKS;
      s.ev.push({ t: "took", p: taker.i, kind: it.kind });
      s.items.splice(i, 1);
    } else if (it.left <= 0) s.items.splice(i, 1);
  }

  // The crab.
  const c = s.crab;
  if (!c.on) {
    c.wait -= 1;
    if (c.wait <= 0) {
      const side = rnd(s) < 0.5 ? -1 : 1;
      c.on = true;
      c.x = (rnd(s) * 2 - 1) * (HALF_L - 8);
      c.z = -side * (HALF_W - 0.3);
      c.vz = side * CRAB_PACE;
      s.ev.push({ t: "crab" });
    }
    return;
  }
  c.z += c.vz / HZ;
  // A little sideways shuffle along the way.
  c.x += (s.tick % 40 < 20 ? 0.6 : -0.6) / HZ;
  if (c.z * c.vz > 0 && (c.z > HALF_W - 0.3 || c.z < -HALF_W + 0.3)) {
    c.on = false;
    c.wait = CRAB_WAIT + Math.floor(rnd(s) * HZ * 8);
    return;
  }
  for (const p of s.players) {
    if (p.role === "GK" || p.act === Act.Down || p.act === Act.Getup || p.air > 0.2) continue;
    const dx = p.x - c.x, dz = p.z - c.z;
    if (dx * dx + dz * dz < PINCH * PINCH) {
      fell(s, p, false);
      s.ev.push({ t: "pinch", p: p.i });
    }
  }
}
