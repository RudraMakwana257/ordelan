import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { ambient, color, space, type } from "./design-tokens";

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
    <ScrollView style={styles.background} contentContainerStyle={styles.screen}>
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
    experimental_backgroundImage: ambient,
  },
  // Keep Safety Help a direct child of the established centered scroll
  // layout so opening, selecting a language, and closing do not relocate
  // nested/elevated controls unpredictably.
  screen: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    padding: space.md,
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
