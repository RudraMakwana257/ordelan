import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  executionCopy,
  partnerAction,
} from "@ordelan/ui-mobile/execution-preview";
import { getCatalogueTranslation } from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import type { ExecutionJob, PartnerExecutionClient } from "./offer-client";

type State =
  | { kind: "loading" | "unavailable" | "empty" }
  | { kind: "ready"; job: ExecutionJob };

/** A fresh signed job read, not the offer receipt, controls the next action. */
export function ExecutionPartnerPanel({
  client,
  locale,
  expectedBookingId,
}: {
  client: PartnerExecutionClient;
  locale: CatalogueLocale;
  expectedBookingId?: string | undefined;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const current = useRef<State>({ kind: "loading" });
  const controller = useRef<{ active: boolean; busy: boolean } | undefined>(
    undefined,
  );
  const copy = executionCopy[locale];
  function apply(next: State, lifetime: { active: boolean }) {
    if (lifetime.active) {
      current.current = next;
      setState(next);
    }
  }
  useEffect(() => {
    const lifetime = { active: true, busy: false };
    controller.current = lifetime;
    async function initialRead() {
      lifetime.busy = true;
      try {
        const job = await client.listJobs();
        if (expectedBookingId && job?.bookingId !== expectedBookingId)
          throw new Error("Unexpected test job");
        apply(job ? { kind: "ready", job } : { kind: "empty" }, lifetime);
      } catch {
        apply({ kind: "unavailable" }, lifetime);
      } finally {
        lifetime.busy = false;
      }
    }
    apply({ kind: "loading" }, lifetime);
    void initialRead();
    return () => {
      lifetime.active = false;
    };
  }, [client, expectedBookingId]);
  async function refresh(advance = false) {
    const lifetime = controller.current;
    if (!lifetime?.active || lifetime.busy) return;
    const selected = current.current;
    if (
      advance &&
      (selected.kind !== "ready" || !partnerAction(selected.job.status))
    )
      return;
    lifetime.busy = true;
    apply({ kind: "loading" }, lifetime);
    try {
      if (advance && selected.kind === "ready") {
        // No automatic replay: even a failed response can have committed.
        // Re-read the signed current state before offering another action.
        try {
          await client.advanceJob(selected.job);
        } catch {
          /* Reconcile by read below. */
        }
      }
      const job = await client.listJobs();
      if (expectedBookingId && job?.bookingId !== expectedBookingId)
        throw new Error("Unexpected test job");
      apply(job ? { kind: "ready", job } : { kind: "empty" }, lifetime);
    } catch {
      apply({ kind: "unavailable" }, lifetime);
    } finally {
      lifetime.busy = false;
    }
  }
  const action =
    state.kind === "ready" ? partnerAction(state.job.status) : undefined;
  const t = getCatalogueTranslation(locale);
  return (
    <View style={styles.card}>
      <Text
        accessibilityRole="header"
        accessibilityLanguage={locale}
        style={styles.heading}
      >
        {copy.title}
      </Text>
      <Text
        accessibilityLanguage={locale}
        accessibilityLiveRegion="polite"
        testID="partner-test-execution-status"
        style={styles.status}
      >
        {state.kind === "ready"
          ? copy.states[state.job.status]
          : copy[state.kind]}
      </Text>
      {state.kind === "ready" ? (
        <>
          {!expectedBookingId ? (
            <>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {t("bookingId")}
              </Text>
              <Text
                selectable
                style={styles.status}
                testID="partner-test-execution-booking-id"
              >
                {state.job.bookingId}
              </Text>
            </>
          ) : null}
          {action ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLanguage={locale}
              testID={`partner-test-execution-${action}`}
              style={styles.primary}
              onPress={() => void refresh(true)}
            >
              <Text style={styles.button}>{copy.actions[action]}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {state.kind !== "loading" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLanguage={locale}
          testID="partner-test-execution-refresh"
          style={styles.secondary}
          onPress={() => void refresh()}
        >
          <Text style={styles.secondaryText}>{copy.refresh}</Text>
        </Pressable>
      ) : null}
      <Text accessibilityLanguage={locale} style={styles.note}>
        {copy.testOnly}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fffdf8",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#d5ddd4",
    padding: 16,
    gap: 12,
  },
  heading: { color: "#163328", fontSize: 21, fontWeight: "700" },
  status: { color: "#163328", fontSize: 17, fontWeight: "600" },
  note: { color: "#495c51", fontSize: 15 },
  primary: {
    minHeight: 48,
    backgroundColor: "#184132",
    borderRadius: 12,
    justifyContent: "center",
    padding: 12,
  },
  button: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 17,
    textAlign: "center",
  },
  secondary: {
    minHeight: 48,
    borderColor: "#184132",
    borderWidth: 1,
    borderRadius: 12,
    justifyContent: "center",
    padding: 12,
  },
  secondaryText: {
    color: "#184132",
    fontWeight: "700",
    fontSize: 17,
    textAlign: "center",
  },
});
