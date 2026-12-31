import {
  color,
  motion,
  secondaryControl,
  type,
} from "@ordelan/ui-mobile/design-tokens";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getCatalogueTranslation } from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import {
  StagingBookingReadUnavailable,
  StagingBookingRejected,
} from "./staging-booking-client";
import type {
  StagingBookingClient,
  StagingBooking,
  StagingQuote,
  StagingQuoteInput,
} from "./staging-booking-client";
import { initialBookingFlow, reduceBookingFlow } from "./staging-booking-flow";
import type { BookingEvent, BookingFlow } from "./staging-booking-flow";
import { StagingBookingPanel } from "./staging-booking-panel";
import {
  BookingPreparationStorageBlocked,
  BookingRecoveryOccupied,
  BookingRejectionStorageBlocked,
  createBookingRecovery,
  preferredReopenId,
  sendRecoverableBooking,
} from "./staging-booking-recovery";

export interface IsolatedBookingConnection {
  /** Stable non-secret identifier for the trusted issuer/API/customer tuple. */
  scope: string;
  client: StagingBookingClient;
  fixture: StagingQuoteInput;
  newRequestKey: () => string;
  reopenBookingId?: string;
}

type Flow = BookingFlow<StagingQuote, StagingBooking>;
type Event = BookingEvent<StagingQuote, StagingBooking>;

export function IsolatedBookingPreview({
  connection,
  locale,
  visible,
  onResumeAvailable,
}: {
  connection: IsolatedBookingConnection;
  locale: CatalogueLocale;
  visible: boolean;
  onResumeAvailable: (scope: string, available: boolean) => void;
}) {
  const [flow, setFlow] = useState<Flow>(initialBookingFlow);
  const current = useRef<Flow>(initialBookingFlow);
  const recovery = useRef(
    createBookingRecovery(AsyncStorage, connection.scope),
  );
  const [restore, setRestore] = useState<
    "loading" | "ready" | "blocked" | "unresolved"
  >("loading");
  const [reload, setReload] = useState(0);
  const [receiptId, setReceiptId] = useState<string | undefined>(undefined);
  const t = getCatalogueTranslation(locale);
  const idleReopenId = preferredReopenId(connection.reopenBookingId, receiptId);

  useEffect(() => {
    let active = true;
    const scoped = recovery.current;
    void scoped
      .exclusive(async () => {
        await scoped.finishRejection();
        return scoped.load();
      })
      .then((saved) => {
        if (!active) return;
        if (saved?.kind === "locked") {
          setRestore("unresolved");
          return;
        }
        if (saved?.kind === "retryable") {
          const next = reduceBookingFlow(current.current, {
            type: "restore-attempt",
            attempt: saved.attempt,
          });
          current.current = next;
          setFlow(next);
        } else {
          setReceiptId(saved?.kind === "receipt" ? saved.bookingId : undefined);
        }
        setRestore("ready");
      })
      .catch(() => {
        if (active) setRestore("blocked");
      });
    return () => {
      active = false;
    };
  }, [reload]);

  const canResume =
    restore === "unresolved" ||
    (restore === "ready" &&
      (receiptId !== undefined ||
        flow.phase === "send-uncertain" ||
        flow.phase === "requested" ||
        flow.phase === "confirmed" ||
        flow.phase === "reopening" ||
        flow.phase === "read-unavailable"));
  useEffect(() => {
    onResumeAvailable(connection.scope, canResume);
  }, [connection.scope, canResume, onResumeAvailable]);

  function transition(event: Event) {
    const next = reduceBookingFlow(current.current, event);
    current.current = next;
    setFlow(next);
    return next;
  }

  async function perform(
    action:
      | "load-quote"
      | "send"
      | "retry-send"
      | "reopen"
      | "confirm-completion",
  ) {
    if (restore !== "ready") return;
    const previous = current.current;
    if (action === "load-quote") {
      const pending = transition({ type: "load-quote" });
      if (pending === previous || pending.phase !== "loading-quote") return;
      try {
        const quote = await connection.client.quote(connection.fixture);
        transition({
          type: "quote-loaded",
          operation: pending.operation,
          quote,
        });
      } catch {
        transition({ type: "quote-unavailable", operation: pending.operation });
      }
    } else if (action === "send" || action === "retry-send") {
      if (action === "send" && previous.phase !== "review") return;
      const pending = transition(
        action === "send"
          ? { type: "send", key: connection.newRequestKey(), displayed: flow }
          : { type: "retry-send", displayed: flow },
      );
      if (pending === previous || pending.phase !== "sending") return;
      try {
        const booking = await sendRecoverableBooking(
          recovery.current,
          pending.attempt,
          action === "send" ? "fresh" : "retry",
          ({ quote, key }) =>
            connection.client.send(
              { quoteId: quote.id, quoteVersion: quote.version },
              key,
            ),
          (error) => error instanceof StagingBookingRejected,
        );
        transition({
          type: "send-receipt",
          operation: pending.operation,
          booking,
        });
      } catch (error) {
        if (
          error instanceof BookingPreparationStorageBlocked ||
          error instanceof BookingRejectionStorageBlocked
        ) {
          current.current = initialBookingFlow;
          setFlow(initialBookingFlow);
          setRestore("blocked");
          return;
        }
        if (error instanceof BookingRecoveryOccupied) {
          current.current = initialBookingFlow;
          setFlow(initialBookingFlow);
          setRestore("loading");
          setReload((n) => n + 1);
          return;
        }
        transition({
          type:
            error instanceof StagingBookingRejected
              ? error.reason === "QUOTE_STALE"
                ? "quote-stale"
                : "send-rejected"
              : "send-uncertain",
          operation: pending.operation,
        });
      }
    } else {
      const selectedId =
        previous.phase === "requested" || previous.phase === "confirmed"
          ? previous.booking.id
          : previous.phase === "read-unavailable"
            ? previous.bookingId
            : previous.phase === "idle"
              ? idleReopenId
              : undefined;
      if (!selectedId) return;
      if (
        action === "confirm-completion" &&
        (flow.phase !== "confirmed" || !connection.client.confirmCompletion)
      )
        return;
      const bookingId = selectedId.toLowerCase();
      const pending = transition(
        action === "confirm-completion" && flow.phase === "confirmed"
          ? {
              type: "confirm-completion",
              bookingId: flow.booking.id,
              operation: flow.operation,
            }
          : { type: "reopen", bookingId },
      );
      if (pending === previous || pending.phase !== "reopening") return;
      try {
        if (action === "confirm-completion" && previous.phase === "confirmed") {
          // The mutation may commit before a response is received. Only a
          // fresh owner read shows completion, and a retry uses the same key.
          try {
            await connection.client.confirmCompletion?.(previous.booking);
          } catch {
            /* Reconcile below; no automatic replay. */
          }
        }
        const booking = await connection.client.read(bookingId);
        if (booking.id.toLowerCase() !== bookingId)
          throw new Error("Unexpected booking response");
        transition({
          type: "status-read",
          operation: pending.operation,
          booking,
        });
      } catch (error) {
        transition({
          type: "read-unavailable",
          operation: pending.operation,
          retainLastBooking: error instanceof StagingBookingReadUnavailable,
        });
      }
    }
  }

  if (!visible) return null;
  if (restore === "loading")
    return (
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: color.ink, fontSize: type.body }}
      >
        {t("reopeningRequest")}
      </Text>
    );
  if (restore === "unresolved")
    return (
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: color.ink, fontSize: type.body }}
      >
        {t("requestNeedsCheck")}
      </Text>
    );
  if (restore === "blocked")
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setRestore("loading");
          setReload(reload + 1);
        }}
        style={({ pressed }) => [
          secondaryControl,
          pressed && { opacity: motion.pressedOpacity },
        ]}
      >
        <Text
          style={{
            color: color.accent,
            fontSize: type.body,
            fontWeight: "700",
          }}
        >
          {t("readUnavailable")}
        </Text>
      </Pressable>
    );

  return (
    visible && (
      <StagingBookingPanel
        locale={locale}
        flow={flow}
        hasReceipt={!!idleReopenId}
        executionEnabled={!!connection.client.confirmCompletion}
        onAction={(action) => {
          void perform(action);
        }}
      />
    )
  );
}
