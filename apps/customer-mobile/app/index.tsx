import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import { lazy, Suspense } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text } from "react-native";
import config from "../app.json";

// Keep the preview dependency inside Metro's development-only branch.
const CataloguePreview =
  __DEV__ && process.env.EXPO_PUBLIC_ORDELAN_CATALOGUE_PREVIEW === "1"
    ? lazy(async () => ({
        default: (await import("./catalogue-preview")).CataloguePreview,
      }))
    : null;

function App() {
  if (CataloguePreview) {
    return (
      <Suspense
        fallback={<ActivityIndicator accessibilityRole="progressbar" />}
      >
        <CataloguePreview />
      </Suspense>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} style={styles.background}>
      <Text accessibilityRole="header" style={styles.heading}>
        {config.expo.name}
      </Text>
      <Text>Customer app</Text>
      <SafetyHelp storage={AsyncStorage} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  background: { backgroundColor: "#fff" },
  screen: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    padding: 24,
  },
  heading: { fontSize: 28, fontWeight: "600", color: "#182522" },
});

registerRootComponent(App);
