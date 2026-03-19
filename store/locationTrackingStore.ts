// store/locationTrackingStore.ts

import { create } from "zustand";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { storage } from "@/utils/storage";
import {
  RESPONDER_LOCATION_TASK,
  LOCATION_TASK_INCIDENT_KEY,
} from "@/tasks/locationTask";

const PUSH_INTERVAL_MS = 1_000;

interface LocationTrackingState {
  isTracking: boolean;
  activeIncidentId: string | null;
  intervalId: ReturnType<typeof setInterval> | null;

  startTracking: (
    incidentId: string,
    getCoords: () => {
      latitude: number | null;
      longitude: number | null;
      heading: number | null;
      speed: number | null;
    },
  ) => void;
  stopTracking: () => void;
}

export const useLocationTrackingStore = create<LocationTrackingState>(
  (set, get) => ({
    isTracking: false,
    activeIncidentId: null,
    intervalId: null,

    startTracking: (incidentId, getCoords) => {
      const { isTracking, activeIncidentId, intervalId } = get();

      if (isTracking && activeIncidentId === incidentId) {
        console.log("[LocationStore] Already tracking", incidentId);
        return;
      }

      if (intervalId) clearInterval(intervalId);

      console.log("[LocationStore] Starting tracking for", incidentId);

      // Persist incident ID for background task
      AsyncStorage.setItem(LOCATION_TASK_INCIDENT_KEY, incidentId);

      // Start background OS task
      startBackgroundTask();

      let tickCount = 0;
      const newIntervalId = setInterval(async () => {
        const { latitude, longitude, heading, speed } = getCoords();

        if (tickCount < 5) {
          console.log(`[LocationStore] Tick #${tickCount} lat=${latitude} lon=${longitude}`);
          tickCount++;
        }

        if (latitude == null || longitude == null) return;

        // Use storage utility — reads from STORAGE_KEYS.AUTH_TOKEN directly
        const token = await storage.getAuthToken();
        if (!token) {
          if (tickCount <= 5) console.warn("[LocationStore] No auth token found");
          return;
        }

        try {
          const res = await fetch(
            "https://safechain.site/api/mobilee/incidents/update_location.php",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                incident_id: incidentId,
                latitude,
                longitude,
                heading: heading ?? null,
                speed:   speed   ?? null,
              }),
            },
          );

          if (tickCount <= 6) {
            const json = await res.clone().json().catch(() => null);
            console.log("[LocationStore] Response:", res.status, json);
          }
        } catch (err) {
          console.warn("[LocationStore] POST failed:", err);
        }
      }, PUSH_INTERVAL_MS);

      set({ isTracking: true, activeIncidentId: incidentId, intervalId: newIntervalId });
    },

    stopTracking: () => {
      const { intervalId } = get();
      if (intervalId) clearInterval(intervalId);

      AsyncStorage.removeItem(LOCATION_TASK_INCIDENT_KEY);
      stopBackgroundTask();

      set({ isTracking: false, activeIncidentId: null, intervalId: null });
      console.log("[LocationStore] Tracking stopped");
    },
  }),
);

async function startBackgroundTask() {
  try {
    const { status } = await Location.getBackgroundPermissionsAsync();
    console.log("[LocationStore] Background permission:", status);
    if (status !== "granted") return;

    const isRegistered = await TaskManager.isTaskRegisteredAsync(RESPONDER_LOCATION_TASK);
    if (!isRegistered) {
      await Location.startLocationUpdatesAsync(RESPONDER_LOCATION_TASK, {
        accuracy:                         Location.Accuracy.BestForNavigation,
        timeInterval:                     1000,
        distanceInterval:                 0,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: "SafeChain Active",
          notificationBody:  "Sharing your location while responding to an incident",
          notificationColor: "#27C291",
        },
      });
      console.log("[LocationStore] Background task started ✅");
    } else {
      console.log("[LocationStore] Background task already running ✅");
    }
  } catch (err) {
    console.error("[LocationStore] Background task error:", err);
  }
}

async function stopBackgroundTask() {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(RESPONDER_LOCATION_TASK);
    if (isRegistered) {
      await Location.stopLocationUpdatesAsync(RESPONDER_LOCATION_TASK);
      console.log("[LocationStore] Background task stopped ✅");
    }
  } catch (err) {
    console.error("[LocationStore] Stop background task error:", err);
  }
}