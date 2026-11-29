import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { careForMascot, fetchMascots, fetchPublicMascot, type Mascot } from "@/api/mascots";
import { IconCoin } from "@/components/icons";
import LevelBar from "@/components/mascots/LevelBar";
import MascotArt, { SceneBackdrop } from "@/components/mascots/MascotArt";
import QuestBubble from "@/components/mascots/QuestBubble";
import { formatGameError } from "@/lib/errors";
import { RARITY_LABELS } from "@/lib/rarity";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";

/** The mascot on its scene: the background fills the card, the mascot
 * stands on the left, the name/level on a dark fade on the right. */
function Card({ mascot, onOpen, children }: { mascot: Mascot; onOpen?: () => void; children?: React.ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-bg-surface">
      {mascot.background ? <SceneBackdrop scene={mascot.background} /> : (
        <span className="absolute inset-0 bg-gradient-to-r from-accent-lime/15 to-bg-surface" aria-hidden />
      )}
      <span className="absolute inset-0 bg-gradient-to-r from-transparent via-bg-base/40 to-bg-base/90" aria-hidden />
      <div className="relative flex items-end gap-2 p-2 pr-3">
        <button onClick={onOpen} disabled={!onOpen} className="-mb-1 shrink-0 active:scale-95" aria-label={`Талисман: ${mascot.name}`}>
          <MascotArt mascot={mascot} size={138} frame="none" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 self-center py-2">
          <p className="text-micro font-bold uppercase tracking-wide text-accent-lime drop-shadow">Талисман</p>
          <p className="truncate font-display text-base font-bold text-ink-chalk drop-shadow">{mascot.name}</p>
          <p className="line-clamp-2 text-caption text-ink-chalk/80 drop-shadow">
            {mascot.nickname ? `${mascot.species_name} · ` : ""}{RARITY_LABELS[mascot.rarity]}
            {mascot.serial_number && mascot.max_supply ? ` · №${mascot.serial_number}/${mascot.max_supply}` : ""}
            {" · "}{mascot.mood_label}
          </p>
          <LevelBar mascot={mascot} className="mt-1" />
          {children}
        </div>
      </div>
    </section>
  );
}

/** Own profile: the active mascot with «Позаботиться» right here (the daily
 * reason to drop by), or an invite to pick the free first one. Hidden
 * while mascots are off. */
export default function ProfileMascot() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const [error, setError] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ["mascots"], queryFn: fetchMascots });
  const care = useMutation({
    mutationFn: careForMascot,
    onSuccess: (view) => {
      hapticNotify("success");
      queryClient.setQueryData(["mascots"], view);
      if (view.new_balance != null) updateBalance(view.new_balance);
      setError(null);
    },
    onError: (err) => setError(formatGameError(err, "Не получилось")),
  });

  // A finished quest is paid on this very fetch: show the new balance.
  const balance = data?.balance;
  useEffect(() => { if (balance != null) updateBalance(balance); }, [balance, updateBalance]);

  if (!data?.enabled) return null;
  const open = () => { haptic("light"); navigate("/mascots"); };
  if (!data.active) {
    return (
      <button onClick={open} className="flex items-center gap-3 rounded-2xl border border-dashed border-accent-lime/30 bg-bg-surface p-3 text-left active:scale-[0.98]">
        <span className="text-4xl" aria-hidden>🥚</span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm font-bold text-ink-chalk">Заведи талисмана</span>
          <span className="block text-caption text-ink-mist">Лисёнок, щенок или котёнок — бесплатно. Он будет расти вместе с тобой.</span>
        </span>
        <span className="text-accent-lime" aria-hidden>→</span>
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {data.quest && <QuestBubble quest={data.quest} tail="left" />}
      <Card mascot={data.active} onOpen={open}>
      <button
        onClick={() => care.mutate()}
        disabled={care.isPending || data.care.cared_today}
        className="mt-1.5 flex items-center justify-center gap-1 rounded-full bg-floodlight py-1.5 text-xs font-bold text-bg-base active:scale-95 disabled:opacity-40"
      >
        {data.care.cared_today ? "Сегодня уже позаботился 💚" : <>Позаботиться · +{data.care.coins} <IconCoin size={12} /></>}
      </button>
      {error && <p className="text-micro text-red-400">{error}</p>}
      </Card>
    </div>
  );
}

/** Someone's profile: their active mascot (read-only). */
export function PublicMascot({ userId }: { userId: number }) {
  const { data } = useQuery({ queryKey: ["public-mascot", userId], queryFn: () => fetchPublicMascot(userId) });
  if (!data?.enabled || !data.active) return null;
  return <Card mascot={data.active} />;
}
