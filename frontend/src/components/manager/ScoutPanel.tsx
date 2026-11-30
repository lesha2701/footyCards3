import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  fetchManagerScouting,
  realManagerScout,
  sendManagerScout,
  signManagerScout,
  type ManagerFilialView,
  type ManagerScoutBrief,
  type ManagerScoutDossier,
  type ManagerScoutLength,
  type ManagerScoutTrip,
  type ManagerScoutView,
  type ManagerTodayTab,
} from "@/api/manager";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { ListSkeleton } from "@/components/common/Skeleton";
import { AlumnusRow, WorldMap, type Ask } from "@/components/manager/FilialPanel";
import ScoutNetwork from "@/components/manager/ScoutNetwork";
import { staticUrl } from "@/lib/api";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { payMyPlayerWithStars } from "@/lib/myPlayerStars";
import { hapticNotify } from "@/lib/telegram";

// assets/manager/scout/: hero.webp — the scout's header, travel.webp — on the way,
// report.webp — the report folder (a missing picture → a gradient only).
const ART = Object.fromEntries(
  Object.entries(import.meta.glob("../../assets/manager/scout/*.webp", { eager: true, import: "default" }) as Record<string, string>)
    .map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".webp".length), url]),
);

const KEY = ["manager", "scouting"];
const coins = (n: number) => `${n.toLocaleString("ru-RU")} 🪙`;
const starsOf = (n: number) => "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n));
const QUALITY = ["нет скаута", "обычный", "редкий", "эпический", "легендарный"];
const STATUS: Record<string, string> = { retired: "завершил карьеру", released: "отпущен", sold: "продан", club: "в клубе" };

function left(iso: string, now: number): string {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
}

/** «🔭 Скаут» of «Кабинет президента»: the chief scout travels by the
 * president's brief (region, country, line, profile, length) and brings a
 * report — dossiers with the rating as a range — and maybe a real «Академия»
 * card on trial. One find signs into the scout's own places of the squad. */
export default function ScoutPanel({ onError, onTab = () => {} }: { onError: (e: unknown) => void; onTab?: (t: ManagerTodayTab) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: fetchManagerScouting });
  const [ask, setAsk] = useState<Ask | null>(null);
  const done = (v: ManagerScoutView) => {
    hapticNotify("success");
    queryClient.setQueryData(KEY, v);
    void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true });
  };
  const act = useMutation({ mutationFn: (run: () => Promise<ManagerScoutView>) => run(), onSuccess: done, onError });
  // The finds' deals go through the filial's alumni endpoints; the scout's view is read again after.
  const alum = useMutation({
    mutationFn: (run: () => Promise<ManagerFilialView>) => run(),
    onSuccess: () => {
      hapticNotify("success");
      void queryClient.invalidateQueries({ queryKey: KEY });
      void queryClient.invalidateQueries({ queryKey: ["manager"], exact: true });
    },
    onError,
  });
  if (!data) return <ListSkeleton />;
  if (!data.enabled) return <p className="rounded-xl bg-bg-surface px-3 py-3 text-caption text-ink-mist">Скаутские поездки пока закрыты.</p>;
  const busy = act.isPending || alum.isPending;
  const trip = data.trip && data.trip.status !== "done" ? data.trip : null;
  return (
    <div className="flex flex-col gap-3" data-testid="scout-panel">
      <ScoutHero view={data} onTab={onTab} />
      {!trip && <Brief view={data} busy={busy} confirm={setAsk} send={(b) => act.mutate(() => sendManagerScout(b))} />}
      {trip?.status === "travel" && <Travel trip={trip} view={data} onError={onError} />}
      {trip?.status === "report" && (
        <Report trip={trip} view={data} busy={busy} confirm={setAsk} onError={onError} run={(f) => act.mutate(f)} />
      )}
      <ScoutNetwork view={data} busy={busy} run={(f) => act.mutate(f)} />
      {data.alumni.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="scout-alumni">
          <p className="px-1 text-micro font-bold uppercase tracking-wide text-ink-mist">🔭 Мои находки · места {data.slots_used}/{data.slots}</p>
          {data.alumni.map((a) => (
            <AlumnusRow key={a.id} a={a} windowOpen={data.window_open} sold={data.sold_this_season} busy={busy} confirm={setAsk}
              run={(f) => alum.mutate(f)} />
          ))}
        </div>
      )}
      <Finds view={data} />
      <ConfirmDialog open={!!ask} title={ask?.title ?? ""} description={ask?.text} confirmLabel={ask?.label}
        onConfirm={() => { ask?.run(); setAsk(null); }} onCancel={() => setAsk(null)} />
    </div>
  );
}

function ScoutHero({ view, onTab }: { view: ManagerScoutView; onTab: (t: ManagerTodayTab) => void }) {
  const s = view.scout;
  const art = ART.hero;
  return (
    <section className="relative min-h-[8.5rem] overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-900/80 via-teal-900/60 to-bg-surface p-3 ring-1 ring-sky-300/25"
      data-testid="scout-hero">
      {art && <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
      <div className="relative flex flex-col gap-1 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
        <p className="text-body font-bold text-ink-chalk">🔭 Скаутская миссия</p>
        {s.name ? (
          <p className="text-micro text-ink-chalk">Главный скаут: <b>{s.name}</b> · {QUALITY[s.quality]} · точность ±{s.range / 2}</p>
        ) : (
          <button onClick={() => onTab("staff")} className="self-start rounded-lg bg-black/50 px-2 py-1 text-micro font-bold text-amber-200">
            👥 Посади жителя на место скаута в «Штате» — отчёты станут точнее
          </button>
        )}
        <div className="mt-1 flex flex-wrap gap-1.5 text-micro">
          <span className="rounded-lg bg-black/45 px-2 py-1 text-ink-chalk">🧳 Места скаута {view.slots_used}/{view.slots}</span>
          <span className="rounded-lg bg-black/45 px-2 py-1 text-ink-chalk">{view.free ? "🎁 Поездка сезона — бесплатно" : `💶 Бюджет ${eur(view.budget)}`}</span>
        </div>
      </div>
    </section>
  );
}

type Line = ManagerScoutBrief["line"];
type Profile = ManagerScoutBrief["profile"];

function Brief({ view, busy, confirm, send }: {
  view: ManagerScoutView; busy: boolean; confirm: (a: Ask) => void; send: (b: ManagerScoutBrief) => void;
}) {
  const [region, setRegion] = useState("");
  const [country, setCountry] = useState("");
  const [line, setLine] = useState<Line>("FWD");
  const [profile, setProfile] = useState<Profile>("young");
  const [length, setLength] = useState<ManagerScoutLength>("short");
  const r = view.regions.find((x) => x.code === region);
  const chosen = r?.countries.find((c) => c.name === country) ?? null;
  const home = region !== "" && region === view.home_region;
  const cost = view.costs[length];
  const lineName = view.lines.find((l) => l.code === line)?.name ?? line;
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-bg-surface p-3" data-testid="scout-brief">
      <p className="text-micro font-bold uppercase tracking-wide text-amber-200">📋 Задание скауту</p>
      {!region ? (
        <>
          <p className="text-caption text-ink-mist">Куда летим? Выбери часть света на карте{view.home_region && " — там, где твой филиал, скаут знает каждое поле"}.</p>
          <WorldMap regions={view.regions} mark={view.home_region} onPick={(code) => { setRegion(code); setCountry(""); }} />
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-bg-raised px-2.5 py-2">
          <span className="text-caption font-bold text-ink-chalk">{r?.emoji} {r?.name}{home && <span className="ml-1 text-micro text-emerald-300">· свой филиал</span>}</span>
          <button onClick={() => setRegion("")} className="rounded-lg bg-bg-surface px-2 py-1 text-micro font-bold text-ink-chalk">🗺 Карта</button>
        </div>
      )}
      {r && (
        <div className="flex flex-wrap gap-1" data-testid="scout-countries">
          {r.countries.map((c) => (
            <button key={c.name} onClick={() => setCountry(c.name)}
              className={`rounded-lg px-2 py-1 text-micro ${chosen?.name === c.name ? "bg-amber-300 text-bg-base" : "bg-bg-raised text-ink-mist"}`}>
              {c.flag} {c.name}
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-micro text-ink-mist">Кого ищем</p>
            <div className="grid grid-cols-4 gap-1">
              {view.lines.map((l) => (
                <button key={l.code} onClick={() => setLine(l.code)}
                  className={`rounded-lg px-1 py-1.5 text-[10px] font-bold ${line === l.code ? "bg-amber-300 text-bg-base" : "bg-bg-raised text-ink-mist"}`}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {view.profiles.map((p) => (
              <button key={p.code} onClick={() => setProfile(p.code)}
                className={`flex flex-col items-start gap-0.5 rounded-xl p-2 text-left ${profile === p.code ? "bg-amber-300/20 ring-1 ring-amber-300" : "bg-bg-raised"}`}>
                <span className="flex items-center gap-1 text-caption font-bold text-ink-chalk">
                  <MIcon code={`scout_${p.code}`} emoji={p.emoji} className="h-6 w-6" emojiClass="text-base" />{p.name}
                </span>
                <span className="text-[10px] leading-tight text-ink-mist">{p.about}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {view.lengths.map((l) => (
              <button key={l.code} onClick={() => setLength(l.code)} data-testid={`scout-length-${l.code}`}
                className={`flex flex-col items-start gap-0.5 rounded-xl p-2 text-left ${length === l.code ? "bg-amber-300/20 ring-1 ring-amber-300" : "bg-bg-raised"}`}>
                <span className="text-caption font-bold text-ink-chalk">{l.emoji} {l.name}</span>
                <span className="text-[10px] leading-tight text-ink-mist">
                  ⏱ {view.hours[l.code]} ч · 📁 досье: {view.dossiers[l.code] + (home ? 1 : 0)}+ · 🎴 шанс на карту {view.real_pct[l.code]}%
                </span>
                <span className="text-[10px] font-bold text-amber-200">{view.costs[l.code] === 0 ? "бесплатно" : eur(view.costs[l.code])}</span>
              </button>
            ))}
          </div>
          <button disabled={busy || cost > view.budget}
            onClick={() => confirm({
              title: `Отправить скаута: ${chosen.flag} ${chosen.name}?`, label: "Отправить",
              text: `Ищем: ${lineName}, ${view.profiles.find((p) => p.code === profile)?.name.toLowerCase()}. ${cost ? `${eur(cost)} из бюджета клуба.` : "Первая поездка сезона — бесплатно."} Вернётся через ${view.hours[length]} ч.`,
              run: () => send({ region, country: chosen.name, line, profile, length }),
            })}
            className="rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-2.5 text-caption font-bold text-bg-base disabled:opacity-50">
            {cost > view.budget ? "Не хватает бюджета" : `🛫 Отправить ${cost ? `за ${eur(cost)}` : "бесплатно"}`}
          </button>
        </>
      )}
    </div>
  );
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function useStars(onError: (e: unknown) => void) {
  const queryClient = useQueryClient();
  const [paying, setPaying] = useState<string | null>(null);
  const pay = async (code: string) => {
    setPaying(code);
    try {
      if ((await payMyPlayerWithStars({ purchase: "manager", code })) === "paid") {
        hapticNotify("success");
        await queryClient.invalidateQueries({ queryKey: KEY });
      }
    } catch (err) {
      onError(err);
    } finally {
      setPaying(null);
    }
  };
  return { paying, pay };
}

function Travel({ trip, view, onError }: { trip: ManagerScoutTrip; view: ManagerScoutView; onError: (e: unknown) => void }) {
  const queryClient = useQueryClient();
  const now = useNow();
  const { paying, pay } = useStars(onError);
  const start = new Date(trip.started_at).getTime();
  const end = new Date(trip.ends_at).getTime();
  const share = Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
  useEffect(() => {
    // Back: the next read writes the report.
    if (now >= end) void queryClient.invalidateQueries({ queryKey: KEY });
  }, [now, end, queryClient]);
  const rush = view.stars.rush;
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3" data-testid="scout-travel">
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-sky-900 to-indigo-950">
        {ART.travel ? <img src={ART.travel} alt="" className="aspect-[2/1] w-full object-cover" /> : <div className="aspect-[3/1] w-full" />}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
          <p className="text-caption font-bold text-ink-chalk">{trip.flag} {trip.country} · ищет: {trip.line_name}</p>
          <p className="text-micro text-ink-mist">вернётся через {left(trip.ends_at, now)}</p>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-bg-raised">
        <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-amber-300 transition-all" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <div className="flex flex-col gap-1 rounded-xl bg-bg-raised p-2" data-testid="scout-diary">
        <p className="text-micro font-bold text-ink-mist">✉️ Пишет из поездки</p>
        {trip.diary.map((d, i) => <p key={i} className="text-micro text-ink-chalk">{d}</p>)}
      </div>
      <button disabled={!!paying} onClick={() => void pay("scout:rush")}
        className="flex items-center gap-2 rounded-xl bg-gradient-to-b from-amber-400/20 to-bg-raised px-2.5 py-2 text-left ring-1 ring-amber-300/30 disabled:opacity-50">
        <MIcon code="scout_rush" emoji={rush.emoji} className="h-9 w-9" emojiClass="text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block text-caption font-bold text-ink-chalk">{rush.name}</span>
          <span className="block text-micro leading-tight text-ink-mist">{rush.about}</span>
        </span>
        <span className="shrink-0 rounded-lg bg-amber-400 px-2 py-1.5 text-micro font-bold text-bg-base">{rush.stars} ⭐</span>
      </button>
    </div>
  );
}

function Report({ trip, view, busy, confirm, onError, run }: {
  trip: ManagerScoutTrip; view: ManagerScoutView; busy: boolean; confirm: (a: Ask) => void; onError: (e: unknown) => void;
  run: (f: () => Promise<ManagerScoutView>) => void;
}) {
  const { paying, pay } = useStars(onError);
  const full = view.slots_used >= view.slots;
  const check = view.stars.check;
  const signed = trip.signed != null;
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg-surface p-3" data-testid="scout-report">
      <div className="flex items-center gap-2">
        <MIcon code="scout_report" emoji="📁" className="h-10 w-10" emojiClass="text-2xl" />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-bold text-ink-chalk">Отчёт скаута · {trip.flag} {trip.country}</p>
          <p className="text-micro text-ink-mist">{trip.line_name} · {trip.profile === "ready" ? "готовые" : "самородки"} · средний рейтинг дивизиона {view.division_rating}</p>
        </div>
      </div>
      {trip.real && <RealCard trip={trip} view={view} busy={busy} confirm={confirm} run={run} />}
      {!signed && full && <p className="rounded-lg bg-amber-400/10 px-2 py-1.5 text-micro text-amber-200">🧳 Все места скаута заняты — продай или отпусти находку, чтобы подписать новую.</p>}
      {trip.dossiers.map((d, i) => (
        <Dossier key={i} d={d} disabled={busy || full || signed}
          sign={() => confirm({ title: `Подписать ${d.name}?`, label: "Подписать",
            text: "Остальные кандидаты отчёта уйдут. Он займёт место скаута в составе, зарплата — в начале сезона, как у всех.",
            run: () => run(() => signManagerScout(i)) })} />
      ))}
      {!trip.checked && (
        <button disabled={!!paying} onClick={() => void pay("scout:check")}
          className="flex items-center gap-2 rounded-xl bg-gradient-to-b from-amber-400/20 to-bg-raised px-2.5 py-2 text-left ring-1 ring-amber-300/30 disabled:opacity-50">
          <MIcon code="scout_check" emoji={check.emoji} className="h-9 w-9" emojiClass="text-xl" />
          <span className="min-w-0 flex-1">
            <span className="block text-caption font-bold text-ink-chalk">{check.name}</span>
            <span className="block text-micro leading-tight text-ink-mist">{check.about}</span>
          </span>
          <span className="shrink-0 rounded-lg bg-amber-400 px-2 py-1.5 text-micro font-bold text-bg-base">{check.stars} ⭐</span>
        </button>
      )}
      <button disabled={busy} onClick={() => confirm({ title: "Закрыть отчёт?", label: "Закрыть",
        text: signed ? "Отчёт уйдёт в архив." : "Никого не подписываем — кандидаты уйдут.", run: () => run(() => signManagerScout(null)) })}
        className="text-micro text-ink-mist underline">{signed ? "закрыть отчёт" : "отпустить всех"}</button>
    </div>
  );
}

function Dossier({ d, disabled, sign }: { d: ManagerScoutDossier; disabled: boolean; sign: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-bg-raised px-2.5 py-2" data-testid="scout-dossier">
      <span className="text-xl">{d.flag}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-caption font-bold text-ink-chalk">{d.name} · {d.position} · {d.age} лет</p>
        <p className="text-micro text-ink-mist">
          рейтинг {d.rating != null ? <b className="text-emerald-300">{d.rating}</b> : <b className="text-ink-chalk">{d.lo}–{d.hi}</b>}
          {" · "}потенциал <span className="text-amber-300">{starsOf(d.stars)}</span>
        </p>
        <p className="text-[10px] text-violet-200">{d.trait.emoji} {d.trait.name} <span className="text-ink-mist">— {d.trait.about}</span></p>
      </div>
      <button disabled={disabled} onClick={sign}
        className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1.5 text-micro font-bold text-bg-base disabled:opacity-40">Взять</button>
    </div>
  );
}

function RealCard({ trip, view, busy, confirm, run }: {
  trip: ManagerScoutTrip; view: ManagerScoutView; busy: boolean; confirm: (a: Ask) => void;
  run: (f: () => Promise<ManagerScoutView>) => void;
}) {
  const r = trip.real!;
  const photo = staticUrl(r.photo);
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-gradient-to-br from-fuchsia-500/20 via-amber-400/10 to-bg-raised p-2.5 ring-1 ring-fuchsia-300/40"
      data-testid="scout-real">
      <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-bg-surface">
        {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-2xl">🎴</span>}
        <span className="absolute bottom-0 inset-x-0 bg-black/70 text-center text-[10px] font-bold text-amber-200">{r.rating}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-bold uppercase tracking-wide text-fuchsia-200">🎴 Карта «Академия» на просмотре</p>
        <p className="truncate text-caption font-bold text-ink-chalk">{r.name} · {r.position}</p>
        {r.status === "offered" ? (
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button disabled={busy || view.balance < r.coins}
              onClick={() => confirm({ title: `Оставить ${r.name}?`, label: "Оставить",
                text: `${coins(r.coins)}. Карта уйдёт в коллекцию: качай её в «Академии», она играет и здесь, в слоте академии.`,
                run: () => run(() => realManagerScout(true)) })}
              className="rounded-lg bg-fuchsia-300 px-2 py-1 text-micro font-bold text-bg-base disabled:opacity-50">Оставить за {coins(r.coins)}</button>
            <button disabled={busy} onClick={() => run(() => realManagerScout(false))}
              className="rounded-lg bg-bg-surface px-2 py-1 text-micro text-ink-mist">Не нужен</button>
          </div>
        ) : (
          <p className="text-micro font-bold text-emerald-300">{r.status === "kept" ? "✅ в твоей коллекции" : "отказались"}</p>
        )}
      </div>
    </div>
  );
}

/** «🏛 Зал находок»: the scout's best finds ever, by the peak. */
function Finds({ view }: { view: ManagerScoutView }) {
  if (view.finds.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-bg-surface p-3" data-testid="scout-finds">
      <div className="flex items-center gap-1.5">
        <MIcon code="scout_hall" emoji="🏛" className="h-7 w-7" emojiClass="text-lg" />
        <p className="text-micro font-bold uppercase tracking-wide text-ink-mist">Зал находок</p>
      </div>
      {view.finds.map((h, i) => (
        <p key={h.id} className="flex items-center gap-1.5 text-micro text-ink-chalk">
          <b className="w-4 text-amber-300">{i + 1}</b>
          <span className="min-w-0 flex-1 truncate">{h.flag} {h.name} · {h.position} {h.trait ?? ""}</span>
          <span className="text-ink-mist">пик <b className="text-ink-chalk">{h.peak}</b> · {h.mine ? STATUS[h.status] ?? h.status : "в другом клубе"}</span>
        </p>
      ))}
    </div>
  );
}
