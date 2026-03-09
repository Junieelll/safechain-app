// hooks/useReverseGeocode.ts

import { useState, useEffect } from "react";

export function useReverseGeocode(
  lat: number | null,
  lon: number | null,
): string {
  const [address, setAddress] = useState<string>("Locating...");

  useEffect(() => {
    if (lat == null || lon == null) {
      setAddress("Location unavailable");
      return;
    }

    let cancelled = false;

    fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`,
      { headers: { "User-Agent": "SafeChain/1.0" } },
    )
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          const a = data.address ?? {};
          const parts = [
            a.road ?? a.pedestrian ?? a.path,
            a.suburb ?? a.village ?? a.neighbourhood ?? a.quarter,
            a.city ?? a.town ?? a.municipality,
          ].filter(Boolean);
          setAddress(
            parts.length > 0
              ? parts.join(", ")
              : `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setAddress(`${lat.toFixed(5)}, ${lon.toFixed(5)}`);
      });

    return () => {
      cancelled = true;
    };
  }, [lat, lon]);

  return address;
}
