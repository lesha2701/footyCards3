/** Whether this device can draw the 3D training at all (jsdom can't). */
export function canRun3D(): boolean {
  if (typeof window === "undefined" || /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
