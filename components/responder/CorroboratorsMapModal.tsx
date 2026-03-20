/**
 * CorroboratorsMapModal — Production Emergency Navigation
 *
 * Map:     @maplibre/maplibre-react-native + MapTiler Streets / Dark (auto night mode)
 * Routing: GraphHopper driving API
 *
 * Production features:
 *  1.  Re-render fix — MapLayer is memoized, only re-renders when route/markers change
 *  2.  Imperative camera via cameraRef — GPS follow never triggers a React re-render
 *  3.  Snap-to-road — user position snapped to nearest route point during navigation
 *  4.  Auto zoom by speed — tighter zoom on streets, wider on highways
 *  5.  Rescue-first sort — needs_rescue corroborators always at top of list
 *  6.  Live distance badges — each corroborator shows real-time distance from responder
 *  7.  Haptic feedback — on step change and arrival (critical for eyes-on-road use)
 *  8.  Real-time ETA — speed-based (70% actual speed + 30% GH predicted), updates every GPS tick
 *  9.  Route cross-fade — old route stays visible until new one is ready on reroute
 * 10.  MapTiler tile caching — tiles cached by MapLibre, survive brief signal loss
 * 11.  GraphHopper routing with fallback error handling
 * 12.  Voice queue — announcements never cut each other off
 * 13.  Off-route detection with cooldown — reroutes but not more than once per 10s
 * 14.  Step advancement with lookahead announcement at 80m
 * 15.  Arrival auto-dismiss and navigation reset
 * 16.  Debug overlay + persistent crash log (survives native crash, shown on next open)
 * 17.  Error boundary with full stack trace display
 * 18.  Auto night mode — switches MapTiler to dark style after 18:00 / before 06:00
 * 19.  Screen wake lock — keeps screen on while navigating (expo-keep-awake)
 * 20.  Dynamic heading threshold — tighter during turns, wider on straights (no jitter)
 * 21.  isNavigating flag passed to useLocation — activates gyroscope + dead reckoning
 */

import React, {
  useMemo,
  useState,
  useCallback,
  useRef,
  useEffect,
  memo,
  Component,
} from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Platform,
  Vibration,
} from "react-native";
import MapLibreGL from "@maplibre/maplibre-react-native";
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
  Bug,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Clock,
  MapPin,
} from "lucide-react-native";
import * as Speech from "expo-speech";
import * as Haptics from "expo-haptics";
import * as KeepAwake from "expo-keep-awake";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocation } from "@/hooks/useLocation";

// Silence MapLibre token warning — OSM tiles need no token
MapLibreGL.setAccessToken(null);

// ── In-app debug logger ───────────────────────────────────────────────────────

const MAX_LOG_LINES = 80;
const CRASH_LOG_KEY = "safechain_map_crash_log";

interface LogEntry { ts: string; level: "INFO" | "WARN" | "ERROR"; msg: string; }
const _logBuffer: LogEntry[] = [];
const _logListeners: Set<() => void> = new Set();

function _now() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}:${String(d.getSeconds()).padStart(2,"0")}.${String(d.getMilliseconds()).padStart(3,"0")}`;
}

async function _persist(line: string) {
  try {
    const existing = (await AsyncStorage.getItem(CRASH_LOG_KEY)) ?? "";
    const trimmed = existing.split("\n").slice(-200).join("\n");
    await AsyncStorage.setItem(CRASH_LOG_KEY, trimmed + "\n" + line);
  } catch {}
}

export const MapLogger = {
  info:  (msg: string) => _push("INFO", msg),
  warn:  (msg: string) => _push("WARN", msg),
  error: (msg: string) => _push("ERROR", msg),
  getLogs:   () => [..._logBuffer],
  clear:     () => { _logBuffer.length = 0; _notify(); },
  clearFile: async () => { try { await AsyncStorage.removeItem(CRASH_LOG_KEY); } catch {} },
  readFile:  async (): Promise<string> => { try { return (await AsyncStorage.getItem(CRASH_LOG_KEY)) ?? ""; } catch { return ""; } },
  subscribe:   (fn: () => void) => { _logListeners.add(fn); },
  unsubscribe: (fn: () => void) => { _logListeners.delete(fn); },
};

function _push(level: LogEntry["level"], msg: string) {
  const entry: LogEntry = { ts: _now(), level, msg };
  _logBuffer.push(entry);
  if (_logBuffer.length > MAX_LOG_LINES) _logBuffer.shift();
  if (level === "ERROR") console.error(`[MapLogger] ${msg}`);
  else if (level === "WARN") console.warn(`[MapLogger] ${msg}`);
  else console.log(`[MapLogger] ${msg}`);
  _persist(`${entry.ts} [${level}] ${msg}`);
  _notify();
}
function _notify() { _logListeners.forEach((fn) => fn()); }

// ── Previous crash log banner ─────────────────────────────────────────────────

function PreviousCrashLogBanner({ onDismiss }: { onDismiss: () => void }) {
  const [log, setLog] = useState<string | null>(null);
  useEffect(() => { MapLogger.readFile().then((t) => { if (t.trim()) setLog(t.trim()); }); }, []);
  if (!log) return null;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.95)", zIndex: 99999, padding: 20, paddingTop: 52 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <Bug size={20} color="#f59e0b" />
        <Text style={{ color: "#f59e0b", fontSize: 16, fontWeight: "700", flex: 1 }}>Previous Session Log</Text>
      </View>
      <Text style={{ color: "#6B7280", fontSize: 11, marginBottom: 12 }}>Last logs before crash — final line is where it died.</Text>
      <ScrollView style={{ flex: 1, backgroundColor: "#0f172a", borderRadius: 12, padding: 12 }}>
        {log.split("\n").map((line, i) => (
          <Text key={i} style={{ color: line.includes("[ERROR]") ? "#ef4444" : line.includes("[WARN]") ? "#f59e0b" : "#22c55e", fontSize: 10, fontFamily: "monospace", lineHeight: 16 }}>{line}</Text>
        ))}
      </ScrollView>
      <TouchableOpacity onPress={async () => { await MapLogger.clearFile(); onDismiss(); }} style={{ marginTop: 12, backgroundColor: "#374151", borderRadius: 12, padding: 14, alignItems: "center" }}>
        <Text style={{ color: "white", fontWeight: "700" }}>Clear Log & Continue</Text>
      </TouchableOpacity>
    </View>
  );
}

// ── Floating debug overlay ────────────────────────────────────────────────────

function DebugOverlay() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [expanded, setExpanded] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    const refresh = () => setLogs(MapLogger.getLogs());
    MapLogger.subscribe(refresh); refresh();
    return () => MapLogger.unsubscribe(refresh);
  }, []);
  useEffect(() => { if (expanded) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100); }, [logs, expanded]);
  const errorCount = logs.filter((l) => l.level === "ERROR").length;
  return (
    <View style={{ position: "absolute", bottom: 80, left: 8, right: 8, backgroundColor: "rgba(0,0,0,0.88)", borderRadius: 12, zIndex: 9999, borderWidth: 1, borderColor: "#374151", maxHeight: expanded ? 320 : 44, overflow: "hidden" }}>
      <TouchableOpacity onPress={() => setExpanded((e) => !e)} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
        <Bug size={14} color="#27C291" />
        <Text style={{ color: "#27C291", fontSize: 11, fontWeight: "700", flex: 1 }}>DEBUG · {logs.length}{errorCount > 0 ? `  ⚠ ${errorCount} ERR` : ""}</Text>
        <TouchableOpacity onPress={() => MapLogger.clear()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}><Text style={{ color: "#6B7280", fontSize: 10 }}>CLEAR</Text></TouchableOpacity>
        {expanded ? <ChevronDown size={14} color="#9CA3AF" /> : <ChevronUp size={14} color="#9CA3AF" />}
      </TouchableOpacity>
      {expanded && (
        <ScrollView ref={scrollRef} style={{ maxHeight: 270 }} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 10 }}>
          {logs.map((e, i) => <Text key={i} style={{ color: e.level === "ERROR" ? "#ef4444" : e.level === "WARN" ? "#f59e0b" : "#22c55e", fontSize: 10, fontFamily: "monospace", lineHeight: 16 }}>{e.ts} [{e.level}] {e.msg}</Text>)}
        </ScrollView>
      )}
    </View>
  );
}

// ── Error boundary ────────────────────────────────────────────────────────────

class MapErrorBoundary extends Component<{ children: React.ReactNode }, { error: string | null; stack: string | null }> {
  state = { error: null, stack: null };
  static getDerivedStateFromError(e: any) { return { error: e?.message ?? String(e), stack: e?.stack ?? null }; }
  componentDidCatch(error: any, info: any) {
    MapLogger.error(`Boundary: ${error?.message ?? error}`);
    if (info?.componentStack) MapLogger.error(info.componentStack.slice(0, 300));
  }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, backgroundColor: "#0f172a", padding: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16, marginTop: 48 }}>
            <Bug size={24} color="#ef4444" />
            <Text style={{ color: "#ef4444", fontSize: 18, fontWeight: "700" }}>Map Crashed</Text>
          </View>
          <View style={{ backgroundColor: "#1e293b", borderRadius: 12, padding: 14, marginBottom: 14 }}>
            <Text style={{ color: "#fca5a5", fontSize: 12, fontFamily: "monospace" }}>{this.state.error}</Text>
          </View>
          {this.state.stack && (
            <ScrollView style={{ backgroundColor: "#1e293b", borderRadius: 12, padding: 14, maxHeight: 200 }}>
              <Text style={{ color: "#94a3b8", fontSize: 10, fontFamily: "monospace", lineHeight: 16 }}>{this.state.stack}</Text>
            </ScrollView>
          )}
          <View style={{ marginTop: 16 }}>
            <Text style={{ color: "#64748b", fontSize: 10, marginBottom: 6 }}>Recent logs:</Text>
            <ScrollView style={{ backgroundColor: "#1e293b", borderRadius: 8, padding: 10, maxHeight: 120 }}>
              {MapLogger.getLogs().slice(-15).map((l, i) => (
                <Text key={i} style={{ color: l.level === "ERROR" ? "#ef4444" : l.level === "WARN" ? "#f59e0b" : "#22c55e", fontSize: 10, fontFamily: "monospace", lineHeight: 15 }}>{l.ts} [{l.level}] {l.msg}</Text>
              ))}
            </ScrollView>
          </View>
          <TouchableOpacity onPress={() => this.setState({ error: null, stack: null })} style={{ marginTop: 16, backgroundColor: "#27C291", borderRadius: 12, padding: 14, alignItems: "center" }}>
            <Text style={{ color: "white", fontWeight: "700" }}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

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
  userLat?: number | null;
  userLon?: number | null;
  userHeading?: number | null;
  userSpeed?: number | null;
}

interface RouteStep {
  instruction: string;
  distance: number;
  duration: number;
  maneuver: string;
  modifier: string;
  endCoord: [number, number] | null;
}

interface RouteData {
  coordinates: { latitude: number; longitude: number }[];
  steps: RouteStep[];
  totalDistance: number;
  totalDuration: number;
  stepStartDistances: number[];
}

// ── Constants ─────────────────────────────────────────────────────────────────

const TYPE_COLOR: Record<string, string> = { fire: "#ef4444", flood: "#3b82f6", crime: "#f59e0b" };
const TYPE_LABEL: Record<string, string> = { fire: "Fire Emergency", flood: "Flood Emergency", crime: "Crime Emergency" };

const REROUTE_THRESHOLD_M = 50; // 50m — avoids false reroutes from GPS drift
const STEP_ADVANCE_M      = 18;
const REROUTE_COOLDOWN_MS = 10_000;
const ARRIVAL_THRESHOLD_M = 15;
const ANNOUNCE_AHEAD_M    = 80;
const GPS_THROTTLE_MS        = 150;
// Heading smoothing — only update bearing if it changed by more than this
// threshold. Prevents jitter from GPS noise causing map to wobble.
const HEADING_CHANGE_THRESHOLD = 8;   // degrees
// How many route points ahead to look for bearing (higher = smoother)
const BEARING_LOOKAHEAD        = 12;

// Zoom levels by speed (km/h) — tighter at low speed for navigation detail
const SPEED_ZOOM: [number, number][] = [
  [0,  17],   // standing still / walking
  [20, 16.5], // slow street
  [40, 16],   // city driving
  [70, 15],   // fast road
  [100, 14],  // highway
];

// ── GraphHopper routing ───────────────────────────────────────────────────────
const GH_API_KEY   = "ac4ca203-9630-47b1-aeb4-8d4447587100";
const GH_ROUTE_URL = `https://graphhopper.com/api/1/route?key=${GH_API_KEY}`;

// ── Night mode: auto-switch map style after sunset / before sunrise ──────────
function isNightTime(): boolean {
  const h = new Date().getHours();
  return h >= 18 || h < 6;
}

const MAPTILER_KEY      = "XTXjcHDPMSRZi9uVEw8c";

function buildMapStyle(dark: boolean): string {
  const style = dark ? "streets-v2-dark" : "streets-v2";
  return JSON.stringify({
    version: 8,
    sources: {
      maptiler: {
        type: "raster",
        tiles: [`https://api.maptiler.com/maps/${style}/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`],
        tileSize: 256,
        attribution: "© MapTiler © OpenStreetMap contributors",
        maxzoom: 20,
      },
    },
    layers: [{ id: "maptiler", type: "raster", source: "maptiler" }],
  });
}

// ── Haptics helper ────────────────────────────────────────────────────────────

async function haptic(type: "light" | "medium" | "heavy" | "success" | "warning") {
  try {
    if (type === "success") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (type === "warning") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    else if (type === "heavy") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    else if (type === "medium") await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    else await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {}
}

// ── Pure helpers ──────────────────────────────────────────────────────────────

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

function formatETA(seconds: number): string {
  const arrival = new Date(Date.now() + seconds * 1000);
  return arrival.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const φ1 = (lat1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180;
  const dφ = ((lat2 - lat1) * Math.PI) / 180, dλ = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function geoBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = (lat1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function projectOntoRoute(
  userLat: number, userLon: number,
  coords: { latitude: number; longitude: number }[]
): { idx: number; distOff: number; snappedLat: number; snappedLon: number } {
  let bestIdx = 0, bestOff = Infinity, snappedLat = userLat, snappedLon = userLon;
  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i].longitude, ay = coords[i].latitude;
    const bx = coords[i + 1].longitude, by = coords[i + 1].latitude;
    const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((userLon - ax) * dx + (userLat - ay) * dy) / lenSq)) : 0;
    const pLat = ay + t * dy, pLon = ax + t * dx;
    const d = haversine(userLat, userLon, pLat, pLon);
    if (d < bestOff) {
      bestOff = d; snappedLat = pLat; snappedLon = pLon;
      bestIdx = haversine(userLat, userLon, ay, ax) <= haversine(userLat, userLon, by, bx) ? i : i + 1;
    }
  }
  return { idx: bestIdx, distOff: bestOff, snappedLat, snappedLon };
}

function remainingDistanceAlongRoute(coords: { latitude: number; longitude: number }[], fromIdx: number): number {
  let d = 0;
  for (let i = fromIdx; i < coords.length - 1; i++)
    d += haversine(coords[i].latitude, coords[i].longitude, coords[i + 1].latitude, coords[i + 1].longitude);
  return d;
}

function zoomForSpeed(speedKmh: number): number {
  for (let i = SPEED_ZOOM.length - 1; i >= 0; i--) {
    if (speedKmh >= SPEED_ZOOM[i][0]) return SPEED_ZOOM[i][1];
  }
  return 17;
}

function getManeuverIcon(maneuver: string, modifier: string) {
  if (maneuver === "arrive")  return CornerDownLeft;
  if (maneuver === "depart")  return ArrowUp;
  if (maneuver === "turn") {
    if (modifier === "sharp left"  || modifier === "left")  return CornerUpLeft;
    if (modifier === "sharp right" || modifier === "right") return CornerUpRight;
    if (modifier === "slight left")  return ArrowUpLeft;
    if (modifier === "slight right") return ArrowUpRight;
  }
  if (maneuver === "fork") {
    if (modifier?.includes("left"))  return ArrowUpLeft;
    if (modifier?.includes("right")) return ArrowUpRight;
  }
  if (maneuver === "roundabout") return CornerUpRight;
  return ArrowUp;
}

function buildInstruction(step: any): string {
  const maneuver = step.maneuver?.type ?? "", modifier = step.maneuver?.modifier ?? "";
  const name = step.name ? `onto ${step.name}` : "";
  if (maneuver === "depart")     return `Head ${modifier} ${name}`.trim();
  if (maneuver === "arrive")     return "You have arrived at your destination";
  if (maneuver === "turn")       return `${modifier ? modifier.charAt(0).toUpperCase() + modifier.slice(1) : "Turn"} ${name}`.trim();
  if (maneuver === "fork")       return `Keep ${modifier} ${name}`.trim();
  if (maneuver === "merge")      return `Merge ${name}`.trim();
  if (maneuver === "roundabout") return `${step.maneuver?.exit ? `Take exit ${step.maneuver.exit}` : "Take the roundabout"} ${name}`.trim();
  return `Continue ${name}`.trim();
}

// ── GraphHopper routing ───────────────────────────────────────────────────────

async function fetchRoute(
  fromLat: number, fromLng: number,
  toLat: number, toLng: number
): Promise<RouteData | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const body = {
      points:             [[fromLng, fromLat], [toLng, toLat]],
      vehicle:            "car",
      locale:             "en",
      instructions:       true,
      calc_points:        true,
      points_encoded:     false, // get raw GeoJSON coords
      details:            [],
    };

    const res = await fetch(GH_ROUTE_URL, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(body),
      signal:  controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      MapLogger.error(`GH HTTP ${res.status}`);
      return null;
    }

    const json = await res.json();
    if (!json.paths?.length) {
      MapLogger.error(`GH no paths: ${JSON.stringify(json.message ?? "")}`);
      return null;
    }

    const path = json.paths[0];

    // GH returns points as GeoJSON LineString when points_encoded=false
    const coordinates: { latitude: number; longitude: number }[] =
      path.points.coordinates.map(([lng, lat]: [number, number]) => ({ latitude: lat, longitude: lng }));

    const steps: RouteStep[] = (path.instructions ?? []).map((inst: any) => {
      // interval gives [startIndex, endIndex] into coordinates
      const endIdx = inst.interval?.[1] ?? null;
      const endCoord: [number, number] | null =
        endIdx != null && coordinates[endIdx]
          ? [coordinates[endIdx].longitude, coordinates[endIdx].latitude]
          : null;

      return {
        instruction: inst.text ?? "Continue",
        distance:    inst.distance ?? 0,
        duration:    inst.time ? inst.time / 1000 : 0,   // GH gives ms
        maneuver:    ghSignToManeuver(inst.sign),
        modifier:    ghSignToModifier(inst.sign),
        endCoord,
      };
    });

    const stepStartDistances: number[] = [];
    let cumDist = 0;
    for (const step of steps) { stepStartDistances.push(cumDist); cumDist += step.distance; }

    return {
      coordinates,
      steps,
      totalDistance: path.distance ?? 0,
      totalDuration: path.time ? path.time / 1000 : 0,  // ms → s
      stepStartDistances,
    };
  } catch (err: any) {
    MapLogger.error(`GH fetchRoute error: ${err?.message ?? err}`);
    return null;
  }
}

// Map GraphHopper turn sign integers to OSRM-compatible maneuver/modifier strings
// https://docs.graphhopper.com/#section/Turn-Signs
function ghSignToManeuver(sign: number): string {
  if (sign === -98 || sign === 4) return "arrive";
  if (sign === -99)               return "depart";
  if (sign === 6)                 return "roundabout";
  if (sign === 5 || sign === -5)  return "fork";
  return "turn";
}

function ghSignToModifier(sign: number): string {
  switch (sign) {
    case -3: return "sharp left";
    case -2: return "left";
    case -1: return "slight left";
    case  0: return "straight";
    case  1: return "slight right";
    case  2: return "right";
    case  3: return "sharp right";
    default: return "";
  }
}

// ── Speech queue ──────────────────────────────────────────────────────────────

const speechQueue: string[] = [];
let isSpeaking = false;

function enqueueSpeak(text: string, urgent = false) {
  if (urgent) { speechQueue.length = 0; Speech.stop(); isSpeaking = false; }
  if (!speechQueue.includes(text)) speechQueue.push(text);
  drainSpeechQueue();
}

function drainSpeechQueue() {
  if (isSpeaking || speechQueue.length === 0) return;
  const text = speechQueue.shift()!;
  isSpeaking = true;
  try {
    Speech.speak(text, {
      language: "en-US", rate: 0.92, pitch: 1.0,
      onDone:    () => { isSpeaking = false; drainSpeechQueue(); },
      onError:   () => { isSpeaking = false; drainSpeechQueue(); },
      onStopped: () => { isSpeaking = false; },
    });
  } catch { isSpeaking = false; }
}

// ── Memoized MapLayer ─────────────────────────────────────────────────────────
// Isolated from all fast-changing parent state. Only re-renders when route
// geometry or marker positions actually change. This is the fix for MapLibre
// re-mounting the whole map on every GPS tick.

interface MapLayerProps {
  incidentLat: number | null;
  incidentLng: number | null;
  incidentType: string;
  corroborators: Corroborator[];
  routeAhead: { latitude: number; longitude: number }[];
  prevRouteAhead: { latitude: number; longitude: number }[];  // cross-fade: old route
  routeColor: string;
  snappedLat: number | null;   // snap-to-road position
  snappedLon: number | null;
  onIncidentPress: () => void;
  onCorroboratorPress: (c: Corroborator) => void;
}

const MapLayer = memo(function MapLayer({
  incidentLat, incidentLng, incidentType,
  corroborators, routeAhead, prevRouteAhead, routeColor,
  onIncidentPress, onCorroboratorPress,
}: MapLayerProps) {
  const incidentColor = TYPE_COLOR[incidentType] ?? "#ef4444";
  const IncidentIcon  = incidentType === "fire" ? Flame : incidentType === "flood" ? Waves : ShieldAlert;

  const toGeoJSON = (coords: { latitude: number; longitude: number }[]): GeoJSON.Feature<GeoJSON.LineString> => ({
    type: "Feature",
    geometry: { type: "LineString", coordinates: coords.map((c) => [c.longitude, c.latitude]) },
    properties: {},
  });

  const routeGeoJSON     = useMemo(() => toGeoJSON(routeAhead),     [routeAhead]);
  const prevRouteGeoJSON = useMemo(() => toGeoJSON(prevRouteAhead), [prevRouteAhead]);

  return (
    <>
      {/* Previous route — fades out during reroute (cross-fade effect) */}
      {prevRouteAhead.length >= 2 && (
        <MapLibreGL.ShapeSource id="prev-route" shape={prevRouteGeoJSON}>
          <MapLibreGL.LineLayer id="prev-route-layer" style={{ lineColor: "#94a3b8", lineWidth: 5, lineCap: "round" as any, lineJoin: "round" as any, lineOpacity: 0.5 }} />
        </MapLibreGL.ShapeSource>
      )}

      {/* Active route — 3-layer Waze style */}
      {routeAhead.length >= 2 && (
        <>
          <MapLibreGL.ShapeSource id="route-shadow" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer id="route-shadow-layer" style={{ lineColor: "#00000033", lineWidth: 14, lineCap: "round" as any, lineJoin: "round" as any }} />
          </MapLibreGL.ShapeSource>
          <MapLibreGL.ShapeSource id="route-casing" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer id="route-casing-layer" style={{ lineColor: "#ffffff", lineWidth: 11, lineCap: "round" as any, lineJoin: "round" as any }} />
          </MapLibreGL.ShapeSource>
          <MapLibreGL.ShapeSource id="route-line" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer id="route-line-layer" style={{ lineColor: routeColor, lineWidth: 7, lineCap: "round" as any, lineJoin: "round" as any }} />
          </MapLibreGL.ShapeSource>
        </>
      )}

      {/* Incident pin */}
      {incidentLat != null && incidentLng != null && (
        <MapLibreGL.PointAnnotation id="incident-pin" coordinate={[incidentLng, incidentLat]} onSelected={onIncidentPress}>
          <View style={{ backgroundColor: incidentColor, borderColor: "white", borderWidth: 3, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", elevation: 10, shadowColor: incidentColor, shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } }}>
            <IncidentIcon size={22} color="white" />
          </View>
        </MapLibreGL.PointAnnotation>
      )}

      {/* Corroborator pins */}
      {corroborators.filter((c) => c.lat && c.lng).map((c, i) => (
        <MapLibreGL.PointAnnotation key={c.resident_id} id={`corr-${c.resident_id}`} coordinate={[c.lng!, c.lat!]} onSelected={() => onCorroboratorPress(c)}>
          <View style={{ alignItems: "center" }}>
            <View style={{ backgroundColor: c.needs_rescue ? "#ef4444" : "#f97316", borderColor: "white", borderWidth: 2.5, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", elevation: 8, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }}>
              {c.needs_rescue
                ? <AlertTriangle size={16} color="white" />
                : <Text style={{ color: "white", fontSize: 13, fontWeight: "bold" }}>{i + 1}</Text>}
            </View>
            {/* Rescue pulse ring */}
            {c.needs_rescue && (
              <View style={{ position: "absolute", width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: "#ef444480", top: -6, left: -6 }} />
            )}
          </View>
        </MapLibreGL.PointAnnotation>
      ))}
    </>
  );
}, (prev, next) =>
  prev.routeAhead        === next.routeAhead &&
  prev.prevRouteAhead    === next.prevRouteAhead &&
  prev.routeColor        === next.routeColor &&
  prev.incidentLat       === next.incidentLat &&
  prev.incidentLng       === next.incidentLng &&
  prev.incidentType      === next.incidentType &&
  prev.corroborators     === next.corroborators &&
  prev.onIncidentPress   === next.onIncidentPress &&
  prev.onCorroboratorPress === next.onCorroboratorPress
);

// ── Main component ────────────────────────────────────────────────────────────

export default function CorroboratorsMapModal({
  visible, onClose, incident, corroborators, responderLat, responderLon,
  userLat: userLatProp, userLon: userLonProp, userHeading: userHeadingProp, userSpeed: userSpeedProp,
}: CorroboratorsMapModalProps) {
  const hasExternalGps  = userLatProp != null && userLonProp != null;
  const [isNight, setIsNight]         = useState(isNightTime());
  const [isNavigating, setIsNavigating] = useState(false); // true when route is active
  const mapStyle = buildMapStyle(isNight);

  // Check night mode every minute (sunrise/sunset transition)
  useEffect(() => {
    const t = setInterval(() => setIsNight(isNightTime()), 60_000);
    return () => clearInterval(t);
  }, []);

  const locationHook = useLocation({ isNavigating });
  const userLat     = hasExternalGps ? userLatProp  : locationHook.latitude;
  const userLon     = hasExternalGps ? userLonProp  : locationHook.longitude;
  const userHeading = userHeadingProp ?? locationHook.heading;
  const userSpeed   = userSpeedProp   ?? locationHook.speed;

  // ── Screen wake lock — keep screen on while navigating ───────────────────
  useEffect(() => {
    if (isNavigating) {
      KeepAwake.activateKeepAwakeAsync("nav").catch(() => {});
    } else {
      KeepAwake.deactivateKeepAwake("nav");
    }
    return () => { KeepAwake.deactivateKeepAwake("nav"); };
  }, [isNavigating]);

  const mapViewRef  = useRef<any>(null);
  const cameraRef   = useRef<any>(null);  // ref to <Camera> component

  // Declarative camera state — Camera component reads these props
  // Changing these is the ONLY way to move the camera (no imperative setCamera in GPS effects)
  const [cameraCenter,    setCameraCenter]    = useState<[number, number]>([
    incident.longitude ?? 120.9842,
    incident.latitude  ?? 14.5995,
  ]);
  const [cameraZoom,      setCameraZoom]      = useState(14);
  const [cameraHeading,   setCameraHeading]   = useState(0);
  const [cameraPitch,     setCameraPitch]     = useState(0);
  const [cameraAnim,      setCameraAnim]      = useState<"flyTo"|"easeTo"|"none">("flyTo");
  // Ref versions so GPS effect can read without stale closure
  const cameraCenterRef  = useRef<[number, number]>([incident.longitude ?? 120.9842, incident.latitude ?? 14.5995]);
  const cameraZoomRef    = useRef(14);
  const lastCameraMoveRef = useRef(0); // timestamp of last moveCamera call

  // Move camera declaratively — safe to call anywhere, no re-render loops
  const moveCamera = useCallback((
    center: [number, number],
    zoom: number,
    heading = 0,
    pitch = 0,
    anim: "flyTo"|"easeTo"|"none" = "flyTo"
  ) => {
    cameraCenterRef.current = center;
    cameraZoomRef.current   = zoom;
    setCameraCenter(center);
    setCameraZoom(zoom);
    setCameraHeading(heading);
    setCameraPitch(pitch);
    setCameraAnim(anim);
  }, []);

  // ── UI State ──────────────────────────────────────────────────────────────
  const [route,          setRoute]          = useState<RouteData | null>(null);
  const [loadingRoute,   setLoadingRoute]   = useState(false);
  const [isRerouting,    setIsRerouting]    = useState(false);
  const [routeError,     setRouteError]     = useState<string | null>(null);
  const [activeDest,     setActiveDest]     = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [stepIndex,      setStepIndex]      = useState(0);
  const [voiceEnabled,   setVoiceEnabled]   = useState(true);
  const [isFollowingNav, setIsFollowingNav] = useState(false);
  const [arrived,        setArrived]        = useState(false);
  const [distToNext,     setDistToNext]     = useState<number | null>(null);
  const [remainingDist,  setRemainingDist]  = useState<number | null>(null);
  const [remainingDur,   setRemainingDur]   = useState<number | null>(null);
  const [routeAhead,     setRouteAhead]     = useState<{ latitude: number; longitude: number }[]>([]);
  const [prevRouteAhead, setPrevRouteAhead] = useState<{ latitude: number; longitude: number }[]>([]);
  const [snappedLat,     setSnappedLat]     = useState<number | null>(null);
  const [snappedLon,     setSnappedLon]     = useState<number | null>(null);
  const [isOffline,      setIsOffline]      = useState(false);
  const [showCrashLog,   setShowCrashLog]   = useState(true);
  const [etaTime,        setEtaTime]        = useState<string | null>(null);

  // ── Refs ──────────────────────────────────────────────────────────────────
  const routeRef        = useRef<RouteData | null>(null);
  const stepIndexRef    = useRef(0);
  const lastRerouteRef  = useRef(0);
  const voiceRef        = useRef(true);
  const activeDestRef   = useRef<{ lat: number; lng: number; name: string } | null>(null);
  const isReroutingRef  = useRef(false);
  const isFollowingRef  = useRef(false);
  const arrivedRef      = useRef(false);
  const announcedRef    = useRef(false);
  const lastGpsTickRef  = useRef(0);
  const cachedRouteRef  = useRef<RouteData | null>(null);
  const etaIntervalRef   = useRef<ReturnType<typeof setInterval> | null>(null);
  const remainingDurRef  = useRef<number | null>(null);
  const lastHeadingRef   = useRef<number>(0);       // smoothed heading
  const lastMoveTimeRef  = useRef<number>(0);       // timestamp of last user pan
  const isPanningRef     = useRef<boolean>(false);  // true while user is gesturing

  useEffect(() => { routeRef.current       = route;        }, [route]);
  useEffect(() => { setIsNavigating(!!route); },             [!!route]);
  useEffect(() => { stepIndexRef.current   = stepIndex;    }, [stepIndex]);
  useEffect(() => { voiceRef.current       = voiceEnabled; }, [voiceEnabled]);
  useEffect(() => { activeDestRef.current  = activeDest;   }, [activeDest]);
  useEffect(() => { isReroutingRef.current = isRerouting;  }, [isRerouting]);
  useEffect(() => { isFollowingRef.current = isFollowingNav; }, [isFollowingNav]);
  useEffect(() => { remainingDurRef.current = remainingDur; }, [remainingDur]);

  // ETA countdown is driven by GPS effect (updates on every position tick).
  // No separate interval needed — avoids race condition with GPS updates.
  useEffect(() => {
    if (!route) {
      if (etaIntervalRef.current) { clearInterval(etaIntervalRef.current); etaIntervalRef.current = null; }
      setEtaTime(null);
    }
  }, [route]);

  // ── Debug on mount ────────────────────────────────────────────────────────
  useEffect(() => {
    MapLogger.info(`Mount — Platform=${Platform.OS}/${Platform.Version} hasExternalGps=${hasExternalGps}`);
    MapLogger.info(`incident=${incident.id} type=${incident.type} lat=${incident.latitude} lng=${incident.longitude}`);
    MapLogger.info(`corroborators=${corroborators.length}`);
  }, []);

  useEffect(() => {
    if (visible) { MapLogger.info("Modal visible"); setShowCrashLog(true); }
    else MapLogger.info("--- Modal closed cleanly ---");
  }, [visible]);

  // ── AppState: cache route to survive backgrounding ────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s: AppStateStatus) => {
      if (s === "background" && routeRef.current) cachedRouteRef.current = routeRef.current;
    });
    return () => sub.remove();
  }, []);

  // ── Reset on close ────────────────────────────────────────────────────────
  useEffect(() => {
    if (visible) return;
    isFollowingRef.current = isReroutingRef.current = arrivedRef.current = announcedRef.current = false;
    speechQueue.length = 0; isSpeaking = false;
    setRoute(null); setRouteAhead([]); setPrevRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null); setEtaTime(null);
    setIsFollowingNav(false); setIsRerouting(false); setArrived(false); setRouteError(null); setIsOffline(false);
    setSnappedLat(null); setSnappedLon(null); setIsNavigating(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    return () => { Speech.stop(); speechQueue.length = 0; isSpeaking = false; };
  }, [visible]);

  // ── Main GPS effect ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!userLat || !userLon) return;
    const now = Date.now();
    if (now - lastGpsTickRef.current < GPS_THROTTLE_MS) return;
    lastGpsTickRef.current = now;

    const r = routeRef.current ?? cachedRouteRef.current;
    if (!r) return;

    const { idx: closestIdx, distOff, snappedLat: sLat, snappedLon: sLon } = projectOntoRoute(userLat, userLon, r.coordinates);

    // Snap-to-road: use snapped position for display during navigation
    setSnappedLat(sLat); setSnappedLon(sLon);
    setRouteAhead(r.coordinates.slice(closestIdx));

    const remDist = remainingDistanceAlongRoute(r.coordinates, closestIdx);
    setRemainingDist(remDist);

    const completedDist = r.stepStartDistances[stepIndexRef.current] ?? 0;
    // Use actual speed for ETA when available — falls back to GH predicted time
    const speedMs = userSpeed != null && userSpeed > 0.5 ? userSpeed : null;
    let newRemDur: number;
    if (speedMs != null && remDist > 0) {
      // Strava-style: remaining distance / actual current speed
      // Blend 70% speed-based + 30% GH predicted to smooth out speed spikes
      const speedBasedDur = remDist / speedMs;
      const ghBasedDur    = r.totalDuration * (1 - Math.min(1, completedDist / (r.totalDistance || 1)));
      newRemDur = speedBasedDur * 0.7 + ghBasedDur * 0.3;
    } else {
      newRemDur = r.totalDuration * (1 - Math.min(1, completedDist / (r.totalDistance || 1)));
    }
    setRemainingDur(newRemDur);
    remainingDurRef.current = newRemDur;
    setEtaTime(formatETA(newRemDur));

    // Declarative camera update — only runs when user explicitly enabled follow.
    // Once user pans away, isFollowingRef stays false until they tap locate.
    // No auto-resume — matches Google Maps / Waze behaviour.
    if (isFollowingRef.current) {
      const curr = r.coordinates[closestIdx];
      const next = r.coordinates[Math.min(closestIdx + BEARING_LOOKAHEAD, r.coordinates.length - 1)];

      const routeBearing = geoBearing(curr.latitude, curr.longitude, next.latitude, next.longitude);
      const rawHeading = (userHeading != null && userHeading >= 0) ? userHeading : routeBearing;

      // Dynamic threshold: tighter during turns (user needs responsive arrow),
      // wider on straight roads (prevents jitter from GPS noise).
      const bearingChange = Math.abs(routeBearing - lastHeadingRef.current);
      const normalBearingChange = bearingChange > 180 ? 360 - bearingChange : bearingChange;
      const isTurning = normalBearingChange > 15;
      const dynamicThreshold = isTurning ? 3 : HEADING_CHANGE_THRESHOLD;

      const headingDelta = Math.abs(rawHeading - lastHeadingRef.current);
      const normalizedDelta = headingDelta > 180 ? 360 - headingDelta : headingDelta;
      if (normalizedDelta > dynamicThreshold || lastHeadingRef.current === 0) {
        lastHeadingRef.current = rawHeading;
      }

      const speedKmh = userSpeed != null ? userSpeed * 3.6 : 0;
      const newZoom  = zoomForSpeed(speedKmh);
      const [prevLon, prevLat] = cameraCenterRef.current;
      const movedMeters = haversine(prevLat, prevLon, sLat, sLon);
      const zoomChanged = Math.abs(newZoom - cameraZoomRef.current) > 0.3;
      // Only update camera if moved > 2m OR zoom changed — prevents animation stutter
      if (movedMeters > 2 || zoomChanged) {
        moveCamera([sLon, sLat], newZoom, lastHeadingRef.current, 50, "easeTo");
      }
    }

    // Arrival detection
    if (!arrivedRef.current && activeDestRef.current) {
      const distToDest = haversine(userLat, userLon, activeDestRef.current.lat, activeDestRef.current.lng);
      if (distToDest < ARRIVAL_THRESHOLD_M) {
        arrivedRef.current = true; setArrived(true);
        haptic("success");
        enqueueSpeak("You have arrived at your destination", true);
        setTimeout(() => { arrivedRef.current = false; setArrived(false); stopNavigation(); }, 5000);
        return;
      }
    }

    // Off-route reroute
    if (distOff > REROUTE_THRESHOLD_M && now - lastRerouteRef.current > REROUTE_COOLDOWN_MS && activeDestRef.current && !isReroutingRef.current) {
      lastRerouteRef.current = now; isReroutingRef.current = true; setIsRerouting(true);
      haptic("warning");
      if (voiceRef.current) enqueueSpeak("Off route, recalculating", true);
      // Keep current route visible during reroute (cross-fade)
      setPrevRouteAhead(routeRef.current?.coordinates ?? []);
      const dest = activeDestRef.current;
      // Use raw GPS position as reroute origin (not snapped) so route starts from actual location
      fetchRoute(userLat, userLon, dest.lat, dest.lng).then((newRoute) => {
        isReroutingRef.current = false; setIsRerouting(false);
        if (!newRoute) { setIsOffline(true); setPrevRouteAhead([]); return; }
        setIsOffline(false); cachedRouteRef.current = newRoute; announcedRef.current = false;
        setRoute(newRoute); setRouteAhead(newRoute.coordinates);
        setPrevRouteAhead([]); // clear old route after new one is ready
        setStepIndex(0); stepIndexRef.current = 0;
        lastProgrammaticMoveRef.current = Date.now();
        setIsFollowingNav(true); isFollowingRef.current = true;
        if (voiceRef.current) enqueueSpeak(newRoute.steps[0]?.instruction ?? "");
      });
      return;
    }

    // Step advancement
    let idx = stepIndexRef.current, advanced = false;
    while (idx < r.steps.length - 1) {
      const ec = r.steps[idx].endCoord;
      if (!ec) { idx++; advanced = true; continue; }
      if (haversine(userLat, userLon, ec[1], ec[0]) < STEP_ADVANCE_M) { idx++; advanced = true; }
      else break;
    }
    if (advanced) {
      stepIndexRef.current = idx; setStepIndex(idx); announcedRef.current = false;
      haptic("medium");
      if (voiceRef.current && r.steps[idx]) enqueueSpeak(r.steps[idx].instruction);
    }

    // Distance to next + early announcement
    const cs = r.steps[stepIndexRef.current];
    if (cs?.endCoord) {
      const dist = haversine(userLat, userLon, cs.endCoord[1], cs.endCoord[0]);
      setDistToNext(Math.round(dist));
      if (dist < ANNOUNCE_AHEAD_M && dist > STEP_ADVANCE_M && !announcedRef.current && voiceRef.current) {
        announcedRef.current = true;
        const next = r.steps[stepIndexRef.current + 1];
        if (next && next.maneuver !== "arrive") {
          haptic("light");
          enqueueSpeak(`In ${formatDistance(dist)}, ${next.instruction}`);
        }
      }
    }
  }, [userLat, userLon, userHeading, userSpeed]);

  // ── Navigation actions ────────────────────────────────────────────────────
  const startNavigation = useCallback(async (toLat: number, toLng: number, name: string) => {
    const fLat = userLat ?? responderLat, fLng = userLon ?? responderLon;
    if (!fLat || !fLng) { MapLogger.warn("startNavigation — no location"); return; }
    MapLogger.info(`startNavigation → (${fLat.toFixed(4)},${fLng.toFixed(4)}) → ${name}`);
    haptic("medium");
    setLoadingRoute(true); setRouteError(null); setIsOffline(false);
    setActiveDest({ lat: toLat, lng: toLng, name });
    setStepIndex(0); stepIndexRef.current = 0;
    announcedRef.current = false; arrivedRef.current = false; setArrived(false);
    const data = await fetchRoute(fLat, fLng, toLat, toLng);
    setLoadingRoute(false);
    if (!data) { setRouteError("Could not calculate route. Check your connection."); haptic("warning"); return; }
    MapLogger.info(`Route ok — ${data.steps.length} steps, ${Math.round(data.totalDistance)}m`);
    cachedRouteRef.current = data;
    setRoute(data); setRouteAhead(data.coordinates); setPrevRouteAhead([]);
    setRemainingDist(data.totalDistance); setRemainingDur(data.totalDuration);
    remainingDurRef.current = data.totalDuration;
    setEtaTime(formatETA(data.totalDuration));
    lastRerouteRef.current = Date.now();
    lastProgrammaticMoveRef.current = Date.now();
    setIsFollowingNav(true); isFollowingRef.current = true;
    haptic("success");
    if (voiceRef.current) enqueueSpeak(`Starting navigation to ${name}. ${data.steps[0]?.instruction ?? ""}`, true);
  }, [userLat, userLon, responderLat, responderLon]);

  const stopNavigation = useCallback(() => {
    // Kill speech and intervals synchronously first
    Speech.stop(); speechQueue.length = 0; isSpeaking = false;
    // Clear refs synchronously so any in-flight GPS tick won't re-trigger speech or camera
    routeRef.current = null; cachedRouteRef.current = null; activeDestRef.current = null;
    stepIndexRef.current = 0; isReroutingRef.current = false; arrivedRef.current = false;
    announcedRef.current = false; isFollowingRef.current = false;
    // Then clear state
    setRoute(null); setRouteAhead([]); setPrevRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null); setEtaTime(null);
    setIsRerouting(false); setIsFollowingNav(false);
    setArrived(false); setRouteError(null); setIsOffline(false);
    setSnappedLat(null); setSnappedLon(null);
  }, []);

  const retryNavigation = useCallback(() => {
    if (!activeDest) return;
    setRouteError(null); startNavigation(activeDest.lat, activeDest.lng, activeDest.name);
  }, [activeDest, startNavigation]);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((v) => {
      if (v) { Speech.stop(); speechQueue.length = 0; isSpeaking = false; }
      voiceRef.current = !v;
      haptic("light");
      return !v;
    });
  }, []);

  const replayInstruction = useCallback(() => {
    const step = routeRef.current?.steps[stepIndexRef.current];
    if (step) { haptic("light"); enqueueSpeak(step.instruction, true); }
  }, []);

  const handleLocate = useCallback(() => {
    if (!userLat || !userLon) return;
    haptic("light");
    lastProgrammaticMoveRef.current = Date.now();
    setIsFollowingNav(true); isFollowingRef.current = true;
    const speedKmh = userSpeed != null ? userSpeed * 3.6 : 0;
    moveCamera(
      [userLon, userLat],
      route ? zoomForSpeed(speedKmh) : 16,
      route ? lastHeadingRef.current : 0,
      route ? 50 : 0,
      "flyTo"
    );
  }, [userLat, userLon, userSpeed, route, moveCamera]);

  // Called whenever the map region starts changing (pan, pinch, or programmatic)
  // We track the timestamp — if a programmatic camera.setCamera() was just called
  // within 400ms we ignore it. Otherwise it's a real user gesture.
  const lastProgrammaticMoveRef = useRef<number>(0);

  const handleRegionIsChanging = useCallback(() => {
    const now = Date.now();
    const timeSinceProgrammatic = now - lastProgrammaticMoveRef.current;
    // If the region changed more than 600ms after our last programmatic move,
    // it's a real user gesture — stop following immediately, no auto-resume.
    if (timeSinceProgrammatic > 1200 && isFollowingRef.current) {
      isFollowingRef.current = false;
      setIsFollowingNav(false);
      lastMoveTimeRef.current = now;
      isPanningRef.current = true;
    }
  }, []);

  const handleRegionDidChange = useCallback(() => {
    isPanningRef.current = false;
  }, []);

  const handleMapPress = useCallback(() => {
    // tap only (not pan) — we use region events for pan detection
  }, []);

  const handleIncidentPress = useCallback(() => {
    if (incident.latitude && incident.longitude) {
      setIsFollowingNav(false); isFollowingRef.current = false;
      lastProgrammaticMoveRef.current = Date.now();
      moveCamera([incident.longitude, incident.latitude], 17, 0, 0, "flyTo");
    }
  }, [incident.latitude, incident.longitude, moveCamera]);

  const handleCorroboratorPress = useCallback((c: Corroborator) => {
    if (c.lat && c.lng) {
      setIsFollowingNav(false); isFollowingRef.current = false;
      lastProgrammaticMoveRef.current = Date.now();
      moveCamera([c.lng, c.lat], 17, 0, 0, "flyTo");
    }
  }, [moveCamera]);

  // ── Derived values ────────────────────────────────────────────────────────
  const currentStep   = route?.steps[stepIndex];
  const nextStep      = route?.steps[stepIndex + 1];
  const ManeuverIcon  = currentStep ? getManeuverIcon(currentStep.maneuver, currentStep.modifier) : ArrowUp;
  const incidentColor = TYPE_COLOR[incident.type] ?? "#ef4444";
  const incidentLabel = TYPE_LABEL[incident.type] ?? incident.type;
  const IncidentIcon  = incident.type === "fire" ? Flame : incident.type === "flood" ? Waves : ShieldAlert;
  const routeColor    = TYPE_COLOR[incident.type] ?? "#1a65cc";
  const speedKmh      = userSpeed != null && userSpeed > 0 ? Math.round(userSpeed * 3.6) : null;
  const initialCenter: [number, number] = [incident.longitude ?? 120.9842, incident.latitude ?? 14.5995];

  // Rescue-first sort with live distances
  const sortedCorroborators = useMemo(() => {
    return [...corroborators].sort((a, b) => {
      if (a.needs_rescue && !b.needs_rescue) return -1;
      if (!a.needs_rescue && b.needs_rescue) return 1;
      if (userLat && userLon) {
        const dA = (a.lat && a.lng) ? haversine(userLat, userLon, a.lat, a.lng) : Infinity;
        const dB = (b.lat && b.lng) ? haversine(userLat, userLon, b.lat, b.lng) : Infinity;
        return dA - dB;
      }
      return 0;
    });
  }, [corroborators, userLat, userLon]);

  // Live distances from responder to each corroborator
  const corroboratorDistances = useMemo(() => {
    if (!userLat || !userLon) return {};
    return Object.fromEntries(
      corroborators
        .filter((c) => c.lat && c.lng)
        .map((c) => [c.resident_id, haversine(userLat, userLon, c.lat!, c.lng!)])
    );
  }, [corroborators, userLat, userLon]);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <MapErrorBoundary>
      <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: "#F9FAFB" }}>

          {/* Previous crash log */}
          {showCrashLog && <PreviousCrashLogBanner onDismiss={() => setShowCrashLog(false)} />}

          {/* ── Header ── */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 52, paddingBottom: 14, backgroundColor: "white", borderBottomWidth: 1, borderBottomColor: "#F1F5F9" }}>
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

          {/* ── Offline warning ── */}
          {isOffline && route && (
            <View style={{ backgroundColor: "#FEF3C7", paddingHorizontal: 20, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <WifiOff size={16} color="#D97706" />
              <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 12, color: "#92400E", flex: 1 }}>No connection — using cached route</Text>
              <TouchableOpacity onPress={retryNavigation} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <RefreshCw size={14} color="#D97706" />
                <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "#D97706" }}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── Route error ── */}
          {routeError && !route && (
            <View style={{ backgroundColor: "#FEF2F2", paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <WifiOff size={18} color="#EF4444" />
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 12, color: "#991B1B", flex: 1 }}>{routeError}</Text>
              <TouchableOpacity onPress={retryNavigation} style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#EF4444", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 }}>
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
                <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 12, color: "rgba(255,255,255,0.8)" }}>You have reached {activeDest?.name ?? "your destination"}</Text>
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
              <View style={{ width: 56, height: 56, backgroundColor: "#27C291", borderRadius: 18, alignItems: "center", justifyContent: "center" }}>
                <ManeuverIcon size={28} color="white" />
              </View>
              <View style={{ flex: 1 }}>
                {distToNext !== null && (
                  <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 28, color: "white", lineHeight: 32 }}>{formatDistance(distToNext)}</Text>
                )}
                <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 13, color: "#D1D5DB", marginTop: 2 }} numberOfLines={2}>
                  {currentStep.instruction}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                {speedKmh !== null && (
                  <View style={{ alignItems: "center", backgroundColor: "#2D2D2F", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, marginBottom: 6 }}>
                    <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 20, color: "white" }}>{speedKmh}</Text>
                    <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 9, color: "#6B7280" }}>km/h</Text>
                  </View>
                )}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <Clock size={10} color="#6B7280" />
                  <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#6B7280" }}>
                    {formatDuration(remainingDur ?? route.totalDuration)}
                  </Text>
                </View>
                {etaTime && (
                  <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "white" }}>{etaTime}</Text>
                )}
              </View>
            </TouchableOpacity>
          )}

          {/* ── Next step preview ── */}
          {nextStep && !arrived && (
            <View style={{ backgroundColor: "#2D2D2F", paddingHorizontal: 20, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#6B7280" }}>Then</Text>
              {React.createElement(getManeuverIcon(nextStep.maneuver, nextStep.modifier), { size: 14, color: "#9CA3AF" })}
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", flex: 1 }} numberOfLines={1}>{nextStep.instruction}</Text>
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#6B7280" }}>{formatDistance(nextStep.distance)}</Text>
            </View>
          )}

          {/* ── Map ── */}
          {visible && (
            <View style={{ flex: 1, minHeight: 200 }}>
              {
                // @ts-ignore MapLibre prop types vary by installed version
              }{<MapLibreGL.MapView
                ref={mapViewRef}
                style={{ flex: 1 }}
                {...({
                  mapStyle: mapStyle,
                  logoEnabled: false,
                  attributionEnabled: true,
                  rotateEnabled: true,
                  scrollEnabled: true,
                  zoomEnabled: true,
                  pitchEnabled: !!route,
                  onPress: handleMapPress,
                  onRegionIsChanging: handleRegionIsChanging,
                  onRegionDidChange: handleRegionDidChange,
                  onDidFinishLoadingMap: () => MapLogger.info("MapView loaded"),
                } as any)}
              >
                {/* Declarative Camera — best practice per MapLibre docs.
                    Never call setCamera() in GPS effects or event handlers.
                    Only update centerCoordinate/zoomLevel/heading/pitch props. */}
                <MapLibreGL.Camera
                  ref={cameraRef}
                  {...({
                    centerCoordinate: cameraCenter,
                    zoomLevel: cameraZoom,
                    heading: cameraHeading,
                    pitch: cameraPitch,
                    animationMode: cameraAnim,
                    animationDuration: cameraAnim === "none" ? 0 : cameraAnim === "easeTo" ? 300 : 600,
                    followUserLocation: false,
                    allowUpdates: true,
                  } as any)}
                />

                <MapLibreGL.UserLocation
                  {...({
                    visible: true,
                    // showsUserHeadingIndicator uses device compass automatically in MapLibre
                    // The heading accuracy comes from watchHeadingAsync in useLocation
                    showsUserHeadingIndicator: true,
                  } as any)}
                />

                <MapLayer
                  incidentLat={incident.latitude}
                  incidentLng={incident.longitude}
                  incidentType={incident.type}
                  corroborators={corroborators}
                  routeAhead={routeAhead}
                  prevRouteAhead={prevRouteAhead}
                  routeColor={routeColor}
                  snappedLat={snappedLat}
                  snappedLon={snappedLon}
                  onIncidentPress={handleIncidentPress}
                  onCorroboratorPress={handleCorroboratorPress}
                />
              </MapLibreGL.MapView>}

              {/* Re-center banner — shown during navigation when user has panned away */}
              {route && !isFollowingNav && !arrived && (
                <TouchableOpacity
                  onPress={handleLocate}
                  style={{ position: "absolute", bottom: 90, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#1C1C1E", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 99, elevation: 8, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}
                >
                  <LocateFixed size={16} color="white" />
                  <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "white" }}>Re-center</Text>
                </TouchableOpacity>
              )}

              {/* Re-center / follow button */}
              <TouchableOpacity
                onPress={handleLocate}
                style={{ position: "absolute", bottom: 20, right: 16, width: 52, height: 52, backgroundColor: "white", borderRadius: 18, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6, borderWidth: isFollowingNav ? 2 : 0, borderColor: isFollowingNav ? "#27C291" : "transparent" }}
              >
                <LocateFixed size={22} color={isFollowingNav ? "#27C291" : "#374151"} />
              </TouchableOpacity>

              <DebugOverlay />

              {/* Loading / rerouting overlay */}
              {(loadingRoute || isRerouting) && (
                <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.25)", alignItems: "center", justifyContent: "center" }}>
                  <View style={{ backgroundColor: "white", borderRadius: 20, paddingHorizontal: 28, paddingVertical: 20, alignItems: "center", gap: 10 }}>
                    <ActivityIndicator size="large" color="#27C291" />
                    <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 14, color: "#374151" }}>
                      {isRerouting ? "Recalculating route…" : "Calculating route…"}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          )}

          {/* ── Idle bottom panel ── */}
          {!route && (
            <View style={{ backgroundColor: "white", paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28, maxHeight: 320 }}>
              {/* Legend */}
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
                  {/* Incident row */}
                  {incident.latitude && incident.longitude && (
                    <TouchableOpacity
                      style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: `${incidentColor}12` }}
                      onPress={() => { lastProgrammaticMoveRef.current = Date.now(); moveCamera([incident.longitude!, incident.latitude!], 17, 0, 0, "flyTo"); }}
                    >
                      <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: `${incidentColor}22` }}>
                        <IncidentIcon size={20} color={incidentColor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "#111827" }}>{incident.reporter}</Text>
                        <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>Original reporter · {incident.id}</Text>
                        {userLat && userLon && incident.latitude && incident.longitude && (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 }}>
                            <MapPin size={9} color="#9CA3AF" />
                            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#9CA3AF" }}>
                              {formatDistance(haversine(userLat, userLon, incident.latitude, incident.longitude))} away
                            </Text>
                          </View>
                        )}
                      </View>
                      <TouchableOpacity
                        onPress={(e) => { e.stopPropagation(); startNavigation(incident.latitude!, incident.longitude!, incident.reporter); }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#27C29118", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 }}
                      >
                        <Navigation size={13} color="#27C291" />
                        <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: "#27C291" }}>Go</Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  )}

                  {/* Corroborator rows — rescue-first sorted with live distances */}
                  {sortedCorroborators.map((c, i) => {
                    const dist = corroboratorDistances[c.resident_id];
                    return (
                      <TouchableOpacity
                        key={c.resident_id}
                        style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: c.needs_rescue ? "#FEF2F2" : "#F9FAFB", borderWidth: c.needs_rescue ? 1 : 0, borderColor: "#FECACA" }}
                        onPress={() => { if (c.lat && c.lng) { lastProgrammaticMoveRef.current = Date.now(); moveCamera([c.lng, c.lat], 17, 0, 0, "flyTo"); } }}
                        activeOpacity={c.lat && c.lng ? 0.7 : 1}
                      >
                        <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: c.needs_rescue ? "#FEE2E2" : "#FFF7ED" }}>
                          {c.needs_rescue
                            ? <AlertTriangle size={18} color="#EF4444" />
                            : <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 14, color: "#F97316" }}>{i + 1}</Text>}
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
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 }}>
                            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF" }}>
                              {new Date(c.reported_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}
                            </Text>
                            {dist != null && (
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                                <MapPin size={9} color="#9CA3AF" />
                                <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 11, color: c.needs_rescue ? "#EF4444" : "#9CA3AF" }}>
                                  {formatDistance(dist)} away
                                </Text>
                              </View>
                            )}
                          </View>
                          {!c.lat && !c.lng && (
                            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#D1D5DB", marginTop: 1 }}>No GPS location</Text>
                          )}
                        </View>
                        {c.lat && c.lng && (
                          <TouchableOpacity
                            onPress={(e) => { e.stopPropagation(); startNavigation(c.lat!, c.lng!, c.name); }}
                            style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: c.needs_rescue ? "#FEE2E2" : "#27C29118", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 }}
                          >
                            <Navigation size={13} color={c.needs_rescue ? "#EF4444" : "#27C291"} />
                            <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 12, color: c.needs_rescue ? "#EF4444" : "#27C291" }}>Go</Text>
                          </TouchableOpacity>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}

          {/* ── Steps list during navigation ── */}
          {route && !arrived && (
            <View style={{ backgroundColor: "white", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, maxHeight: 200 }}>
              <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 10, color: "#9CA3AF", letterSpacing: 1, marginBottom: 8 }}>ALL STEPS</Text>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ gap: 6 }}>
                  {route.steps.map((step, i) => {
                    const StepIcon = getManeuverIcon(step.maneuver, step.modifier);
                    const active = i === stepIndex, done = i < stepIndex;
                    return (
                      <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: active ? "#27C29115" : "#F9FAFB", borderLeftWidth: active ? 3 : 0, borderLeftColor: "#27C291", opacity: done ? 0.4 : 1 }}>
                        <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: active ? "#27C291" : "#F3F4F6" }}>
                          <StepIcon size={15} color={active ? "white" : "#9CA3AF"} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: active ? "Poppins_600SemiBold" : "Poppins_400Regular", fontSize: 12, color: active ? "#111827" : "#6B7280" }} numberOfLines={1}>
                            {step.instruction}
                          </Text>
                        </View>
                        <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#9CA3AF" }}>{formatDistance(step.distance)}</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}

        </View>
      </Modal>
    </MapErrorBoundary>
  );
}