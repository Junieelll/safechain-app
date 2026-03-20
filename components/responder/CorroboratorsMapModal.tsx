/**
 * CorroboratorsMapModal — Production Emergency Navigation
 *
 * Map:     @maplibre/maplibre-react-native + MapTiler Streets / Dark (auto night mode)
 * Routing: GraphHopper driving API
 *
 * Fixes applied in this version:
 *  [FIX-1]  Speed jumping — 8-sample rolling window + median filter + EMA smoothing
 *  [FIX-2]  Blue dot not updating — UserLocationLayer always rendered from live hook
 *  [FIX-3]  Polyline jumps — setRouteAhead only called when closestIdx actually changes
 *  [FIX-4]  Locate button: stamp lastProgrammaticMoveRef in handleLocate before moveCamera
 *  [FIX-5]  handleIncidentPress / handleCorroboratorPress: restore manual stamps
 *  [FIX-6]  Gyro / DR never activated — moved to separate useEffect([isNavigating])
 *           in useLocation so it correctly starts when navigation begins
 *
 * Honest note on "commercial map smoothness":
 *  Google Maps / Waze use proprietary map-matching and server-side road-snap APIs
 *  that are NOT available on free tiers. What we CAN do (and do here):
 *   - Kalman-filter GPS lat/lon
 *   - Snap dot to nearest route segment (projectOntoRoute)
 *   - Median + EMA speed smoothing
 *   - Gyro-fused heading (no compass lag)
 *   - Camera easeTo (300ms) with bearing lookahead so map rotates smoothly
 *   - Polyline only redraws when route index changes (not every GPS tick)
 *  This is the best possible with free GraphHopper + MapLibre + Expo GPS.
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
  AlertTriangle,
  Clock,
  MapPin,
} from "lucide-react-native";
import * as Speech from "expo-speech";
import * as Haptics from "expo-haptics";
import * as KeepAwake from "expo-keep-awake";
import { useLocation } from "@/hooks/useLocation";

MapLibreGL.setAccessToken(null);

// ── Error boundary ─────────────────────────────────────────────────────────────

class MapErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: string | null; stack: string | null }
> {
  state = { error: null, stack: null };
  static getDerivedStateFromError(e: any) {
    return { error: e?.message ?? String(e), stack: e?.stack ?? null };
  }
  componentDidCatch(error: any) {
    console.error("[MapBoundary]", error?.message ?? error);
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
              <Text style={{ color: "#94a3b8", fontSize: 10, fontFamily: "monospace", lineHeight: 16 }}>
                {this.state.stack}
              </Text>
            </ScrollView>
          )}
          <TouchableOpacity
            onPress={() => this.setState({ error: null, stack: null })}
            style={{ marginTop: 16, backgroundColor: "#27C291", borderRadius: 12, padding: 14, alignItems: "center" }}
          >
            <Text style={{ color: "white", fontWeight: "700" }}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

// ── Types ──────────────────────────────────────────────────────────────────────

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

// ── Constants ──────────────────────────────────────────────────────────────────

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

const REROUTE_THRESHOLD_M  = 50;
const STEP_ADVANCE_M       = 18;
const REROUTE_COOLDOWN_MS  = 10_000;
const ARRIVAL_THRESHOLD_M  = 15;
const ANNOUNCE_AHEAD_M     = 80;
const GPS_THROTTLE_MS      = 150;
const HEADING_CHANGE_THRESHOLD = 8;   // degrees — prevents straight-road jitter
const BEARING_LOOKAHEAD        = 4;   // route points ahead — lower = tighter turn tracking

const SPEED_ZOOM: [number, number][] = [
  [0,   17],
  [20,  16.5],
  [40,  16],
  [70,  15],
  [100, 14],
];

const GH_API_KEY   = "ac4ca203-9630-47b1-aeb4-8d4447587100";
const GH_ROUTE_URL = `https://graphhopper.com/api/1/route?key=${GH_API_KEY}`;

// ── Night mode ─────────────────────────────────────────────────────────────────

function isNightTime(): boolean {
  const h = new Date().getHours();
  return h >= 18 || h < 6;
}

const MAPTILER_KEY = "XTXjcHDPMSRZi9uVEw8c";

function buildMapStyle(dark: boolean): string {
  const style = dark ? "streets-v2-dark" : "streets-v2";
  return JSON.stringify({
    version: 8,
    // Glyphs are required for SymbolLayer text (pin labels, numbers).
    // Without this, all text/icon layers silently fail on raster-only styles.
    glyphs: `https://api.maptiler.com/fonts/{fontstack}/{range}.pbf?key=${MAPTILER_KEY}`,
    sources: {
      maptiler: {
        type:      "raster",
        tiles:     [`https://api.maptiler.com/maps/${style}/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`],
        tileSize:  256,
        attribution: "© MapTiler © OpenStreetMap contributors",
        maxzoom:   20,
      },
    },
    layers: [{ id: "maptiler", type: "raster", source: "maptiler" }],
  });
}

// ── Haptics helper ─────────────────────────────────────────────────────────────

async function haptic(type: "light" | "medium" | "heavy" | "success" | "warning") {
  try {
    if (type === "success") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (type === "warning") await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    else if (type === "heavy")   await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    else if (type === "medium")  await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    else                         await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {}
}

// ── Pure helpers ───────────────────────────────────────────────────────────────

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
  const R  = 6_371_000;
  const φ1 = (lat1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180;
  const dφ = ((lat2 - lat1) * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const a  = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function geoBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = (lat1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const y  = Math.sin(dλ) * Math.cos(φ2);
  const x  = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function projectOntoRoute(
  userLat: number, userLon: number,
  coords: { latitude: number; longitude: number }[],
): { idx: number; distOff: number; snappedLat: number; snappedLon: number } {
  let bestIdx = 0, bestOff = Infinity;
  let snappedLat = userLat, snappedLon = userLon;

  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i].longitude,     ay = coords[i].latitude;
    const bx = coords[i + 1].longitude, by = coords[i + 1].latitude;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0
      ? Math.max(0, Math.min(1, ((userLon - ax) * dx + (userLat - ay) * dy) / lenSq))
      : 0;
    const pLat = ay + t * dy, pLon = ax + t * dx;
    const d = haversine(userLat, userLon, pLat, pLon);
    if (d < bestOff) {
      bestOff     = d;
      snappedLat  = pLat;
      snappedLon  = pLon;
      bestIdx = haversine(userLat, userLon, ay, ax) <= haversine(userLat, userLon, by, bx) ? i : i + 1;
    }
  }
  return { idx: bestIdx, distOff: bestOff, snappedLat, snappedLon };
}

function remainingDistanceAlongRoute(
  coords: { latitude: number; longitude: number }[],
  fromIdx: number,
): number {
  let d = 0;
  for (let i = fromIdx; i < coords.length - 1; i++)
    d += haversine(coords[i].latitude, coords[i].longitude, coords[i + 1].latitude, coords[i + 1].longitude);
  return d;
}

function zoomForSpeed(speedKmh: number): number {
  for (let i = SPEED_ZOOM.length - 1; i >= 0; i--)
    if (speedKmh >= SPEED_ZOOM[i][0]) return SPEED_ZOOM[i][1];
  return 17;
}

function getManeuverIcon(maneuver: string, modifier: string) {
  if (maneuver === "arrive") return CornerDownLeft;
  if (maneuver === "depart") return ArrowUp;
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

// ── GraphHopper routing ────────────────────────────────────────────────────────

async function fetchRoute(
  fromLat: number, fromLng: number,
  toLat: number,   toLng: number,
): Promise<RouteData | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    const res = await fetch(GH_ROUTE_URL, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        points:         [[fromLng, fromLat], [toLng, toLat]],
        vehicle:        "car",
        locale:         "en",
        instructions:   true,
        calc_points:    true,
        points_encoded: false,
        details:        [],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) { console.error(`[GH] HTTP ${res.status}`); return null; }

    const json = await res.json();
    if (!json.paths?.length) { console.error("[GH] no paths"); return null; }

    const path = json.paths[0];
    const coordinates: { latitude: number; longitude: number }[] =
      path.points.coordinates.map(([lng, lat]: [number, number]) => ({ latitude: lat, longitude: lng }));

    const steps: RouteStep[] = (path.instructions ?? []).map((inst: any) => {
      const endIdx = inst.interval?.[1] ?? null;
      const endCoord: [number, number] | null =
        endIdx != null && coordinates[endIdx]
          ? [coordinates[endIdx].longitude, coordinates[endIdx].latitude]
          : null;
      return {
        instruction: inst.text ?? "Continue",
        distance:    inst.distance ?? 0,
        duration:    inst.time ? inst.time / 1000 : 0,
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
      totalDuration: path.time ? path.time / 1000 : 0,
      stepStartDistances,
    };
  } catch (err: any) {
    console.error("[GH] fetchRoute:", err?.message);
    return null;
  }
}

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

// ── Speech queue ───────────────────────────────────────────────────────────────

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
      language:  "en-US",
      rate:      0.92,
      pitch:     1.0,
      onDone:    () => { isSpeaking = false; drainSpeechQueue(); },
      onError:   () => { isSpeaking = false; drainSpeechQueue(); },
      onStopped: () => { isSpeaking = false; },
    });
  } catch { isSpeaking = false; }
}

// ── Memoized MapLayer ──────────────────────────────────────────────────────────
// Only re-renders when route geometry or marker positions actually change.
// [FIX-3] Polyline only redraws when routeAhead reference changes, which only
// happens when closestIdx changes (not every GPS tick).

interface MapLayerProps {
  incidentLat: number | null;
  incidentLng: number | null;
  incidentType: string;
  corroborators: Corroborator[];
  routeAhead: { latitude: number; longitude: number }[];
  prevRouteAhead: { latitude: number; longitude: number }[];
  routeColor: string;
  snappedLat: number | null;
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
      {/* Previous route — fades out during reroute */}
      {prevRouteAhead.length >= 2 && (
        <MapLibreGL.ShapeSource id="prev-route" shape={prevRouteGeoJSON}>
          <MapLibreGL.LineLayer
            id="prev-route-layer"
            style={{
              lineColor:   "#94a3b8",
              lineWidth:   5,
              lineCap:     "round" as any,
              lineJoin:    "round" as any,
              lineOpacity: 0.5,
            }}
          />
        </MapLibreGL.ShapeSource>
      )}

      {/* Active route — 3-layer style (shadow + casing + fill) */}
      {routeAhead.length >= 2 && (
        <>
          <MapLibreGL.ShapeSource id="route-shadow" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer
              id="route-shadow-layer"
              style={{ lineColor: "#00000033", lineWidth: 14, lineCap: "round" as any, lineJoin: "round" as any }}
            />
          </MapLibreGL.ShapeSource>
          <MapLibreGL.ShapeSource id="route-casing" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer
              id="route-casing-layer"
              style={{ lineColor: "#ffffff", lineWidth: 11, lineCap: "round" as any, lineJoin: "round" as any }}
            />
          </MapLibreGL.ShapeSource>
          <MapLibreGL.ShapeSource id="route-line" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer
              id="route-line-layer"
              style={{ lineColor: routeColor, lineWidth: 7, lineCap: "round" as any, lineJoin: "round" as any }}
            />
          </MapLibreGL.ShapeSource>
        </>
      )}

      {/* Incident pin — ShapeSource+CircleLayer works on raster styles (dark/light).
           PointAnnotation with RN View children silently fails on MapTiler raster. */}
      {incidentLat != null && incidentLng != null && (() => {
        const incidentGeoJSON: GeoJSON.Feature<GeoJSON.Point> = {
          type: "Feature",
          geometry: { type: "Point", coordinates: [incidentLng, incidentLat] },
          properties: { type: "incident" },
        };
        return (
          <MapLibreGL.ShapeSource
            id="incident-pin-src"
            shape={incidentGeoJSON}
            onPress={onIncidentPress}
          >
            {/* White border ring */}
            <MapLibreGL.CircleLayer
              id="incident-pin-border"
              style={{
                circleRadius:      26,
                circleColor:       "white",
                circlePitchAlignment: "map" as any,
              } as any}
            />
            {/* Colored fill */}
            <MapLibreGL.CircleLayer
              id="incident-pin-fill"
              style={{
                circleRadius:      22,
                circleColor:       incidentColor,
                circlePitchAlignment: "map" as any,
              } as any}
            />
            {/* Icon letter — works on both light and dark raster styles */}
            <MapLibreGL.SymbolLayer
              id="incident-pin-label"
              style={{
                textField:        incidentType === "fire" ? "🔥" : incidentType === "flood" ? "🌊" : "⚠",
                textSize:         16,
                textAnchor:       "center" as any,
                textAllowOverlap: true,
                iconAllowOverlap: true,
              } as any}
            />
          </MapLibreGL.ShapeSource>
        );
      })()}

      {/* Corroborator pins — same ShapeSource approach */}
      {(() => {
        const valid = corroborators.filter((c) => c.lat && c.lng);
        if (valid.length === 0) return null;
        const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
          type: "FeatureCollection",
          features: valid.map((c, i) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [c.lng!, c.lat!] },
            properties: {
              id:           c.resident_id,
              needs_rescue: c.needs_rescue ? 1 : 0,
              label:        c.needs_rescue ? "!" : String(i + 1),
            },
          })),
        };
        return (
          <MapLibreGL.ShapeSource
            id="corr-pins-src"
            shape={fc}
            onPress={(e: any) => {
              const feat = e.features?.[0];
              if (!feat) return;
              const found = corroborators.find(c => c.resident_id === feat.properties?.id);
              if (found) onCorroboratorPress(found);
            }}
          >
            {/* Rescue pulse ring */}
            <MapLibreGL.CircleLayer
              id="corr-rescue-ring"
              filter={["==", ["get", "needs_rescue"], 1]}
              style={{
                circleRadius:      28,
                circleColor:       "rgba(239,68,68,0)",
                circleStrokeColor: "rgba(239,68,68,0.5)",
                circleStrokeWidth: 2,
                circlePitchAlignment: "map" as any,
              } as any}
            />
            {/* White border */}
            <MapLibreGL.CircleLayer
              id="corr-border"
              style={{
                circleRadius:      22,
                circleColor:       "white",
                circlePitchAlignment: "map" as any,
              } as any}
            />
            {/* Fill — red for rescue, orange for normal */}
            <MapLibreGL.CircleLayer
              id="corr-fill"
              style={{
                circleRadius: 19,
                circleColor: [
                  "case",
                  ["==", ["get", "needs_rescue"], 1], "#ef4444",
                  "#f97316",
                ] as any,
                circlePitchAlignment: "map" as any,
              } as any}
            />
            {/* Number / ! label */}
            <MapLibreGL.SymbolLayer
              id="corr-label"
              style={{
                textField:       ["get", "label"] as any,
                textSize:        13,
                textColor:       "white",
                textFont:        ["Open Sans Bold", "Arial Unicode MS Bold"] as any,
                textAnchor:      "center" as any,
                textAllowOverlap: true,
                iconAllowOverlap: true,
              } as any}
            />
          </MapLibreGL.ShapeSource>
        );
      })()}
    </>
  );
}, (prev, next) =>
  prev.routeAhead          === next.routeAhead &&
  prev.prevRouteAhead      === next.prevRouteAhead &&
  prev.routeColor          === next.routeColor &&
  prev.incidentLat         === next.incidentLat &&
  prev.incidentLng         === next.incidentLng &&
  prev.incidentType        === next.incidentType &&
  prev.corroborators       === next.corroborators &&
  prev.onIncidentPress     === next.onIncidentPress &&
  prev.onCorroboratorPress === next.onCorroboratorPress
);

// ── Heading cone helpers ───────────────────────────────────────────────────────

const CONE_BUCKET = 3;
function quantizeHeading(h: number): number {
  return Math.round(h / CONE_BUCKET) * CONE_BUCKET;
}

function buildCone(
  lat: number, lon: number,
  headingDeg: number,
  radiusM = 80,
  fov = 70,
  steps = 40,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const R      = 6_371_000;
  const toRad  = (d: number) => (d * Math.PI) / 180;
  const toDeg  = (r: number) => (r * 180) / Math.PI;
  const latCos = Math.cos(toRad(lat));
  const coords: [number, number][] = [[lon, lat]];
  for (let i = 0; i <= steps; i++) {
    const angle = toRad(headingDeg - fov / 2 + (i / steps) * fov);
    coords.push([
      lon + toDeg((radiusM * Math.sin(angle)) / (R * latCos)),
      lat + toDeg((radiusM * Math.cos(angle)) / R),
    ]);
  }
  coords.push([lon, lat]);
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
}

// ── UserLocationLayer ──────────────────────────────────────────────────────────
// Kept separate from MapLayer so heading updates never cause route/markers to redraw.
// [FIX-2] Always rendered from locationHook — not from props that may be null.

interface UserLocationLayerProps {
  lat: number;
  lon: number;
  heading: number | null;
  accuracy: number | null;
  zoom: number;
}

// Meters-per-pixel at a given zoom and latitude.
function metersPerPixel(zoom: number, lat: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

const UserLocationLayer = memo(function UserLocationLayer({
  lat, lon, heading, accuracy, zoom,
}: UserLocationLayerProps) {
  const qHeading = heading != null ? quantizeHeading(heading) : null;

  // Cone radius scales with zoom so it always appears ~80px long on screen.
  // At zoom 17 (street level) ~10m. At zoom 12 (city) ~300m.
  const coneRadiusM = useMemo(() => {
    const mpp = metersPerPixel(zoom, lat);
    return Math.min(2000, Math.max(30, mpp * 80));
  }, [zoom, lat]);

  const coneGeoJSON = useMemo(
    () => qHeading != null ? buildCone(lat, lon, qHeading, coneRadiusM) : null,
    [lat, lon, qHeading, coneRadiusM],
  );

  const posGeoJSON = useMemo((): GeoJSON.Feature<GeoJSON.Point> => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties: {},
  }), [lat, lon]);

  // Accuracy halo also zoom-aware
  const accuracyPx = useMemo(() => {
    if (accuracy == null) return 18;
    const mpp = metersPerPixel(zoom, lat);
    return Math.min(200, Math.max(10, accuracy / mpp));
  }, [zoom, lat, accuracy]);

  return (
    <>
      {/* Accuracy halo */}
      <MapLibreGL.ShapeSource id="ul-accuracy" shape={posGeoJSON}>
        <MapLibreGL.CircleLayer
          id="ul-accuracy-layer"
          style={{
            circleRadius:         accuracyPx,
            circleColor:          "rgba(59,130,246,0.06)",
            circleStrokeColor:    "rgba(59,130,246,0.18)",
            circleStrokeWidth:    1,
            circlePitchAlignment: "map" as any,
          } as any}
        />
      </MapLibreGL.ShapeSource>

      {/* Heading cone */}
      {coneGeoJSON && (
        <MapLibreGL.ShapeSource id="ul-cone" shape={coneGeoJSON}>
          <MapLibreGL.FillLayer
            id="ul-cone-fill"
            style={{
              fillColor:        "rgba(59,130,246,0.14)",
              fillOutlineColor: "rgba(0,0,0,0)",
            } as any}
          />
        </MapLibreGL.ShapeSource>
      )}

      {/* User dot */}
      <MapLibreGL.ShapeSource id="ul-dot" shape={posGeoJSON}>
        <MapLibreGL.CircleLayer
          id="ul-dot-border"
          style={{
            circleRadius:         10,
            circleColor:          "white",
            circlePitchAlignment: "map" as any,
          } as any}
        />
        <MapLibreGL.CircleLayer
          id="ul-dot-fill"
          style={{
            circleRadius:         7,
            circleColor:          "#3b82f6",
            circlePitchAlignment: "map" as any,
          } as any}
        />
      </MapLibreGL.ShapeSource>
    </>
  );
},
// Custom comparator — skip re-render unless position/heading/accuracy meaningfully changed
(prev, next) =>
  quantizeHeading(prev.heading ?? 0) === quantizeHeading(next.heading ?? 0) &&
  Math.round(prev.lat * 100_000) === Math.round(next.lat * 100_000) &&
  Math.round(prev.lon * 100_000) === Math.round(next.lon * 100_000) &&
  prev.accuracy === next.accuracy &&
  Math.round(prev.zoom * 2) === Math.round(next.zoom * 2)
);

// ── Main component ─────────────────────────────────────────────────────────────

export default function CorroboratorsMapModal({
  visible, onClose, incident, corroborators,
  responderLat, responderLon,
}: CorroboratorsMapModalProps) {
  const [isNight,      setIsNight]      = useState(isNightTime());
  const [isNavigating, setIsNavigating] = useState(false);
  const mapStyle = buildMapStyle(isNight);

  useEffect(() => {
    const t = setInterval(() => setIsNight(isNightTime()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Always use the internal hook — this is the single source of truth for
  // position/heading/speed inside the modal. isNavigating activates gyro + DR.
  const locationHook = useLocation({ isNavigating });
  const userLat     = locationHook.latitude;
  const userLon     = locationHook.longitude;
  const userHeading = locationHook.heading;
  const userSpeed   = locationHook.speed;

  // ── Screen wake lock ───────────────────────────────────────────────────────
  useEffect(() => {
    if (isNavigating) KeepAwake.activateKeepAwakeAsync("nav").catch(() => {});
    else              KeepAwake.deactivateKeepAwake("nav");
    return () => { KeepAwake.deactivateKeepAwake("nav"); };
  }, [isNavigating]);

  // ── Camera refs and state ──────────────────────────────────────────────────
  const mapViewRef  = useRef<any>(null);
  const cameraRef   = useRef<any>(null);

  const [cameraCenter,  setCameraCenter]  = useState<[number, number]>([
    incident.longitude ?? 120.9842,
    incident.latitude  ?? 14.5995,
  ]);
  const [cameraZoom,    setCameraZoom]    = useState(14);
  const [cameraHeading, setCameraHeading] = useState(0);
  const [cameraPitch,   setCameraPitch]   = useState(0);
  const [cameraAnim,    setCameraAnim]    = useState<"flyTo" | "easeTo" | "none">("flyTo");

  const cameraCenterRef = useRef<[number, number]>([
    incident.longitude ?? 120.9842,
    incident.latitude  ?? 14.5995,
  ]);
  const cameraZoomRef = useRef(14);

  // [FIX-4,5] This ref is updated by BOTH handleLocate AND the GPS navigation
  // effect so the programmatic guard window stays fresh on every camera move.
  const lastProgrammaticMoveRef = useRef<number>(0);

  const moveCamera = useCallback((
    center: [number, number],
    zoom: number,
    heading = 0,
    pitch = 0,
    anim: "flyTo" | "easeTo" | "none" = "flyTo",
  ) => {
    cameraCenterRef.current = center;
    cameraZoomRef.current   = zoom;
    setCameraCenter(center);
    setCameraZoom(zoom);
    setCameraHeading(heading);
    setCameraPitch(pitch);
    setCameraAnim(anim);
  }, []);

  // ── UI state ───────────────────────────────────────────────────────────────
  const [route,         setRoute]         = useState<RouteData | null>(null);
  const [loadingRoute,  setLoadingRoute]  = useState(false);
  const [isRerouting,   setIsRerouting]   = useState(false);
  const [routeError,    setRouteError]    = useState<string | null>(null);
  const [activeDest,    setActiveDest]    = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [stepIndex,     setStepIndex]     = useState(0);
  const [voiceEnabled,  setVoiceEnabled]  = useState(true);
  const [isFollowingNav, setIsFollowingNav] = useState(false);
  const [arrived,       setArrived]       = useState(false);
  const [distToNext,    setDistToNext]    = useState<number | null>(null);
  const [remainingDist, setRemainingDist] = useState<number | null>(null);
  const [remainingDur,  setRemainingDur]  = useState<number | null>(null);
  const [routeAhead,    setRouteAhead]    = useState<{ latitude: number; longitude: number }[]>([]);
  const [prevRouteAhead, setPrevRouteAhead] = useState<{ latitude: number; longitude: number }[]>([]);
  const [snappedLat,    setSnappedLat]    = useState<number | null>(null);
  const [snappedLon,    setSnappedLon]    = useState<number | null>(null);
  const [isOffline,     setIsOffline]     = useState(false);
  const [etaTime,       setEtaTime]       = useState<string | null>(null);

  // ── Navigation refs ────────────────────────────────────────────────────────
  const routeRef       = useRef<RouteData | null>(null);
  const stepIndexRef   = useRef(0);
  const lastRerouteRef = useRef(0);
  const voiceRef       = useRef(true);
  const activeDestRef  = useRef<{ lat: number; lng: number; name: string } | null>(null);
  const isReroutingRef = useRef(false);
  const isFollowingRef = useRef(false);
  const arrivedRef     = useRef(false);
  const announcedRef   = useRef(false);
  const lastGpsTickRef = useRef(0);
  const cachedRouteRef = useRef<RouteData | null>(null);
  const remainingDurRef = useRef<number | null>(null);
  const lastHeadingRef     = useRef<number>(0);
  // Route bearing — the direction the road goes at the current position.
  // Used for camera heading during navigation (NOT the device/face heading).
  const routeBearingRef    = useRef<number>(0);
  const lastMoveTimeRef    = useRef<number>(0);
  const isPanningRef       = useRef<boolean>(false);
  // True while a finger is physically on the screen — the only reliable way
  // to distinguish a real user pan from a programmatic flyTo/easeTo animation.
  const userTouchActiveRef = useRef<boolean>(false);

  // [FIX-3] Track last route index — only call setRouteAhead when it actually changes
  const lastRouteIdxRef = useRef<number>(-1);

  // Sync state → refs
  useEffect(() => { routeRef.current       = route;          }, [route]);
  useEffect(() => { setIsNavigating(!!route);                }, [route]);
  useEffect(() => { stepIndexRef.current   = stepIndex;      }, [stepIndex]);
  useEffect(() => { voiceRef.current       = voiceEnabled;   }, [voiceEnabled]);
  useEffect(() => { activeDestRef.current  = activeDest;     }, [activeDest]);
  useEffect(() => { isReroutingRef.current = isRerouting;    }, [isRerouting]);
  useEffect(() => { isFollowingRef.current = isFollowingNav; }, [isFollowingNav]);
  useEffect(() => { remainingDurRef.current = remainingDur;  }, [remainingDur]);

  // Clear ETA when route clears
  useEffect(() => {
    if (!route) setEtaTime(null);
  }, [route]);

  // ── AppState: cache route on background ───────────────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s: AppStateStatus) => {
      if (s === "background" && routeRef.current) cachedRouteRef.current = routeRef.current;
    });
    return () => sub.remove();
  }, []);

  // ── Reset on close ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (visible) return;
    isFollowingRef.current = isReroutingRef.current = arrivedRef.current = announcedRef.current = false;
    lastRouteIdxRef.current = -1;
    speechQueue.length = 0; isSpeaking = false;
    setRoute(null); setRouteAhead([]); setPrevRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null); setEtaTime(null);
    setIsFollowingNav(false); setIsRerouting(false); setArrived(false);
    setRouteError(null); setIsOffline(false);
    setSnappedLat(null); setSnappedLon(null); setIsNavigating(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    return () => { Speech.stop(); speechQueue.length = 0; isSpeaking = false; };
  }, [visible]);

  // ── Main GPS effect ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!userLat || !userLon) return;
    const now = Date.now();
    if (now - lastGpsTickRef.current < GPS_THROTTLE_MS) return;
    lastGpsTickRef.current = now;

    const r = routeRef.current ?? cachedRouteRef.current;
    if (!r) return;

    const { idx: closestIdx, distOff, snappedLat: sLat, snappedLon: sLon } =
      projectOntoRoute(userLat, userLon, r.coordinates);

    // Snap-to-road for dot position
    setSnappedLat(sLat);
    setSnappedLon(sLon);

    // [FIX-3] Only update routeAhead (and trigger MapLayer re-render) when the
    // closest route index actually changed. On most GPS ticks closestIdx stays
    // the same, so the polyline never needlessly redraws.
    if (closestIdx !== lastRouteIdxRef.current) {
      lastRouteIdxRef.current = closestIdx;
      setRouteAhead(r.coordinates.slice(closestIdx));
    }

    const remDist = remainingDistanceAlongRoute(r.coordinates, closestIdx);
    setRemainingDist(remDist);

    // ETA: blend actual speed (70%) with GH predicted (30%)
    const completedDist = r.stepStartDistances[stepIndexRef.current] ?? 0;
    const speedMs = userSpeed != null && userSpeed > 0.5 ? userSpeed : null;
    let newRemDur: number;
    if (speedMs != null && remDist > 0) {
      const speedBased = remDist / speedMs;
      const ghBased    = r.totalDuration * (1 - Math.min(1, completedDist / (r.totalDistance || 1)));
      newRemDur = speedBased * 0.7 + ghBased * 0.3;
    } else {
      newRemDur = r.totalDuration * (1 - Math.min(1, completedDist / (r.totalDistance || 1)));
    }
    setRemainingDur(newRemDur);
    remainingDurRef.current = newRemDur;
    setEtaTime(formatETA(newRemDur));

    // ── Camera follow ──────────────────────────────────────────────────────
    if (isFollowingRef.current) {
      const curr = r.coordinates[closestIdx];
      const next = r.coordinates[Math.min(closestIdx + BEARING_LOOKAHEAD, r.coordinates.length - 1)];

      const routeBearing = geoBearing(curr.latitude, curr.longitude, next.latitude, next.longitude);
      routeBearingRef.current = routeBearing; // keep updated for handleLocate
      const rawHeading   = (userHeading != null && userHeading >= 0) ? userHeading : routeBearing;

      // Dynamic threshold: tighter during turns, wider on straights
      const bearingChange       = Math.abs(routeBearing - lastHeadingRef.current);
      const normalBearingChange = bearingChange > 180 ? 360 - bearingChange : bearingChange;
      const isTurning           = normalBearingChange > 15;
      const dynamicThreshold    = isTurning ? 3 : HEADING_CHANGE_THRESHOLD;

      const headingDelta    = Math.abs(rawHeading - lastHeadingRef.current);
      const normalizedDelta = headingDelta > 180 ? 360 - headingDelta : headingDelta;
      if (normalizedDelta > dynamicThreshold || lastHeadingRef.current === 0) {
        lastHeadingRef.current = rawHeading;
      }

      const speedKmh   = userSpeed != null ? userSpeed * 3.6 : 0;
      const newZoom    = zoomForSpeed(speedKmh);
      const [prevLon, prevLat] = cameraCenterRef.current;
      const movedMeters = haversine(prevLat, prevLon, sLat, sLon);
      const zoomChanged = Math.abs(newZoom - cameraZoomRef.current) > 0.3;

      // Don't push camera while user's finger is on screen — they may be panning.
      // userTouchActiveRef is true between touchStart and touchEnd on the map View.
      if ((movedMeters > 2 || zoomChanged) && !userTouchActiveRef.current) {
        moveCamera([sLon, sLat], newZoom, lastHeadingRef.current, 50, "easeTo");
      }
    }

    // ── Arrival detection ──────────────────────────────────────────────────
    if (!arrivedRef.current && activeDestRef.current) {
      const distToDest = haversine(userLat, userLon, activeDestRef.current.lat, activeDestRef.current.lng);
      if (distToDest < ARRIVAL_THRESHOLD_M) {
        arrivedRef.current = true; setArrived(true);
        haptic("success");
        enqueueSpeak("You have arrived at your destination", true);
        setTimeout(() => {
          arrivedRef.current = false; setArrived(false); stopNavigation();
        }, 5000);
        return;
      }
    }

    // ── Off-route reroute ──────────────────────────────────────────────────
    if (
      distOff > REROUTE_THRESHOLD_M &&
      now - lastRerouteRef.current > REROUTE_COOLDOWN_MS &&
      activeDestRef.current && !isReroutingRef.current
    ) {
      lastRerouteRef.current = now;
      isReroutingRef.current = true; setIsRerouting(true);
      haptic("warning");
      if (voiceRef.current) enqueueSpeak("Off route, recalculating", true);
      setPrevRouteAhead(routeRef.current?.coordinates ?? []);
      const dest = activeDestRef.current;
      fetchRoute(userLat, userLon, dest.lat, dest.lng).then((newRoute) => {
        isReroutingRef.current = false; setIsRerouting(false);
        if (!newRoute) { setIsOffline(true); setPrevRouteAhead([]); return; }
        setIsOffline(false);
        cachedRouteRef.current = newRoute;
        announcedRef.current   = false;
        lastRouteIdxRef.current = -1; // reset index tracker for new route
        setRoute(newRoute);
        setRouteAhead(newRoute.coordinates);
        setPrevRouteAhead([]);
        setStepIndex(0); stepIndexRef.current = 0;
        lastProgrammaticMoveRef.current = Date.now();
        setIsFollowingNav(true); isFollowingRef.current = true;
        if (voiceRef.current) enqueueSpeak(newRoute.steps[0]?.instruction ?? "");
      });
      return;
    }

    // ── Step advancement ───────────────────────────────────────────────────
    let idx = stepIndexRef.current, advanced = false;
    while (idx < r.steps.length - 1) {
      const ec = r.steps[idx].endCoord;
      if (!ec) { idx++; advanced = true; continue; }
      if (haversine(userLat, userLon, ec[1], ec[0]) < STEP_ADVANCE_M) { idx++; advanced = true; }
      else break;
    }
    if (advanced) {
      stepIndexRef.current = idx; setStepIndex(idx);
      announcedRef.current = false;
      haptic("medium");
      if (voiceRef.current && r.steps[idx]) enqueueSpeak(r.steps[idx].instruction);
    }

    // ── Distance to next + early announcement ─────────────────────────────
    const cs = r.steps[stepIndexRef.current];
    if (cs?.endCoord) {
      const dist = haversine(userLat, userLon, cs.endCoord[1], cs.endCoord[0]);
      setDistToNext(Math.round(dist));
      if (
        dist < ANNOUNCE_AHEAD_M && dist > STEP_ADVANCE_M &&
        !announcedRef.current && voiceRef.current
      ) {
        announcedRef.current = true;
        const next = r.steps[stepIndexRef.current + 1];
        if (next && next.maneuver !== "arrive") {
          haptic("light");
          enqueueSpeak(`In ${formatDistance(dist)}, ${next.instruction}`);
        }
      }
    }
  }, [userLat, userLon, userHeading, userSpeed]);

  // ── Navigation actions ─────────────────────────────────────────────────────
  const startNavigation = useCallback(async (toLat: number, toLng: number, name: string) => {
    const fLat = userLat ?? responderLat, fLng = userLon ?? responderLon;
    if (!fLat || !fLng) { console.warn("[Nav] no location"); return; }

    haptic("medium");
    setLoadingRoute(true); setRouteError(null); setIsOffline(false);
    setActiveDest({ lat: toLat, lng: toLng, name });
    setStepIndex(0); stepIndexRef.current = 0;
    announcedRef.current = false; arrivedRef.current = false; setArrived(false);
    lastRouteIdxRef.current = -1;

    const data = await fetchRoute(fLat, fLng, toLat, toLng);
    setLoadingRoute(false);
    if (!data) {
      setRouteError("Could not calculate route. Check your connection.");
      haptic("warning");
      return;
    }

    cachedRouteRef.current = data;
    setRoute(data);
    setRouteAhead(data.coordinates);
    setPrevRouteAhead([]);
    setRemainingDist(data.totalDistance);
    setRemainingDur(data.totalDuration);
    remainingDurRef.current = data.totalDuration;
    setEtaTime(formatETA(data.totalDuration));
    lastRerouteRef.current = Date.now();
    setIsFollowingNav(true); isFollowingRef.current = true;
    haptic("success");
    if (voiceRef.current)
      enqueueSpeak(`Starting navigation to ${name}. ${data.steps[0]?.instruction ?? ""}`, true);
    // Fly to user's position for nav start
    const speedKmh = userSpeed != null ? userSpeed * 3.6 : 0;
    moveCamera(
      [fLng, fLat],
      zoomForSpeed(speedKmh),
      lastHeadingRef.current,
      50,
      "flyTo",
    );
  }, [userLat, userLon, responderLat, responderLon, userSpeed, moveCamera]);

  const stopNavigation = useCallback(() => {
    Speech.stop(); speechQueue.length = 0; isSpeaking = false;
    routeRef.current = null; cachedRouteRef.current = null; activeDestRef.current = null;
    stepIndexRef.current = 0; isReroutingRef.current = false;
    arrivedRef.current   = false; announcedRef.current = false;
    isFollowingRef.current = false; lastRouteIdxRef.current = -1;
    setRoute(null); setRouteAhead([]); setPrevRouteAhead([]); setActiveDest(null);
    setStepIndex(0); setDistToNext(null); setRemainingDist(null); setRemainingDur(null);
    setEtaTime(null); setIsRerouting(false); setIsFollowingNav(false);
    setArrived(false); setRouteError(null); setIsOffline(false);
    setSnappedLat(null); setSnappedLon(null);
  }, []);

  const retryNavigation = useCallback(() => {
    if (!activeDest) return;
    setRouteError(null);
    startNavigation(activeDest.lat, activeDest.lng, activeDest.name);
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
    userTouchActiveRef.current = false;
    const speedKmh = userSpeed != null ? userSpeed * 3.6 : 0;

    if (route) {
      // Navigating: lock follow mode so GPS effect keeps camera on blue dot
      setIsFollowingNav(true); isFollowingRef.current = true;
      moveCamera(
        [userLon, userLat],
        zoomForSpeed(speedKmh),
        routeBearingRef.current,  // camera points along road, not face direction
        50,
        "flyTo",
      );
    } else {
      // Idle (no active navigation): just pan to current location once.
      // Do NOT lock follow — user might want to pan away after locating.
      setIsFollowingNav(false); isFollowingRef.current = false;
      moveCamera(
        [userLon, userLat],
        cameraZoomRef.current,  // preserve current zoom
        0,
        0,
        "flyTo",
      );
    }
  }, [userLat, userLon, userSpeed, route, moveCamera]);

  // onRegionIsChanging fires for EVERY frame of flyTo/easeTo animations (30-60x).
  // The 1200ms guard cannot reliably distinguish those from real user pans because
  // a 600ms flyTo animation is still firing events at T=1200ms+.
  // Solution: only unlock following when we KNOW a human finger is on the screen.
  // userTouchActiveRef is set true on touchStart and false on touchEnd/locate.
  // onRegionIsChanging then only acts when a real touch is active.
  const handleRegionIsChanging = useCallback(() => {
    if (!userTouchActiveRef.current) return; // programmatic move — ignore
    if (!isFollowingRef.current) return;
    isFollowingRef.current = false;
    setIsFollowingNav(false);
    lastMoveTimeRef.current = Date.now();
    isPanningRef.current = true;
  }, []);

  const handleRegionDidChange = useCallback(() => {
    isPanningRef.current = false;
  }, []);

  const handleMapPress = useCallback(() => {
    // tap only (not pan) — pan detection via region events + touch flag
  }, []);

  const handleIncidentPress = useCallback(() => {
    if (incident.latitude && incident.longitude) {
      setIsFollowingNav(false); isFollowingRef.current = false;
      lastProgrammaticMoveRef.current = Date.now();
      // Only force zoom in if currently zoomed out — preserve zoom if already close
      const zoom = cameraZoomRef.current < 15 ? 16 : cameraZoomRef.current;
      moveCamera([incident.longitude, incident.latitude], zoom, 0, 0, "flyTo");
    }
  }, [incident.latitude, incident.longitude, moveCamera]);

  const handleCorroboratorPress = useCallback((c: Corroborator) => {
    if (c.lat && c.lng) {
      setIsFollowingNav(false); isFollowingRef.current = false;
      lastProgrammaticMoveRef.current = Date.now();
      const zoom = cameraZoomRef.current < 15 ? 16 : cameraZoomRef.current;
      moveCamera([c.lng, c.lat], zoom, 0, 0, "flyTo");
    }
  }, [moveCamera]);

  // ── Derived values ─────────────────────────────────────────────────────────
  const currentStep  = route?.steps[stepIndex];
  const nextStep     = route?.steps[stepIndex + 1];
  const ManeuverIcon = currentStep ? getManeuverIcon(currentStep.maneuver, currentStep.modifier) : ArrowUp;
  const incidentColor = TYPE_COLOR[incident.type] ?? "#ef4444";
  const incidentLabel = TYPE_LABEL[incident.type] ?? incident.type;
  const IncidentIcon  = incident.type === "fire" ? Flame : incident.type === "flood" ? Waves : ShieldAlert;
  const routeColor    = TYPE_COLOR[incident.type] ?? "#1a65cc";

  // Speed display:
  //  - During navigation: always show, even 0 — hides if widget disappears mid-nav
  //  - Idle: hide below 0.3 m/s to avoid showing "0" while standing still
  const speedKmh = route
    ? Math.round((userSpeed ?? 0) * 3.6)
    : (userSpeed != null && userSpeed > 0.3 ? Math.round(userSpeed * 3.6) : null);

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

  const corroboratorDistances = useMemo(() => {
    if (!userLat || !userLon) return {};
    return Object.fromEntries(
      corroborators
        .filter((c) => c.lat && c.lng)
        .map((c) => [c.resident_id, haversine(userLat, userLon, c.lat!, c.lng!)])
    );
  }, [corroborators, userLat, userLon]);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <MapErrorBoundary>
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

          {/* ── Offline warning ── */}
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

          {/* ── Route error ── */}
          {routeError && !route && (
            <View style={{ backgroundColor: "#FEF2F2", paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <WifiOff size={18} color="#EF4444" />
              <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 12, color: "#991B1B", flex: 1 }}>
                {routeError}
              </Text>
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
              <View style={{ width: 56, height: 56, backgroundColor: "#27C291", borderRadius: 18, alignItems: "center", justifyContent: "center" }}>
                <ManeuverIcon size={28} color="white" />
              </View>
              <View style={{ flex: 1 }}>
                {distToNext !== null && (
                  <Text style={{ fontFamily: "Poppins_700Bold", fontSize: 28, color: "white", lineHeight: 32 }}>
                    {formatDistance(distToNext)}
                  </Text>
                )}
                <Text
                  style={{ fontFamily: "Poppins_500Medium", fontSize: 13, color: "#D1D5DB", marginTop: 2 }}
                  numberOfLines={2}
                >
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
              onTouchStart={() => { userTouchActiveRef.current = true; }}
              onTouchEnd={() => { userTouchActiveRef.current = false; }}
              onTouchCancel={() => { userTouchActiveRef.current = false; }}
            >
              {/* @ts-ignore MapLibre prop types vary by version */}
              <MapLibreGL.MapView
                ref={mapViewRef}
                style={{ flex: 1 }}
                {...({
                  mapStyle:               mapStyle,
                  logoEnabled:            false,
                  attributionEnabled:     true,
                  rotateEnabled:          true,
                  scrollEnabled:          true,
                  zoomEnabled:            true,
                  pitchEnabled:           !!route,
                  onPress:                handleMapPress,
                  onRegionIsChanging:     handleRegionIsChanging,
                  onRegionDidChange:      handleRegionDidChange,
                  onDidFinishLoadingMap:  () => console.log("[Map] loaded"),
                } as any)}
              >
                {/* Declarative Camera — ONLY way to move the camera */}
                <MapLibreGL.Camera
                  ref={cameraRef}
                  {...({
                    centerCoordinate: cameraCenter,
                    zoomLevel:        cameraZoom,
                    heading:          cameraHeading,
                    pitch:            cameraPitch,
                    animationMode:    cameraAnim,
                    animationDuration: cameraAnim === "none" ? 0 : cameraAnim === "easeTo" ? 300 : 600,
                    followUserLocation: false,
                    allowUpdates:     true,
                  } as any)}
                />

                {/* Hide built-in dot — our custom layer uses fused gyro heading */}
                <MapLibreGL.UserLocation {...({ visible: false } as any)} />

                {/* [FIX-2] Always render from locationHook — never hide the dot */}
                {userLat != null && userLon != null && (
                  <UserLocationLayer
                    lat={snappedLat ?? userLat}
                    lon={snappedLon ?? userLon}
                    heading={userHeading}
                    accuracy={locationHook.accuracy}
                    zoom={cameraZoom}
                  />
                )}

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
              </MapLibreGL.MapView>

              {/* Re-center banner — shown when user panned away during navigation */}
              {route && !isFollowingNav && !arrived && (
                <TouchableOpacity
                  onPress={handleLocate}
                  style={{
                    position: "absolute", bottom: 90, alignSelf: "center",
                    flexDirection: "row", alignItems: "center", gap: 8,
                    backgroundColor: "#1C1C1E", paddingHorizontal: 18, paddingVertical: 10,
                    borderRadius: 99, elevation: 8,
                    shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8,
                    shadowOffset: { width: 0, height: 3 },
                  }}
                >
                  <LocateFixed size={16} color="white" />
                  <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "white" }}>
                    Re-center
                  </Text>
                </TouchableOpacity>
              )}

              {/* Locate / follow button
                  - During navigation: green = locked on, grey = panned away
                  - Idle: always grey — just a "find me" button, no lock state */}
              <TouchableOpacity
                onPress={handleLocate}
                style={{
                  position: "absolute", bottom: 20, right: 16,
                  width: 52, height: 52, backgroundColor: "white", borderRadius: 18,
                  alignItems: "center", justifyContent: "center",
                  shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 8,
                  shadowOffset: { width: 0, height: 3 }, elevation: 6,
                  borderWidth: (route && isFollowingNav) ? 2 : 0,
                  borderColor:  (route && isFollowingNav) ? "#27C291" : "transparent",
                }}
              >
                <LocateFixed size={22} color={(route && isFollowingNav) ? "#27C291" : "#374151"} />
              </TouchableOpacity>

              {/* Speed widget */}
              {speedKmh !== null && (
                <View style={{
                  position: "absolute", bottom: 20, left: 16,
                  width: 64, height: 64, borderRadius: 20,
                  backgroundColor: "white", alignItems: "center", justifyContent: "center",
                  shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 8,
                  shadowOffset: { width: 0, height: 3 }, elevation: 6,
                  borderWidth: 2.5,
                  borderColor: speedKmh > 60 ? "#ef4444" : speedKmh > 40 ? "#f59e0b" : "#e5e7eb",
                }}>
                  <Text style={{
                    fontFamily: "Poppins_700Bold",
                    fontSize: speedKmh >= 100 ? 20 : 24,
                    color: speedKmh > 60 ? "#ef4444" : speedKmh > 40 ? "#f59e0b" : "#111827",
                    lineHeight: speedKmh >= 100 ? 22 : 26,
                  }}>
                    {speedKmh}
                  </Text>
                  <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 9, color: "#9CA3AF", letterSpacing: 0.5 }}>
                    km/h
                  </Text>
                </View>
              )}

              {/* Loading / rerouting overlay */}
              {(loadingRoute || isRerouting) && (
                <View style={{
                  position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                  backgroundColor: "rgba(0,0,0,0.25)",
                  alignItems: "center", justifyContent: "center",
                }}>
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
                      onPress={() => { const z = cameraZoomRef.current < 15 ? 16 : cameraZoomRef.current; moveCamera([incident.longitude!, incident.latitude!], z, 0, 0, "flyTo"); }}
                    >
                      <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: `${incidentColor}22` }}>
                        <IncidentIcon size={20} color={incidentColor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: "Poppins_600SemiBold", fontSize: 13, color: "#111827" }}>{incident.reporter}</Text>
                        <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>
                          Original reporter · {incident.id}
                        </Text>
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

                  {sortedCorroborators.map((c, i) => {
                    const dist = corroboratorDistances[c.resident_id];
                    return (
                      <TouchableOpacity
                        key={c.resident_id}
                        style={{
                          flexDirection: "row", alignItems: "center", gap: 12,
                          borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12,
                          backgroundColor: c.needs_rescue ? "#FEF2F2" : "#F9FAFB",
                          borderWidth: c.needs_rescue ? 1 : 0, borderColor: "#FECACA",
                        }}
                        onPress={() => { if (c.lat && c.lng) { const z = cameraZoomRef.current < 15 ? 16 : cameraZoomRef.current; moveCamera([c.lng, c.lat], z, 0, 0, "flyTo"); } }}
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
                            <Text style={{ fontFamily: "Poppins_400Regular", fontSize: 10, color: "#D1D5DB", marginTop: 1 }}>
                              No GPS location
                            </Text>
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
              <Text style={{ fontFamily: "Poppins_500Medium", fontSize: 10, color: "#9CA3AF", letterSpacing: 1, marginBottom: 8 }}>
                ALL STEPS
              </Text>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ gap: 6 }}>
                  {route.steps.map((step, i) => {
                    const StepIcon = getManeuverIcon(step.maneuver, step.modifier);
                    const active = i === stepIndex, done = i < stepIndex;
                    return (
                      <View
                        key={i}
                        style={{
                          flexDirection: "row", alignItems: "center", gap: 12,
                          paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14,
                          backgroundColor: active ? "#27C29115" : "#F9FAFB",
                          borderLeftWidth: active ? 3 : 0, borderLeftColor: "#27C291",
                          opacity: done ? 0.4 : 1,
                        }}
                      >
                        <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: active ? "#27C291" : "#F3F4F6" }}>
                          <StepIcon size={15} color={active ? "white" : "#9CA3AF"} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{ fontFamily: active ? "Poppins_600SemiBold" : "Poppins_400Regular", fontSize: 12, color: active ? "#111827" : "#6B7280" }}
                            numberOfLines={1}
                          >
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
    </MapErrorBoundary>
  );
}