// Not the stock Partner entry. Only disposable simulator packaging selects it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerRootComponent } from "expo";
import { createOfferClient } from "./offer-client";
import { OfferScreen } from "./offer-screen";
import { createOneTimeSessionReader } from "./offer-session";

const sessionKey = "ordelan:ci:one-time-partner-offer-session";
const readSession = createOneTimeSessionReader(
  () => AsyncStorage.getItem(sessionKey),
  () => AsyncStorage.removeItem(sessionKey),
);
async function readFixture() {
  const payload: unknown = JSON.parse(await readSession());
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
  const client = createOfferClient(
    {
      origin: payload.origin,
      bearer: payload.bearer,
      serviceId: payload.serviceId,
    },
    globalThis.fetch,
  );
  return {
    client,
    key: payload.key,
    ...("executionEnabled" in payload && payload.executionEnabled === true
      ? { execution: client }
      : {}),
  };
}

function Preview() {
  return <OfferScreen readFixture={readFixture} />;
}
registerRootComponent(Preview);
