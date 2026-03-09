import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Image,
  Alert,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuthStore } from "@/store/authStore";
import { useState } from "react";
import { ChevronLeft } from "lucide-react-native";
import { Shadow } from "react-native-shadow-2";
import { useToast } from "@/context/ToastContext";
import { authApi } from "@/api/auth";

import ProfileCircle from "@/components/icons/ProfileCircle";
import Edit from "@/components/icons/Edit";

import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";

export default function PersonalInformation() {
  const { user, setUser } = useAuthStore();
  const router = useRouter();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState(user?.name || "");
  const [username, setUsername] = useState(user?.username || "");
  const [isLoading, setIsLoading] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const hasChanges =
    fullName.trim() !== (user?.name ?? "") ||
    username.trim() !== (user?.username ?? "");

  const [pictureUri, setPictureUri] = useState<string | null>(
    user?.profile_picture_url ?? null,
  );

  const handlePickImage = async () => {
    Alert.alert(
      "Update Profile Picture",
      "Choose an option",
      [
        {
          text: "Choose from Gallery",
          onPress: () => openGallery(),
        },
        {
          text: "Take a Photo",
          onPress: () => openCamera(),
        },
        {
          text: "Cancel",
          style: "cancel",
        },
      ],
      { cancelable: true },
    );
  };

  const openGallery = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Permission Required",
          "Please allow access to your photos.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }

      // This will open Vivo Albums, Google Photos, or Gallery
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled) {
        await uploadImage(result.assets[0].uri);
        return;
      }
    } catch (err) {
      console.log("Gallery failed, fallback to Files", err);
    }

    // Fallback: Files app
    const fileResult = await DocumentPicker.getDocumentAsync({
      type: "image/*",
      copyToCacheDirectory: true,
    });

    if (!fileResult.canceled) {
      await uploadImage(fileResult.assets[0].uri);
    }
  };

  const openCamera = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      showToast("Permission to access camera is required.");
      return;
    }

    try {
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        exif: false,
      });

      if (!result.canceled) {
        await uploadImage(result.assets[0].uri);
      }
    } catch {
      showToast("Unable to open camera.");
    }
  };

  const uploadImage = async (uri: string) => {
    setIsUploadingPhoto(true);
    try {
      const res = await authApi.uploadProfilePicture(uri);
      if (res.success && res.data) {
        setPictureUri(res.data.profile_picture_url);
        await setUser({
          ...user!,
          profile_picture: res.data.profile_picture,
          profile_picture_url: res.data.profile_picture_url,
        });
        showToast({ message: "Profile picture updated.", type: "success" });
      }
    } catch {
      showToast("Failed to upload picture.");
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSave = async () => {
    if (!fullName.trim()) {
      showToast("Full name is required.");
      return;
    }
    if (!username.trim()) {
      showToast("Username is required.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await authApi.updateProfile({
        name: fullName,
        username: username,
      });

      if (res.success && res.data) {
        await setUser(res.data);
        showToast({
          message: "Information updated successfully.",
          type: "success",
        });
      } else {
        showToast(res.message ?? "Failed to update information.");
      }
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.errors?.username) {
        showToast(data.errors.username[0]);
      } else if (data?.errors?.name) {
        showToast(data.errors.name[0]);
      } else if (data?.message) {
        showToast(data.message);
      } else {
        showToast("Failed to update information. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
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
              Personal Information
            </Text>
            <View className="w-10" />
          </View>

          <View className="flex-1 justify-between px-6 pb-8">
            <View>
              {/* Profile Picture Section */}
              <View className="items-center pt-6 pb-8">
                <TouchableOpacity
                  onPress={handlePickImage}
                  disabled={isUploadingPhoto}
                  activeOpacity={0.8}
                  className="w-[100px] h-[100px] rounded-full items-center justify-center mb-3 border-4 border-primary/30 bg-primary/10"
                >
                  {pictureUri ? (
                    <Image
                      source={{ uri: pictureUri }}
                      style={{ width: 92, height: 92, borderRadius: 999 }}
                    />
                  ) : (
                    <ProfileCircle size={95} color="#27C291" />
                  )}
                </TouchableOpacity>

                <View className="flex-row items-center gap-2 mb-1">
                  <Text className="text-gray-900 text-lg font-semibold font-sans">
                    {user?.name || "Responder"}
                  </Text>
                  <View className="bg-primary px-2.5 py-0.5 rounded-full">
                    <Text className="text-white text-xs font-medium font-sans">
                      {user?.role?.toUpperCase() || "RESPONDER"}
                    </Text>
                  </View>
                </View>

                <Text className="text-gray-500 text-xs font-sans mb-4">
                  Responder ID: {user?.user_id || "RSP-2025-001"}
                </Text>

                <Shadow
                  distance={13}
                  startColor={"rgba(39, 194, 145, 0.1)"}
                  offset={[0, 2]}
                  style={{ borderRadius: 99 }}
                >
                  <TouchableOpacity
                    className="flex-row items-center gap-2 bg-primary px-5 py-2.5 rounded-full"
                    onPress={handlePickImage}
                    disabled={isUploadingPhoto}
                    style={{ opacity: isUploadingPhoto ? 0.7 : 1 }}
                  >
                    <Edit size={14} color="#fff" />
                    <Text className="text-white text-sm font-medium font-sans">
                      {isUploadingPhoto ? "Uploading..." : "Edit Picture"}
                    </Text>
                  </TouchableOpacity>
                </Shadow>
              </View>

              {/* Form Fields */}
              <View className="mb-5">
                <Text className="text-gray-700 text-sm font-semibold font-sans mb-2">
                  Full Name
                </Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Enter your full name"
                  placeholderTextColor="#9CA3AF"
                  style={{
                    backgroundColor: "#F1F5F9",
                    borderRadius: 22,
                    paddingHorizontal: 16,
                    fontSize: 14,
                    color: "#111827",
                    fontFamily: "Poppins_400Regular",
                    includeFontPadding: false,
                    height: 52,
                  }}
                />
              </View>

              <View className="mb-5">
                <Text className="text-gray-700 text-sm font-semibold font-sans mb-2">
                  Username
                </Text>
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder="@username"
                  placeholderTextColor="#9CA3AF"
                  autoCapitalize="none"
                  style={{
                    backgroundColor: "#F1F5F9",
                    borderRadius: 22,
                    paddingHorizontal: 16,
                    fontSize: 14,
                    color: "#111827",
                    fontFamily: "Poppins_400Regular",
                    includeFontPadding: false,
                    height: 52,
                  }}
                />
              </View>
            </View>

            {hasChanges && (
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
            )}
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}
