import type { MyPlayerAppearance } from "@/api/myPlayer";
import { api } from "@/lib/api";
import type { ClubReward } from "@/types";

/** «Клубные матчи»: «Матч Академии» and «Матч сборных» against another club
 * (backend club_derby_service). */

export type ClubDerbyKind = "academy" | "team";

export interface DerbyPlayer {
  user_id?: number | null;
  owner?: string;
  name: string;
  rating: number;
  position: string | null;
  image?: string | null;
  label: string;
  kind?: string;
  id?: number;
  number?: number;
  appearance?: MyPlayerAppearance;
  accessory?: string | null;
  background?: string | null;
}

export interface DerbyEpisode {
  i: number;
  winner: "mine" | "rival";
  goal: boolean;
  scorer?: { name: string; owner?: string | null; user_id?: number | null } | null;
  taps_mine: number;
  taps_rival: number;
  bonus_mine: number;
  bonus_rival: number;
  /** XP a «Воспитанник» got for this duel (academy only). */
  xp_mine?: number | null;
  xp_rival?: number | null;
}

export interface DerbyCandidate {
  kind: "card" | "prospect";
  id: number;
  name: string;
  position: string;
  rating: number;
  image: string | null;
  label: string;
}

export interface ClubDerbyView {
  kind: ClubDerbyKind;
  title: string;
  exists: boolean;
  enabled?: boolean;
  id?: number;
  status?: "scheduled" | "finished" | "cancelled";
  my_user_id: number;
  kickoff_at: string;
  pair_at?: string;
  now: string;
  episode_seconds: number;
  tap_cap: number;
  tap_bonus_pct: number;
  /** «Матч Академии»: a «Воспитанник»'s duel XP — playing, winning, the owner's taps. */
  prospect_xp?: { play: number; win: number; taps: number };
  full_tappers: number;
  rewards: ClubReward[];
  prizes: { win: number; draw: number; lose: number };
  me: { club: string; rating: number };
  rival?: { name: string | null; is_npc: boolean; rating: number | null };
  score_mine?: number;
  score_rival?: number;
  episodes?: DerbyEpisode[];
  episodes_total?: number | null;
  current?: { i: number; starts_at: string; ends_at: string } | null;
  my_taps?: Record<string, number>;
  min_members?: number;
  /** «Матч Академии» */
  my_entry?: DerbyPlayer | null;
  my_lineup?: DerbyPlayer[];
  rival_entries?: number;
  pairs?: { mine: DerbyPlayer; rival: DerbyPlayer }[];
  candidates?: DerbyCandidate[];
  /** «Матч сборных» */
  lineup?: DerbyPlayer[];
  rival_lineup?: DerbyPlayer[];
  strength_mine?: number | null;
  strength_rival?: number | null;
  in_xi?: boolean;
  club_taps?: Record<string, number>;
}

export interface ClubDerbyOverview {
  matches: {
    kind: ClubDerbyKind;
    title: string;
    kickoff_at: string;
    exists: boolean;
    status?: string;
    rival?: string | null;
    score_mine?: number;
    score_rival?: number;
    my_entry?: boolean;
  }[];
  min_members: number;
  rewards: ClubReward[];
}

export interface DerbyTapResult {
  accepted: number;
  total: number;
  bonus_pct?: number;
  club_total?: number;
}

export async function fetchClubDerbyOverview(): Promise<ClubDerbyOverview> {
  return (await api.get<ClubDerbyOverview>("/clubs/me/derby")).data;
}

export async function fetchClubDerby(kind: ClubDerbyKind): Promise<ClubDerbyView> {
  return (await api.get<ClubDerbyView>(`/clubs/me/derby/${kind}`)).data;
}

export async function enterAcademyMatch(kind: string, id: number): Promise<ClubDerbyView> {
  return (await api.post<ClubDerbyView>("/clubs/me/derby/academy/entry", { kind, id })).data;
}

export async function tapClubDerby(kind: ClubDerbyKind, episode: number, taps: number): Promise<DerbyTapResult> {
  return (await api.post<DerbyTapResult>(`/clubs/me/derby/${kind}/tap`, { episode, taps })).data;
}
