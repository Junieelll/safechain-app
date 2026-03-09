import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
} from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuthStore } from "../../store/authStore";

const { height } = Dimensions.get("window");

interface LoginModalProps {
  visible: boolean;
  onClose: () => void;
  onSwitchToSignup: () => void;
}

interface FieldErrors {
  username?: string;
  password?: string;
}

export default function LoginModal({
  visible,
  onClose,
  onSwitchToSignup,
}: LoginModalProps) {
  const slideAnim = useRef(new Animated.Value(height)).current;

  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [generalError, setGeneralError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const { login, isLoading } = useAuthStore();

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

  const resetErrors = () => {
    setGeneralError(null);
    setFieldErrors({});
  };

  const handleClose = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      setLoginUsername("");
      setLoginPassword("");
      setShowPassword(false);
      setRememberMe(false);
      resetErrors();
      onClose();
    });
  };

  // Clear field error as user types
  const handleUsernameChange = (text: string) => {
    setLoginUsername(text);
    if (fieldErrors.username) {
      setFieldErrors((prev) => ({ ...prev, username: undefined }));
    }
    if (generalError) setGeneralError(null);
  };

  const handlePasswordChange = (text: string) => {
    setLoginPassword(text);
    if (fieldErrors.password) {
      setFieldErrors((prev) => ({ ...prev, password: undefined }));
    }
    if (generalError) setGeneralError(null);
  };

  const handleLogin = async () => {
  resetErrors();

  // Client-side field validation
  const errors: FieldErrors = {};
  if (!loginUsername) errors.username = "Username is required";
  if (!loginPassword) errors.password = "Password is required";

  if (Object.keys(errors).length > 0) {
    setFieldErrors(errors);
    return;
  }

  try {
    console.log('🔐 LoginModal: Starting login...', { rememberMe });
    await login(
      { username: loginUsername, password: loginPassword },
      rememberMe  // ← Pass this
    );
    
    console.log('✅ LoginModal: Login successful, closing modal...');
    handleClose();
    
    // Check auth state after login
    setTimeout(() => {
      const { isAuthenticated, user } = useAuthStore.getState();
      console.log('📊 LoginModal: Auth state after login:', {
        isAuthenticated,
        userRole: user?.role,
        userId: user?.user_id
      });
    }, 500);
    
  } catch (error: any) {
    console.error('❌ LoginModal: Login failed:', error);
    // ... rest of your error handling
    const data = error?.response?.data || error?.data;

    if (data?.errors) {
      const apiErrors: FieldErrors = {};
      let hasFieldError = false;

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

      if (hasFieldError) {
        setFieldErrors(apiErrors);
      } else {
        setGeneralError(
          data.message || "Something went wrong. Please try again.",
        );
      }
    } else {
      setGeneralError(
        error?.response?.data?.message ||
          error?.message ||
          "Invalid username or password.",
      );
    }
  }
};

  const handleSwitchToSignup = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      setLoginUsername("");
      setLoginPassword("");
      resetErrors();
      onClose();
      setTimeout(() => onSwitchToSignup(), 50);
    });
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
        {/* Back button */}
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
            {/* Logo */}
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
                  Sign In
                </Text>

                {/* ── General error banner ── */}
                {generalError && (
                  <View className="flex-row items-center bg-red-50 border border-red-300 rounded-2xl px-4 py-3 mb-5">
                    <AlertCircle size={18} color="#EF4444" />
                    <Text className="text-red-500 text-sm ml-2 flex-1 font-sans">
                      {generalError}
                    </Text>
                  </View>
                )}

                {/* Username */}
                <View className="mb-5">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Username
                  </Text>
                  <TextInput
                    className={fieldErrors.username ? inputError : inputBase}
                    placeholder="@username"
                    placeholderTextColor="#9CA3AF"
                    value={loginUsername}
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
                <View className="mb-6">
                  <Text className="text-gray-900 font-semibold text-base mb-2">
                    Password
                  </Text>
                  <View className="relative">
                    <TextInput
                      className={fieldErrors.password ? inputError : inputBase}
                      placeholder="Enter your password"
                      placeholderTextColor="#9CA3AF"
                      value={loginPassword}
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

                {/* Remember Me & Forgot Password */}
                <View className="flex-row items-center justify-between mb-6">
                  <TouchableOpacity
                    className="flex-row items-center"
                    onPress={() => setRememberMe(!rememberMe)}
                  >
                    <View
                      className={`w-5 h-5 rounded-[6px] border-2 mr-2 items-center justify-center ${
                        rememberMe
                          ? "bg-[#27C291] border-[#27C291]"
                          : "border-gray-300 bg-[#D9D9D9]"
                      }`}
                    >
                      {rememberMe && <Check size={12} color="white" />}
                    </View>
                    <Text className="text-[#848484] text-sm font-sans">
                      Remember me
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity>
                    <Text className="text-[#27C291] text-sm font-sans">
                      Forgot Password
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Sign In Button */}
                <TouchableOpacity
                  className={`rounded-full py-4 items-center ${
                    isLoading ? "bg-[#a7e8d6]" : "bg-[#27C291]"
                  }`}
                  onPress={handleLogin}
                  disabled={isLoading}
                >
                  <Text className="text-white font-bold text-base">
                    {isLoading ? "Signing in..." : "Sign In"}
                  </Text>
                </TouchableOpacity>

                {/* Switch to Signup */}
                <View className="flex-row justify-center mt-5">
                  <Text className="text-gray-500 text-sm font-sans">
                    Don&apos;t have an account?{" "}
                  </Text>
                  <TouchableOpacity
                    onPress={handleSwitchToSignup}
                    disabled={isLoading}
                  >
                    <Text className="text-[#27C291] text-sm font-sans">
                      Sign Up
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
