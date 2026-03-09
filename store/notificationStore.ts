import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppNotification } from "@/components/responder/NotificationPanel";

interface NotificationStore {
  notifications: AppNotification[];
  enabled: boolean; // add this
  addNotifications: (notifs: AppNotification[]) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clearAll: () => void;
  setEnabled: (val: boolean) => void; // add this
}

export const useNotificationStore = create<NotificationStore>()(
  persist(
    (set) => ({
      notifications: [],
      enabled: true, // add this

      addNotifications: (notifs) =>
        set((state) => ({
          notifications: [...notifs, ...state.notifications],
        })),

      markRead: (id) =>
        set((state) => ({
          notifications: state.notifications.map((n) =>
            n.id === id ? { ...n, read: true } : n
          ),
        })),

      markAllRead: () =>
        set((state) => ({
          notifications: state.notifications.map((n) => ({ ...n, read: true })),
        })),

      clearAll: () => set({ notifications: [] }),

      setEnabled: (val) => set({ enabled: val }), // add this
    }),
    {
      name: "notifications-storage",
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);