import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  Switch,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuthStore } from "../../../store/authStore";
import { useSyncStore } from "../../../store/syncStore";
import { LogOut, ChevronRight } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";

import ProfileCircle from "@/components/icons/ProfileCircle";
import Profile from "@/components/icons/Profile";
import Lock from "@/components/icons/Lock";
import Document from "@/components/icons/Document";
import Bell from "@/components/icons/Bell";
import Info from "@/components/icons/Info";
import ClipboardText from "@/components/icons/ClipboardText";
import TickCircle from "@/components/icons/TickCircle";

import { useNotificationStore } from "@/store/notificationStore";
import * as Notifications from "expo-notifications";
import { useToast } from "@/context/ToastContext";
import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { Modal } from "react-native";
import { incidentsApi } from "@/api/incidents";

// ── Role display name map ──────────────────────────────────────────────────
const ROLE_LABELS: Record<string, string> = {
  bpso: "BPSO",
  bdrrm: "BDRRM",
  bfp: "BFP",
  resident: "Resident",
};

function getRoleLabel(role?: string): string {
  if (!role) return "Responder";
  return ROLE_LABELS[role.toLowerCase()] ?? role.toUpperCase();
}

export default function ResponderProfile() {
  const { user, logout } = useAuthStore();
  const router = useRouter();
  const { enabled: notificationsEnabled, setEnabled } = useNotificationStore();
  const { showToast } = useToast();

  const [stats, setStats] = useState({
    total: 0,
    resolved: 0,
    resolution_rate: 0,
  });
  const [statsLoading, setStatsLoading] = useState(true);

  const [showImageModal, setShowImageModal] = useState(false);

  useEffect(() => {
    const checkPermission = async () => {
      const settings = await Notifications.getPermissionsAsync();
      const granted = settings.status === "granted";
      setEnabled(granted); // sync switch with real system permission
    };

    checkPermission();
  }, []);

  useEffect(() => {
    incidentsApi
      .getResponderStats()
      .then(setStats)
      .catch(() => {}) // silently fail
      .finally(() => setStatsLoading(false));
  }, []);

  const roleLabel = getRoleLabel(user?.role);

  const handleLogout = () => {
    Alert.alert("Logout", "Are you sure you want to logout?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Logout",
        style: "destructive",
        onPress: async () => {
          await logout();
          router.replace("/(auth)/welcome");
        },
      },
    ]);
  };

  const handleNotificationToggle = async (val: boolean) => {
    if (!val) {
      // Block turning off — redirect to settings
      showToast("To disable notifications, go to your device's app settings.");
      //Linking.openSettings(); // optionally open settings directly
      return; // 👈 don't call setEnabled(false), keeps switch ON
    }

    // Turning ON
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") {
      showToast("Please enable notifications in your device settings.");
      return;
    }
    setEnabled(true);
  };

  return (
    <SafeAreaView className="flex-1 bg-[#F4F4F4] pb-[70px]">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        {/* Header Card */}
        <LinearGradient
          colors={["#27C291", "#019B6A"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={{
            borderBottomLeftRadius: 35,
            borderBottomRightRadius: 35,
            height: 255,
          }}
          className="px-7 py-7 relative mb-6"
        >
          <View className="items-center">
            <TouchableOpacity
              onPress={() =>
                user?.profile_picture_url && setShowImageModal(true)
              }
              activeOpacity={user?.profile_picture_url ? 0.8 : 1}
              className="w-[100px] h-[100px] bg-transparent rounded-full items-center justify-center mb-2 border-4 border-white/80"
            >
              {user?.profile_picture_url ? (
                <Image
                  source={{ uri: user.profile_picture_url }}
                  style={{ width: 92, height: 92, borderRadius: 999 }}
                />
              ) : (
                <ProfileCircle size={100} color="#FFFFFF" />
              )}
            </TouchableOpacity>

            <View className="flex-row gap-2 items-center justify-center">
              <Text className="text-white text-xl font-sans font-semibold mb-1">
                {user?.name || "Responder"}
              </Text>
              {/* ── Dynamic role badge ── */}
              <View className="bg-white px-3 py-1 rounded-full mb-2">
                <Text className="text-primary text-xs font-sans font-medium">
                  {roleLabel}
                </Text>
              </View>
            </View>

            <Text className="text-white text-sm font-sans">
              Responder ID: {user?.user_id || "RSP-2025-001"}
            </Text>
          </View>
        </LinearGradient>

        {/* Statistics Cards */}
        <View className="px-6 mb-6">
          <View className="flex-row gap-5">
            <View className="flex-1 bg-[#6AAAFF] rounded-3xl p-[20px] justify-center relative overflow-hidden">
              <View className="absolute -top-[20px] -right-8 w-20 h-20 rounded-full bg-white/20" />
              <ClipboardText size={25} color="#FFFFFF" />
              <Text className="text-white text-xl font-semibold font-sans mt-2">
                {statsLoading ? "–" : stats.total}
              </Text>
              <Text className="text-white text-sm font-sans mt-1">
                Total Responses
              </Text>
            </View>

            <View className="flex-1 bg-[#27C291] rounded-3xl p-[20px] justify-center relative overflow-hidden">
              <View className="absolute -top-[20px] -right-8 w-20 h-20 rounded-full bg-white/20" />
              <TickCircle size={25} color="#FFFFFF" />
              <Text className="text-white text-xl font-semibold font-sans mt-2">
                {statsLoading ? "–" : `${stats.resolution_rate}%`}
              </Text>
              <Text className="text-white text-sm font-sans mt-1">
                Success Rate
              </Text>
            </View>
          </View>
        </View>

        {/* General Section */}
        <View className="px-6 mb-6">
          <Text className="text-gray-600 text-xs font-sans font-semibold tracking-wider mb-3">
            General
          </Text>

          <View className="bg-white p-2 rounded-3xl">
            <TouchableOpacity
              className="flex-row items-center rounded-2xl p-3"
              onPress={() => router.push("/(responder)/personal-information")}
            >
              <View className="w-12 h-12 bg-[#6AAAFF] rounded-xl items-center justify-center mr-3">
                <Profile size={24} color="#FFFFFF" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Personal Information
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => router.push("/(responder)/change-password")}
            >
              <View className="w-12 h-12 bg-[#FFCC55] rounded-xl items-center justify-center mr-3">
                <Lock size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Change Password
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => {}}
            >
              <View className="w-12 h-12 bg-[#01AF78] rounded-xl items-center justify-center mr-3">
                <Document size={20} color="#ffffff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Privacy Policy
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => {}}
            >
              <View className="w-12 h-12 bg-[#FF8C50] rounded-xl items-center justify-center mr-3">
                <Document size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Terms of Use
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            <View className="flex-row items-center bg-white rounded-2xl p-3">
              <View className="w-12 h-12 bg-[#8979FF] rounded-xl items-center justify-center mr-3">
                <Bell size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Notifications
              </Text>
              <Switch
                value={notificationsEnabled}
                onValueChange={handleNotificationToggle}
                trackColor={{ false: "#D1D5DB", true: "#86EFAC" }}
                thumbColor="#27C291"
                ios_backgroundColor="#D1D5DB"
              />
            </View>
          </View>
        </View>

        {/* About Section */}
        <View className="px-6 mb-8">
          <Text className="text-gray-500 text-xs font-semibold font-sans tracking-wider mb-3">
            About
          </Text>
          <View className="flex-row items-center bg-white rounded-2xl p-4">
            <View className="w-12 h-12 bg-[#C5C5C5] rounded-xl items-center justify-center mr-3">
              <Info size={20} color="#ffffff" />
            </View>
            <Text className="flex-1 text-gray-900 text-base font-medium">
              App Version
            </Text>
            <Text className="text-gray-500 text-sm font-medium">{Constants.expoConfig?.version ?? "1.0.0"}</Text>
          </View>
        </View>

        {/* Logout Button */}
        <View className="px-6 pb-8">
          <TouchableOpacity
            className="bg-[#FF6B6B] rounded-3xl py-5 flex-row items-center justify-center shadow-lg"
            onPress={handleLogout}
          >
            <LogOut size={20} color="white" strokeWidth={2.5} />
            <Text className="text-white font-semibold text-base ml-2">
              Logout
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal
        visible={showImageModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowImageModal(false)}
      >
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.85)",
            alignItems: "center",
            justifyContent: "center",
          }}
          activeOpacity={1}
          onPress={() => setShowImageModal(false)}
        >
          <Image
            source={{ uri: user?.profile_picture_url ?? "" }}
            style={{
              width: 300,
              height: 300,
              borderRadius: 999,
              borderWidth: 3,
              borderColor: "white",
            }}
            resizeMode="cover"
          />
          <Text
            style={{
              color: "white",
              marginTop: 16,
              fontSize: 13,
              opacity: 0.6,
            }}
          >
            Tap anywhere to close
          </Text>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}