import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  Dimensions,
  ScrollView,
  Pressable,
} from "react-native";
import { useEffect, useRef } from "react";
import { X } from "lucide-react-native";

import Danger from "@/components/icons/Danger";
import TickCircle from "@/components/icons/TickCircle";
import Edit from "@/components/icons/Edit";
import Bell from "@/components/icons/BellBing";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const PANEL_WIDTH = SCREEN_WIDTH * 0.9;

export interface AppNotification {
  id: string;
  type: "new_incident" | "resolved" | "responding" | "info";
  title: string;
  body: string;
  time: string;
  read: boolean;
  incidentId?: string;
}

interface NotificationPanelProps {
  visible: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onNotificationPress: (n: AppNotification) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
}

const TYPE_CONFIG: Record<
  AppNotification["type"],
  { bg: string; iconBg: string; color: string; Icon: any }
> = {
  new_incident: { bg: "#FEF2F2", iconBg: "#FF6B6B", color: "#FF6B6B", Icon: Danger },
  resolved:     { bg: "#ECFDF5", iconBg: "#27C291", color: "#27C291", Icon: TickCircle },
  responding:   { bg: "#EFF6FF", iconBg: "#6AAAFF", color: "#6AAAFF", Icon: Edit },
  info:         { bg: "#F9FAFB", iconBg: "#9CA3AF", color: "#9CA3AF", Icon: Bell },
};

function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function NotificationPanel({
  visible,
  notifications,
  onClose,
  onNotificationPress,
  onMarkAllRead,
  onClearAll,
}: NotificationPanelProps) {
  const slideAnim    = useRef(new Animated.Value(PANEL_WIDTH)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
          friction: 20,
          tension: 120,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 250,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: PANEL_WIDTH,
          useNativeDriver: true,
          friction: 20,
          tension: 120,
        }),
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  // Rendered inline (not in Modal) so translateX works correctly
  return (
    <>
      {/* Backdrop */}
      <Animated.View
        pointerEvents={visible ? "auto" : "none"}
        style={{
          position: "absolute",
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: "rgba(0,0,0,0.45)",
          opacity: backdropAnim,
          zIndex: 10,
        }}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>

      {/* Sliding panel */}
      <Animated.View
        style={{
          position: "absolute",
          top: 0, right: 0, bottom: 0,
          width: PANEL_WIDTH,
          backgroundColor: "#F4F4F4",
          transform: [{ translateX: slideAnim }],
          zIndex: 11,
          shadowColor: "#000",
          shadowOpacity: 0.2,
          shadowRadius: 20,
          shadowOffset: { width: -4, height: 0 },
          elevation: 16,
        }}
      >
        {/* Header */}
        <View style={{
          flexDirection: "row", alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 20,
          paddingTop: 56,
          paddingBottom: 16,
          backgroundColor: "#fff",
          borderBottomWidth: 1,
          borderBottomColor: "#F3F4F6",
        }}>
          <View>
            <Text className="text-lg font-sans font-semibold ">
              Notifications
            </Text>
            {unreadCount > 0 && (
              <Text style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>
                {unreadCount} unread
              </Text>
            )}
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={{
              width: 36, height: 36, borderRadius: 18,
              backgroundColor: "#F3F4F6",
              alignItems: "center", justifyContent: "center",
            }}
          >
            <X size={18} color="#374151" />
          </TouchableOpacity>
        </View>

        {/* Actions */}
        {notifications.length > 0 && (
          <View style={{
            flexDirection: "row", justifyContent: "space-between",
            paddingHorizontal: 20, paddingVertical: 10,
          }}>
            <TouchableOpacity onPress={onMarkAllRead}>
              <Text className="text-primary text-sm font-medium">
                Mark all as read
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClearAll}>
              <Text className="text-sm text-accent-red font-medium">
                Clear all
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* List */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 16, paddingTop: 8 }}
        >
          {notifications.length === 0 ? (
            <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 60 }}>
              <View style={{
                width: 64, height: 64, borderRadius: 32,
                backgroundColor: "#F3F4F6",
                alignItems: "center", justifyContent: "center",
                marginBottom: 12,
              }}>
                <Bell size={28} color="#9CA3AF" />
              </View>
              <Text style={{ color: "#9CA3AF", fontSize: 14 }}>No notifications yet</Text>
            </View>
          ) : (
            notifications.map((n) => {
              const cfg = TYPE_CONFIG[n.type];
              const { Icon } = cfg;
              return (
                <TouchableOpacity
                  key={n.id}
                  onPress={() => onNotificationPress(n)}
                  style={{
                    backgroundColor: n.read ? "#fff" : cfg.bg,
                    borderRadius: 16, padding: 14,
                    flexDirection: "row", alignItems: "flex-start", gap: 12,
                    borderWidth: n.read ? 0 : 1,
                    borderColor: cfg.color,
                    marginBottom: 10,
                  }}
                  activeOpacity={0.75}
                >
                  <View style={{
                    width: 40, height: 40, borderRadius: 20,
                    backgroundColor: cfg.iconBg,
                    alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                  }}>
                    <Icon size={20} color="#fff" />
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <Text className="font-sans "
                        style={{
                          fontSize: 13,
                          fontWeight: n.read ? "500" : "700",
                          color: "#1F2937",
                          flex: 1, marginRight: 8,
                        }}
                        numberOfLines={1}
                      >
                        {n.title}
                      </Text>
                      <Text style={{ fontSize: 10, color: "#9CA3AF", flexShrink: 0 }}>
                        {relativeTime(n.time)}
                      </Text>
                    </View>
                    <Text
                      style={{ fontSize: 12, color: "#6B7280", marginTop: 3, lineHeight: 18 }}
                      numberOfLines={2}
                    >
                      {n.body}
                    </Text>
                  </View>

                  {!n.read && (
                    <View style={{
                      width: 8, height: 8, borderRadius: 4,
                      backgroundColor: cfg.color,
                      marginTop: 4, flexShrink: 0,
                    }} />
                  )}
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      </Animated.View>
    </>
  );
}