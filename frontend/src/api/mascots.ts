import { api } from "@/lib/api";
import type { Rarity, StarsInvoiceCreate } from "@/types";

/** «Талисманы» (backend services/mascot_service.py). */
export interface MascotWorn {
  slot: string;
  id: number;
  name: string;
  emoji: string;
  image_path: string | null;
}

export type MascotMood = "happy" | "ok" | "sad";

export interface Mascot {
  /** user_mascot id */
  id: number;
  species_id: number;
  /** Nickname, or the species name. */
  name: string;
  nickname: string | null;
  species_name: string;
  emoji: string;
  image_path: string | null;
  rarity: Rarity;
  bonus_pct: number;
  level: number;
  max_level: number;
  is_max_level: boolean;
  xp: number;
  xp_to_next: number;
  total_xp: number;
  mood: MascotMood;
  mood_label: string;
  is_active: boolean;
  serial_number: number | null;
  max_supply: number | null;
  outfit: MascotWorn[];
  care_coins: number;
}

export interface MascotSpecies {
  id: number;
  name: string;
  description: string;
  emoji: string;
  image_path: string | null;
  rarity: Rarity;
  is_starter: boolean;
  coins_price: number;
  stars_price: number;
  bonus_pct: number;
  max_supply: number | null;
  sold_count: number;
  sold_out: boolean;
  owned: boolean;
}

export interface MascotFood {
  id: number;
  name: string;
  description: string;
  emoji: string;
  image_path: string | null;
  xp: number;
  coins_price: number;
  stars_price: number;
}

export interface MascotOutfit {
  id: number;
  name: string;
  description: string;
  emoji: string;
  image_path: string | null;
  slot: string;
  slot_label: string;
  rarity: Rarity;
  coins_price: number;
  stars_price: number;
  max_supply: number | null;
  sold_count: number;
  sold_out: boolean;
  owned: boolean;
  serial_number: number | null;
}

export interface MascotView {
  enabled: boolean;
  active: Mascot | null;
  mascots: Mascot[];
  can_pick_starter: boolean;
  species: MascotSpecies[];
  foods: MascotFood[];
  outfits: MascotOutfit[];
  slots: { code: string; label: string }[];
  care: { cared_today: boolean; xp: number; coins: number };
  growth: { login_xp: number; game_xp: number; games_daily_cap: number; games_today: number };
  coin_feeds_left: number;
  balance: number;
  new_balance?: number;
  cared_coins?: number;
  cared_xp?: number;
  fed_xp?: number;
  levels_gained?: number;
}

export interface PublicMascotView {
  enabled: boolean;
  active: Mascot | null;
  count: number;
}

export async function fetchMascots(): Promise<MascotView> {
  const { data } = await api.get<MascotView>("/mascots");
  return data;
}

export async function fetchPublicMascot(userId: number): Promise<PublicMascotView> {
  const { data } = await api.get<PublicMascotView>(`/mascots/users/${userId}`);
  return data;
}

export async function pickStarterMascot(speciesId: number): Promise<MascotView> {
  const { data } = await api.post<MascotView>("/mascots/starter", { species_id: speciesId });
  return data;
}

export async function buyMascotSpecies(speciesId: number): Promise<MascotView> {
  const { data } = await api.post<MascotView>(`/mascots/species/${speciesId}/buy`);
  return data;
}

export async function setActiveMascot(userMascotId: number): Promise<MascotView> {
  const { data } = await api.post<MascotView>("/mascots/active", { user_mascot_id: userMascotId });
  return data;
}

export async function renameMascot(userMascotId: number, nickname: string | null): Promise<MascotView> {
  const { data } = await api.post<MascotView>(`/mascots/${userMascotId}/rename`, { nickname });
  return data;
}

export async function careForMascot(): Promise<MascotView> {
  const { data } = await api.post<MascotView>("/mascots/care");
  return data;
}

export async function feedMascot(foodId: number, idempotencyKey: string): Promise<MascotView> {
  const { data } = await api.post<MascotView>("/mascots/feed", { food_id: foodId, idempotency_key: idempotencyKey });
  return data;
}

export async function buyMascotOutfit(outfitId: number): Promise<MascotView> {
  const { data } = await api.post<MascotView>(`/mascots/outfits/${outfitId}/buy`);
  return data;
}

export async function equipMascotOutfit(userMascotId: number, slot: string, outfitId: number | null): Promise<MascotView> {
  const { data } = await api.post<MascotView>(`/mascots/${userMascotId}/equip`, { slot, outfit_id: outfitId });
  return data;
}

export async function createMascotStarsInvoice(kind: "species" | "food" | "outfit", itemId: number): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>("/mascots/stars-invoice", { kind, item_id: itemId });
  return data;
}
