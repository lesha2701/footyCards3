/** Admin fields of «Клубные матчи» (GameConfig.club_derby): every number with
 * a label. The backend returns the effective values (stored overrides over
 * club_derby_service.DEFAULTS). */
const GROUPS: [string, [string, string][]][] = [
  ["Общее", [
    ["min_members", "Минимум участников в клубе"],
    ["pair_hours", "Соперник объявляется за N часов"],
    ["remind_minutes", "Напоминание за N минут"],
    ["tap_cap", "Тапов с человека в эпизоде засчитывается"],
    ["tap_bonus_pct", "Макс. бонус силы от тапов, %"],
    ["strength_k", "Чувствительность к разнице рейтингов (меньше = решает рейтинг)"],
    ["elo_k", "Коэффициент Эло"],
  ]],
  ["Матч Академии (дуэли)", [
    ["academy_weekday", "День недели (0 пн … 6 вс)"],
    ["academy_hour", "Час начала (местное время)"],
    ["academy_slots", "Дуэлей в матче (макс. заявок)"],
    ["academy_episode_seconds", "Длина дуэли, секунд"],
    ["academy_bot_rating", "Рейтинг игроков NPC-клуба"],
    ["academy_goal_chance_pct", "Шанс гола у победителя дуэли, %"],
    ["academy_win_coins", "Победа, монет каждому заявившемуся"],
    ["academy_win_pack_id", "Победа: id пака (0 = нет)"],
    ["academy_draw_coins", "Ничья, монет"],
    ["academy_lose_coins", "Поражение, монет"],
    ["academy_prospect_xp", "Воспитаннику опыта за дуэль"],
    ["academy_prospect_win_xp", "…и за победу в дуэли"],
    ["academy_prospect_tap_xp", "…и за тапы хозяина (полностью при лимите тапов)"],
  ]],
  ["Матч сборных («Мои игроки»)", [
    ["team_weekday", "День недели (0 пн … 6 вс)"],
    ["team_hour", "Час начала (местное время)"],
    ["team_slots", "Игроков в сборной (до 11)"],
    ["team_moments", "Моментов в матче"],
    ["team_moment_seconds", "Длина момента, секунд"],
    ["team_bot_rating", "Рейтинг игроков NPC-клуба"],
    ["team_goal_chance_pct", "Шанс гола в моменте, %"],
    ["team_full_tappers", "Полный бонус тапов: столько человек × лимит"],
    ["team_win_coins", "Победа, монет (игравшим и болевшим)"],
    ["team_win_pack_id", "Победа: id пака (0 = нет)"],
    ["team_draw_coins", "Ничья, монет"],
    ["team_lose_coins", "Поражение, монет"],
  ]],
];

export default function ClubDerbyFields({ value, onChange }: {
  value: Record<string, unknown> | undefined; onChange: (next: Record<string, unknown>) => void;
}) {
  const data = value ?? {};
  const flag = (key: string, label: string) => (
    <label className="col-span-2 flex items-center gap-2 text-xs text-slate-300">
      <input type="checkbox" checked={data[key] !== false} onChange={(e) => onChange({ ...data, [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <div className="grid grid-cols-2 gap-3">
      {flag("enabled", "Клубные матчи включены")}
      {flag("academy_enabled", "Матч Академии")}
      {flag("team_enabled", "Матч сборных")}
      {GROUPS.map(([title, fields]) => (
        <div key={title} className="col-span-2 grid grid-cols-2 gap-3">
          <p className="col-span-2 mt-2 text-sm font-semibold text-slate-200">{title}</p>
          {fields.map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-xs text-slate-400">{label}</span>
              <input
                type="number" min={0} value={Number(data[key] ?? 0)}
                onChange={(e) => onChange({ ...data, [key]: Number(e.target.value) })}
                className="rounded-lg bg-bg-surface px-3 py-2 outline-none"
              />
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}
