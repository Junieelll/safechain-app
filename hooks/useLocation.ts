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

  constructor(q = 0.008, r = 3) {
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

  const latFilter      = useRef(new KalmanFilter(0.008, 3));
  const lonFilter      = useRef(new KalmanFilter(0.008, 3));
  const headingBuf     = useRef<number[]>([]);
  const compassHeading = useRef<number | null>(null); // from watchHeadingAsync
  const gpsHeading     = useRef<number | null>(null); // from watchPositionAsync
  const lastSpeed      = useRef<number>(0);
  const HEADING_N      = 5; // circular buffer size

  // Circular mean — correct for 0/360 wrap-around
  function circularMean(buf: number[]): number {
    let s = 0, c = 0;
    for (const h of buf) {
      s += Math.sin((h * Math.PI) / 180);
      c += Math.cos((h * Math.PI) / 180);
    }
    return ((Math.atan2(s / buf.length, c / buf.length) * 180) / Math.PI + 360) % 360;
  }

  function pushHeading(h: number): number {
    const buf = headingBuf.current;
    buf.push(h);
    if (buf.length > HEADING_N) buf.shift();
    return circularMean(buf);
  }

  // Pick the best heading source:
  // - When moving > 3 km/h: GPS heading is more reliable (velocity-based)
  // - When slow / stationary: compass heading is more reliable
  function bestHeading(): number | null {
    const speedKmh = lastSpeed.current * 3.6;
    if (speedKmh > 3 && gpsHeading.current != null && gpsHeading.current >= 0) {
      return pushHeading(gpsHeading.current);
    }
    if (compassHeading.current != null) {
      return pushHeading(compassHeading.current);
    }
    if (gpsHeading.current != null && gpsHeading.current >= 0) {
      return pushHeading(gpsHeading.current);
    }
    return null;
  }

  useEffect(() => {
    let positionSub: Location.LocationSubscription | null = null;
    let headingSub:  Location.LocationSubscription | null = null;

    (async () => {
      const { status: fg } = await Location.requestForegroundPermissionsAsync();
      if (fg !== "granted") {
        setState((prev) => ({ ...prev, loading: false, error: "Location permission denied" }));
        return;
      }

      await Location.requestBackgroundPermissionsAsync();

      const initial = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      });

      latFilter.current.reset(initial.coords.latitude);
      lonFilter.current.reset(initial.coords.longitude);

      setState({
        latitude:  initial.coords.latitude,
        longitude: initial.coords.longitude,
        heading:   initial.coords.heading ?? null,
        speed:     initial.coords.speed ?? null,
        error:     null,
        loading:   false,
      });

      // Watch compass heading separately — much more accurate for the dot arrow
      // than the GPS velocity-based heading, especially at low speeds
      headingSub = await Location.watchHeadingAsync((h) => {
        compassHeading.current = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      });

      // Watch position for lat/lon/speed/GPS heading
      positionSub = await Location.watchPositionAsync(
        {
          accuracy:         Location.Accuracy.BestForNavigation,
          timeInterval:     100,
          distanceInterval: 0,
        },
        (loc) => {
          const smoothLat = latFilter.current.filter(loc.coords.latitude);
          const smoothLon = lonFilter.current.filter(loc.coords.longitude);

          lastSpeed.current  = loc.coords.speed ?? 0;
          gpsHeading.current = loc.coords.heading ?? null;

          setState({
            latitude:  smoothLat,
            longitude: smoothLon,
            heading:   bestHeading(),
            speed:     loc.coords.speed ?? null,
            error:     null,
            loading:   false,
          });
        },
      );
    })();

    return () => {
      positionSub?.remove();
      headingSub?.remove();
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