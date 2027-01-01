import { StockHome } from "@ordelan/ui-mobile/stock-home";
import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import config from "../app.json";

function App() {
  return (
    <StockHome title={config.expo.name} role="Partner app">
      <SafetyHelp storage={AsyncStorage} />
    </StockHome>
  );
}

registerRootComponent(App);
