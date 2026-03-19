// app/_layout.tsx
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from "@expo-google-fonts/poppins";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, View, Platform } from "react-native";
import { useAuthStore } from "../store/authStore";
import { useSyncStore } from "../store/syncStore";
import { ToastProvider } from "@/context/ToastContext";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import * as Notifications from "expo-notifications";
import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";
import messaging from "@react-native-firebase/messaging";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { suspensionEventEmitter, ForcedLogoutPayload } from "@/utils/suspensionEvents";
import NetworkBanner from "@/components/common/NetworkBanner";
import LocationTrackingGuard from "@/components/common/LocationTrackingGuard";
import "@/tasks/locationTask";

// ── Background task name ───────────────────────────────────────────────────
export const DUTY_CHECK_TASK = "duty-check-task";

// ── Must be defined at module level outside any component ──────────────────
if (Platform.OS !== "web") {
  TaskManager.defineTask(DUTY_CHECK_TASK, async () => {
    try {
      const raw = await AsyncStorage.getItem("duty-storage");
      if (!raw) return BackgroundFetch.BackgroundFetchResult.NoData;

      const parsed = JSON.parse(raw);
      const { isOnDuty, schedule } = parsed?.state ?? {};

      if (!schedule || !isOnDuty) {
        return BackgroundFetch.BackgroundFetchResult.NoData;
      }

      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const today = now.toISOString().split("T")[0];

      const expiredDate = schedule.until && today > schedule.until;
      const pastEndTime = schedule.endTime && currentTime >= schedule.endTime;

      if (expiredDate || pastEndTime) {
        // Update duty store directly in AsyncStorage
        parsed.state.isOnDuty = false;
        parsed.state.schedule = null;
        await AsyncStorage.setItem("duty-storage", JSON.stringify(parsed));

        // Notify backend
        const authRaw = await AsyncStorage.getItem("auth-storage");
        if (authRaw) {
          const authParsed = JSON.parse(authRaw);
          const token = authParsed?.state?.token;
          if (token) {
            await fetch("https://safechain.site/api/mobilee/duty-status.php", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ on_duty: 0 }),
            }).catch(() => {});
          }
        }

        return BackgroundFetch.BackgroundFetchResult.NewData;
      }

      return BackgroundFetch.BackgroundFetchResult.NoData;
    } catch (e) {
      return BackgroundFetch.BackgroundFetchResult.Failed;
    }
  });
}

// ── Helpers to register/unregister (exported for use in ResponderHome) ─────
export const registerDutyBackgroundCheck = async () => {
  if (Platform.OS === "web") return;
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(DUTY_CHECK_TASK);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(DUTY_CHECK_TASK, {
        minimumInterval: 15 * 60, // 15 minutes
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
  } catch (e) {
    console.log("Background task register failed:", e);
  }
};

export const unregisterDutyBackgroundCheck = async () => {
  if (Platform.OS === "web") return;
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(DUTY_CHECK_TASK);
    if (isRegistered) {
      await BackgroundFetch.unregisterTaskAsync(DUTY_CHECK_TASK);
    }
  } catch (e) {
    console.log("Background task unregister failed:", e);
  }
};

// ── Notification + FCM setup ───────────────────────────────────────────────
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  messaging().setBackgroundMessageHandler(async (msg) => {
    const newNotif = {
      id: Math.random().toString(36).slice(2),
      type: "new_incident",
      title: msg.notification?.title ?? "New Incident Reported",
      body: msg.notification?.body ?? "",
      time: new Date().toISOString(),
      read: false,
      incidentId: msg.data?.incidentId as string,
    };

    const raw = await AsyncStorage.getItem("notifications-storage");
    const parsed = raw ? JSON.parse(raw) : { state: { notifications: [] } };
    parsed.state.notifications = [newNotif, ...parsed.state.notifications];
    await AsyncStorage.setItem("notifications-storage", JSON.stringify(parsed));
  });
}

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { isAuthenticated, user, loadStoredAuth, isLoading, logout } = useAuthStore();
  const { initialize } = useSyncStore();
  const segments = useSegments();
  const router = useRouter();
  const [isReady, setIsReady] = useState(false);
  const [hasNavigated, setHasNavigated] = useState(false);
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  // ── Force logout listener ──────────────────────────────────────────────
  useEffect(() => {
    const handler = async (payload: ForcedLogoutPayload) => {
      await logout();

      if (payload.code === "ACCOUNT_SUSPENDED") {
        const until = payload.suspended_until
          ? `until ${new Date(payload.suspended_until).toLocaleDateString()}`
          : "indefinitely";

        Alert.alert(
          "Account Suspended",
          `Your account has been suspended ${until}.\n\nReason: ${payload.reason ?? "No reason provided"}`,
          [{ text: "OK" }]
        );
      } else {
        Alert.alert(
          "Session Ended",
          payload.message,
          [{ text: "OK" }]
        );
      }
    };

    suspensionEventEmitter.on("forcedLogout", handler);
    return () => suspensionEventEmitter.off("forcedLogout", handler);
  }, [logout]);

  useEffect(() => {
    const initializeApp = async () => {
      try {
        await loadStoredAuth();
        await initialize();
      } finally {
        setIsReady(true);
      }
    };
    initializeApp();
  }, []);

  useEffect(() => {
    if (fontsLoaded && isReady && !isLoading) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, isReady, isLoading]);

  useEffect(() => {
    if (!isReady || isLoading || !fontsLoaded) return;
    const inAuthGroup = segments[0] === "(auth)";

    if (hasNavigated) return;

    if (!isAuthenticated) {
      if (!inAuthGroup) {
        router.replace("/(auth)/welcome");
        setHasNavigated(true);
      }
    } else {
      if (user?.role === "resident") {
        router.replace("/(resident)/(tabs)/devices");
      } else if (
        ["bpso", "bdrrm", "bfp", "admin"].includes(user?.role || "")
      ) {
        router.replace("/(responder)/(tabs)/home");
      }
      setHasNavigated(true);
    }
  }, [isReady, isAuthenticated, isLoading, fontsLoaded, user, hasNavigated]);

  useEffect(() => {
    setHasNavigated(false);
  }, [isAuthenticated]);

  if (!fontsLoaded || !isReady) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <ToastProvider>
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              backgroundColor: "#27C291",
            }}
          >
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        </ToastProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NetworkBanner />
      <LocationTrackingGuard />
      <BottomSheetModalProvider>
        <ToastProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)"      options={{ headerShown: false }} />
            <Stack.Screen name="(responder)" options={{ headerShown: false }} />
            <Stack.Screen name="(resident)"  options={{ headerShown: false }} />
          </Stack>
        </ToastProvider>
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  );
}