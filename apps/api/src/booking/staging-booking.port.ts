export const executionStatuses = [
  "ASSIGNED",
  "EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
  "AWAITING_CONFIRMATION",
  "COMPLETED",
] as const;
export type ExecutionStatus = (typeof executionStatuses)[number];

export type QuoteInput = { serviceId: string; slotId: string };
export type BookingInput = { quoteId: string; quoteVersion: number };

type Visit = {
  id: string;
  version: number;
  serviceId: string;
  startAt: string;
  endAt: string;
  pricePaise: string;
  currency: "INR";
};

export type QuoteView = Visit & { expiresAt: string };
export type RequestedBookingView = Visit & {
  status: "REQUESTED";
  confirmationDeadline: string;
};

export type CurrentBookingView =
  | RequestedBookingView
  | (Omit<RequestedBookingView, "status"> & { status: ExecutionStatus });

export const bookingErrors = {
  INVALID_REQUEST: [400, "Invalid booking request"],
  UNAUTHENTICATED: [401, "Authentication required"],
  FORBIDDEN: [403, "Access denied"],
  NOT_FOUND: [404, "Booking resource not found"],
  QUOTE_STALE: [409, "The quote is no longer current"],
  SLOT_UNAVAILABLE: [409, "The slot is unavailable"],
  ADMISSION_FULL: [409, "No capacity remains for this slot"],
  IDEMPOTENCY_CONFLICT: [409, "The request key has already been used"],
  SERVICE_UNAVAILABLE: [503, "Service is unavailable"],
} as const;

export class BookingFailure extends Error {
  constructor(readonly code: keyof typeof bookingErrors) {
    super(bookingErrors[code][1]);
  }
}

/** Only for the isolated synthetic composition; never a default provider. */
export abstract class StagingBookingPort {
  abstract quote(customerId: string, input: QuoteInput): Promise<QuoteView>;
  abstract request(
    customerId: string,
    key: string,
    input: BookingInput,
  ): Promise<RequestedBookingView>;
  abstract read(
    customerId: string,
    bookingId: string,
  ): Promise<CurrentBookingView>;
}
