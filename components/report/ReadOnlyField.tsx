import React from "react";
import { View, Text } from "react-native";

interface Props {
  value: string;
}

export function ReadonlyField({ value }: Props) {
  return (
    <View className="bg-[#F5F5F5] rounded-[22px] px-4 py-5 mb-4 border border-gray-100">
      <Text className="text-[#737373] text-sm font-medium">{value}</Text>
    </View>
  );
}