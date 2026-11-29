import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  buyMascotBackground, buyMascotOutfit, buyMascotSpecies, careForMascot, createMascotStarsInvoice, equipMascotOutfit,
  feedMascot, fetchMascots, pickStarterMascot, renameMascot, setActiveMascot, setMascotBackground,
  type Mascot, type MascotBackground, type MascotOutfit, type MascotSpecies, type MascotStarsKind, type MascotView,
} from "@/api/mascots";
import EmptyState from "@/components/common/EmptyState";
import { IconCoin } from "@/components/icons";
import LevelBar from "@/components/mascots/LevelBar";
import MascotArt, { MascotPicture } from "@/components/mascots/MascotArt";
import QuestBubble from "@/components/mascots/QuestBubble";
import { formatGameError } from "@/lib/errors";
import { RARITY_LABELS } from "@/lib/rarity";
import { payShopWithStars } from "@/lib/shopStars";
import { haptic, hapticNotify } from "@/lib/telegram";
import { useAuthStore } from "@/store/authStore";
import type { Rarity } from "@/types";

type Tab = "food" | "outfits" | "backgrounds" | "species" | "mine";
const TABS: [Tab, string, string][] = [
  ["food", "Еда", "🍖"],
  ["outfits", "Наряды", "🎩"],
  ["backgrounds", "Фоны", "🏞️"],
  ["species", "Виды", "🐾"],
  ["mine", "Мои", "🏠"],
];
const RARITY_ORDER: Rarity[] = ["common", "rare", "epic", "legendary"];
type StarsKind = MascotStarsKind;

/** A shop item's picture in a fixed square (transparent, no backdrop). */
function Thumb({ item, size }: { item: { emoji: string; image_path: string | null; name: string }; size: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size, fontSize: Math.round(size * 0.7) }}>
      <MascotPicture emoji={item.emoji} image_path={item.image_path} name={item.name} />
    </span>
  );
}

const btn = "flex items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold active:scale-95 disabled:opacity-40";

function Price({ coins, stars, onCoins, onStars, disabled, center }: {
  coins: number; stars: number; onCoins: () => void; onStars: () => void; disabled?: boolean; center?: boolean;
}) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${center ? "justify-center" : "justify-end"}`}>
      {coins > 0 && (
        <button onClick={onCoins} disabled={disabled} className={`${btn} bg-floodlight text-bg-base`}>
          {coins.toLocaleString("ru-RU")} <IconCoin size={12} />
        </button>
      )}
      {stars > 0 && (
        <button onClick={onStars} disabled={disabled} className={`${btn} bg-amber-400 text-bg-base`}>
          {stars} ⭐
        </button>
      )}
    </div>
  );
}

function Edition({ max, sold }: { max: number | null; sold: number }) {
  if (max == null) return null;
  return (
    <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-micro font-bold text-amber-300">
      Осталось {Math.max(0, max - sold)} из {max}
    </span>
  );
}

/** «Талисманы»: the player's pet on his profile. It grows from daily logins
 * and games (only the active one), «Позаботиться» once a day pays coins by
 * level; food speeds growth up, outfits are looks only, rare species and
 * limited editions for coins or Stars. */
export default function MascotsPage() {
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const [tab, setTab] = useState<Tab>("food");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ["mascots"], queryFn: fetchMascots });
  // A finished quest is paid on the fetch itself: keep the header balance in step.
  const balance = data?.balance;
  useEffect(() => { if (balance != null) updateBalance(balance); }, [balance, updateBalance]);

  const apply = (view: MascotView, message?: string) => {
    queryClient.setQueryData(["mascots"], view);
    queryClient.invalidateQueries({ queryKey: ["public-mascot"] });
    if (view.new_balance != null) updateBalance(view.new_balance);
    setError(null);
    const levelUp = view.levels_gained ? ` Новый уровень: ${view.active?.level}!` : "";
    setNotice(message ? message + levelUp : null);
    if (message) hapticNotify("success");
  };
  const fail = (fallback: string) => (err: unknown) => {
    setNotice(null);
    setError(formatGameError(err, fallback));
  };
  const action = <A,>(fn: (arg: A) => Promise<MascotView>, message: (view: MascotView, arg: A) => string, fallback: string) => ({
    mutationFn: fn,
    onSuccess: (view: MascotView, arg: A) => apply(view, message(view, arg)),
    onError: fail(fallback),
  });

  const starter = useMutation(action((id: number) => pickStarterMascot(id), (v) => `${v.active?.name} теперь с тобой!`, "Не получилось взять талисмана"));
  const care = useMutation(action(() => careForMascot(), (v) => `+${v.cared_xp} опыта и +${v.cared_coins} монет`, "Не получилось"));
  const feed = useMutation(action((id: number) => feedMascot(id, crypto.randomUUID()), (v) => `Ням! +${v.fed_xp} опыта`, "Не получилось покормить"));
  const buySpecies = useMutation(action((s: MascotSpecies) => buyMascotSpecies(s.id), (_v, s) => `${s.name} теперь твой!`, "Не получилось купить"));
  const buyOutfit = useMutation(action((o: MascotOutfit) => buyMascotOutfit(o.id), (_v, o) => `«${o.name}» куплен`, "Не получилось купить"));
  const activate = useMutation(action((m: Mascot) => setActiveMascot(m.id), (_v, m) => `${m.name} теперь на профиле`, "Не получилось"));
  const equip = useMutation(action(
    ({ slot, outfitId }: { slot: string; outfitId: number | null }) => equipMascotOutfit(data!.active!.id, slot, outfitId),
    () => "Наряд обновлён", "Не получилось переодеть",
  ));
  const rename = useMutation(action((name: string) => renameMascot(data!.active!.id, name || null), () => "Имя сохранено", "Не получилось"));
  const stars = useMutation({
    mutationFn: ({ kind, id }: { kind: StarsKind; id: number; name: string }) =>
      payShopWithStars(() => createMascotStarsInvoice(kind, id)),
    onSuccess: async (status, { name }) => {
      if (status !== "paid") return;
      const view = await queryClient.fetchQuery({ queryKey: ["mascots"], queryFn: fetchMascots });
      apply(view, `«${name}» — готово!`);
    },
    onError: fail("Оплата не прошла"),
  });
  const buyBackground = useMutation(action((b: MascotBackground) => buyMascotBackground(b.id), (_v, b) => `Фон «${b.name}» куплен`, "Не получилось купить"));
  const putBackground = useMutation(action(
    (b: MascotBackground) => setMascotBackground(data!.active!.id, b.id), (_v, b) => `Теперь фон — «${b.name}»`, "Не получилось",
  ));
  const busy = [starter, care, feed, buySpecies, buyOutfit, buyBackground, putBackground, activate, equip, rename, stars]
    .some((m) => m.isPending);
  const payStars = (kind: StarsKind, id: number, name: string) => { haptic("light"); stars.mutate({ kind, id, name }); };

  if (!data) return null;
  if (!data.enabled) return <EmptyState title="Талисманы скоро появятся" description="Загляни позже" />;
  const active = data.active;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-xl font-bold text-ink-chalk">Талисманы</h1>
        <p className="mt-0.5 text-xs text-ink-mist">
          Талисман живёт на твоём профиле и растёт, пока ты играешь. Пропустил день — не страшно: он только немного
          погрустит, опыт никуда не денется.
        </p>
      </div>

      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}
      {notice && <p className="rounded-xl bg-accent-lime/10 px-3 py-2 text-xs text-accent-lime" role="status">{notice}</p>}

      {data.can_pick_starter ? (
        <section className="rounded-2xl bg-gradient-to-b from-accent-lime/10 to-bg-surface p-4">
          <p className="font-display text-base font-bold text-ink-chalk">Выбери первого талисмана</p>
          <p className="mb-3 text-xs text-ink-mist">Бесплатно. Остальных можно завести позже.</p>
          <div className="grid grid-cols-3 gap-2">
            {data.species.filter((s) => s.is_starter).map((s) => (
              <button key={s.id} onClick={() => starter.mutate(s.id)} disabled={busy}
                className="flex flex-col items-center gap-1 rounded-2xl bg-bg-base/60 p-2 active:scale-95 disabled:opacity-50">
                <MascotArt mascot={s} size={84} />
                <span className="text-xs font-bold text-ink-chalk">{s.name}</span>
                <span className="text-micro text-accent-lime">Взять</span>
              </button>
            ))}
          </div>
        </section>
      ) : active && (
        <section className="flex flex-col items-center rounded-2xl bg-gradient-to-b from-accent-lime/10 to-bg-surface p-4 text-center">
          {data.quest && <QuestBubble quest={data.quest} className="mb-2.5 w-full max-w-xs text-left" />}
          <MascotArt mascot={active} size={232} frame="scene" />
          {renaming != null ? (
            <form className="mt-2 flex w-full max-w-xs gap-2"
              onSubmit={(e) => { e.preventDefault(); rename.mutate(renaming.trim()); setRenaming(null); }}>
              <input autoFocus value={renaming} maxLength={24} onChange={(e) => setRenaming(e.target.value)}
                placeholder={active.species_name} className="min-w-0 flex-1 rounded-full bg-bg-base px-3 py-1.5 text-sm outline-none" />
              <button className={`${btn} bg-floodlight text-bg-base`}>OK</button>
            </form>
          ) : (
            <button onClick={() => setRenaming(active.nickname ?? "")} className="mt-2 font-display text-lg font-bold text-ink-chalk">
              {active.name} <span className="text-xs text-ink-mist" aria-label="Переименовать">✏️</span>
            </button>
          )}
          <p className="text-caption text-ink-mist">
            {active.nickname ? `${active.species_name} · ` : ""}{RARITY_LABELS[active.rarity]}
            {active.serial_number && active.max_supply ? ` · №${active.serial_number} из ${active.max_supply}` : ""}
          </p>
          <p className={`mt-1 text-xs font-semibold ${active.mood === "sad" ? "text-sky-300" : active.mood === "happy" ? "text-accent-lime" : "text-ink-mist"}`}>
            {active.mood === "sad" ? "Грустит — давно не было заботы" : active.mood === "happy" ? "Счастлив" : "Ждёт заботы"}
          </p>
          <LevelBar mascot={active} />
          <button onClick={() => care.mutate(undefined)} disabled={busy || data.care.cared_today}
            className={`${btn} mt-3 w-full max-w-xs bg-floodlight py-2.5 text-sm text-bg-base`}>
            {data.care.cared_today ? "Сегодня ты уже позаботился 💚" : (
              <>Позаботиться: +{data.care.xp} опыта и {data.care.coins} <IconCoin size={12} /></>
            )}
          </button>
          <p className="mt-2 text-caption text-ink-mist-dim">
            Растёт сам: +{data.growth.login_xp} за каждый день в игре и +{data.growth.game_xp} за каждую игру
            (до {data.growth.games_daily_cap} в день, сегодня {data.growth.games_today}). Уровень поднимает монеты за заботу.
          </p>
        </section>
      )}

      {!data.can_pick_starter && (
        <>
          <div className="grid grid-cols-5 gap-1" role="tablist">
            {TABS.map(([id, label, icon]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => { haptic("light"); setTab(id); }}
                className={`flex flex-col items-center rounded-xl py-2 text-[11px] font-semibold ${tab === id ? "bg-accent-lime text-bg-base" : "bg-bg-surface text-ink-mist"}`}>
                <span className="text-base" aria-hidden>{icon}</span>{label}
              </button>
            ))}
          </div>

          {tab === "food" && (
            <section className="flex flex-col gap-2">
              <p className="px-1 text-caption text-ink-mist">
                Угощения сразу дают опыт активному талисману. За монеты сегодня ещё: {data.coin_feeds_left}.
              </p>
              {data.foods.map((f) => (
                <div key={f.id} className="flex items-center gap-3 rounded-2xl bg-bg-surface p-3">
                  <Thumb item={f} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink-chalk">{f.name}</p>
                    <p className="text-caption text-accent-lime">+{f.xp} опыта</p>
                  </div>
                  <Price coins={f.coins_price} stars={f.stars_price} disabled={busy || !active || (f.coins_price > 0 && !f.stars_price && data.coin_feeds_left <= 0)}
                    onCoins={() => feed.mutate(f.id)} onStars={() => payStars("food", f.id, f.name)} />
                </div>
              ))}
            </section>
          )}

          {tab === "outfits" && active && (
            <section className="flex flex-col gap-3">
              <p className="px-1 text-caption text-ink-mist">Наряды только для красоты. Купленный наряд можно надеть на любого своего талисмана.</p>
              {data.slots.map((slot) => {
                const items = data.outfits.filter((o) => o.slot === slot.code);
                if (!items.length) return null;
                const worn = active.outfit.find((o) => o.slot === slot.code)?.id ?? null;
                return (
                  <div key={slot.code} className="rounded-2xl bg-bg-surface p-3">
                    <p className="mb-2 text-micro font-bold uppercase tracking-wide text-ink-mist">{slot.label}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {items.map((o) => (
                        <div key={o.id} className={`flex flex-col gap-1.5 rounded-xl p-2 ${worn === o.id ? "bg-accent-lime/15 ring-1 ring-accent-lime/50" : "bg-bg-base/60"}`}>
                          <div className="flex flex-col items-center gap-0.5 text-center">
                            <Thumb item={o} size={56} />
                            <p className="line-clamp-2 text-xs font-bold text-ink-chalk">{o.name}</p>
                            <p className="text-micro text-ink-mist">{RARITY_LABELS[o.rarity]}{o.serial_number && o.max_supply ? ` · №${o.serial_number}` : ""}</p>
                          </div>
                          {!o.owned && <Edition max={o.max_supply} sold={o.sold_count} />}
                          {o.owned ? (
                            <button onClick={() => equip.mutate({ slot: slot.code, outfitId: worn === o.id ? null : o.id })} disabled={busy}
                              className={`${btn} ${worn === o.id ? "bg-white/10 text-ink-chalk" : "bg-accent-lime text-bg-base"}`}>
                              {worn === o.id ? "Снять" : "Надеть"}
                            </button>
                          ) : o.sold_out ? (
                            <p className="text-center text-micro text-ink-mist-dim">Распродано</p>
                          ) : (
                            <Price coins={o.coins_price} stars={o.stars_price} disabled={busy} center
                              onCoins={() => buyOutfit.mutate(o)} onStars={() => payStars("outfit", o.id, o.name)} />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {tab === "backgrounds" && active && (
            <section className="flex flex-col gap-2">
              <p className="px-1 text-caption text-ink-mist">
                Сцена за талисманом на твоём профиле — её видят все, кто к тебе заглянет. Только для красоты.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {data.backgrounds.map((b) => {
                  const on = active.background?.id === b.id;
                  return (
                    <div key={b.id} className={`flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center ${on ? "bg-accent-lime/15 ring-1 ring-accent-lime/50" : "bg-bg-surface"}`}>
                      <MascotArt mascot={{ ...active, background: b }} size={136} frame="scene" animate={false} />
                      <p className="text-xs font-bold text-ink-chalk">{b.name}</p>
                      <p className="text-micro text-ink-mist">
                        {b.free ? "Бесплатно" : RARITY_LABELS[b.rarity]}{b.serial_number && b.max_supply ? ` · №${b.serial_number}` : ""}
                      </p>
                      {!b.owned && <Edition max={b.max_supply} sold={b.sold_count} />}
                      {b.owned ? (
                        <button onClick={() => putBackground.mutate(b)} disabled={busy || on}
                          className={`${btn} ${on ? "bg-white/10 text-ink-chalk" : "bg-accent-lime text-bg-base"}`}>
                          {on ? "Стоит сейчас" : "Поставить"}
                        </button>
                      ) : b.sold_out ? (
                        <p className="text-micro text-ink-mist-dim">Распродано</p>
                      ) : (
                        <Price coins={b.coins_price} stars={b.stars_price} disabled={busy} center
                          onCoins={() => buyBackground.mutate(b)} onStars={() => payStars("background", b.id, b.name)} />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {tab === "species" && (
            <section className="flex flex-col gap-3">
              {RARITY_ORDER.map((rarity) => {
                const items = data.species.filter((s) => s.rarity === rarity);
                if (!items.length) return null;
                return (
                  <div key={rarity} className="rounded-2xl bg-bg-surface p-3">
                    <p className="mb-2 text-micro font-bold uppercase tracking-wide text-ink-mist">{RARITY_LABELS[rarity]}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {items.map((s) => (
                        <div key={s.id} className="flex flex-col items-center gap-1 rounded-xl bg-bg-base/60 p-2 text-center">
                          <MascotArt mascot={s} size={76} animate={false} />
                          <p className="text-xs font-bold text-ink-chalk">{s.name}</p>
                          <p className="line-clamp-2 text-micro text-ink-mist">{s.description}</p>
                          {s.bonus_pct > 0 && <p className="text-micro font-semibold text-accent-lime">+{s.bonus_pct}% к монетам за заботу</p>}
                          {!s.owned && <Edition max={s.max_supply} sold={s.sold_count} />}
                          {s.owned ? (
                            <p className="text-micro font-semibold text-accent-lime">Уже твой</p>
                          ) : s.sold_out ? (
                            <p className="text-micro text-ink-mist-dim">Распродано</p>
                          ) : (
                            <Price coins={s.coins_price} stars={s.stars_price} disabled={busy} center
                              onCoins={() => buySpecies.mutate(s)} onStars={() => payStars("species", s.id, s.name)} />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {tab === "mine" && (
            <section className="grid grid-cols-2 gap-2">
              {data.mascots.map((m) => (
                <button key={m.id} onClick={() => !m.is_active && activate.mutate(m)} disabled={busy}
                  className={`flex flex-col items-center gap-1 rounded-2xl p-3 active:scale-95 ${m.is_active ? "bg-accent-lime/15 ring-1 ring-accent-lime/50" : "bg-bg-surface"}`}>
                  <MascotArt mascot={m} size={84} animate={false} />
                  <span className="text-xs font-bold text-ink-chalk">{m.name}</span>
                  <span className="text-micro text-ink-mist">Ур. {m.level} · {m.mood_label}</span>
                  <span className={`text-micro font-semibold ${m.is_active ? "text-accent-lime" : "text-ink-mist-dim"}`}>
                    {m.is_active ? "На профиле" : "Сделать главным"}
                  </span>
                </button>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
