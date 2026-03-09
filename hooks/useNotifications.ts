import { useState, useCallback, } from "react";
import { useNotificationStore } from "@/store/notificationStore";

export function useNotifications() {  // ← no longer needs incidents param
  const { notifications, markRead, markAllRead, clearAll } =
    useNotificationStore();

  const [panelVisible, setPanelVisible] = useState(false);

  const openPanel   = useCallback(() => setPanelVisible(true), []);
  const closePanel  = useCallback(() => setPanelVisible(false), []);
  const unreadCount = notifications.filter((n) => !n.read).length;

  return {
    notifications,
    panelVisible,
    unreadCount,
    openPanel,
    closePanel,
    markAllRead,
    markRead,
    clearAll,
  };
}