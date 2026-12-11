import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  fetchBeachCup, finishBeachCupMatch, openBeachCupMatch, startBeachCup,
  type BeachCup, type BeachCupResult, type BeachCupView,
} from "@/api/games";
import BeachGame, { type CupMatch } from "@/components/beach/BeachGame";
import type { GameEnd } from "@/components/beach/game";
import GameHero from "@/components/common/GameHero";
import Flag from "@/components/beach/Flag";
import { kitsFor, starsOf } from "@/lib/beachCup";
import { useAuthStore } from "@/store/authStore";

const KEY = ["beach-cup"];
const STAGE_NAMES: Record<string, string> = { QF: "1/4 финала", SF: "Полуфинал", F: "Финал" };
const HOW: Record<string, string> = { reg: "", et: " (ОТ)", pen: " (пен.)" };

const placeText = (place: number | null) =>
  place === 1 ? "🏆 Чемпион мира!" : place === 2 ? "🥈 Финалист" : place === 3 ? "Полуфинал" : place === 5 ? "1/4 финала" : "Групповой этап";

/** «Пляжный ЧМ»: a national team of the last Beach Soccer World Cup through the groups and the knockout,
 * once a week. The draw, the other matches and the prize are the server's (`/games/beach-cup`); the
 * player's own matches are «Пляжный футбол» with the teams' kits and strengths. */
export default function BeachCupPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateBalance = useAuthStore((s) => s.updateBalance);
  const q = useQuery({ queryKey: KEY, queryFn: fetchBeachCup });
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [match, setMatch] = useState<CupMatch | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const data = q.data;
  const name = (code: string) => data?.teams.find((t) => t.code === code)?.name ?? code;
  const set = (next: BeachCup) => queryClient.setQueryData(KEY, next);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Не получилось"); void q.refetch(); } finally { setBusy(false); }
  };

  const begin = () => run(async () => { if (pick) set(await startBeachCup(pick)); });
  const play = () => run(async () => {
    const m = await openBeachCupMatch();
    setResult(null);
    setMatch({
      home: name(m.team), away: name(m.opp), kits: kitsFor(m.team, m.opp), seed: m.seed,
      skill: [m.rating, m.opp_rating], title: `Пляжный ЧМ · ${m.stage_name}`,
    });
  });
  const fullTime = (end: GameEnd) => {
    const how = end.pens ? "pen" : end.s.period >= 4 ? "et" : "reg";
    const won = end.pens ? end.pens[0] > end.pens[1] : end.g0 > end.g1;
    setResult("Записываем результат…");
    void finishBeachCupMatch({ goals_for: end.g0, goals_against: end.g1, how, won }).then((next) => {
      set(next);
      if (typeof next.new_balance === "number") updateBalance(next.new_balance);
      const cup = next.cup;
      if (cup?.status === "done") setResult(`Турнир окончен: ${placeText(cup.place)} · +${cup.reward_coins} монет`);
      else if (cup?.next) setResult(won ? `Победа! Дальше — ${cup.next.stage_name}` : `Дальше — ${cup.next.stage_name}`);
      else setResult(null);
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    }, (e) => setResult(e instanceof Error ? e.message : "Результат записать не удалось"));
  };

  if (match) {
    return <BeachGame match={match} reward={result} onFullTime={fullTime} onExit={() => { setMatch(null); void q.refetch(); }} />;
  }

  const cup = data?.cup ?? null;
  const picking = !!data && data.can_start;
  return (
    <div className="flex flex-col gap-3 pb-24">
      <GameHero game="beach-cup" title="Пляжный ЧМ" subtitle="Раз в неделю: играй матчи когда удобно, до конца недели">
        <button type="button" onClick={() => navigate("/play/beach")} className="rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold text-ink-chalk">🏖️ Матч</button>
      </GameHero>

      {data && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[["🥇 Чемпион", data.prizes.first], ["🥈 Финал", data.prizes.second], ["Другие места", data.prizes.other]].map(([t, v]) => (
            <div key={t} className="rounded-xl bg-gradient-to-br from-amber-400/20 to-orange-600/10 px-1 py-2 ring-1 ring-amber-300/20">
              <div className="text-[11px] text-ink-mist">{t}</div>
              <div className="whitespace-nowrap font-display text-sm font-bold text-amber-300">{v} 🪙</div>
            </div>
          ))}
        </div>
      )}
      {q.isLoading && <p className="text-center text-sm text-ink-mist">Загрузка…</p>}
      {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">{error}</p>}

      {cup && cup.status === "done" && <Finished cup={cup} name={name} />}
      {data && cup?.status !== "active" && !picking && (
        <p className="rounded-xl bg-white/5 px-3 py-2 text-center text-sm text-ink-mist">
          Следующий чемпионат — с понедельника
        </p>
      )}

      {picking && data && (
        <>
          <p className="text-sm text-ink-mist">Выбери сборную — 16 команд чемпионата мира 2025 на Сейшелах, их группы как там. Три матча в группе, двое лучших — в плей-офф. Ничьих нет: овертайм и пенальти.</p>
          <div className="grid grid-cols-2 gap-2">
            {["A", "B", "C", "D"].map((g) => (
              <div key={g} className="rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
                <div className="mb-1 text-xs font-bold text-ink-mist">Группа {g}</div>
                {data.teams.filter((t) => t.group === g).map((t) => (
                  <button key={t.code} type="button" onClick={() => setPick(t.code)}
                    className={`mb-1 flex w-full items-center gap-1 rounded-lg px-1.5 py-1.5 text-left text-[13px] ${pick === t.code ? "bg-amber-400/25 ring-1 ring-amber-300" : "bg-white/5"}`}>
                    <Flag code={t.code} size={20} />
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink-chalk">{t.name}</span>
                    <span className="shrink-0 text-[10px] font-bold text-amber-300">★{starsOf(t.rating)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <button type="button" disabled={!pick || busy} onClick={begin}
            className="rounded-xl bg-amber-400 py-3 font-display font-bold text-[#3a2200] disabled:opacity-50">
            {pick ? <span className="inline-flex items-center gap-2"><Flag code={pick} size={24} /> {name(pick)} — начать ЧМ</span> : "Выбери сборную"}
          </button>
        </>
      )}

      {cup && cup.status === "active" && (
        <>
          {cup.next && (
            <div className="rounded-2xl bg-gradient-to-br from-sky-500/30 via-amber-400/20 to-orange-500/25 p-3 ring-1 ring-white/15">
              <div className="text-center text-xs font-bold uppercase tracking-wide text-ink-mist">{cup.next.stage_name}</div>
              <div className="my-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
                {[cup.team, null, cup.next.opp].map((c, i) => c === null ? (
                  <span key="vs" className="font-display text-sm font-bold text-ink-mist">vs</span>
                ) : (
                  <div key={c + i} className="min-w-0">
                    <Flag code={c} size={48} />
                    <div className="mt-1 truncate font-display text-base font-bold text-ink-chalk">{name(c)}</div>
                    <div className="text-[11px] text-amber-300">{"★".repeat(starsOf(i === 0 ? cup.next!.rating : cup.next!.opp_rating))}</div>
                  </div>
                ))}
              </div>
              {cup.pending && <p className="mb-2 text-center text-[11px] text-orange-200">Прошлый матч не доигран — при запуске он будет засчитан поражением 0:3.</p>}
              {!cup.pending && <p className="mb-2 text-center text-[11px] text-ink-mist">Матчи — когда удобно: между ними можно выходить, чемпионат ждёт до конца недели.</p>}
              <button type="button" disabled={busy} onClick={play} className="w-full rounded-xl bg-amber-400 py-3 font-display font-bold text-[#3a2200] disabled:opacity-50">
                На песок! 🏖️
              </button>
            </div>
          )}
          <Bracket cup={cup} name={name} />
          <Groups cup={cup} name={name} />
        </>
      )}
      {cup && cup.status === "done" && (
        <>
          <Bracket cup={cup} name={name} />
          <Groups cup={cup} name={name} />
        </>
      )}
    </div>
  );
}

function Finished({ cup, name }: { cup: BeachCupView; name: (c: string) => string }) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-amber-400/30 to-orange-600/20 p-3 text-center ring-1 ring-amber-300/30">
      <Flag code={cup.team} size={54} />
      <div className="font-display text-xl font-bold text-ink-chalk">{placeText(cup.place)}</div>
      <div className="text-sm text-ink-mist">{name(cup.team)} · приз <b className="text-amber-300">+{cup.reward_coins} монет</b></div>
      {cup.champion && cup.place !== 1 && <div className="mt-1 text-xs text-ink-mist">Чемпион: <Flag code={cup.champion} size={16} /> {name(cup.champion)}</div>}
    </div>
  );
}

function score(r: BeachCupResult, home: string) {
  const mineFirst = r.a === home;
  const [a, b, ga, gb] = mineFirst ? [r.a, r.b, r.ga, r.gb] : [r.b, r.a, r.gb, r.ga];
  return { a, b, text: `${ga}:${gb}${HOW[r.how]}` };
}

function Bracket({ cup, name }: { cup: BeachCupView; name: (c: string) => string }) {
  const stages = (["QF", "SF", "F"] as const).filter((s) => cup.ties[s]?.length);
  if (!stages.length) return null;
  return (
    <div className="rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
      <div className="mb-1 text-xs font-bold text-ink-mist">Плей-офф</div>
      {stages.map((s) => (
        <div key={s} className="mb-1.5">
          <div className="text-[11px] font-semibold text-amber-300">{STAGE_NAMES[s]}</div>
          {cup.ties[s]!.map(([a, b]) => {
            const r = cup.results.find((x) => x.stage === s && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
            const sc = r ? score(r, a) : null;
            const mine = a === cup.team || b === cup.team;
            return (
              <div key={a + b} className={`flex items-center gap-1 rounded px-1 py-0.5 text-xs ${mine ? "bg-amber-400/15" : ""}`}>
                <span className={`min-w-0 flex-1 truncate text-right ${r?.w === a ? "font-bold text-ink-chalk" : "text-ink-mist"}`}>{name(a)} <Flag code={a} size={16} /></span>
                <span className="w-[74px] shrink-0 whitespace-nowrap text-center font-mono text-[11px] text-ink-chalk">{sc ? sc.text : "—"}</span>
                <span className={`min-w-0 flex-1 truncate ${r?.w === b ? "font-bold text-ink-chalk" : "text-ink-mist"}`}><Flag code={b} size={16} /> {name(b)}</span>
              </div>
            );
          })}
        </div>
      ))}
      {cup.champion && <div className="mt-1 text-center text-sm font-bold text-amber-300">🏆 <Flag code={cup.champion} size={16} /> {name(cup.champion)}</div>}
    </div>
  );
}

function Groups({ cup, name }: { cup: BeachCupView; name: (c: string) => string }) {
  const [all, setAll] = useState(false);
  const mine = cup.groups.find((g) => g.table.some((r) => r.code === cup.team));
  const shown = all ? cup.groups : mine ? [mine] : [];
  return (
    <div className="flex flex-col gap-2">
      {shown.map((g) => (
        <div key={g.name} className="rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
          <div className="mb-1 text-xs font-bold text-ink-mist">Группа {g.name}</div>
          <div className="grid grid-cols-[1fr_22px_22px_22px_44px_26px] gap-x-1 text-[11px] text-ink-mist">
            <span /><span className="text-center">И</span><span className="text-center">В</span><span className="text-center">П</span><span className="text-center">М</span><span className="text-center">О</span>
          </div>
          {g.table.map((r, i) => (
            <div key={r.code} className={`grid grid-cols-[1fr_22px_22px_22px_44px_26px] items-center gap-x-1 rounded px-0.5 py-0.5 text-xs ${r.code === cup.team ? "bg-amber-400/15" : ""}`}>
              <span className="flex min-w-0 items-center gap-1 truncate text-ink-chalk">
                <span className={`w-3 text-[10px] ${i < 2 ? "text-emerald-400" : "text-ink-mist"}`}>{i + 1}</span><Flag code={r.code} size={16} /> {name(r.code)}
              </span>
              <span className="text-center text-ink-mist">{r.p}</span>
              <span className="text-center text-ink-mist">{r.w}</span>
              <span className="text-center text-ink-mist">{r.l}</span>
              <span className="text-center font-mono text-ink-mist">{r.gf}-{r.ga}</span>
              <span className="text-center font-bold text-ink-chalk">{r.pts}</span>
            </div>
          ))}
          {g === mine && (
            <div className="mt-1 border-t border-white/10 pt-1">
              {cup.results.filter((r) => r.stage.startsWith("G") && (r.a === cup.team || r.b === cup.team)).map((r) => {
                const sc = score(r, cup.team);
                return (
                  <div key={r.stage} className="flex justify-between text-[11px]">
                    <span className="text-ink-mist">{r.stage.slice(1)}-й тур · <Flag code={sc.b} size={16} /> {name(sc.b)}</span>
                    <span className={`font-mono font-bold ${r.w === cup.team ? "text-emerald-400" : "text-red-300"}`}>{sc.text}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
      <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-semibold text-ink-mist underline">
        {all ? "Только моя группа" : "Все группы"}
      </button>
    </div>
  );
}
