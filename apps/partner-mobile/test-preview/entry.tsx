// Not the stock Partner entry. Only disposable simulator packaging selects it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import { createOfferClient } from "./offer-client";
import { OfferScreen } from "./offer-screen";

const sessionKey = "ordelan:ci:one-time-partner-offer-session";
async function readFixture() {
  const raw = await AsyncStorage.getItem(sessionKey);
  const payload: unknown = raw ? JSON.parse(raw) : null;
  if (
    !payload ||
    typeof payload !== "object" ||
    !("origin" in payload) ||
    typeof payload.origin !== "string" ||
    !("bearer" in payload) ||
    typeof payload.bearer !== "string" ||
    !("serviceId" in payload) ||
    typeof payload.serviceId !== "string" ||
    !("key" in payload) ||
    typeof payload.key !== "string"
  )
    throw new Error("No valid disposable Partner session");
  return {
    client: createOfferClient(
      {
        origin: payload.origin,
        bearer: payload.bearer,
        serviceId: payload.serviceId,
      },
      globalThis.fetch,
    ),
    key: payload.key,
  };
}

function Preview() {
  return <OfferScreen readFixture={readFixture} />;
}
registerRootComponent(Preview);
