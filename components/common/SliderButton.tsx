import { useState, useRef } from "react";
import {
  View,
  Text,
  Animated,
  PanResponder,
} from "react-native";
import { ChevronRight, Check } from "lucide-react-native";

interface SliderButtonProps {
  onSlideComplete: () => void;
  label?: string;
  successLabel?: string;
  color?: string;
}

export default function SliderButton({
  onSlideComplete,
  label = "Slide to Respond",
  successLabel = "Responding! 🚒",
  color = "#27C291",
}: SliderButtonProps) {
  const sliderWidthRef = useRef(0);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const iconAnim = useRef(new Animated.Value(0)).current;
  const successAnim = useRef(new Animated.Value(0)).current;
  const THUMB_SIZE = 55;
  const [completed, setCompleted] = useState(false);
  const [slideProgress, setSlideProgress] = useState(0);

  const reset = () => {
    setCompleted(false);
    setSlideProgress(0);
    iconAnim.setValue(0);
    successAnim.setValue(0);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: false,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gestureState) => {
        const maxSlide = sliderWidthRef.current - THUMB_SIZE - 8;
        const newValue = Math.max(0, Math.min(gestureState.dx, maxSlide));
        slideAnim.setValue(newValue);
        iconAnim.setValue(newValue / maxSlide);
        setSlideProgress(newValue / maxSlide);
      },
      onPanResponderRelease: (_, gestureState) => {
        const maxSlide = sliderWidthRef.current - THUMB_SIZE - 8;
        const slidePercentage = gestureState.dx / maxSlide;

        if (slidePercentage >= 0.9) {
          Animated.timing(slideAnim, {
            toValue: maxSlide,
            duration: 200,
            useNativeDriver: false,
          }).start(() => {
            setCompleted(true);
            iconAnim.setValue(1);
            setSlideProgress(1);
            Animated.spring(successAnim, {
              toValue: 1,
              useNativeDriver: true,
              damping: 15,
              stiffness: 200,
            }).start();
            onSlideComplete();
            setTimeout(reset, 2500);
          });
        } else {
          Animated.spring(slideAnim, {
            toValue: 0,
            useNativeDriver: false,
            damping: 15,
            stiffness: 200,
          }).start(() => {
            setSlideProgress(0);
            iconAnim.setValue(0);
          });
        }
      },
    }),
  ).current;

  return (
    <View
      style={{
        height: 68,
        borderRadius: 999,
        overflow: "hidden",
        backgroundColor: "white",
        borderWidth: 2,
        borderColor: 'transparent',
      }}
      onLayout={(e) => {
        sliderWidthRef.current = e.nativeEvent.layout.width;
      }}
    >
      {/* Green fill that grows from left as you slide */}
      <Animated.View
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          borderRadius: 999,
          backgroundColor: color,
          width: slideAnim.interpolate({
            inputRange: [0, Math.max(sliderWidthRef.current - THUMB_SIZE - 8, 1)],
            outputRange: [0, sliderWidthRef.current || 400],
            extrapolate: "clamp",
          }),
        }}
      />

      {/* Label text — fades out as thumb covers it */}
      {!completed && (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Animated.Text
            style={{
              fontSize: 16,
              fontWeight: "600",
              opacity: iconAnim.interpolate({
                inputRange: [0, 0.5],
                outputRange: [1, 0],
                extrapolate: "clamp",
              }),
            }}
            className="text-accent-gray"
          >
            {label}
          </Animated.Text>
        </View>
      )}

      {/* Success message */}
      {completed && (
        <Animated.View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: "center",
            justifyContent: "center",
            opacity: successAnim,
            transform: [
              {
                scale: successAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.85, 1],
                }),
              },
            ],
          }}
        >
          <Text style={{ color: "white", fontSize: 16, fontWeight: "700" }}>
            {successLabel}
          </Text>
        </Animated.View>
      )}

      {/* Sliding Thumb */}
      {!completed && (
        <Animated.View
          {...panResponder.panHandlers}
          style={{
            transform: [{ translateX: slideAnim }],
            position: "absolute",
            left: 4,
            top: 4,
            bottom: 4,
          }}
        >
          {/* Thumb circle: color -> white */}
          <Animated.View
            style={{
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              borderRadius: 999,
              backgroundColor: iconAnim.interpolate({
                inputRange: [0.4, 0.9],
                outputRange: [color, "white"],
                extrapolate: "clamp",
              }),
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* ChevronRight — white, fades out */}
            <Animated.View
              style={{
                position: "absolute",
                opacity: iconAnim.interpolate({
                  inputRange: [0, 0.5],
                  outputRange: [1, 0],
                  extrapolate: "clamp",
                }),
                transform: [
                  {
                    scale: iconAnim.interpolate({
                      inputRange: [0, 0.5],
                      outputRange: [1, 0.4],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            >
              <ChevronRight size={28} color="white" strokeWidth={3} />
            </Animated.View>

            {/* Check — color, fades in */}
            <Animated.View
              style={{
                position: "absolute",
                opacity: iconAnim.interpolate({
                  inputRange: [0.4, 0.9],
                  outputRange: [0, 1],
                  extrapolate: "clamp",
                }),
                transform: [
                  {
                    scale: iconAnim.interpolate({
                      inputRange: [0.4, 0.9],
                      outputRange: [0.4, 1],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            >
              <Check size={28} color={color} strokeWidth={3} />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      )}

      {/* Completed — check icon pinned to right */}
      {completed && (
        <Animated.View
          style={{
            position: "absolute",
            right: 4,
            top: 4,
            bottom: 4,
            opacity: successAnim,
            transform: [{ scale: successAnim }],
          }}
        >
          <View
            style={{
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              borderRadius: 999,
              backgroundColor: "white",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Check size={28} color={color} strokeWidth={3} />
          </View>
        </Animated.View>
      )}
    </View>
  );
}