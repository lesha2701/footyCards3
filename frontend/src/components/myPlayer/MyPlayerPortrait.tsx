import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchMyPlayerPortrait, saveMyPlayerPortraitDraft } from "@/api/myPlayer";
import { staticUrl } from "@/lib/api";
import { formatGameError } from "@/lib/errors";
import { payMyPlayerWithStars } from "@/lib/myPlayerStars";
import { hapticNotify } from "@/lib/telegram";

const WISHES_MAX = 500;
const PHOTO_MAX = 5 * 1024 * 1024;

/** «Портрет на заказ»: the player describes his wishes and may attach his
 * own photo, pays with Stars, and the portrait drawn by the team replaces
 * the avatar on his card. */
export default function MyPlayerPortrait() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["my-player", "portrait"], queryFn: fetchMyPlayerPortrait });
  const [wishes, setWishes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!data) return null;

  const drawing = data.order?.status === "paid";
  const order = async () => {
    setError(null);
    if (!wishes.trim() && !photo) return setError("Опиши пожелания или приложи фото");
    if (photo && !own) return setError("Подтверди, что на фото ты сам");
    setBusy(true);
    try {
      const draft = await saveMyPlayerPortraitDraft(wishes.trim(), photo);
      if ((await payMyPlayerWithStars({ purchase: "portrait", orderId: draft.order_id })) === "paid") {
        hapticNotify("success");
        setWishes(""); setPhoto(null); setOwn(false);
        await queryClient.invalidateQueries({ queryKey: ["my-player"] });
      }
    } catch (err) {
      setError(formatGameError(err, "Не получилось"));
    } finally {
      setBusy(false);
    }
  };
  const pickPhoto = (file: File | undefined) => {
    setError(null);
    if (file && file.size > PHOTO_MAX) return setError("Фото должно быть не больше 5 МБ");
    setPhoto(file ?? null);
  };

  return (
    <section className="rounded-2xl bg-gradient-to-br from-fuchsia-500/20 via-amber-400/10 to-bg-surface p-4 ring-1 ring-amber-400/30" data-testid="portrait-order">
      <p className="font-display text-base font-bold text-ink-chalk">🎨 Портрет на заказ</p>
      <p className="mt-1 text-caption text-ink-mist">
        Нарисуем твоего игрока для карточки по твоим пожеланиям: поза, празднование, погода, настроение.
        Портрет заменит нарисованный аватар на карточке — в профиле, на рынке и в «Зале славы».
      </p>
      {data.portrait_path && !drawing && (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-black/20 p-2">
          <img src={staticUrl(data.portrait_path)} alt="" className="h-16 w-12 rounded-lg object-cover" />
          <p className="text-xs text-ink-mist">Портрет уже на твоей карточке. Можно заказать новый.</p>
        </div>
      )}
      {drawing ? (
        <div className="mt-3 rounded-xl bg-black/20 p-3" data-testid="portrait-drawing">
          <p className="text-sm font-semibold text-amber-300">⏳ Портрет рисуется</p>
          {data.order?.wishes && <p className="mt-1 text-xs text-ink-mist">Пожелания: {data.order.wishes}</p>}
          <p className="mt-1 text-xs text-ink-mist">Когда он будет готов, бот пришлёт сообщение.</p>
        </div>
      ) : data.stars <= 0 ? (
        <p className="mt-3 text-xs text-ink-mist">Сейчас портреты не заказываются.</p>
      ) : data.slots_left <= 0 ? (
        <p className="mt-3 rounded-xl bg-black/20 p-3 text-xs text-ink-mist">Заказы на эту неделю разобраны — загляни в понедельник.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {data.order?.status === "refunded" && (
            <p className="text-xs text-ink-mist">Прошлый заказ отменён, звёзды вернулись на твой счёт.</p>
          )}
          <textarea
            value={wishes} onChange={(e) => setWishes(e.target.value.slice(0, WISHES_MAX))} rows={3}
            placeholder="Например: празднует гол под дождём, ночной стадион, фаеры на трибунах"
            className="w-full resize-none rounded-xl bg-bg-raised px-3 py-2 text-sm text-ink-chalk outline-none placeholder:text-ink-mist-dim"
          />
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-bg-raised px-3 py-2 text-xs text-ink-mist">
            <span className="truncate">{photo ? `📷 ${photo.name}` : "📷 Приложить своё фото (по желанию)"}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="portrait-photo"
              onChange={(e) => pickPhoto(e.target.files?.[0])} />
            {photo && <button type="button" onClick={(e) => { e.preventDefault(); setPhoto(null); setOwn(false); }} className="text-ink-chalk">✕</button>}
          </label>
          {photo && (
            <label className="flex items-start gap-2 text-xs text-ink-mist">
              <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} className="mt-0.5" />
              <span>На фото я сам. Фото увидит только художник, после готовности портрета мы его удалим.</span>
            </label>
          )}
          <button disabled={busy} onClick={() => void order()}
            className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-bg-base disabled:opacity-50">
            Заказать за {data.stars} ⭐
          </button>
          <p className="text-center text-micro text-ink-mist-dim">Осталось заказов на этой неделе: {data.slots_left}</p>
        </div>
      )}
      {error && <p className="mt-2 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
    </section>
  );
}
