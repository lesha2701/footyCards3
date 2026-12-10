import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { createNote, deleteNote, fetchNotes, updateNote, type Note, type NoteRemind } from "@/api/notes";
import { IconCheck, IconChevronUp, IconClose, IconPlus } from "@/components/icons";
import { formatGameError } from "@/lib/errors";

const REMINDS: { value: NoteRemind; label: string }[] = [
  { value: "none", label: "Нет" },
  { value: "hour", label: "Через час" },
  { value: "evening", label: "Вечером" },
  { value: "tomorrow", label: "Завтра" },
];
const SHOWN = 4;
const MAX_TEXT = 120;
// «Скрыть»: the card folds into one slim row on this device.
const HIDDEN_KEY = "fc.notes.hidden";

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeHidden(on: boolean): void {
  try {
    localStorage.setItem(HIDDEN_KEY, on ? "1" : "0");
  } catch {
    // Storage unavailable: the choice lasts until the page reloads.
  }
}

/** «Мои заметки» on the home screen: the player's own reminders — written by
 * hand or added from the game («📌 В заметки» on a footballer or a game page),
 * with an optional reminder from the bot. */
export default function NotesCard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery({ queryKey: ["notes"], queryFn: fetchNotes });
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [remind, setRemind] = useState<NoteRemind>("none");
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [hidden, setHiddenState] = useState(readHidden);
  const setHidden = (on: boolean) => { writeHidden(on); setHiddenState(on); };

  const refresh = () => qc.invalidateQueries({ queryKey: ["notes"] });
  const add = useMutation({
    mutationFn: () => createNote({ text: text.trim(), remind }),
    onSuccess: () => { setText(""); setRemind("none"); setWriting(false); setError(null); refresh(); },
    onError: (err) => setError(formatGameError(err, "Не удалось сохранить")),
  });
  const tick = useMutation({
    mutationFn: (n: Note) => updateNote(n.id, { done: !n.done }),
    onSuccess: refresh,
    onError: (err) => setError(formatGameError(err, "Не удалось отметить")),
  });
  const remove = useMutation({ mutationFn: (id: number) => deleteNote(id), onSuccess: refresh });

  if (!data) return null;
  if (hidden) {
    return (
      <button
        onClick={() => setHidden(false)}
        className="flex w-full items-center gap-2 rounded-2xl bg-bg-surface px-3 py-2 text-left active:scale-[0.99]"
        data-testid="notes-hidden"
      >
        <span aria-hidden>📝</span>
        <span className="flex-1 text-sm font-semibold text-ink-chalk">
          Заметки{data.open_count ? <span className="font-normal text-ink-mist"> · не сделано {data.open_count}</span> : null}
        </span>
        <span className="text-xs font-semibold text-accent-soft">Показать</span>
      </button>
    );
  }
  const notes = all ? data.notes : data.notes.slice(0, SHOWN);
  const more = data.notes.length - notes.length;

  const save = () => {
    if (!text.trim()) { setError("Напиши, что не забыть"); return; }
    add.mutate();
  };

  return (
    <section className="rounded-3xl bg-bg-surface p-3" data-testid="notes-card">
      <div className="flex items-center gap-2 px-1">
        <span className="text-xl" aria-hidden>📝</span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-base font-bold text-ink-chalk">Заметки</h2>
          <p className="text-xs text-ink-mist">
            {data.notes.length === 0 ? "Запиши, что не забыть: карту, задание, режим" : data.open_count ? `Не сделано: ${data.open_count}` : "Всё сделано"}
          </p>
        </div>
        {!writing && (
          <button
            onClick={() => setHidden(true)}
            aria-label="Скрыть заметки"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-ink-mist active:scale-95"
            data-testid="notes-hide"
          >
            <IconChevronUp size={16} />
          </button>
        )}
        {!writing && (
          <button
            onClick={() => { setWriting(true); setError(null); }}
            aria-label="Новая заметка"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/20 text-accent-soft active:scale-95"
            data-testid="notes-add"
          >
            <IconPlus size={16} />
          </button>
        )}
      </div>

      {writing && (
        <div className="mt-2.5 flex flex-col gap-2 rounded-2xl bg-bg-raised p-2.5">
          <textarea
            autoFocus
            value={text}
            maxLength={MAX_TEXT}
            onChange={(e) => { setText(e.target.value); setError(null); }}
            placeholder="Найти Мбаппе для коллекции"
            rows={2}
            className="w-full resize-none rounded-xl bg-black/30 px-3 py-2 text-sm text-ink-chalk placeholder:text-ink-mist-dim focus:outline-none focus:ring-1 focus:ring-accent"
            data-testid="notes-text"
          />
          <div className="flex items-center justify-between text-micro text-ink-mist">
            <span>🔔 Напомнить в Telegram</span>
            <span>{text.length}/{MAX_TEXT}</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {REMINDS.map((r) => (
              <button
                key={r.value}
                onClick={() => setRemind(r.value)}
                className={`rounded-lg py-1.5 text-micro font-semibold active:scale-95 ${
                  remind === r.value ? "bg-accent/20 text-accent-soft ring-1 ring-accent" : "bg-black/25 text-ink-mist"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {error && <p className="text-xs text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setWriting(false); setError(null); }} className="rounded-xl px-3 py-2 text-xs font-semibold text-ink-mist active:scale-95">
              Отмена
            </button>
            <button
              onClick={save}
              disabled={add.isPending}
              className="rounded-xl bg-accent px-4 py-2 text-xs font-bold text-bg-base active:scale-95 disabled:opacity-60"
              data-testid="notes-save"
            >
              {add.isPending ? "Сохраняем…" : "Сохранить"}
            </button>
          </div>
        </div>
      )}
      {!writing && error && <p className="mt-2 px-1 text-xs text-red-300">{error}</p>}

      {notes.length > 0 && (
        <ul className="mt-2 flex flex-col">
          {notes.map((n) => (
            <NoteRow
              key={n.id}
              note={n}
              onTick={() => tick.mutate(n)}
              onDelete={() => remove.mutate(n.id)}
              onOpen={() => {
                if (n.kind === "card") navigate("/collection?tab=album");
                else if (n.route) navigate(n.route);
              }}
            />
          ))}
        </ul>
      )}
      {(more > 0 || all) && data.notes.length > SHOWN && (
        <button onClick={() => setAll(!all)} className="mt-1 w-full py-1.5 text-xs font-semibold text-ink-mist active:scale-95">
          {all ? "Свернуть" : `Показать все (${data.notes.length})`}
        </button>
      )}
    </section>
  );
}

function remindLabel(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  const hm = at.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (at.toDateString() === now.toDateString()) return `сегодня в ${hm}`;
  if (at.toDateString() === tomorrow.toDateString()) return `завтра в ${hm}`;
  return at.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) + ` в ${hm}`;
}

function NoteRow({ note, onTick, onDelete, onOpen }: { note: Note; onTick: () => void; onDelete: () => void; onOpen: () => void }) {
  const linked = note.kind === "card" || !!note.route;
  return (
    <li className="flex items-start gap-2.5 border-t border-white/5 px-1 py-2 first:border-t-0" data-testid="note-row">
      <button
        onClick={onTick}
        aria-label={note.done ? "Вернуть в несделанные" : "Отметить сделанным"}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px] border-accent active:scale-90 ${note.done ? "bg-accent text-bg-base" : ""}`}
      >
        {note.done && <IconCheck size={13} />}
      </button>
      <button onClick={linked ? onOpen : onTick} className="min-w-0 flex-1 text-left">
        <p className={`text-sm leading-snug ${note.done ? "text-ink-mist line-through" : "text-ink-chalk"}`}>{note.text}</p>
        <span className="mt-0.5 flex flex-wrap gap-1">
          {note.found && <span className="rounded-md bg-accent-lime/15 px-1.5 text-micro font-semibold text-accent-lime">🎉 Карта у тебя</span>}
          {note.kind === "card" && !note.found && <span className="rounded-md bg-white/5 px-1.5 text-micro text-accent-soft">🃏 карта →</span>}
          {note.kind === "mode" && <span className="rounded-md bg-white/5 px-1.5 text-micro text-accent-soft">🎮 открыть →</span>}
          {note.remind_at && !note.done && (
            <span className="rounded-md bg-amber-400/10 px-1.5 text-micro text-amber-200">🔔 {remindLabel(note.remind_at)}</span>
          )}
        </span>
      </button>
      <button onClick={onDelete} aria-label="Удалить заметку" className="mt-0.5 shrink-0 p-0.5 text-ink-mist-dim active:scale-90">
        <IconClose size={14} />
      </button>
    </li>
  );
}
