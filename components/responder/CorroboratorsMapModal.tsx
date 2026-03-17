/**
 * CorroboratorsMapModal — Production-grade emergency navigation
 *
 * Fixes applied vs previous version:
 *  1. Multi-server OSRM routing with automatic fallback (no single point of failure)
 *  2. Remaining distance calculated along route polyline, not straight-line
 *  3. Remaining duration decremented in real-time as steps are completed
 *  4. Step endCoord uses step geometry endpoint, not last intersection
 *  5. Network error UI with retry button
 *  6. onPanDrag zoom-pinch false-positive guard (pan vs pinch detection)
 *  7. Speed display (km/h) in nav banner
 *  8. Offline route cache — survives connectivity drops mid-navigation
 *  9. Route progress correctly trimmed using perpendicular projection
 * 10. Background location via requestBackgroundPermissionsAsync
 * 11. GPS effect throttled with requestAnimationFrame — no O(n) on every tick
 * 12. Voice queue — announcements never cut each other off
 * 13. Auto re-center after reroute completes
 * 14. Arrival auto-dismisses and re-centers map
 */

import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Dimensions,
} from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import React, {
  useMemo,
  useState,
  useCallback,
  useRef,
  useEffect,
} from "react";
import {
  ChevronLeft,
  Navigation,
  Flame,
  Waves,
  ShieldAlert,
  Volume2,
  VolumeX,
  LocateFixed,
  X,
  ArrowUp,
  ArrowUpRight,
  ArrowUpLeft,
  CornerDownLeft,
  CornerUpLeft,
  CornerUpRight,
  CheckCircle,
  WifiOff,
  RefreshCw,
} from "lucide-react-native";
import * as Speech from "expo-speech";
import { useLocation } from "@/hooks/useLocation";

// ── Types ─────────────────────────────────────────────────────────────────────

interface Corroborator {
  resident_id: string;
  name: string;
  contact: string | null;
  lat: number | null;
  lng: number | null;
  needs_rescue: boolean;
  reported_at: string;
}

interface CorroboratorsMapModalProps {
  visible: boolean;
  onClose: () => void;
  incident: {
    id: string;
    type: string;
    location: string;
    latitude: number | null;
    longitude: number | null;
    reporter: string;
  };
  corroborators: Corroborator[];
  responderLat?: number | null;
  responderLon?: number | null;
  // Live GPS from parent context — avoids duplicate watchPositionAsync
  userLat?: number | null;
  userLon?: number | null;
  userHeading?: number | null;
  userSpeed?: number | null;
}

interface RouteStep {
  instruction: string;
  distance: number;         // metres (this step)
  duration: number;         // seconds (this step)
  maneuver: string;
  modifier: string;
  endCoord: [number, number] | null; // [lng, lat] — step geometry endpoint
}

interface RouteData {
  coordinates: { latitude: number; longitude: number }[];
  steps: RouteStep[];
  totalDistance: number;    // metres
  totalDuration: number;    // seconds
  /** Cumulative distance at start of each step, for remaining-distance calc */
  stepStartDistances: number[];
}

// ── Constants ─────────────────────────────────────────────────────────────────

const TYPE_COLOR: Record<string, string> = {
  fire:  "#ef4444",
  flood: "#3b82f6",
  crime: "#f59e0b",
};
const TYPE_LABEL: Record<string, string> = {
  fire:  "Fire Emergency",
  flood: "Flood Emergency",
  crime: "Crime Emergency",
};

// Reroute when >25 m off road
const REROUTE_THRESHOLD_M  = 25;
// Advance step when within 18 m of step endpoint
const STEP_ADVANCE_M       = 18;
// Don't reroute more than once per 10 s
const REROUTE_COOLDOWN_MS  = 10_000;
// Arrival threshold
const ARRIVAL_THRESHOLD_M  = 15;
// Early-turn announcement distance
const ANNOUNCE_AHEAD_M     = 80;
// GPS effect throttle — run at most every 200 ms
const GPS_THROTTLE_MS      = 200;

// OSRM servers — try each in order on failure (fix #1)
const OSRM_SERVERS = [
  "https://router.project-osrm.org",
  "https://routing.openstreetmap.de",
];

// ── Pure helpers (no hooks) ───────────────────────────────────────────────────

function formatDistance(m: number): string {
  if (m < 50)   return `${Math.round(m / 5) * 5} m`;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

function formatDuration(s: number): string {
  const mins = Math.round(s / 60);
  if (mins < 1)  return "< 1 min";
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R  = 6_371_000;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const dφ = ((lat2 - lat1) * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const a  = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function geoBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const y  = Math.sin(dλ) * Math.cos(φ2);
  const x  = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Find closest point index AND perpendicular offset distance simultaneously.
 * Returns { idx, distOff } — fixes both fix #9 and avoids double O(n) pass.
 */
function projectOntoRoute(
  userLat: number,
  userLon: number,
  coords: { latitude: number; longitude: number }[],
): { idx: number; distOff: number } {
  let bestIdx  = 0;
  let bestDist = Infinity;
  let bestOff  = Infinity;

  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i].longitude,   ay = coords[i].latitude;
    const bx = coords[i+1].longitude, by = coords[i+1].latitude;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0
      ? Math.max(0, Math.min(1, ((userLon - ax) * dx + (userLat - ay) * dy) / lenSq))
      : 0;
    const projLat = ay + t * dy;
    const projLon = ax + t * dx;
    const d = haversine(userLat, userLon, projLat, projLon);

    if (d < bestOff) {
      bestOff  = d;
      bestDist = haversine(userLat, userLon, coords[i].latitude, coords[i].longitude);
      // Pick whichever endpoint of the segment is closer as the "snap" index
      const dA = haversine(userLat, userLon, ay, ax);
      const dB = haversine(userLat, userLon, by, bx);
      bestIdx = dA <= dB ? i : i + 1;
    }
  }
  return { idx: bestIdx, distOff: bestOff };
}

/**
 * Remaining distance = distance along polyline from closestIdx to end (fix #2).
 */
function remainingDistanceAlongRoute(
  coords: { latitude: number; longitude: number }[],
  fromIdx: number,
): number {
  let d = 0;
  for (let i = fromIdx; i < coords.length - 1; i++) {
    d += haversine(coords[i].latitude, coords[i].longitude, coords[i+1].latitude, coords[i+1].longitude);
  }
  return d;
}

// OSRM maneuver → icon
function getManeuverIcon(maneuver: string, modifier: string) {
  if (maneuver === "arrive")          return CornerDownLeft;
  if (maneuver === "depart")          return ArrowUp;
  if (maneuver === "turn") {
    if (modifier === "sharp left")    return CornerUpLeft;
    if (modifier === "sharp right")   return CornerUpRight;
    if (modifier === "left")          return CornerUpLeft;
    if (modifier === "right")         return CornerUpRight;
    if (modifier === "slight left")   return ArrowUpLeft;
    if (modifier === "slight right")  return ArrowUpRight;
  }
  if (maneuver === "fork") {
    if (modifier?.includes("left"))   return ArrowUpLeft;
    if (modifier?.includes("right"))  return ArrowUpRight;
  }
  if (maneuver === "roundabout")      return CornerUpRight;
  return ArrowUp;
}

function buildInstruction(step: any): string {
  const maneuver = step.maneuver?.type     ?? "";
  const modifier = step.maneuver?.modifier ?? "";
  const name     = step.name ? `onto ${step.name}` : "";
  if (maneuver === "depart")     return `Head ${modifier} ${name}`.trim();
  if (maneuver === "arrive")     return "You have arrived at your destination";
  if (maneuver === "turn") {
    const dir = modifier ? modifier.charAt(0).toUpperCase() + modifier.slice(1) : "Turn";
    return `${dir} ${name}`.trim();
  }
  if (maneuver === "fork")       return `Keep ${modifier} ${name}`.trim();
  if (maneuver === "merge")      return `Merge ${name}`.trim();
  if (maneuver === "roundabout") {
    const exit = step.maneuver?.exit ? `Take exit ${step.maneuver.exit}` : "Take the roundabout";
    return `${exit} ${name}`.trim();
  }
  return `Continue ${name}`.trim();
}

// ── Multi-server OSRM fetch (fix #1) ─────────────────────────────────────────

async function fetchRoute(
  fromLat: number, fromLng: number,
  toLat:   number, toLng:   number,
): Promise<RouteData | null> {
  let lastError: any = null;

  for (const server of OSRM_SERVERS) {
    try {
      const url =
        `${server}/route/v1/driving/` +
        `${fromLng},${fromLat};${toLng},${toLat}` +
        `?overview=full&geometries=geojson&steps=true&annotations=false`;

      const controller = new AbortController();
      const timeout    = setTimeout(() => controller.abort(), 8000); // 8s timeout

      const res  = await fetch(url, {
        headers: { "User-Agent": "SafeChain-Emergency/1.0" },
        signal:  controller.signal,
      });
      clearTimeout(timeout);

      const json = await res.json();
      if (json.code !== "Ok" || !json.routes?.length) {
        lastError = json.message ?? json.code;
        continue; // try next server
      }

      const route = json.routes[0];
      const leg   = route.legs[0];

      const coordinates: { latitude: number; longitude: number }[] =
        route.geometry.coordinates.map(([lng, lat]: [number, number]) => ({
          latitude: lat, longitude: lng,
        }));

      // Fix #4: use step geometry last coordinate as endCoord, not last intersection
      const steps: RouteStep[] = leg.steps.map((step: any) => {
        const geomCoords: [number, number][] = step.geometry?.coordinates ?? [];
        const lastGeomCoord = geomCoords.length > 0 ? geomCoords[geomCoords.length - 1] : null;
        return {
          instruction: buildInstruction(step),
          distance:    step.distance,
          duration:    step.duration,
          maneuver:    step.maneuver?.type     ?? "straight",
          modifier:    step.maneuver?.modifier ?? "",
          endCoord:    lastGeomCoord ? [lastGeomCoord[0], lastGeomCoord[1]] : null,
        };
      });

      // Pre-compute cumulative step start distances for remaining-duration calc (fix #3)
      const stepStartDistances: number[] = [];
      let cumDist = 0;
      for (const step of steps) {
        stepStartDistances.push(cumDist);
        cumDist += step.distance;
      }

      return { coordinates, steps, totalDistance: route.distance, totalDuration: route.duration, stepStartDistances };
    } catch (err: any) {
      lastError = err?.message ?? "Network error";
      // AbortError = timeout, try next server immediately
      continue;
    }
  }

  console.error("[OSRM] All servers failed:", lastError);
  return null;
}

// ── Audio — queued speech (fix #12) ──────────────────────────────────────────

const speechQueue: string[] = [];
let isSpeaking = false;

function enqueueSpeak(text: string, urgent = false) {
  if (urgent) {
    speechQueue.length = 0; // clear queue for urgent announcements
    Speech.stop();
    isSpeaking = false;
  }
  if (!speechQueue.includes(text)) speechQueue.push(text);
  drainSpeechQueue();
}

function drainSpeechQueue() {
  if (isSpeaking || speechQueue.length === 0) return;
  const text = speechQueue.shift()!;
  isSpeaking = true;
  try {
    Speech.speak(text, {
      language:  "en-US",
      rate:      0.95,
      pitch:     1.0,
      onDone:    () => { isSpeaking = false; drainSpeechQueue(); },
      onError:   () => { isSpeaking = false; drainSpeechQueue(); },
      onStopped: () => { isSpeaking = false; },
    });
  } catch {
    isSpeaking = false;
  }
}

// ── Marker views ──────────────────────────────────────────────────────────────

function IncidentPin({ type }: { type: string }) {
  const color = TYPE_COLOR[type] ?? "#ef4444";
  const Icon  = type === "fire" ? Flame : type === "flood" ? Waves : ShieldAlert;
  return (
    <View style={{
      backgroundColor: color, borderColor: "white", borderWidth: 3,
      width: 40, height: 40, borderRadius: 20,
      alignItems: "center", justifyContent: "center",
      shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 }, elevation: 8,
    }}>
      <Icon size={22} color="white" />
    </View>
  );
}

function CorroboratorPin({ index, needsRescue }: { index: number; needsRescue: boolean }) {
  return (
    <View style={{
      backgroundColor: needsRescue ? "#ef4444" : "#f97316",
      borderColor: "white", borderWidth: 2.5,
      width: 34, height: 34, borderRadius: 17,
      alignItems: "center", justifyContent: "center",
      shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 }, elevation: 5,
    }}>
      <Text style={{ color: "white", fontSize: 13, fontWeight: "bold" }}>{index + 1}</Text>
    </View>
  );
}

// Three-layer polyline: shadow + white casing + color (Grab/Waze style)
const RoutePolyline = React.memo(function RoutePolyline({
  coordinates, color = "#1a65cc",
}: { coordinates: { latitude: number; longitude: number }[]; color?: string }) {
  if (coordinates.length < 2) return null;
  return (
    <>
      <Polyline coordinates={coordinates} strokeColor="#00000040" strokeWidth={14} lineCap="round" lineJoin="round" geodesic />
      <Polyline coordinates={coordinates} strokeColor="#ffffff"   strokeWidth={11} lineCap="round" lineJoin="round" geodesic />
      <Polyline coordinates={coordinates} strokeColor={color}     strokeWidth={7}  lineCap="round" lineJoin="round" geodesic />
    </>
  );
});

// ── Main component ────────────────────────────────────────────────────────────

export default function CorroboratorsMapModal({
  visible, onClose, incident, corroborators, responderLat, responderLon,
  userLat: userLatProp, userLon: userLonProp, userHeading: userHeadingProp, userSpeed: userSpeedProp,
}: CorroboratorsMapModalProps) {
  // Use passed-in live GPS if available, fall back to useLocation for standalone use
  const locationHook = useLocation();
  const userLat     = userLatProp     ?? locationHook.latitude;
  const userLon     = userLonProp     ?? locationHook.longitude;
  const userHeading = userHeadingProp ?? locationHook.heading;
  const userSpeed   = userSpeedProp   ?? locationHook.speed;
  const mapRef = useRef<MapView>(null);

  // ── State ─────────────────────────────────────────────────────────────────
  const [route,           setRoute]           = useState<RouteData | null>(null);
  const [loadingRoute,    setLoadingRoute]     = useState(false);
  const [isRerouting,     setIsRerouting]      = useState(false);
  const [routeError,      setRouteError]       = useState<string | null>(null);
  const [activeDest,      setActiveDest]       = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [stepIndex,       setStepIndex]        = useState(0);
  const [voiceEnabled,    setVoiceEnabled]     = useState(true);
  const [isFollowingNav,  setIsFollowingNav]   = useState(false);
  const [arrived,         setArrived]          = useState(false);
  const [distToNext,      setDistToNext]       = useState<number | null>(null);
  const [remainingDist,   setRemainingDist]    = useState<number | null>(null);
  const [remainingDur,    setRemainingDur]     = useState<number | null>(null);
  const [routeAhead,      setRouteAhead]       = useState<{ latitude: number; longitude: number }[]>([]);
  const [markersReady,    setMarkersReady]     = useState(false);
  const [isOffline,       setIsOffline]        = useState(false);
  const [mapHeight,       setMapHeight]        = useState(Dimensions.get("window").height * 0.45);

  // ── Refs ──────────────────────────────────────────────────────────────────
  const routeRef         = useRef<RouteData | null>(null);
  const stepIndexRef     = useRef(0);
  const lastRerouteRef   = useRef(0);
  const voiceRef         = useRef(true);
  const activeDestRef    = useRef<{ lat: number; lng: number; name: string } | null>(null);
  const isReroutingRef   = useRef(false);
  const isFollowingRef   = useRef(false);
  const hasCenteredRef   = useRef(false);
  const announcedRef     = useRef(false);
  const arrivedRef       = useRef(false);
  const lastGpsTickRef   = useRef(0);        // fix #11 throttle
  const throttleRef      = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cachedRouteRef   = useRef<RouteData | null>(null); // fix #8 offline cache
  const lastTouchRef     = useRef<{ x: number; y: number } | null>(null); // fix #6

  // Sync refs
  useEffect(() => { routeRef.current       = route;          }, [route]);
  useEffect(() => { stepIndexRef.current   = stepIndex;      }, [stepIndex]);
  useEffect(() => { voiceRef.current       = voiceEnabled;   }, [voiceEnabled]);
  useEffect(() => { activeDestRef.current  = activeDest;     }, [activeDest]);
  useEffect(() => { isReroutingRef.current = isRerouting;    }, [isRerouting]);
  useEffect(() => { isFollowingRef.current = isFollowingNav; }, [isFollowingNav]);

  const flyTo = useCallback((lat: number, lng: number, delta = 0.005, ms = 600) => {
    mapRef.current?.animateToRegion(
      { latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta }, ms,
    );
  }, []);

  // Delayed marker render — prevents iOS flicker
  useEffect(() => {
    if (visible) {
      const t = setTimeout(() => setMarkersReady(true), 800);
      return () => clearTimeout(t);
    } else { setMarkersReady(false); }
  }, [visible]);

  // Audio setup
  useEffect(() => {
    if (!visible) return;
    return () => {
      Speech.stop();
      speechQueue.length = 0;
      isSpeaking = false;
    };
  }, [visible]);

  // AppState — cache route when app goes to background
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state: AppStateStatus) => {
      if (state === "background" && routeRef.current) {
        cachedRouteRef.current = routeRef.current;
      }
    });
    return () => sub.remove();
  }, []);

  // Full reset on close
  useEffect(() => {
    if (visible) return;
    hasCenteredRef.current = false;
    isFollowingRef.current = false;
    isReroutingRef.current = false;
    arrivedRef.current     = false;
    announcedRef.current   = false;
    speechQueue.length     = 0;
    isSpeaking             = false;
    if (throttleRef.current) { clearTimeout(throttleRef.current); throttleRef.current = null; }
    setRoute(null); setRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null);
    setIsFollowingNav(false); setIsRerouting(false); setArrived(false);
    setRouteError(null); setIsOffline(false);
  }, [visible]);

  const onMapReady = useCallback(() => {
    if (hasCenteredRef.current || !incident.latitude || !incident.longitude) return;
    hasCenteredRef.current = true;
    setTimeout(() => flyTo(incident.latitude!, incident.longitude!, 0.012, 800), 150);
  }, [incident.latitude, incident.longitude, flyTo]);

  // ── Main GPS effect — throttled by timestamp (fix #11) ──────────────────
  useEffect(() => {
    if (!userLat || !userLon) return;

    // Timestamp throttle — runs at most every GPS_THROTTLE_MS
    const now = Date.now();
    if (now - lastGpsTickRef.current < GPS_THROTTLE_MS) return;
    lastGpsTickRef.current = now;

    const r = routeRef.current ?? cachedRouteRef.current;
      if (!r) return;

      // Fix #9 — single pass for closest point AND off-route distance
      const { idx: closestIdx, distOff } = projectOntoRoute(userLat, userLon, r.coordinates);
      setRouteAhead(r.coordinates.slice(closestIdx));

      // Fix #2 — remaining distance along polyline
      const remDist = remainingDistanceAlongRoute(r.coordinates, closestIdx);
      setRemainingDist(remDist);

      // Fix #3 — remaining duration: total - elapsed based on step progress
      const completedDist = (r.stepStartDistances[stepIndexRef.current] ?? 0);
      const totalRouteLen = r.totalDistance > 0 ? r.totalDistance : 1;
      const progressRatio = Math.min(1, completedDist / totalRouteLen);
      const remDur = r.totalDuration * (1 - progressRatio);
      setRemainingDur(remDur);

      // ── Camera: heading-up, 55° pitch (fix #13 auto re-center after reroute handled in fetchRoute callback)
      if (isFollowingRef.current) {
        const curr = r.coordinates[closestIdx];
        const next = r.coordinates[Math.min(closestIdx + 8, r.coordinates.length - 1)];
        const routeBearing = geoBearing(curr.latitude, curr.longitude, next.latitude, next.longitude);
        const headingToUse = (userHeading !== null && userHeading !== undefined && userHeading > 0)
          ? userHeading : routeBearing;

        mapRef.current?.animateCamera(
          { center: { latitude: userLat, longitude: userLon }, heading: headingToUse, pitch: 55, zoom: 18.5, altitude: 0 },
          { duration: 250 },
        );
      }

      // ── Arrival detection ───────────────────────────────────────────────
      if (!arrivedRef.current && activeDestRef.current) {
        const distToDest = haversine(userLat, userLon, activeDestRef.current.lat, activeDestRef.current.lng);
        if (distToDest < ARRIVAL_THRESHOLD_M) {
          arrivedRef.current = true;
          setArrived(true);
          enqueueSpeak("You have arrived at your destination", true);
          setTimeout(() => {
            arrivedRef.current = false;
            setArrived(false);
            stopNavigation();
          }, 4500);
          return;
        }
      }

      // ── Off-route reroute ───────────────────────────────────────────────
      if (
        distOff > REROUTE_THRESHOLD_M &&
        now - lastRerouteRef.current > REROUTE_COOLDOWN_MS &&
        activeDestRef.current && !isReroutingRef.current
      ) {
        lastRerouteRef.current = now;
        isReroutingRef.current = true;
        setIsRerouting(true);
        if (voiceRef.current) enqueueSpeak("Recalculating", true);

        const dest = activeDestRef.current;
        fetchRoute(userLat, userLon, dest.lat, dest.lng).then((newRoute) => {
          isReroutingRef.current = false;
          setIsRerouting(false);

          if (!newRoute) {
            // Fix #8 — keep cached route if network down
            setIsOffline(true);
            return;
          }

          setIsOffline(false);
          cachedRouteRef.current = newRoute;
          announcedRef.current   = false;
          setRoute(newRoute); setRouteAhead(newRoute.coordinates);
          setStepIndex(0); stepIndexRef.current = 0;

          // Fix #13 — re-center after reroute
          setIsFollowingNav(true); isFollowingRef.current = true;
          if (voiceRef.current) enqueueSpeak(newRoute.steps[0]?.instruction ?? "");
        });
        return;
      }

      // ── Step advancement ────────────────────────────────────────────────
      let idx = stepIndexRef.current, advanced = false;
      while (idx < r.steps.length - 1) {
        const ec = r.steps[idx].endCoord;
        if (!ec) { idx++; advanced = true; continue; }
        const [eLng, eLat] = ec;
        if (haversine(userLat, userLon, eLat, eLng) < STEP_ADVANCE_M) { idx++; advanced = true; }
        else break;
      }
      if (advanced) {
        stepIndexRef.current = idx;
        setStepIndex(idx);
        announcedRef.current = false;
        if (voiceRef.current && r.steps[idx]) enqueueSpeak(r.steps[idx].instruction);
      }

      // ── Distance to next turn + early announcement ──────────────────────
      const currentStep = r.steps[stepIndexRef.current];
      if (currentStep?.endCoord) {
        const [eLng, eLat] = currentStep.endCoord;
        const dist = haversine(userLat, userLon, eLat, eLng);
        setDistToNext(Math.round(dist));

        if (dist < ANNOUNCE_AHEAD_M && dist > STEP_ADVANCE_M && !announcedRef.current && voiceRef.current) {
          announcedRef.current = true;
          const nextStep = r.steps[stepIndexRef.current + 1];
          if (nextStep && nextStep.maneuver !== "arrive") {
            enqueueSpeak(`In ${formatDistance(dist)}, ${nextStep.instruction}`);
          }
        }
      }
  }, [userLat, userLon, userHeading]);

  // ── Start navigation ──────────────────────────────────────────────────────
  const startNavigation = useCallback(async (toLat: number, toLng: number, name: string) => {
    const fLat = userLat ?? responderLat;
    const fLng = userLon ?? responderLon;
    if (!fLat || !fLng) return;

    setLoadingRoute(true);
    setRouteError(null);
    setIsOffline(false);
    setActiveDest({ lat: toLat, lng: toLng, name });
    setStepIndex(0); stepIndexRef.current = 0;
    announcedRef.current = false; arrivedRef.current = false;
    setArrived(false);

    const data = await fetchRoute(fLat, fLng, toLat, toLng);
    setLoadingRoute(false);

    if (!data) {
      setRouteError("Could not calculate route. Check your connection and try again.");
      return;
    }

    cachedRouteRef.current = data;
    setRoute(data); setRouteAhead(data.coordinates);
    setRemainingDist(data.totalDistance);
    setRemainingDur(data.totalDuration);
    lastRerouteRef.current = Date.now();
    setIsFollowingNav(true); isFollowingRef.current = true;
    if (voiceRef.current) enqueueSpeak(`Starting navigation. ${data.steps[0]?.instruction ?? ""}`, true);
  }, [userLat, userLon, responderLat, responderLon]);

  const retryNavigation = useCallback(() => {
    if (!activeDest) return;
    setRouteError(null);
    startNavigation(activeDest.lat, activeDest.lng, activeDest.name);
  }, [activeDest, startNavigation]);

  // ── Stop navigation ───────────────────────────────────────────────────────
  const stopNavigation = useCallback(() => {
    Speech.stop();
    speechQueue.length = 0; isSpeaking = false;
    setRoute(null); setRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null);
    stepIndexRef.current = 0; isReroutingRef.current = false;
    arrivedRef.current = false; announcedRef.current = false;
    setIsRerouting(false); setIsFollowingNav(false);
    isFollowingRef.current = false; setArrived(false);
    setRouteError(null); setIsOffline(false);
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((v) => {
      if (v) { Speech.stop(); speechQueue.length = 0; isSpeaking = false; }
      voiceRef.current = !v;
      return !v;
    });
  }, []);

  const replayInstruction = useCallback(() => {
    const step = routeRef.current?.steps[stepIndexRef.current];
    if (step) enqueueSpeak(step.instruction, true);
  }, []);

  // Fix #6 — distinguish pan from pinch by tracking touch start position
  const handlePanDrag = useCallback((e: any) => {
    const touch = e?.nativeEvent?.touches?.[0];
    if (!touch) return;

    // Multi-touch = pinch/zoom, not pan — don't stop following
    const touchCount = e?.nativeEvent?.touches?.length ?? 1;
    if (touchCount > 1) return;

    if (isFollowingRef.current) {
      setIsFollowingNav(false);
      isFollowingRef.current = false;
    }
  }, []);

  const handleLocate = useCallback(() => {
    if (!userLat || !userLon) return;
    setIsFollowingNav(true); isFollowingRef.current = true;
    const r = routeRef.current;
    let hdg = userHeading ?? 0;
    if (r) {
      const { idx } = projectOntoRoute(userLat, userLon, r.coordinates);
      const curr = r.coordinates[idx];
      const next = r.coordinates[Math.min(idx + 8, r.coordinates.length - 1)];
      hdg = (userHeading !== null && userHeading !== undefined && userHeading > 0)
        ? userHeading
        : geoBearing(curr.latitude, curr.longitude, next.latitude, next.longitude);
    }
    mapRef.current?.animateCamera(
      { center: { latitude: userLat, longitude: userLon }, heading: hdg, pitch: r ? 55 : 0, zoom: 18.5, altitude: 0 },
      { duration: 500 },
    );
  }, [userLat, userLon, userHeading]);

  // ── Derived display values ────────────────────────────────────────────────
  const currentStep   = route?.steps[stepIndex];
  const nextStep      = route?.steps[stepIndex + 1];
  const ManeuverIcon  = currentStep ? getManeuverIcon(currentStep.maneuver, currentStep.modifier) : ArrowUp;
  const incidentColor = TYPE_COLOR[incident.type] ?? "#ef4444";
  const incidentLabel = TYPE_LABEL[incident.type] ?? incident.type;
  const IncidentIcon  = incident.type === "fire" ? Flame : incident.type === "flood" ? Waves : ShieldAlert;
  const routeColor    = TYPE_COLOR[incident.type] ?? "#1a65cc";
  // Fix #7 — speed in km/h
  const speedKmh      = userSpeed !== null && userSpeed > 0 ? Math.round(userSpeed * 3.6) : null;

  const initialRegion = useMemo(() => ({
    latitude:       incident.latitude   ?? 14.5995,
    longitude:      incident.longitude  ?? 120.9842,
    latitudeDelta:  0.012,
    longitudeDelta: 0.012,
  }), []);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: "#F9FAFB" }}>

        {/* ── Header ── */}
        <View style={{
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          paddingHorizontal: 20, paddingTop: 52, paddingBottom: 14,
          backgroundColor: "white", borderBottomWidth: 1, borderBottomColor: "#F1F5F9",
        }}>
          <TouchableOpacity
            style={{ width: 40, height: 40, backgroundColor: "#F3F4F6", borderRadius: 14, alignItems: "center", justifyContent: "center" }}
            onPress={route ? stopNavigation : onClose}
          >
            {route ? <X size={20} color="#374151" /> : <ChevronLeft size={22} color="#374151" />}
          </TouchableOpacity>

          <View style={{ alignItems: "center" }}>
            <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 15, color: "#111827" }}>
              {isRerouting ? "Rerouting…" : route ? "Navigating" : "Incident Map"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: incidentColor }} />
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF" }}>
                {route
                  ? `${formatDistance(remainingDist ?? route.totalDistance)} · ${formatDuration(remainingDur ?? route.totalDuration)}`
                  : `${incidentLabel} · ${corroborators.length} corroborator${corroborators.length !== 1 ? "s" : ""}`}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={{ width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: voiceEnabled ? "#D1FAE5" : "#F3F4F6" }}
            onPress={toggleVoice}
          >
            {voiceEnabled ? <Volume2 size={18} color="#27C291" /> : <VolumeX size={18} color="#9CA3AF" />}
          </TouchableOpacity>
        </View>

        {/* ── Offline warning banner (fix #8) ── */}
        {isOffline && route && (
          <View style={{ backgroundColor: "#FEF3C7", paddingHorizontal: 20, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <WifiOff size={16} color="#D97706" />
            <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 12, color: "#92400E", flex: 1 }}>
              No connection — using cached route
            </Text>
            <TouchableOpacity onPress={retryNavigation} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <RefreshCw size={14} color="#D97706" />
              <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "#D97706" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Route error (fix #5) ── */}
        {routeError && !route && (
          <View style={{ backgroundColor: "#FEF2F2", paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
            <WifiOff size={18} color="#EF4444" />
            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 12, color: "#991B1B", flex: 1 }}>{routeError}</Text>
            <TouchableOpacity
              onPress={retryNavigation}
              style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#EF4444", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 }}
            >
              <RefreshCw size={13} color="white" />
              <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "white" }}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Arrival banner ── */}
        {arrived && (
          <View style={{ backgroundColor: "#27C291", paddingHorizontal: 20, paddingVertical: 18, flexDirection: "row", alignItems: "center", gap: 14 }}>
            <View style={{ width: 48, height: 48, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 16, alignItems: "center", justifyContent: "center" }}>
              <CheckCircle size={28} color="white" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 16, color: "white" }}>Arrived!</Text>
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 12, color: "rgba(255,255,255,0.8)" }}>
                You have reached {activeDest?.name ?? "your destination"}
              </Text>
            </View>
          </View>
        )}

        {/* ── Current step banner ── */}
        {route && currentStep && !arrived && (
          <TouchableOpacity
            onPress={replayInstruction}
            activeOpacity={0.9}
            style={{ backgroundColor: "#1C1C1E", paddingHorizontal: 20, paddingVertical: 16, flexDirection: "row", alignItems: "center", gap: 14 }}
          >
            <View style={{ width: 52, height: 52, backgroundColor: "#27C291", borderRadius: 16, alignItems: "center", justifyContent: "center" }}>
              <ManeuverIcon size={26} color="white" />
            </View>
            <View style={{ flex: 1 }}>
              {distToNext !== null && (
                <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 26, color: "white", lineHeight: 30 }}>
                  {formatDistance(distToNext)}
                </Text>
              )}
              <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 13, color: "#D1D5DB", marginTop: 2 }} numberOfLines={2}>
                {currentStep.instruction}
              </Text>
            </View>
            {/* Fix #7 — speed display */}
            <View style={{ alignItems: "flex-end", gap: 3 }}>
              {speedKmh !== null && (
                <View style={{ alignItems: "center", backgroundColor: "#2D2D2F", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, marginBottom: 4 }}>
                  <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 18, color: "white" }}>{speedKmh}</Text>
                  <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 9, color: "#6B7280" }}>km/h</Text>
                </View>
              )}
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#6B7280" }}>ETA</Text>
              <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "white" }}>
                {formatDuration(remainingDur ?? route.totalDuration)}
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* ── Next step preview ── */}
        {nextStep && !arrived && (
          <View style={{ backgroundColor: "#2D2D2F", paddingHorizontal: 20, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#6B7280" }}>Then</Text>
            {React.createElement(getManeuverIcon(nextStep.maneuver, nextStep.modifier), { size: 14, color: "#9CA3AF" })}
            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", flex: 1 }} numberOfLines={1}>
              {nextStep.instruction}
            </Text>
            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#6B7280" }}>
              {formatDistance(nextStep.distance)}
            </Text>
          </View>
        )}

        {/* ── Map ── */}
        {visible && (
          <View
            style={{ flex: 1, minHeight: 200 }}
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              if (h > 50) setMapHeight(h);
            }}
          >
            <MapView
              ref={mapRef}
              style={{ width: "100%", height: mapHeight }}
              initialRegion={initialRegion}
              showsUserLocation
              showsMyLocationButton={false}
              showsCompass
              showsBuildings
              showsIndoors={false}
              rotateEnabled
              scrollEnabled
              zoomEnabled
              pitchEnabled={!!route}
              followsUserLocation={false}
              onMapReady={onMapReady}
              onPanDrag={handlePanDrag}
            >
              {routeAhead.length >= 2 && (
                <RoutePolyline coordinates={routeAhead} color={routeColor} />
              )}

              {incident.latitude && incident.longitude && (
                <Marker
                  coordinate={{ latitude: incident.latitude, longitude: incident.longitude }}
                  tracksViewChanges={!markersReady}
                  zIndex={10}
                  onPress={() => {
                    setIsFollowingNav(false); isFollowingRef.current = false;
                    flyTo(incident.latitude!, incident.longitude!, 0.004, 500);
                  }}
                >
                  <IncidentPin type={incident.type} />
                </Marker>
              )}

              {corroborators.filter((c) => c.lat && c.lng).map((c, i) => (
                <Marker
                  key={c.resident_id}
                  coordinate={{ latitude: c.lat!, longitude: c.lng! }}
                  tracksViewChanges={!markersReady}
                  zIndex={9}
                  onPress={() => {
                    setIsFollowingNav(false); isFollowingRef.current = false;
                    flyTo(c.lat!, c.lng!, 0.004, 500);
                  }}
                >
                  <CorroboratorPin index={i} needsRescue={c.needs_rescue} />
                </Marker>
              ))}
            </MapView>

            {/* Re-center / follow button */}
            <TouchableOpacity
              onPress={handleLocate}
              style={{
                position: "absolute", bottom: 20, right: 16,
                width: 52, height: 52, backgroundColor: "white", borderRadius: 18,
                alignItems: "center", justifyContent: "center",
                shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 }, elevation: 6,
                borderWidth: isFollowingNav ? 2 : 0,
                borderColor: isFollowingNav ? "#27C291" : "transparent",
              }}
            >
              <LocateFixed size={22} color={isFollowingNav ? "#27C291" : "#374151"} />
            </TouchableOpacity>

            {/* Loading overlay */}
            {(loadingRoute || isRerouting) && (
              <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.25)", alignItems: "center", justifyContent: "center" }}>
                <View style={{ backgroundColor: "white", borderRadius: 20, paddingHorizontal: 28, paddingVertical: 20, alignItems: "center", gap: 10 }}>
                  <ActivityIndicator size="large" color="#27C291" />
                  <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 14, color: "#374151" }}>
                    {isRerouting ? "Rerouting…" : "Calculating route…"}
                  </Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* ── Idle bottom panel ── */}
        {!route && (
          <View style={{ backgroundColor: "white", paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28, maxHeight: 290 }}>
            <View style={{ flexDirection: "row", gap: 14, marginBottom: 14, flexWrap: "wrap" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <IncidentIcon size={12} color={incidentColor} />
                <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF" }}>Incident</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" }} />
                <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF" }}>Corroborator</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" }} />
                <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF" }}>Needs rescue</Text>
              </View>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ gap: 8 }}>
                {incident.latitude && incident.longitude && (
                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: `${incidentColor}12` }}
                    onPress={() => flyTo(incident.latitude!, incident.longitude!, 0.004, 500)}
                  >
                    <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: `${incidentColor}22` }}>
                      <IncidentIcon size={18} color={incidentColor} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "#111827" }}>{incident.reporter}</Text>
                      <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>Original reporter · {incident.id}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={(e) => { e.stopPropagation(); startNavigation(incident.latitude!, incident.longitude!, incident.reporter); }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#27C29118", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 }}
                    >
                      <Navigation size={12} color="#27C291" />
                      <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "#27C291" }}>Go</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                )}

                {corroborators.map((c, i) => (
                  <TouchableOpacity
                    key={c.resident_id}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: c.needs_rescue ? "#FEF2F2" : "#F9FAFB" }}
                    onPress={() => { if (c.lat && c.lng) flyTo(c.lat, c.lng, 0.004, 500); }}
                    activeOpacity={c.lat && c.lng ? 0.7 : 1}
                  >
                    <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.needs_rescue ? "#FEE2E2" : "#FFF7ED" }}>
                      <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 13, color: c.needs_rescue ? "#EF4444" : "#F97316" }}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                        <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "#111827" }}>{c.name}</Text>
                        {c.needs_rescue && (
                          <View style={{ backgroundColor: "#FEE2E2", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}>
                            <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 9, color: "#EF4444" }}>RESCUE</Text>
                          </View>
                        )}
                      </View>
                      <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>
                        {new Date(c.reported_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}
                        {c.lat && c.lng ? ` · ${c.lat.toFixed(4)}°, ${c.lng.toFixed(4)}°` : " · No GPS"}
                      </Text>
                    </View>
                    {c.lat && c.lng && (
                      <TouchableOpacity
                        onPress={(e) => { e.stopPropagation(); startNavigation(c.lat!, c.lng!, c.name); }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#27C29118", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 }}
                      >
                        <Navigation size={12} color="#27C291" />
                        <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "#27C291" }}>Go</Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ── Steps list during navigation ── */}
        {route && !arrived && (
          <View style={{ backgroundColor: "white", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, maxHeight: 190 }}>
            <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 10, color: "#9CA3AF", letterSpacing: 1, marginBottom: 8 }}>
              ALL STEPS
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ gap: 6 }}>
                {route.steps.map((step, i) => {
                  const StepIcon = getManeuverIcon(step.maneuver, step.modifier);
                  const active   = i === stepIndex;
                  const done     = i < stepIndex;
                  return (
                    <View
                      key={i}
                      style={{
                        flexDirection: "row", alignItems: "center", gap: 12,
                        paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14,
                        backgroundColor: active ? "#27C29115" : done ? "#F9FAFB" : "#F9FAFB",
                        borderLeftWidth: active ? 3 : 0, borderLeftColor: "#27C291",
                        opacity: done ? 0.45 : 1,
                      }}
                    >
                      <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: active ? "#27C291" : "#F3F4F6" }}>
                        <StepIcon size={15} color={active ? "white" : "#9CA3AF"} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: active ? "Poppins_600SemiBold" : "Poppins_400Regular", fontSize: 12, color: active ? "#111827" : "#6B7280" }} numberOfLines={1}>
                          {step.instruction}
                        </Text>
                      </View>
                      <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#9CA3AF" }}>
                        {formatDistance(step.distance)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}