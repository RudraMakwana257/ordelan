import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { color, space, type } from "./design-tokens";

// Stock entry stays a truthful holding screen. No test-only or live booking
// feature is imported by this shared presentation component.
export function StockHome({
  title,
  role,
  children,
}: {
  title: string;
  role: string;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={styles.background}
      contentContainerStyle={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Text accessibilityRole="header" style={styles.heading}>
        {title}
      </Text>
      <Text style={styles.role}>{role}</Text>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  background: {
    backgroundColor: color.canvas,
  },
  // Anchor the holding screen and Safety Help near the top. Opening the
  // panel must not recenter the preceding controls or move their origin as
  // the panel grows, including after restoring the language on launch.
  screen: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: space.sm,
    padding: space.md,
    paddingTop: space.section,
  },
  role: {
    fontSize: type.body,
    color: color.muted,
    fontWeight: "700",
  },
  heading: {
    color: color.ink,
    fontSize: type.heading,
    fontWeight: "800",
    textAlign: "center",
  },
});
