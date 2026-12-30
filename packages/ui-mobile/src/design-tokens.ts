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
  canvas: "#f5f4ec",
  ink: "#172d24",
  muted: "#46594e",
  accent: "#174b37",
  accentDark: "#123b2c",
  onAccent: "#ffffff",
  border: "#bfcfc4",
  glass: "rgba(255, 255, 250, 0.88)",
  glassStrong: "#fffdf7",
  inset: "rgba(223, 235, 224, 0.72)",
  tint: "#e0ece2",
  warning: "#634313",
  warningSurface: "#faecd0",
  success: "#17472d",
  successSurface: "#dfede1",
  track: "#d1ddd3",
  reached: "#73977c",
  highlight: "#f8ebce",
  heroLabel: "#e1eee3",
  focus: "#8a4b08",
} as const;

export const radius = {
  small: 8,
  control: 16,
  card: 24,
} as const;

export const motion = { pressedOpacity: 0.84, duration: 160 } as const;
export const touchTarget = 48;

// The solid canvas remains the fallback on platforms without gradient support.
// Native gradients use the renderer's static background, rather than a blur
// view on every card, to keep scrolling and text rendering inexpensive.
export const ambient =
  "radial-gradient(ellipse at top right, rgba(181, 210, 188, 0.55), transparent 64%), radial-gradient(ellipse at top left, rgba(248, 235, 206, 0.8), transparent 64%)";

export const shadow = {
  shadowColor: color.ink,
  shadowOpacity: 0.08,
  shadowRadius: space.sm,
  shadowOffset: { width: 0, height: space.xs },
  elevation: 2,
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
