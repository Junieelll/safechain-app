// utils/syncManager.ts
import NetInfo from "@react-native-community/netinfo";
import { storage } from "./storage";
import { incidentsApi } from "../api/incidents";
import { SyncOperation } from "../types/models";
import { SYNC_CONFIG } from "../constants/config";
import { logTimeline } from "../api/timeline";

class SyncManager {
  private isSyncing = false;
  private hasOfflineOps = false; // ← track if ops were queued offline
  private onStateChange?: () => void;

  setOnStateChange(cb: () => void) {
    this.onStateChange = cb;
  }

  async initialize() {
    // Check on startup if there are already pending ops from a previous offline session
    const queue = await storage.getSyncQueue();
    this.hasOfflineOps = queue.filter((op) => !op.synced).length > 0;

    NetInfo.addEventListener((state) => {
      if (state.isConnected && !this.isSyncing) {
        this.syncPendingOperations();
      }
    });
  }

  async addOperation(
    operation: Omit<SyncOperation, "id" | "retry_count" | "synced">,
  ) {
    const syncOp: SyncOperation = {
      ...operation,
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      retry_count: 0,
      synced: false,
    };

    await storage.addToSyncQueue(syncOp);

    const netInfo = await NetInfo.fetch();
    if (netInfo.isConnected) {
      // Online — sync immediately, don't show banner
      await this.syncPendingOperations();
    } else {
      // Offline — mark that we have offline ops so banner shows when reconnected
      this.hasOfflineOps = true;
      this.onStateChange?.();
    }
  }

  async syncPendingOperations() {
    if (this.isSyncing) return;

    const queue = await storage.getSyncQueue();
    const pendingOps = queue.filter((op) => !op.synced);

    if (pendingOps.length === 0) {
      this.hasOfflineOps = false;
      return;
    }

    this.isSyncing = true;
    // Only notify store if these are actual offline ops
    if (this.hasOfflineOps) this.onStateChange?.();

    try {
      for (const operation of pendingOps) {
        try {
          await this.syncOperation(operation);
          await storage.removeFromSyncQueue(operation.id);
          if (this.hasOfflineOps) this.onStateChange?.();
        } catch (error) {
          operation.retry_count++;
          operation.error =
            error instanceof Error ? error.message : "Sync failed";

          if (operation.retry_count >= SYNC_CONFIG.MAX_RETRY_ATTEMPTS) {
            console.error(
              "Max retry attempts reached for operation:",
              operation.id,
            );
          }

          const updatedQueue = queue.map((op) =>
            op.id === operation.id ? operation : op,
          );
          await storage.setSyncQueue(updatedQueue);
        }
      }

      await storage.setLastSync(new Date().toISOString());
    } finally {
      this.isSyncing = false;
      this.hasOfflineOps = false; // ← reset after sync completes
      this.onStateChange?.();
    }
  }

  getIsSyncing(): boolean {
    return this.isSyncing;
  }

  getHasOfflineOps(): boolean {
    return this.hasOfflineOps;
  }

  private async syncOperation(operation: SyncOperation) {
    switch (operation.entity) {
      case "incident":
        return await this.syncIncident(operation);
      case "timeline":
        return await this.syncTimeline(operation);
      default:
        throw new Error(`Unknown entity type: ${operation.entity}`);
    }
  }

  private async syncIncident(operation: SyncOperation) {
    switch (operation.type) {
      case "create":
        await incidentsApi.createIncident(operation.data);
        break;
      case "update":
        await incidentsApi.updateIncidentStatus(
          operation.data.id,
          operation.data.status,
          operation.data.updated_at,
        );
        break;
      default:
        throw new Error(`Unknown operation type: ${operation.type}`);
    }
  }

  private async syncTimeline(operation: SyncOperation) {
    switch (operation.type) {
      case "create":
        await logTimeline(operation.data); // data already has timestamp inside
        break;
      default:
        throw new Error(`Unknown operation type: ${operation.type}`);
    }
  }

  async getPendingCount(): Promise<number> {
    const queue = await storage.getSyncQueue();
    return queue.filter((op) => !op.synced).length;
  }

  async clearQueue() {
    await storage.clearSyncQueue();
  }
}

export const syncManager = new SyncManager();
