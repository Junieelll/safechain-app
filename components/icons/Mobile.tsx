import React from "react";
import Svg, { Path } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
}

export default function Mobile({ size = 24, color = "#FFFFFF" }: IconProps) {
  return (
    <Svg
      width={size} height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <Path
        opacity=".4"
        d="M16.24 2H7.76C5 2 4 3 4 5.81v12.38C4 21 5 22 7.76 22h8.47C19 22 20 21 20 18.19V5.81C20 3 19 2 16.24 2Z"
        fill={color}
      ></Path>
      <Path
        d="M14 6.25h-4c-.41 0-.75-.34-.75-.75s.34-.75.75-.75h4c.41 0 .75.34.75.75s-.34.75-.75.75ZM12 19.3a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z"
        fill={color}
      ></Path>
    </Svg>
  );
}
