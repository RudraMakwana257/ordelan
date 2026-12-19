/**
 * Customer presentation state for the approved isolated booking slice.
 * It deliberately does not own auth, HTTP payload types, or storage.
 */
type QuotePointer = { readonly id: string; readonly version: number };
type ReviewQuote = QuotePointer & { readonly expiresAt: string };
type BookingPointer = {
  readonly id: string;
  readonly status: "REQUESTED" | "ASSIGNED";
};
type Attempt = { readonly quote: QuotePointer; readonly key: string };

export type BookingFlow<
  Quote extends ReviewQuote,
  Booking extends BookingPointer,
> =
  | { readonly phase: "idle"; readonly operation: number }
  | { readonly phase: "loading-quote"; readonly operation: number }
  | { readonly phase: "quote-unavailable"; readonly operation: number }
  | { readonly phase: "quote-expired"; readonly operation: number }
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
    }
  | {
      readonly phase: "requested" | "confirmed";
      readonly operation: number;
      readonly booking: Booking;
    };

export type BookingEvent<
  Quote extends ReviewQuote,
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
  | { readonly type: "send"; readonly key: string; readonly now: number }
  | {
      readonly type: "send-uncertain" | "send-rejected";
      readonly operation: number;
    }
  | { readonly type: "retry-send" }
  | { readonly type: "reopen"; readonly bookingId: string }
  | {
      readonly type: "send-receipt" | "status-read";
      readonly operation: number;
      readonly booking: Booking;
    }
  | { readonly type: "read-unavailable"; readonly operation: number }
  | { readonly type: "reset" };

export const initialBookingFlow = { phase: "idle", operation: 0 } as const;

function quoteHasExpired(expiresAt: string, now: number): boolean {
  const deadline = Date.parse(expiresAt);
  // A validated UTC timestamp can retain digits beyond the preview clock's
  // millisecond precision. Those digits still order it after this tick.
  const fraction = /\.\d{3}(\d+)Z$/.exec(expiresAt)?.[1] ?? "";
  return deadline < now || (deadline === now && !/[1-9]/.test(fraction));
}

export function reduceBookingFlow<
  Quote extends ReviewQuote,
  Booking extends BookingPointer,
>(
  state: BookingFlow<Quote, Booking>,
  event: BookingEvent<Quote, Booking>,
): BookingFlow<Quote, Booking> {
  // Ignore responses from an older lookup or a superseded attempt.
  if ("operation" in event && event.operation !== state.operation) return state;
  const next = state.operation + 1;
  switch (event.type) {
    case "restore-attempt":
      return state.phase === "idle"
        ? { phase: "send-uncertain", operation: next, attempt: event.attempt }
        : state;
    case "load-quote":
      return state.phase === "idle" ||
        state.phase === "quote-unavailable" ||
        state.phase === "quote-expired" ||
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
      if (quoteHasExpired(state.quote.expiresAt, event.now))
        return { phase: "quote-expired", operation: state.operation };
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
      return state.phase === "sending"
        ? { phase: "send-rejected", operation: state.operation }
        : state;
    case "reopen": {
      const bookingId = event.bookingId.toLowerCase();
      const eligible =
        state.phase === "idle" ||
        (state.phase === "requested" &&
          state.booking.id.toLowerCase() === bookingId) ||
        (state.phase === "read-unavailable" && state.bookingId === bookingId);
      return eligible && bookingId.length > 0
        ? { phase: "reopening", operation: next, bookingId }
        : state;
    }
    case "send-receipt":
    case "status-read": {
      const expected =
        event.type === "send-receipt"
          ? state.phase === "sending" && event.booking.status === "REQUESTED"
          : state.phase === "reopening" &&
            state.bookingId === event.booking.id.toLowerCase();
      return expected
        ? {
            phase:
              event.booking.status === "ASSIGNED" ? "confirmed" : "requested",
            operation: state.operation,
            booking: event.booking,
          }
        : state;
    }
    case "read-unavailable":
      return state.phase === "reopening"
        ? { ...state, phase: "read-unavailable" }
        : state;
    case "reset":
      // An uncertain send may have committed. Keep the same retry intent until
      // the server decides it; pressing Back must not create a second request.
      return state.phase === "sending" || state.phase === "send-uncertain"
        ? state
        : { phase: "idle", operation: next };
  }
}
