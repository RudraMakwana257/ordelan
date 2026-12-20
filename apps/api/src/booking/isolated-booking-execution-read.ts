import { StagingBookingPort } from "./staging-booking.port.js";
import type { BookingInput, QuoteInput } from "./staging-booking.port.js";
import type { IsolatedStagingExecution } from "./isolated-staging-execution.js";

/** Only the execution fixture uses this projection; POST receipts stay immutable. */
export class IsolatedBookingExecutionRead extends StagingBookingPort {
  constructor(
    private readonly booking: StagingBookingPort,
    private readonly execution: IsolatedStagingExecution,
  ) {
    super();
  }
  quote(customerId: string, input: QuoteInput) {
    return this.booking.quote(customerId, input);
  }
  request(customerId: string, key: string, input: BookingInput) {
    return this.booking.request(customerId, key, input);
  }
  async read(customerId: string, bookingId: string) {
    const original = await this.booking.read(customerId, bookingId);
    const job = await this.execution.readCustomer(customerId, bookingId);
    return job
      ? { ...original, status: job.status, version: job.version }
      : original;
  }
}
