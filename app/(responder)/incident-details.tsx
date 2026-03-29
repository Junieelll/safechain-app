// app/(responder)/incident-details.tsx

import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Linking,
  Animated,
  TextInput,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, useEffect, useCallback, useRef } from "react";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import {
  ChevronLeft,
  MapPin,
  Flame,
  ShieldAlert,
  MapPinned,
  BadgeInfo,
  Plus,
  Flag,
  Waves,
  Siren,
  Users,
  HeartPulse,
  WifiOff,
} from "lucide-react-native";
import Camera from "@/components/icons/Camera";
import { LinearGradient } from "expo-linear-gradient";

import SliderButton from "@/components/common/SliderButton";
import UpdateStatusSheet, {
  SubStatus,
} from "@/components/responder/UpdateStatusSheet";
import AddEvidenceSheet from "@/components/responder/AddEvidenceSheet";
import { apiClient } from "@/api/client";
import { ApiResponse } from "@/types/api";
import {
  loadSubStatus,
  saveSubStatus,
  clearSubStatus,
  saveArrivedAt,
} from "@/utils/subStatusStorage";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/context/ToastContext"; // ← your toast hook
import { useLocationContext } from "@/context/LocationContext";
import { useReverseGeocode } from "@/hooks/useReverseGeocode";

import Profile from "@/components/icons/Profile";
import Clock from "@/components/icons/Clock";
import Phone from "@/components/icons/Phone";
import Location from "@/components/icons/Location";
import Search from "@/components/icons/Search";
import Edit from "@/components/icons/Edit";
import Danger from "@/components/icons/Danger";

import { syncManager } from "@/utils/syncManager";
import { useResponderLocation } from "@/hooks/useResponderLocation";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useSyncStore } from "@/store/syncStore";
import { getManilaTimestamp } from "@/utils/time";
import Info from "@/components/icons/Info";
import CorroboratorsMapModal from "@/components/responder/CorroboratorsMapModal";

// ── Types ──────────────────────────────────────────────────────────────────

interface IncidentDetail {
  id: string;
  type: "fire" | "flood" | "crime";
  location: string;
  latitude: number | null;
  longitude: number | null;
  device_id: string | null;
  reporter: string;
  reporter_id: string | null;
  reporter_contact: string | null;
  reporter_address: string | null;
  date_time: string;
  status: "pending" | "responding" | "resolved" | "false_alarm";
  dispatched_to: string | null;
  dispatched_at: string | null;
  dispatched_by: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  is_false_alarm?: boolean;
  is_wrong_type?: boolean;
  flag_reason?: string | null;
  flag_type?: "false_alarm" | "wrong_type" | null;
  responder_name: string | null;
  responder_avatar: string | null;
  confidence_score?: number;
  needs_rescue?: boolean;
  rescue?: { count: number };
  corroborators?: {
    resident_id: string;
    name: string;
    contact: string | null;
    lat: number | null;
    lng: number | null;
    needs_rescue: boolean;
    reported_at: string;
    medical_conditions: string[] | null;
  }[];
  reporter_medical_conditions: string[] | null;
}

// ── Display maps ───────────────────────────────────────────────────────────

const TYPE_CONFIG: Record<
  string,
  { label: string; gradient: [string, string]; Icon: any }
> = {
  fire: {
    label: "Fire Emergency",
    gradient: ["#FF6B6B", "#FF8E8E"],
    Icon: Flame,
  },
  flood: {
    label: "Flood Emergency",
    gradient: ["#6AAAFF", "#89BFFF"],
    Icon: Waves,
  },
  crime: {
    label: "Crime Emergency",
    gradient: ["#FFCC55", "#FFD97A"],
    Icon: ShieldAlert,
  },
};

const STATUS_CONFIG: Record<string, { label: string }> = {
  pending: { label: "NEW EMERGENCY" },
  responding: { label: "RESPONDING" },
  resolved: { label: "RESOLVED" },
  false_alarm: { label: "FALSE ALARM" },
};

function formatDateTime(dateString: string): { date: string; time: string } {
  const d = new Date(dateString);
  return {
    date: d.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
    time: d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }),
  };
}

function formatCoords(lat: number | null, lon: number | null): string {
  if (lat == null || lon == null) return "Not available";
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
}

function MedicalBadges({ conditions }: { conditions: string[] }) {
  return (
    <View
      style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}
    >
      {conditions.map((c) => (
        <View
          key={c}
          style={{
            backgroundColor: "#FEF2F2",
            borderRadius: 999,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <Text style={{ color: "#DC2626", fontSize: 11, fontWeight: "600" }}>
            {c}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
export default function IncidentDetails() {
  const router = useRouter();
  const { id, cached } = useLocalSearchParams<{ id: string; cached?: string }>();
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const { isOnline } = useSyncStore();
  const { status: networkStatus } = useNetworkStatus();
  const { latitude: responderLat, longitude: responderLon } =
    useLocationContext();

  // User name only — no email fallback since users don't have email
  const actorName = user?.name ?? "Responder";

  // Online  → ignore cache, show loading spinner, fetch full data from API
  // Offline → seed from cache immediately so screen is usable without internet
  const cachedIncident = (() => {
    if (!cached) return null;
    try { return JSON.parse(cached) as IncidentDetail; } catch { return null; }
  })();

  const [incident, setIncident] = useState<IncidentDetail | null>(
    !isOnline ? cachedIncident : null
  );
  const [loading, setLoading] = useState(
    isOnline ? true : !cachedIncident
  );
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [subStatus, setSubStatus] = useState<SubStatus>("arrived");
  const [notes, setNotes] = useState("");
  const [flagPickerVisible, setFlagPickerVisible] = useState(false);
  const [flagModalVisible, setFlagModalVisible] = useState(false);
  const [flagType, setFlagType] = useState<"false_alarm" | "wrong_type">("false_alarm");
  const [flagReason, setFlagReason] = useState("");
  const [flagging, setFlagging] = useState(false);
  const [mapModalVisible, setMapModalVisible] = useState(false);
  const [hasActiveIncident, setHasActiveIncident] = useState(false);
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null);

  const liveAddress = useReverseGeocode(
    incident?.latitude ?? null,
    incident?.longitude ?? null,
  );

  // ── FAB ───────────────────────────────────────────────────────────────────
  const [fabOpen, setFabOpen] = useState(false);
  const fabAnim = useRef(new Animated.Value(0)).current;

  const toggleFab = useCallback(() => {
    const toValue = fabOpen ? 0 : 1;
    Animated.spring(fabAnim, {
      toValue,
      useNativeDriver: true,
      friction: 6,
      tension: 80,
    }).start();
    setFabOpen((prev) => !prev);
  }, [fabOpen, fabAnim]);

  // ── Sheet refs ────────────────────────────────────────────────────────────
  const updateStatusSheetRef = useRef<BottomSheetModal>(null);
  const addEvidenceSheetRef = useRef<BottomSheetModal>(null);

  // ── Ref to check cached data without adding incident to useCallback deps ───
  const incidentRef = useRef(incident);
  useEffect(() => { incidentRef.current = incident; }, [incident]);

  // ── Fetch + restore sub-status ────────────────────────────────────────────
  const fetchIncident = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const res = await apiClient.get<ApiResponse<IncidentDetail>>(
        "/incidents/details.php",
        { params: { id } },
      );
      if (res.data.success && res.data.data) {
        const data = res.data.data;
        setIncident(data);
        if (data.status === "responding") {
          const saved = await loadSubStatus(id);
          setSubStatus(saved ?? "arrived");
        }
        // Check if responder already has another active incident
        if (data.status === "pending") {
          try {
            const activeRes = await apiClient.get("/incidents.php", {
              params: { status: "responding", limit: 5, page: 1 },
            });
            const activeList = activeRes.data?.data?.data ?? [];
            const otherActive = activeList.find(
              (i: any) => i.dispatched_to === user?.user_id && i.id !== id
            );
            if (otherActive) {
              setHasActiveIncident(true);
              setActiveIncidentId(otherActive.id);
            } else {
              setHasActiveIncident(false);
              setActiveIncidentId(null);
            }
          } catch {
            // Non-critical — PHP will block it anyway
          }
        }
      } else {
        if (!incidentRef.current) {
          setError(res.data.message || "Failed to load incident");
        }
      }
    } catch (err: any) {
      const isNetworkError =
        err?.message?.toLowerCase().includes("network") ||
        err?.message?.toLowerCase().includes("failed to fetch") ||
        err?.message?.toLowerCase().includes("timeout") ||
        err?.code === "ECONNABORTED" ||
        err?.response === undefined;

      if (!incidentRef.current) {
        setError(err?.message || "Failed to load incident");
      } else if (isNetworkError) {
        setError("offline");
      }
    } finally {
      setLoading(false);
    }
  }, [id]); // ← id only — no incident in deps, prevents infinite re-fetch loop

  useEffect(() => {
    fetchIncident();
  }, [fetchIncident]);

  // Re-fetch when connection is restored to replace cached/offline data
  useEffect(() => {
    if (networkStatus === "reconnected" && error === "offline") {
      fetchIncident();
    }
  }, [networkStatus]);

  const handleFlagIncident = useCallback(async () => {
    if (!incident || !flagReason.trim()) return;
    setFlagging(true);

    try {
      const endpoint =
        flagType === "wrong_type"
          ? "/incidents/flag_wrong_type.php"
          : "/incidents/flag_incident.php";

      const res = await apiClient.post(endpoint, {
        incidentId: incident.id,
        userId: incident.reporter_id,
        flaggedBy: user?.user_id,
        reason: flagReason.trim(),
      });

      if (res.data.success) {
        setIncident((prev) =>
          prev
            ? {
                ...prev,
                is_false_alarm: flagType === "false_alarm" ? true : prev.is_false_alarm,
                is_wrong_type: flagType === "wrong_type" ? true : prev.is_wrong_type,
                flag_type: flagType,
                flag_reason: flagReason.trim(),
              }
            : prev,
        );
        setFlagModalVisible(false);
        setFlagReason("");

        if (flagType === "false_alarm") {
          const { falseCount, autoRestricted } = res.data.data;
          showToast({
            message: autoRestricted
              ? "Flagged. User auto-suspended after 3 false reports."
              : `Incident flagged. User now has ${falseCount} false report(s).`,
            type: "warning",
          });
        } else {
          showToast({
            message: "Incident flagged as wrong emergency type.",
            type: "warning",
          });
        }
      } else {
        showToast({
          message: res.data.error || "Failed to flag incident.",
          type: "error",
        });
      }
    } catch (err: any) {
      showToast({
        message: err?.message || "Failed to flag incident.",
        type: "error",
      });
    } finally {
      setFlagging(false);
    }
  }, [incident, flagReason, flagType, user, showToast]);

  // ── Update main status ────────────────────────────────────────────────────
  const updateStatus = useCallback(
    async (newStatus: "responding" | "resolved") => {
      if (!incident) return;
      setUpdating(true);

      // Capture accurate timestamp BEFORE any async work
      const accurateTimestamp = getManilaTimestamp();

      try {
        // 1. Optimistically update local UI immediately
        setIncident((prev) =>
          prev
            ? {
                ...prev,
                status: newStatus,
                dispatched_to:
                  newStatus === "responding"
                    ? (user?.user_id ?? prev.dispatched_to)
                    : prev.dispatched_to,
                dispatched_by:
                  newStatus === "responding" ? actorName : prev.dispatched_by,
              }
            : prev,
        );

        // 2. Queue the sync operation (handles online/offline automatically)
        await syncManager.addOperation({
          type: "update",
          entity: "incident",
          timestamp: accurateTimestamp, // ← accurate time regardless of when sync fires
          data: {
            id: incident.id,
            status: newStatus,
            // Include extra context for the server if needed
            updated_at: accurateTimestamp,
          },
        });

        // 3. Handle sub-status + timeline logging (these are local/lightweight)
        if (newStatus === "responding") {
          setSubStatus("arrived");
          await saveSubStatus(incident.id, "arrived");
          await syncManager.addOperation({
            type: "create",
            entity: "timeline",
            timestamp: accurateTimestamp,
            data: {
              incident_id: incident.id,
              title: "Responding to Incident",
              description: `${actorName} is now responding to this incident.`,
              actor: actorName,
              timestamp: accurateTimestamp, // ← accurate even if synced later
            },
          });
          showToast({
            message: isOnline
              ? "You are now responding to this incident."
              : "Saved offline — will sync when reconnected.",
            type: "success",
          });
        }

        if (newStatus === "resolved") {
          await clearSubStatus(incident.id);
          await syncManager.addOperation({
            type: "create",
            entity: "timeline",
            timestamp: accurateTimestamp,
            data: {
              incident_id: incident.id,
              title: "Incident Resolved",
              description: `${actorName} marked this incident as resolved.`,
              actor: actorName,
              timestamp: accurateTimestamp,
            },
          });
          showToast({
            message: isOnline
              ? "Incident marked as resolved."
              : "Saved offline — will sync when reconnected.",
            type: "success",
          });
        }
      } catch (err: any) {
        // Roll back optimistic update on failure
        setIncident((prev) =>
          prev ? { ...prev, status: incident.status } : prev,
        );
        showToast({
          message: err?.message || "Failed to update status.",
          type: "error",
        });
      } finally {
        setUpdating(false);
      }
    },
    [incident, actorName, showToast, isOnline],
  );

  const handleSlideComplete = useCallback(async () => {
    if (!incident) return;
    if (incident.status === "pending") await updateStatus("responding");
    if (incident.status === "responding") await updateStatus("resolved");
  }, [incident, updateStatus]);

  // ── Sub-status bottom buttons ─────────────────────────────────────────────
  const handleSubStatusButton = useCallback(
    async (current: SubStatus) => {
      if (!incident) return;

      const accurateTimestamp = getManilaTimestamp();

      const meta: Record<
        SubStatus,
        { title: string; description: string; next: SubStatus }
      > = {
        arrived: {
          title: "Arrived On Scene",
          description: "Responder has arrived at the incident location.",
          next: "assessing",
        },
        assessing: {
          title: "Ready to Resolve",
          description:
            "Responder has finished assessment and is ready to resolve.",
          next: "ready",
        },
        ready: {
          title: "Ready to Resolve",
          description:
            "Responder has finished assessment and is ready to resolve.",
          next: "ready",
        },
      };

      const { title, description, next } = meta[current];

      // ── Save arrived timestamp when responder taps "Arrived on Scene" ──
      if (current === "arrived") {
        await saveArrivedAt(incident.id, accurateTimestamp); // ← accurate time
      }

      await syncManager.addOperation({
        type: "create",
        entity: "timeline",
        timestamp: accurateTimestamp,
        data: {
          incident_id: incident.id,
          title: `Status: ${title}`,
          description,
          actor: actorName,
          timestamp: accurateTimestamp,
        },
      });

      setSubStatus(next);
      await saveSubStatus(incident.id, next);
    },
    [incident, actorName],
  );

  const handleOpenMap = useCallback(() => {
    if (!incident?.latitude || !incident?.longitude) {
      showToast({
        message: "This incident does not have GPS coordinates.",
        type: "info",
      });
      return;
    }

    const destination = `${incident.latitude},${incident.longitude}`;

    const url =
      responderLat != null && responderLon != null
        ? `https://www.google.com/maps/dir/?api=1&origin=${responderLat},${responderLon}&destination=${destination}&travelmode=driving`
        : `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;

    Linking.openURL(url);
  }, [incident, responderLat, responderLon, showToast]);

  const handleCall = useCallback(() => {
    if (!incident?.reporter_contact) return;
    Linking.openURL(`tel:${incident.reporter_contact}`);
  }, [incident]);

  // ── Push live GPS — must be before any early returns (Rules of Hooks) ───────
  useResponderLocation({
    incidentId:  incident?.id ?? "",
    isResponding:
      incident?.status === "responding" &&
      incident?.dispatched_to === user?.user_id,
  });

  // ── Loading / Error ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center">
        <ActivityIndicator size="large" color="#27C291" />
        <Text className="text-accent-gray text-sm mt-3">Loading incident…</Text>
      </SafeAreaView>
    );
  }

  if (!incident) {
    // No cache and fetch failed — full error screen
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-6">
        <Text className="text-red-500 text-sm text-center mb-4">
          {error ?? "Incident not found"}
        </Text>
        <TouchableOpacity
          className="bg-primary px-6 py-3 rounded-full"
          onPress={fetchIncident}
        >
          <Text className="text-white font-medium">Retry</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const typeConfig = TYPE_CONFIG[incident.type] ?? TYPE_CONFIG.fire;
  const statusConfig = STATUS_CONFIG[incident.status] ?? STATUS_CONFIG.pending;
  const { date, time } = formatDateTime(incident.date_time);
  const { Icon } = typeConfig;

  const isAssignedResponder = incident.dispatched_to === user?.user_id;

  const showPendingSlider = incident.status === "pending";
  const showSubStatusButtons =
    incident.status === "responding" &&
    subStatus !== "ready" &&
    isAssignedResponder;
  const showResolveSlider =
    incident.status === "responding" &&
    subStatus === "ready" &&
    isAssignedResponder;
  const showFABs =
    (incident.status === "responding" || incident.status === "resolved") &&
    isAssignedResponder;
  const showViewOnlyBanner =
    ["responding", "resolved"].includes(incident.status) &&
    incident.dispatched_to !== null &&
    !isAssignedResponder;
  const hasBottomArea =
    showPendingSlider || showSubStatusButtons || showResolveSlider;

  // ── FAB animation ─────────────────────────────────────────────────────────
  const fabRotate = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "45deg"],
  });
  const btn1Translate = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -136],
  });
  const btn2Translate = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -68],
  });
  const btnOpacity = fabAnim.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, 0, 1],
  });

  return (
    <>
      <StatusBar style="dark" backgroundColor="#F4F4F4" />
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1">
          {/* ── Header ──────────────────────────────────────────────────── */}
          <View className="flex-row items-center justify-between px-6 pt-4 pb-4">
            <TouchableOpacity
              className="w-10 h-10 bg-white rounded-2xl items-center justify-center"
              onPress={() => router.back()}
            >
              <ChevronLeft size={22} color="#374151" />
            </TouchableOpacity>

            <Text className="text-[#3e3e3e] text-base font-semibold font-sans">
              Incident Details
            </Text>

            {incident.status === "resolved" &&
            incident.dispatched_to === user?.user_id &&
            !incident.is_false_alarm &&
            !incident.is_wrong_type ? (
              <TouchableOpacity
                className="w-10 h-10 bg-orange-50 rounded-2xl items-center justify-center"
                onPress={() => setFlagPickerVisible(true)}
              >
                <Flag size={18} color="#EA580C" />
              </TouchableOpacity>
            ) : incident.is_false_alarm || incident.is_wrong_type ? (
              // Already flagged — tappable to view reason
              <TouchableOpacity
                className="w-10 h-10 bg-red-50 rounded-2xl items-center justify-center"
                onPress={() => setFlagModalVisible(true)}
              >
                <Flag size={18} color="#EF4444" fill="#EF4444" />
              </TouchableOpacity>
            ) : (
              <View className="w-10" />
            )}
          </View>

          <ScrollView
            className="flex-1"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: hasBottomArea ? 160 : 40 }}
          >
            {/* ── Offline banner — cached data, actions still work ─────── */}
            {error === "offline" && (
              <View className="mx-6 mb-4 flex-row items-center bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3">
                <WifiOff size={14} color="#F97316" />
                <Text className="text-orange-500 text-xs ml-2 flex-1 font-sans">
                  No connection — showing cached data. Actions will sync when back online.
                </Text>
              </View>
            )}

            {/* ── Alert Card ───────────────────────────────────────────── */}
            <View className="px-6 mb-6">
              <LinearGradient
                colors={typeConfig.gradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{ borderRadius: 24 }}
              >
                <View className="p-5">
                  <View className="flex-row items-center gap-4 mb-3">
                    <View className="p-2 bg-white/25 rounded-xl">
                      <Icon size={30} color="#fff" />
                    </View>
                    <View>
                      <Text className="text-white text-xs font-medium tracking-wider mt-2">
                        {statusConfig.label}
                      </Text>
                      <Text className="text-white text-xl font-semibold font-sans mb-1">
                        {typeConfig.label}
                      </Text>
                    </View>
                  </View>
                  <View className="p-2 px-3 bg-white/20 rounded-lg">
                    <Text className="text-white/90 text-[12px] font-medium">
                      {incident.status === "pending" &&
                        "Immediate action required"}
                      {incident.status === "responding" &&
                        `Being handled by ${
                          incident.dispatched_to === user?.user_id
                            ? "You"
                            : (incident.responder_name ?? "a responder")
                        }`}
                      {incident.status === "resolved" &&
                        `Resolved by ${
                          incident.dispatched_to === user?.user_id
                            ? "You"
                            : (incident.responder_name ?? "a responder")
                        }`}
                      {incident.status === "false_alarm" &&
                        "This incident has been flagged as a false alarm"}
                    </Text>
                  </View>
                </View>
              </LinearGradient>
            </View>

            {/* ── Flag Banner ─────────────────────────────────────────── */}
            {(incident.is_wrong_type || incident.is_false_alarm) && (
              <View className="px-6 -mt-3 mb-4">
                <TouchableOpacity
                  onPress={() => setFlagModalVisible(true)}
                  activeOpacity={0.85}
                  className={`flex-row items-center gap-3 rounded-2xl px-4 py-3.5 ${
                    incident.is_wrong_type ? "bg-blue-50" : "bg-orange-50"
                  }`}
                >
                  <View
                    className={`w-8 h-8 rounded-xl items-center justify-center ${
                      incident.is_wrong_type ? "bg-blue-100" : "bg-orange-100"
                    }`}
                  >
                    {incident.is_wrong_type ? (
                      <ShieldAlert size={16} color="#3B82F6" />
                    ) : (
                      <Flag size={16} color="#EA580C" />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text
                      className={`text-xs font-semibold ${
                        incident.is_wrong_type ? "text-blue-600" : "text-orange-600"
                      }`}
                      style={{ fontFamily: "Poppins_600SemiBold" }}
                    >
                      {incident.is_wrong_type
                        ? "Flagged: Wrong Emergency Type"
                        : "Flagged: False Alarm"}
                    </Text>
                    {incident.flag_reason && (
                      <Text
                        className={`text-[11px] mt-0.5 ${
                          incident.is_wrong_type ? "text-blue-400" : "text-orange-400"
                        }`}
                        style={{ fontFamily: "Poppins_400Regular" }}
                        numberOfLines={1}
                      >
                        {incident.flag_reason}
                      </Text>
                    )}
                  </View>
                  <Text
                    className={`text-[10px] ${
                      incident.is_wrong_type ? "text-blue-400" : "text-orange-400"
                    }`}
                    style={{ fontFamily: "Poppins_400Regular" }}
                  >
                    Tap to view
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Rescue Banner ───────────────────────────────────────── */}
            {(() => {
              const rescueCount =
                incident.rescue?.count ?? (incident.needs_rescue ? 1 : 0);
              if (rescueCount === 0) return null;
              return (
                <View className="px-6 mb-4">
                  <View className="flex-row items-center gap-3 bg-red-500 rounded-3xl px-4 py-4">
                    <View className="w-10 h-10 rounded-xl bg-white/20 items-center justify-center">
                      <Siren size={20} color="white" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-white text-xs font-bold tracking-wider">
                        RESCUE NEEDED
                      </Text>
                      <Text className="text-red-100 text-[11px] mt-0.5">
                        {rescueCount === 1
                          ? "1 resident is still on scene — re-triggered device"
                          : `${rescueCount} residents are still on scene — re-triggered device`}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })()}

            {showViewOnlyBanner && (
              <View className="px-6 mb-4">
                <View className="flex-row items-center gap-3 bg-blue-50 rounded-2xl px-4 py-3 border border-accent-blue">
                  {incident.responder_avatar ? (
                    <Image
                      source={{
                        uri: `https://safechain.site/${incident.responder_avatar}`,
                      }}
                      className="w-9 h-9 rounded-full"
                    />
                  ) : (
                    <View className="w-9 h-9 rounded-full bg-blue-200 items-center justify-center">
                      <BadgeInfo size={18} color="#6AAAFF" />
                    </View>
                  )}
                  <View className="flex-1">
                    <Text className="text-blue-700 text-xs font-semibold">
                      {incident.status === "responding"
                        ? "Being Handled"
                        : "Was Handled By"}
                    </Text>
                    <Text className="text-blue-500 text-[11px]">
                      {incident.responder_name ??
                        incident.dispatched_by ??
                        "Another responder"}
                      {incident.status === "responding"
                        ? " is currently responding"
                        : " resolved this incident"}
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {incident.reporter_medical_conditions &&
              incident.reporter_medical_conditions.length > 0 && (
                <View className="px-6 mb-6">
                  <View className="bg-red-100/80 rounded-3xl p-5 border border-red-200">
                    <View className="flex-row items-center gap-3 mb-3">
                      <View className="w-9 h-9 bg-red-100 rounded-xl items-center justify-center">
                        <HeartPulse size={18} color="#DC2626" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-red-700 text-sm font-semibold">
                          Reporter Medical Conditions
                        </Text>
                        <Text className="text-red-400 text-[11px]">
                          Known conditions — inform medical team
                        </Text>
                      </View>
                    </View>
                    <MedicalBadges
                      conditions={incident.reporter_medical_conditions}
                    />
                  </View>
                </View>
              )}

            {/* ── Incident Overview ────────────────────────────────────── */}
            <View className="px-6 mb-6">
              <View className="bg-white rounded-3xl p-6 py-7">
                <View className="flex-row items-center gap-4 mb-4">
                  <BadgeInfo size={20} color="#6AAAFF" />
                  <Text className="text-accent-gray text-base font-medium">
                    Incident Overview
                  </Text>
                </View>

                <View className="flex-row items-center mb-4">
                  <View className="w-12 h-12 bg-blue-50 rounded-xl items-center justify-center mr-3">
                    <Info size={20} color="#6AAAFF" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-gray-500 text-xs font-sans">
                      Incident ID
                    </Text>
                    <Text className="text-gray-900 text-[13px] font-semibold font-sans">
                      {incident.id}
                    </Text>
                  </View>
                </View>

                <View className="flex-row items-center mb-4">
                  <View className="w-12 h-12 bg-blue-50 rounded-xl items-center justify-center mr-3">
                    <Profile size={20} color="#6AAAFF" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-gray-500 text-xs font-sans">
                      REPORTER
                    </Text>
                    <Text className="text-gray-900 text-[13px] font-semibold font-sans">
                      {incident.reporter}
                    </Text>
                  </View>
                </View>

                <View className="flex-row items-center mb-4">
                  <View className="w-12 h-12 bg-yellow-50 rounded-xl items-center justify-center mr-3">
                    <Clock size={20} color="#FFCC55" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-gray-500 text-xs font-sans">
                      DATE & TIME REPORTED
                    </Text>
                    <Text className="text-gray-900 text-[13px] font-semibold font-sans">
                      {date} • {time}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  className="flex-row items-center"
                  onPress={incident.reporter_contact ? handleCall : undefined}
                  activeOpacity={incident.reporter_contact ? 0.7 : 1}
                >
                  <View className="w-12 h-12 bg-green-50 rounded-xl items-center justify-center mr-3">
                    <Phone size={20} color="#27C291" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-gray-500 text-xs font-sans">
                      CONTACT
                    </Text>
                    <Text
                      className="text-[13px] font-semibold font-sans"
                      style={{
                        color: incident.reporter_contact
                          ? "#27C291"
                          : "#9CA3AF",
                      }}
                    >
                      {incident.reporter_contact ?? "Not available"}
                    </Text>
                  </View>
                  {incident.reporter_contact && (
                    <View className="bg-green-50 px-3 py-1.5 rounded-full">
                      <Text className="text-primary text-xs font-semibold">
                        Call
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* ── Location ─────────────────────────────────────────────── */}
            <View className="px-6 mb-6">
              <View className="bg-white rounded-3xl p-6 px-7">
                <View className="flex-row items-center gap-4 mb-4">
                  <MapPinned size={20} color="#FF6B6B" />
                  <Text className="text-accent-gray text-base font-medium">
                    Location & Direction
                  </Text>
                </View>
                <View className="flex-row justify-between mb-4">
                  <View className="flex-1 mr-4">
                    <Text className="text-gray-500 text-xs font-sans mb-1">
                      ADDRESS
                    </Text>
                    <Text className="text-gray-900 text-sm font-semibold font-sans">
                      {liveAddress}
                    </Text>
                  </View>
                  <View>
                    <Text className="text-gray-500 text-xs font-sans mb-1">
                      COORDINATES
                    </Text>
                    <Text className="text-gray-900 text-sm font-semibold font-sans">
                      {formatCoords(incident.latitude, incident.longitude)}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  className="bg-primary/10 rounded-2xl py-3 flex-row items-center justify-center gap-2"
                  onPress={handleOpenMap}
                >
                  <MapPin size={16} color="#27C291" />
                  <Text className="text-primary text-sm font-semibold font-sans">
                    Get Directions
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Corroborator list */}
            {/* ── Corroborators ───────────────────────────────────────── */}
            {(incident.corroborators?.length ?? 0) > 0 && (
              <View className="px-6 mb-6">
                <View className="bg-white rounded-3xl p-6">
                  {/* Header */}
                  <View className="flex-row items-center justify-between mb-4">
                    <View className="flex-row items-center gap-3">
                      <Users size={20} color="#f97316" />
                      <Text className="text-accent-gray text-base font-medium">
                        Corroborators
                      </Text>
                    </View>
                    <View className="bg-orange-100 px-2.5 py-1 rounded-full">
                      <Text className="text-orange-600 text-xs font-bold">
                        {incident.corroborators!.length}
                      </Text>
                    </View>
                  </View>

                  {/* View all on map button */}
                  {incident.corroborators!.some((c) => c.lat && c.lng) && (
                    <TouchableOpacity
                      className="bg-orange-50 rounded-2xl py-2.5 flex-row items-center justify-center gap-2 mb-4"
                      onPress={() => setMapModalVisible(true)}
                    >
                      <MapPin size={15} color="#f97316" />
                      <Text className="text-orange-500 text-sm font-semibold">
                        View All on Map
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Corroborator list */}
                  {incident.corroborators!.map((corro, index) => (
                    <View
                      key={corro.resident_id}
                      className={`${
                        index < incident.corroborators!.length - 1
                          ? "mb-4 pb-4 border-b border-gray-100"
                          : ""
                      }`}
                    >
                      <View className="flex-row items-center gap-3">
                        {/* Avatar */}
                        <View
                          className="w-10 h-10 rounded-xl items-center justify-center"
                          style={{
                            backgroundColor: corro.needs_rescue
                              ? "#FEE2E2"
                              : "#FFF7ED",
                          }}
                        >
                          <Profile
                            size={18}
                            color={corro.needs_rescue ? "#EF4444" : "#f97316"}
                          />
                        </View>

                        {/* Info */}
                        <View className="flex-1">
                          <View className="flex-row items-center gap-2">
                            <Text className="text-gray-900 text-[13px] font-semibold">
                              {corro.name}
                            </Text>
                            {corro.needs_rescue && (
                              <View className="bg-red-100 px-2 py-0.5 rounded-full">
                                <Text className="text-red-600 text-[10px] font-bold">
                                  ON SCENE
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text className="text-gray-400 text-[11px] mt-0.5">
                            {new Date(corro.reported_at).toLocaleTimeString(
                              "en-US",
                              {
                                hour: "numeric",
                                minute: "2-digit",
                                hour12: true,
                              },
                            )}
                            {corro.lat && corro.lng
                              ? ` · ${Math.abs(corro.lat).toFixed(4)}°, ${Math.abs(corro.lng).toFixed(4)}°`
                              : " · No GPS"}
                          </Text>
                        </View>

                        {/* Actions */}
                        <View className="flex-row gap-2">
                          {corro.contact && (
                            <TouchableOpacity
                              className="w-8 h-8 bg-green-50 rounded-xl items-center justify-center"
                              onPress={() =>
                                Linking.openURL(`tel:${corro.contact}`)
                              }
                            >
                              <Phone size={14} color="#27C291" />
                            </TouchableOpacity>
                          )}
                          {corro.lat && corro.lng && (
                            <TouchableOpacity
                              className="w-8 h-8 bg-blue-50 rounded-xl items-center justify-center"
                              onPress={() => setMapModalVisible(true)}
                            >
                              <MapPin size={14} color="#6AAAFF" />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      {/* Medical Conditions */}
                      {corro.medical_conditions &&
                        corro.medical_conditions.length > 0 && (
                          <View
                            style={{
                              marginTop: 10,
                              marginLeft: 52,
                              backgroundColor: "#FEF2F2",
                              borderRadius: 12,
                              padding: 10,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                                marginBottom: 6,
                              }}
                            >
                              <HeartPulse size={13} color="#DC2626" />
                              <Text
                                style={{
                                  color: "#DC2626",
                                  fontSize: 10,
                                  fontWeight: "700",
                                  letterSpacing: 0.5,
                                }}
                              >
                                MEDICAL CONDITIONS
                              </Text>
                            </View>
                            <MedicalBadges
                              conditions={corro.medical_conditions}
                            />
                          </View>
                        )}
                    </View>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          {/* ── Bottom Action Area ───────────────────────────────────────── */}
          {showPendingSlider && (
            <View className="absolute bottom-0 left-0 right-0 px-6 pb-8 bg-background">
              {updating ? (
                <View className="h-[68px] rounded-full bg-gray-100 items-center justify-center">
                  <ActivityIndicator color="#27C291" />
                </View>
              ) : hasActiveIncident ? (
                // Blocked — already responding to another incident
                <View className="rounded-3xl bg-orange-50 border border-orange-200 px-5 py-4 items-center gap-2">
                  <Text className="text-orange-600 text-sm font-semibold font-sans text-center">
                    You are already responding to {activeIncidentId}
                  </Text>
                  <Text className="text-orange-400 text-xs font-sans text-center">
                    Resolve your current incident before responding to another.
                  </Text>
                </View>
              ) : (
                <SliderButton
                  onSlideComplete={handleSlideComplete}
                  label="Slide to Respond to Incident"
                  successLabel="Now Responding"
                  color="#6AAAFF"
                />
              )}
            </View>
          )}

          {showSubStatusButtons && (
            <View className="absolute bottom-0 left-0 right-0 px-6 pb-8 bg-background">
              {subStatus === "arrived" ? (
                <TouchableOpacity
                  className="rounded-full py-[22px] items-center justify-center flex-row gap-3"
                  style={{ backgroundColor: "#FFEBE1" }}
                  onPress={() => handleSubStatusButton("arrived")}
                >
                  <Location size={24} color="#EA580C" />
                  <Text className="text-[#EA580C] text-base font-semibold font-sans">
                    Arrived on Scene
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  className="rounded-full py-[22px] items-center justify-center flex-row gap-2"
                  style={{ backgroundColor: "#EDE7F6" }}
                  onPress={() => handleSubStatusButton("assessing")}
                >
                  <Search size={24} color="#8979FF" />
                  <Text className="text-[#8979FF] text-base font-semibold font-sans">
                    Assessing Situation
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {showResolveSlider && (
            <View className="absolute bottom-0 left-0 right-0 px-6 pb-8 bg-background">
              {updating ? (
                <View className="h-[68px] rounded-full bg-gray-100 items-center justify-center">
                  <ActivityIndicator color="#27C291" />
                </View>
              ) : (
                <SliderButton
                  onSlideComplete={handleSlideComplete}
                  label="Slide to Resolve Incident"
                  successLabel="Incident Resolved ✅"
                  color="#27C291"
                />
              )}
            </View>
          )}

          {/* ── Expandable FAB ───────────────────────────────────────────── */}
          {showFABs && (
            <View
              style={{
                position: "absolute",
                bottom: incident.status === "resolved" ? 40 : 108,
                left: 0,
                right: 24,
              }}
            >
              {/* ── Update Status ── */}
              {incident.status !== "resolved" && (
                <Animated.View
                  style={{
                    opacity: btnOpacity,
                    transform: [{ translateY: btn1Translate }],
                    position: "absolute",
                    bottom: 0,
                    left: 0,
                    right: 0,
                    flexDirection: "row",
                    justifyContent: "flex-end",
                    alignItems: "center",
                    gap: 8,
                    paddingLeft: 24,
                  }}
                  pointerEvents={fabOpen ? "auto" : "none"}
                >
                  <TouchableOpacity
                    onPress={() => {
                      toggleFab();
                      updateStatusSheetRef.current?.present();
                    }}
                    style={{
                      backgroundColor: "#fff",
                      paddingHorizontal: 20,
                      paddingVertical: 10,
                      borderRadius: 999,
                      shadowColor: "#000",
                      shadowOpacity: 0.1,
                      shadowRadius: 8,
                      shadowOffset: { width: 0, height: 2 },
                      elevation: 4,
                    }}
                  >
                    <Text
                      style={{
                        color: "#575757",
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      Update Status
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      toggleFab();
                      updateStatusSheetRef.current?.present();
                    }}
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 28,
                      backgroundColor: "#EEF4FF",
                      alignItems: "center",
                      justifyContent: "center",
                      elevation: 4,
                    }}
                  >
                    <Edit size={20} color="#6AAAFF" />
                  </TouchableOpacity>
                </Animated.View>
              )}

              {/* ── Add Evidence ── */}
              <Animated.View
                style={{
                  opacity: btnOpacity,
                  transform: [{ translateY: btn2Translate }],
                  position: "absolute",
                  bottom: 10,
                  left: 0,
                  right: 0,
                  flexDirection: "row",
                  justifyContent: "flex-end",
                  alignItems: "center",
                  gap: 8,
                  paddingLeft: 24,
                }}
                pointerEvents={fabOpen ? "auto" : "none"}
              >
                <TouchableOpacity
                  onPress={() => {
                    toggleFab();
                    addEvidenceSheetRef.current?.present();
                  }}
                  style={{
                    backgroundColor: "#fff",
                    paddingHorizontal: 20,
                    paddingVertical: 10,
                    borderRadius: 999,
                    shadowColor: "#000",
                    shadowOpacity: 0.1,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                    elevation: 4,
                  }}
                >
                  <Text
                    style={{
                      color: "#575757",
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    Add Evidence
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    toggleFab();
                    addEvidenceSheetRef.current?.present();
                  }}
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 28,
                    backgroundColor: "#E8F5F0",
                    alignItems: "center",
                    justifyContent: "center",
                    elevation: 4,
                  }}
                >
                  <Camera size={26} color="#27C291" />
                </TouchableOpacity>
              </Animated.View>

              {/* ── Main FAB ── */}
              <TouchableOpacity
                onPress={toggleFab}
                activeOpacity={0.85}
                style={{
                  position: "absolute",
                  bottom: 0,
                  right: 0,
                  width: 66,
                  height: 66,
                  borderRadius: 99,
                  backgroundColor: "#27C291",
                  alignItems: "center",
                  justifyContent: "center",
                  shadowColor: "#27C291",
                  shadowOpacity: 0.4,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 6,
                }}
              >
                <Animated.View style={{ transform: [{ rotate: fabRotate }] }}>
                  <Plus size={26} color="#fff" strokeWidth={2.5} />
                </Animated.View>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </SafeAreaView>

      {/* ── Bottom Sheets ────────────────────────────────────────────────── */}
      <UpdateStatusSheet
        ref={updateStatusSheetRef}
        incidentId={incident.id}
        actorName={actorName}
        subStatus={subStatus}
        notes={notes}
        onNotesChange={setNotes}
        onSelectStatus={(next) => {
          const order: Record<SubStatus, number> = {
            arrived: 0,
            assessing: 1,
            ready: 2,
          };
          if (order[next] > order[subStatus]) setSubStatus(next);
        }}
        onConfirm={() => setNotes("")}
      />

      <AddEvidenceSheet ref={addEvidenceSheetRef} incidentId={incident.id} />

      {/* ── Flag Type Picker ─────────────────────────────────────────────── */}
      {flagPickerVisible && (
        <View className="absolute inset-0 bg-black/50 items-center justify-center px-6 z-[999]">
          <View className="bg-white rounded-3xl p-6 w-full">
            <View className="flex-row items-center gap-3 mb-5">
              <View className="w-11 h-11 rounded-2xl bg-orange-50 items-center justify-center">
                <Flag size={20} color="#EA580C" />
              </View>
              <View className="flex-1">
                <Text
                  className="text-gray-900 text-base"
                  style={{ fontFamily: "Poppins_600SemiBold" }}
                >
                  Flag Incident
                </Text>
                <Text
                  className="text-gray-400 text-xs mt-0.5"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  What type of flag do you want to submit?
                </Text>
              </View>
            </View>

            {/* Option: False Alarm */}
            <TouchableOpacity
              onPress={() => {
                setFlagPickerVisible(false);
                setFlagType("false_alarm");
                setFlagModalVisible(true);
              }}
              activeOpacity={0.8}
              className="flex-row items-center gap-4 bg-orange-50 rounded-2xl p-4 mb-3"
            >
              <View className="w-10 h-10 rounded-xl bg-orange-100 items-center justify-center">
                <Flag size={18} color="#EA580C" />
              </View>
              <View className="flex-1">
                <Text
                  className="text-gray-900 text-sm"
                  style={{ fontFamily: "Poppins_600SemiBold" }}
                >
                  False Alarm
                </Text>
                <Text
                  className="text-gray-500 text-[11px] mt-0.5"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  No emergency occurred — report was fabricated or mistaken
                </Text>
              </View>
            </TouchableOpacity>

            {/* Option: Wrong Emergency Type */}
            <TouchableOpacity
              onPress={() => {
                setFlagPickerVisible(false);
                setFlagType("wrong_type");
                setFlagModalVisible(true);
              }}
              activeOpacity={0.8}
              className="flex-row items-center gap-4 bg-blue-50 rounded-2xl p-4 mb-5"
            >
              <View className="w-10 h-10 rounded-xl bg-blue-100 items-center justify-center">
                <ShieldAlert size={18} color="#3B82F6" />
              </View>
              <View className="flex-1">
                <Text
                  className="text-gray-900 text-sm"
                  style={{ fontFamily: "Poppins_600SemiBold" }}
                >
                  Wrong Emergency Type
                </Text>
                <Text
                  className="text-gray-500 text-[11px] mt-0.5"
                  style={{ fontFamily: "Poppins_400Regular" }}
                >
                  Emergency happened but reporter selected the wrong category
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setFlagPickerVisible(false)}
              className="py-3.5 rounded-2xl bg-gray-100 items-center"
            >
              <Text
                className="text-gray-500 text-sm"
                style={{ fontFamily: "Poppins_600SemiBold" }}
              >
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {flagModalVisible && (
        <View className="absolute inset-0 bg-black/50 items-center justify-center px-6 z-[999]">
          <View className="bg-white rounded-3xl p-6 w-full">
            {incident.is_false_alarm || incident.is_wrong_type ? (
              // ── Already flagged — show read-only info ──────────────────────
              <>
                <View className="flex-row items-center gap-3 mb-4">
                  <View className="w-11 h-11 rounded-2xl bg-red-50 items-center justify-center">
                    <Flag size={20} color="#EF4444" fill="#EF4444" />
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-gray-900 text-base"
                      style={{ fontFamily: "Poppins_600SemiBold" }}
                    >
                      {incident.is_wrong_type
                        ? "Flagged as Wrong Emergency Type"
                        : "Flagged as False Alarm"}
                    </Text>
                    <Text
                      className="text-gray-400 text-xs mt-0.5"
                      style={{ fontFamily: "Poppins_400Regular" }}
                    >
                      This incident has already been flagged
                    </Text>
                  </View>
                </View>

                <View className="bg-red-50 rounded-xl p-4 mb-5">
                  <Text
                    className="text-red-400 text-[11px] mb-1 tracking-wider"
                    style={{ fontFamily: "Poppins_600SemiBold" }}
                  >
                    FLAG REASON
                  </Text>
                  <Text
                    className="text-red-900 text-sm leading-5"
                    style={{ fontFamily: "Poppins_400Regular" }}
                  >
                    {incident.flag_reason ?? "No reason provided"}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setFlagModalVisible(false)}
                  className="py-3.5 rounded-2xl bg-gray-100 items-center"
                >
                  <Text
                    className="text-gray-500 text-sm"
                    style={{ fontFamily: "Poppins_600SemiBold" }}
                  >
                    Close
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              // ── Flag form (false alarm OR wrong type) ──────────────────────
              <>
                {/* Header */}
                <View className="flex-row items-center gap-3 mb-2">
                  <View
                    className={`w-11 h-11 rounded-2xl items-center justify-center ${
                      flagType === "wrong_type" ? "bg-blue-50" : "bg-orange-50"
                    }`}
                  >
                    {flagType === "wrong_type" ? (
                      <ShieldAlert size={20} color="#3B82F6" />
                    ) : (
                      <Flag size={20} color="#EA580C" />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-gray-900 text-base"
                      style={{ fontFamily: "Poppins_600SemiBold" }}
                    >
                      {flagType === "wrong_type"
                        ? "Flag as Wrong Emergency Type"
                        : "Flag as False Alarm"}
                    </Text>
                    <Text
                      className="text-gray-400 text-xs mt-0.5"
                      style={{ fontFamily: "Poppins_400Regular" }}
                    >
                      {flagType === "wrong_type"
                        ? "Emergency occurred but wrong type was selected"
                        : "This will lower the resident's report priority"}
                    </Text>
                  </View>
                </View>

                {/* Warning banner */}
                {flagType === "false_alarm" && (
                  <View className="bg-orange-50 rounded-xl p-3 my-3 flex-row gap-2">
                    <Danger size={18} color="#FF8C50" />
                    <Text
                      className="text-orange-900 text-[11px] leading-[18px] flex-1"
                      style={{ fontFamily: "Poppins_400Regular" }}
                    >
                      1st flag → Low priority{"  "}|{"  "}2nd flag → Very low
                      {"  "}|{"  "}3rd flag → Restricted
                    </Text>
                  </View>
                )}
                {flagType === "wrong_type" && (
                  <View className="bg-blue-50 rounded-xl p-3 my-3 flex-row gap-2">
                    <Danger size={18} color="#3B82F6" />
                    <Text
                      className="text-blue-900 text-[11px] leading-[18px] flex-1"
                      style={{ fontFamily: "Poppins_400Regular" }}
                    >
                      This records a wrong-type flag on the incident. No priority penalty is applied to the resident.
                    </Text>
                  </View>
                )}

                {/* Reason input */}
                <Text
                  className="text-gray-500 text-[11px] tracking-wider mb-2"
                  style={{ fontFamily: "Poppins_600SemiBold" }}
                >
                  REASON FOR FLAGGING
                </Text>
                <TextInput
                  value={flagReason}
                  onChangeText={setFlagReason}
                  placeholder={
                    flagType === "wrong_type"
                      ? "e.g. Reporter selected fire but it was actually a crime..."
                      : "Describe why this is a false alarm..."
                  }
                  placeholderTextColor="#9CA3AF"
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  className="bg-gray-50 rounded-xl p-4 text-[13px] text-gray-900 min-h-[100px] mb-5"
                  style={{ fontFamily: "Poppins_400Regular" }}
                />

                {/* Buttons */}
                <View className="flex-row gap-2.5">
                  <TouchableOpacity
                    onPress={() => {
                      setFlagModalVisible(false);
                      setFlagReason("");
                    }}
                    className="flex-1 py-3.5 rounded-2xl bg-gray-100 items-center"
                  >
                    <Text
                      className="text-gray-500 text-sm"
                      style={{ fontFamily: "Poppins_600SemiBold" }}
                    >
                      Cancel
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleFlagIncident}
                    disabled={!flagReason.trim() || flagging}
                    className={`flex-1 py-3.5 rounded-2xl items-center ${
                      flagReason.trim()
                        ? flagType === "wrong_type"
                          ? "bg-blue-600"
                          : "bg-orange-600"
                        : flagType === "wrong_type"
                        ? "bg-blue-200"
                        : "bg-orange-200"
                    }`}
                  >
                    {flagging ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text
                        className="text-white text-sm"
                        style={{ fontFamily: "Poppins_600SemiBold" }}
                      >
                        Flag Incident
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      )}

      {incident && (
        <CorroboratorsMapModal
          visible={mapModalVisible}
          onClose={() => setMapModalVisible(false)}
          incident={{
            id: incident.id,
            type: incident.type,
            location: incident.location,
            latitude: incident.latitude,
            longitude: incident.longitude,
            reporter: incident.reporter,
          }}
          corroborators={incident.corroborators ?? []}
          responderLat={responderLat}
          responderLon={responderLon}
        />
      )}
    </>
  );
}