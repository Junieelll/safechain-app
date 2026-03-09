import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  Image,
} from "react-native";
import { ArrowLeft, Eye, EyeOff, Check, AlertCircle } from "lucide-react-native";
import { useAuthStore } from "../../store/authStore";

const { height } = Dimensions.get("window");

interface RegisterModalProps {
  visible: boolean;
  onClose: () => void;
  onSwitchToLogin: () => void;
}

interface FieldErrors {
  name?: string;
  username?: string;
  password?: string;
  password_confirmation?: string;
  terms?: string;
}

export default function RegisterModal({
  visible,
  onClose,
  onSwitchToLogin,
}: RegisterModalProps) {
  const slideAnim = useRef(new Animated.Value(height)).current;

  const [signupName, setSignupName] = useState("");
  const [signupUsername, setSignupUsername] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const [generalError, setGeneralError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const { register, isLoading } = useAuthStore();

  useEffect(() => {
    if (visible) {
      slideAnim.setValue(height);
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        tension: 50,
        friction: 8,
      }).start();
    }
  }, [visible]);

  const resetForm = () => {
    setSignupName("");
    setSignupUsername("");
    setSignupPassword("");
    setSignupConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setAgreedToTerms(false);
    setGeneralError(null);
    setFieldErrors({});
  };

  const handleClose = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      resetForm();
      onClose();
    });
  };

  const handleSwitchToLogin = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      resetForm();
      onClose();
      setTimeout(() => onSwitchToLogin(), 50);
    });
  };

  // Clear individual field errors on change
  const handleNameChange = (text: string) => {
    setSignupName(text);
    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
    if (generalError) setGeneralError(null);
  };

  const handleUsernameChange = (text: string) => {
    setSignupUsername(text);
    if (fieldErrors.username) setFieldErrors((p) => ({ ...p, username: undefined }));
    if (generalError) setGeneralError(null);
  };

  const handlePasswordChange = (text: string) => {
    setSignupPassword(text);
    if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
    if (generalError) setGeneralError(null);
  };

  const handleConfirmPasswordChange = (text: string) => {
    setSignupConfirmPassword(text);
    if (fieldErrors.password_confirmation)
      setFieldErrors((p) => ({ ...p, password_confirmation: undefined }));
    if (generalError) setGeneralError(null);
  };

  const handleSignup = async () => {
    setGeneralError(null);
    setFieldErrors({});

    // Client-side validation
    const errors: FieldErrors = {};
    if (!signupName) errors.name = "Full name is required";
    if (!signupUsername) errors.username = "Username is required";
    if (!signupPassword) errors.password = "Password is required";
    else if (signupPassword.length < 6)
      errors.password = "Password must be at least 6 characters";
    if (!signupConfirmPassword)
      errors.password_confirmation = "Please confirm your password";
    else if (signupPassword !== signupConfirmPassword)
      errors.password_confirmation = "Passwords do not match";
    if (!agreedToTerms) errors.terms = "You must agree to the Terms and Policy";

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    try {
      await register({
        name: signupName,
        username: signupUsername,
        password: signupPassword,
        password_confirmation: signupConfirmPassword,
      });
      handleClose();
    } catch (error: any) {
      const data = error?.response?.data || error?.data;

      if (data?.errors) {
        const apiErrors: FieldErrors = {};
        let hasFieldError = false;

        if (data.errors.name) {
          apiErrors.name = Array.isArray(data.errors.name)
            ? data.errors.name[0]
            : data.errors.name;
          hasFieldError = true;
        }
        if (data.errors.username) {
          apiErrors.username = Array.isArray(data.errors.username)
            ? data.errors.username[0]
            : data.errors.username;
          hasFieldError = true;
        }
        if (data.errors.password) {
          apiErrors.password = Array.isArray(data.errors.password)
            ? data.errors.password[0]
            : data.errors.password;
          hasFieldError = true;
        }
        if (data.errors.password_confirmation) {
          apiErrors.password_confirmation = Array.isArray(
            data.errors.password_confirmation
          )
            ? data.errors.password_confirmation[0]
            : data.errors.password_confirmation;
          hasFieldError = true;
        }

        if (hasFieldError) {
          setFieldErrors(apiErrors);
        } else {
          setGeneralError(
            data.message || "Something went wrong. Please try again."
          );
        }
      } else {
        setGeneralError(
          error?.response?.data?.message ||
            error?.message ||
            "Unable to create account. Please try again."
        );
      }
    }
  };

  const inputBase =
    "rounded-[22px] px-[16px] py-[18px] bg-[#F1F5F9] text-base font-sans text-gray-900";
  const inputError =
    "rounded-[22px] px-[16px] py-[18px] bg-[#FFF1F1] text-base font-sans text-gray-900 border-2 border-red-400";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={handleClose}
    >
      {/* Green overlay */}
      <View className="flex-1 bg-[#27C291]">
        {/* Back button in overlay */}
        <TouchableOpacity
          className="mt-7 mb-[75px] ml-5 w-10 h-10 items-center justify-center"
          onPress={handleClose}
        >
          <ArrowLeft size={26} color="white" />
        </TouchableOpacity>

        {/* Slide-up white card */}
        <Animated.View style={{ transform: [{ translateY: slideAnim }] }}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            {/* Logo floating above card */}
            <View className="flex-1 items-center justify-center absolute -top-[29px] left-5 z-10">
              <View className="w-[82px] h-[82px] bg-[#D1F4ED] rounded-[99px] items-center justify-center mb-4">
                <Image
                  source={require("../../assets/images/logo.png")}
                  className="w-13 h-[52px]"
                  resizeMode="contain"
                />
              </View>
            </View>

            <View className="bg-white rounded-t-[40px]">
              <ScrollView
                className="h-full relative"
                contentContainerStyle={{
                  paddingHorizontal: 24,
                  paddingTop: 28,
                  paddingBottom: 32,
                }}
                keyboardShouldPersistTaps="handled"
              >
                <Text className="text-[#27C291] text-center mb-6 text-2xl font-semibold tracking-wide">
                  Sign Up
                </Text>

                {/* General error banner */}
                {generalError && (
                  <View className="flex-row items-center bg-red-50 border border-red-300 rounded-2xl px-4 py-3 mb-5">
                    <AlertCircle size={18} color="#EF4444" />
                    <Text className="text-red-500 text-sm ml-2 flex-1 font-sans">
                      {generalError}
                    </Text>
                  </View>
                )}

                {/* Full Name */}
                <View className="mb-5">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Full Name
                  </Text>
                  <TextInput
                    className={fieldErrors.name ? inputError : inputBase}
                    placeholder="Enter your Full Name"
                    placeholderTextColor="#9CA3AF"
                    value={signupName}
                    onChangeText={handleNameChange}
                    editable={!isLoading}
                  />
                  {fieldErrors.name && (
                    <View className="flex-row items-center mt-1.5 ml-1">
                      <AlertCircle size={14} color="#EF4444" />
                      <Text className="text-red-400 text-xs ml-1 font-sans">
                        {fieldErrors.name}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Username */}
                <View className="mb-5">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Username
                  </Text>
                  <TextInput
                    className={fieldErrors.username ? inputError : inputBase}
                    placeholder="@username"
                    placeholderTextColor="#9CA3AF"
                    value={signupUsername}
                    onChangeText={handleUsernameChange}
                    autoCapitalize="none"
                    editable={!isLoading}
                  />
                  {fieldErrors.username && (
                    <View className="flex-row items-center mt-1.5 ml-1">
                      <AlertCircle size={14} color="#EF4444" />
                      <Text className="text-red-400 text-xs ml-1 font-sans">
                        {fieldErrors.username}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Password */}
                <View className="mb-5">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Password
                  </Text>
                  <View className="relative">
                    <TextInput
                      className={fieldErrors.password ? inputError : inputBase}
                      placeholder="Create a password"
                      placeholderTextColor="#9CA3AF"
                      value={signupPassword}
                      onChangeText={handlePasswordChange}
                      secureTextEntry={!showPassword}
                      editable={!isLoading}
                    />
                    <TouchableOpacity
                      className="absolute right-4 top-4"
                      onPress={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? (
                        <EyeOff size={22} color="#9CA3AF" />
                      ) : (
                        <Eye size={22} color="#9CA3AF" />
                      )}
                    </TouchableOpacity>
                  </View>
                  {fieldErrors.password && (
                    <View className="flex-row items-center mt-1.5 ml-1">
                      <AlertCircle size={14} color="#EF4444" />
                      <Text className="text-red-400 text-xs ml-1 font-sans">
                        {fieldErrors.password}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Confirm Password */}
                <View className="mb-5">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Confirm Password
                  </Text>
                  <View className="relative">
                    <TextInput
                      className={
                        fieldErrors.password_confirmation ? inputError : inputBase
                      }
                      placeholder="Confirm your password"
                      placeholderTextColor="#9CA3AF"
                      value={signupConfirmPassword}
                      onChangeText={handleConfirmPasswordChange}
                      secureTextEntry={!showConfirmPassword}
                      editable={!isLoading}
                    />
                    <TouchableOpacity
                      className="absolute right-4 top-4"
                      onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                    >
                      {showConfirmPassword ? (
                        <EyeOff size={22} color="#9CA3AF" />
                      ) : (
                        <Eye size={22} color="#9CA3AF" />
                      )}
                    </TouchableOpacity>
                  </View>
                  {fieldErrors.password_confirmation && (
                    <View className="flex-row items-center mt-1.5 ml-1">
                      <AlertCircle size={14} color="#EF4444" />
                      <Text className="text-red-400 text-xs ml-1 font-sans">
                        {fieldErrors.password_confirmation}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Terms checkbox */}
                <TouchableOpacity
                  className="flex-row items-center mb-6"
                  onPress={() => {
                    setAgreedToTerms(!agreedToTerms);
                    if (fieldErrors.terms)
                      setFieldErrors((p) => ({ ...p, terms: undefined }));
                  }}
                >
                  <View
                    className={`w-5 h-5 rounded-[6px] border-2 mr-2 items-center justify-center ${
                      fieldErrors.terms
                        ? "border-red-400 bg-red-50"
                        : agreedToTerms
                        ? "bg-[#27C291] border-[#27C291]"
                        : "border-gray-300 bg-[#D9D9D9]"
                    }`}
                  >
                    {agreedToTerms && <Check size={12} color="white" />}
                  </View>
                  <View className="flex-1">
                    <Text className="text-[#848484] text-sm font-sans">
                      I agree to SafeChain&apos;s{" "}
                      <Text className="text-[#27C291] font-semibold">
                        Terms and Policy
                      </Text>
                    </Text>
                    {fieldErrors.terms && (
                      <Text className="text-red-400 text-xs mt-0.5 font-sans">
                        {fieldErrors.terms}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>

                {/* Sign Up Button */}
                <TouchableOpacity
                  className={`rounded-full py-4 items-center ${
                    isLoading ? "bg-[#a7e8d6]" : "bg-[#27C291]"
                  }`}
                  onPress={handleSignup}
                  disabled={isLoading}
                >
                  <Text className="text-white font-bold text-base">
                    {isLoading ? "Creating Account..." : "Sign Up"}
                  </Text>
                </TouchableOpacity>

                {/* Switch to Login */}
                <View className="flex-row justify-center mt-5">
                  <Text className="text-gray-500 text-sm font-sans">
                    Already have an account?{" "}
                  </Text>
                  <TouchableOpacity onPress={handleSwitchToLogin} disabled={isLoading}>
                    <Text className="text-[#27C291] text-sm font-sans">
                      Sign In
                    </Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Animated.View>
      </View>
    </Modal>
  );
}