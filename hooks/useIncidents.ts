// hooks/useIncidents.ts

import { useState, useEffect, useRef, useCallback } from "react";
import { AppState, AppStateStatus } from "react-native";
import { incidentsApi, GetIncidentsParams } from "../api/incidents";
import { Incident, IncidentStatus } from "../types/models";

const POLL_INTERVAL_MS = 3_000;
const PAGE_SIZE = 10;

interface UseIncidentsState {
  incidents: Incident[];
  counts: {
    total: number;
    pending: number;
    responding: number;
    resolved: number;
    false_alarm: number;
  };
  pagination: {
    current_page: number;
    total_pages: number;
    per_page: number;
    total: number;
  } | null;
  loading: boolean;
  refreshing: boolean;
  polling: boolean;
  loadingMore: boolean;
  error: string | null;
}

interface UseIncidentsActions {
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  respondToIncident: (id: string) => Promise<void>;
  resolveIncident: (id: string) => Promise<void>;
  updateStatus: (id: string, status: IncidentStatus) => Promise<void>;
  setFilter: (params: GetIncidentsParams) => void;
}

export function useIncidents(
  initialParams: GetIncidentsParams = {},
): UseIncidentsState & UseIncidentsActions {
  const [state, setState] = useState<UseIncidentsState>({
    incidents: [],
    counts: {
      total: 0,
      pending: 0,
      responding: 0,
      resolved: 0,
      false_alarm: 0,
    },
    pagination: null,
    loading: true,
    refreshing: false,
    polling: false,
    loadingMore: false,
    error: null,
  });

  const [filterParams, setFilterParams] =
    useState<GetIncidentsParams>(initialParams);
  const [page, setPage] = useState(1);

  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMounted = useRef(true);
  const appState = useRef<AppStateStatus>(AppState.currentState);

  // ── Fetch real counts from DB ─────────────────────────────────────────────
  const fetchCounts = useCallback(async () => {
    try {
      const counts = await incidentsApi.getCounts();
      setState((prev) => ({ ...prev, counts }));
    } catch {
      // silently fail — counts are non-critical
    }
  }, []);

  // ── Fetch page 1 (initial / refresh / silent poll) ────────────────────────
  const fetchIncidents = useCallback(
    async (options: { silent?: boolean; isRefresh?: boolean } = {}) => {
      if (!isMounted.current) return;

      setState((prev) => ({
        ...prev,
        loading:
          !options.silent && !options.isRefresh && prev.incidents.length === 0,
        refreshing: options.isRefresh ?? false,
        polling: options.silent ?? false,
        // Don't clear error on silent poll — avoids flicker and keeps
        // the "No connection" banner visible until we actually succeed
        error: options.silent ? prev.error : null,
      }));

      try {
        const response = await incidentsApi.getIncidents({
          ...filterParams,
          page: 1,
          limit: PAGE_SIZE,
        });

        if (!isMounted.current) return;

        const freshPage1 = response.data ?? [];

        setState((prev) => {
          if (options.silent) {
            // ── Silent poll: merge without resetting list ──────────────────
            const existingMap = new Map(prev.incidents.map((i) => [i.id, i]));
            freshPage1.forEach((i) => existingMap.set(i.id, i));

            const existingIds = new Set(prev.incidents.map((i) => i.id));
            const newOnes = freshPage1.filter((i) => !existingIds.has(i.id));

            const merged = [
              ...newOnes,
              ...prev.incidents.map((i) => existingMap.get(i.id)!),
            ];

            return {
              ...prev,
              incidents: merged,
              pagination: response.pagination,
              polling: false,
              error: null, // ← connection restored, clear any offline banner
            };
          }

          // ── Initial load or manual refresh: full replace ───────────────
          setPage(1);
          return {
            ...prev,
            incidents: freshPage1,
            pagination: response.pagination,
            loading: false,
            refreshing: false,
            polling: false,
            error: null,
          };
        });

        fetchCounts();
      } catch (err: any) {
        if (!isMounted.current) return;
        setState((prev) => ({
          ...prev,
          loading: false,
          refreshing: false,
          polling: false,
          // Silent polls failing (e.g. no connection) should never
          // wipe the incident list — just quietly stop the spinner.
          // Only show an error if we have no data to display.
          error: options.silent && prev.incidents.length > 0
            ? prev.error  // keep whatever error was already shown (or null)
            : err?.message ?? "Failed to fetch incidents",
        }));
      }
    },
    [filterParams, fetchCounts],
  );

  // ── Load next page (infinite scroll) ─────────────────────────────────────
  const loadMore = useCallback(async () => {
    if (!isMounted.current) return;
    if (state.loadingMore) return;

    const totalPages = state.pagination?.total_pages ?? 1;
    const nextPage = page + 1;
    if (nextPage > totalPages) return;

    setState((prev) => ({ ...prev, loadingMore: true }));

    try {
      const response = await incidentsApi.getIncidents({
        ...filterParams,
        page: nextPage,
        limit: PAGE_SIZE,
      });

      if (!isMounted.current) return;

      const newItems = response.data ?? [];
      setPage(nextPage);

      setState((prev) => {
        const existingIds = new Set(prev.incidents.map((i) => i.id));
        const merged = [
          ...prev.incidents,
          ...newItems.filter((i) => !existingIds.has(i.id)),
        ];
        return {
          ...prev,
          incidents: merged,
          pagination: response.pagination,
          loadingMore: false,
        };
      });
    } catch {
      if (!isMounted.current) return;
      setState((prev) => ({ ...prev, loadingMore: false }));
    }
  }, [filterParams, state.loadingMore, state.pagination, page]);

  // ── Polling helpers ───────────────────────────────────────────────────────
  const stopPolling = () => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  };

  const startPolling = useCallback(() => {
    stopPolling();
    pollTimer.current = setInterval(() => {
      fetchIncidents({ silent: true });
    }, POLL_INTERVAL_MS);
  }, [fetchIncidents]);

  // ── Pause polling when app goes to background ─────────────────────────────
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (
        appState.current.match(/inactive|background/) &&
        nextState === "active"
      ) {
        fetchIncidents({ silent: true });
        startPolling();
      } else if (nextState.match(/inactive|background/)) {
        stopPolling();
      }
      appState.current = nextState;
    });

    return () => subscription.remove();
  }, [fetchIncidents, startPolling]);

  // ── Initial fetch + start polling ─────────────────────────────────────────
  useEffect(() => {
    isMounted.current = true;
    fetchIncidents();
    startPolling();

    return () => {
      isMounted.current = false;
      stopPolling();
    };
  }, [fetchIncidents]);

  // ── Manual pull-to-refresh ────────────────────────────────────────────────
  const refresh = useCallback(async () => {
    await fetchIncidents({ isRefresh: true });
  }, [fetchIncidents]);

  // ── Optimistic status update ──────────────────────────────────────────────
  const updateStatus = useCallback(
    async (id: string, status: IncidentStatus) => {
      // 1. Optimistic UI update
      setState((prev) => {
        const updated = prev.incidents.map((i) =>
          i.id === id ? { ...i, status } : i,
        );
        return { ...prev, incidents: updated };
      });

      try {
        // 2. Real API call
        const response = await incidentsApi.updateIncidentStatus(id, status);

        // 3. Replace optimistic record with real server data
        if (response.success && response.data) {
          const serverIncident = response.data;
          setState((prev) => {
            const updated = prev.incidents.map((i) =>
              i.id === id ? serverIncident : i,
            );
            return { ...prev, incidents: updated };
          });
          // 4. Refresh counts from DB after status change
          fetchCounts();
        }
      } catch (err: any) {
        // 5. Rollback — re-fetch page 1 to get correct state
        fetchIncidents({ silent: true });
        throw err;
      }
    },
    [fetchIncidents, fetchCounts],
  );

  const respondToIncident = useCallback(
    (id: string) => updateStatus(id, "responding"),
    [updateStatus],
  );

  const resolveIncident = useCallback(
    (id: string) => updateStatus(id, "resolved"),
    [updateStatus],
  );

  const setFilter = useCallback((params: GetIncidentsParams) => {
    setFilterParams(params);
    // filterParams change triggers fetchIncidents via useEffect dependency
    // so no extra call needed — the useEffect on [fetchIncidents] handles it
  }, []);

  return {
    ...state,
    refresh,
    loadMore,
    respondToIncident,
    resolveIncident,
    updateStatus,
    setFilter,
  };
}