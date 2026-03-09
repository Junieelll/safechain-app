// hooks/usePushNotifications.ts

import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import messaging from "@react-native-firebase/messaging";

import { apiClient } from "@/api/client";
import { useNotificationStore } from "@/store/notificationStore";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function usePushNotifications() {
  const router = useRouter();

  const registerForPushNotifications = async () => {
    if (!Device.isDevice) return;

    const authStatus = await messaging().requestPermission();
    const enabled =
      authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
      authStatus === messaging.AuthorizationStatus.PROVISIONAL;

    if (!enabled) return;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "SafeChain Alerts",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#27C291",
        bypassDnd: true,
        sound: "alert_v2.mp3",
        lockscreenVisibility:
          Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: true,
      });
    }

    const fcmToken = await messaging().getToken();
    if (!fcmToken) return;

    try {
      await apiClient.post("/device-token.php", {
        token: fcmToken,
      });
    } catch (e: any) {
      console.log("Token save FAILED:", e?.status, e?.message);
    }
  };

  useEffect(() => {
    registerForPushNotifications();

    // ── Token refresh — update DB when FCM issues a new token ─────────────
    const unsubTokenRefresh = messaging().onTokenRefresh(async (newToken) => {
      try {
        await apiClient.post("/device-token.php", { token: newToken });
      } catch (e: any) {
        console.log("Token refresh save FAILED:", e?.message);
      }
    });

    // ── App was CLOSED and user taps notification ──────────────────────────
    messaging()
      .getInitialNotification()
      .then((msg) => {
        if (msg?.data?.incidentId) {
          router.push({
            pathname: "/(responder)/incident-details",
            params: { id: msg.data.incidentId as string },
          });
        }
      });

    // ── App was BACKGROUNDED and user taps notification ────────────────────
    messaging().onNotificationOpenedApp((msg) => {
      if (msg?.data?.incidentId) {
        router.push({
          pathname: "/(responder)/incident-details",
          params: { id: msg.data.incidentId as string },
        });
      }
    });

    // ── App is OPEN — FCM message arrives ─────────────────────────────────
    const unsubForeground = messaging().onMessage(async (msg) => {
      // 1. Show banner (FCM suppresses its own when app is open)
      await Notifications.scheduleNotificationAsync({
        content: {
          title: msg.notification?.title ?? "New Incident Reported",
          body: msg.notification?.body ?? "",
          data: msg.data,
          sound: "alert_v2.mp3",
        },
        trigger: null,
      });

      // 2. Add to in-app notification panel
      const { addNotifications } = useNotificationStore.getState();
      addNotifications([
        {
          id: Math.random().toString(36).slice(2),
          type: "new_incident",
          title: msg.notification?.title ?? "New Incident Reported",
          body: msg.notification?.body ?? "",
          time: new Date().toISOString(),
          read: false,
          incidentId: msg.data?.incidentId as string,
        },
      ]);
    });

    // ── Banner tapped while app is OPEN ───────────────────────────────────
    const unsubResponse = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data as {
          incidentId?: string;
        };
        if (data?.incidentId) {
          router.push({
            pathname: "/(responder)/incident-details",
            params: { id: data.incidentId },
          });
        }
      },
    );

    return () => {
      unsubTokenRefresh();
      unsubForeground();
      unsubResponse.remove();
    };
  }, []);
}
