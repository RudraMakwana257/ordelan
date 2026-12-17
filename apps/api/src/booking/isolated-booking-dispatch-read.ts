import { StagingBookingPort } from "./staging-booking.port.js";
import type {
  BookingInput,
  CurrentBookingView,
  QuoteInput,
  RequestedBookingView,
  QuoteView,
} from "./staging-booking.port.js";
import type { PostgresStagingBooking } from "./postgres-staging-booking.js";
import type { PostgresIsolatedDispatch } from "./postgres-isolated-dispatch.js";

/** Only composed with the test dispatch store. New status never leaks into POST replay. */
export class IsolatedBookingDispatchRead extends StagingBookingPort {
  constructor(
    private readonly booking: PostgresStagingBooking,
    private readonly dispatch: PostgresIsolatedDispatch,
    private readonly slotId: string,
  ) {
    super();
  }

  quote(customerId: string, input: QuoteInput): Promise<QuoteView> {
    return this.booking.quote(customerId, input);
  }

  request(
    customerId: string,
    key: string,
    input: BookingInput,
  ): Promise<RequestedBookingView> {
    return this.booking.request(customerId, key, input);
  }

  async read(
    customerId: string,
    bookingId: string,
  ): Promise<CurrentBookingView> {
    // The base snapshot is immutable; first enforce ownership, then observe
    // whether the sole assignment's reservation has committed.
    const original = await this.booking.read(customerId, bookingId);
    if (
      !(await this.dispatch.hasCommittedReservation(
        customerId,
        original.id,
        this.slotId,
      ))
    )
      return original;
    return { ...original, status: "ASSIGNED", version: original.version + 1 };
  }
}
