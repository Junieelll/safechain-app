interface CorroboratorsMapModalProps {
  visible: boolean;
  onClose: () => void;
  incident: {
    id: string;
    type: string;
    location: string;
    latitude: number | null;
    longitude: number | null;
    reporter: string;
  };
  corroborators: any[];
  responderLat?: number | null;
  responderLon?: number | null;
}

export default function CorroboratorsMapModal(_props: CorroboratorsMapModalProps) {
  return null;
}