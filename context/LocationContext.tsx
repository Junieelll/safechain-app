// context/LocationContext.tsx
//
// WHY we don't use useLocation() here:
// useLocation() starts watchPositionAsync + DeviceMotion + Accelerometer + Barometer.
// CorroboratorsMapModal also calls useLocation() internally for navigation.
// Two concurrent watchPositionAsync subscriptions on the same device fight over
// GPS ticks, corrupt each other's Kalman filter state, and cause the speed/heading
// bugs (jumping speed, dot cutting corners, heading lag).
//
// This context only needs lat/lon for distance badges and the Google Maps link
// in incident-details. It does NOT need heading, speed, or sensor fusion.
// So we use a plain watchPositionAsync here at low frequency so it doesn't
// interfere with the modal's full-fidelity navigation hook.

import { createContext, useContext, ReactNode, useEffect, useState } from "react";
import * as Location from "expo-location";

interface LocationContextValue {
  latitude:  number | null;
  longitude: number | null;
  error:     string | null;
  loading:   boolean;
}

const LocationContext = createContext<LocationContextValue>({
  latitude:  null,
  longitude: null,
  error:     null,
  loading:   true,
});

export function LocationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LocationContextValue>({
    latitude:  null,
    longitude: null,
    error:     null,
    loading:   true,
  });

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setState({ latitude: null, longitude: null, error: "Permission denied", loading: false });
        return;
      }

      // Fast first fix so distance badges show immediately
      const initial = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }).catch(() => null);

      if (initial) {
        setState({
          latitude:  initial.coords.latitude,
          longitude: initial.coords.longitude,
          error:     null,
          loading:   false,
        });
      }

      // Low-frequency watch: 2s / 10m.
      // This gives the rest of the app a fresh-enough position without
      // competing with the modal's 100ms GPS subscription.
      sub = await Location.watchPositionAsync(
        {
          accuracy:         Location.Accuracy.Balanced,
          timeInterval:     2000,
          distanceInterval: 10,
        },
        (loc) => {
          setState({
            latitude:  loc.coords.latitude,
            longitude: loc.coords.longitude,
            error:     null,
            loading:   false,
          });
        },
      );
    })();

    return () => { sub?.remove(); };
  }, []);

  return (
    <LocationContext.Provider value={state}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationContext() {
  return useContext(LocationContext);
}