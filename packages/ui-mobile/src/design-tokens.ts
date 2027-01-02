// Shared visual vocabulary for Ordelan. Sizes are logical dp on mobile,
// CSS pixels at the default browser text scale. Typography remains scalable.
export const space = {
  micro: 4,
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 40,
  xxl: 48,
  section: 64,
} as const;

export const type = {
  heading: 32,
  section: 24,
  body: 16,
  caption: 12,
} as const;

export const color = {
  canvas: "#f3f6fa",
  ink: "#17283d",
  muted: "#46586f",
  accent: "#204cb5",
  accentDark: "#183d91",
  onAccent: "#ffffff",
  border: "#cbd6e4",
  glass: "rgba(255, 255, 255, 0.94)",
  glassStrong: "#ffffff",
  inset: "rgba(230, 237, 252, 0.75)",
  tint: "#e7efff",
  warning: "#754715",
  warningSurface: "#fff1db",
  success: "#1c5b43",
  successSurface: "#e4f3eb",
  track: "#d7e1ee",
  reached: "#7293d8",
  highlight: "#edf3ff",
  heroLabel: "#e6edff",
  focus: "#8a4b08",
} as const;

export const radius = {
  small: 8,
  control: 12,
  card: 16,
} as const;

export const motion = { pressedOpacity: 0.84, duration: 160 } as const;
export const touchTarget = 48;

// The solid canvas remains the fallback on platforms without gradient support.
// Native gradients use the renderer's static background, rather than a blur
// view on every card, to keep scrolling and text rendering inexpensive.
export const ambient =
  "radial-gradient(ellipse at top right, rgba(205, 220, 255, 0.3), transparent 48%), radial-gradient(ellipse at top left, rgba(255, 255, 255, 0.8), transparent 56%)";

export const shadow = {
  shadowColor: color.ink,
  shadowOpacity: 0.055,
  shadowRadius: space.xs,
  shadowOffset: { width: 0, height: space.micro },
  elevation: 1,
} as const;

export const glass = {
  backgroundColor: color.glass,
  borderColor: color.border,
  borderWidth: 1,
  borderRadius: radius.card,
  ...shadow,
} as const;

export const primaryControl = {
  backgroundColor: color.accent,
  borderRadius: radius.control,
  minHeight: touchTarget,
  paddingHorizontal: space.sm,
  paddingVertical: space.xs,
  alignItems: "center",
  justifyContent: "center",
} as const;

export const primaryText = {
  color: color.onAccent,
  fontSize: type.body,
  fontWeight: "700",
  textAlign: "center",
} as const;

export const secondaryControl = {
  minHeight: touchTarget,
  borderColor: color.border,
  borderWidth: 1,
  borderRadius: radius.control,
  backgroundColor: color.glassStrong,
  paddingHorizontal: space.sm,
  paddingVertical: space.xs,
  justifyContent: "center",
} as const;
