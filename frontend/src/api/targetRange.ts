import { api } from "@/lib/api";
import type { StarsInvoiceCreate } from "@/types";

export type RangeTargetKind =
  | "melon" | "coffee" | "gong" | "dummy" | "pin" | "bin" | "spidercam" | "bus" | "bus_body"
  | "mascot" | "duck" | "drone" | "cat" | "pigeon" | "rubber_duck" | "chicken"
  | "fence_bottle" | "roof_pigeon" | "spider";

export type RangeTarget = {
  id: string;
  kind: RangeTargetKind;
  x: number;
  y: number;
  z: number;
  r: number;
  /** Moving targets: x + amp·sin(2π·clock/period + phase). The bin's lid uses period/phase too. */
  amp?: number;
  /** The chicken's figure eight: x ± ax·sin(a), z ± az·sin(2a). */
  ax?: number;
  az?: number;
  period?: number;
  phase?: number;
  h?: number;
  w?: number;
  row?: number;
};

export type RangeHit = {
  t: number;
  id: string;
  kind: RangeTargetKind | "crossbar" | "post" | "corner" | "bin_lid" | "window";
  points?: number;
  falls?: string[];
  strike?: boolean;
  scared?: "pigeon";
  /** The chicken's flight (60 Hz samples) and how far it landed, m. */
  flight?: [number, number, number][];
  distance?: number;
};

export type RangeTop = { rank: number; name: string; score: number; is_me: boolean };

export type RangeInfo = {
  hourly_limit: number;
  hourly_left: number;
  retry_after_seconds: number;
  /** Runs bought for Stars, not played yet. */
  bonus_runs: number;
  /** Price of one more rewarded run, ⭐ (0 = not on sale). */
  extra_stars: number;
  balls: number;
  daily_limit: number;
  rewarded_left: number;
  points_per_coin: number;
  max_coins: number;
  best_score: number;
  today_best: number | null;
  top: RangeTop[];
  shooter: { name: string | null; rating: number };
};

export type RangeStart = {
  session_id: number;
  targets: RangeTarget[];
  balls: number;
  drone_ball: number | null;
  shooter: { name: string | null; rating: number };
  rewarded_left: number;
  window: { x0: number; x1: number; y0: number; y1: number };
  bonus: boolean;
  bonus_runs: number;
};

export type RangeShot = {
  path: [number, number, number][];
  hits: RangeHit[];
  bounces: number[];
  end: "out" | "net" | "caught" | "stop";
  clock: number;
  points: number;
  ricochet: number;
  mult: number;
  anti: boolean;
  score: number;
  streak: number;
  ball: number;
  balls: number;
  bar_x2: boolean;
  alive: string[];
  finished: boolean;
  reward_coins: number;
  new_balance: number | null;
  daily_cap_reached: boolean;
  perfect: boolean;
  new_record: boolean;
  bonus_runs: number | null;
  top?: RangeTop[];
  today_best?: number | null;
};

export async function fetchRangeInfo(): Promise<RangeInfo> {
  const { data } = await api.get<RangeInfo>("/games/target-range/info");
  return data;
}

export async function startRange(): Promise<RangeStart> {
  const { data } = await api.post<RangeStart>("/games/target-range/start");
  return data;
}

/** One more rewarded run: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createRangeStarsInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/target-range/stars-invoice");
  return data;
}

export async function shootRange(
  sessionId: number,
  swipe: { dx: number; dy: number; curve: number; durationMs: number },
  clockMs: number,
): Promise<RangeShot> {
  const { data } = await api.post<RangeShot>(`/games/target-range/${sessionId}/shot`, {
    dx: swipe.dx, dy: swipe.dy, curve: swipe.curve, duration_ms: swipe.durationMs, clock_ms: Math.max(0, Math.round(clockMs)),
  });
  return data;
}
