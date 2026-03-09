import { useState, useEffect } from "react";
import NetInfo from "@react-native-community/netinfo";

export type NetworkStatus = "connected" | "disconnected" | "reconnected";

export function useNetworkStatus() {
  const [isConnected, setIsConnected]   = useState(true);
  const [status, setStatus]             = useState<NetworkStatus>("connected");
  const [showBanner, setShowBanner]     = useState(false);
  const [wasDisconnected, setWasDisconnected] = useState(false);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const connected = state.isConnected ?? false;

      if (!connected) {
        setIsConnected(false);
        setStatus("disconnected");
        setShowBanner(true);
        setWasDisconnected(true);
      } else {
        setIsConnected(true);
        if (wasDisconnected) {
          setStatus("reconnected");
          setShowBanner(true);
          // Hide after 3 seconds when reconnected
          setTimeout(() => {
            setShowBanner(false);
            setWasDisconnected(false);
          }, 3000);
        }
      }
    });

    return () => unsubscribe();
  }, [wasDisconnected]);

  return { isConnected, status, showBanner };
}