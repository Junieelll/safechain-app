// components/icons/Search.tsx
import React from "react";
import Svg, { Path } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
}

export default function Search({ size = 24, color = "#FF8A65" }: IconProps) {
  return (
    <Svg
        height={size} width={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <Path
        d="M14.5 10.75h-6c-.41 0-.75-.34-.75-.75s.34-.75.75-.75h6c.41 0 .75.34.75.75s-.34.75-.75.75ZM11.5 13.75h-3c-.41 0-.75-.34-.75-.75s.34-.75.75-.75h3c.41 0 .75.34.75.75s-.34.75-.75.75Z"
        fill={color}
      ></Path>
      <Path
        opacity=".4"
        d="M11.5 21a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19Z"
        fill={color}
      ></Path>
      <Path
        d="M21.3 21.999c-.18 0-.36-.07-.49-.2l-1.86-1.86a.706.706 0 0 1 0-.99c.27-.27.71-.27.99 0l1.86 1.86c.27.27.27.71 0 .99-.14.13-.32.2-.5.2Z"
        fill={color}
      ></Path>
    </Svg>
  );
}
