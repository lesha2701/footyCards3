import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import {
  deleteAdminMascotRow, fetchAdminMascots, fetchGameConfig, grantAdminMascot, saveAdminMascotRow, updateGameConfig,
  uploadAdminMascotImage, type AdminMascotKind,
} from "@/admin/api";
import { useAdminToastStore } from "@/admin/adminToastStore";
import type {
  AdminMascotBackground, AdminMascotCatalog, AdminMascotFood, AdminMascotOutfit, AdminMascotSpecies, GameConfig,
} from "@/admin/types";
import type { MascotWorn } from "@/api/mascots";
import MascotArt, { MascotPicture, SceneBackdrop } from "@/components/mascots/MascotArt";
import { ApiRequestError } from "@/lib/api";
import { RARITY_LABELS } from "@/lib/rarity";
import type { Rarity } from "@/types";

const input = "w-full rounded-lg bg-bg-base px-2 py-1.5 text-sm outline-none";
const errText = (err: unknown, fallback: string) => (err instanceof ApiRequestError ? err.message : fallback);
const toast = (text: string) => useAdminToastStore.getState().push(text, "success");
const NEW_SPECIES: AdminMascotSpecies = {
  name: "", description: "", emoji: "🐾", rarity: "rare", is_starter: false, coins_price: 8000, stars_price: 0,
  bonus_pct: 10, max_supply: null, is_active: true, sort_order: 0,
};
const NEW_FOOD: AdminMascotFood = {
  name: "", description: "", emoji: "🍖", xp: 50, coins_price: 500, stars_price: 0, is_active: true, sort_order: 0,
};
const NEW_OUTFIT: AdminMascotOutfit = {
  name: "", description: "", emoji: "🎩", slot: "head", rarity: "common", coins_price: 1500, stars_price: 0,
  max_supply: null, is_active: true, sort_order: 0,
};

const NEW_BACKGROUND: AdminMascotBackground = {
  name: "", description: "", emoji: "🏟️", gradient: "#1f3b2d,#0b1410", rarity: "common", coins_price: 3000,
  stars_price: 0, max_supply: null, is_active: true, sort_order: 0,
};

type Tab = "species" | "foods" | "outfits" | "backgrounds" | "settings";
type Editing =
  | { kind: "species"; row: AdminMascotSpecies }
  | { kind: "foods"; row: AdminMascotFood }
  | { kind: "outfits"; row: AdminMascotOutfit }
  | { kind: "backgrounds"; row: AdminMascotBackground };

/** A small picture (transparent) or the emoji, in a fixed square. */
function Thumb({ item, size = 44 }: { item: { emoji: string; image_path?: string | null; name: string }; size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }}>
      <MascotPicture emoji={item.emoji} image_path={item.image_path ?? null} name={item.name} />
    </span>
  );
}

const prices = (coins: number, stars: number) =>
  [coins > 0 && `${coins.toLocaleString("ru-RU")} 🪙`, stars > 0 && `${stars} ⭐`].filter(Boolean).join(" · ") || "бесплатно";

/** «Талисманы»: species (rarity, price, free starter, limited edition,
 * bonus to the care coins, where outfits sit on the picture), food (XP,
 * prices), outfits (slot, prices, edition), backgrounds (the scene behind
 * the mascot; no price = free for everyone), transparent pictures, handing
 * a species to a player and the growth numbers on GameConfig. */
export default function AdminMascotsPage() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-mascots"], queryFn: fetchAdminMascots });
  const [tab, setTab] = useState<Tab>("species");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-mascots"] });

  const save = useMutation({
    mutationFn: (e: Editing) => saveAdminMascotRow(e.kind, e.row),
    onSuccess: (saved, e) => { setEditing({ kind: e.kind, row: saved } as Editing); setError(null); refresh(); toast("Сохранено"); },
    onError: (err) => setError(errText(err, "Не удалось сохранить")),
  });
  const upload = useMutation({
    mutationFn: ({ kind, id, file }: { kind: AdminMascotKind; id: number; file: File }) => uploadAdminMascotImage(kind, id, file),
    onSuccess: (saved, vars) => { setEditing({ kind: vars.kind, row: saved } as Editing); refresh(); toast("Картинка загружена"); },
    onError: (err) => setError(errText(err, "Не удалось загрузить картинку")),
  });
  const remove = useMutation({
    mutationFn: ({ kind, id }: { kind: AdminMascotKind; id: number }) => deleteAdminMascotRow(kind, id),
    onSuccess: () => { setEditing(null); setError(null); refresh(); toast("Удалено"); },
    onError: (err) => setError(errText(err, "Не удалось удалить")),
  });

  if (!data) return <p className="text-sm text-slate-400">Загрузка...</p>;
  const rarityOptions = data.rarities.map((r) => <option key={r} value={r}>{RARITY_LABELS[r as Rarity] ?? r}</option>);
  const supply = (value: number | null, set: (v: number | null) => void) => (
    <Field label="Тираж (пусто — без лимита)">
      <input type="number" min={1} value={value ?? ""} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)} className={input} />
    </Field>
  );
  const priceFields = (row: { coins_price: number; stars_price: number }, set: (p: { coins_price?: number; stars_price?: number }) => void) => (
    <>
      <Field label="Цена, монеты (0 — нет)"><input type="number" min={0} value={row.coins_price} onChange={(e) => set({ coins_price: Number(e.target.value) })} className={input} /></Field>
      <Field label="Цена, звёзды ⭐ (0 — нет)"><input type="number" min={0} value={row.stars_price} onChange={(e) => set({ stars_price: Number(e.target.value) })} className={input} /></Field>
    </>
  );
  const common = <T extends { name: string; emoji: string; description: string; sort_order: number; is_active: boolean }>(row: T, set: (p: Partial<T>) => void) => (
    <>
      <Field label="Название"><input value={row.name} onChange={(e) => set({ name: e.target.value } as Partial<T>)} className={input} /></Field>
      <Field label="Эмодзи (пока нет картинки)"><input value={row.emoji} onChange={(e) => set({ emoji: e.target.value } as Partial<T>)} className={input} /></Field>
      <Field label="Описание" wide><input value={row.description} onChange={(e) => set({ description: e.target.value } as Partial<T>)} className={input} /></Field>
      <Field label="Порядок"><input type="number" value={row.sort_order} onChange={(e) => set({ sort_order: Number(e.target.value) } as Partial<T>)} className={input} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.is_active} onChange={(e) => set({ is_active: e.target.checked } as Partial<T>)} /> В продаже</label>
    </>
  );

  const editor = editing && (() => {
    const id = editing.row.id;
    const photo = id ? (file: File) => upload.mutate({ kind: editing.kind, id, file }) : undefined;
    const props = {
      onSave: () => save.mutate(editing), onClose: () => setEditing(null), saving: save.isPending, photo,
      onDelete: id ? () => { if (window.confirm("Удалить? Если это уже есть у игроков — сервер откажет, выключи вместо удаления.")) remove.mutate({ kind: editing.kind, id }); } : undefined,
    };
    if (editing.kind === "backgrounds") {
      const b = editing.row;
      const set = (patch: Partial<AdminMascotBackground>) => setEditing({ kind: "backgrounds", row: { ...b, ...patch } });
      const [from = "#1f3b2d", to = "#0b1410"] = b.gradient.split(",");
      return (
        <Editor title={id ? "Фон" : "Новый фон"} {...props}
          preview={(
            <span className="relative block h-24 w-24 overflow-hidden rounded-2xl">
              <SceneBackdrop scene={{ id: id ?? 0, name: b.name, emoji: b.emoji, image_path: b.image_path ?? null, gradient: `${from},${to}` }} />
            </span>
          )}>
          {common(b, set)}
          <Field label="Градиент: верх"><input type="color" value={from} onChange={(e) => set({ gradient: `${e.target.value},${to}` })} className={`${input} h-9`} /></Field>
          <Field label="Градиент: низ"><input type="color" value={to} onChange={(e) => set({ gradient: `${from},${e.target.value}` })} className={`${input} h-9`} /></Field>
          <Field label="Редкость"><select value={b.rarity} onChange={(e) => set({ rarity: e.target.value })} className={input}>{rarityOptions}</select></Field>
          {priceFields(b, set)}
          {supply(b.max_supply, (v) => set({ max_supply: v }))}
          <p className="col-span-2 text-xs text-slate-400">
            Без цены (0 и 0) — бесплатный, есть у всех; первый бесплатный по порядку — фон по умолчанию. Картинка — квадратная сцена,
            сохраняется до 768 px.
          </p>
        </Editor>
      );
    }
    if (editing.kind === "foods") {
      const f = editing.row;
      const set = (patch: Partial<AdminMascotFood>) => setEditing({ kind: "foods", row: { ...f, ...patch } });
      return (
        <Editor title={id ? "Угощение" : "Новое угощение"} {...props}
          preview={<Thumb item={f} size={72} />}>
          {common(f, set)}
          <Field label="Опыт талисману"><input type="number" min={1} value={f.xp} onChange={(e) => set({ xp: Number(e.target.value) })} className={input} /></Field>
          {priceFields(f, set)}
        </Editor>
      );
    }
    if (editing.kind === "outfits") {
      const o = editing.row;
      const set = (patch: Partial<AdminMascotOutfit>) => setEditing({ kind: "outfits", row: { ...o, ...patch } });
      return (
        <Editor title={id ? "Наряд" : "Новый наряд"} {...props}
          preview={<Thumb item={o} size={72} />}>
          {common(o, set)}
          <Field label="Место"><select value={o.slot} onChange={(e) => set({ slot: e.target.value })} className={input}>
            {data.slots.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</select></Field>
          <Field label="Редкость"><select value={o.rarity} onChange={(e) => set({ rarity: e.target.value })} className={input}>{rarityOptions}</select></Field>
          {priceFields(o, set)}
          {supply(o.max_supply, (v) => set({ max_supply: v }))}
        </Editor>
      );
    }
    const s = editing.row;
    const set = (patch: Partial<AdminMascotSpecies>) => setEditing({ kind: "species", row: { ...s, ...patch } });
    return (
      <Editor title={id ? "Вид талисмана" : "Новый вид"} {...props}
        preview={<MascotArt mascot={{ name: s.name, emoji: s.emoji, image_path: s.image_path ?? null, rarity: s.rarity as Rarity }} size={88} animate={false} />}
        footer={id ? (
          <>
            <AnchorsBlock species={s} catalog={data} onChange={(anchors) => set({ anchors })} />
            <GrantBlock speciesId={id} />
          </>
        ) : null}>
        {common(s, set)}
        <Field label="Редкость"><select value={s.rarity} onChange={(e) => set({ rarity: e.target.value })} className={input}>{rarityOptions}</select></Field>
        {priceFields(s, set)}
        <Field label="+% к монетам за заботу"><input type="number" min={0} max={200} value={s.bonus_pct} onChange={(e) => set({ bonus_pct: Number(e.target.value) })} className={input} /></Field>
        {supply(s.max_supply, (v) => set({ max_supply: v }))}
        <label className="flex items-center gap-2 text-sm col-span-2"><input type="checkbox" checked={s.is_starter} onChange={(e) => set({ is_starter: e.target.checked })} /> Стартовый: бесплатный первый выбор</label>
        {s.sold_count != null && <p className="col-span-2 text-xs text-slate-400">Продано: {s.sold_count}{s.max_supply ? ` из ${s.max_supply}` : ""} · у игроков: {s.owners ?? 0}</p>}
      </Editor>
    );
  })();

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-xl font-bold">Талисманы</h1>
        <p className="text-xs text-slate-400">
          Питомец на профиле игрока. Растёт от входов и игр (только активный), раз в день «Позаботиться» даёт опыт и монеты
          по уровню. Еда ускоряет рост, наряды и фоны — только внешний вид. Тираж — нумерованная лимитка. Картинки — PNG/WebP
          с прозрачным фоном (кроме фонов): наряды накладываются слоями поверх питомца.
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        {([
          ["species", `Виды (${data.species.length})`], ["foods", `Еда (${data.foods.length})`],
          ["outfits", `Наряды (${data.outfits.length})`], ["backgrounds", `Фоны (${data.backgrounds.length})`], ["settings", "Настройки"],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => { setTab(id); setEditing(null); }}
            className={`rounded-lg px-3 py-1.5 text-sm ${tab === id ? "bg-accent text-bg-base" : "bg-white/5 text-slate-300"}`}>
            {label}
          </button>
        ))}
      </div>
      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}

      {tab === "settings" ? (
        <SettingsBlock />
      ) : editor ? (
        editor
      ) : tab === "species" ? (
        <ListSection title="Виды" onAdd={() => setEditing({ kind: "species", row: { ...NEW_SPECIES } })} addLabel="+ Вид">
          {data.species.map((s) => (
            <Row key={s.id} onClick={() => setEditing({ kind: "species", row: s })}
              art={<MascotArt mascot={{ name: s.name, emoji: s.emoji, image_path: s.image_path ?? null, rarity: s.rarity as Rarity }} size={44} animate={false} locked={!s.is_active} />}
              title={<>{s.name} {s.is_starter && <span className="text-xs text-accent-lime">старт</span>} {s.max_supply && <span className="text-xs text-amber-300">тираж {s.sold_count ?? 0}/{s.max_supply}</span>} {!s.image_path && <span className="text-xs text-slate-500">нет картинки</span>}</>}
              subtitle={`${RARITY_LABELS[s.rarity as Rarity] ?? s.rarity} · ${s.is_starter && !s.coins_price && !s.stars_price ? "бесплатно" : prices(s.coins_price, s.stars_price)}${s.bonus_pct ? ` · +${s.bonus_pct}%` : ""}`}
              right={`у ${s.owners ?? 0}`} />
          ))}
        </ListSection>
      ) : tab === "foods" ? (
        <ListSection title="Еда" onAdd={() => setEditing({ kind: "foods", row: { ...NEW_FOOD } })} addLabel="+ Угощение">
          {data.foods.map((f) => (
            <Row key={f.id} onClick={() => setEditing({ kind: "foods", row: f })}
              art={<Thumb item={f} />}
              title={<>{f.name} {!f.is_active && <span className="text-xs text-slate-500">(скрыто)</span>}</>}
              subtitle={`+${f.xp} опыта · ${prices(f.coins_price, f.stars_price)}`} />
          ))}
        </ListSection>
      ) : tab === "outfits" ? (
        <ListSection title="Наряды" onAdd={() => setEditing({ kind: "outfits", row: { ...NEW_OUTFIT } })} addLabel="+ Наряд">
          {data.outfits.map((o) => (
            <Row key={o.id} onClick={() => setEditing({ kind: "outfits", row: o })}
              art={<Thumb item={o} />}
              title={<>{o.name} {o.max_supply && <span className="text-xs text-amber-300">тираж {o.sold_count ?? 0}/{o.max_supply}</span>} {!o.is_active && <span className="text-xs text-slate-500">(скрыт)</span>}</>}
              subtitle={`${o.slot_label ?? o.slot} · ${RARITY_LABELS[o.rarity as Rarity] ?? o.rarity} · ${prices(o.coins_price, o.stars_price)}`} />
          ))}
        </ListSection>
      ) : (
        <ListSection title="Фоны" onAdd={() => setEditing({ kind: "backgrounds", row: { ...NEW_BACKGROUND } })} addLabel="+ Фон">
          {data.backgrounds.map((b) => (
            <Row key={b.id} onClick={() => setEditing({ kind: "backgrounds", row: b })}
              art={<span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-lg"><SceneBackdrop scene={{ id: b.id ?? 0, name: b.name, emoji: b.emoji, image_path: b.image_path ?? null, gradient: b.gradient }} /></span>}
              title={<>{b.name} {b.max_supply && <span className="text-xs text-amber-300">тираж {b.sold_count ?? 0}/{b.max_supply}</span>} {!b.is_active && <span className="text-xs text-slate-500">(скрыт)</span>}</>}
              subtitle={`${RARITY_LABELS[b.rarity as Rarity] ?? b.rarity} · ${prices(b.coins_price, b.stars_price)}`} />
          ))}
        </ListSection>
      )}
    </div>
  );
}

function ListSection({ title, onAdd, addLabel, children }: { title: string; onAdd: () => void; addLabel: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/5 bg-bg-surface p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-display text-base font-bold">{title}</p>
        <button onClick={onAdd} className="rounded-lg bg-accent-lime/15 px-3 py-1 text-xs font-semibold text-accent-lime">{addLabel}</button>
      </div>
      {children}
    </section>
  );
}

function Row({ onClick, art, title, subtitle, right }: {
  onClick: () => void; art: ReactNode; title: ReactNode; subtitle: string; right?: ReactNode;
}) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 border-t border-white/5 py-2 text-left">
      {art}
      <span className="min-w-0 flex-1 text-sm">
        <span className="block truncate">{title}</span>
        <span className="block truncate text-xs text-slate-400">{subtitle}</span>
      </span>
      {right && <span className="shrink-0 text-xs text-slate-400">{right}</span>}
    </button>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`flex flex-col gap-0.5 ${wide ? "col-span-2" : ""}`}>
      <span className="text-micro text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Editor({ title, children, onSave, onClose, onDelete, saving, photo, preview, footer }: {
  title: string; children: ReactNode; onSave: () => void; onClose: () => void; onDelete?: () => void; saving: boolean;
  photo?: (file: File) => void; preview: ReactNode; footer?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-bg-surface p-3">
      <p className="font-display text-base font-bold">{title}</p>
      <div className="flex items-start gap-3">
        {preview}
        {photo ? (
          <label className="cursor-pointer rounded-lg bg-white/5 px-3 py-1.5 text-xs">
            Загрузить картинку
            <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && photo(e.target.files[0])} />
          </label>
        ) : (
          <p className="text-xs text-slate-400">Картинку можно загрузить после сохранения</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{children}</div>
      <div className="flex flex-wrap gap-2">
        <button onClick={onSave} disabled={saving} className="rounded-lg bg-accent-lime px-4 py-1.5 text-sm font-semibold text-bg-base disabled:opacity-50">Сохранить</button>
        <button onClick={onClose} className="rounded-lg bg-white/5 px-4 py-1.5 text-sm">Назад</button>
        {onDelete && <button onClick={onDelete} className="ml-auto rounded-lg bg-red-500/10 px-4 py-1.5 text-sm text-red-400">Удалить</button>}
      </div>
      {footer}
    </div>
  );
}

const SLOT_HINTS: Record<string, string> = {
  head: "низ шапки", eyes: "центр очков", neck: "верх шарфа", back: "верх плаща (рисуется за питомцем)", feet: "низ обуви",
};

/** Where each outfit slot sits on this species' picture: x/y/width in %
 * of the square, with a live preview wearing one outfit per slot. */
function AnchorsBlock({ species, catalog, onChange }: {
  species: AdminMascotSpecies; catalog: AdminMascotCatalog;
  onChange: (anchors: Record<string, [number, number, number]>) => void;
}) {
  const anchors = { ...catalog.default_anchors, ...species.anchors };
  const sample: MascotWorn[] = catalog.slots.flatMap((slot) => {
    const o = catalog.outfits.find((x) => x.slot === slot.code && x.image_path) ?? catalog.outfits.find((x) => x.slot === slot.code);
    return o ? [{ slot: slot.code, id: o.id ?? 0, name: o.name, emoji: o.emoji, image_path: o.image_path ?? null }] : [];
  });
  const setPoint = (slot: string, i: number, v: number) => {
    const point = [...anchors[slot]] as [number, number, number];
    point[i] = Math.max(0, Math.min(100, v));
    onChange({ ...anchors, [slot]: point });
  };
  return (
    <div className="flex flex-col gap-2 border-t border-white/5 pt-3 sm:flex-row">
      <span className="self-center rounded-2xl bg-white/5">
        <MascotArt mascot={{ name: species.name, emoji: species.emoji, image_path: species.image_path ?? null, rarity: species.rarity as Rarity, outfit: sample, anchors }}
          size={200} frame="none" animate={false} />
      </span>
      <div className="flex-1">
        <p className="text-sm font-semibold">Где сидят наряды</p>
        <p className="mb-2 text-xs text-slate-400">x, y и w (ширина) — в % от квадратной картинки. Сохрани вид, чтобы применить.</p>
        <div className="flex flex-col gap-1.5">
          {catalog.slots.map((slot) => (
            <div key={slot.code} className="grid grid-cols-[5.5rem_repeat(3,minmax(0,1fr))] items-center gap-1.5 text-xs">
              <span title={SLOT_HINTS[slot.code]}>{slot.label}<span className="block text-micro text-slate-500">{SLOT_HINTS[slot.code]}</span></span>
              {["x", "y", "w"].map((label, i) => (
                <label key={label} className="flex items-center gap-1">
                  <span className="text-slate-500">{label}</span>
                  <input type="number" min={0} max={100} value={anchors[slot.code]?.[i] ?? 0}
                    onChange={(e) => setPoint(slot.code, i, Number(e.target.value))} className={input} />
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function GrantBlock({ speciesId }: { speciesId: number }) {
  const [userId, setUserId] = useState("");
  const grant = useMutation({
    mutationFn: () => grantAdminMascot(speciesId, Number(userId)),
    onSuccess: (res) => toast(`Талисман выдан${res.serial_number ? ` (№${res.serial_number})` : ""}`),
    onError: (err) => useAdminToastStore.getState().push(errText(err, "Не удалось выдать"), "error"),
  });
  return (
    <div className="flex items-end gap-2 border-t border-white/5 pt-3">
      <Field label="Выдать игроку (ID пользователя)">
        <input value={userId} onChange={(e) => setUserId(e.target.value.replace(/\D/g, ""))} className={input} />
      </Field>
      <button onClick={() => grant.mutate()} disabled={!userId || grant.isPending} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm disabled:opacity-40">Выдать</button>
    </div>
  );
}

type NumKey =
  | "mascot_max_level" | "mascot_xp_per_level" | "mascot_login_xp" | "mascot_game_xp" | "mascot_games_daily_cap"
  | "mascot_care_xp" | "mascot_care_coins_base" | "mascot_care_coins_per_level" | "mascot_care_coins_max"
  | "mascot_coin_feeds_per_day" | "mascot_sad_after_days" | "mascot_quest_xp_multiplier" | "mascot_quest_coins";
const NUMBERS: [NumKey, string][] = [
  ["mascot_max_level", "Максимальный уровень"],
  ["mascot_xp_per_level", "Опыт на уровень (× номер уровня)"],
  ["mascot_login_xp", "Опыт за день входа"],
  ["mascot_game_xp", "Опыт за игру"],
  ["mascot_games_daily_cap", "Игр в день с опытом"],
  ["mascot_care_xp", "Опыт за заботу"],
  ["mascot_care_coins_base", "Монеты за заботу: база"],
  ["mascot_care_coins_per_level", "Монеты за заботу: + за уровень"],
  ["mascot_care_coins_max", "Монеты за заботу: потолок"],
  ["mascot_coin_feeds_per_day", "Кормлений за монеты в день"],
  ["mascot_sad_after_days", "Грустит после N дней без заботы"],
  ["mascot_quest_xp_multiplier", "Задание дня: опыт = забота × N"],
  ["mascot_quest_coins", "Задание дня: монеты"],
];

function SettingsBlock() {
  const queryClient = useQueryClient();
  const { data: config } = useQuery({ queryKey: ["admin-game-config"], queryFn: fetchGameConfig });
  const [draft, setDraft] = useState<Partial<GameConfig>>({});
  const save = useMutation({
    mutationFn: () => updateGameConfig(draft),
    onSuccess: (saved) => { queryClient.setQueryData(["admin-game-config"], saved); setDraft({}); toast("Настройки сохранены"); },
    onError: (err) => useAdminToastStore.getState().push(errText(err, "Не удалось сохранить"), "error"),
  });
  if (!config) return null;
  const value = <K extends keyof GameConfig>(k: K) => (k in draft ? draft[k] : config[k]) as GameConfig[K];
  const level = 10;
  const sample = Math.min(value("mascot_care_coins_max"), value("mascot_care_coins_base") + value("mascot_care_coins_per_level") * level);
  return (
    <section className="rounded-2xl border border-white/5 bg-bg-surface p-3">
      <p className="font-display text-base font-bold">Талисманы: настройки</p>
      <p className="mb-2 text-xs text-slate-400">
        Выключено — раздел и блок в профиле скрыты, покупки закрыты. Монеты за заботу = база + уровень × N, затем +% вида,
        не больше потолка. Пример: обычный талисман {level} уровня — {sample} монет в день.
      </p>
      <label className="mb-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value("mascots_enabled")} onChange={(e) => setDraft({ ...draft, mascots_enabled: e.target.checked })} />
        Включить талисманов
      </label>
      <label className="mb-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value("mascot_quest_enabled")} onChange={(e) => setDraft({ ...draft, mascot_quest_enabled: e.target.checked })} />
        Задание дня от талисмана (сыграй в давно забытый режим, выиграй матч, открой пак, сделай обмен) — сейчас
        {" "}{value("mascot_care_xp") * value("mascot_quest_xp_multiplier")} опыта и {value("mascot_quest_coins")} монет
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {NUMBERS.map(([k, label]) => (
          <Field key={k} label={label}>
            <input type="number" min={0} value={value(k)} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} className={input} />
          </Field>
        ))}
      </div>
      <button onClick={() => save.mutate()} disabled={!Object.keys(draft).length || save.isPending}
        className="mt-3 rounded-lg bg-accent-lime px-4 py-1.5 text-sm font-semibold text-bg-base disabled:opacity-40">
        Сохранить настройки
      </button>
    </section>
  );
}
