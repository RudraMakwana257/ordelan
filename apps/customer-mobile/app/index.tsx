import { StockHome } from "@ordelan/ui-mobile/stock-home";
import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import { lazy, Suspense } from "react";
import { ActivityIndicator } from "react-native";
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
    <StockHome title={config.expo.name} role="Customer app">
      <SafetyHelp storage={AsyncStorage} />
    </StockHome>
  );
}

registerRootComponent(App);
