// tasks/locationTask.ts
// Registered at app root via import "@/tasks/locationTask" in _layout.tsx
// Runs in background even when incident-details screen is unmounted

import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { storage } from "@/utils/storage";

export const RESPONDER_LOCATION_TASK = "responder-location-task";
export const LOCATION_TASK_INCIDENT_KEY = "responder_active_incident_id";
export const LOCATION_TASK_TOKEN_KEY    = "responder_location_token";

TaskManager.defineTask(RESPONDER_LOCATION_TASK, async ({ data, error }: any) => {
  if (error) {
    console.error("[LocationTask] Error:", error.message);
    return;
  }
  if (!data) return;

  const { locations } = data as { locations: Location.LocationObject[] };
  const loc = locations?.[0];
  if (!loc) return;

  try {
    const incidentId = await AsyncStorage.getItem(LOCATION_TASK_INCIDENT_KEY);
    if (!incidentId) return;

    // Use storage utility — same key as the rest of the app
    const token = await storage.getAuthToken();
    if (!token) {
      console.warn("[LocationTask] No auth token");
      return;
    }

    await fetch("https://safechain.site/api/mobilee/incidents/update_location.php", {
      method:  "POST",
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${token}`,
      },
      body: JSON.stringify({
        incident_id: incidentId,
        latitude:    loc.coords.latitude,
        longitude:   loc.coords.longitude,
        heading:     loc.coords.heading  ?? null,
        speed:       loc.coords.speed    ?? null,
      }),
    });
  } catch (err) {
    console.warn("[LocationTask] Post failed:", err);
  }
});