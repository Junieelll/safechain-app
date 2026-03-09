import * as Notifications from "expo-notifications";
import { useNotificationStore } from "@/store/notificationStore";

export async function requestNotificationPermission(): Promise<boolean> {
  const { status: existingStatus } = await Notifications.getPermissionsAsync();

  // Already granted — no need to ask again
  if (existingStatus === "granted") {
    useNotificationStore.getState().setEnabled(true);
    return true;
  }

  // Ask the user
  const { status } = await Notifications.requestPermissionsAsync();
  const granted = status === "granted";
  useNotificationStore.getState().setEnabled(granted);
  return granted;
}