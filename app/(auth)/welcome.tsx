import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import LoginModal from "../../components/auth/LoginModal";

export default function WelcomeScreen() {
  const [showLogin, setShowLogin] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  return (
    <View className="flex-1 bg-white">
      <StatusBar barStyle="dark-content" />
      <SafeAreaView className="flex-1">
        {/* Top — Logo + Brand */}
        <View className="flex-1 items-center justify-center pt-6">
          <Image
            source={require("../../assets/images/logo.png")}
            className="w-40 h-40"
            resizeMode="contain"
          />
          <Text className="text-3xl font-extrabold tracking-wide text-gray-900 mt-4">
            Safe<Text className="text-[#27C291]">Chain</Text>
          </Text>
        </View>

        {/* Bottom — Tagline + Buttons */}
        <View className="px-7 pb-10">
          <Text className="text-2xl font-semibold text-gray-900 leading-9 mb-3">
            Alert Instantly. Connect{"\n"}Reliably. Save Lives.
          </Text>

          <Text className="text-sm text-[#2F2F2F] leading-6 mb-9">
            From fire emergencies to floods and crime alerts, our smart keychain
            device lets you call for help instantly with one click.
          </Text>

          {/* Sign In */}
          <TouchableOpacity
            className="bg-[#27C291] rounded-full py-4 items-center mb-3"
            onPress={() => setShowLogin(true)}
          >
            <Text className="text-white font-bold text-base">Sign In</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      <LoginModal
        visible={showLogin}
        onClose={() => setShowLogin(false)}
        onSwitchToSignup={() => setShowRegister(true)}
      />
    </View>
  );
}
