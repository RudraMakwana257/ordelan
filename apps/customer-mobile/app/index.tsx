import { registerRootComponent } from "expo";
import { StyleSheet, Text, View } from "react-native";
import config from "../app.json";

function App() {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.heading}>
        {config.expo.name}
      </Text>
      <Text>Customer app</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    padding: 24,
  },
  heading: { fontSize: 28, fontWeight: "600", color: "#182522" },
});

registerRootComponent(App);
