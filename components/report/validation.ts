import { ReportForm } from "./types";

export function validateStep(step: number, form: ReportForm): string | null {
  if (step === 2) {
    if (!form.description.trim()) return "Please enter a description of the incident.";
    if (!form.severity_level)     return "Please select a severity level.";
    if (!form.property_damage)    return "Please select a property damage level.";
  }

  if (step === 4) {
    if (!form.resolution_status) return "Please select a resolution status.";
    if (!form.summary.trim())    return "Please enter a resolution summary.";
    if (form.follow_up === "yes" && !form.follow_up_actions.trim())
      return "Please describe the follow-up actions required.";
  }

  if (step === 5) {
    if (!form.certified) return "Please certify that the information is accurate before submitting.";
  }

  return null;
}