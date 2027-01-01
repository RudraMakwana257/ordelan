// Temporary Expo entry for the isolated native runner only. Not the app entry.
import { registerRootComponent } from "expo";
import { Component, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { color, space, type } from "@ordelan/ui-mobile/design-tokens";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CataloguePreview } from "./catalogue-preview";
import type { IsolatedBookingConnection } from "./isolated-booking-preview";
import {
  bootstrapNativeBooking,
  NativeBookingBootstrapError,
  reserveNativeBookingGeneration,
  shareNativeBookingBootstrap,
} from "./native-booking-bootstrap.local";
import {
  createStagingBookingClient,
  StagingBookingReadUnavailable,
} from "./staging-booking-client";

const diagnosticText = { color: color.muted, fontSize: type.caption } as const;

const sessionKey = "ordelan:ci:one-time-booking-session";

async function readConnection(
  raw: string,
  signal: AbortSignal,
  reportRead: (bookingId: string) => void,
  reportTransport: (state: string) => void,
  reportReplay: (state: string) => void,
): Promise<IsolatedBookingConnection> {
  // This file is provided by the isolated runner from app-private data,
  // never from source, public environment variables, or a deep link.
  const payload: unknown = JSON.parse(raw);
  if (typeof payload !== "object" || !payload)
    throw new Error("No test session");
  if (
    !("origin" in payload) ||
    typeof payload.origin !== "string" ||
    !("bearer" in payload) ||
    typeof payload.bearer !== "string" ||
    !("scope" in payload) ||
    typeof payload.scope !== "string" ||
    !("key" in payload) ||
    typeof payload.key !== "string" ||
    !("fixture" in payload) ||
    typeof payload.fixture !== "object" ||
    !payload.fixture ||
    !("serviceId" in payload.fixture) ||
    typeof payload.fixture.serviceId !== "string" ||
    !("slotId" in payload.fixture) ||
    typeof payload.fixture.slotId !== "string"
  ) {
    throw new Error("Invalid test session");
  }
  const { origin, bearer, scope, key } = payload;
  const shouldLoseFirstPostResponse =
    "loseFirstResponse" in payload && payload.loseFirstResponse === true;
  let loseStatusForBooking: string | undefined;
  const lostKey = `ordelan:ci:lost-response:${encodeURIComponent(scope)}`;
  const pendingReplay = "pending:";

  // Reserve a generation before display; re-injection preserves this counter.
  // The booking recovery record, not this allocator, owns any retry key.
  const generation = await reserveNativeBookingGeneration(
    AsyncStorage,
    scope,
    signal,
  );
  let intent = 0;

  const api = createStagingBookingClient({
    origin,
    executionEnabled:
      "executionEnabled" in payload && payload.executionEnabled === true,
    getAccessToken: async () => bearer,
    async fetchRequest(url, init) {
      const isRequestPost =
        typeof url === "string" &&
        new URL(url).pathname === "/v1/bookings" &&
        init?.method === "POST";
      if (isRequestPost) reportReplay("fetch-started");
      reportTransport("waiting");
      let response: Response;
      try {
        response = await globalThis.fetch(url, init);
      } catch (error) {
        if (isRequestPost) reportReplay("fetch-rejected");
        reportTransport("network-error");
        throw error;
      }
      if (isRequestPost) reportReplay("fetch-returned");
      const moved =
        response.redirected || (response.url && response.url !== url);
      reportTransport(
        `HTTP ${response.status}${moved ? " endpoint-mismatch" : ""}`,
      );
      if (
        shouldLoseFirstPostResponse &&
        isRequestPost &&
        !moved &&
        response.status === 201 &&
        (await AsyncStorage.getItem(lostKey)) === null
      ) {
        const requestKey = new Headers(init?.headers).get("Idempotency-Key");
        if (requestKey) {
          await AsyncStorage.setItem(lostKey, pendingReplay + requestKey);
          reportReplay("response-dropped");
          throw new Error("Isolated fixture dropped the committed response");
        }
      }
      return response;
    },
  });
  return {
    scope,
    fixture: {
      serviceId: payload.fixture.serviceId,
      slotId: payload.fixture.slotId,
    },
    newRequestKey: () => `${key}-${generation}-${++intent}`,
    client: {
      ...api,
      async send(input, key) {
        const booking = await api.send(input, key);
        // The simulator relaunches before replaying the dropped request.
        if (
          shouldLoseFirstPostResponse &&
          (await AsyncStorage.getItem(lostKey)) === pendingReplay + key
        ) {
          // Keep the marker so a subsequent send cannot drop another response.
          await AsyncStorage.setItem(lostKey, "1");
          loseStatusForBooking = booking.id;
        }
        return booking;
      },
      async read(id) {
        const booking = await api.read(id);
        if (booking.id === id && id === loseStatusForBooking) {
          loseStatusForBooking = undefined;
          throw new StagingBookingReadUnavailable(
            "Isolated fixture dropped the status response",
          );
        }
        if (booking.id === id) reportRead(booking.id);
        return booking;
      },
    },
  };
}

type FixtureUpdate = { kind: "read" | "transport" | "replay"; value: string };

const joinBookingBootstrap = shareNativeBookingBootstrap<
  IsolatedBookingConnection,
  FixtureUpdate
>((report) =>
  bootstrapNativeBooking({
    read: () => AsyncStorage.getItem(sessionKey),
    consume: () => AsyncStorage.removeItem(sessionKey),
    configure: (raw, signal) =>
      readConnection(
        raw,
        signal,
        (value) => report({ kind: "read", value }),
        (value) => report({ kind: "transport", value }),
        (value) => report({ kind: "replay", value }),
      ),
  }),
);

class FixtureRenderBoundary extends Component<
  { children: ReactNode },
  { errorKind?: string }
> {
  state: { errorKind?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    // Keep the synthetic transport marker outside this boundary. Never
    // forward raw exception messages or stack traces from the test fixture.
    return {
      errorKind:
        error instanceof TypeError
          ? "type-error"
          : error instanceof RangeError
            ? "range-error"
            : "other-error",
    };
  }

  render() {
    return this.state.errorKind ? (
      <Text testID="isolated-booking-render-error" style={diagnosticText}>
        {this.state.errorKind}
      </Text>
    ) : (
      this.props.children
    );
  }
}

function NativeBookingFixture() {
  const [connection, setConnection] = useState<IsolatedBookingConnection>();
  const [bootstrapFailure, setBootstrapFailure] = useState<string>();
  const [completedRead, setCompletedRead] = useState<string>();
  const [transport, setTransport] = useState("not-started");
  const [replay, setReplay] = useState("not-started");
  useEffect(() => {
    if (!__DEV__) return;
    let active = true;
    const subscription = joinBookingBootstrap(({ kind, value }) => {
      if (kind === "read") setCompletedRead(value);
      else if (kind === "transport") setTransport(value);
      else setReplay(value);
    });
    void subscription.ready
      .then((localConnection) => {
        if (active) setConnection(localConnection);
      })
      .catch((error: unknown) => {
        if (active)
          setBootstrapFailure(
            error instanceof NativeBookingBootstrapError
              ? error.message
              : "Test session unavailable",
          );
      });
    return () => {
      active = false;
      subscription.cancel();
    };
  }, []);
  if (__DEV__ && connection)
    return (
      <View style={{ flex: 1, backgroundColor: color.canvas }}>
        <FixtureRenderBoundary>
          <CataloguePreview bookingConnection={connection} />
        </FixtureRenderBoundary>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
          <Text testID="isolated-booking-transport" style={diagnosticText}>
            {transport}
          </Text>
          <Text testID="isolated-booking-replay" style={diagnosticText}>
            {replay}
          </Text>
        </View>
        {completedRead && (
          <Text testID="isolated-booking-read-completed" style={diagnosticText}>
            {`Read complete: ${completedRead}`}
          </Text>
        )}
      </View>
    );
  return (
    <ScrollView
      style={{ backgroundColor: color.canvas }}
      contentContainerStyle={{ padding: space.sm }}
    >
      <Text
        testID="isolated-booking-bootstrap"
        style={{ color: color.ink, fontSize: type.body }}
      >
        {__DEV__
          ? (bootstrapFailure ?? "Preparing isolated booking test")
          : "Test session unavailable"}
      </Text>
    </ScrollView>
  );
}

registerRootComponent(NativeBookingFixture);
