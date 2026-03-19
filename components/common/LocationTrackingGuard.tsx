// components/common/LocationTrackingGuard.tsx
// Mounted at app root. On boot, checks if responder was mid-incident
// (background task key still set) and restores tracking automatically.

import { useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { useAuthStore } from "@/store/authStore";
import { useLocationTrackingStore } from "@/store/locationTrackingStore";
import { useLocation } from "@/hooks/useLocation";
import { LOCATION_TASK_INCIDENT_KEY } from "@/tasks/locationTask";

export default function LocationTrackingGuard() {
  const { user } = useAuthStore();
  const { startTracking, stopTracking, isTracking } = useLocationTrackingStore();
  const coords = useLocation();
  const coordsRef = useRef(coords);

  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  // On mount — restore tracking if it was active before app restart
  useEffect(() => {
    if (!user) return;

    const restore = async () => {
      const savedIncidentId = await AsyncStorage.getItem(
        LOCATION_TASK_INCIDENT_KEY,
      );
      if (savedIncidentId && !isTracking) {
        console.log(
          "[Guard] Restoring location tracking for",
          savedIncidentId,
        );
        startTracking(savedIncidentId, () => coordsRef.current);
      }
    };

    restore();
  }, [user]);

  // On app foreground — ensure interval is running (it stops when backgrounded)
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "active") {
        const savedIncidentId = await AsyncStorage.getItem(
          LOCATION_TASK_INCIDENT_KEY,
        );
        if (savedIncidentId && !isTracking) {
          console.log("[Guard] App foregrounded — resuming tracking");
          startTracking(savedIncidentId, () => coordsRef.current);
        }
      }
    });
    return () => sub.remove();
  }, [isTracking]);

  return null; // renders nothing
}