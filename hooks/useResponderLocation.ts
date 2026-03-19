// hooks/useResponderLocation.ts
// Thin hook that delegates to the global locationTrackingStore.
// The store manages the interval at app level — survives screen navigation
// and phone screen off (background task handles that case).

import { useEffect, useRef } from "react";
import { useLocation } from "@/hooks/useLocation";
import { useLocationTrackingStore } from "@/store/locationTrackingStore";

interface UseResponderLocationOptions {
  incidentId: string;
  isResponding: boolean;
}

export function useResponderLocation({
  incidentId,
  isResponding,
}: UseResponderLocationOptions) {
  const { latitude, longitude, heading, speed } = useLocation();
  const { startTracking, stopTracking, activeIncidentId } =
    useLocationTrackingStore();

  // Keep a ref to latest coords so the store interval always reads fresh values
  // without needing to restart the interval on every coord change
  const coordsRef = useRef({ latitude, longitude, heading, speed });
  useEffect(() => {
    coordsRef.current = { latitude, longitude, heading, speed };
  }, [latitude, longitude, heading, speed]);

  useEffect(() => {
    if (isResponding && incidentId) {
      // Pass a getter so the store interval always reads latest coords
      startTracking(incidentId, () => coordsRef.current);
    } else if (!isResponding && activeIncidentId === incidentId) {
      // Only stop if THIS incident was the one being tracked
      stopTracking();
    }
    // Note: no cleanup on unmount — store keeps running across navigation
  }, [isResponding, incidentId]);
}