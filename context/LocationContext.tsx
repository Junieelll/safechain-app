// context/LocationContext.tsx

import { createContext, useContext, ReactNode } from "react";
import { useLocation } from "@/hooks/useLocation";

interface LocationContextValue {
  latitude: number | null;
  longitude: number | null;
  error: string | null;
  loading: boolean;
}

const LocationContext = createContext<LocationContextValue>({
  latitude: null,
  longitude: null,
  error: null,
  loading: true,
});

export function LocationProvider({ children }: { children: ReactNode }) {
  const location = useLocation(); // single instance, starts immediately
  return (
    <LocationContext.Provider value={location}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationContext() {
  return useContext(LocationContext);
}