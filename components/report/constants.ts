import {
  Info,
  Eye,
  CheckCircle,
  Users,
  AlertTriangle,
  XCircle,
  AlertCircle,
  ClipboardPenLine,
} from "lucide-react-native";
import { SeverityLevel, PropertyDamage, ResolutionStatus } from "./types";

export const INITIAL_FORM = {
  description: "",
  severity_level: "" as SeverityLevel | "",
  casualties: "0",
  injuries: "0",
  rescued: "0",
  evacuated: "0",
  property_damage: "" as PropertyDamage | "",
  estimated_cost: "0",
  response_time_minutes: "0",
  response_time_seconds: "0",
  resolution_time_minutes: "0",
  resolution_time_seconds: "0",
  team_members: [],
  actions_taken: [],
  resolution_status: "" as ResolutionStatus | "",
  summary: "",
  follow_up: "no" as "yes" | "no",
  follow_up_actions: "",
  recommendations: "",
  certified: false,
  type_specific_data: {} as Record<string, any>,
};

export const SEVERITY_OPTIONS = [
  { value: "minor" as SeverityLevel, label: "Minor", sub: "Minimal impact" },
  {
    value: "moderate" as SeverityLevel,
    label: "Moderate",
    sub: "Some damage/injury",
  },
  {
    value: "severe" as SeverityLevel,
    label: "Severe",
    sub: "Significant damage/injury",
  },
  {
    value: "critical" as SeverityLevel,
    label: "Critical",
    sub: "Life-threatening/Major damage",
  },
];

export const PROPERTY_OPTIONS = [
  {
    value: "none" as PropertyDamage,
    label: "None",
    color: "#27C291",
    selectedBg: "bg-emerald-50",
    selectedBorder: "border-emerald-400",
    Icon: CheckCircle,
    unselectedColor: "#27C291",
  },
  {
    value: "minor" as PropertyDamage,
    label: "Minor",
    color: "#6AAAFF",
    selectedBg: "bg-blue-50",
    selectedBorder: "border-blue-400",
    Icon: AlertCircle,
    unselectedColor: "#6AAAFF",
  },
  {
    value: "moderate" as PropertyDamage,
    label: "Moderate",
    color: "#FFCC55",
    selectedBg: "bg-yellow-50",
    selectedBorder: "border-yellow-400",
    Icon: AlertTriangle,
    unselectedColor: "#FFCC55",
  },
  {
    value: "severe" as PropertyDamage,
    label: "Severe",
    color: "#FF6B6B",
    selectedBg: "bg-red-50",
    selectedBorder: "border-red-400",
    Icon: XCircle,
    unselectedColor: "#FF6B6B",
  },
];

export const RESOLUTION_OPTIONS = [
  {
    value: "successfully_resolved" as ResolutionStatus,
    label: "Successfully Resolved",
  },
  {
    value: "partially_resolved" as ResolutionStatus,
    label: "Partially Resolved",
  },
  {
    value: "requires_followup" as ResolutionStatus,
    label: "Requires Follow-up",
  },
  {
    value: "transferred" as ResolutionStatus,
    label: "Transferred to Another Unit",
  },
  {
    value: "ongoing_investigation" as ResolutionStatus,
    label: "Ongoing Investigation",
  },
];

export const STEP_COLORS = [
  { bg: "bg-blue-50", color: "#3B82F6" },
  { bg: "bg-red-50", color: "#FF6B6B" },
  { bg: "bg-yellow-50", color: "#FFCC55" },
  { bg: "bg-emerald-50", color: "#27C291" },
  { bg: "bg-purple-50", color: "#8979FF" },
];

export const STEP_META = [
  {
    title: "Basic Information",
    sub: "Pre-filled incident details",
    Icon: Info,
  },
  {
    title: "Incident Assessment",
    sub: "Detailed evaluation",
    Icon: ClipboardPenLine,
  },
  { title: "Response Details", sub: "Team and actions", Icon: Users },
  { title: "Resolution & Outcome", sub: "Final results", Icon: CheckCircle },
  { title: "Review & Submit", sub: "Verify all information", Icon: Eye },
];

export const TYPE_SPECIFIC_FIELDS: Record<
  string,
  {
    label: string;
    key: string;
    type: "select" | "text" | "boolean";
    options?: { value: string; label: string }[];
  }[]
> = {
  fire: [
    {
      label: "Cause of Fire",
      key: "fire_cause",
      type: "select",
      options: [
        { value: "electrical", label: "Electrical Fault" },
        { value: "arson", label: "Arson" },
        { value: "accidental", label: "Accidental" },
        { value: "gas_leak", label: "Gas Leak" },
        { value: "open_flame", label: "Open Flame / Candle" },
        { value: "cooking", label: "Cooking / Kitchen Fire" },
        { value: "unknown", label: "Unknown" },
        { value: "other",        label: "Other" },
      ],
    },
    { label: "Fire Origin / Room", key: "fire_origin", type: "text" },
    {
      label: "Number of Structures Affected",
      key: "structures_affected",
      type: "text",
    },
    {
      label: "Fire Spread Rate",
      key: "fire_spread_rate",
      type: "select",
      options: [
        { value: "contained", label: "Contained (did not spread)" },
        { value: "slow", label: "Slow Spread" },
        { value: "moderate", label: "Moderate Spread" },
        { value: "rapid", label: "Rapid Spread" },
      ],
    },
    {
      label: "Structure Type",
      key: "structure_type",
      type: "select",
      options: [
        { value: "residential", label: "Residential" },
        { value: "commercial", label: "Commercial" },
        { value: "industrial", label: "Industrial" },
        { value: "vehicle", label: "Vehicle" },
        { value: "grassland", label: "Grassland / Open Area" },
        { value: "other", label: "Other" },
      ],
    },
    { label: "Hazmat Involved", key: "hazmat_involved", type: "boolean" },
    { label: "Power Disconnected", key: "power_disconnected", type: "boolean" },
    {
      label: "Fire Out / Under Control Time",
      key: "fire_under_control_time",
      type: "text",
    },
    {
      label: "BFP Fire Alarm Level",
      key: "bfp_alarm_level",
      type: "select",
      options: [
        { value: "1st_alarm", label: "1st Alarm" },
        { value: "2nd_alarm", label: "2nd Alarm" },
        { value: "3rd_alarm", label: "3rd Alarm" },
        { value: "4th_alarm", label: "4th Alarm" },
        { value: "5th_alarm", label: "5th Alarm" },
        { value: "task_force_alpha", label: "Task Force Alpha" },
        { value: "task_force_bravo", label: "Task Force Bravo" },
        { value: "task_force_charlie", label: "Task Force Charlie" },
        { value: "task_force_delta", label: "Task Force Delta" },
        { value: "task_force_echo", label: "Task Force Echo" },
        { value: "task_force_hotel", label: "Task Force Hotel" },
        { value: "task_force_india", label: "Task Force India" },
        { value: "general_alarm", label: "General Alarm" },
      ],
    },
  ],

  flood: [
    {
      label: "Flood Source",
      key: "flood_source",
      type: "select",
      options: [
        { value: "rainfall", label: "Heavy Rainfall" },
        { value: "overflow", label: "River/Dam Overflow" },
        { value: "storm_surge", label: "Storm Surge" },
        { value: "pipe_burst", label: "Pipe Burst / Infrastructure" },
        { value: "unknown", label: "Unknown" },
      ],
    },
    { label: "Water Depth (meters)", key: "water_depth_meters", type: "text" },
    { label: "Affected Area (sqm)", key: "affected_area_sqm", type: "text" },
    {
      label: "Number of Households Affected",
      key: "households_affected",
      type: "text",
    },
    {
      label: "Flood Level Trend",
      key: "flood_trend",
      type: "select",
      options: [
        { value: "rising", label: "Rising" },
        { value: "stable", label: "Stable" },
        { value: "receding", label: "Receding" },
      ],
    },
    {
      label: "Road Accessibility",
      key: "road_accessibility",
      type: "select",
      options: [
        { value: "passable", label: "Passable" },
        { value: "passable_4x4", label: "Passable for 4x4 Only" },
        { value: "impassable", label: "Impassable" },
      ],
    },
    {
      label: "Evacuation Conducted",
      key: "evacuation_conducted",
      type: "boolean",
    },
  ],
  crime: [
    {
      label: "Crime Category",
      key: "crime_category",
      type: "select",
      options: [
        { value: "theft", label: "Theft / Robbery" },
        { value: "assault", label: "Assault" },
        { value: "vandalism", label: "Vandalism" },
        { value: "homicide", label: "Homicide" },
        { value: "other", label: "Other" },
      ],
    },
    { label: "Suspect Description", key: "suspect_description", type: "text" },
    { label: "Number of Suspects", key: "suspect_count", type: "text" }, // numeric
    {
      label: "Suspect Status",
      key: "suspect_status",
      type: "select",
      options: [
        { value: "at_large", label: "At Large" },
        { value: "apprehended", label: "Apprehended" },
        { value: "unknown", label: "Unknown" },
      ],
    },
    {
      label: "Modus Operandi",
      key: "modus_operandi",
      type: "select",
      options: [
        { value: "break_in", label: "Break-in / Forced Entry" },
        { value: "pickpocketing", label: "Pickpocketing" },
        { value: "hold_up", label: "Hold-up / Armed Robbery" },
        { value: "scam", label: "Scam / Estafa" },
        { value: "physical", label: "Physical Altercation" },
        { value: "other", label: "Other" },
      ],
    },
    { label: "Victim Count", key: "victim_count", type: "text" }, // numeric
    {
      label: "Referred to Authorities",
      key: "referred_to_authorities",
      type: "select",
      options: [
        { value: "pnp", label: "PNP (Police)" },
        { value: "nbi", label: "NBI" },
        { value: "barangay", label: "Barangay Officials" },
        { value: "none", label: "None" },
      ],
    },
  ],
};
