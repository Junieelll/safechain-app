import { forwardRef, useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  Image,
  Animated,
  Alert,
  Modal,
  Dimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Audio } from "expo-av";
import { Video as ExpoVideo, ResizeMode } from "expo-av";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "@/components/common/BottomSheet";
import {
  fetchEvidence,
  uploadEvidence,
  deleteEvidence,
  Evidence,
} from "@/api/evidence";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/context/ToastContext";
import {
  Trash,
  X,
  Play,
  Pause,
  FileText,
  SkipBack,
  SkipForward,
} from "lucide-react-native";
import CameraIcon from "@/components/icons/Camera";
import Document from "@/components/icons/Document";
import Mic from "@/components/icons/Mic";
import Video from "@/components/icons/Video";
import Folder from "@/components/icons/Folder";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

interface AddEvidenceSheetProps {
  incidentId: string;
}

const AddEvidenceSheet = forwardRef<BottomSheetModal, AddEvidenceSheetProps>(
  ({ incidentId }, ref) => {
    const { user } = useAuthStore();
    const { showToast } = useToast();

    const [uploadProgress, setUploadProgress] = useState(0);

    const [evidence, setEvidence] = useState<Evidence[]>([]);
    const [loading, setLoading] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [recording, setRecording] = useState<Audio.Recording | null>(null);

    // ── Preview modal state ───────────────────────────────────────────────
    const [preview, setPreview] = useState<Evidence | null>(null);
    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [audioProgress, setAudioProgress] = useState(0);
    const [audioDuration, setAudioDuration] = useState(0);
    const [audioPosition, setAudioPosition] = useState(0);

    // ── Recording waveform (5 bars) ───────────────────────────────────────
    const wave1 = useRef(new Animated.Value(0)).current;
    const wave2 = useRef(new Animated.Value(0)).current;
    const wave3 = useRef(new Animated.Value(0)).current;
    const wave4 = useRef(new Animated.Value(0)).current;
    const wave5 = useRef(new Animated.Value(0)).current;

    // ── Playback waveform (30 bars) ───────────────────────────────────────
    const playbackWaves = useRef(
      Array.from({ length: 30 }, () => new Animated.Value(0.3)),
    ).current;
    const playbackAnim = useRef<Animated.CompositeAnimation | null>(null);

    // ── Recording waveform effect ─────────────────────────────────────────
    useEffect(() => {
      if (!recording) {
        [wave1, wave2, wave3, wave4, wave5].forEach((w) => w.stopAnimation());
        return;
      }
      const animate = (wave: Animated.Value, delay: number) =>
        Animated.loop(
          Animated.sequence([
            Animated.timing(wave, {
              toValue: 1,
              duration: 400,
              delay,
              useNativeDriver: true,
            }),
            Animated.timing(wave, {
              toValue: 0,
              duration: 400,
              useNativeDriver: true,
            }),
          ]),
        ).start();

      animate(wave1, 0);
      animate(wave2, 100);
      animate(wave3, 200);
      animate(wave4, 300);
      animate(wave5, 400);

      return () => {
        [wave1, wave2, wave3, wave4, wave5].forEach((w) => w.stopAnimation());
      };
    }, [recording]);

    // ── Playback waveform effect ──────────────────────────────────────────
    useEffect(() => {
      if (isPlaying) {
        const animations = playbackWaves.map((wave, i) =>
          Animated.loop(
            Animated.sequence([
              Animated.timing(wave, {
                toValue: Math.random() * 0.7 + 0.3,
                duration: 200 + Math.random() * 300,
                delay: i * 30,
                useNativeDriver: true,
              }),
              Animated.timing(wave, {
                toValue: 0.2,
                duration: 200 + Math.random() * 300,
                useNativeDriver: true,
              }),
            ]),
          ),
        );
        playbackAnim.current = Animated.parallel(animations);
        playbackAnim.current.start();
      } else {
        playbackAnim.current?.stop();
        playbackWaves.forEach((w) =>
          Animated.timing(w, {
            toValue: 0.3,
            duration: 200,
            useNativeDriver: true,
          }).start(),
        );
      }
    }, [isPlaying]);

    // ── Cleanup sound when modal closes ──────────────────────────────────
    useEffect(() => {
      if (!preview) {
        if (sound) {
          sound.stopAsync().then(() => sound.unloadAsync());
          setSound(null);
        }
        setIsPlaying(false);
        setAudioProgress(0);
        setAudioPosition(0);
        setAudioDuration(0);
      }
    }, [preview]);

    const dismiss = () =>
      (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();

    // ── Fetch evidence ────────────────────────────────────────────────────
    const loadEvidence = useCallback(async () => {
      if (!incidentId) return;
      setLoading(true);
      try {
        const data = await fetchEvidence(incidentId);
        setEvidence(data);
      } catch (e: any) {
        showToast({
          message: e?.message || "Failed to load evidence",
          type: "error",
        });
      } finally {
        setLoading(false);
      }
    }, [incidentId]);

    useEffect(() => {
      loadEvidence();
    }, [loadEvidence]);

    // ── Upload with retry ─────────────────────────────────────────────────
    const upload = async (
      uri: string,
      name: string,
      type: string,
      retries = 2,
    ) => {
      setUploading(true);
      setUploadProgress(0);
      try {
        const ev = await uploadEvidence(
          incidentId,
          { uri, name, type },
          (percent) => setUploadProgress(percent), // 👈 pass progress callback
        );
        setEvidence((prev) => [ev, ...prev]);
        showToast({ message: "Evidence uploaded.", type: "success" });
      } catch (e: any) {
        if (retries > 0) {
          await new Promise((res) => setTimeout(res, 1000));
          return upload(uri, name, type, retries - 1);
        }
        showToast({ message: e?.message || "Upload failed.", type: "error" });
      } finally {
        setUploading(false);
        setUploadProgress(0);
      }
    };

    // ── Capture / pick handlers ───────────────────────────────────────────
    const handleTakePhoto = async () => {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showToast({ message: "Camera permission is required.", type: "error" });
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        quality: 0.8,
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
      });
      if (!result.canceled) {
        const asset = result.assets[0];
        await upload(
          asset.uri,
          asset.fileName ?? `photo_${Date.now()}.jpg`,
          "image/jpeg",
        );
      }
    };

    const handleRecordVideo = async () => {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showToast({ message: "Camera permission is required.", type: "error" });
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Videos,
        videoMaxDuration: 120,
      });
      if (!result.canceled) {
        const asset = result.assets[0];
        await upload(
          asset.uri,
          asset.fileName ?? `video_${Date.now()}.mp4`,
          "video/mp4",
        );
      }
    };

    const handleVoiceRecord = async () => {
      if (recording) {
        await recording.stopAndUnloadAsync();
        const uri = recording.getURI();
        setRecording(null);
        if (uri) await upload(uri, `audio_${Date.now()}.m4a`, "audio/m4a");
        return;
      }
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        showToast({
          message: "Microphone permission is required.",
          type: "error",
        });
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY,
      );
      setRecording(rec);
      showToast({
        message: "Recording started. Tap again to stop.",
        type: "info",
      });
    };

    const handleUploadDocument = async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
      });
      if (!result.canceled) {
        const file = result.assets[0];
        await upload(
          file.uri,
          file.name,
          file.mimeType ?? "application/octet-stream",
        );
      }
    };

    // ── Delete ────────────────────────────────────────────────────────────
    const handleDelete = async (item: Evidence) => {
      try {
        await deleteEvidence(incidentId, item.id);
        setEvidence((prev) => prev.filter((e) => e.id !== item.id));
        showToast({ message: "Evidence deleted.", type: "success" });
      } catch (e: any) {
        showToast({
          message: e?.message || "Failed to delete.",
          type: "error",
        });
      }
    };

    // ── Audio playback ────────────────────────────────────────────────────
    const handleToggleAudio = async (url: string) => {
      if (sound) {
        const status = await sound.getStatusAsync();
        if (!status.isLoaded) return;

        const duration = status.durationMillis ?? 0;

        // ✅ If finished, restart from beginning
        if (status.didJustFinish || status.positionMillis >= duration) {
          await sound.setPositionAsync(0);
          await sound.playAsync();
          setIsPlaying(true);
          return;
        }

        // normal toggle
        if (isPlaying) {
          await sound.pauseAsync();
          setIsPlaying(false);
        } else {
          await sound.playAsync();
          setIsPlaying(true);
        }
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: url },
        { shouldPlay: true },
        (status) => {
          if (!status.isLoaded) return;

          const duration = status.durationMillis ?? 0;

          setAudioDuration(duration);
          setAudioPosition(status.positionMillis ?? 0);
          setAudioProgress(
            duration ? (status.positionMillis ?? 0) / duration : 0,
          );

          // ✅ When finished: stop and reset UI (NO looping)
          if (status.didJustFinish) {
            setIsPlaying(false);
            setAudioProgress(0);
            setAudioPosition(0);
          }
        },
      );

      setSound(newSound);
      setIsPlaying(true);
    };

    const handleSeek = async (direction: "back" | "forward") => {
      if (!sound) return;
      const delta = direction === "back" ? -10000 : 10000;
      const newPos = Math.max(
        0,
        Math.min(audioDuration, audioPosition + delta),
      );
      await sound.setPositionAsync(newPos);
    };

    // ── Time formatter ────────────────────────────────────────────────────
    const formatTime = (ms: number) => {
      const totalSeconds = Math.floor(ms / 1000);
      const mins = Math.floor(totalSeconds / 60);
      const secs = totalSeconds % 60;
      return `${mins}:${secs.toString().padStart(2, "0")}`;
    };

    // ── Preview modal content ─────────────────────────────────────────────
    const renderPreviewContent = (item: Evidence) => {
      const isImage = item.file_type.startsWith("image");
      const isVideo = item.file_type.startsWith("video");
      const isAudio = item.file_type.startsWith("audio");

      if (isImage) {
        return (
          <Image
            source={{ uri: item.file_url }}
            style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
            resizeMode="contain"
          />
        );
      }

      if (isVideo) {
        return (
          <ExpoVideo
            source={{ uri: item.file_url }}
            style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
            resizeMode={ResizeMode.CONTAIN}
            useNativeControls
            shouldPlay
          />
        );
      }

      if (isAudio) {
        return (
          <View
            style={{
              width: SCREEN_WIDTH,
              paddingHorizontal: 32,
              alignItems: "center",
            }}
          >
            {/* Mic icon */}
            <View
              style={{
                width: 100,
                height: 100,
                borderRadius: 50,
                backgroundColor: "rgba(39,194,145,0.15)",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 40,
              }}
            >
              <Mic size={44} color="#27C291" />
            </View>

            {/* Animated waveform bars */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                height: 64,
                marginBottom: 20,
                width: "100%",
              }}
            >
              {playbackWaves.map((wave, i) => {
                const barProgress = i / playbackWaves.length;
                const isPast = barProgress <= audioProgress;
                return (
                  <Animated.View
                    key={i}
                    style={{
                      width: 3,
                      height: 48,
                      borderRadius: 999,
                      backgroundColor: isPast
                        ? "#27C291"
                        : "rgba(255,255,255,0.15)",
                      transform: [{ scaleY: wave }],
                    }}
                  />
                );
              })}
            </View>

            {/* Time stamps */}
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                width: "100%",
                marginBottom: 6,
              }}
            >
              <Text style={{ color: "#9CA3AF", fontSize: 12 }}>
                {formatTime(audioPosition)}
              </Text>
              <Text style={{ color: "#9CA3AF", fontSize: 12 }}>
                {formatTime(audioDuration)}
              </Text>
            </View>

            {/* Progress bar */}
            <View
              style={{
                width: "100%",
                height: 4,
                backgroundColor: "rgba(255,255,255,0.15)",
                borderRadius: 2,
                marginBottom: 36,
              }}
            >
              <View
                style={{
                  width: `${audioProgress * 100}%`,
                  height: 4,
                  backgroundColor: "#27C291",
                  borderRadius: 2,
                }}
              />
            </View>

            {/* Playback controls */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 36,
              }}
            >
              {/* Rewind 10s */}
              <TouchableOpacity
                onPress={() => handleSeek("back")}
                style={{ alignItems: "center" }}
              >
                <SkipBack size={28} color="#9CA3AF" />
                <Text style={{ color: "#9CA3AF", fontSize: 9, marginTop: 2 }}>
                  10s
                </Text>
              </TouchableOpacity>

              {/* Play / Pause */}
              <TouchableOpacity
                onPress={() => handleToggleAudio(item.file_url)}
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 36,
                  backgroundColor: "#27C291",
                  alignItems: "center",
                  justifyContent: "center",
                  shadowColor: "#27C291",
                  shadowOpacity: 0.45,
                  shadowRadius: 14,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 8,
                }}
              >
                {isPlaying ? (
                  <Pause size={30} color="#fff" fill="#fff" />
                ) : (
                  <Play size={30} color="#fff" fill="#fff" />
                )}
              </TouchableOpacity>

              {/* Forward 10s */}
              <TouchableOpacity
                onPress={() => handleSeek("forward")}
                style={{ alignItems: "center" }}
              >
                <SkipForward size={28} color="#9CA3AF" />
                <Text style={{ color: "#9CA3AF", fontSize: 9, marginTop: 2 }}>
                  10s
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      }

      // Document — no inline preview
      return (
        <View style={{ alignItems: "center", paddingHorizontal: 32 }}>
          <View
            style={{
              width: 120,
              height: 120,
              borderRadius: 24,
              backgroundColor: "#FFF3E0",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 16,
            }}
          >
            <FileText size={52} color="#FFA726" />
          </View>
          <Text
            style={{
              color: "#fff",
              fontSize: 14,
              fontWeight: "600",
              textAlign: "center",
            }}
          >
            {item.file_name}
          </Text>
          <Text
            style={{
              color: "#9CA3AF",
              fontSize: 12,
              marginTop: 8,
              textAlign: "center",
            }}
          >
            Preview not available for this file type
          </Text>
        </View>
      );
    };

    // ── Evidence list item ────────────────────────────────────────────────
    const renderItem = ({ item }: { item: Evidence }) => {
      const isImage = item.file_type.startsWith("image");
      const isVideo = item.file_type.startsWith("video");
      const isAudio = item.file_type.startsWith("audio");

      return (
        <TouchableOpacity
          onPress={() => setPreview(item)}
          activeOpacity={0.8}
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#F9FAFB",
            borderRadius: 16,
            padding: 12,
            marginBottom: 8,
          }}
        >
          {isImage ? (
            <Image
              source={{ uri: item.file_url }}
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                marginRight: 12,
              }}
              resizeMode="cover"
            />
          ) : (
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                marginRight: 12,
                backgroundColor: "#E5E7EB",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 22 }}>
                {isVideo ? (
                  <Video size={18} color="#8979FF" />
                ) : isAudio ? (
                  <Mic size={26} color="#27C291" />
                ) : (
                  <Document size={26} color="#FF8C50" />
                )}
              </Text>
            </View>
          )}

          <View style={{ flex: 1 }}>
            <Text
              style={{ color: "#1F2937", fontSize: 12, fontWeight: "600" }}
              numberOfLines={1}
            >
              {item.file_name}
            </Text>
            <Text style={{ color: "#9CA3AF", fontSize: 10, marginTop: 2 }}>
              {item.uploaded_by} • {new Date(item.uploaded_at).toLocaleString()}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() =>
              Alert.alert(
                "Delete Evidence",
                "Are you sure you want to delete this evidence?",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: () => handleDelete(item),
                  },
                ],
              )
            }
            style={{
              marginLeft: 8,
              backgroundColor: "#FEE2E2",
              padding: 8,
              borderRadius: 12,
            }}
          >
            <Trash size={18} color="#FF6B6B" />
          </TouchableOpacity>
        </TouchableOpacity>
      );
    };

    return (
      <>
        <BottomSheet
          ref={ref}
          title="Add Evidence"
          icon={<CameraIcon size={26} color="#27C291" />}
          snapPoints={["70%", "90%"]}
          scrollable
        >
          {/* ── Upload options ── */}
          <View style={{ flexDirection: "row", gap: 12, marginBottom: 12 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                backgroundColor: "#E8F4FD",
                borderRadius: 16,
                paddingVertical: 20,
                alignItems: "center",
                gap: 8,
              }}
              onPress={handleTakePhoto}
              disabled={uploading}
            >
              <CameraIcon size={28} color="#6AAAFF" />
              <Text
                style={{ color: "#6AAAFF", fontSize: 12, fontWeight: "600" }}
              >
                Take Photo
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flex: 1,
                backgroundColor: "#F3E8FF",
                borderRadius: 16,
                paddingVertical: 20,
                alignItems: "center",
                gap: 8,
              }}
              onPress={handleRecordVideo}
              disabled={uploading}
            >
              <Video size={28} color="#8979FF" />
              <Text
                style={{ color: "#8979FF", fontSize: 12, fontWeight: "600" }}
              >
                Record Video
              </Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: "row", gap: 12, marginBottom: 24 }}>
            {/* Voice Record with waveform */}
            <TouchableOpacity
              style={{
                flex: 1,
                borderRadius: 16,
                paddingVertical: 20,
                alignItems: "center",
                gap: 8,
                backgroundColor: recording ? "#FEE2E2" : "#E8F5E9",
              }}
              onPress={handleVoiceRecord}
              disabled={uploading}
            >
              {recording ? (
                <>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 3,
                      height: 28,
                    }}
                  >
                    {[wave1, wave2, wave3, wave4, wave5].map((wave, i) => (
                      <Animated.View
                        key={i}
                        style={{
                          width: 4,
                          height: 24,
                          borderRadius: 999,
                          backgroundColor: "#EF4444",
                          transform: [
                            {
                              scaleY: wave.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0.3, 1],
                              }),
                            },
                          ],
                        }}
                      />
                    ))}
                  </View>
                  <Text
                    style={{
                      color: "#EF4444",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Tap to Stop
                  </Text>
                </>
              ) : (
                <>
                  <Mic size={28} color="#27C291" />
                  <Text
                    style={{
                      color: "#27C291",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Voice Record
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flex: 1,
                backgroundColor: "#FFF3E0",
                borderRadius: 16,
                paddingVertical: 20,
                alignItems: "center",
                gap: 8,
              }}
              onPress={handleUploadDocument}
              disabled={uploading}
            >
              <Document size={28} color="#FFA726" />
              <Text
                style={{ color: "#FFA726", fontSize: 12, fontWeight: "600" }}
              >
                Upload Document
              </Text>
            </TouchableOpacity>
          </View>

          {/* ── Evidence list ── */}
          <Text
            style={{
              color: "#374151",
              fontSize: 14,
              fontWeight: "600",
              marginBottom: 12,
            }}
          >
            Collected Evidence ({evidence.length})
          </Text>

          {uploading && (
            <View style={{ marginBottom: 12, paddingHorizontal: 4 }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <Text style={{ color: "#6B7280", fontSize: 12 }}>
                  Uploading evidence...
                </Text>
                <Text
                  style={{ color: "#27C291", fontSize: 12, fontWeight: "600" }}
                >
                  {uploadProgress}%
                </Text>
              </View>
              {/* Track */}
              <View
                style={{
                  height: 6,
                  backgroundColor: "#E5E7EB",
                  borderRadius: 999,
                }}
              >
                {/* Fill */}
                <View
                  style={{
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: "#27C291",
                    width: `${uploadProgress}%`,
                  }}
                />
              </View>
            </View>
          )}

          {loading ? (
            <ActivityIndicator color="#27C291" />
          ) : evidence.length === 0 ? (
            <View
              style={{
                backgroundColor: "#F9FAFB",
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                paddingVertical: 32,
                marginBottom: 24,
              }}
            >
              <Folder size={24} color="#9CA3AF" />
              <Text style={{ color: "#9CA3AF", fontSize: 14, marginTop: 8 }}>
                No evidence collected yet
              </Text>
            </View>
          ) : (
            <FlatList
              data={evidence}
              keyExtractor={(item) => item.id.toString()}
              renderItem={renderItem}
              scrollEnabled={false}
              style={{ marginBottom: 24 }}
            />
          )}

          <TouchableOpacity
            style={{
              backgroundColor: "#27C291",
              borderRadius: 999,
              paddingVertical: 16,
              alignItems: "center",
            }}
            onPress={dismiss}
          >
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>
              Done
            </Text>
          </TouchableOpacity>
        </BottomSheet>

        {/* ── Preview Modal ─────────────────────────────────────────────── */}
        <Modal
          visible={!!preview}
          transparent
          animationType="fade"
          onRequestClose={() => setPreview(null)}
        >
          <SafeAreaView
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.96)" }}
            edges={["top", "bottom"]}
          >
            {/* Header */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 20,
                paddingVertical: 16,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{ color: "#fff", fontSize: 14, fontWeight: "600" }}
                  numberOfLines={1}
                >
                  {preview?.file_name}
                </Text>
                <Text style={{ color: "#9CA3AF", fontSize: 11, marginTop: 2 }}>
                  {preview?.uploaded_by} •{" "}
                  {preview
                    ? new Date(preview.uploaded_at).toLocaleString()
                    : ""}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setPreview(null)}
                style={{
                  marginLeft: 12,
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: "rgba(255,255,255,0.1)",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={20} color="#fff" />
              </TouchableOpacity>
            </View>

            {/* Content */}
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {preview && renderPreviewContent(preview)}
            </View>

            {/* Bottom delete */}
            <View style={{ paddingHorizontal: 24, paddingBottom: 32 }}>
              <TouchableOpacity
                onPress={() =>
                  Alert.alert(
                    "Delete Evidence",
                    "Are you sure you want to delete this evidence?",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () => {
                          if (preview) handleDelete(preview);
                          setPreview(null);
                        },
                      },
                    ],
                  )
                }
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  backgroundColor: "#7f1d1d66",
                  paddingVertical: 14,
                  borderRadius: 999,
                }}
              >
                <Trash size={18} color="#dc2626" />
                <Text
                  style={{ color: "#dc2626", fontSize: 14, fontWeight: "600" }}
                >
                  Delete Evidence
                </Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </Modal>
      </>
    );
  },
);

AddEvidenceSheet.displayName = "AddEvidenceSheet";
export default AddEvidenceSheet;
