import { create } from "zustand";

interface ReportStore {
  refreshKey: number;
  triggerRefresh: () => void;
}

export const useReportStore = create<ReportStore>((set) => ({
  refreshKey: 0,
  triggerRefresh: () => set((s) => ({ refreshKey: s.refreshKey + 1 })),
}));