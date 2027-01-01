import { Image } from "react-native";
import type { ImageSourcePropType } from "react-native";
import brandIcon from "../assets/icons/brand.png";
import toolsIcon from "../assets/icons/tools.png";
import clockIcon from "../assets/icons/clock.png";
import calendarIcon from "../assets/icons/calendar.png";
import receiptIcon from "../assets/icons/receipt.png";
import statusIcon from "../assets/icons/status.png";
import pendingIcon from "../assets/icons/pending.png";
import globeIcon from "../assets/icons/globe.png";
import arrowIcon from "../assets/icons/arrow.png";
import backIcon from "../assets/icons/back.png";
import infoIcon from "../assets/icons/info.png";
import rupeeIcon from "../assets/icons/rupee.png";

// Authored vector icons rasterized at 3x for Metro and native image support.
// Text labels carry the semantics, while these marks are decorative.
const icons = {
  brand: brandIcon,
  tools: toolsIcon,
  clock: clockIcon,
  calendar: calendarIcon,
  receipt: receiptIcon,
  status: statusIcon,
  pending: pendingIcon,
  globe: globeIcon,
  arrow: arrowIcon,
  back: backIcon,
  info: infoIcon,
  rupee: rupeeIcon,
} satisfies Record<string, ImageSourcePropType>;

export type VisualIconName = keyof typeof icons;

export function VisualIcon({
  name,
  size = 24,
}: {
  name: VisualIconName;
  size?: 16 | 24 | 32;
}) {
  return (
    <Image
      accessible={false}
      source={icons[name]}
      resizeMode="contain"
      style={{ width: size, height: size, flexShrink: 0 }}
    />
  );
}
