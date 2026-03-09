import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuthStore } from "../../../store/authStore";
import { useSyncStore } from "../../../store/syncStore";
import {
  LogOut,
  ChevronRight,
} from "lucide-react-native";

import ProfileCircle from "@/components/icons/ProfileCircle";
import Profile from "@/components/icons/Profile";
import Phone from "@/components/icons/Phone"
import Lock from "@/components/icons/Lock"
import Document from "@/components/icons/Document"
import Bell from "@/components/icons/Bell"
import Info from "@/components/icons/Info"


export default function ResidentProfile() {
  const { user, logout } = useAuthStore();
  const { pendingCount, syncNow, isOnline, isSyncing } = useSyncStore();
  const router = useRouter();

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

  return (
    <SafeAreaView className="flex-1 bg-[#F4F4F] pb-[70px]">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        {/* Header Card */}
        <View className="bg-[#27C291] rounded-b-[35px] px-6 pt-10 pb-20 mb-6">
          {/* Profile Avatar */}
          <View className="items-center">
            <View className="w-[100px] h-[100px] bg-transparent rounded-full items-center justify-center mb-4 border-4 border-white/80">
              <ProfileCircle size={100} color="#FFFFFF" />
            </View>

            {/* User Info */}
            <Text className="text-white text-xl font-sans font-semibold mb-1">
              {user?.name || "User"}
            </Text>
            <Text className="text-white text-sm font-sans">
              User ID: {user?.user_id || "N/A"}
            </Text>
          </View>
        </View>

        {/* General Section */}
        <View className="px-6 mb-6">
          <Text className="text-gray-600 text-xs font-sans font-semibold tracking-wider mb-3">
            General
          </Text>

          <View className="bg-white p-2 rounded-3xl">
            {/* Personal Information */}
            <TouchableOpacity
              className="flex-row items-center rounded-2xl p-3"
              onPress={() => {
                /* Navigate to personal info */
              }}
            >
              <View className="w-12 h-12 bg-[#6AAAFF] rounded-xl items-center justify-center mr-3">
                <Profile size={24} color="#FFFFFF" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Personal Information
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            {/* Emergency Contacts */}
            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3 "
              onPress={() => {
                /* Navigate to emergency contacts */
              }}
            >
              <View className="w-12 h-12 bg-[#FF6B6B] rounded-xl items-center justify-center mr-3">
                <Phone size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Emergency Contacts
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            {/* Change Password */}
            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => {
                /* Navigate to change password */
              }}
            >
              <View className="w-12 h-12 bg-[#FFCC55] rounded-xl items-center justify-center mr-3">
                <Lock size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Change Password
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            {/* Privacy Policy */}
            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => {
                /* Navigate to privacy policy */
              }}
            >
              <View className="w-12 h-12 bg-[#01AF78] rounded-xl items-center justify-center mr-3">
                <Document size={20} color="#ffffff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Privacy Policy
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            {/* Terms of Use */}
            <TouchableOpacity
              className="flex-row items-center bg-white rounded-2xl p-3"
              onPress={() => {
                /* Navigate to terms */
              }}
            >
              <View className="w-12 h-12 bg-[#FF8C50] rounded-xl items-center justify-center mr-3">
                <Document size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Terms of Use
              </Text>
              <ChevronRight size={20} color="#9CA3AF" strokeWidth={2} />
            </TouchableOpacity>

            {/* Notifications Toggle */}
            <View className="flex-row items-center bg-white rounded-2xl p-3">
              <View className="w-12 h-12 bg-[#8979FF] rounded-xl items-center justify-center mr-3">
                <Bell size={20} color="#fff" />
              </View>
              <Text className="flex-1 text-gray-900 text-base font-medium">
                Notifications
              </Text>
              <Switch
                value={true}
                onValueChange={() => {
                  /* Handle notification toggle */
                }}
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

          {/* App Version */}
          <View className="flex-row items-center bg-white rounded-2xl p-4">
            <View className="w-12 h-12 bg-[#C5C5C5] rounded-xl items-center justify-center mr-3">
              <Info size={20} color="#ffffff" />
            </View>
            <Text className="flex-1 text-gray-900 text-base font-medium">
              App Version
            </Text>
            <Text className="text-gray-500 text-sm font-medium">1.0.0</Text>
          </View>
        </View>

        {/* Logout Button */}
        <View className="px-6 pb-8">
          <TouchableOpacity
            className="bg-[#FF6B6B] rounded-3xl py-5 flex-row items-center justify-center shadow-lg"
            onPress={handleLogout}
          >
            <LogOut size={20} color="white" strokeWidth={2.5} />
            <Text className="text-white font-semibold text-base ml-2">Logout</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
