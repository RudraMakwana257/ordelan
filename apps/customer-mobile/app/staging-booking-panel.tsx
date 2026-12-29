import { Pressable, StyleSheet, Text, View } from "react-native";
import { getCatalogueTranslation } from "@ordelan/ui-mobile/catalogue-copy";
import {
  executionCopy,
  executionStage,
} from "@ordelan/ui-mobile/execution-preview";
import type { ExecutionStatus } from "@ordelan/ui-mobile/execution-preview";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import { formatStagingPrice } from "./staging-booking-price";
import type { BookingFlow } from "./staging-booking-flow";
import {
  formatStagingVisitTime,
  formatStagingVisitWindow,
} from "./staging-booking-time";

type VisitView = {
  readonly id: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly pricePaise: string;
};
type Quote = VisitView & {
  readonly version: number;
  readonly expiresAt: string;
};
type Booking = VisitView & {
  readonly status: "REQUESTED" | ExecutionStatus;
  readonly confirmationDeadline: string;
};
type PanelAction =
  | "load-quote"
  | "send"
  | "retry-send"
  | "reopen"
  | "confirm-completion";

const presentationLocale: Record<CatalogueLocale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  gu: "gu-IN",
  "hi-Latn": "en-IN",
  "gu-Latn": "en-IN",
};

export function StagingBookingPanel({
  locale,
  flow,
  onAction,
  hasReceipt,
  executionEnabled = false,
}: {
  locale: CatalogueLocale;
  hasReceipt: boolean;
  executionEnabled?: boolean;
  flow: BookingFlow<Quote, Booking>;
  onAction: (type: PanelAction) => void;
}) {
  const t = getCatalogueTranslation(locale);
  const execution = executionCopy[locale];
  const formatLocale = presentationLocale[locale];
  const lastVerified =
    flow.phase === "reopening" || flow.phase === "read-unavailable"
      ? flow.lastVerified
      : undefined;
  const pendingRequest =
    flow.phase === "requested"
      ? flow.booking
      : lastVerified?.status === "REQUESTED"
        ? lastVerified
        : undefined;
  const visit =
    flow.phase === "review"
      ? flow.quote
      : flow.phase === "confirmed"
        ? flow.booking
        : (pendingRequest ?? lastVerified);
  const bookingId =
    "booking" in flow
      ? flow.booking.id
      : "bookingId" in flow
        ? flow.bookingId
        : undefined;
  const waiting =
    flow.phase === "loading-quote" ||
    flow.phase === "sending" ||
    flow.phase === "reopening";
  const title =
    flow.phase === "review"
      ? t("reviewQuote")
      : flow.phase === "requested"
        ? t("requested")
        : flow.phase === "confirmed"
          ? executionEnabled &&
            flow.booking.status !== "REQUESTED" &&
            flow.booking.status !== "ASSIGNED"
            ? execution.states[flow.booking.status]
            : t("testVisitConfirmed")
          : lastVerified
            ? t("lastKnownRequest")
            : t("bookingHeading");

  // Only a current authoritative execution read has a current stage. A
  // pending request or stale snapshot must not look like a fresh progress bar.
  const stage =
    executionEnabled &&
    flow.phase === "confirmed" &&
    flow.booking.status !== "REQUESTED"
      ? executionStage(flow.booking.status, locale)
      : undefined;

  const notice = {
    idle: t("testOnly"),
    "loading-quote": t("loadingQuote"),
    "quote-unavailable": t("quoteUnavailable"),
    "quote-stale": t("quoteStale"),
    review: t("testOnly"),
    sending: t("sendingRequest"),
    "send-uncertain": t("unknownSend"),
    "send-rejected": t("requestRejected"),
    reopening: t("reopeningRequest"),
    "read-unavailable": t("readUnavailable"),
    requested: t("notConfirmed"),
    confirmed:
      executionEnabled &&
      flow.phase === "confirmed" &&
      flow.booking.status !== "ASSIGNED"
        ? execution.testOnly
        : t("testConfirmationOnly"),
  }[flow.phase];

  const action: [PanelAction, string] | undefined = waiting
    ? undefined
    : flow.phase === "confirmed"
      ? executionEnabled
        ? flow.booking.status === "AWAITING_CONFIRMATION"
          ? ["confirm-completion", execution.confirm]
          : ["reopen", execution.refresh]
        : undefined
      : flow.phase === "review"
        ? ["send", t("sendRequest")]
        : flow.phase === "send-uncertain"
          ? ["retry-send", t("retryRequest")]
          : flow.phase === "read-unavailable" ||
              flow.phase === "requested" ||
              (flow.phase === "idle" && hasReceipt)
            ? ["reopen", t("reopenRequest")]
            : ["load-quote", t("getQuote")];

  const price = visit
    ? formatStagingPrice(formatLocale, visit.pricePaise)
    : null;

  const detail = (
    label: string,
    value: string,
    options: { selectable?: boolean; testID?: string } = {},
  ) => (
    <View style={styles.detail}>
      <Text style={styles.detailLabel} accessibilityLanguage={locale}>
        {label}
      </Text>
      <Text
        style={styles.detailValue}
        accessibilityLanguage={locale}
        selectable={options.selectable ?? false}
        testID={options.testID}
      >
        {value}
      </Text>
    </View>
  );

  return (
    <View
      style={[styles.card, flow.phase === "confirmed" && styles.confirmedCard]}
    >
      <Text
        style={styles.heading}
        accessibilityRole="header"
        accessibilityLanguage={locale}
      >
        {title}
      </Text>
      <Text
        accessibilityLiveRegion="polite"
        accessibilityLanguage={locale}
        style={[
          styles.notice,
          flow.phase === "confirmed" && styles.confirmedNotice,
        ]}
      >
        {notice}
      </Text>
      {stage ? (
        <View style={styles.progress}>
          <View style={styles.progressHeading}>
            <Text style={styles.progressTitle} accessibilityLanguage={locale}>
              {execution.title}
            </Text>
            <Text
              accessibilityLanguage={locale}
              testID="isolated-booking-execution-step"
              style={styles.progressStep}
            >
              {stage.label}
            </Text>
          </View>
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
      {((visit && price !== null) || bookingId) && (
        <View style={styles.details}>
          {visit && price !== null && (
            <>
              <Text style={styles.timeNote} accessibilityLanguage={locale}>
                {t("indiaTimeNote")}
              </Text>
              {detail(
                t("visitTime"),
                formatStagingVisitWindow(
                  formatLocale,
                  visit.startAt,
                  visit.endAt,
                ),
              )}
              {detail(t("totalPrice"), price)}
              {flow.phase === "review" &&
                detail(
                  t("validUntil"),
                  formatStagingVisitTime(formatLocale, flow.quote.expiresAt),
                )}
            </>
          )}
          {bookingId &&
            detail(t("bookingId"), bookingId, {
              selectable: true,
              testID: "isolated-booking-id",
            })}
          {lastVerified &&
            detail(
              execution.lastVerifiedStatus,
              lastVerified.status === "REQUESTED"
                ? t("notConfirmed")
                : execution.states[lastVerified.status],
            )}
          {pendingRequest &&
            detail(
              t("confirmBy"),
              formatStagingVisitTime(
                formatLocale,
                pendingRequest.confirmationDeadline,
              ),
            )}
        </View>
      )}
      {action && (
        <Pressable
          testID={`isolated-booking-action-${action[0]}`}
          accessibilityRole="button"
          accessibilityLabel={action[1]}
          accessibilityLanguage={locale}
          onPress={() => onAction(action[0])}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonLabel}>{action[1]}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    gap: 14,
    borderRadius: 20,
    borderColor: "#cad5c8",
    borderWidth: 1,
    backgroundColor: "#fffdf7",
  },
  confirmedCard: { borderColor: "#a2bca8" },
  heading: { color: "#152d22", fontSize: 24, fontWeight: "700" },
  notice: {
    color: "#644313",
    backgroundColor: "#f7e8c6",
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    lineHeight: 23,
  },
  confirmedNotice: { color: "#173b2a", backgroundColor: "#e2eee4" },
  progress: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#f0f3eb",
    gap: 9,
  },
  progressHeading: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 6,
  },
  progressTitle: { color: "#163328", fontSize: 15, fontWeight: "600" },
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
  details: { gap: 2, paddingBottom: 3 },
  timeNote: { color: "#46594c", fontSize: 14, lineHeight: 20 },
  detail: {
    borderBottomColor: "#cad5c8",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
    gap: 4,
  },
  detailLabel: { color: "#46594c", fontSize: 15, fontWeight: "500" },
  detailValue: { color: "#152d22", fontSize: 17, fontWeight: "600" },
  button: {
    minHeight: 50,
    padding: 13,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 13,
    backgroundColor: "#174631",
  },
  buttonLabel: {
    color: "#fffdf7",
    fontWeight: "700",
    fontSize: 17,
    textAlign: "center",
  },
  pressed: { opacity: 0.82 },
});
