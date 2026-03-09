import React from "react";
import { Text } from "react-native";

interface Props {
  label: string;
  required?: boolean;
}

export function FieldLabel({ label, required }: Props) {
  return (
    <Text className="text-[11px] font-semibold text-gray-500 tracking-widest mb-1.5 uppercase">
      {label}
      {required && <Text className="text-red-400"> *</Text>}
    </Text>
  );
}