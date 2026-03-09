// app/(responder)/(tabs)/reports.tsx

import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  Animated,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { Search, X } from "lucide-react-native";
import { Shadow } from "react-native-shadow-2";
import { useRouter } from "expo-router";

import TickCircle from "@/components/icons/TickCircle";
import Clock from "@/components/icons/Clock";
import Document from "@/components/icons/Document";
import ReportCard from "@/components/responder/ReportCard";

import { useAuthStore } from "@/store/authStore";
import { reportsApi } from "@/api/reports";
import { IncidentReport, Incident } from "@/types/models";
import { useReportStore } from "@/store/reportStore";
import { incidentsApi } from "@/api/incidents";

const periodTypes = [
  { id: "all", label: "All" },
  { id: "this-month", label: "This Month" },
  { id: "last-month", label: "Last Month" },
  { id: "this-year", label: "This Year" },
];

interface ReportItem {
  incident: Incident;
  report: IncidentReport | null;
}

export default function ResponderReports() {
  const router = useRouter();
  const { user } = useAuthStore();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [incidentsLoading, setIncidentsLoading] = useState(true);

  const [reports, setReports] = useState<IncidentReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedPeriod, setSelectedPeriod] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchAnim = useRef(new Animated.Value(0)).current;
  const searchInputRef = useRef<TextInput>(null);
  const refreshKey = useReportStore((s) => s.refreshKey);

  const now = new Date();

  const loadIncidents = useCallback(async () => {
    try {
      setIncidentsLoading(true);
      const data = await incidentsApi.getMyResolvedIncidents();
      setIncidents(data);
    } catch {
      // silently fail
    } finally {
      setIncidentsLoading(false);
    }
  }, []);

  // ── Fetch reports (self-contained, no loadReports dep warning) ─────────────
  useEffect(() => {
    const fetch = async () => {
      try {
        setReportsLoading(true);
        const res = await reportsApi.getReports();
        if (res.success && res.data) setReports(res.data);
      } catch (_) {
      } finally {
        setReportsLoading(false);
      }
    };

    fetch();
    loadIncidents(); // ← add this
  }, [refreshKey]);

  // ── loadReports — used only by pull-to-refresh ─────────────────────────────
  const loadReports = useCallback(async () => {
    try {
      setReportsLoading(true);
      const res = await reportsApi.getReports();
      if (res.success && res.data) setReports(res.data);
    } catch (_) {
    } finally {
      setReportsLoading(false);
    }
  }, []);

  // ── Pull-to-refresh ────────────────────────────────────────────────────────
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadReports(), loadIncidents()]);
    } finally {
      setRefreshing(false);
    }
  }, [loadReports, loadIncidents]);

  const loading = incidentsLoading || reportsLoading;

  // ── My resolved incidents ──────────────────────────────────────────────────
  const myResolvedIncidents = useMemo(() => {
    return incidents.filter(
      (i) => i.status === "resolved" && i.dispatched_to === user?.user_id, // ← match by ID, not name
    );
  }, [incidents, user]);

  // ── Merge with reports ─────────────────────────────────────────────────────
  const reportItems: ReportItem[] = useMemo(() => {
    return myResolvedIncidents.map((incident) => ({
      incident,
      report: reports.find((r) => r.incident_id === incident.id) ?? null,
    }));
  }, [myResolvedIncidents, reports]);

  // ── Period filter ──────────────────────────────────────────────────────────
  const filteredByPeriod = useMemo(() => {
    if (selectedPeriod === "all") return reportItems;
    return reportItems.filter(({ incident }) => {
      const date = new Date(incident.date_time);
      if (selectedPeriod === "this-month") {
        return (
          date.getMonth() === now.getMonth() &&
          date.getFullYear() === now.getFullYear()
        );
      }
      if (selectedPeriod === "last-month") {
        const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1);
        return (
          date.getMonth() === lastMonth.getMonth() &&
          date.getFullYear() === lastMonth.getFullYear()
        );
      }
      return date.getFullYear() === now.getFullYear();
    });
  }, [reportItems, selectedPeriod]);

  // ── Search filter ──────────────────────────────────────────────────────────
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return filteredByPeriod;
    const query = searchQuery.toLowerCase().trim();
    return filteredByPeriod.filter(
      ({ incident }) =>
        incident.type.toLowerCase().includes(query) ||
        incident.location.toLowerCase().includes(query) ||
        incident.date_time.toLowerCase().includes(query),
    );
  }, [filteredByPeriod, searchQuery]);

  // ── Stats ──────────────────────────────────────────────────────────────────
  const totalReports = filteredByPeriod.length;
  const completedReports = filteredByPeriod.filter(
    ({ report }) => report !== null,
  ).length;
  const pendingReports = filteredByPeriod.filter(
    ({ report }) => report === null,
  ).length;

  // ── Search toggle ──────────────────────────────────────────────────────────
  const toggleSearch = () => {
    if (isSearchOpen) {
      Animated.timing(searchAnim, {
        toValue: 0,
        duration: 250,
        useNativeDriver: false,
      }).start(() => {
        setIsSearchOpen(false);
        setSearchQuery("");
      });
    } else {
      setIsSearchOpen(true);
      Animated.timing(searchAnim, {
        toValue: 1,
        duration: 250,
        useNativeDriver: false,
      }).start(() => searchInputRef.current?.focus());
    }
  };

  const searchOpacity = searchAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <>
      <StatusBar style="dark" backgroundColor="#F4F4F4" />
      <SafeAreaView className="flex-1 bg-background pb-[70px]">
        <View className="flex-1">
          {/* ── Header ── */}
          <View className="px-6 pt-6 pb-4">
            <Text className="text-[#3e3e3e] text-xl font-semibold font-sans">
              Reports
            </Text>
            <Text className="text-accent-gray text-sm font-sans">
              View and manage incident reports
            </Text>
          </View>

          {/* ── Stats ── */}
          <View className="px-6 mb-5">
            <View className="flex-row gap-3">
              <View className="flex-1 rounded-3xl overflow-hidden relative bg-accent-blue">
                <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                <View className="p-5">
                  <Document size={24} color="#fff" />
                  <View className="mt-2">
                    <Text className="text-white text-2xl font-semibold font-sans">
                      {loading ? "–" : totalReports}
                    </Text>
                    <Text className="text-white text-xs font-sans">
                      Total Reports
                    </Text>
                  </View>
                </View>
              </View>

              <View className="flex-1 rounded-3xl overflow-hidden relative bg-primary">
                <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                <View className="p-5">
                  <TickCircle size={24} color="#fff" />
                  <View className="mt-2">
                    <Text className="text-white text-2xl font-semibold font-sans">
                      {loading ? "–" : completedReports}
                    </Text>
                    <Text className="text-white text-xs font-sans">
                      Submitted
                    </Text>
                  </View>
                </View>
              </View>

              <View className="flex-1 rounded-3xl overflow-hidden relative bg-accent-yellow">
                <View className="absolute -top-[15px] -right-5 w-12 h-12 rounded-full bg-white/20" />
                <View className="p-5">
                  <Clock size={24} color="#fff" />
                  <View className="mt-2">
                    <Text className="text-white text-2xl font-semibold font-sans">
                      {loading ? "–" : pendingReports}
                    </Text>
                    <Text className="text-white text-xs font-sans">
                      Pending
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* ── Period Filter + Search ── */}
          <View className="px-6 mb-4">
            <View className="flex-row items-center gap-2">
              {!isSearchOpen && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="flex-1"
                  contentContainerStyle={{ gap: 8 }}
                >
                  {periodTypes.map((period) => (
                    <TouchableOpacity
                      key={period.id}
                      className={`px-5 py-2.5 rounded-full ${selectedPeriod === period.id ? "bg-primary" : "bg-white"}`}
                      onPress={() => setSelectedPeriod(period.id)}
                    >
                      <Text
                        className={`text-sm font-medium font-sans ${selectedPeriod === period.id ? "text-white" : "text-gray-600"}`}
                      >
                        {period.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              {isSearchOpen && (
                <Animated.View style={{ flex: 1, opacity: searchOpacity }}>
                  <Shadow
                    distance={10}
                    startColor={"rgba(0,0,0,0.03)"}
                    offset={[0, 2]}
                    style={{ borderRadius: 16, width: "100%" }}
                  >
                    <View className="flex-row items-center bg-white rounded-full px-4 h-11">
                      <Search size={16} color="#9CA3AF" />
                      <TextInput
                        ref={searchInputRef}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        placeholder="Search by type, location..."
                        placeholderTextColor="#9CA3AF"
                        className="flex-1 ml-2 text-gray-900 text-sm font-sans"
                        returnKeyType="search"
                        style={{
                          padding: 0,
                          margin: 0,
                          includeFontPadding: false,
                          textAlignVertical: "center",
                        }}
                      />
                      {searchQuery.length > 0 && (
                        <TouchableOpacity
                          onPress={() => setSearchQuery("")}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <X size={16} color="#9CA3AF" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </Shadow>
                </Animated.View>
              )}

              <Shadow
                distance={10}
                startColor={"rgba(0,0,0,0.03)"}
                offset={[0, 2]}
                style={{ borderRadius: 16 }}
              >
                <TouchableOpacity
                  className={`w-11 h-11 rounded-2xl items-center justify-center ${isSearchOpen ? "bg-primary" : "bg-white"}`}
                  onPress={toggleSearch}
                >
                  {isSearchOpen ? (
                    <X size={18} color="#fff" />
                  ) : (
                    <Search size={18} color="#374151" />
                  )}
                </TouchableOpacity>
              </Shadow>
            </View>
          </View>

          {/* ── Count ── */}
          <View className="px-6 mb-3">
            <Text className="text-accent-gray text-xs font-sans">
              {loading
                ? "Loading..."
                : filteredItems.length === 0
                  ? "No reports found"
                  : `${filteredItems.length} report${filteredItems.length !== 1 ? "s" : ""} found`}
            </Text>
          </View>

          {/* ── Body ── */}
          {loading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color="#27C291" />
            </View>
          ) : filteredItems.length === 0 ? (
            <ScrollView
              contentContainerStyle={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 24,
              }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  colors={["#27C291"]}
                  tintColor="#27C291"
                />
              }
            >
              <View className="w-16 h-16 bg-gray-100 rounded-3xl items-center justify-center mb-4">
                <Document size={32} color="#9CA3AF" />
              </View>
              <Text className="text-gray-900 text-base font-semibold font-sans mb-1">
                No Reports Found
              </Text>
              <Text className="text-accent-gray text-sm font-sans text-center">
                {searchQuery.trim()
                  ? `No results for "${searchQuery}"`
                  : "No resolved incidents for this period"}
              </Text>
              <Text className="text-accent-gray text-xs font-sans text-center mt-2">
                Pull down to refresh
              </Text>
            </ScrollView>
          ) : (
            <FlatList
              data={filteredItems}
              keyExtractor={({ incident }) => incident.id}
              renderItem={({ item: { incident, report } }) => (
                <ReportCard
                  report={{
                    id: incident.id,
                    type: `${incident.type.charAt(0).toUpperCase() + incident.type.slice(1)} Emergency Report`,
                    icon: incident.type,
                    date: new Date(incident.date_time).toLocaleDateString(
                      "en-US",
                      { month: "short", day: "numeric", year: "numeric" },
                    ),
                    time: new Date(incident.date_time).toLocaleTimeString(
                      "en-US",
                      { hour: "numeric", minute: "2-digit" },
                    ),
                    location: incident.location,
                    status: report ? "Submitted" : "Pending",
                    statusColor: report ? "#27C291" : "#FFA726",
                  }}
                  onPress={() => {
                    if (report) {
                      router.push({
                        pathname: "/(responder)/report-details",
                        params: { id: report.id },
                      });
                    } else {
                      router.push({
                        pathname: "/(responder)/generate-report",
                        params: { incident_id: incident.id },
                      });
                    }
                  }}
                />
              )}
              contentContainerStyle={{
                paddingHorizontal: 24,
                paddingBottom: 24,
              }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  colors={["#27C291"]}
                  tintColor="#27C291"
                />
              }
            />
          )}
        </View>
      </SafeAreaView>
    </>
  );
}
