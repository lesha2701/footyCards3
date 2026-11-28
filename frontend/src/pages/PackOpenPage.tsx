import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import {
  COACH_STAGES,
  COACH_STAGE_DURATION_MS,
  STADIUM_STAGES,
  STADIUM_STAGE_DURATION_MS,
  STAGES,
  playerStageDuration,
  TOKEN_STAGES,
  TOKEN_STAGE_DURATION_MS,
} from "@/components/cards/revealStages";
import { RevealStage } from "@/components/cards/CardRevealStage";
import { CoachRevealStage } from "@/components/cards/CoachRevealStage";
import { SkillTokenRevealStage } from "@/components/cards/SkillTokenRevealStage";
import SkillTokenTile from "@/components/cards/SkillTokenTile";
import { StadiumRevealStage } from "@/components/cards/StadiumRevealStage";
import { MuseRevealStage } from "@/components/muses/MuseRevealStage";
import MuseTile from "@/components/muses/MuseTile";
import ErrorScreen from "@/components/common/ErrorScreen";
import PlayerCard from "@/components/cards/PlayerCard";
import ShareButton from "@/components/common/ShareButton";
import LoadingScreen from "@/components/common/LoadingScreen";
import { BuyCoinsModal } from "@/components/shop/CoinPackages";
import TopUpButton from "@/components/shop/TopUpButton";
import { UserBadge } from "@/components/common/UserBadge";
import { IconCoin, IconHandshake, IconTag } from "@/components/icons";
import { fetchPacks, openPack, openPackBulk } from "@/api/packs";
import ScoutPicker from "@/components/shop/ScoutPicker";
import { lastScoutPick } from "@/lib/scoutPick";
import { useStarsPackPurchase } from "@/hooks/useStarsPackPurchase";
import { ApiRequestError, staticUrl } from "@/lib/api";
import { RARITY_GRADIENTS, RARITY_GLOW, RARITY_LABELS } from "@/lib/rarity";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useTopUpStars } from "@/lib/useTopUp";
import { useAuthStore } from "@/store/authStore";
import type { OpenedCard, OpenedCoachCard, OpenedMuse, OpenedStadiumCard, PackBulkOpenResult, PackOpenResult } from "@/types";

// Bulk reveal walks player cards, coach cards and stadium cards as one
// combined sequence (backend keeps them as three separate arrays, same
// shape as a single pack's result) — players first, then coaches, then
// stadiums, matching the order they already appear in in BulkSummary's grid
// below.
type BulkRevealItem =
  | { kind: "player"; item: OpenedCard }
  | { kind: "coach"; item: OpenedCoachCard }
  | { kind: "stadium"; item: OpenedStadiumCard }
  | { kind: "token"; item: { skill_code: string; quantity: number } }
  | { kind: "muse"; item: OpenedMuse };

function bulkStagesFor(entry: BulkRevealItem) {
  if (entry.kind === "token" || entry.kind === "muse") return { stages: TOKEN_STAGES as readonly string[], duration: TOKEN_STAGE_DURATION_MS };
  if (entry.kind === "coach") return { stages: COACH_STAGES as readonly string[], duration: COACH_STAGE_DURATION_MS };
  if (entry.kind === "stadium") return { stages: STADIUM_STAGES as readonly string[], duration: STADIUM_STAGE_DURATION_MS };
  return { stages: STAGES as readonly string[], duration: playerStageDuration(entry.item.card.player) };
}

export default function PackOpenPage() {
  const location = useLocation();
  const queryClient = useQueryClient();
  // Leaving the opening screen refreshes the shop: purchase counts/limits,
  // "Предложение дня" (bought) and "Недавние покупки".
  useEffect(() => () => void queryClient.invalidateQueries({ queryKey: ["packs"] }), [queryClient]);
  // A quantity > 1 comes only from PacksPage's quantity sheet (never from
  // the Stars-purchase flow, which stays single-pack-only) — routed to its
  // own view entirely so the delicate staged single-card reveal animation
  // below is never touched by the bulk path.
  const state = location.state as { quantity?: number; result?: PackOpenResult; focus?: number } | null;
  const quantity = state?.quantity ?? 1;
  // «Скаутский пак»: a paid open needs the collection the scout searches —
  // asked here, so every way into a pack (tile, machine, history, offer,
  // «Открыть ещё») gets the same picker.
  const { packId } = useParams<{ packId: string }>();
  const navigate = useNavigate();
  const mayNeedFocus = !state?.result && state?.focus == null;
  const { data: packs, isLoading: packsLoading } = useQuery({ queryKey: ["packs"], queryFn: fetchPacks, enabled: mayNeedFocus });
  const scoutPack = mayNeedFocus ? packs?.find((p) => p.id === Number(packId) && (p.focus_chance ?? 0) > 0) : undefined;
  if (mayNeedFocus && packsLoading) return <LoadingScreen />;
  if (scoutPack) {
    return (
      <ScoutPicker
        pack={scoutPack}
        onPick={(focus) => navigate(location.pathname, { replace: true, state: { ...state, focus } })}
        onCancel={() => navigate("/packs", { replace: true })}
      />
    );
  }
  if (quantity > 1) return <BulkPackOpenView quantity={quantity} />;
  // Keyed by the history entry so a queued next pack (see `finish` below)
  // starts from a fresh packshot instead of inheriting this one's phase.
  return <SinglePackOpenView key={location.key} />;
}

function SinglePackOpenView() {
  const { packId } = useParams<{ packId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const balance = useAuthStore((s) => s.user?.balance ?? 0);
  // Present when arriving with an already-claimed result (e.g. the free pack) so we skip re-opening it.
  const prefetchedResult = (location.state as { result?: PackOpenResult } | null)?.result ?? null;
  // Several already-granted packs at once (e.g. "Забрать всё" on home claimed
  // tasks that each reward a pack): play them back to back.
  const queue = (location.state as { queue?: PackOpenResult[] } | null)?.queue ?? [];
  // Bought from the shop's "Предложение дня" — the server applies the discount.
  const dailyOffer = !!(location.state as { dailyOffer?: boolean } | null)?.dailyOffer;
  // «Скаутский пак»: the collection picked in ScoutPicker (kept for «Открыть ещё»).
  const focus = (location.state as { focus?: number } | null)?.focus ?? null;
  // A gift pack that belongs to a flow (the «Путь дебютанта»): no «Открыть ещё»
  // or upsell, «Дальше» goes back to where it came from.
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo ?? null;
  const finish = () => {
    if (queue.length) {
      navigate(`/packs/${queue[0].pack.id}/open`, { replace: true, state: { result: queue[0], queue: queue.slice(1), returnTo } });
    } else {
      navigate(returnTo ?? "/packs", { replace: !!returnTo });
    }
  };

  const [phase, setPhase] = useState<"packshot" | "revealing" | "tokens" | "muses" | "summary">("packshot");
  const [cardIndex, setCardIndex] = useState(0);
  const [tokenIndex, setTokenIndex] = useState(0);
  const [tokenRevealed, setTokenRevealed] = useState(false);
  const [museIndex, setMuseIndex] = useState(0);
  const [museRevealed, setMuseRevealed] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  // Set when a single-card, no-bonus pack finishes its reveal — that path
  // normally skips straight to "/packs" (see the comment in nextCard below),
  // so this flag stands in for the summary screen just to surface the
  // "open another" action without re-showing the card that was just revealed.
  const [singleCardDone, setSingleCardDone] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasStartedRef = useRef(false);
  // Lazily initialized once via the ref-during-render pattern, which (unlike
  // useMemo) is guaranteed stable across React 18 StrictMode's dev-only
  // double-render/double-effect replay — so a duplicate invocation reuses the
  // same idempotency key and the backend's dedup logic returns the original
  // result instead of charging the player twice.
  const idempotencyKeyRef = useRef<string | null>(null);
  if (idempotencyKeyRef.current === null) {
    idempotencyKeyRef.current = `pack-${packId}-${crypto.randomUUID()}`;
  }
  const idempotencyKey = idempotencyKeyRef.current;

  // A plain useState/useEffect (rather than TanStack Query's useMutation) for
  // this fire-once-on-mount request: useMutation's result is delivered via an
  // internal observer subscription that is itself wired up in a useEffect, and
  // that subscription can be torn down and rebuilt by React 18 StrictMode's
  // dev-only double-invoke of effects independently of the in-flight request —
  // so the resolved data can arrive after the *new* subscription replaces the
  // one the pending request's promise chain was going to notify, leaving the
  // UI stuck on the loading state even though the purchase completed. Local
  // state sidesteps that lifecycle entirely.
  const [requestState, setRequestState] = useState<
    { status: "pending" } | { status: "success"; data: PackOpenResult } | { status: "error"; message: string }
  >(prefetchedResult ? { status: "success", data: prefetchedResult } : { status: "pending" });

  useEffect(() => {
    if (prefetchedResult) return;
    // Guards against React 18 StrictMode's dev-only double-invoke of effects
    // (mount → cleanup → mount) firing this purchase twice; the ref persists
    // across that replay since it isn't reset by the cleanup function.
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    openPack(Number(packId), idempotencyKey, dailyOffer, focus)
      .then((data) => {
        updateBalance(data.new_balance);
        setRequestState({ status: "success", data });
      })
      .catch((err: unknown) => {
        setRequestState({
          status: "error",
          message: err instanceof ApiRequestError ? err.message : "Не удалось открыть пак",
        });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const result = requestState.status === "success" ? requestState.data : null;

  const advance = () => {
    if (!result) return;
    haptic("light");
    if (timerRef.current) clearTimeout(timerRef.current);

    if (stageIndex < STAGES.length - 1) {
      setStageIndex((i) => i + 1);
    }
  };

  const nextCard = () => {
    if (!result) return;
    haptic("light");
    if (timerRef.current) clearTimeout(timerRef.current);

    if (cardIndex < result.cards.length - 1) {
      setCardIndex((i) => i + 1);
      setStageIndex(0);
      return;
    }
    hapticNotify("success");
    // A single-card pack has already shown its one card in full during the
    // reveal stage above — if there's no reward banner to add, a follow-up
    // "Pack opened" screen re-displaying that same card is pure friction.
    // Instead of navigating straight away, just surface the done/open-another
    // actions in place so this path still offers "open another".
    if (
      result.cards.length === 1 &&
      result.coach_cards.length === 0 &&
      result.stadium_cards.length === 0 &&
      (result.skill_tokens ?? []).length === 0 &&
      (result.muses ?? []).length === 0 &&
      !result.referral_bonus_coins &&
      result.collection_rewards.length === 0 &&
      !result.pack.bonus_coins &&
      !result.pack.badge
    ) {
      // A gift card of a flow: nothing to buy again — straight on.
      if (returnTo) finish();
      else setSingleCardDone(true);
      return;
    }
    goToTokensOrSummary();
  };

  // Skill-token slots get their own short reveal after the cards (they only
  // used to show up in the summary grid).
  const goToTokensOrSummary = () => {
    if (result && (result.skill_tokens ?? []).length > 0) {
      setTokenIndex(0);
      setTokenRevealed(false);
      setPhase("tokens");
      return;
    }
    goToMusesOrSummary();
  };

  // «Музы» slots get the same short reveal, after the tokens.
  const goToMusesOrSummary = () => {
    if (result && (result.muses ?? []).length > 0) {
      setMuseIndex(0);
      setMuseRevealed(false);
      setPhase("muses");
      return;
    }
    setPhase("summary");
  };

  const nextMuse = () => {
    if (!result) return;
    haptic("light");
    if (!museRevealed) {
      setMuseRevealed(true);
      return;
    }
    if (museIndex < (result.muses ?? []).length - 1) {
      setMuseIndex((i) => i + 1);
      setMuseRevealed(false);
      return;
    }
    hapticNotify("success");
    setPhase("summary");
  };

  const nextToken = () => {
    if (!result) return;
    haptic("light");
    const tokens = result.skill_tokens ?? [];
    if (!tokenRevealed) {
      setTokenRevealed(true);
      return;
    }
    if (tokenIndex < tokens.length - 1) {
      setTokenIndex((i) => i + 1);
      setTokenRevealed(false);
      return;
    }
    goToMusesOrSummary();
  };

  const isStarsPack = result ? result.pack.stars_price != null : false;
  const canAffordAgain = result ? (isStarsPack ? true : balance >= result.pack.price) : false;

  const resetForReopen = () => {
    setPhase("packshot");
    setCardIndex(0);
    setStageIndex(0);
    setSingleCardDone(false);
  };

  const reopenCoinPack = () => {
    if (!packId) return;
    idempotencyKeyRef.current = `pack-${packId}-${crypto.randomUUID()}`;
    resetForReopen();
    setRequestState({ status: "pending" });
    openPack(Number(packId), idempotencyKeyRef.current, false, focus)
      .then((data) => {
        updateBalance(data.new_balance);
        setRequestState({ status: "success", data });
      })
      .catch((err: unknown) => {
        setRequestState({
          status: "error",
          message: err instanceof ApiRequestError ? err.message : "Не удалось открыть пак",
        });
      });
  };

  const {
    buy: buyStarsPackAgain,
    busy: buyingStarsPackAgain,
    error: buyStarsPackAgainError,
  } = useStarsPackPurchase(Number(packId), (data) => {
    updateBalance(data.new_balance);
    resetForReopen();
    setRequestState({ status: "success", data });
  });

  const handleOpenAnother = () => {
    haptic("light");
    if (isStarsPack) void buyStarsPackAgain(focus ?? lastScoutPick());
    else reopenCoinPack();
  };

  // Right after a pull is the best moment to sell the next one: ×5 when
  // the balance allows it, otherwise a top-up that keeps the player here.
  const [topUp, setTopUp] = useState(false);
  const topUpStars = useTopUpStars();
  const coinPrice = result && !isStarsPack ? result.pack.price : 0;
  const upsell =
    !result || isStarsPack || queue.length > 0 || returnTo ? undefined : balance >= coinPrice * 5 ? (
      <button
        onClick={() => navigate(`/packs/${result.pack.id}/open`, { replace: true, state: { quantity: 5, focus } })}
        className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-white/5 py-3 text-sm font-bold text-ink-chalk ring-1 ring-white/10 active:scale-95"
      >
        Открыть сразу ×5 · <IconCoin size={13} className="text-accent-lime" /> {(coinPrice * 5).toLocaleString("ru-RU")}
      </button>
    ) : !canAffordAgain ? (
      <TopUpButton
        need={coinPrice - balance}
        stars={topUpStars(coinPrice - balance)}
        onClick={() => setTopUp(true)}
        className="rounded-2xl py-3 text-sm"
      />
    ) : undefined;

  useEffect(() => {
    if (phase !== "tokens" || tokenRevealed) return;
    const timer = setTimeout(() => setTokenRevealed(true), TOKEN_STAGE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [phase, tokenIndex, tokenRevealed]);

  useEffect(() => {
    if (phase !== "muses" || museRevealed) return;
    const timer = setTimeout(() => setMuseRevealed(true), TOKEN_STAGE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [phase, museIndex, museRevealed]);

  useEffect(() => {
    if (phase !== "revealing" || !result || stageIndex >= STAGES.length - 1) return;
    timerRef.current = setTimeout(advance, playerStageDuration(result.cards[cardIndex].card.player));
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, cardIndex, stageIndex, result]);

  const skipAll = () => {
    if (!result) return;
    // Past the cards already (token / «Муза» reveals): straight to the recap.
    if (phase === "tokens" || phase === "muses") {
      hapticNotify("success");
      setPhase("summary");
      return;
    }
    // Fast-forwards through the staged reveal animation only — always lands
    // on the last card fully revealed, same as advancing through it
    // naturally, so the player still sees what they got. It must never jump
    // straight past that to "summary"/navigate away, or a single-card pack
    // (the common case) would skip showing the card entirely.
    if (timerRef.current) clearTimeout(timerRef.current);
    haptic("light");
    // A pack whose every slot rolled a coach has no player cards at all, so
    // there is nothing for the staged reveal to fast-forward through —
    // entering "revealing" here would render RevealStage with
    // result.cards[-1] (undefined) and crash. Coach cards only ever appear
    // in the summary grid, so go straight there.
    if (result.cards.length === 0) {
      hapticNotify("success");
      setPhase("summary");
      return;
    }
    setPhase("revealing"); // in case skip is tapped from the packshot screen, before opening
    setCardIndex(result.cards.length - 1);
    setStageIndex(STAGES.length - 1);
  };

  if (requestState.status === "pending") return <LoadingScreen />;
  if (requestState.status === "error") {
    return <ErrorScreen message={requestState.message} onRetry={() => navigate("/packs")} />;
  }
  if (!result) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg-base">
      {phase !== "summary" && !singleCardDone && !(
        phase === "revealing" && cardIndex === result.cards.length - 1 && stageIndex === STAGES.length - 1
      ) && (
        <button
          onClick={skipAll}
          className="safe-top absolute right-4 top-4 z-10 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-ink-chalk"
        >
          Пропустить всё
        </button>
      )}

      {phase === "packshot" && (
        <PackShot
          pack={result.pack}
          onOpen={() => {
            haptic("medium");
            // Same zero-player-cards case as skipAll below — a coach-only
            // pack has nothing to show in the staged reveal, so skip it
            // entirely rather than rendering RevealStage with an undefined card.
            if (result.cards.length === 0) {
              hapticNotify("success");
              goToTokensOrSummary();
              return;
            }
            setPhase("revealing");
          }}
        />
      )}

      {phase === "tokens" && (result.skill_tokens ?? [])[tokenIndex] && (
        <div className="flex flex-1 flex-col">
          <SkillTokenRevealStage
            key={`token-${tokenIndex}-${tokenRevealed}`}
            token={(result.skill_tokens ?? [])[tokenIndex]}
            stage={tokenRevealed ? "reveal" : "glow"}
            index={tokenIndex}
            total={(result.skill_tokens ?? []).length}
            onTap={nextToken}
          />
          {tokenRevealed && (
            <div className="safe-bottom px-6 pb-6 pt-2">
              <button
                onClick={nextToken}
                className="w-full rounded-2xl bg-floodlight py-3.5 font-display text-base font-bold text-bg-base active:scale-95"
              >
                {tokenIndex < (result.skill_tokens ?? []).length - 1 ? "Следующий жетон" : "Готово"}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "muses" && (result.muses ?? [])[museIndex] && (
        <div className="flex flex-1 flex-col">
          <MuseRevealStage
            key={`muse-${museIndex}-${museRevealed}`}
            opened={(result.muses ?? [])[museIndex]}
            stage={museRevealed ? "reveal" : "glow"}
            index={museIndex}
            total={(result.muses ?? []).length}
            onTap={nextMuse}
          />
          {museRevealed && (
            <div className="safe-bottom px-6 pb-6 pt-2">
              <button
                onClick={nextMuse}
                className="w-full rounded-2xl bg-floodlight py-3.5 font-display text-base font-bold text-bg-base active:scale-95"
              >
                {museIndex < (result.muses ?? []).length - 1 ? "Следующая карта" : "Готово"}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "revealing" && (
        <div className="flex flex-1 flex-col">
          <RevealStage
            key={`${cardIndex}-${stageIndex}`}
            opened={result.cards[cardIndex]}
            stage={STAGES[stageIndex]}
            index={cardIndex}
            total={result.cards.length}
            onTap={advance}
          />
          {stageIndex === STAGES.length - 1 && (
            <div className="safe-bottom px-6 pb-6 pt-2">
              {singleCardDone ? (
                <ReopenActions
                  onDone={finish}
                  onOpenAnother={returnTo ? undefined : handleOpenAnother}
                  canOpenAnother={canAffordAgain}
                  more={upsell}
                  busy={isStarsPack && buyingStarsPackAgain}
                  error={isStarsPack ? buyStarsPackAgainError : null}
                />
              ) : (
                <button
                  onClick={nextCard}
                  className="w-full rounded-2xl bg-floodlight py-3.5 font-display text-base font-bold text-bg-base active:scale-95"
                >
                  {cardIndex < result.cards.length - 1 ? "Следующая карта" : "Готово"}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {phase === "summary" && (
        <Summary
          result={result}
          onDone={finish}
          onOpenAnother={returnTo ? undefined : handleOpenAnother}
          canOpenAnother={canAffordAgain}
          more={upsell}
          busy={isStarsPack && buyingStarsPackAgain}
          error={isStarsPack ? buyStarsPackAgainError : null}
        />
      )}

      {topUp && <BuyCoinsModal onClose={() => setTopUp(false)} onPurchased={updateBalance} />}
    </div>
  );
}

/** Opening N packs at once stages through every card — player and coach
 * alike — one at a time, same reveal animations as a single pack, but
 * auto-advances card to card instead of waiting for a tap, since card_count
 * up to 12 and quantity up to 100 can mean hundreds of cards, too many to
 * click through individually. A visible "Пропустить" escape hatch jumps
 * straight to the summary grid at any point. */
function BulkPackOpenView({ quantity }: { quantity: number }) {
  const { packId } = useParams<{ packId: string }>();
  const navigate = useNavigate();
  const focus = (useLocation().state as { focus?: number } | null)?.focus ?? null;
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const balance = useAuthStore((s) => s.user?.balance ?? 0);

  const [phase, setPhase] = useState<"packshot" | "revealing" | "summary">("packshot");
  const [cardIndex, setCardIndex] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasStartedRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  if (idempotencyKeyRef.current === null) {
    idempotencyKeyRef.current = `pack-bulk-${packId}-${crypto.randomUUID()}`;
  }

  const [requestState, setRequestState] = useState<
    { status: "idle" } | { status: "pending" } | { status: "success"; data: PackBulkOpenResult } | { status: "error"; message: string }
  >({ status: "idle" });

  const runOpen = () => {
    if (!packId) return;
    setRequestState({ status: "pending" });
    openPackBulk(Number(packId), quantity, idempotencyKeyRef.current!, focus)
      .then((data) => {
        updateBalance(data.new_balance);
        setRequestState({ status: "success", data });
      })
      .catch((err: unknown) => {
        setRequestState({
          status: "error",
          message: err instanceof ApiRequestError ? err.message : "Не удалось открыть паки",
        });
      });
  };

  useEffect(() => {
    // Guards React 18 StrictMode's dev-only double-invoke of effects, same
    // as the single-pack view above — the ref persists across that replay.
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;
    runOpen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const result = requestState.status === "success" ? requestState.data : null;
  const revealItems: BulkRevealItem[] = result
    ? [
        ...result.cards.map((item): BulkRevealItem => ({ kind: "player", item })),
        ...result.coach_cards.map((item): BulkRevealItem => ({ kind: "coach", item })),
        ...result.stadium_cards.map((item): BulkRevealItem => ({ kind: "stadium", item })),
        ...(result.skill_tokens ?? []).map((item): BulkRevealItem => ({ kind: "token", item })),
        ...(result.muses ?? []).map((item): BulkRevealItem => ({ kind: "muse", item })),
      ]
    : [];
  const currentItem = revealItems[cardIndex] ?? null;
  const currentStages = currentItem ? bulkStagesFor(currentItem) : null;

  useEffect(() => {
    if (phase !== "revealing" || !currentStages) return;
    timerRef.current = setTimeout(() => {
      if (stageIndex < currentStages.stages.length - 1) {
        setStageIndex((i) => i + 1);
        return;
      }
      if (cardIndex < revealItems.length - 1) {
        setCardIndex((i) => i + 1);
        setStageIndex(0);
        return;
      }
      hapticNotify("success");
      setPhase("summary");
    }, currentStages.duration);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, cardIndex, stageIndex, result]);

  // Tapping the card fast-forwards through its stages, then on to the next
  // card — same gesture as the single-pack view's tap-to-advance, just
  // continuing on to the next card instead of stopping at "reveal".
  const advanceOnTap = () => {
    if (!currentStages) return;
    haptic("light");
    if (timerRef.current) clearTimeout(timerRef.current);
    if (stageIndex < currentStages.stages.length - 1) {
      setStageIndex((i) => i + 1);
    } else if (cardIndex < revealItems.length - 1) {
      setCardIndex((i) => i + 1);
      setStageIndex(0);
    } else {
      hapticNotify("success");
      setPhase("summary");
    }
  };

  const resetForReopen = () => {
    setPhase("packshot");
    setCardIndex(0);
    setStageIndex(0);
  };

  const reopen = () => {
    haptic("light");
    idempotencyKeyRef.current = `pack-bulk-${packId}-${crypto.randomUUID()}`;
    resetForReopen();
    runOpen();
  };

  const skipToSummary = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    haptic("light");
    hapticNotify("success");
    setPhase("summary");
  };

  if (requestState.status === "pending" || requestState.status === "idle") return <LoadingScreen />;
  if (requestState.status === "error") {
    return <ErrorScreen message={requestState.message} onRetry={() => navigate("/packs")} />;
  }
  if (!result) return null;

  const canOpenAnother = balance >= result.pack.price * quantity;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg-base">
      {phase !== "summary" && (
        <button
          onClick={skipToSummary}
          className="safe-top absolute right-4 top-4 z-10 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-ink-chalk"
        >
          Пропустить
        </button>
      )}

      {phase === "packshot" && (
        <button
          onClick={() => {
            haptic("medium");
            // An empty batch (shouldn't normally happen) has nothing to
            // stage through — go straight to the grid.
            if (revealItems.length === 0) {
              hapticNotify("success");
              setPhase("summary");
              return;
            }
            setPhase("revealing");
          }}
          className="flex flex-1 flex-col items-center justify-center gap-6 px-8 text-center"
        >
          <motion.img
            src={staticUrl(result.pack.image_path ?? undefined)}
            alt={result.pack.name}
            className="w-52 drop-shadow-2xl"
            animate={{ scale: [1, 1.04, 1], rotate: [0, -1.5, 1.5, 0] }}
            transition={{ repeat: Infinity, duration: 1.6 }}
          />
          <p className="font-display text-xl font-bold text-ink-chalk">{quantity}× {result.pack.name}</p>
          <p className="animate-pulse text-sm text-accent-lime">Нажми, чтобы открыть</p>
        </button>
      )}

      {phase === "revealing" && currentItem && currentStages && (
        currentItem.kind === "muse" ? (
          <MuseRevealStage
            key={`${cardIndex}-${stageIndex}`}
            opened={currentItem.item}
            stage={(TOKEN_STAGES[stageIndex] ?? TOKEN_STAGES[TOKEN_STAGES.length - 1])}
            index={cardIndex}
            total={revealItems.length}
            onTap={advanceOnTap}
          />
        ) : currentItem.kind === "token" ? (
          <SkillTokenRevealStage
            key={`${cardIndex}-${stageIndex}`}
            token={currentItem.item}
            stage={(TOKEN_STAGES[stageIndex] ?? TOKEN_STAGES[TOKEN_STAGES.length - 1])}
            index={cardIndex}
            total={revealItems.length}
            onTap={advanceOnTap}
          />
        ) : currentItem.kind === "coach" ? (
          <CoachRevealStage
            key={`${cardIndex}-${stageIndex}`}
            opened={{ card: { coach: currentItem.item.card.coach }, is_new: currentItem.item.is_new }}
            stage={(COACH_STAGES[stageIndex] ?? COACH_STAGES[COACH_STAGES.length - 1])}
            index={cardIndex}
            total={revealItems.length}
            onTap={advanceOnTap}
          />
        ) : currentItem.kind === "stadium" ? (
          <StadiumRevealStage
            key={`${cardIndex}-${stageIndex}`}
            opened={{ card: { stadium: currentItem.item.card.stadium }, is_new: currentItem.item.is_new }}
            stage={(STADIUM_STAGES[stageIndex] ?? STADIUM_STAGES[STADIUM_STAGES.length - 1])}
            index={cardIndex}
            total={revealItems.length}
            onTap={advanceOnTap}
          />
        ) : (
          <RevealStage
            key={`${cardIndex}-${stageIndex}`}
            opened={currentItem.item}
            stage={(STAGES[stageIndex] ?? STAGES[STAGES.length - 1])}
            index={cardIndex}
            total={revealItems.length}
            onTap={advanceOnTap}
          />
        )
      )}

      {phase === "summary" && (
        <BulkSummary
          result={result}
          onDone={() => navigate("/packs")}
          onOpenAnother={reopen}
          canOpenAnother={canOpenAnother}
        />
      )}
    </div>
  );
}

function BulkSummary({
  result,
  onDone,
  onOpenAnother,
  canOpenAnother,
}: {
  result: PackBulkOpenResult;
  onDone: () => void;
  onOpenAnother: () => void;
  canOpenAnother: boolean;
}) {
  const totalOpened =
    result.cards.length + result.coach_cards.length + result.stadium_cards.length + (result.skill_tokens ?? []).length +
    (result.muses ?? []).length;
  return (
    <div className="safe-bottom flex flex-1 flex-col gap-4 overflow-y-auto px-5 pb-6 pt-16">
      <h2 className="text-center font-display text-2xl font-bold text-ink-chalk">
        Открыто {result.quantity} × «{result.pack.name}»!
      </h2>
      <p className="flex items-center justify-center gap-1.5 text-center text-sm text-ink-mist">
        Потрачено {result.total_price_paid} <IconCoin size={13} className="text-accent-lime" />
        <span className="text-ink-mist-dim">· получено карт: {totalOpened}</span>
      </p>
      {!!result.referral_bonus_coins && (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-accent-lime/10 px-4 py-3 text-center">
          <IconHandshake size={18} className="text-accent-lime" />
          <p className="text-sm font-semibold text-accent-lime">
            Бонус за приглашение: +{result.referral_bonus_coins}
          </p>
          <IconCoin size={14} className="text-accent-lime" />
        </div>
      )}
      {result.collection_rewards.map((grant) => (
        <div key={grant.collection_id} className="flex items-center justify-center gap-2 rounded-2xl bg-accent-lime/10 px-4 py-3 text-center">
          <IconTag size={18} className="text-accent-lime" />
          <p className="text-sm font-semibold text-accent-lime">
            Коллекция «{grant.collection_name}» собрана! +{grant.reward_coins}
            {grant.granted_pack ? ` + пак «${grant.granted_pack.pack.name}»` : ""}
          </p>
          <IconCoin size={14} className="text-accent-lime" />
        </div>
      ))}
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
        {result.cards.map((opened) => (
          <OpenedCardTile key={opened.card.id} opened={opened} />
        ))}
        {result.coach_cards.map((opened) => (
          <div
            key={`coach-${opened.card.id}`}
            className={`relative overflow-hidden rounded-2xl bg-gradient-to-b ${RARITY_GRADIENTS[opened.card.coach.rarity]} p-[2px] ${RARITY_GLOW[opened.card.coach.rarity]}`}
          >
            <div className="flex flex-col rounded-[14px] bg-bg-surface">
              <img decoding="async"
                src={staticUrl(opened.card.coach.image_path ?? undefined) ?? staticUrl("players/placeholder/player_placeholder.webp")}
                alt={opened.card.coach.display_name}
                className="aspect-square w-full object-cover"
              />
              <div className="p-1.5 text-center">
                <p className="truncate text-caption font-bold text-ink-chalk">{opened.card.coach.display_name}</p>
                <p className="text-micro text-ink-mist">Тренер · {RARITY_LABELS[opened.card.coach.rarity]}</p>
              </div>
            </div>
            {opened.is_new && (
              <span className="absolute left-1 top-1 rounded-full bg-accent-green px-1.5 py-0.5 text-micro font-bold text-bg-base">NEW</span>
            )}
            {opened.duplicate_count > 1 && (
              <span className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-micro font-bold text-ink-chalk">
                ×{opened.duplicate_count}
              </span>
            )}
          </div>
        ))}
        {(result.skill_tokens ?? []).map((token, i) => (
          <SkillTokenTile key={`token-${i}`} skillCode={token.skill_code} quantity={token.quantity} />
        ))}
        {(result.muses ?? []).map((opened, i) => (
          <MuseTile key={`muse-${i}`} opened={opened} />
        ))}
        {result.stadium_cards.map((opened) => (
          <div
            key={`stadium-${opened.card.id}`}
            className={`relative overflow-hidden rounded-2xl bg-gradient-to-b ${RARITY_GRADIENTS[opened.card.stadium.rarity]} p-[2px] ${RARITY_GLOW[opened.card.stadium.rarity]}`}
          >
            <div className="flex flex-col rounded-[14px] bg-bg-surface">
              <img decoding="async"
                src={staticUrl(opened.card.stadium.image_path ?? undefined) ?? staticUrl("players/placeholder/player_placeholder.webp")}
                alt={opened.card.stadium.display_name}
                className="aspect-square w-full object-cover"
              />
              <div className="p-1.5 text-center">
                <p className="truncate text-caption font-bold text-ink-chalk">{opened.card.stadium.display_name}</p>
                <p className="text-micro text-ink-mist">Стадион · +{Math.round(opened.card.stadium.boost_pct * 100)}%</p>
              </div>
            </div>
            {opened.is_new && (
              <span className="absolute left-1 top-1 rounded-full bg-accent-green px-1.5 py-0.5 text-micro font-bold text-bg-base">NEW</span>
            )}
            {opened.duplicate_count > 1 && (
              <span className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-micro font-bold text-ink-chalk">
                ×{opened.duplicate_count}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2">
        <ReopenActions onDone={onDone} onOpenAnother={onOpenAnother} canOpenAnother={canOpenAnother} busy={false} error={null} />
      </div>
    </div>
  );
}

function ReopenActions({
  onDone,
  onOpenAnother,
  canOpenAnother,
  busy,
  error,
  more,
}: {
  onDone: () => void;
  /** Absent: a gift pack of a flow — one «Дальше» button. */
  onOpenAnother?: () => void;
  canOpenAnother: boolean;
  busy: boolean;
  error: string | null;
  /** Upsell under the buttons: «Ещё ×5» or «Докупить» when short. */
  more?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {error && <p className="text-center text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        {onOpenAnother ? (
          <>
            <button
              onClick={onDone}
              className="flex-1 rounded-2xl bg-white/10 py-3.5 font-display text-base font-bold text-ink-chalk active:scale-95"
            >
              Готово
            </button>
            <button
              onClick={onOpenAnother}
              disabled={!canOpenAnother || busy}
              className="flex-1 rounded-2xl bg-floodlight py-3.5 font-display text-base font-bold text-bg-base active:scale-95 disabled:opacity-40"
            >
              {busy ? "Открываем..." : "Открыть ещё"}
            </button>
          </>
        ) : (
          <button
            onClick={onDone}
            className="flex-1 rounded-2xl bg-floodlight py-3.5 font-display text-base font-bold text-bg-base active:scale-95"
          >
            Дальше
          </button>
        )}
      </div>
      {more}
    </div>
  );
}

function PackShot({ pack, onOpen }: { pack: PackOpenResult["pack"]; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="flex flex-1 flex-col items-center justify-center gap-6 px-8 text-center">
      <motion.img
        src={staticUrl(pack.image_path ?? undefined)}
        alt={pack.name}
        className="w-52 drop-shadow-2xl"
        animate={{ scale: [1, 1.04, 1], rotate: [0, -1.5, 1.5, 0] }}
        transition={{ repeat: Infinity, duration: 1.6 }}
      />
      <p className="font-display text-xl font-bold text-ink-chalk">{pack.name}</p>
      <p className="animate-pulse text-sm text-accent-lime">Нажми, чтобы открыть</p>
    </button>
  );
}

function Summary({
  result,
  onDone,
  onOpenAnother,
  canOpenAnother,
  busy,
  error,
  more,
}: {
  result: PackOpenResult;
  onDone: () => void;
  onOpenAnother?: () => void;
  canOpenAnother: boolean;
  busy: boolean;
  error: string | null;
  more?: ReactNode;
}) {
  // A single-card pack's one card was already fully shown during the reveal
  // stage — re-displaying it here (and the generic "Pack opened" heading)
  // would be pure repetition, so this screen is only reached at all when
  // there's an actual reward banner below worth showing. Coach cards never
  // go through that staged reveal (they only ever appear in this grid), so
  // any coach card always earns the recap — otherwise an all-coach pack
  // (result.cards.length === 0) would never show its coach card anywhere.
  const showRecap =
    result.coach_cards.length > 0 || result.stadium_cards.length > 0 || (result.skill_tokens ?? []).length > 0 ||
    (result.muses ?? []).length > 0 || result.cards.length > 1;
  // grid-cols-2 leaves a lone card pinned to the left column instead of
  // centered — only matters when the recap shows exactly one card (e.g. a
  // pack that granted a single coach card and nothing else).
  const totalOpened =
    result.cards.length + result.coach_cards.length + result.stadium_cards.length + (result.skill_tokens ?? []).length +
    (result.muses ?? []).length;
  const singleCardWidthClass = totalOpened === 1 ? "w-2/5" : "";
  return (
    <div className="safe-bottom flex flex-1 flex-col gap-4 overflow-y-auto px-5 pb-6 pt-16">
      {showRecap && <h2 className="text-center font-display text-2xl font-bold text-ink-chalk">Пак открыт!</h2>}
      {!!result.pack.bonus_coins && (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-amber-400/10 px-4 py-3 text-center">
          <IconCoin size={18} className="text-amber-300" />
          <p className="text-sm font-semibold text-amber-300">
            Бонус пака: +{result.pack.bonus_coins}
          </p>
        </div>
      )}
      {result.pack.badge && (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-amber-400/10 px-4 py-3 text-center">
          <UserBadge badge={result.pack.badge} className="h-5 w-5 text-lg" />
          <p className="text-sm font-semibold text-amber-300">
            Новый значок: {result.pack.badge.name}
          </p>
        </div>
      )}
      {!!result.referral_bonus_coins && (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-accent-lime/10 px-4 py-3 text-center">
          <IconHandshake size={18} className="text-accent-lime" />
          <p className="text-sm font-semibold text-accent-lime">
            Бонус за приглашение: +{result.referral_bonus_coins}
          </p>
          <IconCoin size={14} className="text-accent-lime" />
        </div>
      )}
      {result.collection_rewards.map((grant) => (
        <div key={grant.collection_id} className="flex items-center justify-center gap-2 rounded-2xl bg-accent-lime/10 px-4 py-3 text-center">
          <IconTag size={18} className="text-accent-lime" />
          <p className="text-sm font-semibold text-accent-lime">
            Коллекция «{grant.collection_name}» собрана! +{grant.reward_coins}
            {grant.granted_pack ? ` + пак «${grant.granted_pack.pack.name}»` : ""}
          </p>
          <IconCoin size={14} className="text-accent-lime" />
        </div>
      ))}
      {showRecap && (
        <div className={totalOpened === 1 ? "flex justify-center" : "grid grid-cols-2 gap-3 sm:grid-cols-3"}>
          {result.cards.map((opened) => (
            <div key={opened.card.id} className={singleCardWidthClass}>
              <OpenedCardTile opened={opened} withDetails />
            </div>
          ))}
          {result.coach_cards.map((opened) => (
            <div
              key={`coach-${opened.card.id}`}
              className={`relative overflow-hidden rounded-2xl bg-gradient-to-b ${RARITY_GRADIENTS[opened.card.coach.rarity]} p-[2px] ${RARITY_GLOW[opened.card.coach.rarity]} ${singleCardWidthClass}`}
            >
              <div className="flex flex-col rounded-[14px] bg-bg-surface">
                <img decoding="async"
                  src={staticUrl(opened.card.coach.image_path ?? undefined) ?? staticUrl("players/placeholder/player_placeholder.webp")}
                  alt={opened.card.coach.display_name}
                  className="aspect-square w-full object-cover"
                />
                <div className="p-2 text-center">
                  <p className="truncate text-xs font-bold text-ink-chalk">{opened.card.coach.display_name}</p>
                  <p className="text-micro text-ink-mist">Тренер · {RARITY_LABELS[opened.card.coach.rarity]}</p>
                </div>
              </div>
              {opened.is_new && (
                <span className="absolute left-1 top-1 rounded-full bg-accent-green px-1.5 py-0.5 text-micro font-bold text-bg-base">NEW</span>
              )}
              {opened.duplicate_count > 1 && (
                <span className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-micro font-bold text-ink-chalk">
                  ×{opened.duplicate_count}
                </span>
              )}
            </div>
          ))}
          {(result.skill_tokens ?? []).map((token, i) => (
            <div key={`token-${i}`} className={singleCardWidthClass}>
              <SkillTokenTile skillCode={token.skill_code} quantity={token.quantity} />
            </div>
          ))}
          {(result.muses ?? []).map((opened, i) => (
            <div key={`muse-${i}`} className={singleCardWidthClass}>
              <MuseTile opened={opened} />
            </div>
          ))}
          {result.stadium_cards.map((opened) => (
            <div
              key={`stadium-${opened.card.id}`}
              className={`relative overflow-hidden rounded-2xl bg-gradient-to-b ${RARITY_GRADIENTS[opened.card.stadium.rarity]} p-[2px] ${RARITY_GLOW[opened.card.stadium.rarity]} ${singleCardWidthClass}`}
            >
              <div className="flex flex-col rounded-[14px] bg-bg-surface">
                <img decoding="async"
                  src={staticUrl(opened.card.stadium.image_path ?? undefined) ?? staticUrl("players/placeholder/player_placeholder.webp")}
                  alt={opened.card.stadium.display_name}
                  className="aspect-square w-full object-cover"
                />
                <div className="p-2 text-center">
                  <p className="truncate text-xs font-bold text-ink-chalk">{opened.card.stadium.display_name}</p>
                  <p className="text-micro text-ink-mist">Стадион · +{Math.round(opened.card.stadium.boost_pct * 100)}%</p>
                </div>
              </div>
              {opened.is_new && (
                <span className="absolute left-1 top-1 rounded-full bg-accent-green px-1.5 py-0.5 text-micro font-bold text-bg-base">NEW</span>
              )}
              {opened.duplicate_count > 1 && (
                <span className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-micro font-bold text-ink-chalk">
                  ×{opened.duplicate_count}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-2">
        <ReopenActions
          onDone={onDone}
          onOpenAnother={onOpenAnother}
          canOpenAnother={canOpenAnother}
          busy={busy}
          error={error}
          more={more}
        />
      </div>
    </div>
  );
}

/** A card from the pack in the recap grids: the shared PlayerCard face
 * (rating, position, rarity frame, «Академия» — same as everywhere else),
 * with what's specific to *this opening* — new / ×N copies, the collection
 * and, for a legendary or diamond, «Поделиться» — under the name instead of
 * on top of the card's corners. */
function OpenedCardTile({ opened, withDetails = false }: { opened: OpenedCard; withDetails?: boolean }) {
  const player = opened.card.player;
  const shareable = player.rarity === "legendary" || player.rarity === "diamond";
  return (
    <PlayerCard
      player={player}
      size="sm"
      stars={opened.card.stars}
      pathStage={opened.card.path_stage}
      prestige={opened.card.prestige}
      footer={
        <div className="flex flex-col items-center gap-1 px-1.5 pb-1.5 pt-1">
          {(opened.is_new || opened.duplicate_count > 1) && (
            <div className="flex items-center gap-1">
              {opened.is_new && (
                <span className="rounded-full bg-accent-green px-1.5 py-0.5 text-micro font-bold leading-none text-bg-base">NEW</span>
              )}
              {opened.duplicate_count > 1 && (
                <span className="rounded-full bg-black/40 px-1.5 py-0.5 font-mono text-micro font-bold leading-none text-ink-chalk">
                  ×{opened.duplicate_count}
                </span>
              )}
            </div>
          )}
          {withDetails && player.collection_name && (
            <p className="flex max-w-full items-center justify-center gap-1 truncate text-micro font-semibold text-accent-lime">
              <IconTag size={10} />
              {player.collection_name}
            </p>
          )}
          {withDetails && shareable && <ShareButton kind="card" id={opened.card.id} compact />}
        </div>
      }
    />
  );
}

