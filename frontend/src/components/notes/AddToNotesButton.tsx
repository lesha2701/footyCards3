import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { createNote, type NoteCreate } from "@/api/notes";
import { formatGameError } from "@/lib/errors";

/** «📌 В заметки» from inside the game: a footballer (closes itself once he
 * is in the collection) or a game page. `compact` = an icon-sized chip for
 * headers. */
export default function AddToNotesButton({ note, compact = false, className = "" }: {
  note: NoteCreate; compact?: boolean; className?: string;
}) {
  const qc = useQueryClient();
  const [state, setState] = useState<"idle" | "done" | string>("idle");
  const add = useMutation({
    mutationFn: () => createNote(note),
    onSuccess: () => {
      setState("done");
      qc.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (err) => setState(formatGameError(err, "Не удалось добавить")),
  });
  const done = state === "done";
  const failed = state !== "idle" && !done;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); if (!done) add.mutate(); }}
      disabled={add.isPending}
      aria-label="В заметки"
      title={failed ? state : undefined}
      data-testid="add-to-notes"
      className={`shrink-0 rounded-xl font-semibold active:scale-95 disabled:opacity-60 ${
        compact ? "flex h-8 items-center gap-1 px-2 text-micro" : "px-3 py-2.5 text-sm"
      } ${done ? "bg-accent-lime/15 text-accent-lime" : failed ? "bg-red-500/15 text-red-300" : "bg-white/5 text-ink-mist"} ${className}`}
    >
      {done ? "✓ В заметках" : failed && !compact ? state : compact ? "📌" : "📌 В заметки"}
    </button>
  );
}
