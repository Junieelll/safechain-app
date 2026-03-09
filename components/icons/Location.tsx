import React from "react";
import Svg, { Path } from "react-native-svg";

interface LocationProps {
  size?: number;
  color?: string;
}

export default function Location({
  size = 24,
  color = "#000000",
}: LocationProps) {
  return (
    <Svg
      width={size} height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <Path
        opacity=".4"
        d="M20.621 8.45c-1.05-4.62-5.08-6.7-8.62-6.7h-.01c-3.53 0-7.57 2.07-8.62 6.69-1.17 5.16 1.99 9.53 4.85 12.28a5.436 5.436 0 0 0 3.78 1.53c1.36 0 2.72-.51 3.77-1.53 2.86-2.75 6.02-7.11 4.85-12.27Z"
        fill={color}
      ></Path>
      <Path
        d="M12.002 13.46a3.15 3.15 0 1 0 0-6.3 3.15 3.15 0 0 0 0 6.3Z"
        fill={color}
      ></Path>
    </Svg>
  );
}
