// components/common/LocationTrackingGuard.tsx
// Mounted at app root. On boot, checks if responder was mid-incident
// (background task key still set) and restores tracking automatically.
//
// Background / foreground lifecycle:
//   app → background : pauseInterval()  — OS background task takes over
//   app → foreground : resumeInterval() — JS interval restarts for fast updates
//   app killed/reboot: restore()        — re-registers everything on next open

import { useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, AppStateStatus } from "react-native";
import { useAuthStore } from "@/store/authStore";
import {
  useLocationTrackingStore,
  checkAndRequestBackgroundLocation,
} from "@/store/locationTrackingStore";
import { useLocation } from "@/hooks/useLocation";
import { LOCATION_TASK_INCIDENT_KEY } from "@/tasks/locationTask";

export default function LocationTrackingGuard() {
  const { user } = useAuthStore();
  const { startTracking, pauseInterval, resumeInterval } =
    useLocationTrackingStore();
  const coords = useLocation();
  const coordsRef = useRef(coords);

  // Always keep coordsRef current so the store interval reads fresh values
  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  // ── On mount: prompt for background location + restore mid-incident ────────
  useEffect(() => {
    if (!user) return;

    const restore = async () => {
      // Ask for "Allow all the time" permission as soon as the user logs in.
      // This way the Alert appears at a natural moment (login) rather than
      // mid-incident when the responder is already busy.
      await checkAndRequestBackgroundLocation();

      const savedIncidentId = await AsyncStorage.getItem(
        LOCATION_TASK_INCIDENT_KEY,
      );
      // isTracking is read from the store directly here to avoid a stale
      // closure — getState() always returns the latest snapshot.
      const { isTracking } = useLocationTrackingStore.getState();
      if (savedIncidentId && !isTracking) {
        console.log("[Guard] Restoring location tracking for", savedIncidentId);
        startTracking(savedIncidentId, () => coordsRef.current);
      }
    };

    restore();
  }, [user]);

  // ── AppState listener: pause/resume interval across background↔foreground ─
  useEffect(() => {
    let previousState: AppStateStatus = AppState.currentState;

    const sub = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        // ── Going to background ──────────────────────────────────────────
        if (
          (previousState === "active" || previousState === "inactive") &&
          nextState === "background"
        ) {
          // Stop the JS interval — it can't run reliably in the background.
          // The OS location task (startLocationUpdatesAsync) takes over.
          pauseInterval();
        }

        // ── Returning to foreground ──────────────────────────────────────
        if (nextState === "active" && previousState !== "active") {
          const savedIncidentId = await AsyncStorage.getItem(
            LOCATION_TASK_INCIDENT_KEY,
          );

          // Always read fresh state — closures over isTracking go stale
          const { isTracking } = useLocationTrackingStore.getState();

          if (savedIncidentId) {
            if (!isTracking) {
              // App was killed and relaunched — fully restart tracking
              console.log("[Guard] App foregrounded — restarting tracking");
              startTracking(savedIncidentId, () => coordsRef.current);
            } else {
              // App was just backgrounded and came back — resume the interval
              console.log("[Guard] App foregrounded — resuming interval");
              resumeInterval();
            }
          }
        }

        previousState = nextState;
      },
    );

    return () => sub.remove();
    // No deps — this listener must never be torn down and re-created while
    // tracking is active, because that would miss the background transition.
  }, []);

  return null;
}