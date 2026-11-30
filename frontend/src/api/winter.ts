import { api } from "@/lib/api";
import type { WinterBuyResult, WinterDoorResult, WinterState } from "@/types";

export async function fetchWinter(): Promise<WinterState> {
  const { data } = await api.get<WinterState>("/winter");
  return data;
}

export async function openWinterDoor(n: number): Promise<WinterDoorResult> {
  const { data } = await api.post<WinterDoorResult>(`/winter/doors/${n}`);
  return data;
}

export async function buyWinterItem(code: string, idempotencyKey: string): Promise<WinterBuyResult> {
  const { data } = await api.post<WinterBuyResult>(`/winter/shop/${code}`, { idempotency_key: idempotencyKey });
  return data;
}
