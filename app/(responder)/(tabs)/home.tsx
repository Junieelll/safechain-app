import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Animated,
  Switch,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuthStore } from "../../../store/authStore";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, useCallback } from "react";
import { Shadow } from "react-native-shadow-2";
import { BlurView } from "expo-blur";

import ProfileCircle from "@/components/icons/ProfileCircle";
import Danger from "@/components/icons/Danger";
import TickCircle from "@/components/icons/TickCircle";
import Edit from "@/components/icons/Edit";
import Bell from "@/components/icons/BellBing";
import Flag from "@/components/icons/Flag";

import { useIncidents } from "@/hooks/useIncidents";
import { Flame, Waves, ShieldAlert, ChevronRight } from "lucide-react-native";
import { fetchRecentTimeline } from "@/api/timeline";
import { Incident } from "@/types/models";
import { useNotificationPanel } from "@/context/NotificationPanelContext";
import Document from "@/components/icons/Document";

import { useDutyStore } from "@/store/dutyStore";
import DutyScheduleModal from "@/components/responder/DutyScheduleModal";
import { apiClient } from "@/api/client";
import {
  registerDutyBackgroundCheck,
  unregisterDutyBackgroundCheck,
} from "@/app/_layout";

// ── Helper: relative time ─────────────────────────────────────────────────
function relativeTime(dateString: string): string {
  // Server is PHP +08:00, append offset so JS parses correctly
  const normalized =
    dateString.endsWith("Z") || dateString.includes("+")
      ? dateString
      : dateString + "+08:00";
  const diff = Date.now() - new Date(normalized).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min${mins > 1 ? "s" : ""} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}

// ── Recent activity item derived from incidents ───────────────────────────
interface ActivityItem {
  id: string;
  incidentType: string;
  title: string;
  subtitle: string;
  time: string;
  incidentId: string;
  status: string; // add this
}

export default function ResponderHome() {
  const { user } = useAuthStore();
  const router = useRouter();

  const { incidents, counts, loading } = useIncidents();

  const { openPanel, unreadCount } = useNotificationPanel();

  const {
    isOnDuty,
    schedule,
    setOnDuty,
    setSchedule,
    showDutyHint,
    neverShowDutyHint,
    dismissDutyHint,
    disableDutyHintForever,
  } = useDutyStore();
  const [showDutyModal, setShowDutyModal] = useState(false);

  // ── New incident detection ────────────────────────────────────────────────
  // We track IDs seen at session start. Any pending incident whose ID we
  // haven't seen before is considered "new this session".
  const seenIdsRef = useRef<Set<string> | null>(null);
  const [newIncidents, setNewIncidents] = useState<Incident[]>([]);

  useEffect(() => {
    if (loading || incidents.length === 0) return;

    const pendingIncidents = incidents.filter((i) => i.status === "pending");

    // First load — seed the seen set, show nothing as "new"
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(pendingIncidents.map((i) => i.id));
      return;
    }

    // Subsequent polls — find truly new ones
    const brandNew = pendingIncidents.filter(
      (i) => !seenIdsRef.current!.has(i.id),
    );

    if (brandNew.length > 0) {
      brandNew.forEach((i) => seenIdsRef.current!.add(i.id));
      setNewIncidents((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const toAdd = brandNew.filter((i) => !existingIds.has(i.id));
        return [...prev, ...toAdd];
      });
    }
  }, [incidents, loading]);

  const dismissNewIncidents = useCallback(() => {
    setNewIncidents([]);
  }, []);

  useEffect(() => {
    const checkDutySchedule = () => {
      if (!schedule) return;

      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

      const expiredDate = schedule.until && today > schedule.until;
      const pastEndTime = schedule.endTime && currentTime >= schedule.endTime;
      const beforeStart = currentTime < schedule.startTime;
      const withinDate = !schedule.until || today <= schedule.until;

      if (
        expiredDate ||
        (withinDate && pastEndTime && schedule.duration !== "indefinite")
      ) {
        // Fully expired or past end time today
        if (today > (schedule.until ?? today) || pastEndTime) {
          setOnDuty(false);
          if (expiredDate) {
            setSchedule(null); // wipe schedule only if date fully expired
            unregisterDutyBackgroundCheck();
          }
          updateDutyStatus(false);
        }
      } else if (withinDate && !beforeStart && !pastEndTime) {
        // Within duty window — auto turn ON
        if (!isOnDuty) {
          setOnDuty(true);
          updateDutyStatus(true, schedule);
        }
      } else if (beforeStart) {
        // Before start time — stay/turn off
        if (isOnDuty) {
          setOnDuty(false);
          updateDutyStatus(false);
        }
      }
    };

    checkDutySchedule();
    const interval = setInterval(checkDutySchedule, 60 * 1000);
    return () => clearInterval(interval);
  }, [schedule, isOnDuty]);

  // Update handleSwitchToggle:
  const handleSwitchToggle = (val: boolean) => {
    if (val) {
      setShowDutyModal(true);
    } else {
      setOnDuty(false);
      setSchedule(null);
      updateDutyStatus(false);
      unregisterDutyBackgroundCheck(); // ← stop background task
    }
  };

  const updateDutyStatus = async (
    on_duty: boolean,
    sched?: typeof schedule,
  ) => {
    try {
      await apiClient.post("/duty-status.php", {
        on_duty: on_duty ? 1 : 0,
        duty_start: sched?.startTime ?? null,
        duty_end: sched?.endTime ?? null,
        duty_until: sched?.until ?? null,
      });
    } catch (e) {
      console.log("Duty status update failed:", e);
    }
  };

  // ── Recent activity ───────────────────────────────────────────────────────
  const [recentActivities, setRecentActivities] = useState<ActivityItem[]>([]);

  const loadTimeline = useCallback(async () => {
    try {
      const entries = await fetchRecentTimeline(5);
      setRecentActivities(
        entries.map((e) => ({
          id: String(e.id),
          incidentType: e.incident_type,
          title: e.title,
          subtitle: e.description,
          time: relativeTime(e.created_at),
          incidentId: e.incident_id,
          status: e.status, // add this (make sure TimelineEntry includes status)
        })),
      );
    } catch (_) {}
  }, []);

  // Re-fetch every time polling fires
  useEffect(() => {
    loadTimeline();
  }, [incidents]);

  // ── Pulse animation ───────────────────────────────────────────────────────
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.3,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, []);

  function getDutyText(isOnDuty: boolean, schedule: any) {
    if (!isOnDuty) return "Enable to receive incidents";

    if (schedule?.until && schedule?.endTime) {
      return `On duty until ${formatDate(schedule.until)} at ${schedule.endTime}`;
    }

    if (schedule?.duration === "indefinite") return "On duty (indefinite)";

    return "You are available for incidents";
  }

  useEffect(() => {
    if (!neverShowDutyHint && !isOnDuty) {
      // show the floating prompt
      useDutyStore.getState().showDutyHint = true; // runtime only, safe
    } else {
      dismissDutyHint(); // hide if on duty
    }
  }, [isOnDuty, neverShowDutyHint]);

  const formatDate = (dateStr: string) => {
    // Use T00:00:00 to parse as local time, not UTC
    const d = new Date(`${dateStr}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    if (d.getTime() === today.getTime()) return "today";
    if (d.getTime() === tomorrow.getTime()) return "tomorrow";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  function toReadableTime(date: Date | string) {
    const d =
      typeof date === "string" ? new Date(`1970-01-01T${date}:00`) : date;
    return d.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }

  const insets = useSafeAreaInsets();
  const bottomPad = 72 + insets.bottom;

  return (
    <>
      <StatusBar style="light" backgroundColor="#27C291" />
      <SafeAreaView className="flex-1 bg-background" edges={['top']}>
        <ScrollView className="flex-1" showsVerticalScrollIndicator={false}  contentContainerStyle={{ paddingBottom: bottomPad }}>
          {/* ── Header ── */}
          <LinearGradient
            colors={["#27C291", "#019B6A"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{
              borderBottomLeftRadius: 35,
              borderBottomRightRadius: 35,
              height: 275,
            }}
            className="px-7 py-7 relative mb-[80px]"
          >
            <View className="absolute -top-[70px] -right-[90px] w-[200px] h-[200px] rounded-full bg-white/10" />
            <View className="absolute -bottom-[70px] -left-[60px] w-[150px] h-[150px] rounded-full bg-white/10" />

            {/* Top Bar */}
            <View className="flex-row items-center justify-between mb-10 mt-3">
              <View className="flex-row items-center">
                <View className="rounded-xl items-center justify-center mr-3">
                  <Image
                    source={require("@/assets/images/logo.png")}
                    className="w-12 h-12"
                    resizeMode="contain"
                  />
                </View>
                <View>
                  <Text className="text-white text-lg font-semibold font-sans">
                    SafeChain
                  </Text>
                  <Text className="text-white text-xs font-sans">
                    Responders
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                className="w-12 h-12 bg-white/20 rounded-2xl items-center justify-center relative"
                onPress={openPanel}
              >
                <Bell size={20} color="#FFFFFF" />
                {unreadCount > 0 && (
                  <View className="absolute -top-2 -right-2 w-6 h-6 bg-accent-red border-2 border-white rounded-full items-center justify-center">
                    <Text className="text-white text-xs font-bold">
                      {unreadCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            <View className="flex-row justify-between items-center">
              <View className="flex-row gap-2">
                <TouchableOpacity
                  className="w-14 h-14 mr-2 rounded-full items-center justify-center"
                  onPress={() => router.push("/(responder)/(tabs)/profile")}
                >
                  {user?.profile_picture_url ? (
                    <Image
                      source={{ uri: user.profile_picture_url }}
                      style={{
                        width: 55,
                        height: 55,
                        borderRadius: 999,
                        borderWidth: 2,
                        borderColor: "#fff",
                      }}
                    />
                  ) : (
                    <ProfileCircle size={55} color="#FFF" />
                  )}
                </TouchableOpacity>
                <View>
                  <Text className="text-white text-sm font-sans mb-1">
                    Welcome back
                  </Text>
                  <Text className="text-white text-2xl font-semibold font-sans">
                    Officer {user?.name?.split(" ")[0] || "Responder"}
                  </Text>
                </View>
              </View>

              <View className="items-end relative">
                {/* 🔥 FLOATING PROMPT */}
                {showDutyHint && !neverShowDutyHint && (
                  <View className="absolute -top-20 right-0 w-56 bg-white rounded-2xl p-3 shadow-lg border border-gray-100">
                    <Text className="text-gray-800 text-xs font-semibold mb-1">
                      Duty Status
                    </Text>

                    <Text className="text-gray-500 text-[11px] mb-2">
                      {getDutyText(isOnDuty, schedule)}
                    </Text>

                    <View className="flex-row justify-between items-center">
                      <TouchableOpacity onPress={dismissDutyHint}>
                        <Text className="text-gray-400 text-[11px] font-sans flex-shrink">
                          Dismiss
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity onPress={disableDutyHintForever}>
                        <Text className="text-primary text-[11px] font-medium">
                          Never show again
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* small arrow */}
                    <View className="absolute -bottom-2 right-6 w-4 h-4 bg-white rotate-45 border-r border-b border-gray-100" />
                  </View>
                )}

                {/* STATUS TEXT */}
                <Text className="text-white text-xs font-semibold mb-1">
                  {isOnDuty ? "ON DUTY" : "OFF DUTY"}
                </Text>

                {/* SWITCH */}
                <Switch
                  value={isOnDuty}
                  onValueChange={handleSwitchToggle}
                  trackColor={{ false: "rgba(255,255,255,0.3)", true: "#fff" }}
                  thumbColor={isOnDuty ? "#27C291" : "rgba(255,255,255,0.8)"}
                />

                {schedule?.until && schedule?.endTime && isOnDuty && (
                  <Text className="text-white/70 text-[10px] flex-shrink font-sans">
                    Until {formatDate(schedule.until)} at{" "}
                    {toReadableTime(schedule.endTime)}
                  </Text>
                )}
              </View>
            </View>

            {/* Stats Cards */}
            <View className="absolute -bottom-[60px] left-0 right-0 px-6">
              <View className="flex-row gap-3">
                {/* Active Incidents */}
                <Shadow
                  distance={20}
                  startColor={"rgba(0, 0, 0, 0.03)"}
                  offset={[0, 4]}
                  containerStyle={{ flex: 1 }}
                  style={{ width: "100%", borderRadius: 24 }}
                >
                  <BlurView
                    intensity={80}
                    tint="light"
                    style={{ borderRadius: 24, overflow: "hidden" }}
                  >
                    <View className="bg-white/90 rounded-3xl p-4">
                      <View className="flex-row items-center gap-2 mb-2 border-b border-gray-100">
                        <View className="w-12 h-12 bg-accent-red rounded-xl items-center justify-center mb-3">
                          <Danger size={24} color="#fff" />
                        </View>
                        <Text className="text-gray-900 text-3xl font-semibold font-sans mb-2">
                          {loading ? "—" : counts.pending + counts.responding}
                        </Text>
                      </View>
                      <Text className="text-accent-gray text-sm font-medium my-1">
                        Active Incidents
                      </Text>
                      <View className="flex-row items-center gap-2">
                        <View className="relative w-3 h-3 items-center justify-center">
                          <Animated.View
                            style={{
                              transform: [{ scale: pulseAnim }],
                              opacity: pulseAnim.interpolate({
                                inputRange: [1, 1.3],
                                outputRange: [0.5, 0],
                              }),
                            }}
                            className="absolute w-3 h-3 bg-accent-red rounded-full"
                          />
                          <View className="w-2 h-2 bg-accent-red rounded-full" />
                        </View>
                        <Text className="text-accent-red text-xs font-medium">
                          {counts.pending > 0
                            ? `${counts.pending} Pending`
                            : "All Responding"}
                        </Text>
                      </View>
                    </View>
                  </BlurView>
                </Shadow>

                {/* Total Resolved */}
                <Shadow
                  distance={20}
                  startColor={"rgba(0, 0, 0, 0.03)"}
                  offset={[0, 4]}
                  containerStyle={{ flex: 1 }}
                  style={{ width: "100%", borderRadius: 24 }}
                >
                  <BlurView
                    intensity={80}
                    tint="light"
                    style={{ borderRadius: 24, overflow: "hidden" }}
                  >
                    <View className="bg-white/90 rounded-3xl p-4">
                      <View className="flex-row items-center gap-2 mb-2 border-b border-gray-100">
                        <View className="w-12 h-12 bg-primary rounded-xl items-center justify-center mb-3">
                          <TickCircle size={24} color="#fff" />
                        </View>
                        <Text className="text-gray-900 text-3xl font-semibold font-sans mb-2">
                          {loading ? "—" : counts.resolved}
                        </Text>
                      </View>
                      <Text className="text-accent-gray text-sm font-medium my-1">
                        Total Resolved
                      </Text>
                      <Text className="text-primary text-xs font-medium">
                        All time
                      </Text>
                    </View>
                  </BlurView>
                </Shadow>
              </View>
            </View>
          </LinearGradient>
          {/* ── Duty Schedule ── */}
          {isOnDuty && schedule && (
            <View className="px-6 mb-4">
              <Shadow
                distance={20}
                startColor={"rgba(0, 0, 0, 0.03)"}
                offset={[0, 4]}
                style={{ width: "100%", borderRadius: 24 }}
              >
                <View className="bg-white rounded-3xl p-4">
                  {/* Header */}
                  <View className="flex-row items-center justify-between mb-3">
                    <View className="flex-row items-center gap-2">
                      <View className="w-8 h-8 bg-primary/10 rounded-xl items-center justify-center">
                        <View className="w-4 h-4 items-center justify-center">
                          <Animated.View
                            style={{
                              transform: [{ scale: pulseAnim }],
                              opacity: pulseAnim.interpolate({
                                inputRange: [1, 1.3],
                                outputRange: [0.4, 0],
                              }),
                            }}
                            className="absolute w-4 h-4 bg-primary rounded-full"
                          />
                          <View className="w-2.5 h-2.5 bg-primary rounded-full" />
                        </View>
                      </View>
                      <Text className="text-gray-900 text-sm font-semibold font-sans">
                        Active Duty Schedule
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setShowDutyModal(true)}
                      className="bg-gray-100 rounded-xl px-3 py-1.5"
                    >
                      <Text className="text-gray-600 text-xs font-semibold font-sans">
                        Edit
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Time Range */}
                  <View className="flex-row gap-3 mb-3">
                    <View className="flex-1 bg-gray-50 rounded-2xl p-3 items-center">
                      <Text className="text-gray-400 text-[10px] font-sans mb-1">
                        START
                      </Text>
                      <Text className="text-gray-900 text-base font-semibold font-sans">
                        {toReadableTime(schedule.startTime)}
                      </Text>
                    </View>
                    <View className="items-center justify-center">
                      <Text className="text-gray-400 text-xs">→</Text>
                    </View>
                    <View className="flex-1 bg-gray-50 rounded-2xl p-3 items-center">
                      <Text className="text-gray-400 text-[10px] font-sans mb-1">
                        END
                      </Text>
                      <Text className="text-gray-900 text-base font-semibold font-sans">
                        {toReadableTime(schedule.endTime)}
                      </Text>
                    </View>
                  </View>

                  {/* Duration / Until */}
                  <View className="bg-primary/5 rounded-2xl p-3 flex-row items-center justify-between">
                    <Text className="text-gray-500 text-xs font-sans">
                      Active until
                    </Text>
                    <Text className="text-primary text-xs font-semibold font-sans">
                      {schedule.duration === "indefinite"
                        ? "You turn it off"
                        : schedule.until
                          ? `${formatDate(schedule.until)} at ${toReadableTime(schedule.endTime)}`
                          : "End of today"}
                    </Text>
                  </View>
                </View>
              </Shadow>
            </View>
          )}
          {isOnDuty && !schedule && (
            <View className="px-6 mb-4">
              <Shadow
                distance={20}
                startColor={"rgba(0, 0, 0, 0.03)"}
                offset={[0, 4]}
                style={{ width: "100%", borderRadius: 24 }}
              >
                <View className="bg-white rounded-3xl p-4 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-2">
                    <View className="w-8 h-8 bg-primary/10 rounded-xl items-center justify-center">
                      <Text>🟢</Text>
                    </View>
                    <View>
                      <Text className="text-gray-900 text-sm font-semibold font-sans">
                        On Duty
                      </Text>
                      <Text className="text-gray-400 text-xs font-sans">
                        No schedule set
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => setShowDutyModal(true)}
                    className="bg-primary/10 rounded-xl px-3 py-1.5"
                  >
                    <Text className="text-primary text-xs font-semibold font-sans">
                      Set Schedule
                    </Text>
                  </TouchableOpacity>
                </View>
              </Shadow>
            </View>
          )}

          {/* ── New Incidents Alert (only shows incidents new THIS session) ── */}
          {newIncidents.length > 0 && (
            <View className="px-6 mb-6">
              <Shadow
                distance={20}
                startColor={"rgba(0, 0, 0, 0.03)"}
                offset={[0, 4]}
                style={{ width: "100%", borderRadius: 24 }}
              >
                <View className="rounded-3xl overflow-hidden">
                  <BlurView
                    intensity={70}
                    tint="light"
                    style={{ borderRadius: 24 }}
                  >
                    <View className="bg-accent-red/10 rounded-3xl p-4 flex-row items-center justify-between border-l-4 border-accent-red">
                      <View className="flex-row items-center flex-1">
                        <View className="w-10 h-10 bg-accent-red rounded-xl items-center justify-center mr-3">
                          <Danger size={20} color="#FFF" />
                        </View>
                        <View className="flex-1">
                          <Text className="text-accent-gray text-base font-semibold font-sans">
                            {newIncidents.length} New Incident
                            {newIncidents.length > 1 ? "s" : ""}
                          </Text>
                          <Text className="text-accent-red text-xs font-medium">
                            Immediate action required
                          </Text>
                        </View>
                      </View>
                      <View className="flex-row gap-2">
                        <TouchableOpacity
                          className="bg-accent-red rounded-full px-5 py-2"
                          onPress={() => {
                            dismissNewIncidents();
                            router.push("/(responder)/(tabs)/emergency");
                          }}
                        >
                          <Text className="text-white text-sm font-semibold font-sans">
                            View
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          className="bg-white/60 rounded-full px-3 py-2"
                          onPress={dismissNewIncidents}
                        >
                          <Text className="text-gray-500 text-sm font-semibold font-sans">
                            ✕
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </BlurView>
                </View>
              </Shadow>
            </View>
          )}
          {/* ── Recent Activity ── */}
          <View className="px-6 mb-6">
            <Text className="text-gray-900 text-lg font-semibold font-sans mb-3">
              Recent Activity
            </Text>

            {loading ? (
              <View className="bg-white rounded-3xl p-6 items-center">
                <Text className="text-gray-400 text-sm font-sans">
                  Loading...
                </Text>
              </View>
            ) : recentActivities.length === 0 ? (
              <View className="bg-white rounded-3xl p-6 items-center">
                <Text className="text-gray-400 text-sm font-sans">
                  No recent activity
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {recentActivities.map((activity) => {
                  const title = activity.title.toLowerCase();

                  const bg = title.includes("report")
                    ? "#8979FF"
                    : title.includes("resolved")
                      ? "#27C291"
                      : title.includes("responding") ||
                          title.includes("updated") ||
                          title.includes("status")
                        ? "#6AAAFF"
                        : activity.incidentType === "fire"
                          ? "#FF6B6B"
                          : activity.incidentType === "flood"
                            ? "#6AAAFF"
                            : "#FFCC55";

                  const icon = title.includes("report") ? (
                    <Document size={22} color="#fff" />
                  ) : title.includes("resolved") ? (
                    <TickCircle size={22} color="#fff" />
                  ) : title.includes("flagged") ||
                    title.includes("false alarm") ? (
                    <Flag size={22} color="#fff" />
                  ) : title.includes("responding") ||
                    title.includes("updated") ||
                    title.includes("status") ? (
                    <Edit size={22} color="#fff" />
                  ) : activity.incidentType === "fire" ? (
                    <Flame size={22} color="#fff" />
                  ) : activity.incidentType === "flood" ? (
                    <Waves size={22} color="#fff" />
                  ) : (
                    <ShieldAlert size={22} color="#fff" />
                  );

                  return (
                    <Shadow
                      key={activity.id}
                      distance={20}
                      startColor={"rgba(0, 0, 0, 0.03)"}
                      offset={[0, 4]}
                      style={{ width: "100%", borderRadius: 24 }}
                    >
                      <TouchableOpacity
                        className="flex-row items-center bg-white rounded-3xl p-4"
                        onPress={() => {
                          const isReport = activity.title
                            .toLowerCase()
                            .includes("report");
                          if (isReport) {
                            router.push({
                              pathname: "/(responder)/report-details",
                              params: { incident_id: activity.incidentId },
                            });
                          } else {
                            router.push({
                              pathname: "/(responder)/incident-details",
                              params: { id: activity.incidentId },
                            });
                          }
                        }}
                      >
                        <View
                          className="w-12 h-12 rounded-2xl items-center justify-center mr-3"
                          style={{ backgroundColor: bg }}
                        >
                          {icon}
                        </View>
                        <View className="flex-1 justify-center">
                          <View className="flex-row gap-2">
                            <Text className="text-accent-gray text-[13px] font-medium">
                              {activity.title}
                            </Text>
                            <Text className="text-gray-400 text-xs font-sans mt-[2px]">
                              {activity.time}
                            </Text>
                          </View>
                          <Text
                            className="text-gray-500 text-xs font-sans mt-0.5"
                            numberOfLines={1}
                          >
                            {activity.subtitle}
                          </Text>
                        </View>
                        <ChevronRight
                          size={20}
                          color="#9CA3AF"
                          strokeWidth={2}
                        />
                      </TouchableOpacity>
                    </Shadow>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
        <DutyScheduleModal
          visible={showDutyModal}
          initialSchedule={schedule}
          onConfirm={async (sched) => {
            setShowDutyModal(false);
            setSchedule(sched);

            // Check if current time is already within duty hours
            const now = new Date();
            const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
            const alreadyInDutyHours =
              currentTime >= sched.startTime && currentTime < sched.endTime;

            if (alreadyInDutyHours) {
              setOnDuty(true);
              updateDutyStatus(true, sched);
            } else {
              setOnDuty(false); // wait for startTime
              updateDutyStatus(false, sched);
            }

            dismissDutyHint();
            if (sched.duration !== "indefinite") {
              await registerDutyBackgroundCheck();
            }
          }}
          onSkip={() => {
            setShowDutyModal(false);
            setOnDuty(true);
            setSchedule(null);
            updateDutyStatus(true);
            dismissDutyHint();
          }}
          onRemoveSchedule={() => {
            // ← add this
            setShowDutyModal(false);
            setOnDuty(false);
            setSchedule(null);
            updateDutyStatus(false);
            unregisterDutyBackgroundCheck();
          }}
          onClose={() => setShowDutyModal(false)}
        />
      </SafeAreaView>
    </>
  );
}
