import React from "react";
import { View, Text, TextInput } from "react-native";

interface Props {
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: any;
  multiline?: boolean;
  numberOfLines?: number;
  prefix?: string;
  returnKeyType?: any;
  onSubmitEditing?: () => void;
  blurOnSubmit?: boolean;
}

export function InputField({
  value, onChangeText, placeholder, keyboardType, multiline,
  numberOfLines, prefix, returnKeyType, onSubmitEditing, blurOnSubmit,
}: Props) {
  const isNumeric = keyboardType === "numeric" || keyboardType === "number-pad";

  const handleFocus = () => {
    if (isNumeric && value === "0") onChangeText("");
  };

  const handleBlur = () => {
    if (isNumeric && value.trim() === "") onChangeText("0");
  };

  return (
    <View
      className={`bg-[#F5F5F5] rounded-[22px] border border-gray-100 flex-row mb-1 ${
        multiline ? "items-start px-3.5 py-3" : "items-center px-3.5"
      }`}
    >
      {prefix && <Text className="text-gray-400 mr-1 py-3.5">{prefix}</Text>}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        onBlur={handleBlur}
        placeholder={placeholder}
        placeholderTextColor="#B6B6B6"
        keyboardType={keyboardType}
        multiline={multiline}
        numberOfLines={numberOfLines}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        blurOnSubmit={blurOnSubmit ?? !multiline}
        style={{
          flex: 1,
          fontSize: 13,
          color: "#374151",
          paddingVertical: multiline ? 0 : 14,
          textAlignVertical: multiline ? "top" : "center",
          minHeight: multiline ? 80 : undefined,
          fontFamily: "Poppins_400Regular",
        }}
      />
    </View>
  );
}