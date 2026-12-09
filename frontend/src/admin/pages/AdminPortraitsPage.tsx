import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { fetchPortraitOrders, fetchPortraitPhoto, refundPortrait, uploadPortrait, uploadPortraitDirect, type AdminPortraitOrder } from "@/admin/api";
import { ApiRequestError, staticUrl } from "@/lib/api";
import { showConfirm } from "@/lib/telegram";

const TABS: [AdminPortraitOrder["status"], string][] = [["paid", "В очереди"], ["done", "Готовые"], ["refunded", "Возвраты"]];

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
}

/** «Портреты на заказ»: the paid orders oldest first, each with the
 * player's wishes and photo and a ready prompt; upload the drawn portrait
 * (it goes on the card and the player is told) or return the Stars. */
export default function AdminPortraitsPage() {
  const [status, setStatus] = useState<AdminPortraitOrder["status"]>("paid");
  const { data: orders, isLoading } = useQuery({ queryKey: ["admin-portraits", status], queryFn: () => fetchPortraitOrders(status) });
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">🎨 Портреты на заказ</h1>
        <p className="mt-1 text-sm text-slate-400">
          Скопируй промпт (и фото, если есть) в генератор картинок, загрузи результат — он сразу встанет на карточку игрока,
          а бот напишет ему. Формат — вертикальный 3:4. Фото игрока удаляется после загрузки портрета или возврата.
        </p>
      </div>
      <DirectUpload />
      <div className="flex gap-2">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setStatus(id)}
            className={`rounded-full px-3 py-1.5 text-sm ${status === id ? "bg-sky-500 text-white" : "bg-bg-surface text-slate-300"}`}>
            {label}
          </button>
        ))}
      </div>
      {isLoading && <p className="text-sm text-slate-400">Загрузка…</p>}
      {orders?.length === 0 && <p className="text-sm text-slate-400">Пусто.</p>}
      {orders?.map((order) => <OrderCard key={order.id} order={order} />)}
    </div>
  );
}

/** A portrait agreed with the player in person: no in-game order, straight onto his card. */
function DirectUpload() {
  const queryClient = useQueryClient();
  const [who, setWho] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => uploadPortraitDirect(who.trim(), file as File),
    onSuccess: (res) => {
      setDone(`Готово: портрет на карточке «${res.player_name}» (${res.user_name}), бот ему написал.`);
      setWho(""); setFile(null); setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-portraits"] });
    },
    onError: (err: unknown) => { setDone(null); setError(err instanceof ApiRequestError ? err.message : "Не получилось"); },
  });
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-4" data-testid="portrait-direct">
      <p className="font-semibold">Портрет игроку напрямую</p>
      <p className="text-xs text-slate-400">Без заказа в игре: укажи игрока, выбери картинку — она сразу встанет на его карточку.</p>
      <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username, Telegram ID или id"
        className="rounded-xl bg-bg-base px-3 py-2 text-sm outline-none" />
      <label className="cursor-pointer truncate rounded-xl bg-bg-base px-3 py-2 text-sm text-slate-300">
        {file ? `🖼 ${file.name}` : "🖼 Выбрать картинку (PNG, JPG, WebP, до 5 МБ)"}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-testid="portrait-direct-file"
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      </label>
      <button disabled={!who.trim() || !file || send.isPending} onClick={() => send.mutate()}
        className="rounded-xl bg-sky-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {send.isPending ? "Загружаю…" : "Поставить портрет"}
      </button>
      {done && <p className="text-sm text-emerald-400">{done}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}

function OrderCard({ order }: { order: AdminPortraitOrder }) {
  const queryClient = useQueryClient();
  const [photo, setPhoto] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!order.has_photo) return;
    let url: string | null = null;
    fetchPortraitPhoto(order.id).then((u) => { url = u; setPhoto(u); }).catch(() => setPhoto(null));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [order.id, order.has_photo]);
  const onError = (err: unknown) => setError(err instanceof ApiRequestError ? err.message : "Не получилось");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin-portraits"] });
  const upload = useMutation({ mutationFn: (file: File) => uploadPortrait(order.id, file), onSuccess: refresh, onError });
  const refund = useMutation({ mutationFn: () => refundPortrait(order.id), onSuccess: refresh, onError });
  const copy = async () => {
    await navigator.clipboard.writeText(order.prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-bg-surface p-4 sm:flex-row" data-testid="portrait-order-admin">
      <div className="flex shrink-0 gap-2">
        {order.image_path && <img src={staticUrl(order.image_path)} alt="" className="h-40 w-[120px] rounded-xl object-cover" />}
        {photo && <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="Фото игрока" className="h-40 rounded-xl object-cover" /></a>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-semibold">
          #{order.id} · {order.player_name} №{order.number} ({order.position}) · {order.stars} ⭐
        </p>
        <p className="text-xs text-slate-400">
          {order.user_name}{order.username ? ` (@${order.username})` : ""}, id {order.user_id} · оплачен {when(order.paid_at)}
          {order.closed_at ? ` · закрыт ${when(order.closed_at)}` : ""}
        </p>
        <p className="text-sm"><span className="text-slate-400">Пожелания:</span> {order.wishes || "—"}</p>
        <pre className="whitespace-pre-wrap rounded-xl bg-bg-base p-2 text-xs text-slate-300">{order.prompt}</pre>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void copy()} className="rounded-xl bg-bg-base px-3 py-2 text-sm">{copied ? "Скопировано ✓" : "Копировать промпт"}</button>
          {order.status !== "refunded" && (
            <label className="cursor-pointer rounded-xl bg-sky-500 px-3 py-2 text-sm font-semibold text-white">
              {upload.isPending ? "Загружаю…" : order.status === "done" ? "Заменить портрет" : "Загрузить портрет"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={upload.isPending}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ""; }} />
            </label>
          )}
          {order.status === "paid" && (
            <button disabled={refund.isPending}
              onClick={async () => { if (await showConfirm(`Вернуть ${order.stars} ⭐ игроку и отменить заказ?`)) refund.mutate(); }}
              className="rounded-xl bg-red-500/20 px-3 py-2 text-sm text-red-300">
              Вернуть звёзды
            </button>
          )}
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
    </div>
  );
}
