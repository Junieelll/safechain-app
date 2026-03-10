import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
} from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { useMemo, useState, useCallback, useRef, useEffect } from "react";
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
} from "lucide-react-native";
import { Audio } from "expo-av";
import * as Speech from "expo-speech";
import { useLocation } from "@/hooks/useLocation";

// ─────────────────────────────────────────────────────────────────────────────
// IMPORTANT: Put your key in .env, never hardcode in source
// In app.config.js/ts: extra: { googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY }
// Then access: import Constants from "expo-constants"
//              const KEY = Constants.expoConfig?.extra?.googleMapsApiKey ?? ""
// ─────────────────────────────────────────────────────────────────────────────
import Constants from "expo-constants";
const GOOGLE_MAPS_KEY = "AIzaSyCUzGbpVBJoaD_Bv2ePSXfOw7WwlO_bjeM";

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
}

interface RouteStep {
  instruction: string;
  distance: number; // metres
  duration: number; // seconds
  maneuver: string;
  modifier: string;
  endCoord: [number, number] | null; // [lng, lat]
}

interface RouteData {
  coordinates: { latitude: number; longitude: number }[];
  steps: RouteStep[];
  totalDistance: number;
  totalDuration: number;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const TYPE_COLOR: Record<string, string> = {
  fire: "#ef4444",
  flood: "#3b82f6",
  crime: "#f59e0b",
};

const TYPE_LABEL: Record<string, string> = {
  fire: "Fire Emergency",
  flood: "Flood Emergency",
  crime: "Crime Emergency",
};

const REROUTE_THRESHOLD_M = 40;
const STEP_ADVANCE_M = 40;
const REROUTE_COOLDOWN_MS = 8_000;

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDistance(m: number) {
  return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;
}

function formatDuration(s: number) {
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getClosestPointOnRoute(
  userLat: number,
  userLon: number,
  coords: { latitude: number; longitude: number }[],
) {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = haversine(userLat, userLon, coords[i].latitude, coords[i].longitude);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  }
  return bestIdx;
}

function snapToRoute(
  userLat: number,
  userLon: number,
  coords: { latitude: number; longitude: number }[],
) {
  let best = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i].longitude,
      ay = coords[i].latitude;
    const bx = coords[i + 1].longitude,
      by = coords[i + 1].latitude;
    const dx = bx - ax,
      dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 0
        ? Math.max(
            0,
            Math.min(1, ((userLon - ax) * dx + (userLat - ay) * dy) / lenSq),
          )
        : 0;
    const d = haversine(userLat, userLon, ay + t * dy, ax + t * dx);
    if (d < best) best = d;
  }
  return best;
}

// Google Directions maneuver strings → icon
function getManeuverIcon(maneuver: string, modifier?: string) {
  const type = parseInt(maneuver);
  // ORS maneuver types: 0=left, 1=right, 2=sharp left, 3=sharp right
  // 4=slight left, 5=slight right, 6=straight, 10=arrive, 11=depart
  if (type === 10) return CornerDownLeft; // arrive
  if (type === 2) return CornerUpLeft; // sharp left
  if (type === 3) return CornerUpRight; // sharp right
  if (type === 0) return CornerUpLeft; // left
  if (type === 1) return CornerUpRight; // right
  if (type === 4) return ArrowUpLeft; // slight left
  if (type === 5) return ArrowUpRight; // slight right
  return ArrowUp; // straight/default
}

// Strip HTML tags Google Directions returns in html_instructions
function stripHtml(html: string) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Decode Google's encoded polyline format
function decodePolyline(
  encoded: string,
): { latitude: number; longitude: number }[] {
  const result: { latitude: number; longitude: number }[] = [];
  let idx = 0,
    lat = 0,
    lng = 0;
  while (idx < encoded.length) {
    let b: number,
      shift = 0,
      res = 0;
    do {
      b = encoded.charCodeAt(idx++) - 63;
      res |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += res & 1 ? ~(res >> 1) : res >> 1;

    shift = 0;
    res = 0;
    do {
      b = encoded.charCodeAt(idx++) - 63;
      res |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += res & 1 ? ~(res >> 1) : res >> 1;

    result.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return result;
}

async function setupAudio() {
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      staysActiveInBackground: true,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: false,
      playThroughEarpieceAndroid: false,
    });
  } catch {}
}

function speak(text: string) {
  try {
    Speech.stop();
    Speech.speak(text, { language: "en-US", rate: 0.5, pitch: 1.0 });
  } catch {}
}

// ── Google Directions API ─────────────────────────────────────────────────────
// Replaces OSRM entirely.
// - departure_time=now  → traffic-aware routing
// - alternatives=false  → single best route, faster response
// - language=en         → English instructions
// Free tier: 0 cost up to $200/month credit (~40 000 requests/month)

const ORS_KEY =
  "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6IjhhNTkxYjIyYzM1OTRmYmM5Nzc0OWZkZTYwOGRmMGEzIiwiaCI6Im11cm11cjY0In0=";

async function fetchRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): Promise<RouteData | null> {
  try {
    const url = `https://api.openrouteservice.org/v2/directions/driving-car?api_key=${ORS_KEY}&start=${fromLng},${fromLat}&end=${toLng},${toLat}`;

    const res = await fetch(url);
    const json = await res.json();

    if (!json.features?.length) {
      Alert.alert("ORS Failed", JSON.stringify(json?.error ?? "No routes"));
      return null;
    }

    const feature = json.features[0];
    const props = feature.properties;
    const segment = props.segments[0];

    // GeoJSON coordinates are [lng, lat] — flip them
    const coordinates = feature.geometry.coordinates.map(
      ([lng, lat]: [number, number]) => ({ latitude: lat, longitude: lng }),
    );

    const steps: RouteStep[] = segment.steps.map((step: any, i: number) => {
      const nextStep = segment.steps[i + 1];
      // ORS gives waypoint_index to find the end coordinate
      const endCoordRaw = nextStep
        ? feature.geometry.coordinates[nextStep.way_points[0]]
        : feature.geometry.coordinates[step.way_points[1]];

      return {
        instruction: step.instruction ?? "Continue",
        distance: step.distance,
        duration: step.duration,
        maneuver: step.type?.toString() ?? "0",
        modifier: step.instruction ?? "",
        endCoord: endCoordRaw ? [endCoordRaw[0], endCoordRaw[1]] : null,
      };
    });

    return {
      coordinates,
      steps,
      totalDistance: props.summary.distance,
      totalDuration: props.summary.duration,
    };
  } catch (err) {
    Alert.alert("Fetch Error", String(err));
    return null;
  }
}

// ── Marker views ──────────────────────────────────────────────────────────────

function IncidentPin({ type }: { type: string }) {
  const color = TYPE_COLOR[type] ?? "#ef4444";
  const Icon = type === "fire" ? Flame : type === "flood" ? Waves : ShieldAlert;
  return (
    <View
      style={{
        backgroundColor: color,
        borderColor: "white",
        borderWidth: 3,
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: "#000",
        shadowOpacity: 0.3,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 6,
        overflow: "hidden",
      }}
    >
      <Icon size={20} color="white" />
    </View>
  );
}

function CorroboratorPin({
  index,
  needsRescue,
}: {
  index: number;
  needsRescue: boolean;
}) {
  return (
    <View
      style={{
        backgroundColor: needsRescue ? "#ef4444" : "#f97316",
        borderColor: "white",
        borderWidth: 2.5,
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: "#000",
        shadowOpacity: 0.2,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 1 },
        elevation: 4,
      }}
    >
      <Text style={{ color: "white", fontSize: 13, fontWeight: "bold" }}>
        {index + 1}
      </Text>
    </View>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function CorroboratorsMapModal({
  visible,
  onClose,
  incident,
  corroborators,
  responderLat,
  responderLon,
}: CorroboratorsMapModalProps) {
  const { latitude: userLat, longitude: userLon } = useLocation();
  const mapRef = useRef<MapView>(null);

  const [route, setRoute] = useState<RouteData | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [isRerouting, setIsRerouting] = useState(false);
  const [activeDest, setActiveDest] = useState<{
    lat: number;
    lng: number;
    name: string;
  } | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isFollowingNav, setIsFollowingNav] = useState(false);

  // Refs — avoids stale closures in GPS effect
  const routeRef = useRef<RouteData | null>(null);
  const stepIndexRef = useRef(0);
  const lastRerouteRef = useRef(0);
  const voiceRef = useRef(true);
  const activeDestRef = useRef<{
    lat: number;
    lng: number;
    name: string;
  } | null>(null);
  const isReroutingRef = useRef(false);
  const isFollowingRef = useRef(false);
  const hasCenteredRef = useRef(false);
  const gpsBufferRef = useRef<{ lat: number; lon: number; ts: number }[]>([]);
  const [tracksChanges, setTracksChanges] = useState(true);
  const [markersReady, setMarkersReady] = useState(false);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  useEffect(() => {
    stepIndexRef.current = stepIndex;
  }, [stepIndex]);
  useEffect(() => {
    voiceRef.current = voiceEnabled;
  }, [voiceEnabled]);
  useEffect(() => {
    activeDestRef.current = activeDest;
  }, [activeDest]);
  useEffect(() => {
    isReroutingRef.current = isRerouting;
  }, [isRerouting]);
  useEffect(() => {
    isFollowingRef.current = isFollowingNav;
  }, [isFollowingNav]);

  // ── flyTo — only used when NOT in nav-follow mode ─────────────────────
  const flyTo = useCallback(
    (lat: number, lng: number, delta = 0.005, ms = 600) => {
      mapRef.current?.animateToRegion(
        {
          latitude: lat,
          longitude: lng,
          latitudeDelta: delta,
          longitudeDelta: delta,
        },
        ms,
      );
    },
    [],
  );

  useEffect(() => {
    if (visible) {
      const t = setTimeout(() => setMarkersReady(true), 1000);
      return () => clearTimeout(t);
    } else {
      setMarkersReady(false);
    }
  }, [visible]);

  // ── TTS setup / teardown ──────────────────────────────────────────────
  useEffect(() => {
    if (!visible) return;
    setupAudio();
    return () => {
      Speech.stop();
    };
  }, [visible]);

  // ── Reset when modal closes ───────────────────────────────────────────
  useEffect(() => {
    if (visible) return;
    hasCenteredRef.current = false;
    isFollowingRef.current = false;
    isReroutingRef.current = false;
    gpsBufferRef.current = [];
    setRoute(null);
    setActiveDest(null);
    setStepIndex(0);
    setIsFollowingNav(false);
    setIsRerouting(false);
  }, [visible]);

  // ── Fly to incident once map renders ─────────────────────────────────
  const onMapReady = useCallback(() => {
    if (hasCenteredRef.current || !incident.latitude || !incident.longitude)
      return;
    hasCenteredRef.current = true;
    setTimeout(
      () => flyTo(incident.latitude!, incident.longitude!, 0.01, 800),
      100,
    );
  }, [incident.latitude, incident.longitude, flyTo]);

  // ── GPS effect — reroute + step advance only, no camera calls ────────
  useEffect(() => {
    if (!userLat || !userLon) return;

    // ── Camera follow during navigation ──────────────────────────────
    if (isFollowingRef.current && routeRef.current) {
      mapRef.current?.animateCamera(
        {
          center: { latitude: userLat, longitude: userLon },
          heading: 0,
          pitch: 45,
          zoom: 18,
          altitude: 0,
        },
        { duration: 500 },
      );
    }

    const now = Date.now();
    const buf = gpsBufferRef.current;
    const last = buf[buf.length - 1];
    if (!last || haversine(last.lat, last.lon, userLat, userLon) > 1) {
      gpsBufferRef.current = [
        ...buf,
        { lat: userLat, lon: userLon, ts: now },
      ].slice(-6);
    }

    const r = routeRef.current;
    if (!r || isReroutingRef.current) return;

    // Reroute if off road
    const distOff = snapToRoute(userLat, userLon, r.coordinates);
    if (
      distOff > REROUTE_THRESHOLD_M &&
      now - lastRerouteRef.current > REROUTE_COOLDOWN_MS &&
      activeDestRef.current
    ) {
      lastRerouteRef.current = now;
      isReroutingRef.current = true;
      const dest = activeDestRef.current;
      setIsRerouting(true);
      if (voiceRef.current) speak("Recalculating route");

      fetchRoute(userLat, userLon, dest.lat, dest.lng).then((newRoute) => {
        isReroutingRef.current = false;
        setIsRerouting(false);
        if (!newRoute) return;
        setRoute(newRoute);
        setStepIndex(0);
        stepIndexRef.current = 0;
        gpsBufferRef.current = [{ lat: userLat, lon: userLon, ts: Date.now() }];
        if (voiceRef.current) speak(newRoute.steps[0]?.instruction ?? "");
      });
      return;
    }

    // Advance step(s) — while loop handles fast driving past multiple waypoints
    let idx = stepIndexRef.current;
    let advanced = false;
    while (idx < r.steps.length - 1) {
      const ec = r.steps[idx].endCoord;
      if (!ec) break;
      const [eLng, eLat] = ec;
      if (haversine(userLat, userLon, eLat, eLng) < STEP_ADVANCE_M) {
        idx++;
        advanced = true;
      } else break;
    }
    if (advanced) {
      stepIndexRef.current = idx;
      setStepIndex(idx);
      if (voiceRef.current) speak(r.steps[idx].instruction);
    }
  }, [userLat, userLon]);

  const startNavigation = useCallback(
    async (toLat: number, toLng: number, name: string) => {
      const fLat = responderLat ?? userLat;
      const fLng = responderLon ?? userLon;

      Alert.alert(
        "Nav Debug",
        `From: ${fLat}, ${fLng}\nTo: ${toLat}, ${toLng}`,
      );

      if (!fLat || !fLng) {
        Alert.alert("Nav Error", "No origin location available");
        return;
      }

      setLoadingRoute(true);
      setActiveDest({ lat: toLat, lng: toLng, name });
      setStepIndex(0);
      stepIndexRef.current = 0;
      gpsBufferRef.current = [{ lat: fLat, lon: fLng, ts: Date.now() }];

      const data = await fetchRoute(fLat, fLng, toLat, toLng);

      Alert.alert(
        "Route Debug",
        `Result: ${data ? "SUCCESS" : "NULL"}\nSteps: ${data?.steps?.length ?? 0}\nDistance: ${data?.totalDistance ?? "N/A"}`,
      );

      setLoadingRoute(false);
      if (!data) return;

      setRoute(data);
      lastRerouteRef.current = Date.now();
      setIsFollowingNav(true);
      isFollowingRef.current = true;
      if (voiceRef.current) speak(data.steps[0]?.instruction ?? "");
    },
    [userLat, userLon, responderLat, responderLon],
  );

  // ── Stop navigation ───────────────────────────────────────────────────
  const stopNavigation = useCallback(() => {
    Speech.stop();
    setRoute(null);
    setActiveDest(null);
    setStepIndex(0);
    stepIndexRef.current = 0;
    isReroutingRef.current = false;
    setIsRerouting(false);
    setIsFollowingNav(false);
    isFollowingRef.current = false;
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((v) => {
      if (v) Speech.stop();
      voiceRef.current = !v;
      return !v;
    });
  }, []);

  const replayInstruction = useCallback(() => {
    const step = routeRef.current?.steps[stepIndexRef.current];
    if (step) speak(step.instruction);
  }, []);

  const handleLocate = useCallback(() => {
    if (userLat && userLon) {
      setIsFollowingNav(true);
      isFollowingRef.current = true;
      mapRef.current?.animateCamera(
        {
          center: { latitude: userLat, longitude: userLon },
          heading: 0,
          pitch: route ? 45 : 0,
          zoom: 18,
          altitude: 0,
        },
        { duration: 500 },
      );
    }
  }, [route, userLat, userLon]);

  const currentStep = route?.steps[stepIndex];
  const nextStep = route?.steps[stepIndex + 1];
  const ManeuverIcon = currentStep
    ? getManeuverIcon(currentStep.maneuver, currentStep.modifier)
    : ArrowUp;

  const incidentColor = TYPE_COLOR[incident.type] ?? "#ef4444";
  const incidentLabel = TYPE_LABEL[incident.type] ?? incident.type;
  const IncidentIcon =
    incident.type === "fire"
      ? Flame
      : incident.type === "flood"
        ? Waves
        : ShieldAlert;

  const initialRegion = useMemo(
    () => ({
      latitude: incident.latitude ?? 14.5995,
      longitude: incident.longitude ?? 120.9842,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    }),
    [],
  );

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View className="flex-1 bg-background">
        {/* ── Header ── */}
        <View
          className="flex-row items-center justify-between px-6 pb-4 bg-white"
          style={{ paddingTop: 52 }}
        >
          <TouchableOpacity
            className="w-10 h-10 bg-gray-100 rounded-2xl items-center justify-center"
            onPress={route ? stopNavigation : onClose}
          >
            {route ? (
              <X size={20} color="#374151" />
            ) : (
              <ChevronLeft size={22} color="#374151" />
            )}
          </TouchableOpacity>

          <View className="items-center">
            <Text
              className="text-gray-900 text-base font-semibold"
              style={{ fontFamily: "Poppins_600SemiBold" }}
            >
              {isRerouting
                ? "Rerouting…"
                : route
                  ? "Navigating"
                  : "Incident Map"}
            </Text>
            <View className="flex-row items-center gap-1.5 mt-0.5">
              <View
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: incidentColor }}
              />
              <Text
                className="text-gray-400 text-xs"
                style={{ fontFamily: "Poppins_400Regular" }}
              >
                {route
                  ? `${formatDistance(route.totalDistance)} · ${formatDuration(route.totalDuration)}`
                  : `${incidentLabel} · ${corroborators.length} corroborator${corroborators.length !== 1 ? "s" : ""}`}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            className="w-10 h-10 rounded-2xl items-center justify-center"
            style={{ backgroundColor: voiceEnabled ? "#D1FAE5" : "#F3F4F6" }}
            onPress={toggleVoice}
          >
            {voiceEnabled ? (
              <Volume2 size={18} color="#27C291" />
            ) : (
              <VolumeX size={18} color="#9CA3AF" />
            )}
          </TouchableOpacity>
        </View>

        {/* ── Current step banner ── */}
        {route && currentStep && (
          <TouchableOpacity
            onPress={replayInstruction}
            activeOpacity={0.85}
            style={{ backgroundColor: "#27C291" }}
            className="px-5 py-4 flex-row items-center gap-4"
          >
            <View className="w-12 h-12 bg-white/20 rounded-2xl items-center justify-center">
              <ManeuverIcon size={24} color="white" />
            </View>
            <View className="flex-1">
              <Text
                className="text-white text-base font-semibold leading-snug"
                style={{ fontFamily: "Poppins_600SemiBold" }}
                numberOfLines={2}
              >
                {currentStep.instruction}
              </Text>
              <Text
                className="text-white/80 text-xs mt-0.5"
                style={{ fontFamily: "Poppins_400Regular" }}
              >
                {formatDistance(currentStep.distance)} ·{" "}
                {formatDuration(currentStep.duration)}
              </Text>
            </View>
            <View className="bg-white/20 px-2.5 py-1.5 rounded-xl">
              <Volume2 size={16} color="white" />
            </View>
          </TouchableOpacity>
        )}

        {/* ── Next step preview ── */}
        {nextStep &&
          (() => {
            const NextIcon = getManeuverIcon(
              nextStep.maneuver,
              nextStep.modifier,
            );
            return (
              <View className="bg-gray-800 px-5 py-2.5 flex-row items-center gap-3">
                <Text
                  className="text-gray-400 text-xs"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  Then
                </Text>
                <NextIcon size={14} color="#9CA3AF" />
                <Text
                  className="text-gray-300 text-xs flex-1"
                  style={{ fontFamily: "Poppins_400Regular" }}
                  numberOfLines={1}
                >
                  {nextStep.instruction}
                </Text>
              </View>
            );
          })()}

        {/* ── Map ── */}
        {visible && (
          <View style={{ flex: 1 }}>
            <MapView
              ref={mapRef}
              provider={PROVIDER_GOOGLE}
              style={{ flex: 1 }}
              initialRegion={initialRegion}
              showsUserLocation={true}
              userLocationAnnotationTitle="" // native Google blue dot
              followsUserLocation={false} // true = native smooth tracking
              showsMyLocationButton={false} // using our own button
              showsCompass={true}
              showsTraffic={true} // live traffic overlay (free)
              showsBuildings={true}
              showsIndoors={false}
              rotateEnabled={true}
              scrollEnabled={true}
              zoomEnabled={true}
              pitchEnabled={!!route} // 3D tilt only during navigation
              onMapReady={onMapReady}
              onPanDrag={() => {
                // User panned manually during nav → stop native follow
                // so they can look around freely. Locate button re-enables it.
                if (isFollowingRef.current) {
                  setIsFollowingNav(false);
                  isFollowingRef.current = false;
                }
              }}
            >
              {/* Route casing */}
              {route && (
                <Polyline
                  coordinates={route.coordinates}
                  strokeColor="#1a65cc"
                  strokeWidth={10}
                  lineCap="round"
                  lineJoin="round"
                  geodesic
                  zIndex={1}
                />
              )}

              {/* Route line */}
              {route && (
                <Polyline
                  coordinates={route.coordinates}
                  strokeColor="#4A90E2"
                  strokeWidth={6}
                  lineCap="round"
                  lineJoin="round"
                  geodesic
                  zIndex={2}
                />
              )}

              {/* Incident marker */}
              {incident.latitude && incident.longitude && (
                <Marker
                  coordinate={{
                    latitude: incident.latitude,
                    longitude: incident.longitude,
                  }}
                  tracksViewChanges={!markersReady}
                  onLayout={() => setTracksChanges(false)}
                  zIndex={10}
                  onPress={() => {
                    setIsFollowingNav(false);
                    isFollowingRef.current = false;
                    flyTo(incident.latitude!, incident.longitude!, 0.003, 500);
                  }}
                >
                  <IncidentPin type={incident.type} />
                </Marker>
              )}

              {/* Corroborator markers */}
              {corroborators
                .filter((c) => c.lat && c.lng)
                .map((c, i) => (
                  <Marker
                    key={c.resident_id}
                    coordinate={{ latitude: c.lat!, longitude: c.lng! }}
                    tracksViewChanges={!markersReady}
                    onLayout={() => setTracksChanges(false)}
                    zIndex={9}
                    onPress={() => {
                      setIsFollowingNav(false);
                      isFollowingRef.current = false;
                      flyTo(c.lat!, c.lng!, 0.003, 500);
                    }}
                  >
                    <CorroboratorPin index={i} needsRescue={c.needs_rescue} />
                  </Marker>
                ))}

              {/* ── Navigation arrow marker ── */}
              {route &&
                userLat &&
                userLon &&
                (() => {
                  const idx = getClosestPointOnRoute(
                    userLat,
                    userLon,
                    route.coordinates,
                  );
                  const curr = route.coordinates[idx];
                  const next =
                    route.coordinates[
                      Math.min(idx + 3, route.coordinates.length - 1)
                    ];
                  const bearing =
                    Math.atan2(
                      next.longitude - curr.longitude,
                      next.latitude - curr.latitude,
                    ) *
                    (180 / Math.PI);

                  return (
                    <Marker
                      coordinate={{
                        latitude: curr.latitude,
                        longitude: curr.longitude,
                      }}
                      anchor={{ x: 0.5, y: 0.5 }}
                      flat={true}
                      tracksViewChanges={false}
                      zIndex={20}
                    >
                      <View
                        style={{
                          width: 28,
                          height: 28,
                          backgroundColor: "#4A90E2",
                          borderRadius: 14,
                          borderWidth: 3,
                          borderColor: "white",
                          alignItems: "center",
                          justifyContent: "center",
                          transform: [{ rotate: `${bearing}deg` }],
                          elevation: 8,
                        }}
                      >
                        <Navigation size={14} color="white" fill="white" />
                      </View>
                    </Marker>
                  );
                })()}
            </MapView>

            {/* Locate / re-center button */}
            <TouchableOpacity
              style={{
                position: "absolute",
                bottom: 16,
                right: 16,
                width: 48,
                height: 48,
                backgroundColor: "white",
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000",
                shadowOpacity: 0.15,
                shadowRadius: 6,
                shadowOffset: { width: 0, height: 2 },
                elevation: 4,
              }}
              onPress={handleLocate}
            >
              {/* Green = actively following, gray = free camera */}
              <LocateFixed
                size={20}
                color={isFollowingNav ? "#27C291" : "#374151"}
              />
            </TouchableOpacity>

            {/* Loading overlay */}
            {(loadingRoute || isRerouting) && (
              <View className="absolute inset-0 bg-black/20 items-center justify-center">
                <View className="bg-white rounded-2xl px-6 py-4 items-center gap-2">
                  <ActivityIndicator color="#27C291" />
                  <Text
                    className="text-gray-700 text-sm"
                    style={{ fontFamily: "Poppins_500Medium" }}
                  >
                    {isRerouting ? "Rerouting…" : "Calculating route…"}
                  </Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* ── Idle bottom panel ── */}
        {!route && (
          <View className="bg-white px-5 pt-4 pb-7" style={{ maxHeight: 280 }}>
            <View className="flex-row gap-4 mb-4 flex-wrap">
              <View className="flex-row items-center gap-1.5">
                <IncidentIcon size={12} color={incidentColor} />
                <Text
                  className="text-gray-500 text-xs"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  Incident
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="w-2.5 h-2.5 rounded-full bg-orange-400" />
                <Text
                  className="text-gray-500 text-xs"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  Corroborator
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="w-2.5 h-2.5 rounded-full bg-red-500" />
                <Text
                  className="text-gray-500 text-xs"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  Still on scene
                </Text>
              </View>
              <Text
                className="text-gray-400 text-xs ml-auto"
                style={{ fontFamily: "Poppins_400Regular" }}
              >
                Tap to zoom · Go to navigate
              </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="gap-2">
                {incident.latitude && incident.longitude && (
                  <TouchableOpacity
                    className="flex-row items-center gap-3 rounded-2xl px-4 py-3"
                    style={{ backgroundColor: `${incidentColor}15` }}
                    onPress={() =>
                      flyTo(incident.latitude!, incident.longitude!, 0.003, 500)
                    }
                  >
                    <View
                      className="w-9 h-9 rounded-xl items-center justify-center"
                      style={{ backgroundColor: `${incidentColor}25` }}
                    >
                      <IncidentIcon size={16} color={incidentColor} />
                    </View>
                    <View className="flex-1">
                      <Text
                        className="text-gray-900 text-[13px]"
                        style={{ fontFamily: "Poppins_600SemiBold" }}
                      >
                        {incident.reporter}
                      </Text>
                      <Text
                        className="text-gray-400 text-[11px] mt-0.5"
                        style={{ fontFamily: "Poppins_400Regular" }}
                      >
                        Original reporter · {incident.id}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={(e) => {
                        e.stopPropagation();
                        startNavigation(
                          incident.latitude!,
                          incident.longitude!,
                          incident.reporter,
                        );
                      }}
                      className="flex-row items-center gap-1.5 bg-primary/10 px-3 py-1.5 rounded-xl"
                    >
                      <Navigation size={12} color="#27C291" />
                      <Text
                        className="text-primary text-xs"
                        style={{ fontFamily: "Poppins_600SemiBold" }}
                      >
                        Go
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                )}

                {corroborators.map((c, i) => (
                  <TouchableOpacity
                    key={c.resident_id}
                    className={`flex-row items-center gap-3 rounded-2xl px-4 py-3 ${c.needs_rescue ? "bg-red-50" : "bg-gray-50"}`}
                    onPress={() => {
                      if (c.lat && c.lng) flyTo(c.lat, c.lng, 0.003, 500);
                    }}
                    activeOpacity={c.lat && c.lng ? 0.7 : 1}
                  >
                    <View
                      className="w-9 h-9 rounded-xl items-center justify-center"
                      style={{
                        backgroundColor: c.needs_rescue ? "#FEE2E2" : "#FFF7ED",
                      }}
                    >
                      <Text
                        className="text-xs font-bold"
                        style={{
                          color: c.needs_rescue ? "#EF4444" : "#f97316",
                          fontFamily: "Poppins_700Bold",
                        }}
                      >
                        {i + 1}
                      </Text>
                    </View>
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2">
                        <Text
                          className="text-gray-900 text-[13px]"
                          style={{ fontFamily: "Poppins_600SemiBold" }}
                        >
                          {c.name}
                        </Text>
                        {c.needs_rescue && (
                          <View className="bg-red-100 px-2 py-0.5 rounded-full">
                            <Text
                              className="text-red-600 text-[10px]"
                              style={{ fontFamily: "Poppins_700Bold" }}
                            >
                              ON SCENE
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text
                        className="text-gray-400 text-[11px] mt-0.5"
                        style={{ fontFamily: "Poppins_400Regular" }}
                      >
                        {new Date(c.reported_at).toLocaleTimeString("en-US", {
                          hour: "numeric",
                          minute: "2-digit",
                          hour12: true,
                        })}
                        {c.lat && c.lng
                          ? ` · ${c.lat.toFixed(4)}°, ${c.lng.toFixed(4)}°`
                          : " · No GPS"}
                      </Text>
                    </View>
                    {c.lat && c.lng && (
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation();
                          startNavigation(c.lat!, c.lng!, c.name);
                        }}
                        className="flex-row items-center gap-1.5 bg-primary/10 px-3 py-1.5 rounded-xl"
                      >
                        <Navigation size={12} color="#27C291" />
                        <Text
                          className="text-primary text-xs"
                          style={{ fontFamily: "Poppins_600SemiBold" }}
                        >
                          Go
                        </Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ── Steps panel during navigation ── */}
        {route && (
          <View className="bg-white px-5 pt-3 pb-6" style={{ maxHeight: 180 }}>
            <Text
              className="text-gray-500 text-xs mb-2"
              style={{ fontFamily: "Poppins_500Medium" }}
            >
              ALL STEPS
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="gap-1.5">
                {route.steps.map((step, i) => {
                  const StepIcon = getManeuverIcon(
                    step.maneuver,
                    step.modifier,
                  );
                  const active = i === stepIndex;
                  return (
                    <View
                      key={i}
                      className={`flex-row items-center gap-3 px-3 py-2.5 rounded-xl ${active ? "bg-primary/10" : "bg-gray-50"}`}
                    >
                      <View
                        className="w-7 h-7 rounded-lg items-center justify-center"
                        style={{
                          backgroundColor: active ? "#27C291" : "#F3F4F6",
                        }}
                      >
                        <StepIcon
                          size={14}
                          color={active ? "white" : "#9CA3AF"}
                        />
                      </View>
                      <View className="flex-1">
                        <Text
                          className="text-[12px]"
                          style={{
                            fontFamily: active
                              ? "Poppins_600SemiBold"
                              : "Poppins_400Regular",
                            color: active ? "#1F2937" : "#6B7280",
                          }}
                          numberOfLines={1}
                        >
                          {step.instruction}
                        </Text>
                      </View>
                      <Text
                        className="text-gray-400 text-[10px]"
                        style={{ fontFamily: "Poppins_400Regular" }}
                      >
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
