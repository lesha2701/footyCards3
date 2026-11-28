import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { createPack, deletePack, fetchAdminBadges, fetchAdminPacks, fetchPackExpectedValue, previewPack, togglePackActive, updatePack, uploadPackImage } from "@/admin/api";
import type { PackPreview } from "@/admin/types";
import NumberInput from "@/components/common/NumberInput";
import { ApiRequestError, staticUrl } from "@/lib/api";
import { RARITY_LABELS } from "@/lib/rarity";
import { showConfirm } from "@/lib/telegram";
import type { Pack, Rarity } from "@/types";

const RARITIES: Rarity[] = ["common", "rare", "epic", "legendary", "diamond"];

const COVER_TEMPLATES: { rarity: Rarity; path: string }[] = RARITIES.map((rarity) => ({
  rarity,
  path: `packs/templates/${rarity}.svg`,
}));

interface PackForm {
  slug: string;
  name: string;
  description: string;
  price: number;
  stars_price: number | "";
  bonus_coins: number | "";
  badge_id: number | "";
  card_count: number;
  /** Per player per day; "" = no limit. */
  daily_limit_per_user: number | "";
  coach_drop_chance: number;
  stadium_drop_chance: number;
  skill_token_drop_chance: number;
  muse_drop_chance: number;
  resident_drop_chance: number;
  /** «Скаутский пак», %: 0 = a regular pack. */
  focus_chance: number;
  /** "path" = the «Академия» pack: diamond slots drop only path cards. */
  player_pool: "default" | "path" | `collection:${number}`;
  guaranteed_min_rarity: Rarity | "";
  /** Counts for the legendary pity (GameConfig.pity_packs). */
  pity_enabled: boolean;
  is_active: boolean;
  image_path: string | null;
  probabilities: Record<Rarity, number>;
}

function packToForm(p?: Pack): PackForm {
  const probabilities: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0, diamond: 0 };
  p?.rarity_probabilities.forEach((rp) => { probabilities[rp.rarity] = rp.probability; });
  return {
    slug: p?.slug ?? "",
    name: p?.name ?? "",
    description: p?.description ?? "",
    price: p?.price ?? 100,
    stars_price: p?.stars_price ?? "",
    bonus_coins: p?.bonus_coins ?? "",
    badge_id: p?.badge_id ?? "",
    card_count: p?.card_count ?? 3,
    daily_limit_per_user: p?.daily_limit_per_user ?? "",
    coach_drop_chance: (p?.coach_drop_chance ?? 0) * 100,
    stadium_drop_chance: (p?.stadium_drop_chance ?? 0) * 100,
    skill_token_drop_chance: (p?.skill_token_drop_chance ?? 0) * 100,
    muse_drop_chance: (p?.muse_drop_chance ?? 0) * 100,
    resident_drop_chance: (p?.resident_drop_chance ?? 0) * 100,
    focus_chance: (p?.focus_chance ?? 0) * 100,
    player_pool: (p?.player_pool as PackForm["player_pool"]) ?? "default",
    guaranteed_min_rarity: p?.guaranteed_min_rarity ?? "",
    pity_enabled: p?.pity_enabled ?? true,
    is_active: p?.is_active ?? true,
    image_path: p?.image_path ?? null,
    probabilities,
  };
}

export default function AdminPacksPage() {
  const queryClient = useQueryClient();
  const { data: packs, isLoading } = useQuery({ queryKey: ["admin-packs"], queryFn: fetchAdminPacks });
  const { data: badges } = useQuery({ queryKey: ["admin-badges"], queryFn: fetchAdminBadges });
  const [editing, setEditing] = useState<Pack | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<PackForm>(packToForm());
  const [preview, setPreview] = useState<{ pack: Pack; result: PackPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-packs"] });
    queryClient.invalidateQueries({ queryKey: ["admin-pack-ev"] });
  };
  const toggleMutation = useMutation({ mutationFn: togglePackActive, onSuccess: invalidate });
  const deleteMutation = useMutation({
    mutationFn: deletePack,
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : "Не удалось удалить пак"),
  });

  const confirmDelete = async (p: Pack) => {
    if (await showConfirm(`Удалить пак «${p.name}» навсегда? Это действие необратимо.`)) {
      deleteMutation.mutate(p.id);
    }
  };

  const buildPayload = () => ({
    name: form.name,
    description: form.description,
    price: form.price,
    stars_price: form.stars_price === "" ? null : form.stars_price,
    bonus_coins: form.bonus_coins === "" ? null : form.bonus_coins,
    badge_id: form.badge_id === "" ? null : form.badge_id,
    card_count: form.card_count,
    daily_limit_per_user: form.daily_limit_per_user === "" ? null : form.daily_limit_per_user,
    coach_drop_chance: form.coach_drop_chance / 100,
    stadium_drop_chance: form.stadium_drop_chance / 100,
    skill_token_drop_chance: form.skill_token_drop_chance / 100,
    muse_drop_chance: form.muse_drop_chance / 100,
    resident_drop_chance: form.resident_drop_chance / 100,
    focus_chance: form.focus_chance / 100,
    player_pool: form.player_pool,
    guaranteed_min_rarity: form.guaranteed_min_rarity || null,
    pity_enabled: form.pity_enabled,
    is_active: form.is_active,
    image_path: form.image_path,
    rarity_probabilities: RARITIES.filter((r) => form.probabilities[r] > 0).map((r) => ({ rarity: r, probability: form.probabilities[r] })),
  });

  const createMutation = useMutation({
    mutationFn: () => createPack({ ...buildPayload(), slug: form.slug }),
    onSuccess: () => { invalidate(); setCreating(false); setError(null); },
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : "Не удалось создать пак"),
  });
  const updateMutation = useMutation({
    mutationFn: () => updatePack(editing!.id, buildPayload()),
    onSuccess: () => { invalidate(); setEditing(null); setError(null); },
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : "Не удалось сохранить изменения"),
  });
  const uploadImageMutation = useMutation({
    mutationFn: (file: File) => uploadPackImage(editing!.id, file),
    onSuccess: (p) => { invalidate(); setForm((f) => ({ ...f, image_path: p.image_path })); },
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : "Не удалось загрузить изображение"),
  });

  const openEdit = (p: Pack) => { setEditing(p); setForm(packToForm(p)); setError(null); };

  const probabilitySum = RARITIES.reduce((sum, r) => sum + (form.probabilities[r] || 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">Паки</h1>
        <button onClick={() => { setCreating(true); setForm(packToForm()); }} className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-bg-base">
          + Новый пак
        </button>
      </div>

      {isLoading && <p className="text-sm text-slate-400">Загрузка...</p>}
      {error && !creating && !editing && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {packs?.map((p) => (
          <div key={p.id} className="flex gap-3 rounded-2xl border border-white/5 bg-bg-surface p-3">
            <img decoding="async" loading="lazy" src={staticUrl(p.image_path ?? undefined)} className="h-24 w-20 rounded-xl object-cover" />
            <div className="flex-1">
              <p className="font-display text-sm font-bold">{p.name}</p>
              <p className="text-xs text-slate-400">
                {p.stars_price != null ? `⭐${p.stars_price} (только звёзды)` : `🪙${p.price}`} · {p.card_count} карт
              </p>
              {(p.bonus_coins || p.badge) && (
                <p className="text-xs text-amber-400">
                  {p.bonus_coins ? `+${p.bonus_coins} монет` : ""}
                  {p.bonus_coins && p.badge ? " · " : ""}
                  {p.badge ? `${p.badge.icon} ${p.badge.name}` : ""}
                </p>
              )}
              <p className="text-xs text-slate-500">{p.is_active ? "Активен" : "Отключён"}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                <button onClick={() => openEdit(p)} className="rounded-lg bg-white/5 px-2 py-1 text-caption">Изменить</button>
                <button onClick={() => toggleMutation.mutate(p.id)} className="rounded-lg bg-white/5 px-2 py-1 text-caption">
                  {p.is_active ? "Отключить" : "Включить"}
                </button>
                <button
                  onClick={async () => setPreview({ pack: p, result: await previewPack(p.id) })}
                  className="rounded-lg bg-white/5 px-2 py-1 text-caption"
                >
                  Предпросмотр
                </button>
                <button
                  onClick={() => confirmDelete(p)}
                  className="rounded-lg bg-red-500/10 px-2 py-1 text-caption text-red-400"
                >
                  Удалить
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => { setCreating(false); setEditing(null); }}>
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-bg-base p-5" onClick={(e) => e.stopPropagation()}>
            <p className="mb-4 font-display text-lg font-bold">{editing ? "Редактировать пак" : "Новый пак"}</p>
            {error && <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}
            <div className="flex flex-col gap-2 text-sm">
              {!editing && <Field label="Slug (латиницей)" value={form.slug} onChange={(v) => setForm({ ...form, slug: v })} />}
              <Field label="Название" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
              <Field label="Описание" value={form.description} onChange={(v) => setForm({ ...form, description: v })} />
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Цена, монеты" value={form.price} min={0} onChange={(v) => setForm({ ...form, price: v })} />
                <NumField label="Карт в паке" value={form.card_count} min={1} max={12} onChange={(v) => setForm({ ...form, card_count: v })} />
                <NumField
                  label="Лимит в день на игрока (0 — нет)"
                  value={form.daily_limit_per_user === "" ? 0 : form.daily_limit_per_user}
                  min={0}
                  max={100}
                  onChange={(v) => setForm({ ...form, daily_limit_per_user: v > 0 ? v : "" })}
                />
              </div>
              <NumField label="Шанс тренера вместо игрока (%) — 0 = только игроки" value={form.coach_drop_chance} min={0} max={100} onChange={(v) => setForm({ ...form, coach_drop_chance: v })} />
              <NumField label="Шанс стадиона вместо игрока (%) — 0 = только игроки" value={form.stadium_drop_chance} min={0} max={100} onChange={(v) => setForm({ ...form, stadium_drop_chance: v })} />
              <NumField label="Шанс жетона навыка вместо игрока (%) — 100 = пак навыков; что выпадает — в «Навыки карточек»" value={form.skill_token_drop_chance} min={0} max={100} onChange={(v) => setForm({ ...form, skill_token_drop_chance: v })} />
              <NumField label="Шанс музы вместо игрока (%) — пак «Музы»: 10; кто выпадает — в «Музы»" value={form.muse_drop_chance} min={0} max={100} onChange={(v) => setForm({ ...form, muse_drop_chance: v })} />
              <NumField label="Шанс жителя города вместо игрока (%) — паки «Жители»: 100; кто выпадает — в «Жители города»" value={form.resident_drop_chance} min={0} max={100} onChange={(v) => setForm({ ...form, resident_drop_chance: v })} />
              <NumField label="«Скаутский пак»: шанс карты из выбранной игроком коллекции (%) — редкость не меняется; 0 = обычный пак" value={form.focus_chance} min={0} max={100} onChange={(v) => setForm({ ...form, focus_chance: v })} />
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Пул игроков</span>
                <select
                  value={form.player_pool}
                  onChange={(e) => setForm({ ...form, player_pool: e.target.value as PackForm["player_pool"] })}
                  className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
                >
                  <option value="default">Обычный — карты «Академии» не выпадают</option>
                  <option value="path">«Академия» — бриллиантовый слот = карта пути</option>
                  {form.player_pool.startsWith("collection:") && (
                    <option value={form.player_pool}>Только коллекция #{form.player_pool.slice(11)} (тематический пак)</option>
                  )}
                </select>
              </label>
              {form.coach_drop_chance + form.stadium_drop_chance + form.skill_token_drop_chance + form.muse_drop_chance + form.resident_drop_chance > 100 && (
                <p className="text-xs text-amber-300">Сумма шансов тренера, стадиона, жетона, музы и жителя больше 100% — один бросок на слот, последние получат только остаток.</p>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Цена в звёздах ⭐ (если указано — пак покупается ТОЛЬКО за звёзды, цена в монетах игнорируется)</span>
                <input
                  type="number"
                  min={1}
                  value={form.stars_price}
                  onChange={(e) => setForm({ ...form, stars_price: e.target.value === "" ? "" : Number(e.target.value) })}
                  placeholder="Нет — обычная покупка за монеты"
                  className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Бонусные монеты (доп. награда сверх карточек)</span>
                <input
                  type="number"
                  min={1}
                  value={form.bonus_coins}
                  onChange={(e) => setForm({ ...form, bonus_coins: e.target.value === "" ? "" : Number(e.target.value) })}
                  placeholder="Нет"
                  className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Значок в награду (выдаётся и надевается автоматически)</span>
                <select
                  value={form.badge_id}
                  onChange={(e) => setForm({ ...form, badge_id: e.target.value ? Number(e.target.value) : "" })}
                  className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
                >
                  <option value="">Нет</option>
                  {badges?.map((b) => (
                    <option key={b.id} value={b.id}>{b.icon} {b.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Гарантированная минимальная редкость</span>
                <select
                  value={form.guaranteed_min_rarity}
                  onChange={(e) => setForm({ ...form, guaranteed_min_rarity: e.target.value as Rarity | "" })}
                  className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
                >
                  <option value="">Нет</option>
                  {RARITIES.map((r) => <option key={r} value={r}>{RARITY_LABELS[r]}</option>)}
                </select>
              </label>

              <p className="mt-2 text-xs font-semibold text-slate-400">Шансы редкостей, % (сумма: {(probabilitySum * 100).toFixed(2)}%)</p>
              {RARITIES.map((r) => (
                <div key={r} className="flex items-center gap-2">
                  <span className="w-24 text-xs">{RARITY_LABELS[r]}</span>
                  <NumberInput
                    step={0.01}
                    min={0}
                    max={100}
                    value={form.probabilities[r] * 100}
                    onChange={(v) => setForm({ ...form, probabilities: { ...form.probabilities, [r]: v / 100 } })}
                    className="flex-1 rounded-lg bg-bg-surface px-3 py-1.5 outline-none"
                  />
                  <span className="text-xs text-slate-500">%</span>
                </div>
              ))}
              <p className="text-caption text-slate-500">Можно указывать доли процента, например 0.05%</p>
              {editing && <PackValueHint packId={editing.id} />}
              {Math.abs(probabilitySum - 1) > 0.02 && (
                <p className="text-xs text-amber-400">Сумма шансов должна быть ≈ 100%, иначе сохранить нельзя</p>
              )}
              <label className="mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.pity_enabled} onChange={(e) => setForm({ ...form, pity_enabled: e.target.checked })} />
                Гарантия легендарки после серии неудач (паки за монеты)
              </label>
              <label className="mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                Активен
              </label>

              <div className="mt-2 flex flex-col gap-2">
                <span className="text-xs font-semibold text-slate-400">Обложка пака</span>
                <div className="flex items-center gap-3">
                  <img decoding="async" loading="lazy"
                    src={staticUrl(form.image_path ?? undefined)}
                    className="h-20 w-16 rounded-lg border border-white/10 object-cover"
                  />
                  {editing && (
                    <div className="flex flex-col gap-1">
                      <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs">
                        Загрузить своё изображение
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && uploadImageMutation.mutate(e.target.files[0])}
                      />
                    </div>
                  )}
                </div>
                <span className="text-caption text-slate-500">Или выбери готовый шаблон:</span>
                <div className="flex gap-2">
                  {COVER_TEMPLATES.map((t) => (
                    <button
                      type="button"
                      key={t.rarity}
                      onClick={() => setForm({ ...form, image_path: t.path })}
                      className={`overflow-hidden rounded-lg border-2 ${form.image_path === t.path ? "border-accent" : "border-transparent"}`}
                      title={RARITY_LABELS[t.rarity]}
                    >
                      <img decoding="async" loading="lazy" src={staticUrl(t.path)} className="h-16 w-12 object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <button onClick={() => { setCreating(false); setEditing(null); setError(null); }} className="flex-1 rounded-xl bg-white/5 py-2.5 text-sm">Отмена</button>
              <button
                onClick={() => (editing ? updateMutation.mutate() : createMutation.mutate())}
                disabled={Math.abs(probabilitySum - 1) > 0.02}
                className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-bold text-bg-base disabled:opacity-40"
              >
                Сохранить
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setPreview(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-bg-base p-5" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 font-display text-lg font-bold">Предпросмотр: {preview.pack.name}</p>
            <p className="mb-2 text-xs text-slate-400">{preview.result.simulations} симуляций открытий</p>
            <div className="flex flex-col gap-1">
              {preview.result.rarity_distribution.map((d) => (
                <div key={d.rarity} className="flex items-center justify-between text-sm">
                  <span>{RARITY_LABELS[d.rarity]}</span>
                  <span className="font-bold">{d.percentage}%</span>
                </div>
              ))}
            </div>
            <button onClick={() => setPreview(null)} className="mt-4 w-full rounded-xl bg-white/5 py-2.5 text-sm">Закрыть</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-slate-400">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg bg-bg-surface px-3 py-2 outline-none" />
    </label>
  );
}

function NumField({ label, value, onChange, min, max }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-slate-400">{label}</span>
      <NumberInput value={value} onChange={onChange} min={min} max={max} />
    </label>
  );
}

/** Expected quick-sell value of the SAVED pack vs. its price — re-check after
 * saving new odds. Below 1.0 means a pack is worth less than it costs if
 * every card is quick-sold (normal for a coin sink). */
function PackValueHint({ packId }: { packId: number }) {
  const { data } = useQuery({ queryKey: ["admin-pack-ev", packId], queryFn: () => fetchPackExpectedValue(packId) });
  if (!data) return null;
  return (
    <div className="rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">
      <p>
        Средняя ценность пака (быстрая продажа): <b>{data.expected_quick_sell_value}</b> монет при цене {data.price}
        {data.value_to_price != null && <> — <b>{Math.round(data.value_to_price * 100)}%</b> цены</>}
      </p>
      <p className="mt-0.5 text-caption text-slate-500">
        По сохранённым шансам; бонусы (тренер, стадион, жетон) и гарантия редкости не учтены.
      </p>
    </div>
  );
}
