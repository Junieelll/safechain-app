// components/responder/DutyScheduleModal.tsx
import { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";

interface Props {
  visible: boolean;
  initialSchedule?: {
    startTime: string;
    endTime: string;
    duration: string;
    until: string | null;
  } | null;
  onConfirm: (schedule: {
    startTime: string;
    endTime: string;
    duration: "1day" | "3days" | "1week" | "custom" | "indefinite";
    until: string | null;
  }) => void;
  onSkip: () => void;
  onClose: () => void;
  onRemoveSchedule: () => void;
}

const DURATIONS = [
  { label: "1 Day", value: "1day" },
  { label: "3 Days", value: "3days" },
  { label: "1 Week", value: "1week" },
  { label: "Custom", value: "custom" },
  { label: "Until I turn it off", value: "indefinite" },
];

function toTimeString(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function toReadableTime(date: Date | string) {
  const d = typeof date === "string" ? new Date(`1970-01-01T${date}:00`) : date;
  return d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function addDays(days: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0); // normalize to local midnight
  d.setDate(d.getDate() + days);
  // Return as local YYYY-MM-DD, not UTC
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function DutyScheduleModal({
  visible,
  initialSchedule,
  onConfirm,
  onSkip,
  onClose,
  onRemoveSchedule,
}: Props) {
  const [startTime, setStartTime] = useState(
    initialSchedule?.startTime
      ? new Date(`1970-01-01T${initialSchedule.startTime}:00`)
      : new Date(0, 0, 0, 8, 0),
  );
  const [endTime, setEndTime] = useState(
    initialSchedule?.endTime
      ? new Date(`1970-01-01T${initialSchedule.endTime}:00`)
      : new Date(0, 0, 0, 17, 0),
  );
  const [duration, setDuration] = useState<string>(
    initialSchedule?.duration ?? "1day",
  );
  const [customDate, setCustomDate] = useState(
    initialSchedule?.until
      ? new Date(`${initialSchedule.until}T00:00:00`) // ← local time, not UTC
      : new Date(),
  );
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [showCustomDate, setShowCustomDate] = useState(false);

  useEffect(() => {
    if (visible) {
      if (initialSchedule) {
        // Editing existing schedule — pre-fill values
        setStartTime(new Date(`1970-01-01T${initialSchedule.startTime}:00`));
        setEndTime(new Date(`1970-01-01T${initialSchedule.endTime}:00`));
        setDuration(initialSchedule.duration);
        if (initialSchedule.until) {
          setCustomDate(new Date(`${initialSchedule.until}T00:00:00`)); // ← fix here too
        }
      } else {
        // New schedule — reset to defaults
        setStartTime(new Date(0, 0, 0, 8, 0));
        setEndTime(new Date(0, 0, 0, 17, 0));
        setDuration("1day");
        setCustomDate(new Date());
      }
    }
  }, [visible, initialSchedule]);

  const handleConfirm = () => {
    let until: string | null = null;
    if (duration === "1day") until = addDays(0);
    if (duration === "3days") until = addDays(2);
    if (duration === "1week") until = addDays(6);
    if (duration === "custom") {
      const year = customDate.getFullYear();
      const month = String(customDate.getMonth() + 1).padStart(2, "0");
      const day = String(customDate.getDate()).padStart(2, "0");
      until = `${year}-${month}-${day}`;
    }
    if (duration === "indefinite") until = null;

    onConfirm({
      startTime: toTimeString(startTime),
      endTime: toTimeString(endTime),
      duration: duration as any,
      until,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.5)",
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            backgroundColor: "#fff",
            borderTopLeftRadius: 32,
            borderTopRightRadius: 32,
            padding: 24,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 20,
            }}
          >
            <Text className="font-medium" style={{ fontSize: 16 }}>
              Set Duty Schedule
            </Text>

            {/* Close button */}
            <TouchableOpacity onPress={onClose}>
              <Text
                style={{ fontSize: 15, fontWeight: "600", color: "#6B7280" }}
              >
                ✕
              </Text>
            </TouchableOpacity>
          </View>
          <Text
            className="font-sans"
            style={{ color: "#6B7280", fontSize: 13, marginBottom: 20 }}
          >
            You&apos;ll only receive notifications during your duty hours.
          </Text>

          {/* Time Range */}
          <Text style={{ fontWeight: "600", marginBottom: 10 }}>
            Duty Hours
          </Text>
          <View style={{ flexDirection: "row", gap: 12, marginBottom: 20 }}>
            <TouchableOpacity
              onPress={() => setShowStartPicker(true)}
              style={{
                flex: 1,
                backgroundColor: "#F3F4F6",
                borderRadius: 12,
                padding: 14,
                alignItems: "center",
              }}
            >
              <Text
                className="font-sans"
                style={{ color: "#6B7280", fontSize: 11 }}
              >
                Start
              </Text>
              <Text
                className="font-sans font-semibold"
                style={{ fontSize: 14 }}
              >
                {toReadableTime(startTime)}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowEndPicker(true)}
              style={{
                flex: 1,
                backgroundColor: "#F3F4F6",
                borderRadius: 12,
                padding: 14,
                alignItems: "center",
              }}
            >
              <Text style={{ color: "#6B7280", fontSize: 11 }}>End</Text>
              <Text
                className="font-sans font-semibold"
                style={{ fontSize: 14 }}
              >
                {toReadableTime(endTime)}
              </Text>
            </TouchableOpacity>
          </View>

          {showStartPicker && (
            <DateTimePicker
              mode="time"
              value={startTime}
              onChange={(_, d) => {
                setShowStartPicker(false);
                if (d) setStartTime(d);
              }}
            />
          )}
          {showEndPicker && (
            <DateTimePicker
              mode="time"
              value={endTime}
              onChange={(_, d) => {
                setShowEndPicker(false);
                if (d) setEndTime(d);
              }}
            />
          )}

          {/* Duration */}
          <Text
            className="font-sans"
            style={{ fontWeight: "600", marginBottom: 10 }}
          >
            How long?
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 20,
            }}
          >
            {DURATIONS.map((d) => (
              <TouchableOpacity
                key={d.value}
                onPress={() => setDuration(d.value)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 20,
                  backgroundColor: duration === d.value ? "#27C291" : "#F3F4F6",
                }}
              >
                <Text
                  style={{
                    color: duration === d.value ? "#fff" : "#374151",
                    fontWeight: "600",
                    fontSize: 13,
                  }}
                >
                  {d.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {duration === "custom" && (
            <>
              <TouchableOpacity
                onPress={() => setShowCustomDate(true)}
                style={{
                  backgroundColor: "#F3F4F6",
                  borderRadius: 12,
                  padding: 14,
                  alignItems: "center",
                  marginBottom: 16,
                }}
              >
                <Text
                  className="font-sans"
                  style={{ color: "#6B7280", fontSize: 11 }}
                >
                  End Date
                </Text>
                <Text
                  className="font-sans"
                  style={{ fontWeight: "700", fontSize: 16 }}
                >
                  {customDate.toLocaleDateString()}
                </Text>
              </TouchableOpacity>
              {showCustomDate && (
                <DateTimePicker
                  mode="date"
                  value={customDate}
                  minimumDate={new Date()}
                  onChange={(_, d) => {
                    setShowCustomDate(false);
                    if (d) setCustomDate(d);
                  }}
                />
              )}
            </>
          )}

          {/* Actions */}
          {/* Actions */}
          <TouchableOpacity
            onPress={handleConfirm}
            style={{
              backgroundColor: "#27C291",
              borderRadius: 16,
              padding: 16,
              alignItems: "center",
              marginBottom: 10,
            }}
          >
            <Text className="font-sans" style={{ color: "#fff", fontSize: 14 }}>
              {initialSchedule
                ? "Update Schedule"
                : "Set Schedule & Go On Duty"}
            </Text>
          </TouchableOpacity>

          {/* Only show when setting for the first time, not editing */}
          {initialSchedule ? (
            <TouchableOpacity
              onPress={onRemoveSchedule}
              style={{ alignItems: "center", padding: 12 }}
            >
              <Text
                className="font-sans"
                style={{ color: "#EF4444", fontWeight: "600" }}
              >
                Remove Schedule & Go Off Duty
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={onSkip}
              style={{ alignItems: "center", padding: 12 }}
            >
              <Text
                className="font-sans"
                style={{ color: "#6B7280", fontWeight: "600" }}
              >
                Go On Duty Without Schedule
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}
