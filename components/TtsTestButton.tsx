import { useState } from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import Tts from "react-native-tts";
import { Audio } from "expo-av";

interface LogLine {
  text: string;
  type: "info" | "ok" | "err" | "warn";
}

export default function TtsTestButton() {
  const [logs, setLogs] = useState<LogLine[]>([]);

  const log = (text: string, type: LogLine["type"] = "info") => {
    setLogs((prev) => [...prev.slice(-20), { text, type }]);
  };

  const clearLogs = () => setLogs([]);

  // ── Test 1: Basic Tts.speak ──────────────────────────────────────────────
  const testBasicSpeak = async () => {
    log("── Test 1: Basic Tts.speak ──");
    try {
      Tts.stop();
      Tts.speak("Hello, this is a navigation test.");
      log("Tts.speak called — did you hear it?", "info");
    } catch (e) {
      log(`❌ Error: ${String(e)}`, "err");
    }
  };

  // ── Test 2: With audio unlock ────────────────────────────────────────────
  const testWithAudioUnlock = async () => {
    log("── Test 2: With audio unlock ──");
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        staysActiveInBackground: true,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: false,
        playThroughEarpieceAndroid: false,
      });
      log("✅ Audio mode set", "ok");
      Tts.stop();
      Tts.speak("Audio unlocked. Can you hear me now?");
      log("Tts.speak called after audio unlock", "info");
    } catch (e) {
      log(`❌ Audio unlock error: ${String(e)}`, "err");
    }
  };

  // ── Test 3: With language set ────────────────────────────────────────────
  const testWithLanguage = async () => {
    log("── Test 3: With language en-US ──");
    try {
      await Tts.setDefaultLanguage("en-US");
      log("✅ Language set to en-US", "ok");
      Tts.setDefaultRate(0.5);
      Tts.setDefaultPitch(1.0);
      Tts.stop();
      Tts.speak("Testing with English US language.");
      log("Tts.speak called", "info");
    } catch (e) {
      log(`❌ setDefaultLanguage error: ${String(e)}`, "err");
    }
  };

  // ── Test 4: Check available voices ──────────────────────────────────────
  const testVoices = async () => {
    log("── Test 4: Available voices ──");
    try {
      const voices = await Tts.voices();
      log(`✅ Found ${voices.length} voices`, "ok");
      if (voices.length === 0) {
        log("❌ No voices — install Google TTS from Play Store", "err");
        return;
      }
      const enVoices = voices.filter((v) => v.language?.startsWith("en"));
      log(`  English voices: ${enVoices.length}`, "info");
      enVoices.slice(0, 3).forEach((v) => {
        log(`  • ${v.id} (${v.language})`, "info");
      });
      if (enVoices.length > 0) {
        await Tts.setDefaultVoice(enVoices[0].id);
        log(`✅ Voice set: ${enVoices[0].id}`, "ok");
        Tts.speak("Voice selected and speaking now.");
      }
    } catch (e) {
      log(`❌ voices() error: ${String(e)}`, "err");
    }
  };

  // ── Test 5: With event listeners ─────────────────────────────────────────
  const testWithListeners = async () => {
    log("── Test 5: With event listeners ──");

    Tts.removeAllListeners("tts-start");
    Tts.removeAllListeners("tts-finish");
    Tts.removeAllListeners("tts-cancel");
    Tts.removeAllListeners("tts-error");

    Tts.addEventListener("tts-start", () => log("✅ tts-start fired", "ok"));
    Tts.addEventListener("tts-finish", () => log("✅ tts-finish fired", "ok"));
    Tts.addEventListener("tts-cancel", () => log("⚠️ tts-cancel fired", "warn"));
    Tts.addEventListener("tts-error", (e: any) => log(`❌ tts-error: ${JSON.stringify(e)}`, "err"));

    try {
      Tts.stop();
      Tts.speak("Testing with event listeners.");
      log("Tts.speak called — watching for events...", "info");
    } catch (e) {
      log(`❌ speak error: ${String(e)}`, "err");
    }
  };

  // ── Test 6: Tts.getInitStatus ─────────────────────────────────────────────
  const testInitStatus = async () => {
    log("── Test 6: Init status ──");
    try {
      const status = await Tts.getInitStatus();
      log(`✅ Init status: ${JSON.stringify(status)}`, "ok");
    } catch (e) {
      log(`❌ getInitStatus error: ${String(e)}`, "err");
      log("  → Try: Settings > Apps > Text-to-speech", "warn");
      log("  → Or install Google TTS from Play Store", "warn");
    }
  };

  const colorMap: Record<LogLine["type"], string> = {
    info: "#e5e7eb",
    ok: "#4ade80",
    err: "#f87171",
    warn: "#fbbf24",
  };

  return (
    <View style={{ padding: 16, backgroundColor: "#f9fafb" }}>
      <Text style={{ fontSize: 16, fontWeight: "700", marginBottom: 12, color: "#111827" }}>
        🔊 TTS Diagnostics
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        {[
          { label: "1. Basic", fn: testBasicSpeak },
          { label: "2. Audio Unlock", fn: testWithAudioUnlock },
          { label: "3. Language", fn: testWithLanguage },
          { label: "4. Voices", fn: testVoices },
          { label: "5. Listeners", fn: testWithListeners },
          { label: "6. Init Status", fn: testInitStatus },
        ].map(({ label, fn }) => (
          <TouchableOpacity
            key={label}
            onPress={fn}
            style={{
              backgroundColor: "#27C291",
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 10,
            }}
          >
            <Text style={{ color: "white", fontSize: 12, fontWeight: "600" }}>{label}</Text>
          </TouchableOpacity>
        ))}

        <TouchableOpacity
          onPress={clearLogs}
          style={{
            backgroundColor: "#e5e7eb",
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 10,
          }}
        >
          <Text style={{ color: "#6b7280", fontSize: 12, fontWeight: "600" }}>Clear</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{
          backgroundColor: "#1f2937",
          borderRadius: 10,
          padding: 10,
          maxHeight: 220,
        }}
      >
        {logs.length === 0 ? (
          <Text style={{ color: "#6b7280", fontSize: 11, fontFamily: "monospace" }}>
            Tap a test button above...
          </Text>
        ) : (
          logs.map((line, i) => (
            <Text
              key={i}
              style={{
                color: colorMap[line.type],
                fontSize: 11,
                fontFamily: "monospace",
                lineHeight: 18,
              }}
            >
              {line.text}
            </Text>
          ))
        )}
      </ScrollView>
    </View>
  );
}