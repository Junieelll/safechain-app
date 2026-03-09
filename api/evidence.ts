import { apiClient } from "./client";
import { ApiResponse } from "@/types/api";

export interface Evidence {
  id: number;
  incident_id: string;
  file_name: string;
  file_type: string;
  file_path: string;
  file_url: string;
  uploaded_by: string;
  uploaded_at: string;
}

export async function fetchEvidence(incident_id: string): Promise<Evidence[]> {
  const res = await apiClient.get<ApiResponse<Evidence[]>>(
    "/incidents/evidence.php",
    { params: { incident_id } },
  );
  return res.data.success ? (res.data.data ?? []) : [];
}

export async function deleteEvidence(
  incident_id: string,
  id: number,
): Promise<void> {
  const res = await apiClient.delete<ApiResponse>(
    `/incidents/evidence.php?incident_id=${incident_id}&id=${id}`,
  );
  if (!res.data.success) throw new Error(res.data.message);
}

export async function uploadEvidence(
  incident_id: string,
  file: { uri: string; name: string; type: string },
  onProgress?: (percent: number) => void,
): Promise<Evidence> {
  const form = new FormData();
  form.append("file", {
    uri: file.uri,
    name: file.name,
    type: file.type,
  } as any);

  const res = await apiClient.post<ApiResponse<Evidence>>(
    `/incidents/evidence.php?incident_id=${incident_id}`,
    form,
    {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 30000,
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.min(
            // 👈 cap at 100
            100,
            Math.round((progressEvent.loaded / progressEvent.total) * 100),
          );
          onProgress(percent);
        }
      },
    },
  );

  if (!res.data.data) throw new Error(res.data.message);
  return res.data.data;
}
