// store/dutyStore.ts
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

interface DutySchedule {
  startTime: string; // "08:00"
  endTime: string; // "17:00"
  duration: "1day" | "3days" | "1week" | "custom" | "indefinite";
  until: string | null; // ISO date string
}

interface DutyStore {
  isOnDuty: boolean;
  schedule: DutySchedule | null;
  showDutyHint: boolean;
  neverShowDutyHint: boolean;
  setOnDuty: (val: boolean) => void;
  setSchedule: (schedule: DutySchedule | null) => void;
  dismissDutyHint: () => void;
  disableDutyHintForever: () => void;
}

export const useDutyStore = create<DutyStore>()(
  persist(
    (set) => ({
      isOnDuty: false,
      schedule: null,

      // runtime only, resets each launch
      showDutyHint: true,

      // persisted
      neverShowDutyHint: false,

      setOnDuty: (val) => set({ isOnDuty: val }),
      setSchedule: (schedule) => set({ schedule }),

      dismissDutyHint: () => set({ showDutyHint: false }),
      disableDutyHintForever: () =>
        set({
          showDutyHint: false,
          neverShowDutyHint: true,
        }),
    }),
    {
      name: "duty-storage",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        isOnDuty: state.isOnDuty,
        schedule: state.schedule,
        neverShowDutyHint: state.neverShowDutyHint, // persist only this
      }),
    }
  )
);
