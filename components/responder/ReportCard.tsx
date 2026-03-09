// components/responder/ReportCard.tsx

import { View, Text, TouchableOpacity } from "react-native";
import { Shadow } from "react-native-shadow-2";
import Location from "@/components/icons/Location";
import Eye from "@/components/icons/Eye";
import Edit from "@/components/icons/Edit";

import IncidentIcon from "@/components/responder/IncidentIcon";

interface Report {
  id: string;
  type: string;
  icon: string;
  date: string;
  time: string;
  location: string;
  status: string;
  statusColor: string;
}

interface ReportCardProps {
  report: Report;
  onPress?: () => void;
}

export default function ReportCard({ report, onPress }: ReportCardProps) {
  const isPending = report.status === "Pending";

  return (
    <Shadow
      distance={20}
      startColor={"rgba(0, 0, 0, 0.03)"}
      offset={[0, 4]}
      style={{ width: "100%", borderRadius: 24, marginBottom: 16 }}
    >
      <View className="bg-white rounded-3xl p-4">
        {/* Top Row: Icon + Info + Status */}
        <View className="flex-row items-center mb-4">
          <IncidentIcon type={report.icon} size={22} containerSize={35} />

          {/* Title + Date/Time */}
          <View className="flex-1 ml-3">
            <Text className="text-gray-900 text-sm font-semibold font-sans">
              {report.type}
            </Text>
            <View className="flex-row items-center gap-2 mt-0.5">
              <Text className="text-gray-400 text-xs font-sans">
                {report.date}
              </Text>
              <Text className="text-gray-300 text-xs">•</Text>
              <Text className="text-gray-400 text-xs font-sans">
                {report.time}
              </Text>
            </View>
          </View>

          {/* Status Badge */}
          <View
            className="px-3 py-1.5 rounded-full"
            style={{ backgroundColor: `${report.statusColor}18` }}
          >
            <Text
              className="text-xs font-semibold font-sans"
              style={{ color: report.statusColor }}
            >
              {report.status}
            </Text>
          </View>
        </View>

        {/* Divider */}
        <View className="h-[1px] bg-gray-100 mb-3" />

        {/* Bottom Row: Location + Button */}
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center flex-1 mr-3">
            <Location size={14} color="#FF6B6B" />
            <Text
              className="text-gray-500 text-xs font-sans ml-1.5 flex-1"
              numberOfLines={1}
            >
              {report.location}
            </Text>
          </View>

          {/* View Details Button */}
          {isPending ? (
            <TouchableOpacity
              className="flex-row items-center gap-1.5 px-4 py-2.5 rounded-2xl"
              style={{ backgroundColor: "#6AAAFF" }}
              onPress={onPress}
            >
              <Edit size={14} color="#fff" />
              <Text className="text-white text-xs font-semibold font-sans">
                Create Report
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              className="bg-primary flex-row items-center gap-1.5 px-4 py-2.5 rounded-2xl"
              onPress={onPress}
            >
              <Eye size={14} color="#fff" />
              <Text className="text-white text-xs font-semibold font-sans">
                View Details
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Shadow>
  );
}
