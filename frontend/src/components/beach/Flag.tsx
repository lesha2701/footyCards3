/** The «Пляжный ЧМ» teams' flags, drawn (emoji flags show as letters on many desktops): a 3:2 card with
 * soft corners and a light sheen. Simplified — no coats of arms. */
import type { ReactNode } from "react";

const H = (colors: string[]) => colors.map((c, i) => <rect key={i} x="0" y={(20 / colors.length) * i} width="30" height={20 / colors.length + 0.05} fill={c} />);
const V = (colors: string[]) => colors.map((c, i) => <rect key={i} x={(30 / colors.length) * i} y="0" width={30 / colors.length + 0.05} height="20" fill={c} />);
const star = (cx: number, cy: number, r: number, fill: string) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.42 : r;
    return `${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`;
  }).join(" ");
  return <polygon points={pts} fill={fill} />;
};

const FLAGS: Record<string, ReactNode> = {
  JPN: <><rect width="30" height="20" fill="#fff" /><circle cx="15" cy="10" r="6" fill="#bc002d" /></>,
  GUA: <>{V(["#4997d0", "#fff", "#4997d0"])}<circle cx="15" cy="10" r="2.6" fill="none" stroke="#5b8f3a" strokeWidth="0.9" /></>,
  BLR: <><rect width="30" height="13.3" fill="#c8313e" /><rect y="13.3" width="30" height="6.7" fill="#4aa657" /><rect width="4.2" height="20" fill="#fff" />
    {Array.from({ length: 6 }, (_, i) => <path key={i} d={`M2.1 ${1 + i * 3.3} l1.4 1.6 -1.4 1.6 -1.4 -1.6z`} fill="#c8313e" />)}</>,
  SEY: <><rect width="30" height="20" fill="#007a3d" /><polygon points="0,20 0,0 10,0" fill="#003f87" /><polygon points="0,20 10,0 20,0" fill="#fcd856" />
    <polygon points="0,20 20,0 30,0 30,6.7" fill="#d62828" /><polygon points="0,20 30,6.7 30,13.3" fill="#fff" /></>,
  IRN: <>{H(["#239f40", "#fff", "#da0000"])}<circle cx="15" cy="10" r="1.6" fill="#da0000" /></>,
  PAR: <>{H(["#d52b1e", "#fff", "#0038a8"])}<circle cx="15" cy="10" r="2" fill="none" stroke="#0038a8" strokeWidth="0.6" /></>,
  UKR: <>{H(["#0057b7", "#ffd500"])}</>,
  POR: <><rect width="12" height="20" fill="#046a38" /><rect x="12" width="18" height="20" fill="#da291c" /><circle cx="12" cy="10" r="3.6" fill="#ffe900" /><circle cx="12" cy="10" r="2.1" fill="#da291c" stroke="#fff" strokeWidth="0.5" /></>,
  SEN: <>{V(["#00853f", "#fdef42", "#e31b23"])}{star(15, 10, 3, "#00853f")}</>,
  CHI: <><rect width="30" height="10" fill="#fff" /><rect y="10" width="30" height="10" fill="#d52b1e" /><rect width="10" height="10" fill="#0039a6" />{star(5, 5, 2.6, "#fff")}</>,
  RUS: <>{H(["#fff", "#0039a6", "#d52b1e"])}</>,
  ESP: <><rect width="30" height="20" fill="#c60b1e" /><rect y="5" width="30" height="10" fill="#ffc400" /><rect x="7" y="7.5" width="3" height="5" rx="0.6" fill="#c60b1e" /></>,
  BRA: <><rect width="30" height="20" fill="#009c3b" /><polygon points="15,2.3 27.4,10 15,17.7 2.6,10" fill="#ffdf00" /><circle cx="15" cy="10" r="4.4" fill="#002776" />
    <path d="M10.8 9.2 Q15 8.2 19.2 11" stroke="#fff" strokeWidth="0.7" fill="none" /></>,
  ITA: <>{V(["#009246", "#fff", "#ce2b37"])}</>,
  UZB: <><rect width="30" height="6.4" fill="#0099b5" /><rect y="6.4" width="30" height="0.6" fill="#ce1126" /><rect y="7" width="30" height="6" fill="#fff" />
    <rect y="13" width="30" height="0.6" fill="#ce1126" /><rect y="13.6" width="30" height="6.4" fill="#1eb53a" />
    <circle cx="4.6" cy="3.2" r="2.1" fill="#fff" /><circle cx="5.4" cy="3.2" r="1.8" fill="#0099b5" />
    {[0, 1, 2].map((i) => <circle key={i} cx={8.2 + i * 1.5} cy="2.4" r="0.38" fill="#fff" />)}{[0, 1, 2].map((i) => <circle key={`b${i}`} cx={8.2 + i * 1.5} cy="4" r="0.38" fill="#fff" />)}</>,
  OMA: <><rect width="30" height="20" fill="#fff" /><rect y="13.3" width="30" height="6.7" fill="#008000" /><rect y="6.6" width="30" height="6.8" fill="#db161b" /><rect width="8" height="20" fill="#db161b" /></>,
};

export default function Flag({ code, size = 22, className = "" }: { code: string; size?: number; className?: string }) {
  const id = `fl-${code}`;
  return (
    <svg viewBox="0 0 30 20" width={size} height={(size * 2) / 3} className={`inline-block shrink-0 align-middle ${className}`} role="img" aria-label={code}
      style={{ borderRadius: size > 30 ? 4 : 2.5, boxShadow: "0 1px 3px rgba(0,0,0,.45), inset 0 0 0 0.5px rgba(255,255,255,.25)" }}>
      <defs>
        <clipPath id={`${id}-c`}><rect width="30" height="20" rx="2" /></clipPath>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".18" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-c)`}>
        {FLAGS[code] ?? <rect width="30" height="20" fill="#888" />}
        <rect width="30" height="20" fill={`url(#${id}-g)`} />
      </g>
    </svg>
  );
}
