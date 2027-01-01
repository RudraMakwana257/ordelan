import { VisualIcon } from "@ordelan/ui-mobile/visual-icon";
import {
  color,
  glass,
  motion,
  primaryControl,
  primaryText,
  radius,
  secondaryControl,
  space,
  type,
} from "@ordelan/ui-mobile/design-tokens";
import { useLayoutEffect, useRef, useState } from "react";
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
  // An execution panel removed with its fixture must reject queued old taps.
  useLayoutEffect(() => {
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
      <View style={styles.headerRow}>
        <View style={styles.headingIcon}>
          <VisualIcon name="calendar" size={32} />
        </View>
        <Text
          accessibilityRole="header"
          accessibilityLanguage={locale}
          style={styles.heading}
        >
          {copy.title}
        </Text>
      </View>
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
              <View style={styles.headerRow}>
                <VisualIcon name="tools" size={32} />
                <Text
                  accessibilityLanguage={locale}
                  style={styles.service}
                  testID="partner-test-execution-service"
                >
                  {visit.service}
                </Text>
              </View>
              <Text accessibilityLanguage={locale} style={styles.note}>
                {visit.visitLabel}
              </Text>
              <Text
                accessibilityLanguage={locale}
                style={styles.detail}
                testID="partner-test-execution-start-time"
              >
                {visit.start}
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
              style={({ pressed }) => [
                styles.primary,
                pressed && styles.pressed,
              ]}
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
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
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
  card: { ...glass, padding: space.sm, gap: space.sm },
  headerRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  headingIcon: {
    backgroundColor: color.tint,
    borderRadius: radius.small,
    padding: space.xs,
  },
  heading: {
    color: color.ink,
    fontSize: type.section,
    fontWeight: "700",
    flex: 1,
  },
  status: { color: color.ink, fontSize: type.body, fontWeight: "600" },
  progress: {
    padding: space.sm,
    borderRadius: radius.small,
    backgroundColor: color.inset,
    gap: space.xs,
  },
  progressStep: {
    color: color.muted,
    fontSize: type.caption,
    fontWeight: "600",
  },
  progressTrack: { flexDirection: "row", gap: space.micro },
  progressSegment: {
    flex: 1,
    minHeight: space.xs,
    backgroundColor: color.track,
    borderRadius: space.micro,
  },
  progressReached: { backgroundColor: color.reached },
  progressCurrent: { backgroundColor: color.accentDark },
  note: { color: color.muted, fontSize: type.body },
  visitDetails: {
    backgroundColor: color.inset,
    borderRadius: radius.control,
    padding: space.sm,
    gap: space.xs,
  },
  service: {
    color: color.ink,
    fontSize: type.body,
    fontWeight: "700",
    flex: 1,
  },
  detail: { color: color.ink, fontSize: type.body, fontWeight: "600" },
  primary: primaryControl,
  button: primaryText,
  secondary: { ...secondaryControl, borderColor: color.accent },
  secondaryText: {
    color: color.accent,
    fontWeight: "700",
    fontSize: type.body,
    textAlign: "center",
  },
  pressed: { opacity: motion.pressedOpacity },
});
