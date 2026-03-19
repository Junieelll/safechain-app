// app/(responder)/(tabs)/emergency.tsx

import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { useRouter } from "expo-router";
import { WifiOff } from "lucide-react-native";

import TickCircle from "@/components/icons/TickCircle";
import Clock from "@/components/icons/Clock";
import Driving from "@/components/icons/Driving";
import IncidentCard from "@/components/responder/IncidentCard";
import { useIncidents } from "@/hooks/useIncidents";
import { useLocationContext } from "@/context/LocationContext";
import { useAuthStore } from "@/store/authStore";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";

type FilterId = "all" | "pending" | "responding" | "resolved" | "false_alarm";

const FILTER_PILLS: { id: FilterId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "responding", label: "On-Going" },
  { id: "resolved", label: "Resolved" },
  { id: "false_alarm", label: "False Alarm" },
];

export default function ResponderIncidents() {
  const router = useRouter();
  const [selectedFilter, setSelectedFilter] = useState<FilterId>("all");
  const { user } = useAuthStore();

  const {
    incidents,
    counts,
    loading,
    refreshing,
    polling,
    error,
    loadingMore,
    loadMore,
    refresh,
    setFilter,
  } = useIncidents();

  const { isConnected, status, showBanner } = useNetworkStatus();

  const handleFilterChange = useCallback(
    (filterId: FilterId) => {
      setSelectedFilter(filterId);

      switch (filterId) {
        case "all":
          setFilter({});
          break;
        case "responding":
          // Only show incidents assigned to current user
          setFilter({ status: "responding", dispatched_to: user?.user_id });
          break;
        default:
          // pending, resolved, false_alarm — show all
          setFilter({ status: filterId });
          break;
      }
    },
    [setFilter, user],
  );

  // ── Responder's live GPS location ─────────────────────────────────────────
  const { latitude: responderLat, longitude: responderLon } =
    useLocationContext();

  const filteredIncidents = incidents;

  return (
    <>
      <StatusBar style="dark" backgroundColor="#F4F4F4" />
      <SafeAreaView className="flex-1 bg-background pb-[70px]">
        <View className="flex-1">
          {/* ── Header ──────────────────────────────────────────────────── */}
          <View className="px-6 pt-6 pb-4">
            <View className="flex-row items-center justify-between mb-1">
              <View>
                <Text className="text-[#3e3e3e] text-xl font-semibold font-sans">
                  Incidents
                </Text>
                <Text className="text-accent-gray text-sm font-sans">
                  Manage emergency responses
                </Text>
              </View>
              {polling && (
                <View className="flex-row items-center gap-1">
                  <ActivityIndicator size="small" color="#27C291" />
                  <Text className="text-xs text-accent-gray">Live</Text>
                </View>
              )}
            </View>
          </View>

          {/* ── Status Cards ─────────────────────────────────────────────── */}
          <View className="px-6 mb-6">
            <View className="flex-row gap-3 mb-4">
              <View className="flex-1">
                <TouchableOpacity
                  className="rounded-3xl overflow-hidden relative bg-accent-yellow"
                  onPress={() => handleFilterChange("pending")}
                >
                  <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                  <View className="p-5">
                    <Clock size={24} color="#fff" />
                    <View className="mt-2">
                      <Text className="text-white text-2xl font-semibold font-sans">
                        {loading ? "–" : counts.pending}
                      </Text>
                      <Text className="text-white text-xs font-sans">
                        Pending
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>

              <View className="flex-1">
                <TouchableOpacity
                  className="rounded-3xl overflow-hidden bg-accent-blue"
                  onPress={() => handleFilterChange("responding")}
                >
                  <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                  <View className="p-5">
                    <Driving size={24} color="#fff" />
                    <View className="mt-2">
                      <Text className="text-white text-2xl font-semibold font-sans">
                        {loading ? "–" : counts.responding}
                      </Text>
                      <Text className="text-white text-xs font-sans">
                        On-Going
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>

              <View className="flex-1">
                <TouchableOpacity
                  className="rounded-3xl overflow-hidden relative"
                  style={{ backgroundColor: "#27C291" }}
                  onPress={() => handleFilterChange("resolved")}
                >
                  <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                  <View className="p-5">
                    <TickCircle size={24} color="#ffffff" />
                    <View className="mt-2">
                      <Text className="text-white text-2xl font-semibold font-sans">
                        {loading ? "–" : counts.resolved}
                      </Text>
                      <Text className="text-white text-xs font-sans">
                        Resolved
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>
            </View>

            {/* ── Filter Pills ─────────────────────────────────────────── */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {FILTER_PILLS.map((pill) => (
                <TouchableOpacity
                  key={pill.id}
                  className={`px-5 py-2.5 mr-[6px] rounded-full ${
                    selectedFilter === pill.id ? "bg-primary" : "bg-white"
                  }`}
                  onPress={() => handleFilterChange(pill.id)}
                >
                  <Text
                    className={`text-sm font-medium ${
                      selectedFilter === pill.id
                        ? "text-white"
                        : "text-gray-600"
                    }`}
                  >
                    {pill.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* ── Body ────────────────────────────────────────────────────── */}
          {loading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color="#27C291" />
              <Text className="text-accent-gray text-sm mt-3">
                Loading incidents…
              </Text>
            </View>
          ) : (
            <>
              {/* Offline / reconnected banner driven by useNetworkStatus */}
              {showBanner && (
                <View
                  className={`mx-6 mb-3 flex-row items-center rounded-2xl px-4 py-3 border ${
                    status === "reconnected"
                      ? "bg-[#F0FDF9] border-[#A7F3D0]"
                      : "bg-orange-50 border-orange-200"
                  }`}
                >
                  <WifiOff
                    size={14}
                    color={status === "reconnected" ? "#27C291" : "#F97316"}
                  />
                  <Text
                    className={`text-xs ml-2 flex-1 font-sans ${
                      status === "reconnected"
                        ? "text-[#065F46]"
                        : "text-orange-500"
                    }`}
                  >
                    {status === "reconnected"
                      ? "Back online — incidents are up to date"
                      : "No connection — showing last known incidents"}
                  </Text>
                </View>
              )}
              <FlatList
              data={filteredIncidents}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <IncidentCard
                  incident={item}
                  responderLat={responderLat} // ← pass live coords
                  responderLon={responderLon} // ← pass live coords
                  onPress={() =>
                    router.push({
                      pathname: "/(responder)/incident-details",
                      params: {
                        id: item.id,
                        // Pass cached incident so details can render offline
                        cached: JSON.stringify(item),
                      },
                    })
                  }
                />
              )}
              onEndReached={loadMore}
              onEndReachedThreshold={0.3} // trigger when 30% from bottom
              ListFooterComponent={
                loadingMore ? (
                  <View className="py-4 items-center">
                    <ActivityIndicator size="small" color="#27C291" />
                    <Text className="text-accent-gray text-xs mt-1">
                      Loading more…
                    </Text>
                  </View>
                ) : null
              }
              contentContainerStyle={{
                paddingHorizontal: 24,
                paddingBottom: 24,
                flexGrow: 1,
              }}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={refresh}
                  colors={["#27C291"]}
                  tintColor="#27C291"
                />
              }
              ListEmptyComponent={
                <View className="flex-1 items-center justify-center py-20">
                  <Text className="text-accent-gray text-base">
                    No{" "}
                    {selectedFilter !== "all"
                      ? FILTER_PILLS.find(
                          (p) => p.id === selectedFilter,
                        )?.label.toLowerCase()
                      : ""}{" "}
                    incidents
                  </Text>
                </View>
              }
            />
            </>
          )}
        </View>
      </SafeAreaView>
    </>
  );
}