import { createContext, useContext, useRef, useState } from "react";
import { Toast, ToastConfig } from "@/components/common/Toast";

interface ToastContextValue {
  showToast: (config: ToastConfig | string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [config, setConfig] = useState<ToastConfig>({
    message: "",
    type: "error",
    duration: 3500,
  });

  // Queue the next toast if one is already showing
  const queueRef = useRef<ToastConfig[]>([]);

  const showNext = () => {
    if (queueRef.current.length > 0) {
      const next = queueRef.current.shift()!;
      setConfig(next);
      setVisible(true);
    }
  };

  const showToast = (input: ToastConfig | string) => {
    const next: ToastConfig =
      typeof input === "string" ? { message: input, type: "error" } : input;

    if (visible) {
      queueRef.current.push(next);
    } else {
      setConfig(next);
      setVisible(true);
    }
  };

  const handleHide = () => {
    setVisible(false);
    // Small delay so the hide animation completes before showing next
    setTimeout(showNext, 100);
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Toast {...config} visible={visible} onHide={handleHide} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}