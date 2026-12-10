import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { setMyPlayerSkill, upgradeMyPlayerSkill, type MyPlayerSkill, type MyPlayerView } from "@/api/myPlayer";
import { IconCoin } from "@/components/icons";
import { formatGameError } from "@/lib/errors";
import { hapticNotify } from "@/lib/telegram";

interface Props {
  view: MyPlayerView;
  skill: MyPlayerSkill;
  onSaved: (view: MyPlayerView) => void;
}

function Price({ tokens, coins, have }: { tokens: number; coins: number; have: number }) {
  return (
    <span className="flex items-center gap-2 font-mono text-caption">
      {tokens > 0 && <span className={have >= tokens ? "text-ink-chalk" : "text-red-400"}>🎟 {have}/{tokens}</span>}
      {coins > 0 && (
        <span className="flex items-center gap-0.5 text-ink-chalk">
          <IconCoin size={11} /> {coins}
        </span>
      )}
      {tokens === 0 && coins === 0 && <span className="text-accent-lime">бесплатно</span>}
    </span>
  );
}

/** Skill of «Мой игрок»: assign / upgrade / replace for skill tokens + coins —
 * the very same operations and prices as a card skill (admin «Навыки карточек»). */
export default function MyPlayerSkillSection({ view, skill, onSaved }: Props) {
  const [error, setError] = useState<string | null>(null);
  // The list of skills opens only on «Назначить навык» / «Изменить».
  const [picking, setPicking] = useState(false);
  const onSuccess = (next: MyPlayerView) => { setError(null); setPicking(false); hapticNotify("success"); onSaved(next); };
  const onError = (err: unknown) => setError(formatGameError(err, "Не получилось"));
  const choose = useMutation({ mutationFn: setMyPlayerSkill, onSuccess, onError });
  const upgrade = useMutation({ mutationFn: upgradeMyPlayerSkill, onSuccess, onError });
  const busy = choose.isPending || upgrade.isPending;
  const balance = view.balance;

  if (!skill.enabled) {
    return (
      <section className="rounded-2xl bg-bg-surface p-4">
        <h2 className="font-display text-base font-bold text-ink-chalk">Навык</h2>
        <p className="mt-1 text-xs text-ink-mist">Навыки временно отключены.</p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-bg-surface p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-ink-chalk">Навык</h2>
        {skill.code && skill.options.length > 0 && (
          <button
            onClick={() => setPicking((v) => !v)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${picking ? "bg-floodlight text-bg-base" : "bg-bg-raised text-ink-mist"}`}
          >
            {picking ? "Отмена" : "Изменить"}
          </button>
        )}
      </div>

      {skill.code ? (
        <div className="mt-3 flex items-start gap-3 rounded-xl bg-accent-lime/15 p-3 ring-2 ring-accent-lime" data-testid="skill-current">
          <span className="text-3xl leading-none">{skill.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-ink-chalk">
              {skill.name} <span className="text-accent-lime">· {skill.level_label}</span>
            </span>
            <span className="block text-caption text-ink-mist">
              {skill.options.find((o) => o.code === skill.code)?.effect ?? "Действует в матчах «Карьеры тренера»."}
            </span>
          </span>
        </div>
      ) : (
        <>
          <p className="mt-1 text-caption text-ink-mist">
            Как у карточек: назначь навык, улучшай до III за жетоны этого навыка и монеты. Действует в матчах «Карьеры
            тренера». Жетоны выпадают из паков и наград турниров.
          </p>
          {!picking && skill.options.length > 0 && (
            <button
              onClick={() => setPicking(true)}
              className="mt-3 w-full rounded-xl bg-floodlight py-2.5 text-sm font-bold text-bg-base active:scale-[0.99]"
            >
              Назначить навык
            </button>
          )}
        </>
      )}

      {skill.code && skill.upgrade && (
        <button
          disabled={busy || (skill.tokens[skill.code] ?? 0) < skill.upgrade.token_cost || balance < skill.upgrade.coin_cost}
          onClick={() => upgrade.mutate()}
          className="mt-3 flex w-full items-center justify-between rounded-xl bg-floodlight px-3 py-2.5 text-left text-bg-base disabled:opacity-40"
        >
          <span className="text-sm font-bold">Улучшить до {["", "I", "II", "III"][skill.upgrade.to_level]}</span>
          <span className="rounded-lg bg-black/20 px-2 py-0.5">
            <Price tokens={skill.upgrade.token_cost} coins={skill.upgrade.coin_cost} have={skill.tokens[skill.code] ?? 0} />
          </span>
        </button>
      )}

      {!skill.options.length ? (
        <p className="mt-3 text-xs text-ink-mist">Для позиции {view.player?.position} подходящих навыков пока нет.</p>
      ) : picking && (
        <div className="mt-3 flex flex-col gap-2">
          {skill.options.every((o) => o.code === skill.code) && (
            <p className="rounded-xl bg-bg-raised p-3 text-xs text-ink-mist">
              Для позиции {view.player?.position} другого навыка нет — только улучшать этот.
            </p>
          )}
          {skill.options.filter((o) => o.code !== skill.code).map((o) => {
            const active = skill.code === o.code;
            const tokens = skill.code ? skill.replace_token_cost : skill.assign_token_cost;
            const coins = skill.code ? skill.replace_coin_cost : skill.assign_coin_cost;
            const have = skill.tokens[o.code] ?? 0;
            const affordable = have >= tokens && balance >= coins;
            return (
              <div
                key={o.code}
                className={`flex items-start gap-3 rounded-xl p-3 ${active ? "bg-accent-lime/15 ring-2 ring-accent-lime" : "bg-bg-raised"}`}
              >
                <span className="text-2xl leading-none">{o.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink-chalk">{o.name}</span>
                  <span className="block text-caption text-ink-mist">{o.effect}</span>
                  {!active && (
                    <span className="mt-1.5 flex items-center justify-between gap-2">
                      <Price tokens={tokens} coins={coins} have={have} />
                      <button
                        disabled={busy || !affordable}
                        onClick={() => choose.mutate(o.code)}
                        className="rounded-lg bg-floodlight px-3 py-1 text-xs font-bold text-bg-base disabled:opacity-40"
                      >
                        {skill.code ? "Заменить" : "Назначить"}
                      </button>
                    </span>
                  )}
                  {!active && !affordable && (
                    <span className="mt-1 block text-micro text-amber-300/90">
                      {have < tokens
                        ? `Нужно жетонов «${o.name}»: ${tokens}, есть ${have}. Жетоны выпадают из паков и наград турниров.`
                        : `Не хватает монет: нужно ${coins}.`}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {skill.code && picking && (
        <p className="mt-2 text-micro text-ink-mist-dim">Замена начинает новый навык с уровня I.</p>
      )}
      {error && <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
    </section>
  );
}
