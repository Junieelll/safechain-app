import { createContext, useContext, useState, useCallback } from "react";

interface NotificationPanelContextType {
  openPanel: () => void;
  unreadCount: number;
}

const NotificationPanelContext = createContext<NotificationPanelContextType>({
  openPanel: () => {},
  unreadCount: 0,
});

export const useNotificationPanel = () => useContext(NotificationPanelContext);

export { NotificationPanelContext };