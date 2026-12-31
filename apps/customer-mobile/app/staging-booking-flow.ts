import type { ExecutionStatus } from "@ordelan/ui-mobile/execution-preview";

/**
 * Customer presentation state for the approved isolated booking slice.
 * It deliberately does not own auth, HTTP payload types, or storage.
 */
type QuotePointer = { readonly id: string; readonly version: number };
type BookingPointer = {
  readonly id: string;
  readonly status: "REQUESTED" | ExecutionStatus;
};
type Attempt = { readonly quote: QuotePointer; readonly key: string };

export type BookingFlow<
  Quote extends QuotePointer,
  Booking extends BookingPointer,
> =
  | { readonly phase: "idle"; readonly operation: number }
  | { readonly phase: "loading-quote"; readonly operation: number }
  | { readonly phase: "quote-unavailable"; readonly operation: number }
  | { readonly phase: "quote-stale"; readonly operation: number }
  | {
      readonly phase: "review";
      readonly operation: number;
      readonly quote: Quote;
    }
  | {
      readonly phase: "sending" | "send-uncertain";
      readonly operation: number;
      readonly attempt: Attempt;
    }
  | { readonly phase: "send-rejected"; readonly operation: number }
  | {
      readonly phase: "reopening" | "read-unavailable";
      readonly operation: number;
      readonly bookingId: string;
      readonly lastVerified: Booking | undefined;
    }
  | {
      readonly phase: "requested" | "confirmed";
      readonly operation: number;
      readonly booking: Booking;
    };

export type BookingEvent<
  Quote extends QuotePointer,
  Booking extends BookingPointer,
> =
  | { readonly type: "load-quote" }
  | { readonly type: "restore-attempt"; readonly attempt: Attempt }
  | {
      readonly type: "quote-loaded";
      readonly operation: number;
      readonly quote: Quote;
    }
  | { readonly type: "quote-unavailable"; readonly operation: number }
  | {
      readonly type: "send";
      readonly key: string;
      readonly displayed: BookingFlow<Quote, Booking>;
    }
  | {
      readonly type: "send-uncertain" | "send-rejected" | "quote-stale";
      readonly operation: number;
    }
  | {
      readonly type: "retry-send";
      readonly displayed: BookingFlow<Quote, Booking>;
    }
  | { readonly type: "reopen"; readonly bookingId: string }
  | {
      readonly type: "confirm-completion";
      readonly operation: number;
      readonly bookingId: string;
    }
  | {
      readonly type: "send-receipt" | "status-read";
      readonly operation: number;
      readonly booking: Booking;
    }
  | {
      readonly type: "read-unavailable";
      readonly operation: number;
      readonly retainLastBooking?: boolean;
    }
  | { readonly type: "reset" };

export const initialBookingFlow = { phase: "idle", operation: 0 } as const;

export function reduceBookingFlow<
  Quote extends QuotePointer,
  Booking extends BookingPointer & { readonly version: number },
>(
  state: BookingFlow<Quote, Booking>,
  event: BookingEvent<Quote, Booking>,
): BookingFlow<Quote, Booking> {
  // Ignore responses and completion gestures from superseded operations.
  if ("operation" in event && event.operation !== state.operation) return state;
  // Compare the displayed state itself because a restored flow can reuse operation numbers.
  if ("displayed" in event && event.displayed !== state) return state;
  const next = state.operation + 1;
  switch (event.type) {
    case "restore-attempt":
      return state.phase === "idle"
        ? { phase: "send-uncertain", operation: next, attempt: event.attempt }
        : state;
    case "load-quote":
      return state.phase === "idle" ||
        state.phase === "quote-unavailable" ||
        state.phase === "quote-stale" ||
        state.phase === "send-rejected"
        ? { phase: "loading-quote", operation: next }
        : state;
    case "quote-loaded":
      return state.phase === "loading-quote"
        ? { phase: "review", operation: state.operation, quote: event.quote }
        : state;
    case "quote-unavailable":
      return state.phase === "loading-quote"
        ? { phase: "quote-unavailable", operation: state.operation }
        : state;
    case "send":
      if (state.phase !== "review" || event.key.length === 0) return state;
      return {
        phase: "sending",
        operation: next,
        attempt: {
          quote: { id: state.quote.id, version: state.quote.version },
          key: event.key,
        },
      };
    case "send-uncertain":
      return state.phase === "sending"
        ? { ...state, phase: "send-uncertain" }
        : state;
    case "retry-send":
      return state.phase === "send-uncertain"
        ? { ...state, phase: "sending", operation: next }
        : state;
    case "send-rejected":
    case "quote-stale":
      return state.phase === "sending"
        ? { phase: event.type, operation: state.operation }
        : state;
    case "reopen":
    case "confirm-completion": {
      if (
        event.type === "confirm-completion" &&
        (state.phase !== "confirmed" ||
          state.booking.status !== "AWAITING_CONFIRMATION")
      )
        return state;
      const bookingId = event.bookingId.toLowerCase();
      const eligible =
        state.phase === "idle" ||
        ((state.phase === "requested" || state.phase === "confirmed") &&
          state.booking.id.toLowerCase() === bookingId) ||
        (state.phase === "read-unavailable" && state.bookingId === bookingId);
      if (!eligible || bookingId.length === 0) return state;
      const lastVerified =
        state.phase === "requested" || state.phase === "confirmed"
          ? state.booking
          : state.phase === "read-unavailable"
            ? state.lastVerified
            : undefined;
      return { phase: "reopening", operation: next, bookingId, lastVerified };
    }
    case "send-receipt":
    case "status-read": {
      const expected =
        event.type === "send-receipt"
          ? state.phase === "sending" && event.booking.status === "REQUESTED"
          : state.phase === "reopening" &&
            state.bookingId === event.booking.id.toLowerCase();
      if (!expected) return state;
      if (
        state.phase === "reopening" &&
        state.lastVerified &&
        event.booking.version < state.lastVerified.version
      ) {
        // Keep the verified snapshot visible with a retryable status read.
        return { ...state, phase: "read-unavailable" };
      }
      return {
        phase: event.booking.status === "REQUESTED" ? "requested" : "confirmed",
        operation: state.operation,
        booking: event.booking,
      };
    }
    case "read-unavailable":
      return state.phase === "reopening"
        ? {
            ...state,
            phase: "read-unavailable",
            lastVerified: event.retainLastBooking
              ? state.lastVerified
              : undefined,
          }
        : state;
    case "reset":
      // An uncertain send may have committed. Keep the same retry intent until
      // the server decides it; pressing Back must not create a second request.
      return state.phase === "sending" || state.phase === "send-uncertain"
        ? state
        : { phase: "idle", operation: next };
  }
}
