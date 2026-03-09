// api/incidents.ts

import apiClient from "./client";
import { Incident, CreateIncidentData, IncidentStatus } from "../types/models";
import { ApiResponse, PaginatedResponse } from "../types/api";

export interface GetIncidentsParams {
  status?: IncidentStatus;
  type?: string;
  page?: number;
  limit?: number;
  dispatched_to?: string;
}

export const incidentsApi = {
  // ── GET all incidents (role-filtered by the API) ───────────────────────────
  // PHP ResponseHelper wraps the paginated response like:
  // { success, message, data: { data: Incident[], pagination: {...} } }
  // So we unwrap the inner data/pagination to match PaginatedResponse<Incident>
  getIncidents: async (
    params?: GetIncidentsParams,
  ): Promise<PaginatedResponse<Incident>> => {
    const response = await apiClient.get<
      ApiResponse<{
        data: Incident[];
        pagination: PaginatedResponse<Incident>["pagination"];
      }>
    >("/incidents.php", { params });

    return {
      success: response.data.success,
      data: response.data.data?.data ?? [],
      pagination: response.data.data?.pagination ?? {
        current_page: 1,
        total_pages: 0,
        per_page: 20,
        total: 0,
      },
    };
  },

  // ── GET single incident ────────────────────────────────────────────────────
  getIncident: async (id: string): Promise<ApiResponse<Incident>> => {
    const response = await apiClient.get<ApiResponse<Incident>>(
      "/incidents.php",
      { params: { id } },
    );
    return response.data;
  },

  getCounts: async (): Promise<{
    total: number;
    pending: number;
    responding: number;
    resolved: number;
    false_alarm: number;
  }> => {
    const response = await apiClient.get<
      ApiResponse<{
        total: number;
        pending: number;
        responding: number;
        resolved: number;
        false_alarm: number;
      }>
    >("/incidents/incident_counts.php");

    return (
      response.data.data ?? {
        total: 0,
        pending: 0,
        responding: 0,
        resolved: 0,
        false_alarm: 0,
      }
    );
  },

  getResponderStats: async (): Promise<{
    total: number;
    resolved: number;
    resolution_rate: number;
  }> => {
    const response = await apiClient.get<
      ApiResponse<{
        total: number;
        resolved: number;
        resolution_rate: number;
      }>
    >("/responder-stats.php");

    return response.data.data ?? { total: 0, resolved: 0, resolution_rate: 0 };
  },

  getMyResolvedIncidents: async (): Promise<Incident[]> => {
    // Fetch all resolved incidents dispatched to the current user
    // Use a high limit since this is for reports — not a live feed
    const response = await apiClient.get<
      ApiResponse<{ data: Incident[]; pagination: any }>
    >("/incidents.php", {
      params: { status: "resolved", limit: 500, page: 1 },
    });

    return response.data.data?.data ?? [];
  },

  // ── PUT update status — responder accepts / resolves ──────────────────────
  updateIncidentStatus: async (
    id: string,
    status: IncidentStatus,
    timestamp?: string,
  ): Promise<ApiResponse<Incident>> => {
    const response = await apiClient.put<ApiResponse<Incident>>(
      "/incidents.php",
      { status, ...(timestamp && { updated_at: timestamp }) },
      { params: { id } },
    );
    return response.data;
  },

  // ── POST create incident (resident) ───────────────────────────────────────
  createIncident: async (
    data: CreateIncidentData,
  ): Promise<ApiResponse<Incident>> => {
    const response = await apiClient.post<ApiResponse<Incident>>(
      "/incidents.php",
      data,
    );
    return response.data;
  },
};
