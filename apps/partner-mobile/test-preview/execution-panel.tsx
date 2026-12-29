import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  executionCopy,
  executionStage,
  partnerAction,
} from "@ordelan/ui-mobile/execution-preview";
import { getCatalogueTranslation } from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import type { PartnerExecutionClient } from "./offer-client";
import { createExecutionFlow } from "./execution-flow";
import { getExecutionVisitDetails } from "./offer-timing";
import type { ExecutionState } from "./execution-flow";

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
  const [state, setState] = useState<ExecutionState>({ kind: "loading" });
  const controller = useRef<ReturnType<typeof createExecutionFlow> | undefined>(
    undefined,
  );
  const copy = executionCopy[locale];
  useEffect(() => {
    const flow = createExecutionFlow(client, expectedBookingId, setState);
    controller.current = flow;
    void flow.refresh();
    return () => flow.dispose();
  }, [client, expectedBookingId]);
  const flow = controller.current;
  const readyJob = state.kind === "ready" ? state.job : undefined;
  const lastVerified =
    state.kind === "loading" || state.kind === "unavailable"
      ? state.lastVerified
      : undefined;
  const visibleJob = readyJob ?? lastVerified;
  const action = readyJob ? partnerAction(readyJob.status) : undefined;
  // A stale visit is read-only context, not a newly verified progress step.
  const stage = readyJob ? executionStage(readyJob.status, locale) : undefined;
  const visit = visibleJob
    ? getExecutionVisitDetails(visibleJob, locale)
    : undefined;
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
      {stage ? (
        <View style={styles.progress}>
          <Text
            accessibilityLanguage={locale}
            testID="partner-test-execution-step"
            style={styles.progressStep}
          >
            {stage.label}
          </Text>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.progressTrack}
          >
            {Array.from({ length: stage.total }, (_, index) => (
              <View
                key={index}
                style={[
                  styles.progressSegment,
                  index + 1 <= stage.step && styles.progressReached,
                  index + 1 === stage.step && styles.progressCurrent,
                ]}
              />
            ))}
          </View>
        </View>
      ) : null}
      {visibleJob ? (
        <>
          {lastVerified ? (
            <Text accessibilityLanguage={locale} style={styles.note}>
              {copy.lastVerifiedStatus}: {copy.states[lastVerified.status]}
            </Text>
          ) : null}
          {!expectedBookingId && visit ? (
            <View style={styles.visitDetails}>
              <Text
                accessibilityLanguage={locale}
                style={styles.service}
                testID="partner-test-execution-service"
              >
                {visit.service}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {visit.visitLabel}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {visit.startLabel}
              </Text>
              <Text
                accessibilityLanguage={locale}
                style={styles.detail}
                testID="partner-test-execution-start-time"
              >
                {visit.start}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {visit.endLabel}
              </Text>
              <Text
                accessibilityLanguage={locale}
                style={styles.detail}
                testID="partner-test-execution-end-time"
              >
                {visit.end}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {t("bookingId")}
              </Text>
              <Text
                selectable
                style={styles.detail}
                testID="partner-test-execution-booking-id"
              >
                {visibleJob.bookingId}
              </Text>
            </View>
          ) : null}
          {action && readyJob ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLanguage={locale}
              testID={`partner-test-execution-${action}`}
              style={styles.primary}
              onPress={() => void flow?.refresh({ job: readyJob, action })}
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
          onPress={() => void flow?.refresh()}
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
  progress: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#f0f3eb",
    gap: 9,
  },
  progressStep: { color: "#46594c", fontSize: 15, fontWeight: "600" },
  progressTrack: { flexDirection: "row", gap: 5 },
  progressSegment: {
    flex: 1,
    minHeight: 7,
    backgroundColor: "#cdd8cc",
    borderRadius: 4,
  },
  progressReached: { backgroundColor: "#73977c" },
  progressCurrent: { backgroundColor: "#184132" },
  note: { color: "#495c51", fontSize: 15 },
  visitDetails: {
    backgroundColor: "#f0f3eb",
    borderRadius: 12,
    padding: 12,
    gap: 5,
  },
  service: { color: "#163328", fontSize: 20, fontWeight: "700" },
  detail: { color: "#163328", fontSize: 16, fontWeight: "600" },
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
