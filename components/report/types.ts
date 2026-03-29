// components/report/type.ts

export type SeverityLevel = "minor" | "moderate" | "severe" | "critical";
export type PropertyDamage = "none" | "minor" | "moderate" | "severe";
export type ResolutionStatus =
  | "successfully_resolved"
  | "partially_resolved"
  | "requires_followup"
  | "transferred"
  | "ongoing_investigation";
export type FollowUp = "yes" | "no";

export interface IncidentDetail {
  id: string;
  type: string;
  location: string;
  reporter: string;
  reporter_contact: string | null;
  date_time: string;
  dispatched_to: string | null;
  dispatched_at: string | null;
  status: "pending" | "responding" | "resolved"; 
  updated_at: string;
  is_wrong_type: boolean; 
  flag_reason: string | null; 
  is_false_alarm: boolean; 
  flag_type: "false_alarm" | "wrong_type" | null;
}

export interface TeamMember {
  id: string;
  name: string;
  is_lead: boolean;
}

export interface ActionTaken {
  id: string;
  text: string;
}

export interface FireSpecificData {
  fire_cause?: "electrical" | "arson" | "accidental" | "gas_leak" | "unknown";
  fire_origin?: string;
  hazmat_involved?: boolean;
  structures_affected?: string;
}

export interface FloodSpecificData {
  flood_source?:
    | "rainfall"
    | "overflow"
    | "storm_surge"
    | "pipe_burst"
    | "unknown";
  water_depth_meters?: string;
  affected_area_sqm?: string;
}

export interface CrimeSpecificData {
  crime_category?: "theft" | "assault" | "vandalism" | "other";
  suspect_description?: string;
  evidence_collected?: boolean;
}

export type TypeSpecificData =
  | FireSpecificData
  | FloodSpecificData
  | CrimeSpecificData
  | Record<string, any>;

export interface ReportForm {
  description: string;
  severity_level: SeverityLevel | "";
  casualties: string;
  injuries: string;
  rescued: string;
  evacuated: string;
  property_damage: PropertyDamage | "";
  estimated_cost: string;
  response_time_minutes: string;
  response_time_seconds: string;
  resolution_time_minutes: string;
  resolution_time_seconds: string;
  team_members: TeamMember[];
  actions_taken: ActionTaken[];
  resolution_status: ResolutionStatus | "";
  summary: string;
  follow_up: FollowUp;
  follow_up_actions: string;
  recommendations: string;
  certified: boolean;
  type_specific_data: TypeSpecificData;
}
