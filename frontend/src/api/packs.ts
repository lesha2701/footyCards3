import { api } from "@/lib/api";
import type { Pack, PackBulkOpenResult, PackOpenResult, StarsInvoiceCreate, StarsInvoiceStatus } from "@/types";

export async function fetchPacks(): Promise<Pack[]> {
  const { data } = await api.get<Pack[]>("/packs");
  return data;
}

export async function openPack(
  packId: number, idempotencyKey: string, dailyOffer = false, focusCollectionId: number | null = null,
): Promise<PackOpenResult> {
  const { data } = await api.post<PackOpenResult>(`/packs/${packId}/open`, {
    idempotency_key: idempotencyKey,
    daily_offer: dailyOffer,
    focus_collection_id: focusCollectionId,
  });
  return data;
}

export interface DailyOffer {
  pack: Pack;
  discount_pct: number;
  price: number;
  claimed_today: boolean;
  ends_at: string;
}

/** Today's discounted pack (null when the offer is off). */
export async function fetchDailyOffer(): Promise<DailyOffer | null> {
  const { data } = await api.get<DailyOffer | null>("/packs/daily-offer");
  return data;
}

export interface PackHistoryItem {
  pack: Pack;
  opened_at: string;
  times_opened: number;
}

export async function fetchPackHistory(): Promise<PackHistoryItem[]> {
  const { data } = await api.get<PackHistoryItem[]>("/packs/history");
  return data;
}

export async function openPackBulk(
  packId: number, quantity: number, idempotencyKey: string, focusCollectionId: number | null = null,
): Promise<PackBulkOpenResult> {
  const { data } = await api.post<PackBulkOpenResult>(`/packs/${packId}/open-bulk`, {
    quantity, idempotency_key: idempotencyKey, focus_collection_id: focusCollectionId,
  });
  return data;
}

/** A collection the «Скаутский пак» can search; owned / total over the cards a pack drops. */
export interface FocusCollection {
  id: number;
  name: string;
  image_path: string | null;
  owned: number;
  total: number;
}

export async function fetchFocusCollections(packId: number): Promise<FocusCollection[]> {
  const { data } = await api.get<FocusCollection[]>(`/packs/${packId}/focus-collections`);
  return data;
}

export async function createStarsInvoice(packId: number, focusCollectionId: number | null = null): Promise<StarsInvoiceCreate> {
  const { data } = await api.post<StarsInvoiceCreate>(
    `/packs/${packId}/stars-invoice`, undefined,
    focusCollectionId != null ? { params: { focus_collection_id: focusCollectionId } } : undefined,
  );
  return data;
}

export async function fetchStarsInvoiceStatus(payloadToken: string): Promise<StarsInvoiceStatus> {
  const { data } = await api.get<StarsInvoiceStatus>(`/packs/stars-invoices/${payloadToken}`);
  return data;
}
