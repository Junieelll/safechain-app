// api/timeline.ts
import { apiClient } from "@/api/client";
import { ApiResponse } from "@/types/api";

export interface TimelinePayload {
  incident_id: string;
  title: string;
  description: string;
  actor: string;
  timestamp?: string; // ← add this — Manila time for offline accuracy
}

export interface NotePayload {
  incident_id: string;
  admin_name: string;
  note: string;
}

export interface TimelineEntry {
  id: number;
  incident_id: string;
  incident_type: string;
  title: string;
  description: string;
  actor: string;
  created_at: string;
  status: string;
}

/** POST a new timeline entry → incident_timeline table */
export async function logTimeline(payload: TimelinePayload): Promise<void> {
  try {
    await apiClient.post("/incidents/timeline.php", payload);
  } catch (err) {
    console.warn("[Timeline] Failed to log event:", err);
  }
}

/** POST a note → incident_notes table */
export async function logNote(payload: NotePayload): Promise<void> {
  try {
    await apiClient.post("/incidents/notes.php", payload);
  } catch (err) {
    console.warn("[Timeline] Failed to save note:", err);
  }
}

/** GET recent timeline entries across all incidents */
export async function fetchRecentTimeline(limit = 5): Promise<TimelineEntry[]> {
  try {
    const res = await apiClient.get<ApiResponse<TimelineEntry[]>>(
      "/incidents/timeline.php",
      { params: { recent: 1, limit } }
    );
    return res.data.success ? (res.data.data ?? []) : [];
  } catch (err) {
    console.warn("[Timeline] Failed to fetch recent:", err);
    return [];
  }
}