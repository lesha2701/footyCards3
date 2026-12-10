import { api } from "@/lib/api";

/** «Напомнить»: через час, вечером (19:00), завтра утром (10:00). */
export type NoteRemind = "none" | "hour" | "evening" | "tomorrow";

export interface Note {
  id: number;
  text: string;
  kind: "text" | "card" | "mode";
  player_id: number | null;
  player_rating: number | null;
  route: string | null;
  /** When the bot will remind (null once sent or never set). */
  remind_at: string | null;
  done: boolean;
  /** A card note that closed itself: the footballer arrived. */
  found: boolean;
  created_at: string;
}

export interface NoteList {
  notes: Note[];
  open_count: number;
  max_open: number;
}

export interface NoteCreate {
  text?: string;
  player_id?: number;
  route?: string;
  remind?: NoteRemind;
}

export async function fetchNotes(): Promise<NoteList> {
  const { data } = await api.get<NoteList>("/notes");
  return data;
}

export async function createNote(body: NoteCreate): Promise<Note> {
  const { data } = await api.post<Note>("/notes", body);
  return data;
}

export async function updateNote(id: number, body: { text?: string; done?: boolean; remind?: NoteRemind }): Promise<Note> {
  const { data } = await api.patch<Note>(`/notes/${id}`, body);
  return data;
}

export async function deleteNote(id: number): Promise<void> {
  await api.delete(`/notes/${id}`);
}
