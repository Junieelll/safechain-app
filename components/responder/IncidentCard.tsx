import { View, Text, TouchableOpacity } from "react-native";
import { Shadow } from "react-native-shadow-2";
import Location from "@/components/icons/Location";
import User from "@/components/icons/Profile";
import TruckTime from "@/components/icons/TruckTime";
import Distance from "@/components/icons/Distance";
import Eye from "@/components/icons/Eye";
import IncidentIcon from "@/components/responder/IncidentIcon";
import { Incident } from "@/types/models";
import {
  getDistanceMeters,
  formatDistance,
  formatETA,
} from "@/hooks/useLocation";
import { AlertTriangle, Siren } from "lucide-react-native";

// ── Display helpers ────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  responding: "On-Going",
  resolved: "Resolved",
  false_alarm: "False Alarm",
};

const STATUS_COLOR: Record<string, string> = {
  pending: "#FFA726",
  responding: "#6AAAFF",
  resolved: "#27C291",
  false_alarm: "#EF4444",
};

const TYPE_TO_ICON: Record<string, string> = {
  fire: "fire",
  flood: "flood",
  crime: "crime",
};

const TYPE_LABEL: Record<string, string> = {
  fire: "Fire Emergency",
  flood: "Flood Emergency",
  crime: "Crime Emergency",
};

function formatRelativeTime(dateString: string): string {
  const diff = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`; // up to 7 days

  // Beyond 7 days — show actual date
  const date = new Date(dateString);
  const now = new Date();

  // If same year, skip the year
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    // e.g. "Dec 14"
  }

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  // e.g. "Dec 14, 2025"
}

// ── Props ──────────────────────────────────────────────────────────────────

interface IncidentCardProps {
  incident: Incident;
  responderLat?: number | null; // from useLocation()
  responderLon?: number | null; // from useLocation()
  onPress?: () => void;
}

// ── Component ──────────────────────────────────────────────────────────────

export default function IncidentCard({
  incident,
  responderLat,
  responderLon,
  onPress,
}: IncidentCardProps) {
  const statusLabel = STATUS_LABEL[incident.status] ?? incident.status;
  const statusColor = STATUS_COLOR[incident.status] ?? "#999";
  const iconType = TYPE_TO_ICON[incident.type] ?? "fire";
  const typeLabel = TYPE_LABEL[incident.type] ?? incident.type;
  const timeAgo = formatRelativeTime(incident.created_at);

  // ── Distance & ETA ──────────────────────────────────────────────────────
  const hasCoords =
    responderLat != null &&
    responderLon != null &&
    incident.latitude != null &&
    incident.longitude != null;

  const distanceMeters = hasCoords
    ? getDistanceMeters(
        responderLat!,
        responderLon!,
        incident.latitude!,
        incident.longitude!,
      )
    : null;

  const distanceLabel =
    distanceMeters != null ? formatDistance(distanceMeters) : "Locating…";

  const etaLabel =
    distanceMeters != null ? formatETA(distanceMeters) : "Calculating…";

  return (
    <Shadow
      distance={20}
      startColor={"rgba(0, 0, 0, 0.03)"}
      offset={[0, 4]}
      style={{ width: "100%", borderRadius: 24, marginBottom: 16 }}
    >
      <View
        className="bg-white rounded-3xl p-4"
        style={(() => {
          const rescueCount = incident.rescue?.count ?? (incident.needs_rescue ? 1 : 0);
          const score       = incident.confidence_score ?? 1;
          const isHighConf  = score >= 3;

          if (rescueCount > 0)
            return { borderWidth: 2, borderColor: "#ef4444" };   // red  — rescue needed
          if (isHighConf)
            return { borderWidth: 2, borderColor: "#fb923c" };   // orange — high confidence
          return { borderWidth: 1, borderColor: "#e5e7eb" };     // gray  — default subtle border
        })()}
      >
        {/* ── Rescue Banner — shown when anyone needs rescue ───────── */}
        {(() => {
          const rescueCount = incident.rescue?.count ?? (incident.needs_rescue ? 1 : 0);
          if (rescueCount === 0) return null;
          return (
            <View className="flex-row items-center gap-2 bg-red-500 rounded-2xl px-3 py-2.5 mb-3">
              <Siren size={18} color="white" />
              <View className="flex-1">
                <Text className="text-white text-xs font-bold uppercase tracking-wide">
                  Rescue Needed
                </Text>
                <Text className="text-red-100 text-xs">
                  Still on scene — re-triggered device
                </Text>
              </View>
              <View className="bg-white rounded-full w-6 h-6 items-center justify-center">
                <Text className="text-red-500 text-xs font-black">
                  {rescueCount}
                </Text>
              </View>
            </View>
          );
        })()}

        {/* ── Header ──────────────────────────────────────────────────── */}
        <View className="flex-row items-start justify-between mb-4">
          <View className="flex-row items-center flex-1">
            <IncidentIcon type={iconType} />
            <View className="flex-1 ml-3">
              <Text className="text-gray-900 text-base font-semibold font-sans">
                {typeLabel}
              </Text>
              <Text className="text-gray-500 text-xs font-sans mt-0.5">
                {timeAgo}
              </Text>
            </View>
          </View>

          <View
            className="px-3 py-1.5 rounded-full"
            style={{ backgroundColor: `${statusColor}15` }}
          >
            <Text
              className="text-xs font-semibold font-sans"
              style={{ color: statusColor }}
            >
              {statusLabel}
            </Text>
          </View>
        </View>

        {/* ── Details ─────────────────────────────────────────────────── */}
        <View className="space-y-2 mb-4">
          <View className="flex-row items-center">
            <View className="w-5 h-5 items-center justify-center mr-2">
              <Location size={18} color="#FF6B6B" />
            </View>
            <Text className="text-gray-600 text-sm font-medium flex-1">
              {incident.location}
            </Text>
            <View className="flex-row items-center gap-2">
              <Distance size={18} color="#FF6B6B" />
              <View className="bg-primary py-1 px-2 rounded-lg">
                <Text className="text-white text-xs font-medium">
                  {distanceLabel}
                </Text>
              </View>
            </View>
          </View>

          <View className="flex-row items-center mt-1">
            <View className="w-5 h-5 items-center justify-center mr-2">
              <User size={18} color="#6AAAFF" />
            </View>
            <Text className="text-gray-600 text-sm font-medium flex-1">
              {incident.reporter}
            </Text>
            <View className="flex-row items-center gap-2">
              <TruckTime size={18} color="#6AAAFF" />
              <View className="bg-primary py-1 px-2 rounded-lg">
                <Text className="text-white text-xs font-medium">
                  {etaLabel}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* ── Confidence & Rescue Badges ──────────────────────────── */}
        {(() => {
          const rescueCount =
            incident.rescue?.count ?? (incident.needs_rescue ? 1 : 0);
          const actualReports = (incident.confidence_score ?? 1) - rescueCount;

          return actualReports > 1 || rescueCount > 0 ? (
            <View className="flex-row flex-wrap gap-2 mb-4">
              {/* Report count badge */}
              {actualReports > 1 && (
                <View className="flex-row items-center gap-1.5 bg-orange-500 px-3 py-1.5 rounded-xl">
                  <AlertTriangle size={12} color="white" />
                  <Text className="text-white text-xs font-bold">
                    {actualReports} Reports
                  </Text>
                </View>
              )}
            </View>
          ) : null;
        })()}

        {/* ── Actions ─────────────────────────────────────────────────── */}
        <View className="flex-row gap-3">
          <TouchableOpacity
            className="flex-1 rounded-2xl py-3 items-center flex-row gap-3 justify-center bg-primary"
            onPress={onPress}
          >
            <Eye size={18} color="#fff" />
            <Text className="text-white text-sm font-semibold font-sans">
              View Details
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Shadow>
  );
}