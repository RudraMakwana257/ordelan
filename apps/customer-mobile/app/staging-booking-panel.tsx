import { Pressable, StyleSheet, Text, View } from "react-native";
import { getCatalogueTranslation } from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import { formatStagingPrice } from "./staging-booking-price";
import type { BookingFlow } from "./staging-booking-flow";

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
  readonly status: "REQUESTED" | "ASSIGNED";
  readonly confirmationDeadline: string;
};
type PanelAction = "load-quote" | "send" | "retry-send" | "reopen";

const presentationLocale: Record<CatalogueLocale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  gu: "gu-IN",
  "hi-Latn": "en-IN",
  "gu-Latn": "en-IN",
};

function formatVisitTime(
  locale: CatalogueLocale,
  value: string,
  date: boolean,
) {
  return new Intl.DateTimeFormat(presentationLocale[locale], {
    timeStyle: "short",
    ...(date ? { dateStyle: "medium" } : {}),
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

export function StagingBookingPanel({
  locale,
  flow,
  onAction,
  hasReceipt,
}: {
  locale: CatalogueLocale;
  hasReceipt: boolean;
  flow: BookingFlow<Quote, Booking>;
  onAction: (type: PanelAction) => void;
}) {
  const t = getCatalogueTranslation(locale);
  const visit =
    flow.phase === "review"
      ? flow.quote
      : flow.phase === "requested" || flow.phase === "confirmed"
        ? flow.booking
        : null;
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
          ? t("testVisitConfirmed")
          : t("bookingHeading");

  const notice = {
    idle: t("testOnly"),
    "loading-quote": t("loadingQuote"),
    "quote-unavailable": t("quoteUnavailable"),
    review: t("testOnly"),
    sending: t("sendingRequest"),
    "send-uncertain": t("unknownSend"),
    "send-rejected": t("requestRejected"),
    reopening: t("reopeningRequest"),
    "read-unavailable": t("readUnavailable"),
    requested: t("notConfirmed"),
    confirmed: t("testConfirmationOnly"),
  }[flow.phase];

  const action: [PanelAction, string] | undefined =
    waiting || flow.phase === "confirmed"
      ? undefined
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
    ? formatStagingPrice(presentationLocale[locale], visit.pricePaise)
    : null;

  const detail = (label: string, value: string, selectable = false) => (
    <View style={styles.detail}>
      <Text style={styles.detailLabel} accessibilityLanguage={locale}>
        {label}
      </Text>
      <Text
        style={styles.detailValue}
        accessibilityLanguage={locale}
        selectable={selectable}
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
      {((visit && price !== null) || bookingId) && (
        <View style={styles.details}>
          {visit && price !== null && (
            <>
              <Text style={styles.timeNote} accessibilityLanguage={locale}>
                {t("indiaTimeNote")}
              </Text>
              {detail(
                t("visitTime"),
                formatVisitTime(locale, visit.startAt, true) +
                  " – " +
                  formatVisitTime(locale, visit.endAt, false),
              )}
              {detail(t("totalPrice"), price)}
              {flow.phase === "review" &&
                detail(
                  t("validUntil"),
                  formatVisitTime(locale, flow.quote.expiresAt, true),
                )}
            </>
          )}
          {bookingId && detail(t("bookingId"), bookingId, true)}
          {flow.phase === "requested" &&
            detail(
              t("confirmBy"),
              formatVisitTime(locale, flow.booking.confirmationDeadline, true),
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
