import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ambient, color, glass, space, type } from "./design-tokens";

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
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.screen}
    >
      <View style={styles.content}>
        <View style={styles.intro}>
          <Text style={styles.role}>{role}</Text>
          <Text accessibilityRole="header" style={styles.heading}>
            {title}
          </Text>
        </View>
        {children}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  background: {
    backgroundColor: color.canvas,
    experimental_backgroundImage: ambient,
  },
  screen: {
    flexGrow: 1,
    paddingHorizontal: space.sm,
    paddingTop: space.xxl,
    paddingBottom: space.xl,
  },
  content: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    gap: space.md,
  },
  intro: {
    ...glass,
    padding: space.md,
    gap: space.xs,
  },
  role: {
    fontSize: type.caption,
    color: color.accent,
    fontWeight: "700",
  },
  heading: {
    color: color.ink,
    fontSize: type.heading,
    fontWeight: "800",
  },
});
