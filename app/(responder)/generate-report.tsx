// app/(responder)/generate-report.tsx

import React, { useState, useRef, useCallback, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadArrivedAt } from "@/utils/subStatusStorage";
import { useReportStore } from "@/store/reportStore";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Users,
  Plus,
  X,
  Check,
  ShieldAlert,
} from "lucide-react-native";

import { apiClient } from "@/api/client";
import { ApiResponse } from "@/types/api";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/context/ToastContext";
import { reportsApi } from "@/api/reports";
import { TypeSpecificFields } from "@/components/report";

import {
  FieldLabel,
  ReadonlyField,
  InputField,
  validateStep,
  formatDateTime,
  formatIncidentType,
  INITIAL_FORM,
  SEVERITY_OPTIONS,
  PROPERTY_OPTIONS,
  RESOLUTION_OPTIONS,
  STEP_COLORS,
  STEP_META,
} from "@/components/report";
import type { IncidentDetail, ReportForm, FollowUp } from "@/components/report";

// ══════════════════════════════════════════════════════════════════════════════
export default function GenerateReport() {
  const router = useRouter();
  const { incident_id } = useLocalSearchParams<{ incident_id: string }>();
  const { user } = useAuthStore();
  const { showToast } = useToast();

  const [step, setStep] = useState(1);
  const [incident, setIncident] = useState<IncidentDetail | null>(null);
  const [loadingIncident, setLoadingIncident] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<ReportForm>(INITIAL_FORM);
  const [draftLoaded, setDraftLoaded] = useState(false);

  const [showSeverityDropdown, setShowSeverityDropdown] = useState(false);
  const [showResolutionDropdown, setShowResolutionDropdown] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [newAction, setNewAction] = useState("");

  const triggerRefresh = useReportStore((s) => s.triggerRefresh);

  const scrollRef = useRef<any>(null);

  // ── Draft helpers ──────────────────────────────────────────────────────────
  const DRAFT_KEY = `report_draft_${incident_id}`;

  // Load draft on mount
  useEffect(() => {
    if (!incident_id) return;
    const loadDraft = async () => {
      try {
        const raw = await AsyncStorage.getItem(`report_draft_${incident_id}`);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved.form) setForm(saved.form);
          if (saved.step) setStep(saved.step);
          showToast({ message: "Draft restored.", type: "info" });
        }
      } catch (e) {
        console.warn("[Draft] Failed to load:", e);
      } finally {
        setDraftLoaded(true);
      }
    };
    loadDraft();
  }, [incident_id]);

  // Auto-save draft on form/step change (debounced)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!incident_id || !draftLoaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await AsyncStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ form, step }),
        );
      } catch (e) {
        console.warn("[Draft] Failed to save:", e);
      }
    }, 800);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [form, step, draftLoaded]);

  // Clear draft helper
  const clearDraft = useCallback(async () => {
    try {
      await AsyncStorage.removeItem(DRAFT_KEY);
    } catch (e) {
      console.warn("[Draft] Failed to clear:", e);
    }
  }, [DRAFT_KEY]);

  // ── Fetch ─────────────────────────────────────────────────────────────────
  React.useEffect(() => {
    if (!incident_id) return;
    apiClient
      .get<ApiResponse<IncidentDetail>>("/incidents/details.php", {
        params: { id: incident_id },
      })
      .then((res) => {
        if (res.data.success && res.data.data) setIncident(res.data.data);
      })
      .catch(() =>
        showToast({
          message: "Failed to load incident details.",
          type: "error",
        }),
      )
      .finally(() => setLoadingIncident(false));
  }, [incident_id]);

  // ── Auto-calculate response & resolution times ─────────────────────────────
  React.useEffect(() => {
    if (!incident) return;

    const calculateTimes = async () => {
      // Response Time: incident reported → arrived on scene
      const arrivedAt = await loadArrivedAt(incident_id);
      if (arrivedAt) {
        const reportedTime = new Date(incident.date_time).getTime();
        const arrivedTime = new Date(arrivedAt).getTime();
        const diffSeconds = Math.floor((arrivedTime - reportedTime) / 1000);
        const minutes = Math.floor(diffSeconds / 60);
        const seconds = diffSeconds % 60;
        setField("response_time_minutes", String(minutes));
        setField("response_time_seconds", String(seconds));
      }

      // Resolution Time: dispatched_at → updated_at (when resolved)
      if (incident.dispatched_at && incident.status === "resolved") {
        const dispatchedTime = new Date(incident.dispatched_at).getTime();
        const resolvedTime = new Date(incident.updated_at).getTime();
        const diffSeconds = Math.floor((resolvedTime - dispatchedTime) / 1000);
        const minutes = Math.floor(diffSeconds / 60);
        const seconds = diffSeconds % 60;
        setField("resolution_time_minutes", String(minutes));
        setField("resolution_time_seconds", String(seconds));
      }
    };

    calculateTimes();
  }, [incident]); // ← runs once incident is loaded

  const setField = useCallback(
    <K extends keyof ReportForm>(key: K, val: ReportForm[K]) => {
      setForm((prev) => ({ ...prev, [key]: val }));
    },
    [],
  );

  const scrollToTop = () => scrollRef.current?.scrollToPosition(0, 0, true);

  const goNext = useCallback(() => {
    const error = validateStep(step, form);
    if (error) {
      showToast({ message: error, type: "error" });
      return;
    }
    setStep((s) => Math.min(s + 1, 5));
    scrollToTop();
  }, [step, form, showToast]);

  const goPrev = useCallback(() => {
    setStep((s) => Math.max(s - 1, 1));
    scrollToTop();
  }, []);

  const addTeamMember = useCallback(() => {
    if (!newMemberName.trim()) return;
    setField("team_members", [
      ...form.team_members,
      {
        id: Date.now().toString(),
        name: newMemberName.trim(),
        is_lead: form.team_members.length === 0,
      },
    ]);
    setNewMemberName("");
  }, [newMemberName, form.team_members, setField]);

  const removeTeamMember = useCallback(
    (id: string) => {
      setField(
        "team_members",
        form.team_members.filter((m) => m.id !== id),
      );
    },
    [form.team_members, setField],
  );

  const addAction = useCallback(() => {
    if (!newAction.trim()) return;
    setField("actions_taken", [
      ...form.actions_taken,
      { id: Date.now().toString(), text: newAction.trim() },
    ]);
    setNewAction("");
  }, [newAction, form.actions_taken, setField]);

  const removeAction = useCallback(
    (id: string) => {
      setField(
        "actions_taken",
        form.actions_taken.filter((a) => a.id !== id),
      );
    },
    [form.actions_taken, setField],
  );

  const handleSubmit = useCallback(async () => {
    if (!incident) return;
    setSubmitting(true);

    const payload = {
      incident_id: incident.id,
      description: form.description,
      severity_level: form.severity_level,
      casualties: Number(form.casualties),
      injuries: Number(form.injuries),
      rescued: Number(form.rescued),
      evacuated: Number(form.evacuated),
      property_damage: form.property_damage,
      estimated_cost: Number(form.estimated_cost),
      response_time_minutes: Number(form.response_time_minutes),
      response_time_seconds: Number(form.response_time_seconds),
      resolution_time_minutes: Number(form.resolution_time_minutes),
      resolution_time_seconds: Number(form.resolution_time_seconds),
      response_team: form.team_members.map((m) => m.name),
      actions_taken: form.actions_taken.map((a) => a.text),
      resolution_status: form.resolution_status,
      summary: form.summary,
      follow_up_required: form.follow_up === "yes" ? 1 : 0,
      follow_up_notes: form.follow_up_actions || null,
      recommendations: form.recommendations || null,
      type_specific_data:
        Object.keys(form.type_specific_data).length > 0
          ? JSON.stringify(form.type_specific_data)
          : null,
    };

    try {
      await reportsApi.submitReport(payload);
      await clearDraft();
      showToast({ message: "Report submitted successfully.", type: "success" });
      triggerRefresh();
      router.back();
    } catch (err: any) {
      showToast({
        message:
          err?.response?.data?.message ||
          err?.message ||
          "Failed to submit report.",
        type: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }, [incident, form, showToast, router, triggerRefresh]);

  // ── Step meta ─────────────────────────────────────────────────────────────
  const stepMeta = STEP_META[step - 1];
  const stepColor = STEP_COLORS[step - 1];
  const StepIcon = stepMeta.Icon;

  const stepHeader = (
    <View className="flex-row items-center gap-3.5 mb-6">
      <View
        className={`rounded-2xl ${stepColor.bg} items-center justify-center border`}
        style={{ width: 52, height: 52, borderColor: stepColor.color }}
      >
        <StepIcon size={24} color={stepColor.color} />
      </View>
      <View>
        <Text className="text-base font-semibold text-[#3E3E3E] font-sans">
          {stepMeta.title}
        </Text>
        <Text className="text-sm text-gray-500 font-sans">{stepMeta.sub}</Text>
      </View>
    </View>
  );

  // ── Loading ───────────────────────────────────────────────────────────────
  if (loadingIncident) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 items-center justify-center">
        <ActivityIndicator size="large" color="#27C291" />
        <Text className="text-gray-400 mt-3 text-sm">
          Loading incident details…
        </Text>
      </SafeAreaView>
    );
  }

  return (
    // FIX 1: Use edges prop to exclude bottom so SafeAreaView doesn't fight
    // with KeyboardAvoidingView on iOS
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
              Generate Report
            </Text>
            <Text className="text-sm font-sans text-gray-400 -mt-0.5">
              Incident Documentation
            </Text>
          </View>
        </View>
        <View className="bg-emerald-50 px-2.5 py-1 rounded-full border border-primary items-center justify-center">
          <Text className="text-[11px] font-semibold text-primary tracking-wide">
            ACTIVE
          </Text>
        </View>
      </View>

      {/* ── Progress bar ── */}
      <View className="px-6 py-3 pb-5 bg-white border-b border-gray-100">
        <View className="flex-row justify-between items-center mb-2">
          <Text className="text-[11px] font-semibold text-gray-400 tracking-widest">
            PROGRESS
          </Text>
          <Text className="text-xs font-semibold text-primary">{step}/5</Text>
        </View>
        <View className="flex-row items-center gap-1">
          {[1, 2, 3, 4, 5].map((s) => (
            <View key={s} className="flex-1 relative">
              <View
                className={`h-1 rounded-full ${s <= step ? "bg-primary" : "bg-gray-200"}`}
              />
              {s <= step && (
                <View className="absolute -right-1 -top-1 w-3 h-3 rounded-full bg-primary border-2 border-white" />
              )}
            </View>
          ))}
        </View>
      </View>

      {/* ── Scrollable content ── */}
      {/* FIX 3: automaticallyAdjustKeyboardInsets (iOS 15+) + contentInsetAdjustmentBehavior */}
      {/* FIX 4: extra paddingBottom so last fields clear the bottom nav + keyboard */}
      <KeyboardAwareScrollView
        ref={scrollRef}
        className="flex-1 bg-white"
        contentContainerStyle={{ padding: 24, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid={true}
        enableAutomaticScroll={true}
        extraScrollHeight={80}
        keyboardOpeningTime={0}
      >
        {/* ════ STEP 1 ════ */}
        {step === 1 && (
          <View>
            {stepHeader}

            {incident?.is_wrong_type && (
              <View className="flex-row gap-2.5 bg-orange-50 border border-orange-300 rounded-xl p-3.5 mt-1 mb-2">
                <ShieldAlert size={16} color="#EA580C" style={{ marginTop: 1 }} />
                <View className="flex-1">
                  <Text className="text-xs font-semibold text-orange-600 mb-0.5">
                    Wrong Emergency Type
                  </Text>
                  <Text className="text-xs text-orange-500 leading-[18px]">
                    This incident was flagged as the wrong emergency type by the assigned responder.
                    {incident.flag_reason ? ` Reason: ${incident.flag_reason}` : ""}
                  </Text>
                </View>
              </View>
            )}
            
            <FieldLabel label="Incident ID" />
            <ReadonlyField value={incident?.id ?? "—"} />

            <FieldLabel label="Incident Type" />
            <ReadonlyField
              value={incident ? formatIncidentType(incident.type) : "—"}
            />

            <FieldLabel label="Date & Time Reported" />
            <ReadonlyField
              value={incident ? formatDateTime(incident.date_time) : "—"}
            />

            <FieldLabel label="Location" />
            <ReadonlyField value={incident?.location ?? "—"} />

            <View className="flex-row gap-3">
              <View className="flex-1">
                <FieldLabel label="Reporter" />
                <ReadonlyField value={incident?.reporter ?? "—"} />
              </View>
              <View className="flex-1">
                <FieldLabel label="Contact" />
                <ReadonlyField value={incident?.reporter_contact ?? "—"} />
              </View>
            </View>

            

            <View className="flex-row gap-2.5 bg-blue-50 border border-blue-300 rounded-xl p-3.5 mt-1">
              <Info size={16} color="#3B82F6" style={{ marginTop: 1 }} />
              <Text className="flex-1 text-xs text-[#3B82F6] leading-[18px]">
                Information auto-filled from incident report. Verify accuracy
                before proceeding.
              </Text>
            </View>
          </View>
        )}

        {/* ════ STEP 2 ════ */}
        {step === 2 && (
          <View>
            {stepHeader}

            <FieldLabel label="Description" required />
            <InputField
              value={form.description}
              onChangeText={(t) => setField("description", t)}
              placeholder="Detailed description of the incident..."
              multiline
              numberOfLines={4}
              blurOnSubmit={false}
            />
            <View className="mb-4" />

            <FieldLabel label="Severity Level" required />
            <TouchableOpacity
              className={`bg-[#f5f5f5] rounded-[22px] border border-gray-100 flex-row justify-between items-center p-4 py-5 mb-4`}
              onPress={() => setShowSeverityDropdown((v) => !v)}
            >
              <Text
                className={`text-sm font-sans ${form.severity_level ? "text-gray-700" : "text-[#B6B6B6]"}`}
              >
                {form.severity_level
                  ? `${SEVERITY_OPTIONS.find((o) => o.value === form.severity_level)?.label} – ${SEVERITY_OPTIONS.find((o) => o.value === form.severity_level)?.sub}`
                  : "Select severity level"}
              </Text>
              <ChevronRight
                size={18}
                color="#9CA3AF"
                style={{
                  transform: [
                    { rotate: showSeverityDropdown ? "-90deg" : "90deg" },
                  ],
                }}
              />
            </TouchableOpacity>
            {showSeverityDropdown && (
              <View
                className="bg-white rounded-2xl mb-4 py-1 overflow-hidden"
                style={{
                  elevation: 8,
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.08,
                  shadowRadius: 12,
                }}
              >
                {SEVERITY_OPTIONS.map((opt, i) => (
                  <TouchableOpacity
                    key={opt.value}
                    className="px-5 py-4"
                    onPress={() => {
                      setField("severity_level", opt.value);
                      setShowSeverityDropdown(false);
                    }}
                  >
                    <Text className="text-sm text-gray-700 font-sans">
                      {opt.label} - {opt.sub}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <View className="flex-row gap-3">
              <View className="flex-1">
                <FieldLabel label="Casualties" />
                <InputField
                  value={form.casualties}
                  onChangeText={(t) => setField("casualties", t)}
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <FieldLabel label="Injuries" />
                <InputField
                  value={form.injuries}
                  onChangeText={(t) => setField("injuries", t)}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View className="mb-3" />

            <View className="flex-row gap-3">
              <View className="flex-1">
                <FieldLabel label="Rescued" />
                <InputField
                  value={form.rescued}
                  onChangeText={(t) => setField("rescued", t)}
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <FieldLabel label="Evacuated" />
                <InputField
                  value={form.evacuated}
                  onChangeText={(t) => setField("evacuated", t)}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View className="mb-3" />

            <FieldLabel label="Property Damage" required />
            <View className="flex-row flex-wrap gap-2.5 mb-4">
              {PROPERTY_OPTIONS.map((opt) => {
                const sel = form.property_damage === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    className={`items-center gap-1.5 p-4 rounded-2xl border-2 ${sel ? `${opt.selectedBg} ${opt.selectedBorder}` : "bg-[#f5f5f5] border-transparent"}`}
                    style={{ width: "47%" }}
                    onPress={() => setField("property_damage", opt.value)}
                  >
                    <View
                      className="w-9 h-9 rounded-full items-center justify-center"
                      style={{
                        backgroundColor: sel
                          ? `${opt.color}22`
                          : `${opt.unselectedColor}22`,
                      }}
                    >
                      <opt.Icon
                        size={20}
                        color={sel ? opt.color : opt.unselectedColor}
                      />
                    </View>
                    <Text
                      className={`text-[13px] font-semibold ${sel ? "" : "text-gray-400"}`}
                      style={{ color: sel ? opt.color : undefined }}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <FieldLabel label="Estimated Cost (PHP)" />
            <InputField
              value={form.estimated_cost}
              onChangeText={(t) => setField("estimated_cost", t)}
              keyboardType="numeric"
              prefix="₱"
            />

            <TypeSpecificFields
              incidentType={incident?.type ?? ""}
              data={form.type_specific_data}
              onChange={(d) => setField("type_specific_data", d)}
            />
          </View>
        )}

        {/* ════ STEP 3 ════ */}
        {step === 3 && (
          <View>
            {stepHeader}

            <FieldLabel label="Response Time" />
            <View className="flex-row gap-3 mb-4">
              <View className="flex-1">
                <Text className="text-[11px] text-gray-400 mb-1.5">
                  Minutes
                </Text>
                <InputField
                  value={form.response_time_minutes}
                  onChangeText={(t) => setField("response_time_minutes", t)}
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] text-gray-400 mb-1.5">
                  Seconds
                </Text>
                <InputField
                  value={form.response_time_seconds}
                  onChangeText={(t) => setField("response_time_seconds", t)}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <FieldLabel label="Resolution Time" />
            <View className="flex-row gap-3 mb-4">
              <View className="flex-1">
                <Text className="text-[11px] text-gray-400 mb-1.5">
                  Minutes
                </Text>
                <InputField
                  value={form.resolution_time_minutes}
                  onChangeText={(t) => setField("resolution_time_minutes", t)}
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] text-gray-400 mb-1.5">
                  Seconds
                </Text>
                <InputField
                  value={form.resolution_time_seconds}
                  onChangeText={(t) => setField("resolution_time_seconds", t)}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <FieldLabel label="Response Team" />
            {form.team_members.map((member) => (
              <View
                key={member.id}
                className="flex-row items-center bg-gray-50 rounded-xl p-3.5 mb-2 border border-gray-100"
              >
                <View
                  className={`w-8 h-8 rounded-full ${member.is_lead ? "bg-emerald-50" : "bg-gray-100"} items-center justify-center mr-2.5`}
                >
                  <Users
                    size={16}
                    color={member.is_lead ? "#27C291" : "#9CA3AF"}
                  />
                </View>
                <Text className="flex-1 text-sm text-gray-700">
                  {member.name}
                </Text>
                {member.is_lead && (
                  <View className="bg-emerald-50 px-2 py-0.5 rounded-full mr-2">
                    <Text className="text-[11px] text-primary font-semibold">
                      Lead
                    </Text>
                  </View>
                )}
                {!member.is_lead && (
                  <TouchableOpacity onPress={() => removeTeamMember(member.id)}>
                    <View className="w-6 h-6 rounded-full bg-red-100 items-center justify-center">
                      <X size={14} color="#FF6B6B" />
                    </View>
                  </TouchableOpacity>
                )}
              </View>
            ))}

            {/* FIX 5: Team member input — inline style to ensure it stays above keyboard */}
            <View className="flex-row gap-2 mb-4">
              <TextInput
                value={newMemberName}
                onChangeText={setNewMemberName}
                placeholder="Member name..."
                placeholderTextColor="#D1D5DB"
                style={{
                  flex: 1,
                  backgroundColor: "#F5F5F5",
                  borderRadius: 22,
                  paddingHorizontal: 14,
                  paddingVertical: 14,
                  fontSize: 13,
                  color: "#374151",
                  fontFamily: "Poppins_400Regular",
                }}
                onSubmitEditing={addTeamMember}
                blurOnSubmit={false}
                returnKeyType="done"
              />
              <TouchableOpacity
                onPress={addTeamMember}
                className="w-14 bg-emerald-50 rounded-xl items-center justify-center border border-emerald-100"
              >
                <Plus size={20} color="#27C291" />
              </TouchableOpacity>
            </View>

            <FieldLabel label="Actions Taken" />
            {form.actions_taken.map((action) => (
              <View
                key={action.id}
                className="flex-row items-center bg-gray-50 rounded-xl p-3.5 mb-2 border border-gray-100"
              >
                <View className="w-1.5 h-1.5 rounded-full bg-primary mr-2.5" />
                <Text className="flex-1 text-sm text-gray-700">
                  {action.text}
                </Text>
                <TouchableOpacity onPress={() => removeAction(action.id)}>
                  <View className="w-6 h-6 rounded-full bg-red-100 items-center justify-center">
                    <X size={14} color="#FF6B6B" />
                  </View>
                </TouchableOpacity>
              </View>
            ))}

            {/* FIX 5 (continued): Actions input — same treatment */}
            <View className="flex-row gap-2">
              <TextInput
                value={newAction}
                onChangeText={setNewAction}
                placeholder="Describe action taken..."
                placeholderTextColor="#D1D5DB"
                style={{
                  flex: 1,
                  backgroundColor: "#F5F5F5",
                  borderRadius: 22,
                  paddingHorizontal: 14,
                  paddingVertical: 14,
                  fontSize: 13,
                  color: "#374151",
                  borderWidth: 1,
                  borderColor: "#F3F4F6",
                  fontFamily: "Poppins_400Regular",
                }}
                onSubmitEditing={addAction}
                blurOnSubmit={false}
                returnKeyType="done"
              />
              <TouchableOpacity
                onPress={addAction}
                className="w-14 bg-emerald-50 rounded-xl items-center justify-center border border-emerald-100"
              >
                <Plus size={20} color="#27C291" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ════ STEP 4 ════ */}
        {step === 4 && (
          <View>
            {stepHeader}

            <FieldLabel label="Status" required />
            <TouchableOpacity
              className="bg-[#f5f5f5] rounded-[22px] border border-gray-100 flex-row justify-between items-center p-4 py-5 mb-4"
              onPress={() => setShowResolutionDropdown((v) => !v)}
            >
              <Text
                className={`text-sm font-sans ${form.resolution_status ? "text-gray-700" : "text-[#B6B6B6]"}`}
              >
                {form.resolution_status
                  ? RESOLUTION_OPTIONS.find(
                      (o) => o.value === form.resolution_status,
                    )?.label
                  : "Select Status"}
              </Text>
              <ChevronRight
                size={18}
                color="#9CA3AF"
                style={{
                  transform: [
                    { rotate: showResolutionDropdown ? "-90deg" : "90deg" },
                  ],
                }}
              />
            </TouchableOpacity>

            {showResolutionDropdown && (
              <View
                className="bg-white rounded-2xl mb-4 py-1 overflow-hidden"
                style={{
                  elevation: 8,
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.08,
                  shadowRadius: 12,
                }}
              >
                {RESOLUTION_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    className="px-5 py-4"
                    onPress={() => {
                      setField("resolution_status", opt.value);
                      setShowResolutionDropdown(false);
                    }}
                  >
                    <Text className="text-sm text-gray-700 font-sans">
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <FieldLabel label="Summary" required />
            <InputField
              value={form.summary}
              onChangeText={(t) => setField("summary", t)}
              placeholder="Resolution details and final outcome..."
              multiline
              numberOfLines={4}
              blurOnSubmit={false}
            />
            <View className="mb-4" />

            <FieldLabel label="Follow-Up Required" />
            <View className="flex-row gap-2.5 mb-4">
              {(["yes", "no"] as FollowUp[]).map((val) => {
                const sel = form.follow_up === val;
                return (
                  <TouchableOpacity
                    key={val}
                    className={`flex-1 flex-row items-center justify-center gap-2 py-3.5 rounded-full ${sel ? "bg-primary" : "bg-gray-100"}`}
                    onPress={() => setField("follow_up", val)}
                  >
                    <View
                      className={`w-4 h-4 rounded-full border-2 items-center justify-center ${sel ? "border-white bg-white" : "border-gray-300"}`}
                    >
                      {sel && (
                        <View className="w-2 h-2 rounded-full bg-primary" />
                      )}
                    </View>
                    <Text
                      className={`text-sm font-semibold capitalize ${sel ? "text-white" : "text-gray-400"}`}
                    >
                      {val}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {form.follow_up === "yes" && (
              <>
                <InputField
                  value={form.follow_up_actions}
                  onChangeText={(t) => setField("follow_up_actions", t)}
                  placeholder="Follow-up actions needed..."
                  multiline
                  numberOfLines={3}
                  blurOnSubmit={false}
                />
                <View className="mb-4" />
              </>
            )}

            <FieldLabel label="Recommendations" />
            <InputField
              value={form.recommendations}
              onChangeText={(t) => setField("recommendations", t)}
              placeholder="Prevention or improvement recommendations..."
              multiline
              numberOfLines={3}
              blurOnSubmit={false}
            />
          </View>
        )}

        {/* ════ STEP 5 ════ */}
        {step === 5 &&
          (() => {
            const typeColors: Record<string, string> = {
              fire: "#FF6B6B",
              flood: "#6AAAFF",
              crime: "#FFCC55",
            };
            const iconColor = typeColors[incident?.type ?? "fire"] ?? "#FF6B6B";
            return (
              <View>
                {stepHeader}

                <View className="flex-row gap-2.5 bg-blue-50 rounded-2xl p-3.5 mb-6">
                  <Info size={16} color="#6AAAFF" style={{ marginTop: 1 }} />
                  <View className="flex-1">
                    <Text className="text-[13px] font-semibold text-blue-500 mb-0.5">
                      Review Before Submission
                    </Text>
                    <Text className="text-xs text-blue-400 leading-[18px]">
                      Report will be sent to admin for final approval once
                      submitted.
                    </Text>
                  </View>
                </View>

                <Text className="text-[11px] font-semibold text-gray-400 tracking-widest mb-3">
                  INCIDENT
                </Text>
                <View className="flex-row items-center gap-3 mb-2">
                  <View
                    className="w-9 h-9 rounded-xl items-center justify-center"
                    style={{ backgroundColor: iconColor }}
                  >
                    <ShieldAlert size={18} color="#fff" />
                  </View>
                  <View>
                    <Text className="text-[15px] font-bold text-gray-900">
                      {incident ? formatIncidentType(incident.type) : "—"}
                    </Text>
                    <Text className="text-xs text-gray-400">
                      {incident?.id}
                    </Text>
                    <Text className="text-xs text-gray-400">
                      {incident?.location}
                    </Text>
                  </View>
                </View>

                <View className="flex-row gap-3 mt-4 mb-6">
                  <View className="flex-1 bg-red-50 rounded-2xl p-4 items-center">
                    <Users size={20} color="#FF6B6B" />
                    <Text className="text-[22px] font-bold text-gray-700 mt-1.5">
                      {form.casualties || "0"}
                    </Text>
                    <Text className="text-xs font-sans text-gray-400">
                      Casualties
                    </Text>
                  </View>
                  <View className="flex-1 bg-yellow-50 rounded-2xl p-4 items-center">
                    <Info size={20} color="#FFCC55" />
                    <Text className="text-[22px] font-bold text-gray-700 mt-1.5">
                      {form.injuries || "0"}
                    </Text>
                    <Text className="text-xs font-sans text-gray-400">
                      Injuries
                    </Text>
                  </View>
                </View>

                <Text className="text-[11px] font-semibold text-gray-400 tracking-widest mb-3">
                  RESOLUTION STATUS
                </Text>
                <View className="bg-[#f5f5f5] rounded-[22px] p-4 py-5 mb-6">
                  <Text className="text-sm font-sans text-gray-700">
                    {form.resolution_status
                      ? RESOLUTION_OPTIONS.find(
                          (o) => o.value === form.resolution_status,
                        )?.label
                      : "Not set"}
                  </Text>
                </View>

                <TouchableOpacity
                  className="flex-row gap-3 p-1 items-start"
                  onPress={() => setField("certified", !form.certified)}
                  activeOpacity={0.7}
                >
                  <View
                    className={`w-5 h-5 rounded-[5px] border-2 items-center justify-center mt-0.5 flex-shrink-0 ${
                      form.certified
                        ? "bg-primary border-primary"
                        : "border-gray-300 bg-white"
                    }`}
                  >
                    {form.certified && (
                      <Check size={12} color="#fff" strokeWidth={3} />
                    )}
                  </View>
                  <Text className="flex-1 text-xs text-gray-500 leading-5">
                    I certify that all information provided is accurate and
                    complete. This report will be reviewed by admin for official
                    documentation.
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })()}
      </KeyboardAwareScrollView>

      {/* ── Bottom nav ── */}
      <View className="flex-row gap-3 px-6 py-4 bg-white border-t border-gray-100">
        {step > 1 && (
          <TouchableOpacity
            onPress={goPrev}
            className="flex-1 flex-row items-center justify-center gap-1.5 py-4 rounded-full bg-gray-100"
          >
            <ChevronLeft size={18} color="#6B7280" />
            <Text className="text-[15px] font-semibold text-gray-500">
              Previous Step
            </Text>
          </TouchableOpacity>
        )}

        {step < 5 ? (
          <TouchableOpacity
            onPress={goNext}
            className="flex-1 flex-row items-center justify-center gap-1.5 py-4 rounded-full bg-primary"
          >
            <Text className="text-[15px] font-semibold text-white">
              Next Step
            </Text>
            <ChevronRight size={18} color="#fff" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => {
              const error = validateStep(step, form);
              if (error) {
                showToast({ message: error, type: "error" });
                return;
              }
              handleSubmit();
            }}
            disabled={submitting}
            className={`flex-1 flex-row items-center justify-center gap-2 py-4 rounded-full ${submitting ? "bg-gray-400" : "bg-primary"}`}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <Text className="text-[15px] font-semibold text-white">
                  Submit Report
                </Text>
                <Check size={18} color="#fff" />
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}