import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import { ScrollView, StyleSheet, Text } from "react-native";
import config from "../app.json";
import { CataloguePreview } from "./catalogue-preview";

function App() {
  if (__DEV__ && process.env.EXPO_PUBLIC_ORDELAN_CATALOGUE_PREVIEW === "1") {
    return <CataloguePreview />;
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
