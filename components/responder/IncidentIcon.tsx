import { View } from "react-native";
import { Flame, ShieldAlert, Waves, LucideProps } from "lucide-react-native";
import { Shadow } from "react-native-shadow-2";
import Danger from "@/components/icons/Danger";

type IconComponent = React.ComponentType<LucideProps>;

// Fix: Everything on correct lines, no line break in Record<>
type IncidentConfig = {
  icon: IconComponent;
  bgColor: string;
  shadowColor: string;
};

const INCIDENT_CONFIG: Record<string, IncidentConfig> = {
  fire: {
    icon: Flame,
    bgColor: "#FF6B6B",
    shadowColor: "rgba(255, 107, 107, 0.35)",
  },
  crime: {
    icon: ShieldAlert,
    bgColor: "#FFCC55",
    shadowColor: "rgba(255, 204, 85, 0.23)",
  },
  flood: {
    icon: Waves,
    bgColor: "#6AAAFF",
    shadowColor: "rgba(106, 170, 255, 0.35)",
  },
};

interface IncidentIconProps {
  type: string;
  size?: number;
  containerSize?: number;
  bgColor?: string;
  shadowColor?: string;
}

export default function IncidentIcon({
  type,
  size = 24,
  containerSize = 35,
  bgColor,
  shadowColor,
}: IncidentIconProps) {
  const config = INCIDENT_CONFIG[type];

  const finalBgColor = bgColor ?? config?.bgColor ?? "#9CA3AF";
  const finalShadowColor = shadowColor ?? config?.shadowColor ?? "rgba(0, 0, 0, 0.2)";

  const IconComponent = config?.icon;

  return (
    <Shadow
      distance={5}
      startColor={finalShadowColor}
      offset={[0, 0]}
      style={{ borderRadius: containerSize / 4 }}
    >
      <View
        style={{
          width: containerSize,
          height: containerSize,
          borderRadius: containerSize / 4,
          backgroundColor: finalBgColor,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {IconComponent ? (
          <IconComponent size={size} color="#fff" />
        ) : (
          <Danger size={size} color="#fff" />
        )}
      </View>
    </Shadow>
  );
}