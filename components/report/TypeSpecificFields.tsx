import React, { useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { TYPE_SPECIFIC_FIELDS } from "./constants";
import { FieldLabel, InputField } from ".";

interface Props {
  incidentType: string;
  data: Record<string, any>;
  onChange: (data: Record<string, any>) => void;
}

// Keys that should use numeric keyboard
const NUMERIC_KEYS = [
  "structures_affected",
  "water_depth_meters",
  "affected_area_sqm",
  "households_affected",
  "suspect_count",
  "victim_count",
];

// Keys that reveal a custom "other" text input when value === "other"
const OTHER_INPUT_CONFIG: Record<string, { label: string; key: string }> = {
  fire_cause: { label: "Specify Cause", key: "fire_cause_other" },
  structure_type: { label: "Specify Structure", key: "structure_type_other" },
  crime_category: { label: "Specify Crime Type", key: "crime_category_other" },
  modus_operandi: { label: "Specify Modus", key: "modus_operandi_other" },
};

export function TypeSpecificFields({ incidentType, data, onChange }: Props) {
  const fields = TYPE_SPECIFIC_FIELDS[incidentType];
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);

  if (!fields?.length) return null;

  const setVal = (key: string, val: any) => onChange({ ...data, [key]: val });

  return (
    <View>
      <View className="h-px bg-gray-100 my-5" />
      <Text className="text-[11px] font-semibold text-gray-400 tracking-widest mb-4">
        {incidentType.toUpperCase()}-SPECIFIC DETAILS
      </Text>

      {fields.map((field) => {
        const value = data[field.key];

        // ── Select ──────────────────────────────────────────────────────────
        if (field.type === "select" && field.options) {
          const isOpen = openDropdown === field.key;
          const selectedLabel = field.options.find(
            (o) => o.value === value,
          )?.label;
          const otherConfig = OTHER_INPUT_CONFIG[field.key];
          const showOtherInput = otherConfig && value === "other";

          return (
            <View key={field.key}>
              <FieldLabel label={field.label} />
              <TouchableOpacity
                className="bg-[#f5f5f5] rounded-[22px] border border-gray-100 flex-row justify-between items-center p-4 py-5 mb-2"
                onPress={() => setOpenDropdown(isOpen ? null : field.key)}
              >
                <Text
                  className={`text-sm font-sans ${value ? "text-gray-700" : "text-[#B6B6B6]"}`}
                >
                  {selectedLabel ?? `Select ${field.label}`}
                </Text>
                <ChevronRight
                  size={18}
                  color="#9CA3AF"
                  style={{
                    transform: [{ rotate: isOpen ? "-90deg" : "90deg" }],
                  }}
                />
              </TouchableOpacity>

              {isOpen && (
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
                  {field.options.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      className="px-5 py-4"
                      onPress={() => {
                        const updates: Record<string, any> = {
                          ...data,
                          [field.key]: opt.value,
                        };
                        if (opt.value !== "other" && otherConfig) {
                          updates[otherConfig.key] = "";
                        }
                        onChange(updates);
                        setOpenDropdown(null);
                      }}
                    >
                      <Text className="text-sm text-gray-700 font-sans">
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* "Other" custom text input */}
              {showOtherInput && (
                <View className="mb-3">
                  <FieldLabel label={otherConfig.label} required />
                  <InputField
                    value={data[otherConfig.key] ?? ""}
                    onChangeText={(t) => setVal(otherConfig.key, t)}
                    placeholder={`Describe ${field.label.toLowerCase()}...`}
                  />
                </View>
              )}
            </View>
          );
        }

        // ── Boolean ─────────────────────────────────────────────────────────
        if (field.type === "boolean") {
          return (
            <View key={field.key}>
              <FieldLabel label={field.label} />
              <View className="flex-row gap-2.5 mb-4">
                {[true, false].map((val) => {
                  const sel = value === val;
                  return (
                    <TouchableOpacity
                      key={String(val)}
                      className={`flex-1 flex-row items-center justify-center gap-2 py-3.5 rounded-full ${sel ? "bg-primary" : "bg-gray-100"}`}
                      onPress={() => setVal(field.key, val)}
                    >
                      <Text
                        className={`text-sm font-semibold ${sel ? "text-white" : "text-gray-400"}`}
                      >
                        {val ? "Yes" : "No"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        }

        // ── Text (with numeric keyboard for number fields) ───────────────────
        const isNumeric = NUMERIC_KEYS.includes(field.key);
        return (
          <View key={field.key}>
            <FieldLabel label={field.label} />
            <InputField
              value={value ?? ""}
              onChangeText={(t) => setVal(field.key, t)}
              placeholder={`Enter ${field.label.toLowerCase()}...`}
              keyboardType={isNumeric ? "numeric" : "default"}
            />
            <View className="mb-3" />
          </View>
        );
      })}
    </View>
  );
}
