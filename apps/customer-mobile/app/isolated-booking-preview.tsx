import { useRef, useState } from "react";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";
import { StagingBookingRejected } from "./staging-booking-client";
import type {
  StagingBookingClient,
  StagingBooking,
  StagingQuote,
  StagingQuoteInput,
} from "./staging-booking-client";
import { initialBookingFlow, reduceBookingFlow } from "./staging-booking-flow";
import type { BookingEvent, BookingFlow } from "./staging-booking-flow";
import { StagingBookingPanel } from "./staging-booking-panel";

export interface IsolatedBookingConnection {
  /** Stable for one customer scope; a different scope remounts the flow. */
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
}: {
  connection: IsolatedBookingConnection;
  locale: CatalogueLocale;
  visible: boolean;
}) {
  const [flow, setFlow] = useState<Flow>(initialBookingFlow);
  const current = useRef<Flow>(initialBookingFlow);

  function transition(event: Event) {
    const next = reduceBookingFlow(current.current, event);
    current.current = next;
    setFlow(next);
    return next;
  }

  async function perform(
    action: "load-quote" | "send" | "retry-send" | "reopen",
  ) {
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
          ? { type: "send", key: connection.newRequestKey() }
          : { type: "retry-send" },
      );
      if (pending === previous || pending.phase !== "sending") return;
      const { quote, key } = pending.attempt;
      try {
        const booking = await connection.client.send(
          { quoteId: quote.id, quoteVersion: quote.version },
          key,
        );
        transition({
          type: "requested",
          operation: pending.operation,
          booking,
        });
      } catch (error) {
        transition({
          type:
            error instanceof StagingBookingRejected
              ? "send-rejected"
              : "send-uncertain",
          operation: pending.operation,
        });
      }
    } else {
      const selectedId =
        previous.phase === "requested"
          ? previous.booking.id
          : previous.phase === "read-unavailable"
            ? previous.bookingId
            : previous.phase === "idle"
              ? connection.reopenBookingId
              : undefined;
      if (!selectedId) return;
      const bookingId = selectedId.toLowerCase();
      const pending = transition({ type: "reopen", bookingId });
      if (pending === previous || pending.phase !== "reopening") return;
      try {
        const booking = await connection.client.read(bookingId);
        if (booking.id.toLowerCase() !== bookingId)
          throw new Error("Unexpected booking response");
        transition({
          type: "requested",
          operation: pending.operation,
          booking,
        });
      } catch {
        transition({ type: "read-unavailable", operation: pending.operation });
      }
    }
  }

  return (
    visible && (
      <StagingBookingPanel
        locale={locale}
        flow={flow}
        hasReceipt={!!connection.reopenBookingId}
        onAction={(action) => {
          void perform(action);
        }}
      />
    )
  );
}
