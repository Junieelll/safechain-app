import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";

interface LocationState {
  latitude: number | null;
  longitude: number | null;
  heading: number | null;
  speed: number | null;
  error: string | null;
  loading: boolean;
}

class KalmanFilter {
  private q: number;
  private r: number;
  private p = 1;
  private x = 0;
  private initialized = false;

  constructor(q = 0.008, r = 12) {
    this.q = q;
    this.r = r;
  }

  filter(measurement: number): number {
    if (!this.initialized) {
      this.x = measurement;
      this.initialized = true;
      return measurement;
    }
    this.p += this.q;
    const k = this.p / (this.p + this.r);
    this.x += k * (measurement - this.x);
    this.p *= 1 - k;
    return this.x;
  }

  reset(value: number) {
    this.x = value;
    this.p = 1;
    this.initialized = true;
  }
}

export function useLocation() {
  const [state, setState] = useState<LocationState>({
    latitude: null,
    longitude: null,
    heading: null,
    speed: null,
    error: null,
    loading: true,
  });

  const latFilter = useRef(new KalmanFilter());
  const lonFilter = useRef(new KalmanFilter());

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;
    // Keep track of the last state we actually sent to React
    let lastReportedLat = 0;
    let lastReportedLon = 0;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: "Location permission denied",
        }));
        return;
      }

      const initial = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      });

      latFilter.current.reset(initial.coords.latitude);
      lonFilter.current.reset(initial.coords.longitude);

      lastReportedLat = initial.coords.latitude;
      lastReportedLon = initial.coords.longitude;

      setState({
        latitude: initial.coords.latitude,
        longitude: initial.coords.longitude,
        heading: initial.coords.heading ?? null,
        speed: initial.coords.speed ?? null,
        error: null,
        loading: false,
      });

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000, // Relax this to 1 second
          distanceInterval: 1, // Only fire if moved at least 1 meter
        },
        (loc) => {
          const smoothLat = latFilter.current.filter(loc.coords.latitude);
          const smoothLon = lonFilter.current.filter(loc.coords.longitude);

          // Calculate distance from the last time we updated React state
          const distanceMoved = getDistanceMeters(
            lastReportedLat,
            lastReportedLon,
            smoothLat,
            smoothLon,
          );

          // Only force a React re-render if they moved more than 0.5 meters
          // This stops GPS jitter from destroying your app performance when standing still
          if (distanceMoved > 0.3) {
            lastReportedLat = smoothLat;
            lastReportedLon = smoothLon;

            setState({
              latitude: smoothLat,
              longitude: smoothLon,
              heading: loc.coords.heading ?? null,
              speed: loc.coords.speed ?? null,
              error: null,
              loading: false,
            });
          }
        },
      );
    })();

    return () => {
      subscription?.remove();
    };
  }, []);

  return state;
}

export function getDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(deg: number): number {
  return deg * (Math.PI / 180);
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m away`;
  return `${(meters / 1000).toFixed(1)}km away`;
}

export function formatETA(meters: number): string {
  const SPEED_KMH = 40;
  const SPEED_MS = (SPEED_KMH * 1000) / 3600;
  const seconds = meters / SPEED_MS;
  const minutes = Math.ceil(seconds / 60);

  if (minutes < 1) return "< 1 min ETA";
  if (minutes >= 60) {
    const hrs = Math.floor(minutes / 60);
    const min = minutes % 60;
    return min > 0 ? `${hrs}h ${min}m ETA` : `${hrs}h ETA`;
  }
  return `${minutes} min ETA`;
}
