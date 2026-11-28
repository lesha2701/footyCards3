/** «Скаутский пак»: the collection picked last time, per device — preselected
 * in ScoutPicker and reused by «Открыть ещё» after a Stars purchase. */
const KEY = "scout.lastCollection";

export function lastScoutPick(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function rememberScoutPick(collectionId: number): void {
  try {
    localStorage.setItem(KEY, String(collectionId));
  } catch {
    /* storage unavailable */
  }
}
