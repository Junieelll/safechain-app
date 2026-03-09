import { View, Text, TouchableOpacity, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ChevronLeft, Eye, EyeOff } from "lucide-react-native";
import TickCircle from "@/components/icons/TickCircle";
import { useToast } from "@/context/ToastContext";
import { authApi } from "@/api/auth";

interface PasswordField {
  value: string;
  visible: boolean;
}

interface ValidationRule {
  label: string;
  test: (password: string) => boolean;
}

const VALIDATION_RULES: ValidationRule[] = [
  { label: "At least 1 Uppercase", test: (p) => /[A-Z]/.test(p) },
  { label: "At least 1 Number", test: (p) => /[0-9]/.test(p) },
  { label: "At least 8 Characters", test: (p) => p.length >= 8 },
];

export default function ChangePassword() {
  const router = useRouter();
  const { showToast } = useToast();

  const [current, setCurrent] = useState<PasswordField>({
    value: "",
    visible: false,
  });
  const [newPass, setNewPass] = useState<PasswordField>({
    value: "",
    visible: false,
  });
  const [confirm, setConfirm] = useState<PasswordField>({
    value: "",
    visible: false,
  });
  const [isLoading, setIsLoading] = useState(false);

  const passedRules = VALIDATION_RULES.filter((r) =>
    r.test(newPass.value),
  ).length;
  const passwordsMatch =
    newPass.value === confirm.value && confirm.value !== "";
  const passwordMismatch =
    confirm.value !== "" && newPass.value !== confirm.value;

  const getStrengthColor = () => {
    if (newPass.value === "") return "#E5E7EB";
    if (passedRules <= 1) return "#FF6B6B";
    if (passedRules === 2) return "#FFCC55";
    return "#27C291";
  };

  const getStrengthLabel = () => {
    if (newPass.value === "") return "";
    if (passedRules <= 1) return "Weak";
    if (passedRules === 2) return "Medium";
    return "Strong";
  };

  const handleSave = async () => {
    if (!current.value.trim()) {
      showToast("Please enter your current password.");
      return;
    }
    if (passedRules < 3) {
      showToast("New password does not meet all requirements.");
      return;
    }
    if (!passwordsMatch) {
      showToast("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await authApi.changePassword({
        current_password: current.value,
        new_password: newPass.value,
        new_password_confirmation: confirm.value,
      });

      if (res.success) {
        showToast({
          message: "Password changed successfully.",
          type: "success",
        });
        router.back();
      } else {
        showToast(res.message ?? "Failed to change password.");
      }
    } catch (err: any) {
      const data = err?.response?.data;

      if (data?.errors?.current_password) {
        showToast(data.errors.current_password[0]);
      } else if (data?.errors?.new_password) {
        showToast(data.errors.new_password[0]);
      } else if (data?.errors?.new_password_confirmation) {
        showToast(data.errors.new_password_confirmation[0]);
      } else if (data?.message) {
        showToast(data.message);
      } else {
        showToast("Failed to change password. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const renderInput = (
    label: string,
    field: PasswordField,
    onChange: (val: string) => void,
    onToggle: () => void,
    placeholder: string,
    hasError?: boolean,
    errorMessage?: string,
  ) => (
    <View className="mb-5">
      <Text className="text-gray-700 text-sm font-semibold font-sans mb-2">
        {label}
      </Text>
      <View
        style={{
          backgroundColor: hasError ? "#FFF5F5" : "#F1F5F9",
          borderRadius: 22,
          height: 52,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
          borderWidth: hasError ? 2 : 0,
          borderColor: hasError ? "#FF6B6B" : "transparent",
        }}
      >
        <TextInput
          value={field.value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor="#9CA3AF"
          secureTextEntry={!field.visible}
          autoCapitalize="none"
          style={{
            flex: 1,
            fontSize: 14,
            color: "#111827",
            fontFamily: "Poppins_400Regular",
            includeFontPadding: false,
            padding: 0,
          }}
        />
        <TouchableOpacity
          onPress={onToggle}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          {field.visible ? (
            <EyeOff size={18} color="#9CA3AF" />
          ) : (
            <Eye size={18} color="#9CA3AF" />
          )}
        </TouchableOpacity>
      </View>

      {hasError && errorMessage && (
        <Text
          style={{
            color: "#FF6B6B",
            fontSize: 12,
            fontFamily: "Poppins_500Medium",
            marginTop: 6,
            marginLeft: 4,
          }}
        >
          {errorMessage}
        </Text>
      )}
    </View>
  );

  return (
    <>
      <StatusBar style="dark" backgroundColor="#F4F4F4" />
      <SafeAreaView className="flex-1 bg-white">
        <View className="flex-1">
          {/* Header */}
          <View className="flex-row items-center justify-between px-6 pt-4 pb-4">
            <TouchableOpacity
              className="w-10 h-10 bg-[#F1F5F9] rounded-2xl items-center justify-center"
              onPress={() => router.back()}
            >
              <ChevronLeft size={22} color="#374151" />
            </TouchableOpacity>
            <Text className="text-[#3e3e3e] text-base font-semibold font-sans">
              Change Password
            </Text>
            <View className="w-10" />
          </View>

          {/* Content */}
          <View className="flex-1 justify-between px-6 pb-8">
            <View>
              {renderInput(
                "Current Password",
                current,
                (val) => setCurrent((p) => ({ ...p, value: val })),
                () => setCurrent((p) => ({ ...p, visible: !p.visible })),
                "Enter your current password",
              )}
              {renderInput(
                "New Password",
                newPass,
                (val) => setNewPass((p) => ({ ...p, value: val })),
                () => setNewPass((p) => ({ ...p, visible: !p.visible })),
                "Create your new password",
              )}
              {renderInput(
                "Confirm New Password",
                confirm,
                (val) => setConfirm((p) => ({ ...p, value: val })),
                () => setConfirm((p) => ({ ...p, visible: !p.visible })),
                "Confirm your new password",
                passwordMismatch,
                "Passwords do not match",
              )}

              {/* Strength Bar */}
              {newPass.value !== "" && (
                <View className="mb-4">
                  <View
                    style={{ flexDirection: "row", gap: 6, marginBottom: 4 }}
                  >
                    {[1, 2, 3].map((i) => (
                      <View
                        key={i}
                        style={{
                          flex: 1,
                          height: 6,
                          borderRadius: 99,
                          backgroundColor:
                            i === 1 && passedRules === 0
                              ? "#FF6B6B"
                              : i <= passedRules
                                ? getStrengthColor()
                                : "#E5E7EB",
                        }}
                      />
                    ))}
                  </View>
                  <Text
                    className="text-xs font-medium font-sans"
                    style={{ color: getStrengthColor() }}
                  >
                    {getStrengthLabel()} password
                  </Text>
                </View>
              )}

              {/* Validation Rules */}
              <View className="mb-2">
                <Text className="text-gray-500 text-xs font-sans mb-2">
                  Password must contain:
                </Text>
                {VALIDATION_RULES.map((rule, index) => {
                  const passed = rule.test(newPass.value);
                  return (
                    <View
                      key={index}
                      className="flex-row items-center gap-2 mb-1"
                    >
                      <TickCircle
                        size={20}
                        color={passed ? "#27C291" : "#9CA3AF"}
                      />
                      <Text
                        className="text-xs font-medium"
                        style={{ color: passed ? "#27C291" : "#9CA3AF" }}
                      >
                        {rule.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Save Button */}
            <TouchableOpacity
              className="bg-primary rounded-full py-4 items-center justify-center"
              onPress={handleSave}
              disabled={isLoading}
              style={{ opacity: isLoading ? 0.7 : 1 }}
            >
              <Text className="text-white text-base font-semibold font-sans">
                {isLoading ? "Saving..." : "Save Changes"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}
