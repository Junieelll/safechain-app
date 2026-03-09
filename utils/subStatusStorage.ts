// utils/subStatusStorage.ts
// Persists responder sub-status per incident using AsyncStorage.
// Sub-status is UI-only (not in DB) so we keep it locally.

import AsyncStorage from "@react-native-async-storage/async-storage";

type SubStatus = "arrived" | "assessing" | "ready";

const key = (incidentId: string) => `sub_status:${incidentId}`;

export async function saveSubStatus(
  incidentId: string,
  status: SubStatus
): Promise<void> {
  try {
    await AsyncStorage.setItem(key(incidentId), status);
  } catch (err) {
    console.warn("[SubStatus] Failed to save:", err);
  }
}

export async function loadSubStatus(
  incidentId: string
): Promise<SubStatus | null> {
  try {
    const val = await AsyncStorage.getItem(key(incidentId));
    return (val as SubStatus) ?? null;
  } catch (err) {
    console.warn("[SubStatus] Failed to load:", err);
    return null;
  }
}

export async function clearSubStatus(incidentId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key(incidentId));
  } catch (err) {
    console.warn("[SubStatus] Failed to clear:", err);
  }
}

export const saveArrivedAt = async (incidentId: string, timestamp: string) => {
  await AsyncStorage.setItem(`arrived_at_${incidentId}`, timestamp);
};

export const loadArrivedAt = async (incidentId: string): Promise<string | null> => {
  return AsyncStorage.getItem(`arrived_at_${incidentId}`);
};

export const clearArrivedAt = async (incidentId: string) => {
  await AsyncStorage.removeItem(`arrived_at_${incidentId}`);
};