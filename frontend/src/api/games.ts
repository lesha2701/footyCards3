import { api } from "@/lib/api";
import type { QuantizedDive, QuantizedSwipe } from "@/lib/freeKick3d/trajectory";
import type { EpisodeTimeline } from "@/lib/oneOnOne/engine";
import type {
  FreeKick3DRefill,
  FreeKickChallenge,
  FreeKickChallengeShot,
  FreeKickChallengeStart,
  Penalty3DResult,
  Penalty3DStartResult,
  StarsInvoiceCreate,
  FreeKick3DShotResult,
  FreeKick3DStartResult,
  FreeKickClaimResult,
  FreeKickKickResult,
  FreeKickStartResult,
  FutDraftClaim,
  FutDraftCoinFlipChoice,
  FutDraftConfig,
  FutDraftLeaderboardEntry,
  FutDraftRound,
  FutDraftStart,
  FutDraftState,
  GameLimits,
  HangmanClaimResult,
  HangmanGuessResult,
  HangmanStartResult,
  OneOnOneClaimResult,
  OneOnOneResult,
  OneOnOneStartResult,
  OtvetkaResult,
  OtvetkaStartResult,
  MatchActionKind,
  MemoryClaimResult,
  MemoryLeaderboardEntry,
  MemoryStart,
  MemorySubmitResult,
  PairsClaimResult,
  PairsFlipResult,
  PairsStartResult,
  PenaltyClaimResult,
  PenaltyDirection,
  PenaltyForfeitResult,
  PenaltyKickResult,
  PenaltyStartResult,
  PenaltyStats,
  SaboteurClaimResult,
  SaboteurRevealResult,
  SaboteurStartResult,
} from "@/types";

export async function fetchGameLimits(): Promise<GameLimits> {
  const { data } = await api.get<GameLimits>("/games/limits");
  return data;
}

/** `museDate` = today's «Свидание с музой» (an extra attempt, see api/muses). */
export async function startMemoryGame(museDate = false): Promise<MemoryStart> {
  const { data } = await api.post<MemoryStart>("/games/memory/start", undefined, { params: museDate ? { muse_date: true } : undefined });
  return data;
}

export async function submitMemoryRound(sessionId: number, answer: string[]): Promise<MemorySubmitResult> {
  const { data } = await api.post<MemorySubmitResult>(`/games/memory/${sessionId}/submit`, { answer });
  return data;
}

export async function endMemoryGame(sessionId: number): Promise<MemorySubmitResult> {
  const { data } = await api.post<MemorySubmitResult>(`/games/memory/${sessionId}/end`);
  return data;
}

export async function claimMemoryReward(sessionId: number): Promise<MemoryClaimResult> {
  const { data } = await api.post<MemoryClaimResult>(`/games/memory/${sessionId}/claim`);
  return data;
}

export async function fetchMemoryLeaderboard(): Promise<MemoryLeaderboardEntry[]> {
  const { data } = await api.get<MemoryLeaderboardEntry[]>("/games/memory/leaderboard");
  return data;
}

// --- Saboteur ---

export async function startSaboteur(stewardCount: number): Promise<SaboteurStartResult> {
  const { data } = await api.post<SaboteurStartResult>("/games/saboteur/start", { steward_count: stewardCount });
  return data;
}

export async function revealSaboteurCell(sessionId: number, cellIndex: number): Promise<SaboteurRevealResult> {
  const { data } = await api.post<SaboteurRevealResult>(`/games/saboteur/${sessionId}/reveal`, { cell_index: cellIndex });
  return data;
}

export async function endSaboteur(sessionId: number): Promise<SaboteurRevealResult> {
  const { data } = await api.post<SaboteurRevealResult>(`/games/saboteur/${sessionId}/end`);
  return data;
}

export async function claimSaboteurReward(sessionId: number): Promise<SaboteurClaimResult> {
  const { data } = await api.post<SaboteurClaimResult>(`/games/saboteur/${sessionId}/claim`);
  return data;
}

/** Who plays a mini-game: a card, or — `prospect` (by default when there is
 * no card) — the «Воспитанник Академии». */
const playerBody = (userCardId: number | null, prospect: boolean) =>
  prospect ? { prospect: true } : { user_card_id: userCardId };

// --- Penalty ---

export async function startPenalty(userCardId: number | null, prospect = userCardId === null): Promise<PenaltyStartResult> {
  const { data } = await api.post<PenaltyStartResult>("/games/penalty/start", playerBody(userCardId, prospect));
  return data;
}

export async function kickPenalty(sessionId: number, direction: PenaltyDirection): Promise<PenaltyKickResult> {
  const { data } = await api.post<PenaltyKickResult>(`/games/penalty/${sessionId}/kick`, { direction });
  return data;
}

export async function claimPenaltyReward(sessionId: number): Promise<PenaltyClaimResult> {
  const { data } = await api.post<PenaltyClaimResult>(`/games/penalty/${sessionId}/claim`);
  return data;
}

export async function forfeitPenalty(sessionId: number): Promise<PenaltyForfeitResult> {
  const { data } = await api.post<PenaltyForfeitResult>(`/games/penalty/${sessionId}/forfeit`);
  return data;
}

export async function fetchPenaltyStats(): Promise<PenaltyStats> {
  const { data } = await api.get<PenaltyStats>("/games/penalty/stats");
  return data;
}

// --- Free Kick ---

export async function startFreeKick(userCardId: number | null, prospect = userCardId === null): Promise<FreeKickStartResult> {
  const { data } = await api.post<FreeKickStartResult>("/games/free-kick/start", playerBody(userCardId, prospect));
  return data;
}

export async function kickFreeKick(sessionId: number, elapsedMs: number): Promise<FreeKickKickResult> {
  const { data } = await api.post<FreeKickKickResult>(`/games/free-kick/${sessionId}/kick`, { elapsed_ms: elapsedMs });
  return data;
}

/** «Испытание дня»: today's board, the player's attempt (start or pick up)
 * and a swipe of it — replayed on the server like the series'. */
export async function fetchFreeKickChallenge(): Promise<FreeKickChallenge> {
  const { data } = await api.get<FreeKickChallenge>("/games/free-kick-3d/challenge");
  return data;
}

export async function startFreeKickChallenge(): Promise<FreeKickChallengeStart> {
  const { data } = await api.post<FreeKickChallengeStart>("/games/free-kick-3d/challenge/start");
  return data;
}

export async function shootFreeKickChallenge(sessionId: number, swipe: QuantizedSwipe): Promise<FreeKickChallengeShot> {
  const { data } = await api.post<FreeKickChallengeShot>(`/games/free-kick-3d/challenge/${sessionId}/shot`, {
    dx: swipe.dx,
    dy: swipe.dy,
    curve: swipe.curve,
    duration_ms: swipe.durationMs,
  });
  return data;
}

export async function startFreeKick3D(userCardId: number | null, prospect = userCardId === null): Promise<FreeKick3DStartResult> {
  const { data } = await api.post<FreeKick3DStartResult>("/games/free-kick-3d/start", playerBody(userCardId, prospect));
  return data;
}

/** The swipe exactly as quantized for the engine — the server replays it. */
export async function shootFreeKick3D(sessionId: number, swipe: QuantizedSwipe): Promise<FreeKick3DShotResult> {
  const { data } = await api.post<FreeKick3DShotResult>(`/games/free-kick-3d/${sessionId}/shot`, {
    dx: swipe.dx,
    dy: swipe.dy,
    curve: swipe.curve,
    duration_ms: swipe.durationMs,
  });
  return data;
}

export async function fetchFreeKickRefill(): Promise<FreeKick3DRefill> {
  const { data } = await api.get<FreeKick3DRefill>("/games/free-kick-3d/refill");
  return data;
}

/** The day's first refill, paid in coins. */
export async function refillFreeKickWithCoins(): Promise<FreeKick3DRefill> {
  const { data } = await api.post<FreeKick3DRefill>("/games/free-kick-3d/refill");
  return data;
}

/** The following refills: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createFreeKickRefillInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/free-kick-3d/refill/stars-invoice");
  return data;
}

export async function startPenalty3D(userCardId: number | null, prospect = userCardId === null): Promise<Penalty3DStartResult> {
  const { data } = await api.post<Penalty3DStartResult>("/games/penalty-3d/start", playerBody(userCardId, prospect));
  return data;
}

/** The player's penalty: the swipe exactly as quantized for the engine. */
export async function shootPenalty3D(sessionId: number, swipe: QuantizedSwipe): Promise<Penalty3DResult> {
  const { data } = await api.post<Penalty3DResult>(`/games/penalty-3d/${sessionId}/shot`, {
    dx: swipe.dx,
    dy: swipe.dy,
    curve: swipe.curve,
    duration_ms: swipe.durationMs,
  });
  return data;
}

/** The bot's penalty: the player's dive (mm, ms from the strike), or none. */
export async function savePenalty3D(sessionId: number, dive: QuantizedDive | null): Promise<Penalty3DResult> {
  const { data } = await api.post<Penalty3DResult>(`/games/penalty-3d/${sessionId}/save`, {
    dive: dive ? { x: dive.x, y: dive.y, reaction_ms: dive.reactionMs } : null,
  });
  return data;
}

export async function claimFreeKickReward(sessionId: number): Promise<FreeKickClaimResult> {
  const { data } = await api.post<FreeKickClaimResult>(`/games/free-kick/${sessionId}/claim`);
  return data;
}

// --- «Атака 1 на 1» ---

export async function startOneOnOne(userCardId: number | null, prospect = userCardId === null): Promise<OneOnOneStartResult> {
  const { data } = await api.post<OneOnOneStartResult>("/games/one-on-one/start", playerBody(userCardId, prospect));
  return data;
}

const timelineBody = (tl: EpisodeTimeline) => ({
  controls: tl.controls,
  feint: tl.feint,
  shot: tl.shot
    ? { tick: tl.shot.tick, dx: tl.shot.dx, dy: tl.shot.dy, curve: tl.shot.curve, duration_ms: tl.shot.durationMs }
    : null,
});

/** Only the input timeline goes up; the server replays it and decides. */
export async function playOneOnOneAttack(sessionId: number, tl: EpisodeTimeline): Promise<OneOnOneResult> {
  const { data } = await api.post<OneOnOneResult>(`/games/one-on-one/${sessionId}/attack`, timelineBody(tl));
  return data;
}

export async function claimOneOnOneReward(sessionId: number): Promise<OneOnOneClaimResult> {
  const { data } = await api.post<OneOnOneClaimResult>(`/games/one-on-one/${sessionId}/claim`);
  return data;
}

// --- «Ответка» ---

/** A card plays, or — `userCardId` null — the «Воспитанник Академии». */
export async function startOtvetka(userCardId: number | null, duelId?: number | null): Promise<OtvetkaStartResult> {
  const body = userCardId === null ? { prospect: true, ...(duelId ? { duel_id: duelId } : {}) } : { user_card_id: userCardId };
  const { data } = await api.post<OtvetkaStartResult>("/games/otvetka/start", body);
  return data;
}

/** What was done in the episode, never what came of it. */
export async function playOtvetkaEpisode(
  sessionId: number,
  body: { timeline: EpisodeTimeline } | { swipe: QuantizedSwipe },
): Promise<OtvetkaResult> {
  const payload =
    "timeline" in body
      ? { ...timelineBody(body.timeline), passes: body.timeline.passes ?? [] }
      : { swipe: { dx: body.swipe.dx, dy: body.swipe.dy, curve: body.swipe.curve, duration_ms: body.swipe.durationMs } };
  const { data } = await api.post<OtvetkaResult>(`/games/otvetka/${sessionId}/episode`, payload);
  return data;
}

export async function claimOtvetkaReward(sessionId: number): Promise<OneOnOneClaimResult & { prospect_xp?: number | null }> {
  const { data } = await api.post<OneOnOneClaimResult & { prospect_xp?: number | null }>(`/games/otvetka/${sessionId}/claim`);
  return data;
}

// --- «Зверобол» ---

export async function startZverobol(): Promise<{ session_id: number; bonus: boolean }> {
  const { data } = await api.post<{ session_id: number; bonus: boolean }>("/games/zverobol/start");
  return data;
}

export type ZverobolFinish = { reward_coins: number; new_balance: number; daily_cap_reached: boolean; bonus_matches: number };

/** «Зверобол»: rewarded matches left today / this hour, bought ones, the price of one more. */
export type ZverobolStatus = {
  daily_limit: number; daily_left: number; hourly_limit: number; hourly_left: number;
  retry_after_seconds: number; bonus_matches: number; extra_stars: number; match_coins: number;
};

export async function fetchZverobolStatus(): Promise<ZverobolStatus> {
  const { data } = await api.get<ZverobolStatus>("/games/zverobol/status");
  return data;
}

/** One more rewarded match: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createZverobolStarsInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/zverobol/stars-invoice");
  return data;
}

export async function finishZverobol(sessionId: number): Promise<ZverobolFinish> {
  const { data } = await api.post<ZverobolFinish>(`/games/zverobol/${sessionId}/finish`);
  return data;
}

// --- «Аркада 4 на 4» ---

export async function startArcade(): Promise<{ session_id: number; bonus: boolean }> {
  const { data } = await api.post<{ session_id: number; bonus: boolean }>("/games/arcade/start");
  return data;
}

export type ArcadeFinish = { reward_coins: number; new_balance: number; daily_cap_reached: boolean; bonus_matches: number };

/** «Аркада 4 на 4»: rewarded matches left today / this hour, bought ones, the price of one more. */
export type ArcadeStatus = {
  daily_limit: number; daily_left: number; hourly_limit: number; hourly_left: number;
  retry_after_seconds: number; bonus_matches: number; extra_stars: number; match_coins: number;
};

export async function fetchArcadeStatus(): Promise<ArcadeStatus> {
  const { data } = await api.get<ArcadeStatus>("/games/arcade/status");
  return data;
}

/** One more rewarded match: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createArcadeStarsInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/arcade/stars-invoice");
  return data;
}

export async function finishArcade(sessionId: number): Promise<ArcadeFinish> {
  const { data } = await api.post<ArcadeFinish>(`/games/arcade/${sessionId}/finish`);
  return data;
}

// --- «Пляжный футбол» ---

export async function startBeach(): Promise<{ session_id: number; bonus: boolean }> {
  const { data } = await api.post<{ session_id: number; bonus: boolean }>("/games/beach/start");
  return data;
}

export type BeachFinish = { reward_coins: number; new_balance: number; daily_cap_reached: boolean; bonus_matches: number };

/** «Пляжный футбол»: rewarded matches left today / this hour, bought ones, the price of one more. */
export type BeachStatus = {
  daily_limit: number; daily_left: number; hourly_limit: number; hourly_left: number;
  retry_after_seconds: number; bonus_matches: number; extra_stars: number; match_coins: number;
};

export async function fetchBeachStatus(): Promise<BeachStatus> {
  const { data } = await api.get<BeachStatus>("/games/beach/status");
  return data;
}

/** One more rewarded match: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createBeachStarsInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/beach/stars-invoice");
  return data;
}

export async function finishBeach(sessionId: number): Promise<BeachFinish> {
  const { data } = await api.post<BeachFinish>(`/games/beach/${sessionId}/finish`);
  return data;
}

// --- «Пляжный ЧМ» ---

export type BeachCupTeam = { code: string; name: string; group: string; rating: number };
export type BeachCupResult = { stage: string; a: string; b: string; ga: number; gb: number; how: "reg" | "et" | "pen"; w: string; mine?: boolean };
export type BeachCupRow = { code: string; p: number; w: number; l: number; gf: number; ga: number; pts: number };
export type BeachCupView = {
  id: number; team: string; status: "active" | "done"; place: number | null; reward_coins: number;
  stage: string; champion: string | null;
  groups: { name: string; table: BeachCupRow[] }[];
  results: BeachCupResult[];
  ties: Partial<Record<"QF" | "SF" | "F", [string, string][]>>;
  next: { stage: string; stage_name: string; opp: string; rating: number; opp_rating: number } | null;
  pending: boolean;
};
export type BeachCup = {
  teams: BeachCupTeam[]; prizes: { first: number; second: number; other: number };
  can_start: boolean; next_week_at: string; cup: BeachCupView | null; new_balance?: number | null;
};
export type BeachCupMatch = { stage: string; stage_name: string; team: string; opp: string; seed: number; rating: number; opp_rating: number; knockout: boolean };

export async function fetchBeachCup(): Promise<BeachCup> {
  const { data } = await api.get<BeachCup>("/games/beach-cup");
  return data;
}

export async function startBeachCup(team: string): Promise<BeachCup> {
  const { data } = await api.post<BeachCup>("/games/beach-cup/start", { team });
  return data;
}

/** The next match of the cup (one opened and walked out of is lost 0:3 first). */
export async function openBeachCupMatch(): Promise<BeachCupMatch> {
  const { data } = await api.post<BeachCupMatch>("/games/beach-cup/match");
  return data;
}

export async function finishBeachCupMatch(r: { goals_for: number; goals_against: number; how: "reg" | "et" | "pen"; won: boolean }): Promise<BeachCup> {
  const { data } = await api.post<BeachCup>("/games/beach-cup/match/finish", r);
  return data;
}

// --- «Ферги Тайм» ---

export type FergieStart = { session_id: number; kicks?: number; league_stage?: number | null; trial?: string | null };

/** `league`: a league match (its rival by the stage); `trial`: today's free paid player is in the lineup. */
export async function startFergieTime(body: { league?: boolean; trial?: string | null } = {}): Promise<FergieStart> {
  const { data } = await api.post<FergieStart>("/games/fergie-time/start", body);
  return data;
}

export type FergieFinish = {
  reward_coins: number; new_balance: number; daily_cap_reached: boolean; bonus_matches: number; kicks?: number;
  /** A league match: the stage now (0 again after the cup), the cup won now and its coins. */
  league_stage?: number | null; cup?: boolean; cup_coins?: number;
  /** The weekly league's points this match gave. */
  league_points?: number;
};

/** A task «Забей N голов суперударом …» of one player (fergie_progress.tasks). */
export type PigTask = { breed: string; super: string; goals: number; target: number; tier: number; tiers: number; done: boolean; claimable: boolean; reward: number };

/** «Хрюкбол»: rewarded matches left today / this hour, bought ones, the price of one more. */
export type FergieStatus = {
  daily_limit: number; daily_left: number; hourly_limit: number; hourly_left: number;
  retry_after_seconds: number; bonus_matches: number; extra_stars: number; match_coins: number;
  /** Paid grounds on sale (code → ⭐) and the ones this player owns. */
  arena_stars: Record<string, number>; arenas: string[];
  /** Paid players on sale (breed → ⭐) and the ones this player owns. */
  breed_stars?: Record<string, number>; breeds?: string[];
  /** «Удар с ноги»: bought, the price of one (0: not sold), how many a match takes. */
  kicks?: number; kick_stars?: number; kicks_per_match?: number;
  /** Progress: super goals by player, feats, the tasks, the league and its cup. */
  goals?: Record<string, number>; feats?: Record<string, number>; tasks?: PigTask[];
  league?: { stage: number; size: number; cups: number; cup_paid_this_week: boolean }; cup_coins?: number;
  /** Today's free paid player, and whether its match is still to play. */
  trial_breed?: string | null; trial_left?: boolean;
  /** «Вся банда» for this many ⭐ (0: not sold). Skins on sale (⭐) and owned. */
  gang_stars?: number; skin_stars?: Record<string, number>; skins?: string[];
};

export async function fetchFergieStatus(): Promise<FergieStatus> {
  const { data } = await api.get<FergieStatus>("/games/fergie-time/status");
  return data;
}

/** One more rewarded match: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createFergieStarsInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/fergie-time/stars-invoice");
  return data;
}

/** A paid ground («snow»), once and for good: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createFergieArenaInvoice(arena: string): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>(`/games/fergie-time/arena-invoice/${encodeURIComponent(arena)}`);
  return data;
}

/** A paid player (wolf cubs, «Лючия», «Пеналду»), once and for good: a Telegram Stars invoice. */
export async function createFergieBreedInvoice(breed: string): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>(`/games/fergie-time/breed-invoice/${encodeURIComponent(breed)}`);
  return data;
}

/** «Хрюкбол» с другом: a room (a code to share) and this phone's ticket for the relay. */
export async function createPigballDuel(): Promise<{ code: string; ticket: string; side: 0 | 1 }> {
  const { data } = await api.post<{ code: string; ticket: string; side: 0 | 1 }>("/games/fergie-time/duel");
  return data;
}

/** Into a friend's room by its code. */
export async function joinPigballDuel(code: string): Promise<{ code: string; ticket: string; side: 0 | 1; host_name: string }> {
  const { data } = await api.post<{ code: string; ticket: string; side: 0 | 1; host_name: string }>(`/games/fergie-time/duel/${encodeURIComponent(code)}/join`);
  return data;
}

/** What the phone says of the match: won, super goals by engine breed code, feats. */
export type FergieReport = { won: boolean; supers: Record<string, number>; feats: Record<string, number> };

export async function finishFergieTime(sessionId: number, kicksUsed = 0, report?: FergieReport): Promise<FergieFinish> {
  const { data } = await api.post<FergieFinish>(`/games/fergie-time/${sessionId}/finish`, { kicks_used: kicksUsed, ...report });
  return data;
}

/** The next tier of a player's task. */
export async function claimPigballTask(breed: string): Promise<{ reward_coins: number; new_balance: number; tasks: PigTask[] }> {
  const { data } = await api.post<{ reward_coins: number; new_balance: number; tasks: PigTask[] }>(`/games/fergie-time/tasks/${encodeURIComponent(breed)}/claim`);
  return data;
}

/** A skin (the New Year hats): a Telegram Stars invoice. */
export async function createFergieSkinInvoice(skin: string): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>(`/games/fergie-time/skin-invoice/${encodeURIComponent(skin)}`);
  return data;
}

/** «Удар с ноги» for the match: a Telegram Stars invoice (pay via payShopWithStars). */
export async function createFergieKickInvoice(): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/games/fergie-time/kick-invoice");
  return data;
}

// --- «Замес» ---

export type ZamesInfo = {
  base_coins: number;
  wave_coins: number;
  max_waves: number;
  daily_limit: number;
  rewarded_left: number;
  best_knockouts: number;
  /** Style key of the worn hero skin (cosmetics kind "zames_hero"), null = the plain hero. */
  skin?: string | null;
};

export async function fetchZamesInfo(): Promise<ZamesInfo> {
  const { data } = await api.get<ZamesInfo>("/games/zames/info");
  return data;
}

export async function startZames(mode: "derby" | "endless"): Promise<{ session_id: number; seed: number; rewarded_left: number }> {
  const { data } = await api.post<{ session_id: number; seed: number; rewarded_left: number }>("/games/zames/start", { mode });
  return data;
}

export type ZamesFinish = {
  reward_coins: number;
  new_balance: number;
  daily_cap_reached: boolean;
  waves_paid: number;
  best_knockouts: number;
  new_record: boolean;
};

export async function finishZames(
  sessionId: number, body: { waves: number; knockouts: number; best_combo: number; won: boolean },
): Promise<ZamesFinish> {
  const { data } = await api.post<ZamesFinish>(`/games/zames/${sessionId}/finish`, body);
  return data;
}

// --- Football Hangman ---

export async function startHangman(museDate = false): Promise<HangmanStartResult> {
  const { data } = await api.post<HangmanStartResult>("/games/hangman/start", undefined, { params: museDate ? { muse_date: true } : undefined });
  return data;
}

export async function guessHangmanLetter(sessionId: number, letter: string): Promise<HangmanGuessResult> {
  const { data } = await api.post<HangmanGuessResult>(`/games/hangman/${sessionId}/guess`, { letter });
  return data;
}

export async function claimHangmanReward(sessionId: number): Promise<HangmanClaimResult> {
  const { data } = await api.post<HangmanClaimResult>(`/games/hangman/${sessionId}/claim`);
  return data;
}

// --- Найди пару ---

export async function startPairs(museDate = false): Promise<PairsStartResult> {
  const { data } = await api.post<PairsStartResult>("/games/pairs/start", undefined, { params: museDate ? { muse_date: true } : undefined });
  return data;
}

export async function flipPairsCard(sessionId: number, position: number): Promise<PairsFlipResult> {
  const { data } = await api.post<PairsFlipResult>(`/games/pairs/${sessionId}/flip`, { position });
  return data;
}

export async function claimPairsReward(sessionId: number): Promise<PairsClaimResult> {
  const { data } = await api.post<PairsClaimResult>(`/games/pairs/${sessionId}/claim`);
  return data;
}

// --- FUT Draft ---

export async function fetchFutDraftConfig(): Promise<FutDraftConfig> {
  const { data } = await api.get<FutDraftConfig>("/games/fut-draft/config");
  return data;
}

export async function startFutDraft(): Promise<FutDraftStart> {
  const { data } = await api.post<FutDraftStart>("/games/fut-draft/start");
  return data;
}

export async function chooseFutDraftFormation(sessionId: number, formation: string): Promise<FutDraftState> {
  const { data } = await api.post<FutDraftState>(`/games/fut-draft/${sessionId}/formation`, { formation });
  return data;
}

export async function openFutDraftSlot(sessionId: number, slotCode: string): Promise<FutDraftState> {
  const { data } = await api.post<FutDraftState>(`/games/fut-draft/${sessionId}/slot`, { slot_code: slotCode });
  return data;
}

export async function submitFutDraftPick(sessionId: number, playerId: number): Promise<FutDraftState> {
  const { data } = await api.post<FutDraftState>(`/games/fut-draft/${sessionId}/pick`, { player_id: playerId });
  return data;
}

export async function swapFutDraftSlots(sessionId: number, slotCodeA: string, slotCodeB: string): Promise<FutDraftState> {
  const { data } = await api.post<FutDraftState>(`/games/fut-draft/${sessionId}/swap`, {
    slot_code_a: slotCodeA, slot_code_b: slotCodeB,
  });
  return data;
}

export async function startFutDraftMatch(sessionId: number): Promise<FutDraftRound> {
  const { data } = await api.post<FutDraftRound>(`/games/fut-draft/${sessionId}/match/start`);
  return data;
}

export async function submitFutDraftCardArenaAction(sessionId: number, action: MatchActionKind): Promise<FutDraftRound> {
  const { data } = await api.post<FutDraftRound>(`/games/fut-draft/${sessionId}/card-arena/action`, { action });
  return data;
}

export async function submitFutDraftTacticoPhase(sessionId: number, choice: string): Promise<FutDraftRound> {
  const { data } = await api.post<FutDraftRound>(`/games/fut-draft/${sessionId}/tactico/phase`, { choice });
  return data;
}

export async function submitFutDraftPenaltyKick(sessionId: number, direction: string): Promise<FutDraftRound> {
  const { data } = await api.post<FutDraftRound>(`/games/fut-draft/${sessionId}/penalty/kick`, { direction });
  return data;
}

export async function submitFutDraftCoinFlip(sessionId: number, choice: FutDraftCoinFlipChoice): Promise<FutDraftRound> {
  const { data } = await api.post<FutDraftRound>(`/games/fut-draft/${sessionId}/coin-flip`, { choice });
  return data;
}

export async function claimFutDraftReward(sessionId: number): Promise<FutDraftClaim> {
  const { data } = await api.post<FutDraftClaim>(`/games/fut-draft/${sessionId}/claim`);
  return data;
}

export async function fetchFutDraftLeaderboard(): Promise<FutDraftLeaderboardEntry[]> {
  const { data } = await api.get<FutDraftLeaderboardEntry[]>("/games/fut-draft/leaderboard");
  return data;
}

/** «Хрюкбол»: the weekly league of players (pigball_league_service). */
export type PigLeagueRow = { place: number; name: string; points: number; matches: number; me: boolean; zone: "up" | "down" | "" };
export type PigLeague = {
  tier: number; tiers: string[]; week: string; ends_at: string; points_per_match: number; group_size: number;
  prizes: number[]; table: PigLeagueRow[];
  result: { week: string; tier: number; place: number; move: number; prize: number; points: number } | null;
};

export async function fetchPigLeague(): Promise<PigLeague> {
  const { data } = await api.get<PigLeague>("/games/fergie-time/league");
  return data;
}

export async function claimPigLeague(): Promise<{ reward_coins: number; new_balance: number }> {
  const { data } = await api.post<{ reward_coins: number; new_balance: number }>("/games/fergie-time/league/claim");
  return data;
}
