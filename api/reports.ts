// api/reports.ts

import apiClient from "./client";
import { ApiResponse } from "../types/api";
import { IncidentReport } from "../types/models";

export const reportsApi = {
  getReports: async (): Promise<ApiResponse<IncidentReport[]>> => {
    const response = await apiClient.get<ApiResponse<IncidentReport[]>>(
      "/incidents/reports.php",
    );
    return response.data;
  },

  getReport: async (
    incident_id: string,
  ): Promise<ApiResponse<IncidentReport>> => {
    const response = await apiClient.get<ApiResponse<IncidentReport>>(
      "/incidents/reports.php",
      { params: { incident_id } },
    );
    return response.data;
  },

  getReportById: async (id: number): Promise<ApiResponse<IncidentReport>> => {
    const response = await apiClient.get<ApiResponse<IncidentReport>>(
      "/incidents/reports.php",
      { params: { id } },
    );
    return response.data;
  },

  submitReport: async (
    data: Record<string, any>,
  ): Promise<ApiResponse<IncidentReport>> => {
    const response = await apiClient.post<ApiResponse<IncidentReport>>(
      "/incidents/reports.php",
      data,
    );
    return response.data;
  },

  getReportByIncidentId: async (incident_id: string) => {
    const res = await apiClient.get<ApiResponse<IncidentReport>>(
      "/incidents/reports.php",
      { params: { incident_id } },
    );
    return res.data;
  },
};
