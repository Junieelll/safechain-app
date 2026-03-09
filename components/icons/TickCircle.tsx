import React from "react";
import Svg, { Path } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
}

export default function TickCircle({
  size = 24,
  color = "#FFFFFF",
}: IconProps) {
  return (
    <Svg
       width={size} height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <Path
        opacity=".4"
        d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10Z"
        fill={color}
      ></Path>
      <Path
        d="M10.58 15.582a.75.75 0 0 1-.53-.22l-2.83-2.83a.754.754 0 0 1 0-1.06c.29-.29.77-.29 1.06 0l2.3 2.3 5.14-5.14c.29-.29.77-.29 1.06 0 .29.29.29.77 0 1.06l-5.67 5.67a.75.75 0 0 1-.53.22Z"
        fill={color}
      ></Path>
    </Svg>
  );
}
