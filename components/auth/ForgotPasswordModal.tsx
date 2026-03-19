import { ArrowLeft, MapPin, Clock, Info } from "lucide-react-native";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  Dimensions,
  Image,
  Modal,
  Text,
  TouchableOpacity,
  View,
  ScrollView,
} from "react-native";

const { height } = Dimensions.get("window");

interface ForgotPasswordModalProps {
  visible: boolean;
  onClose: () => void;
}

export default function ForgotPasswordModal({
  visible,
  onClose,
}: ForgotPasswordModalProps) {
  const slideAnim = useRef(new Animated.Value(height)).current;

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

  const handleClose = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      onClose();
    });
  };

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
          className="mt-10 mb-[65px] ml-5 w-10 h-10 items-center justify-center"
          onPress={handleClose}
        >
          <ArrowLeft size={26} color="white" />
        </TouchableOpacity>

        {/* Slide-up white card */}
        <Animated.View
          style={{ transform: [{ translateY: slideAnim }], flex: 1 }}
        >
          {/* Logo badge */}
          <View className="flex-1 items-center justify-center absolute -top-[29px] left-5 z-10">
            <View className="w-[82px] h-[82px] bg-[#D1F4ED] rounded-[99px] items-center justify-center mb-4">
              <Image
                source={require("../../assets/images/logo.png")}
                className="w-13 h-[52px]"
                resizeMode="contain"
              />
            </View>
          </View>

          <View className="bg-white rounded-t-[40px] flex-1">
            <ScrollView
              contentContainerStyle={{
                paddingHorizontal: 24,
                paddingTop: 28,
                paddingBottom: 40,
              }}
              keyboardShouldPersistTaps="handled"
            >
              {/* Title */}
              <Text className="text-[#27C291] text-center mb-2 text-2xl font-semibold tracking-wide">
                Forgot Password?
              </Text>
              <Text className="text-gray-400 text-center text-sm font-sans mb-8">
                Here&apos;s how to get your password reset.
              </Text>

              {/* Info banner */}
              <View className="flex-row items-start bg-[#F0FDF9] border border-[#A7F3D0] rounded-2xl px-4 py-4 mb-6">
                <Info size={18} color="#27C291" style={{ marginTop: 1 }} />
                <Text className="text-[#065F46] text-sm ml-3 flex-1 font-sans leading-5">
                  Your responder account is managed by your barangay admin.
                  Only they can reset your password for you.
                </Text>
              </View>

              {/* Steps */}
              <Text className="text-gray-900 font-semibold text-base mb-4">
                What to do:
              </Text>

              {/* Step 1 */}
              <View className="flex-row items-start mb-5">
                <View className="w-9 h-9 rounded-full bg-[#27C291] items-center justify-center mr-4 mt-0.5">
                  <Text className="text-white font-bold text-sm">1</Text>
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center mb-1">
                    <MapPin size={15} color="#27C291" />
                    <Text className="text-gray-900 font-semibold text-sm ml-1.5">
                      Visit Your Barangay Hall
                    </Text>
                  </View>
                  <Text className="text-gray-500 text-sm font-sans leading-5">
                    Go to your barangay hall and look for the admin who manages
                    the SafeChain system.
                  </Text>
                </View>
              </View>

              {/* Vertical connector */}
              <View className="w-px h-4 bg-[#D1FAE5] ml-[17px] mb-5" />

              {/* Step 2 */}
              <View className="flex-row items-start mb-8">
                <View className="w-9 h-9 rounded-full bg-[#27C291] items-center justify-center mr-4 mt-0.5">
                  <Text className="text-white font-bold text-sm">2</Text>
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center mb-1">
                    <Clock size={15} color="#27C291" />
                    <Text className="text-gray-900 font-semibold text-sm ml-1.5">
                      Ask the Admin to Reset Your Password
                    </Text>
                  </View>
                  <Text className="text-gray-500 text-sm font-sans leading-5">
                    Request the barangay admin to reset your responder account
                    password. They will provide you with your new credentials.
                  </Text>
                </View>
              </View>

              {/* Note */}
              <View className="bg-[#F8FAFC] rounded-2xl px-4 py-4 mb-8">
                <Text className="text-gray-400 text-xs font-sans leading-5 text-center">
                  Office hours are typically{" "}
                  <Text className="text-[#27C291] font-semibold">
                    Monday – Friday, 8AM – 5PM
                  </Text>
                  .
                </Text>
              </View>

              {/* Back to Sign In */}
              <TouchableOpacity
                className="rounded-full py-4 items-center bg-[#27C291]"
                onPress={handleClose}
              >
                <Text className="text-white font-bold text-base">
                  Back to Sign In
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}