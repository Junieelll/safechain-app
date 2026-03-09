import { useEffect, useRef } from "react";
import { Animated, Text, TouchableOpacity, View } from "react-native";
import { X, CheckCircle, AlertCircle, Info } from "lucide-react-native";

export type ToastType = "error" | "success" | "info" | "warning";

export interface ToastConfig {
  message: string;
  type?: ToastType;
  duration?: number;
}

interface ToastProps extends ToastConfig {
  visible: boolean;
  onHide: () => void;
}

const TOAST_STYLES: Record<
  ToastType,
  { dot: string; icon: React.ReactNode }
> = {
  error: {
    dot: "#FF6B6B",
    icon: <AlertCircle size={16} color="#FF6B6B" />,
  },
  success: {
    dot: "#27C291",
    icon: <CheckCircle size={16} color="#27C291" />,
  },
  info: {
    dot: "#60A5FA",
    icon: <Info size={16} color="#60A5FA" />,
  },
  warning: {
    dot: "#F59E0B",
    icon: <AlertCircle size={16} color="#F59E0B" />, // reuse AlertCircle in amber
  },
};

export function Toast({
  message,
  type = "error",
  duration = 3500,
  visible,
  onHide,
}: ToastProps) {
  const translateY = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -80,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => onHide());
  };

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          tension: 80,
          friction: 10,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();

      timerRef.current = setTimeout(hide, duration);
      return () => {
        if (timerRef.current) clearTimeout(timerRef.current);
      };
    }
  }, [visible]);

  if (!visible) return null;

  const styles = TOAST_STYLES[type];

  return (
    <Animated.View
      style={{
        position: "absolute",
        top: 50,
        left: 16,
        right: 16,
        zIndex: 9999,
        transform: [{ translateY }],
        opacity,
      }}
    >
      <View
        style={{
          backgroundColor: "#1F2937",
          borderRadius: 16,
          paddingVertical: 14,
          paddingHorizontal: 16,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.18,
          shadowRadius: 12,
          elevation: 8,
        }}
      >
        {styles.icon}
        <Text
          style={{
            flex: 1,
            color: "#F9FAFB",
            fontSize: 13,
            fontFamily: "Poppins_500Medium",
          }}
        >
          {message}
        </Text>
        <TouchableOpacity
          onPress={hide}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <X size={16} color="#9CA3AF" />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}