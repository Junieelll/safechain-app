// app/(responder)/_layout.tsx
import { Stack, useRouter } from "expo-router";
import { View } from "react-native";
import { useNotifications } from "@/hooks/useNotifications";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import NotificationPanel from "@/components/responder/NotificationPanel";
import { NotificationPanelContext } from "@/context/NotificationPanelContext";
import { LocationProvider } from "@/context/LocationContext"; 

export default function ResponderLayout() {
  const router = useRouter();

  usePushNotifications();

  const {
    notifications,
    panelVisible,
    unreadCount,
    openPanel,
    closePanel,
    markAllRead,
    markRead,
    clearAll,
  } = useNotifications();

  return (
    <LocationProvider> {/* ← wrap here */}
      <NotificationPanelContext.Provider value={{ openPanel, unreadCount }}>
        <View style={{ flex: 1 }}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="personal-information" />
            <Stack.Screen name="change-password" />
            <Stack.Screen name="incident-details" />
          </Stack>

          <NotificationPanel
            visible={panelVisible}
            notifications={notifications}
            onClose={closePanel}
            onMarkAllRead={markAllRead}
            onClearAll={clearAll}
            onNotificationPress={(n) => {
              markRead(n.id);
              closePanel();
              if (n.incidentId) {
                router.push({
                  pathname: "/(responder)/incident-details" as any,
                  params: { id: n.incidentId },
                });
              }
            }}
          />
        </View>
      </NotificationPanelContext.Provider>
    </LocationProvider>
  );
}