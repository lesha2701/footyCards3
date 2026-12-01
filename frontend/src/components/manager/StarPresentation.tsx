import { motion } from "framer-motion";
import { useMemo } from "react";

import type { ManagerLook, ManagerShow } from "@/api/manager";
import { KitShirt } from "@/components/manager/Emblem";
import { staticUrl } from "@/lib/api";
import { MIcon } from "@/lib/managerIcons";
import { eur } from "@/lib/managerMoney";
import { talksArt } from "@/lib/talksArt";

/** «Презентация звезды»: the new star holds up the club shirt on the pitch
 * at night — floodlights, camera flashes, confetti — and the day's shirt
 * sales and new fans. */
export default function StarPresentation({ show, look, onClose }: { show: ManagerShow; look: ManagerLook; onClose: () => void }) {
  const bg = talksArt("star_presentation");
  const flashes = useMemo(() => Array.from({ length: 14 }, (_, i) => ({ x: (i * 37) % 100, y: 8 + ((i * 53) % 30), d: (i % 7) * 0.35 })), []);
  const confetti = useMemo(() => Array.from({ length: 28 }, (_, i) => ({ x: (i * 29) % 100, d: (i % 9) * 0.2, c: ["#facc15", "#f97316", "#22d3ee", "#a3e635", "#f472b6"][i % 5] })), []);
  return (
    <motion.div className="fixed inset-0 z-50 flex flex-col items-center justify-end overflow-hidden bg-black" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      data-testid="star-presentation" role="dialog" aria-label="Презентация звезды">
      {bg
        ? <img src={bg} alt="" className="absolute inset-0 h-full w-full object-cover" />
        : <div className="absolute inset-0 bg-gradient-to-b from-indigo-950 via-emerald-950 to-emerald-800" />}
      {/* floodlights */}
      <div className="pointer-events-none absolute -left-20 top-0 h-80 w-80 rounded-full bg-white/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 top-0 h-80 w-80 rounded-full bg-white/20 blur-3xl" />
      {flashes.map((f, i) => (
        <motion.span key={i} className="pointer-events-none absolute h-2 w-2 rounded-full bg-white" style={{ left: `${f.x}%`, top: `${f.y}%` }}
          animate={{ opacity: [0, 1, 0], scale: [0.5, 2.2, 0.5] }} transition={{ duration: 0.6, delay: f.d, repeat: Infinity, repeatDelay: 1.6 }} />
      ))}
      {confetti.map((c, i) => (
        <motion.span key={`c${i}`} className="pointer-events-none absolute top-0 h-2.5 w-1.5 rounded-sm" style={{ left: `${c.x}%`, background: c.c }}
          initial={{ y: -20, rotate: 0 }} animate={{ y: "105vh", rotate: 540 }} transition={{ duration: 3.4, delay: c.d, repeat: Infinity, ease: "linear" }} />
      ))}
      <div className="relative z-10 flex w-full max-w-md flex-col items-center gap-3 px-6 pb-10">
        <motion.p initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}
          className="flex items-center gap-1.5 text-micro font-black uppercase tracking-[0.25em] text-amber-300">
          <MIcon code="star_signing" emoji="⭐" className="h-8 w-8" emojiClass="text-xl" />
          Презентация · {show.stadium ?? "стадион клуба"}</motion.p>
        <motion.div initial={{ scale: 0.4, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 160, damping: 12, delay: 0.5 }} className="relative">
          {show.photo
            ? <img src={staticUrl(show.photo)} alt="" className="h-40 w-40 rounded-3xl object-cover shadow-2xl ring-4 ring-amber-300/70" />
            : <span className="flex h-40 w-40 items-center justify-center rounded-3xl bg-white/10 text-7xl shadow-2xl ring-4 ring-amber-300/70">⭐</span>}
          <motion.span initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 1.1 }} className="absolute -bottom-6 left-1/2 -translate-x-1/2">
            <KitShirt look={look} size={64} />
          </motion.span>
        </motion.div>
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 1.4 }} className="mt-6 text-center">
          <p className="font-display text-3xl font-black text-white drop-shadow">{show.name}</p>
          <p className="text-sm text-amber-200">{show.position} · рейтинг {show.rating} · «{show.club}»</p>
        </motion.div>
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.9 }} className="grid w-full grid-cols-2 gap-2 text-center">
          <span className="rounded-2xl bg-black/50 p-2.5"><b className="block text-lg text-accent-lime">+{eur(show.income)}</b><span className="text-micro text-ink-mist">продажи футболок</span></span>
          <span className="rounded-2xl bg-black/50 p-2.5"><b className="block text-lg text-sky-300">+{show.fans}</b><span className="text-micro text-ink-mist">новых болельщиков</span></span>
        </motion.div>
        <motion.button initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.3 }} onClick={onClose} data-testid="presentation-close"
          className="w-full rounded-2xl bg-amber-400 py-3 text-sm font-black text-bg-base shadow-xl">Добро пожаловать!</motion.button>
      </div>
    </motion.div>
  );
}
