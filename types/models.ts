// types/models.ts

export type IncidentType = "fire" | "flood" | "crime";
export type IncidentStatus =
  | "pending"
  | "responding"
  | "resolved"
  | "false_alarm";

export interface Incident {
  id: string;
  type: IncidentType;
  location: string;
  latitude: number | null;
  longitude: number | null;
  device_id: string | null;
  reporter: string;
  reporter_id: string | null;
  date_time: string;
  status: IncidentStatus;
  dispatched_to: string | null;
  dispatched_at: string | null;
  dispatched_by: string | null;
  is_archived: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  confidence_score: number;
  needs_rescue: boolean;
  rescue?: {
    count: number;
  };
  is_false_alarm: boolean;
  is_wrong_type: boolean;
  flag_reason: string | null;
  flag_type: "false_alarm" | "wrong_type" | null;
}

export interface CreateIncidentData {
  type: IncidentType;
  location: string;
  latitude?: number;
  longitude?: number;
  device_id?: string;
  reporter: string;
  date_time: string;
}

export interface SyncOperation {
  id: string;
  type: "create" | "update" | "delete";
  entity: "incident" | "user" | "timeline";
  data: any;
  timestamp: string;
  synced: boolean;
  retry_count: number;
  error?: string;
}

export interface IncidentReport {
  id: number;
  incident_id: string;
  submitted_by: string;
  description: string;
  severity_level: string;
  casualties: number;
  injuries: number;
  rescued: number;
  evacuated: number;
  property_damage: string;
  estimated_cost: number;
  response_time_minutes: number;
  response_time_seconds: number;
  resolution_time_minutes: number;
  resolution_time_seconds: number;
  response_team: string[];
  actions_taken: string[];
  resolution_status: string;
  summary: string;
  follow_up_required: boolean;
  follow_up_notes: string | null;
  recommendations: string | null;
  status: string;
  created_at: string;
  incident_type?: string;
  location?: string;
  date_time?: string;
}