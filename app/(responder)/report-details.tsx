// app/(responder)/report-details.tsx

import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter, useLocalSearchParams } from "expo-router";
import {
  ChevronLeft,
  Users,
  AlertTriangle,
  Clock,
  CheckCircle,
  FileText,
  Activity,
  Home,
  MessageSquare,
  Lightbulb,
} from "lucide-react-native";

import { reportsApi } from "@/api/reports";
import { IncidentReport } from "@/types/models";
import { useToast } from "@/context/ToastContext";

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatTime(minutes: number, seconds: number): string {
  if (!minutes && !seconds) return "—";
  const parts = [];
  if (minutes) parts.push(`${minutes}m`);
  if (seconds) parts.push(`${seconds}s`);
  return parts.join(" ");
}

function severityColor(level: string): {
  bg: string;
  text: string;
  border: string;
} {
  switch (level) {
    case "critical":
      return { bg: "#FFF0F0", text: "#FF4444", border: "#FFCCCC" };
    case "severe":
      return { bg: "#FFF5F0", text: "#FF6B35", border: "#FFD5C0" };
    case "moderate":
      return { bg: "#FFFBF0", text: "#FFA726", border: "#FFE5A0" };
    default:
      return { bg: "#F0FFF8", text: "#27C291", border: "#B0EDD8" };
  }
}

function resolutionColor(status: string): { bg: string; text: string } {
  switch (status) {
    case "successfully_resolved":
      return { bg: "#F0FFF8", text: "#27C291" };
    case "partially_resolved":
      return { bg: "#FFFBF0", text: "#FFA726" };
    case "requires_followup":
      return { bg: "#FFF5F0", text: "#FF6B35" };
    case "ongoing_investigation":
      return { bg: "#F0F5FF", text: "#6AAAFF" };
    case "transferred":
      return { bg: "#F5F0FF", text: "#A78BFA" };
    default:
      return { bg: "#F5F5F5", text: "#9CA3AF" };
  }
}

// ── Section wrapper ───────────────────────────────────────────────────────────
function Section({
  icon: Icon,
  iconColor,
  title,
  children,
}: {
  icon: any;
  iconColor: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="bg-white rounded-3xl p-5 mb-4">
      <View className="flex-row items-center gap-2.5 mb-4">
        <View
          className="w-8 h-8 rounded-xl items-center justify-center"
          style={{ backgroundColor: `${iconColor}18` }}
        >
          <Icon size={16} color={iconColor} />
        </View>
        <Text className="text-sm font-semibold text-gray-700 font-sans">
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

// ── Stat tile ─────────────────────────────────────────────────────────────────
function StatTile({
  label,
  value,
  bg,
}: {
  label: string;
  value: string | number;
  bg: string;
}) {
  return (
    <View
      className="flex-1 rounded-2xl p-4 items-center"
      style={{ backgroundColor: bg }}
    >
      <Text className="text-xl font-bold text-gray-800 font-sans">{value}</Text>
      <Text className="text-[11px] text-gray-400 font-sans mt-0.5">
        {label}
      </Text>
    </View>
  );
}

// ── Row ───────────────────────────────────────────────────────────────────────
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between items-start py-2.5 border-b border-gray-50">
      <Text className="text-xs text-gray-400 font-sans">{label}</Text>
      <Text className="text-xs font-semibold text-gray-700 font-sans text-right flex-1 ml-4">
        {value}
      </Text>
    </View>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
export default function ReportDetails() {
  const router = useRouter();
  const { id, incident_id } = useLocalSearchParams<{
    id: string;
    incident_id: string;
  }>();
  const { showToast } = useToast();

  const [report, setReport] = useState<IncidentReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const identifier = incident_id || id;
    if (!identifier) return;

    const request = incident_id
      ? reportsApi.getReportByIncidentId(incident_id)
      : reportsApi.getReportById(Number(id));

    request
      .then((res) => {
        if (res.success && res.data) setReport(res.data);
        else showToast({ message: "Failed to load report.", type: "error" });
      })
      .catch(() =>
        showToast({ message: "Failed to load report.", type: "error" }),
      )
      .finally(() => setLoading(false));
  }, [id, incident_id]);

  if (loading) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 items-center justify-center">
        <ActivityIndicator size="large" color="#27C291" />
        <Text className="text-gray-400 mt-3 text-sm font-sans">
          Loading report…
        </Text>
      </SafeAreaView>
    );
  }

  if (!report) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 items-center justify-center px-6">
        <FileText size={48} color="#D1D5DB" />
        <Text className="text-gray-500 mt-4 text-base font-semibold font-sans">
          Report not found
        </Text>
        <TouchableOpacity
          onPress={() => router.back()}
          className="mt-4 px-6 py-3 bg-primary rounded-2xl"
        >
          <Text className="text-white text-sm font-semibold font-sans">
            Go Back
          </Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const severity = severityColor(report.severity_level);
  const resolution = resolutionColor(report.resolution_status);
  const team: string[] =
    typeof report.response_team === "string"
      ? JSON.parse(report.response_team)
      : (report.response_team ?? []);
  const actions: string[] =
    typeof report.actions_taken === "string"
      ? JSON.parse(report.actions_taken)
      : (report.actions_taken ?? []);

  return (
    <SafeAreaView
      className="flex-1 bg-gray-50"
      edges={["top", "left", "right"]}
    >
      <StatusBar style="dark" backgroundColor="#fff" />

      {/* ── Header ── */}
      <View className="flex-row items-center justify-between px-5 py-3.5 bg-white border-b border-gray-100">
        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            className="w-9 h-9 rounded-xl bg-gray-100 items-center justify-center"
            onPress={() => router.back()}
          >
            <ChevronLeft size={20} color="#374151" />
          </TouchableOpacity>
          <View>
            <Text className="text-base font-semibold text-gray-600 font-sans">
              Report Details
            </Text>
            <Text className="text-sm font-sans text-gray-400 -mt-0.5">
              #{report.incident_id}
            </Text>
          </View>
        </View>

        {/* Resolution badge */}
        <View
          className="px-3 py-1.5 rounded-full"
          style={{ backgroundColor: resolution.bg }}
        >
          <Text
            className="text-[11px] font-semibold font-sans"
            style={{ color: resolution.text }}
          >
            {formatLabel(report.resolution_status)}
          </Text>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Overview ── */}
        <Section icon={FileText} iconColor="#6AAAFF" title="Incident Overview">
          <View className="flex-row gap-3 mb-3">
            <StatTile
              label="Casualties"
              value={report.casualties ?? 0}
              bg="#FFF0F0"
            />
            <StatTile
              label="Injuries"
              value={report.injuries ?? 0}
              bg="#FFF8F0"
            />
            <StatTile
              label="Rescued"
              value={report.rescued ?? 0}
              bg="#F0FFF8"
            />
            <StatTile
              label="Evacuated"
              value={report.evacuated ?? 0}
              bg="#F0F5FF"
            />
          </View>

          <InfoRow
            label="Severity Level"
            value={formatLabel(report.severity_level)}
          />
          <InfoRow
            label="Property Damage"
            value={formatLabel(report.property_damage)}
          />
          <InfoRow
            label="Estimated Cost"
            value={
              report.estimated_cost
                ? `₱${Number(report.estimated_cost).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
                : "₱0.00"
            }
          />
        </Section>

        {/* ── Severity badge ── */}
        <View
          className="rounded-2xl px-4 py-3 mb-4 flex-row items-center gap-2 border"
          style={{ backgroundColor: severity.bg, borderColor: severity.border }}
        >
          <AlertTriangle size={16} color={severity.text} />
          <Text
            className="text-sm font-semibold font-sans"
            style={{ color: severity.text }}
          >
            {formatLabel(report.severity_level)} Severity
          </Text>
        </View>

        {/* ── Description ── */}
        <Section icon={MessageSquare} iconColor="#A78BFA" title="Description">
          <Text className="text-sm text-gray-600 font-sans leading-6">
            {report.description || "—"}
          </Text>
        </Section>

        {/* ── Response Times ── */}
        <Section icon={Clock} iconColor="#FFA726" title="Response Times">
          <InfoRow
            label="Response Time"
            value={formatTime(
              report.response_time_minutes,
              report.response_time_seconds,
            )}
          />
          <InfoRow
            label="Resolution Time"
            value={formatTime(
              report.resolution_time_minutes,
              report.resolution_time_seconds,
            )}
          />
          <InfoRow label="Submitted By" value={report.submitted_by ?? "—"} />
          <InfoRow
            label="Submitted At"
            value={
              report.created_at
                ? new Date(report.created_at).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "—"
            }
          />
        </Section>

        {/* ── Response Team ── */}
        {team.length > 0 && (
          <Section icon={Users} iconColor="#27C291" title="Response Team">
            {team.map((member, i) => (
              <View
                key={i}
                className="flex-row items-center bg-gray-50 rounded-xl p-3 mb-2"
              >
                <View
                  className="w-8 h-8 rounded-full items-center justify-center mr-2.5"
                  style={{ backgroundColor: i === 0 ? "#E8FBF5" : "#F3F4F6" }}
                >
                  <Users size={14} color={i === 0 ? "#27C291" : "#9CA3AF"} />
                </View>
                <Text className="flex-1 text-sm text-gray-700 font-sans">
                  {member}
                </Text>
                {i === 0 && (
                  <View className="bg-emerald-50 px-2 py-0.5 rounded-full">
                    <Text className="text-[11px] text-primary font-semibold font-sans">
                      Lead
                    </Text>
                  </View>
                )}
              </View>
            ))}
          </Section>
        )}

        {/* ── Actions Taken ── */}
        {actions.length > 0 && (
          <Section icon={Activity} iconColor="#FF6B6B" title="Actions Taken">
            {actions.map((action, i) => (
              <View key={i} className="flex-row items-start mb-2.5">
                <View className="w-1.5 h-1.5 rounded-full bg-primary mt-2 mr-2.5 flex-shrink-0" />
                <Text className="flex-1 text-sm text-gray-600 font-sans leading-5">
                  {action}
                </Text>
              </View>
            ))}
          </Section>
        )}

        {/* ── Summary ── */}
        <Section icon={CheckCircle} iconColor="#27C291" title="Summary">
          <Text className="text-sm text-gray-600 font-sans leading-6">
            {report.summary || "—"}
          </Text>
        </Section>

        {/* ── Follow-up ── */}
        {report.follow_up_required ? (
          <Section icon={Home} iconColor="#FFA726" title="Follow-Up Required">
            <Text className="text-sm text-gray-600 font-sans leading-6">
              {report.follow_up_notes || "No additional notes provided."}
            </Text>
          </Section>
        ) : null}

        {/* ── Recommendations ── */}
        {report.recommendations ? (
          <Section icon={Lightbulb} iconColor="#A78BFA" title="Recommendations">
            <Text className="text-sm text-gray-600 font-sans leading-6">
              {report.recommendations}
            </Text>
          </Section>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
