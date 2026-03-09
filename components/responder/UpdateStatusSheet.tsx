// components/responder/UpdateStatusSheet.tsx

import React, { forwardRef, useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "@/components/common/BottomSheet";
import { logTimeline, logNote } from "@/api/timeline";
import { saveSubStatus } from "@/utils/subStatusStorage";
import Location from "@/components/icons/Location";
import Search from "@/components/icons/Search";
import TickCircle from "@/components/icons/TickCircle";
import Edit from "@/components/icons/Edit";

export type SubStatus = "arrived" | "assessing" | "ready";

const OPTIONS: {
  value: SubStatus;
  label: string;
  description: string;
  bg: string;
  iconBg: string;
  color: string;
  Icon: (props: { size: number; color: string }) => React.ReactElement;
}[] = [
  {
    value: "arrived",
    label: "Arrived On Scene",
    description: "Responder has arrived at the incident location.",
    bg: "#FFEBE1",
    iconBg: "#FCE7CD",
    color: "#EA580C",
    Icon: ({ size, color }) => <Location size={size} color={color} />,
  },
  {
    value: "assessing",
    label: "Assessing Situation",
    description: "Responder is currently assessing the situation on scene.",
    bg: "#FAF5FF",
    iconBg: "#E9D6FC",
    color: "#8979FF",
    Icon: ({ size, color }) => <Search size={size} color={color} />,
  },
  {
    value: "ready",
    label: "Resolve Incident",
    description: "Responder has finished assessment and is ready to resolve.",
    bg: "#ECFDF5",
    iconBg: "#CCF9E4",
    color: "#27C291",
    Icon: ({ size, color }) => <TickCircle size={size} color={color} />,
  },
];

interface UpdateStatusSheetProps {
  incidentId: string;
  actorName: string;
  subStatus: SubStatus;
  notes: string;
  onNotesChange: (text: string) => void;
  onSelectStatus: (status: SubStatus) => void;
  onConfirm: () => void;
}

const UpdateStatusSheet = forwardRef<BottomSheetModal, UpdateStatusSheetProps>(
  (
    {
      incidentId,
      actorName,
      subStatus,
      notes,
      onNotesChange,
      onSelectStatus,
      onConfirm,
    },
    ref,
  ) => {
    // ── Local "pending" selection — only applied on Confirm ───────────────
    const [selected, setSelected] = useState<SubStatus>(subStatus);
    const [saving, setSaving] = useState(false);

    // Sync if parent subStatus changes (e.g. sheet reopened after resolve)
    useEffect(() => {
      setSelected(subStatus);
    }, [subStatus]);

    const dismiss = () =>
      (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();

    // ── Confirm: apply selection + save note together ──────────────────────
    const handleConfirm = async () => {
      setSaving(true);
      try {
        const changed = selected !== subStatus;
        const hasNote = notes.trim().length > 0;

        // 1. Persist sub-status locally
        await saveSubStatus(incidentId, selected);

        // 2. Log sub-status change to timeline (only if it actually changed)
        if (changed) {
          const opt = OPTIONS.find((o) => o.value === selected)!;
          await logTimeline({
            incident_id: incidentId,
            title: `Sub-Status: ${opt.label}`,
            description: opt.description,
            actor: actorName,
          });
        }

        // 3. Save note + log it to timeline (if user typed something)
        if (hasNote) {
          await logNote({
            incident_id: incidentId,
            admin_name: actorName,
            note: notes.trim(),
          });
          await logTimeline({
            incident_id: incidentId,
            title: "Responder Note Added",
            description: notes.trim(),
            actor: actorName,
          });
        }

        // 4. Notify parent to update UI state
        onSelectStatus(selected);
        onConfirm(); // clears notes in parent
        dismiss();
      } finally {
        setSaving(false);
      }
    };

    const hasChanges = selected !== subStatus || notes.trim().length > 0;
    const order: Record<SubStatus, number> = {
      arrived: 0,
      assessing: 1,
      ready: 2,
    };

    return (
      <BottomSheet
        ref={ref}
        title="Update Status"
        icon={<Edit size={26} color="#6AAAFF" />}
        snapPoints={["60%", "85%"]}
        scrollable
      >
        {/* ── Status options ── */}
        {OPTIONS.map((opt) => {
          const isSelected = selected === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              className="flex-row items-center p-4 rounded-2xl mb-3"
              style={{
                backgroundColor: opt.bg,
                borderWidth: 2,
                borderColor: isSelected ? opt.color : "transparent",
                opacity: order[opt.value] <= order[subStatus] ? 0.4 : 1, // ← dim past/current
              }}
              onPress={() => {
                if (order[opt.value] <= order[subStatus]) return; // ← block selection
                setSelected(opt.value);
              }}
              activeOpacity={0.75}
            >
              {/* Icon */}
              <View
                className="w-10 h-10 rounded-full items-center justify-center mr-3"
                style={{ backgroundColor: opt.iconBg }}
              >
                <opt.Icon size={22} color={opt.color} />
              </View>

              {/* Label */}
              <Text
                className="text-sm font-semibold font-sans flex-1"
                style={{ color: opt.color }}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}

        {/* ── Notes ── */}
        <Text className="text-gray-700 text-sm font-semibold mb-2 mt-2">
          Additional Notes{" "}
          <Text className="text-gray-400 font-normal">(optional)</Text>
        </Text>
        <TextInput
          className="bg-[#F3F4F6] rounded-2xl p-4 text-gray-700 text-sm mb-6 font-sans"
          placeholder="Add any notes about this status update..."
          placeholderTextColor="#9CA3AF"
          multiline
          numberOfLines={3}
          value={notes}
          onChangeText={onNotesChange}
          style={{ minHeight: 100, textAlignVertical: "top" }}
        />

        {/* ── Confirm ── */}
        <TouchableOpacity
          className="rounded-full py-4 items-center justify-center"
          style={{
            backgroundColor: hasChanges ? "#27C291" : "#E5E7EB",
          }}
          onPress={handleConfirm}
          disabled={saving || !hasChanges}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text
              className="text-base font-semibold font-sans"
              style={{ color: hasChanges ? "#fff" : "#9CA3AF" }}
            >
              Confirm Update
            </Text>
          )}
        </TouchableOpacity>
      </BottomSheet>
    );
  },
);

UpdateStatusSheet.displayName = "UpdateStatusSheet";
export default UpdateStatusSheet;
