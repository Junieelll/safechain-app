import { create } from "zustand";
import NetInfo from "@react-native-community/netinfo";
import { syncManager } from "../utils/syncManager";

interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSync: string | null;

  // Actions
  initialize: () => void;
  syncNow: () => Promise<void>;
  updatePendingCount: () => Promise<void>;
}

export const useSyncStore = create<SyncState>((set, get) => ({
  isOnline: true,
  isSyncing: false,
  pendingCount: 0,
  lastSync: null,

  initialize: () => {
    // Initialize sync manager
    syncManager.initialize();

    // ── Tell syncManager to notify this store on every state change ──
    syncManager.setOnStateChange(async () => {
      const count = await syncManager.getPendingCount();
      const syncing = syncManager.getIsSyncing(); // ← add getter below
      const hasOfflineOps = syncManager.getHasOfflineOps();
       set({ pendingCount: count, isSyncing: syncing && hasOfflineOps });
    });

    // Listen to network changes
    NetInfo.addEventListener((state) => {
      set({ isOnline: state.isConnected || false });
    });

    // Update pending count on init
    get().updatePendingCount();
  },

  syncNow: async () => {
    const { isOnline } = get();
    if (!isOnline) {
      throw new Error("No internet connection");
    }

    set({ isSyncing: true });
    try {
      await syncManager.syncPendingOperations();
      await get().updatePendingCount();
    } finally {
      set({ isSyncing: false });
    }
  },

  updatePendingCount: async () => {
    const count = await syncManager.getPendingCount();
    set({ pendingCount: count });
  },
}));
