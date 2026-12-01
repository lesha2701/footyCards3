import type { ManagerInjury } from "@/api/manager";

/** What the head coach decided on an injury — the president only sees it. */
export function injuryCall(i: ManagerInjury): string {
  if (i.pending) return `🧢 Решает тренер${i.by ? ` ${i.by}` : ""}`;
  if (i.worse && i.decision === "rest") return "⚠️ Играл через боль — травма усугубилась";
  const what = i.decision === "rush" ? "⚡ ускоренное лечение" : i.decision === "play" ? "💢 играет через боль" : "🛌 отдыхает";
  return `${what}${i.by ? ` · решил ${i.by}` : ""}`;
}
