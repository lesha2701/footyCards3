/** «Поделиться» after a match: a square picture of the score over the last frame of the pitch,
 * sent through the phone's own share sheet (else saved as a file). */
import type { Feats, GameEnd } from "./game";

const SIZE = 1080;

const FEAT_LINES: [keyof Omit<Feats, "supers">, string][] = [
  ["bicycle", "через себя"], ["fish", "рыбкой"], ["rainbow", "радуга"], ["heel", "пяткой"], ["barge", "плечом"],
];

/** The line of what was done, beyond the score ("2 суперудара · радуга"). */
export function featsLine(f: Feats): string {
  const sup = Object.values(f.supers).reduce((a, b) => a + b, 0);
  const parts: string[] = [];
  if (sup) parts.push(`суперудар ×${sup}`);
  for (const [k, word] of FEAT_LINES) if (f[k]) parts.push(f[k] > 1 ? `${word} ×${f[k]}` : word);
  return parts.join(" · ");
}

const loadImage = (src: string) => new Promise<HTMLImageElement | null>((res) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => res(null);
  img.src = src;
});

/** The picture: the pitch (if any), the names, the score and what was done. */
export async function drawShareCard(end: GameEnd, names: [string, string], pitch: string | null): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = SIZE; c.height = SIZE;
  const g = c.getContext("2d");
  if (!g) return null;
  const bg = g.createLinearGradient(0, 0, SIZE, SIZE);
  bg.addColorStop(0, "#1fb6d6"); bg.addColorStop(1, "#123c6e");
  g.fillStyle = bg; g.fillRect(0, 0, SIZE, SIZE);
  const img = pitch ? await loadImage(pitch) : null;
  if (img) {
    // Cover the square, centred.
    const k = Math.max(SIZE / img.width, SIZE / img.height), w = img.width * k, h = img.height * k;
    g.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    const shade = g.createLinearGradient(0, 0, 0, SIZE);
    shade.addColorStop(0, "rgba(10,25,50,.15)"); shade.addColorStop(0.45, "rgba(10,25,50,.55)"); shade.addColorStop(1, "rgba(10,25,50,.9)");
    g.fillStyle = shade; g.fillRect(0, 0, SIZE, SIZE);
  }
  g.textAlign = "center";
  g.fillStyle = "#ffd23f";
  g.font = "900 72px system-ui, -apple-system, sans-serif";
  g.fillText("🐷⚽ ХРЮКБОЛ", SIZE / 2, 130);
  const won = end.g0 > end.g1, draw = end.g0 === end.g1;
  g.fillStyle = "#fff";
  g.font = "800 60px system-ui, -apple-system, sans-serif";
  g.fillText(won ? "Победа!" : draw ? "Ничья" : "Почти получилось", SIZE / 2, 560);
  g.font = "900 220px system-ui, -apple-system, sans-serif";
  g.fillText(`${end.g0} : ${end.g1}`, SIZE / 2, 790);
  g.font = "700 52px system-ui, -apple-system, sans-serif";
  g.fillText(`${names[0]}  —  ${names[1]}`, SIZE / 2, 870);
  const feats = featsLine(end.feats);
  if (feats) {
    g.fillStyle = "#ffd23f";
    g.font = "800 44px system-ui, -apple-system, sans-serif";
    g.fillText(feats, SIZE / 2, 950);
  }
  g.fillStyle = "rgba(255,255,255,.75)";
  g.font = "600 34px system-ui, -apple-system, sans-serif";
  g.fillText("Сыграй со мной в VICTOR FC в Telegram", SIZE / 2, 1035);
  return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.9));
}

/** The phone's share sheet with the picture; without one, the picture is saved. */
export async function shareCard(blob: Blob): Promise<void> {
  const file = new File([blob], "pigball.jpg", { type: "image/jpeg" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], text: "🐷⚽ Мой матч в Хрюкбол" }); return; } catch { /* closed: nothing more */ return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "pigball.jpg";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
