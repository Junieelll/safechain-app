import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { Accelerometer, Barometer, DeviceMotion } from "expo-sensors";
import * as Device from "expo-device";

// ── Device tier detection ─────────────────────────────────────────────────────
// Picks DeviceMotion interval based on device capability so compass mode
// is smooth on high-end phones without dropping frames on budget ones.
//
//  High   (≥6GB RAM or iOS)  → 16ms  (~60Hz) — flagship Android / all iPhone
//  Medium (4–5GB RAM)        → 33ms  (~30Hz) — mid-range Android
//  Low    (<4GB RAM)         → 50ms  (~20Hz) — budget Android
//
// We read RAM once at module load — it never changes during a session.
// iOS doesn't expose RAM via expo-device so we always use 16ms there
// (iOS sensor stack is efficient enough to handle it).

function getDeviceMotionInterval(): number {
  if (Platform.OS === "ios") return 16; // CoreMotion handles 60Hz efficiently
  const ram = Device.totalMemory; // bytes, or null if unavailable
  if (ram == null) return 50; // unknown — safe default
  const gb = ram / (1024 ** 3);
  if (gb >= 6) return 16;  // flagship
  if (gb >= 4) return 33;  // mid-range
  return 50;               // budget
}

const DEVICE_MOTION_INTERVAL = getDeviceMotionInterval();

// ─────────────────────────────────────────────────────────────────────────────
// WHY DeviceMotion for heading?
//
// Raw compass (watchHeadingAsync) updates at ~3–5 Hz and is noisy near metal.
// Raw gyro gives angular velocity that needs manual integration (drifts).
//
// DeviceMotion gives the OS-level sensor-fusion result — the same Kalman filter
// that Google Maps uses internally, running at the hardware driver level.
// On Android it uses TYPE_ROTATION_VECTOR (fused accel + gyro + mag).
// On iOS it uses CMMotionManager's deviceMotion (fused CoreMotion attitude).
//
// Result: smooth, ~20Hz, accurate heading even while stationary, no drift,
// no manual gyro integration needed.
//
// The only limitation: DeviceMotion.rotation.alpha is the Z-axis rotation
// relative to an arbitrary reference frame on Android, so we must align it
// to magnetic north on first reading using watchHeadingAsync as a one-time
// calibration anchor, then track deltas from DeviceMotion from that point on.
// ─────────────────────────────────────────────────────────────────────────────

interface LocationState {
  latitude:  number | null;
  longitude: number | null;
  heading:   number | null;
  speed:     number | null;   // m/s, Strava-style median + EMA
  altitude:  number | null;   // barometer-fused
  accuracy:  number | null;
  error:     string | null;
  loading:   boolean;
}

// ── Kalman filter for GPS lat/lon ─────────────────────────────────────────────
class KalmanFilter {
  private q: number;
  r: number; // public so GPS callback can adapt based on speed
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

// ── Low-pass for accelerometer gravity isolation ───────────────────────────────
function lowPass(curr: number, prev: number, alpha = 0.15): number {
  return alpha * curr + (1 - alpha) * prev;
}

// ── Haversine ─────────────────────────────────────────────────────────────────
function haversineRaw(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R    = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a    =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(d: number): number { return (d * Math.PI) / 180; }
function toDeg(r: number): number { return (r * 180) / Math.PI; }

// ── Circular mean (handles 0/360 wrap) ───────────────────────────────────────
function circularMean(buf: number[]): number {
  let s = 0, c = 0;
  for (const h of buf) {
    s += Math.sin(toRad(h));
    c += Math.cos(toRad(h));
  }
  return (toDeg(Math.atan2(s / buf.length, c / buf.length)) + 360) % 360;
}

// ── Shortest angular difference ───────────────────────────────────────────────
function angleDiff(a: number, b: number): number {
  let d = ((a - b) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

export function useLocation(options?: { isNavigating?: boolean }) {
  const isNavigating = options?.isNavigating ?? false;

  const [state, setState] = useState<LocationState>({
    latitude:  null,
    longitude: null,
    heading:   null,
    speed:     null,
    altitude:  null,
    accuracy:  null,
    error:     null,
    loading:   true,
  });

  // ── Kalman filters ────────────────────────────────────────────────────────
  // q=0.01 r=2 base. At high speed we raise q (trust movement more) so the
  // filter tracks fast position changes without lagging behind the vehicle.
  const latFilter = useRef(new KalmanFilter(0.01, 2));
  const lonFilter = useRef(new KalmanFilter(0.01, 2));

  // ── Heading state ─────────────────────────────────────────────────────────
  //
  // Strategy (always-on, not just during navigation):
  //
  //  1. DeviceMotion fires at 20Hz with the OS-fused rotation.
  //     rotation.alpha = Z-axis angle in radians (arbitrary reference on Android).
  //
  //  2. watchHeadingAsync gives us true/mag north reference but only at ~3-5Hz.
  //     We use it to calibrate a "north offset" once, then stop relying on it
  //     for every update.
  //
  //  3. northOffsetRef = (compassNorth - deviceMotionAlphaDeg) at calibration time.
  //     Every DeviceMotion tick: heading = (alphaDeg + northOffsetRef) % 360.
  //
  //  4. We re-calibrate the offset every 5 seconds using the latest compass reading
  //     blended with a running average, so magnetic drift stays corrected.
  //
  //  5. When moving fast (>5 kph), GPS heading overrides everything — GPS course
  //     is the most accurate heading source at speed.
  //
  const deviceMotionHeading = useRef<number | null>(null); // fused, north-aligned
  const compassNorthRef     = useRef<number | null>(null); // latest compass north
  const northOffsetRef      = useRef<number | null>(null); // alphaDeg → north correction
  const lastAlphaDegRef     = useRef<number | null>(null); // last raw DeviceMotion alpha
  const lastCalibTimeRef    = useRef<number>(0);
  const CALIB_INTERVAL_MS   = 5_000; // re-align to compass every 5s

  // Small smoothing buffer — 3 samples at 20Hz = 150ms, just enough to kill
  // single-frame jitter without adding visible lag
  const headingBuf   = useRef<number[]>([]);
  const HEADING_N    = 2; // 2 samples at 20Hz = 100ms — fast enough for turns
  const gpsHeading   = useRef<number | null>(null);
  const lastSpeed    = useRef<number>(0);

  function pushHeading(h: number): number {
    const buf = headingBuf.current;
    buf.push(h);
    if (buf.length > HEADING_N) buf.shift();
    return circularMean(buf);
  }

  // Build the final heading to publish to state
  function bestHeading(): number | null {
    const speedKmh = lastSpeed.current * 3.6;

    // Above 5 kph: GPS course is most accurate (direction of travel, no magnetic error)
    if (speedKmh > 5 && gpsHeading.current != null && gpsHeading.current >= 0) {
      return pushHeading(gpsHeading.current);
    }

    // DeviceMotion fused + north-aligned: best for stationary and slow movement
    if (deviceMotionHeading.current != null) {
      return pushHeading(deviceMotionHeading.current);
    }

    // Fallback: raw compass
    if (compassNorthRef.current != null) {
      return pushHeading(compassNorthRef.current);
    }

    return null;
  }

  // ── Speed ─────────────────────────────────────────────────────────────────
  // Strategy:
  //  - Below 10 kph: position-derived (median+EMA) — GPS chip speed is noisy at low speed
  //  - Above 10 kph: platform GPS chip speed (loc.coords.speed) — uses Doppler shift,
  //    far more accurate than position-derived at vehicle speed, no position lag
  //  - Blend zone 5-15 kph: weighted mix to avoid sudden switch
  const SPEED_WINDOW = 6;
  const speedBuf     = useRef<{ lat: number; lon: number; ts: number }[]>([]);
  const speedEma     = useRef<number | null>(null);
  const chipSpeedEma = useRef<number | null>(null); // smoothed GPS chip speed

  function computeSpeed(lat: number, lon: number, ts: number, chipSpeed: number | null): number {
    const buf = speedBuf.current;
    buf.push({ lat, lon, ts });
    if (buf.length > SPEED_WINDOW) buf.shift();

    // Position-derived speed (median filter)
    let posSpeed = lastSpeed.current;
    if (buf.length >= 3) {
      const speeds: number[] = [];
      for (let i = 1; i < buf.length; i++) {
        const dt = (buf[i].ts - buf[i - 1].ts) / 1000;
        if (dt <= 0 || dt > 2) continue;
        speeds.push(haversineRaw(buf[i-1].lat, buf[i-1].lon, buf[i].lat, buf[i].lon) / dt);
      }
      if (speeds.length > 0) {
        speeds.sort((a, b) => a - b);
        const median = speeds[Math.floor(speeds.length / 2)];
        if (speedEma.current == null) speedEma.current = median;
        speedEma.current = 0.3 * median + 0.7 * speedEma.current;
        posSpeed = speedEma.current;
      }
    }

    // GPS chip speed (Doppler-based) — smooth it lightly
    let gpsDerived = posSpeed;
    if (chipSpeed != null && chipSpeed >= 0) {
      if (chipSpeedEma.current == null) chipSpeedEma.current = chipSpeed;
      chipSpeedEma.current = 0.4 * chipSpeed + 0.6 * chipSpeedEma.current;
      gpsDerived = chipSpeedEma.current;
    }

    // Blend: below 5kph use position-derived, above 15kph use chip speed,
    // between: weighted mix so there's no sudden jump
    const kph = posSpeed * 3.6;
    if (kph < 5)  return posSpeed;
    if (kph > 15) return gpsDerived;
    const t = (kph - 5) / 10; // 0→1 as speed goes 5→15 kph
    return posSpeed * (1 - t) + gpsDerived * t;
  }

  // ── Barometer ─────────────────────────────────────────────────────────────
  const baroAltitude = useRef<number | null>(null);

  // ── Accelerometer: stationary detection ──────────────────────────────────
  const gravX = useRef(0), gravY = useRef(0), gravZ = useRef(0);
  const isStationary = useRef(false);

  // ── Dead reckoning ────────────────────────────────────────────────────────
  const lastGoodLat       = useRef<number | null>(null);
  const lastGoodLon       = useRef<number | null>(null);
  const lastGoodTime      = useRef<number>(0);
  const drActive          = useRef<boolean>(false);
  const drIntervalRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastHeadingRef_DR = useRef<number | null>(null);

  // ── Main sensor setup (runs once) ─────────────────────────────────────────
  useEffect(() => {
    let positionSub:    Location.LocationSubscription | null = null;
    let headingSub:     Location.LocationSubscription | null = null;
    let accelSub:       ReturnType<typeof Accelerometer.addListener> | null = null;
    let baroSub:        ReturnType<typeof Barometer.addListener> | null = null;
    let deviceMotionSub: ReturnType<typeof DeviceMotion.addListener> | null = null;

    (async () => {
      const { status: fg } = await Location.requestForegroundPermissionsAsync();
      if (fg !== "granted") {
        setState((prev) => ({ ...prev, loading: false, error: "Location permission denied" }));
        return;
      }
      await Location.requestBackgroundPermissionsAsync().catch(() => {});

      const initial = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      });

      latFilter.current.reset(initial.coords.latitude);
      lonFilter.current.reset(initial.coords.longitude);
      lastGoodLat.current  = initial.coords.latitude;
      lastGoodLon.current  = initial.coords.longitude;
      lastGoodTime.current = Date.now();

      setState({
        latitude:  initial.coords.latitude,
        longitude: initial.coords.longitude,
        heading:   initial.coords.heading ?? null,
        speed:     0,
        altitude:  initial.coords.altitude ?? null,
        accuracy:  initial.coords.accuracy ?? null,
        error:     null,
        loading:   false,
      });

      // ── Accelerometer ────────────────────────────────────────────────────
      Accelerometer.setUpdateInterval(200);
      accelSub = Accelerometer.addListener(({ x, y, z }) => {
        gravX.current = lowPass(x, gravX.current);
        gravY.current = lowPass(y, gravY.current);
        gravZ.current = lowPass(z, gravZ.current);
        const mag = Math.sqrt(
          (x - gravX.current) ** 2 +
          (y - gravY.current) ** 2 +
          (z - gravZ.current) ** 2,
        );
        isStationary.current = mag < 0.12;
      });

      // ── Barometer ────────────────────────────────────────────────────────
      Barometer.setUpdateInterval(2000);
      baroSub = Barometer.addListener(({ pressure }) => {
        baroAltitude.current = 44330 * (1 - Math.pow(pressure / 1013.25, 1 / 5.255));
      });

      // ── Compass: used only as north-calibration reference ─────────────────
      // We read it continuously so northOffsetRef stays fresh, but we don't
      // use it directly as the heading source — DeviceMotion is smoother.
      headingSub = await Location.watchHeadingAsync((h) => {
        const north = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        compassNorthRef.current = north;

        // Re-calibrate the north offset every CALIB_INTERVAL_MS.
        // This corrects for DeviceMotion reference frame drift over time.
        const now = Date.now();
        if (
          lastAlphaDegRef.current != null &&
          now - lastCalibTimeRef.current > CALIB_INTERVAL_MS
        ) {
          const newOffset = ((north - lastAlphaDegRef.current) + 360) % 360;

          if (northOffsetRef.current == null) {
            // First calibration — set directly
            northOffsetRef.current = newOffset;
          } else {
            // Subsequent calibrations — blend to avoid sudden jumps.
            // Weight new reading at 30% so a single bad compass reading
            // doesn't corrupt the offset.
            const diff = angleDiff(newOffset, northOffsetRef.current);
            northOffsetRef.current = ((northOffsetRef.current + diff * 0.3) + 360) % 360;
          }
          lastCalibTimeRef.current = now;
        }
      });

      // ── DeviceMotion: OS-fused heading at 20Hz ────────────────────────────
      // This is the key upgrade. The OS sensor fusion (Android TYPE_ROTATION_VECTOR,
      // iOS CMMotionManager) runs a hardware-level Kalman filter combining
      // accelerometer + gyroscope + magnetometer. It's what Google Maps uses.
      //
      // rotation.alpha = Z-axis rotation in radians.
      // On iOS:     0 = phone pointing north (already north-aligned).
      // On Android: arbitrary reference frame — we apply northOffsetRef.
      //
      // We run this always (not just during navigation) so the dot heading is
      // smooth even on the idle map screen.
      const isAvailable = await DeviceMotion.isAvailableAsync();
      if (isAvailable) {
        DeviceMotion.setUpdateInterval(DEVICE_MOTION_INTERVAL);

        deviceMotionSub = DeviceMotion.addListener(({ rotation }) => {
          if (!rotation) return;

          // rotation.beta = front-to-back tilt in radians.
          // When the phone is flat on a table: beta ≈ 0
          // When held upright (portrait): beta ≈ π/2 (~1.57 rad)
          // When tilted sideways: beta changes dramatically — alpha becomes
          // unreliable as a compass heading (gimbal lock region).
          //
          // Only update heading when phone is held in a usable upright position:
          // beta between 20° and 160° (0.35 to 2.79 rad).
          // This prevents the cone from spinning when user tilts the phone flat
          // or sideways — same filter Google Maps applies internally.
          const betaDeg = Math.abs(toDeg(rotation.beta ?? 0));
          const phoneIsUpright = betaDeg > 20 && betaDeg < 160;

          // rotation.alpha is in radians. Convert to degrees, normalize 0-360.
          // Note: DeviceMotion uses math convention (CCW positive).
          // Map heading is CW positive from north, so we negate.
          let alphaDeg = ((-toDeg(rotation.alpha)) + 360) % 360;
          lastAlphaDegRef.current = alphaDeg;

          // iOS returns rotation already relative to magnetic north via
          // CMAttitudeReferenceFrameXMagneticNorthZVertical, so no offset needed.
          // Android needs the north offset we calibrate from compass.
          let northAligned: number;
          if (Platform.OS === "ios") {
            northAligned = alphaDeg;
          } else {
            if (northOffsetRef.current == null) {
              northAligned = compassNorthRef.current ?? alphaDeg;
            } else {
              northAligned = ((alphaDeg + northOffsetRef.current) + 360) % 360;
            }
          }

          // Only store DeviceMotion heading when phone is held upright.
          // When flat/tilted, keep the last good heading so cone doesn't spin.
          if (phoneIsUpright) {
            deviceMotionHeading.current = northAligned;
          }

          // Publish heading update immediately — don't wait for next GPS tick.
          // This is what makes the dot feel real-time (20Hz vs GPS 10Hz).
          setState((prev) => {
            if (prev.latitude == null) return prev; // no position yet
            const h = bestHeading();
            if (h == null) return prev;
            // Only update if heading changed by more than 1° to avoid flooding renders
            if (prev.heading != null && Math.abs(angleDiff(h, prev.heading)) < 1) return prev;
            return { ...prev, heading: h };
          });
        });
      } else {
        // DeviceMotion not available (very old device) — fall back to compass only
        console.warn("[useLocation] DeviceMotion not available, using compass fallback");
      }

      // ── GPS position watch ────────────────────────────────────────────────
      positionSub = await Location.watchPositionAsync(
        {
          accuracy:         Location.Accuracy.BestForNavigation,
          timeInterval:     100,
          distanceInterval: 0,
        },
        (loc) => {
          // Loosen Kalman at speed — fast movement = legitimate large jumps, not noise.
          // chipSpeed from GPS Doppler is reliable for this decision.
          const rawChipKph = (loc.coords.speed ?? 0) * 3.6;
          if (rawChipKph > 30) {
            // Highway speed: trust GPS position completely (r→0 = no filtering)
            latFilter.current.r = 0.5;
            lonFilter.current.r = 0.5;
          } else if (rawChipKph > 10) {
            // City driving: light smoothing
            latFilter.current.r = 1.5;
            lonFilter.current.r = 1.5;
          } else {
            // Walking/stationary: normal smoothing
            latFilter.current.r = 2;
            lonFilter.current.r = 2;
          }
          const smoothLat = latFilter.current.filter(loc.coords.latitude);
          const smoothLon = lonFilter.current.filter(loc.coords.longitude);

          gpsHeading.current = loc.coords.heading ?? null;

          const now      = Date.now();
          const chipSpeed = loc.coords.speed != null && loc.coords.speed >= 0 ? loc.coords.speed : null;
          const rawSpeed = computeSpeed(smoothLat, smoothLon, now, chipSpeed);

          let displaySpeed: number;
          if (isStationary.current) {
            displaySpeed = 0;
            if (speedEma.current != null) {
              speedEma.current = speedEma.current * 0.6;
              if (speedEma.current < 0.05) speedEma.current = 0;
            }
          } else {
            displaySpeed = rawSpeed;
          }
          lastSpeed.current = displaySpeed;

          const accuracy = loc.coords.accuracy ?? 999;
          if (accuracy < 30) {
            lastGoodLat.current  = smoothLat;
            lastGoodLon.current  = smoothLon;
            lastGoodTime.current = now;
            drActive.current     = false;
          } else if (isNavigating) {
            drActive.current = true;
          }

          const heading = bestHeading();
          lastHeadingRef_DR.current = heading;

          setState({
            latitude:  drActive.current ? (lastGoodLat.current ?? smoothLat) : smoothLat,
            longitude: drActive.current ? (lastGoodLon.current ?? smoothLon) : smoothLon,
            heading,
            speed:     displaySpeed,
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
      deviceMotionSub?.remove();
    };
  }, []); // always-on sensors — run once on mount

  // ── Dead reckoning: re-runs when isNavigating changes ─────────────────────
  // DeviceMotion now handles heading for both nav and non-nav states.
  // This effect only manages the position dead-reckoning (GPS gap filling).
  useEffect(() => {
    if (!isNavigating) return;

    drIntervalRef.current = setInterval(() => {
      if (!drActive.current) return;
      if (lastGoodLat.current == null || lastGoodLon.current == null) return;
      const elapsed = (Date.now() - lastGoodTime.current) / 1000;
      if (elapsed > 20) return;

      const speed   = lastSpeed.current;
      const heading = lastHeadingRef_DR.current;
      if (speed < 0.5 || heading == null) return;

      const R         = 6_371_000;
      const bearRad   = toRad(heading);
      const dist      = speed * 0.5;
      const newLat    = lastGoodLat.current + (dist * Math.cos(bearRad) / R) * toDeg(1);
      const latCosRad = Math.cos(toRad(lastGoodLat.current));
      const newLon    = lastGoodLon.current + (dist * Math.sin(bearRad) / (R * latCosRad)) * toDeg(1);

      lastGoodLat.current = newLat;
      lastGoodLon.current = newLon;

      setState((prev) => ({ ...prev, latitude: newLat, longitude: newLon }));
    }, 500);

    return () => {
      if (drIntervalRef.current) {
        clearInterval(drIntervalRef.current);
        drIntervalRef.current = null;
      }
      drActive.current = false;
    };
  }, [isNavigating]);

  return state;
}

// ── Public helpers ────────────────────────────────────────────────────────────

export async function snapToRoad(
  lat: number, lon: number, apiKey: string,
): Promise<{ lat: number; lon: number } | null> {
  try {
    const url = `https://graphhopper.com/api/1/nearest?key=${apiKey}&point=${lat},${lon}&vehicle=car`;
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

export function getDistanceMeters(
  lat1: number, lon1: number,
  lat2: number, lon2: number,
): number {
  const R    = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a    =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m away`;
  return `${(meters / 1000).toFixed(1)}km away`;
}

export function formatETA(meters: number): string {
  const SPEED_MS = (40 * 1000) / 3600;
  const seconds  = meters / SPEED_MS;
  const minutes  = Math.ceil(seconds / 60);
  if (minutes < 1)   return "< 1 min ETA";
  if (minutes >= 60) {
    const hrs = Math.floor(minutes / 60);
    const min = minutes % 60;
    return min > 0 ? `${hrs}h ${min}m ETA` : `${hrs}h ETA`;
  }
  return `${minutes} min ETA`;
}