import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Text,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { Wifi, WifiOff, CloudOff, CheckCircle2 } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useSyncStore } from "@/store/syncStore";

type BannerState =
  | "offline"
  | "pending"
  | "syncing"
  | "synced"
  | "reconnected"
  | "hidden";

const BANNER_HEIGHT = 36;

export default function NetworkBanner() {
  const { status } = useNetworkStatus();
  const { isOnline, isSyncing, pendingCount, syncNow } = useSyncStore();
  const insets = useSafeAreaInsets();

  const hiddenY = -(insets.top + BANNER_HEIGHT);
  const translateY = useRef(new Animated.Value(hiddenY)).current;
  const hideTimer = useRef<number | null>(null);
  const prevSyncing = useRef(false);

  const [bannerState, setBannerState] = useState<BannerState>("hidden");

  // ── Single state machine ───────────────────────────────────────────────
  useEffect(() => {
    clearTimeout(hideTimer.current ?? undefined);

    // 1. Offline — always wins
    if (!isOnline) {
      setBannerState("offline");
      return;
    }

    // 2. Actively syncing
    if (isSyncing && pendingCount > 0) {
      setBannerState("syncing");
      prevSyncing.current = true;
      return;
    }

    // 3. Sync just finished
    if (prevSyncing.current && !isSyncing && pendingCount === 0) {
      prevSyncing.current = false;
      setBannerState("synced");
      hideTimer.current = setTimeout(
        () => setBannerState("hidden"),
        3000,
      ) as unknown as number;
      return;
    }

    // 4. Has pending changes
    if (pendingCount > 0) {
      setBannerState("pending");
      return;
    }

    // 5. Just came back online, nothing to sync
    if (status === "reconnected") {
      setBannerState("reconnected");
      hideTimer.current = setTimeout(
        () => setBannerState("hidden"),
        2000,
      ) as unknown as number;
      return;
    }

    setBannerState("hidden");
  }, [isOnline, isSyncing, pendingCount, status]);

  // ── Slide in/out ───────────────────────────────────────────────────────
  useEffect(() => {
    Animated.spring(translateY, {
      toValue: bannerState !== "hidden" ? 0 : hiddenY,
      useNativeDriver: true,
      friction: 10,
      tension: 80,
    }).start();
  }, [bannerState]);

  if (bannerState === "hidden") return null;

  // ── Config ─────────────────────────────────────────────────────────────
  const CONFIG: Record<
    Exclude<BannerState, "hidden">,
    {
      bg: string;
      icon: React.ReactNode;
      label: string;
      action?: React.ReactNode;
    }
  > = {
    offline: {
      bg: "#EF4444",
      icon: <WifiOff size={13} color="#fff" />,
      label: "No internet — changes saved locally",
    },
    reconnected: {
      bg: "#27C291",
      icon: <Wifi size={13} color="#fff" />,
      label: "Back online",
    },
    pending: {
      bg: "#B45309",
      icon: <CloudOff size={13} color="#FCD34D" />,
      label: `${pendingCount} change${pendingCount !== 1 ? "s" : ""} pending`,
      action: (
        <TouchableOpacity
          onPress={syncNow}
          style={{
            marginLeft: 4,
            backgroundColor: "rgba(255,255,255,0.2)",
            paddingHorizontal: 10,
            paddingVertical: 2,
            borderRadius: 99,
          }}
        >
          <Text style={{ color: "#FCD34D", fontSize: 11, fontWeight: "700" }}>
            Sync now
          </Text>
        </TouchableOpacity>
      ),
    },
    syncing: {
      bg: "#1D4ED8",
      icon: (
        <ActivityIndicator
          size="small"
          color="#93C5FD"
          style={{ transform: [{ scale: 0.65 }] }}
        />
      ),
      label: `Syncing ${pendingCount} change${pendingCount !== 1 ? "s" : ""}…`,
    },
    synced: {
      bg: "#27C291",
      icon: <CheckCircle2 size={13} color="#fff" />,
      label: "All changes synced",
    },
  };

  const { bg, icon, label, action } = CONFIG[bannerState];

  return (
    <Animated.View
      style={{
        position: "absolute",
        top: insets.top,
        left: 0,
        right: 0,
        zIndex: 999,
        backgroundColor: bg,
        transform: [{ translateY }],
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 8,
        height: BANNER_HEIGHT,
      }}
    >
      {icon}
      <Text style={{ color: "#fff", fontSize: 12, fontWeight: "600" }}>
        {label}
      </Text>
      {action}
    </Animated.View>
  );
}
