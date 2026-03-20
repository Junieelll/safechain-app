import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { Accelerometer, Barometer, Gyroscope } from "expo-sensors";

// ─── GraphHopper config (loaded from secrets at build time or passed in) ──────
const GH_API_KEY = "ac4ca203-9630-47b1-aeb4-8d4447587100";
const GH_SNAP_URL = `https://graphhopper.com/api/1/nearest?key=${GH_API_KEY}`;

interface LocationState {
  latitude: number | null;
  longitude: number | null;
  heading: number | null;
  speed: number | null;       // always Strava-style computed, m/s
  altitude: number | null;    // barometer-fused
  accuracy: number | null;
  error: string | null;
  loading: boolean;
}

// ── Kalman filter ──────────────────────────────────────────────────────────────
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

// ── Low-pass filter for accelerometer ─────────────────────────────────────────
// Removes gravity component; what remains is linear acceleration
function lowPass(curr: number, prev: number, alpha = 0.15): number {
  return alpha * curr + (1 - alpha) * prev;
}

export function useLocation(options?: { isNavigating?: boolean }) {
  const isNavigating = options?.isNavigating ?? false;
  const [state, setState] = useState<LocationState>({
    latitude: null,
    longitude: null,
    heading: null,
    speed: null,
    altitude: null,
    accuracy: null,
    error: null,
    loading: true,
  });

  const latFilter      = useRef(new KalmanFilter(0.008, 3));
  const lonFilter      = useRef(new KalmanFilter(0.008, 3));
  const headingBuf     = useRef<number[]>([]);
  const compassHeading = useRef<number | null>(null);
  const gpsHeading     = useRef<number | null>(null);
  const lastSpeed      = useRef<number>(0);
  const HEADING_N      = 5;

  // ── Gyroscope heading fusion ─────────────────────────────────────────────────
  // Gyro gives angular velocity (rad/s). We integrate it over time to get
  // relative heading change. This is the most responsive source during turns —
  // compass lags and GPS heading only updates on movement.
  const gyroZ          = useRef<number>(0);   // angular velocity around Z axis
  const gyroHeading    = useRef<number | null>(null);
  const lastGyroTime   = useRef<number>(0);

  // ── Dead reckoning ───────────────────────────────────────────────────────────
  // When GPS accuracy drops > 30m (buildings, tunnels), we estimate position
  // using last known speed + heading + elapsed time. Like Waze in tunnels.
  const lastGoodLat    = useRef<number | null>(null);
  const lastGoodLon    = useRef<number | null>(null);
  const lastGoodTime   = useRef<number>(0);
  const drActive       = useRef<boolean>(false);
  const drIntervalRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastHeadingRef_DR = useRef<number | null>(null); // heading used by dead reckoning

  // ── Strava-style speed computation ──────────────────────────────────────────
  // We keep a rolling window of (lat, lon, timestamp) samples and compute
  // speed as distance / time over the window, just like Strava/Garmin do.
  // This is far more accurate than coord.speed on Android which is often stale.
  const SPEED_WINDOW   = 3;   // number of samples in the rolling window
  const speedBuf       = useRef<{ lat: number; lon: number; ts: number }[]>([]);

  function computeSpeed(lat: number, lon: number, ts: number): number {
    const buf = speedBuf.current;
    buf.push({ lat, lon, ts });
    if (buf.length > SPEED_WINDOW) buf.shift();
    if (buf.length < 2) return lastSpeed.current;

    const oldest = buf[0], newest = buf[buf.length - 1];
    const timeDiff = (newest.ts - oldest.ts) / 1000; // seconds
    if (timeDiff <= 0) return lastSpeed.current;

    const dist = haversineRaw(oldest.lat, oldest.lon, newest.lat, newest.lon);
    const speed = dist / timeDiff; // m/s
    return speed;
  }

  // ── Barometer altitude fusion ────────────────────────────────────────────────
  const baroAltitude = useRef<number | null>(null);

  // ── Accelerometer: detect if the user is stationary ─────────────────────────
  // Prevents "GPS drift speed" while standing still — a common annoyance.
  const gravX = useRef(0), gravY = useRef(0), gravZ = useRef(0);
  const isStationary = useRef(false);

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

  function bestHeading(): number | null {
    const speedKmh = lastSpeed.current * 3.6;

    // While moving fast: blend GPS heading + gyro integration (most accurate)
    if (speedKmh > 3) {
      if (gyroHeading.current != null) return pushHeading(gyroHeading.current);
      if (gpsHeading.current != null && gpsHeading.current >= 0) return pushHeading(gpsHeading.current);
    }
    // Stationary / slow: compass is most reliable (gyro drifts, GPS is stale)
    if (compassHeading.current != null) return pushHeading(compassHeading.current);
    if (gyroHeading.current != null)    return pushHeading(gyroHeading.current);
    if (gpsHeading.current != null && gpsHeading.current >= 0) return pushHeading(gpsHeading.current);
    return null;
  }

  useEffect(() => {
    let positionSub: Location.LocationSubscription | null = null;
    let headingSub:  Location.LocationSubscription | null = null;
    let accelSub:    ReturnType<typeof Accelerometer.addListener> | null = null;
    let baroSub:     ReturnType<typeof Barometer.addListener> | null = null;
    let gyroSub:     ReturnType<typeof Gyroscope.addListener> | null = null;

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
        altitude:  initial.coords.altitude ?? null,
        accuracy:  initial.coords.accuracy ?? null,
        error:     null,
        loading:   false,
      });

      // ── Accelerometer: stationary detection ─────────────────────────────────
      // Uses low-pass to isolate gravity, then checks linear accel magnitude.
      Accelerometer.setUpdateInterval(200);
      accelSub = Accelerometer.addListener(({ x, y, z }) => {
        gravX.current = lowPass(x, gravX.current);
        gravY.current = lowPass(y, gravY.current);
        gravZ.current = lowPass(z, gravZ.current);

        const linX = x - gravX.current;
        const linY = y - gravY.current;
        const linZ = z - gravZ.current;
        const mag = Math.sqrt(linX * linX + linY * linY + linZ * linZ);

        // If linear accel < 0.15 m/s² for this interval, device is stationary
        isStationary.current = mag < 0.15;
      });

      // ── Barometer: more accurate altitude than GPS ────────────────────────────
      // Sea-level pressure assumed 1013.25 hPa (standard). For a responder
      // context this is sufficient; a real weather API call could improve it.
      Barometer.setUpdateInterval(2000);
      baroSub = Barometer.addListener(({ pressure }) => {
        // International barometric formula
        baroAltitude.current = 44330 * (1 - Math.pow(pressure / 1013.25, 1 / 5.255));
      });

      // ── Gyroscope: heading integration ──────────────────────────────────────
      // We only run gyro when navigating to save battery.
      // Gyro Z = rotation around vertical axis (yaw = heading change).
      // Negative on Android = clockwise, so we negate it.
      if (isNavigating) {
        Gyroscope.setUpdateInterval(100);
        gyroSub = Gyroscope.addListener(({ z }) => {
          gyroZ.current = z;
          const now = Date.now();
          if (lastGyroTime.current > 0 && compassHeading.current != null) {
            const dt = (now - lastGyroTime.current) / 1000; // seconds
            // Integrate angular velocity. Negate z because device convention.
            // Clamp dt to avoid huge jumps on first tick or after suspend.
            const safeDt = Math.min(dt, 0.2);
            const deltaRad = -z * safeDt;
            const deltaDeg = (deltaRad * 180) / Math.PI;
            gyroHeading.current = ((compassHeading.current + deltaDeg) % 360 + 360) % 360;
          }
          lastGyroTime.current = now;
        });
      }

      // ── Dead reckoning interval ──────────────────────────────────────────────
      // Every 500ms: if GPS accuracy is poor and we're navigating, project
      // position forward using last known speed + heading. Stops when GPS
      // recovers (accuracy < 30m) or we're not navigating.
      if (isNavigating) {
        drIntervalRef.current = setInterval(() => {
          if (!drActive.current) return;
          if (lastGoodLat.current == null || lastGoodLon.current == null) return;
          const elapsed = (Date.now() - lastGoodTime.current) / 1000; // seconds
          if (elapsed > 30) return; // don't DR for more than 30s — too inaccurate

          const speed   = lastSpeed.current;   // m/s
          const heading = lastHeadingRef_DR.current;
          if (speed < 0.5 || heading == null) return; // stationary — don't move

          // Project forward: lat += (speed * cos(bearing)) / R, lon similarly
          const R = 6371000;
          const bearingRad = (heading * Math.PI) / 180;
          const dist = speed * 0.5; // distance in 500ms
          const newLat = lastGoodLat.current + (dist * Math.cos(bearingRad)) / R * (180 / Math.PI);
          const newLon = lastGoodLon.current + (dist * Math.sin(bearingRad)) / (R * Math.cos(lastGoodLat.current * Math.PI / 180)) * (180 / Math.PI);

          lastGoodLat.current = newLat;
          lastGoodLon.current = newLon;

          setState((prev) => ({
            ...prev,
            latitude:  newLat,
            longitude: newLon,
          }));
        }, 500);
      }

      // ── Compass heading ──────────────────────────────────────────────────────
      headingSub = await Location.watchHeadingAsync((h) => {
        compassHeading.current = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      });

      // ── Position watch ───────────────────────────────────────────────────────
      positionSub = await Location.watchPositionAsync(
        {
          accuracy:         Location.Accuracy.BestForNavigation,
          timeInterval:     100,
          distanceInterval: 0,
        },
        (loc) => {
          const smoothLat = latFilter.current.filter(loc.coords.latitude);
          const smoothLon = lonFilter.current.filter(loc.coords.longitude);

          gpsHeading.current = loc.coords.heading ?? null;

          // ── Strava-style speed ──────────────────────────────────────────────
          const now = Date.now();
          let computedSpeed = computeSpeed(smoothLat, smoothLon, now);

          // If accelerometer says stationary, clamp speed to 0
          if (isStationary.current) computedSpeed = 0;

          lastSpeed.current = computedSpeed;

          // ── Dead reckoning: track GPS quality ──────────────────────────────
          const accuracy = loc.coords.accuracy ?? 999;
          if (accuracy < 30) {
            // Good GPS — update anchor and disable DR
            lastGoodLat.current  = smoothLat;
            lastGoodLon.current  = smoothLon;
            lastGoodTime.current = now;
            drActive.current     = false;
          } else if (isNavigating) {
            // Poor GPS while navigating — activate dead reckoning
            drActive.current = true;
          }

          // Keep DR heading in sync with best heading
          const heading = bestHeading();
          lastHeadingRef_DR.current = heading;

          setState({
            latitude:  drActive.current ? (lastGoodLat.current ?? smoothLat) : smoothLat,
            longitude: drActive.current ? (lastGoodLon.current ?? smoothLon) : smoothLon,
            heading,
            speed:     computedSpeed,
            altitude:  baroAltitude.current ?? loc.coords.altitude ?? null,
            accuracy,
            error:     null,
            loading:   false,
          });
        },
      );
    })();

    return () => {
      positionSub?.remove();
      headingSub?.remove();
      accelSub?.remove();
      baroSub?.remove();
      gyroSub?.remove();
      if (drIntervalRef.current) clearInterval(drIntervalRef.current);
    };
  }, []);

  return state;
}

// ── GraphHopper nearest-road snap ─────────────────────────────────────────────
// Call this when you want to snap a coordinate to the nearest road.
// Used in CorroboratorsMapModal for rerouting origin.
export async function snapToRoad(lat: number, lon: number): Promise<{ lat: number; lon: number } | null> {
  try {
    const url = `${GH_SNAP_URL}&point=${lat},${lon}&vehicle=car`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const snapped = json?.coordinates?.[0];
    if (!snapped) return null;
    return { lat: snapped[1], lon: snapped[0] };
  } catch {
    return null;
  }
}

// ── Haversine (internal, no export needed) ────────────────────────────────────
function haversineRaw(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

// ── Public helpers (re-exported for CorroboratorsMapModal) ────────────────────
export function getDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return haversineRaw(lat1, lon1, lat2, lon2);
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