// store/locationTrackingStore.ts

import { create } from "zustand";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert, AppState, Linking, Platform } from "react-native";
import { storage } from "@/utils/storage";
import {
  RESPONDER_LOCATION_TASK,
  LOCATION_TASK_INCIDENT_KEY,
} from "@/tasks/locationTask";

const PUSH_INTERVAL_MS = 1_000;

interface LocationTrackingState {
  isTracking: boolean;
  activeIncidentId: string | null;
  // intervalId is kept outside Zustand state to avoid re-render loops
  // when it is cleared/recreated on background↔foreground transitions.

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

  /** Called by LocationTrackingGuard when the app goes to background.
   *  Clears the JS interval — the OS background task takes over. */
  pauseInterval: () => void;

  /** Called by LocationTrackingGuard when the app returns to foreground.
   *  Restarts the JS interval so updates go back to 1 s. */
  resumeInterval: () => void;
}

// ── Keep the interval ID in a plain module-level variable so we can
//    clear/restart it without triggering Zustand re-renders. ────────────────
let _intervalId: ReturnType<typeof setInterval> | null = null;
let _getCoords: (() => {
  latitude: number | null;
  longitude: number | null;
  heading: number | null;
  speed: number | null;
}) | null = null;

function _startInterval(incidentId: string) {
  if (_intervalId) clearInterval(_intervalId);

  let tickCount = 0;
  _intervalId = setInterval(async () => {
    if (!_getCoords) return;
    const { latitude, longitude, heading, speed } = _getCoords();

    if (tickCount < 5) {
      console.log(
        `[LocationStore] Tick #${tickCount} lat=${latitude} lon=${longitude}`,
      );
      tickCount++;
    }

    if (latitude == null || longitude == null) return;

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
            speed: speed ?? null,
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
}

function _stopInterval() {
  if (_intervalId) {
    clearInterval(_intervalId);
    _intervalId = null;
  }
}

// ── Store ──────────────────────────────────────────────────────────────────
export const useLocationTrackingStore = create<LocationTrackingState>(
  (set, get) => ({
    isTracking: false,
    activeIncidentId: null,

    startTracking: (incidentId, getCoords) => {
      const { isTracking, activeIncidentId } = get();

      if (isTracking && activeIncidentId === incidentId && _intervalId) {
        console.log("[LocationStore] Already tracking", incidentId);
        return;
      }

      console.log("[LocationStore] Starting tracking for", incidentId);

      // Always update the coords getter so the interval uses fresh coords
      // even when startTracking is called again after a foreground restore.
      _getCoords = getCoords;

      // Persist incident ID for background task
      AsyncStorage.setItem(LOCATION_TASK_INCIDENT_KEY, incidentId);

      // Start OS background task (survives screen-off / app kill)
      startBackgroundTask();

      // Only start the JS interval if the app is currently in the foreground.
      // If we are already backgrounded this call came from the Guard's
      // AppState restore — the background task is already handling updates.
      if (AppState.currentState === "active") {
        _startInterval(incidentId);
      }

      set({ isTracking: true, activeIncidentId: incidentId });
    },

    stopTracking: () => {
      _stopInterval();
      _getCoords = null;

      AsyncStorage.removeItem(LOCATION_TASK_INCIDENT_KEY);
      stopBackgroundTask();

      set({ isTracking: false, activeIncidentId: null });
      console.log("[LocationStore] Tracking stopped");
    },

    pauseInterval: () => {
      // App went to background — kill the JS interval.
      // The OS background task keeps posting location updates.
      _stopInterval();
      console.log("[LocationStore] Interval paused (app backgrounded)");
    },

    resumeInterval: () => {
      // App returned to foreground — restart the fast 1 s JS interval.
      const { isTracking, activeIncidentId } = get();
      if (isTracking && activeIncidentId && _getCoords) {
        _startInterval(activeIncidentId);
        console.log("[LocationStore] Interval resumed (app foregrounded)");
      }
    },
  }),
);

// ── Permission helper (call this before / at tracking start) ──────────────
/**
 * Checks whether background location is fully granted ("Allow all the time").
 * If not, first tries to request it; if still denied, shows an Alert that
 * opens the system app-settings screen so the user can fix it manually.
 *
 * Returns true if permission is granted after the check.
 */
export async function checkAndRequestBackgroundLocation(): Promise<boolean> {
  // 1. Check current status
  const { status } = await Location.getBackgroundPermissionsAsync();
  if (status === "granted") return true;

  // 2. Try to request it (works the first time on Android / iOS)
  const { status: requested } =
    await Location.requestBackgroundPermissionsAsync();
  if (requested === "granted") return true;

  // 3. Still not granted — show a clear, actionable alert
  const isAndroid = Platform.OS === "android";
  Alert.alert(
    "Background Location Required",
    isAndroid
      ? 'SafeChain needs your location even when the app is in the background.\n\nTap "Open Settings", then go to Permissions → Location and select "Allow all the time".'
      : 'SafeChain needs your location even when the app is in the background.\n\nTap "Open Settings", then set Location Access to "Always".',
    [
      { text: "Not Now", style: "cancel" },
      {
        text: "Open Settings",
        onPress: () => Linking.openSettings(),
      },
    ],
    { cancelable: false },
  );

  return false;
}

// ── Background task helpers ────────────────────────────────────────────────
async function startBackgroundTask() {
  try {
    const granted = await checkAndRequestBackgroundLocation();
    if (!granted) {
      console.warn(
        '[LocationStore] Background location not granted — ' +
        'user must choose "Allow all the time" in system settings',
      );
      return;
    }

    // Always stop first if already registered.
    // On Android, killing the app stops the foreground service but
    // expo-task-manager's internal registry still reports the task as
    // registered — so if we skip re-starting, the foreground service
    // notification never reappears and Android eventually throttles updates.
    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      RESPONDER_LOCATION_TASK,
    );
    if (isRegistered) {
      await Location.stopLocationUpdatesAsync(RESPONDER_LOCATION_TASK);
      console.log("[LocationStore] Background task stopped for restart ♻️");
    }

    await Location.startLocationUpdatesAsync(RESPONDER_LOCATION_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 1000,
      distanceInterval: 0,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "SafeChain Active",
        notificationBody:
          "Sharing your location while responding to an incident",
        notificationColor: "#27C291",
      },
    });
    console.log("[LocationStore] Background task started ✅");
  } catch (err) {
    console.error("[LocationStore] Background task error:", err);
  }
}

async function stopBackgroundTask() {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      RESPONDER_LOCATION_TASK,
    );
    if (isRegistered) {
      await Location.stopLocationUpdatesAsync(RESPONDER_LOCATION_TASK);
      console.log("[LocationStore] Background task stopped ✅");
    }
  } catch (err) {
    console.error("[LocationStore] Stop background task error:", err);
  }
}