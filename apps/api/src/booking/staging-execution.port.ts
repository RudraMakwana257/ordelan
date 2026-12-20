import { bookingErrors } from "./staging-booking.port.js";

export type { ExecutionStatus } from "./staging-booking.port.js";
import type { ExecutionStatus } from "./staging-booking.port.js";
export type ExecutionCommand =
  | "en-route"
  | "arrive"
  | "start"
  | "submit-completion"
  | "confirm-completion";
export type ExecutionInput = {
  bookingId: string;
  bookingVersion: number;
  key: string;
};
export type ExecutionReceipt = {
  bookingId: string;
  version: number;
  status: ExecutionStatus;
};
export type ExecutionJob = ExecutionReceipt & {
  serviceId: string;
  startAt: string;
  endAt: string;
};
export const executionErrors = {
  ...bookingErrors,
  EXECUTION_CONFLICT: [409, "The booking is not ready for this action"],
} as const;
export class ExecutionFailure extends Error {
  constructor(readonly code: keyof typeof executionErrors) {
    super(executionErrors[code][1]);
  }
}

/** Opt-in only; the signed fixture is the sole source of the actor scope. */
export abstract class StagingExecutionPort {
  abstract list(partnerId: string): Promise<{ jobs: [] | [ExecutionJob] }>;
  abstract advance(
    actorId: string,
    command: ExecutionCommand,
    input: ExecutionInput,
  ): Promise<ExecutionReceipt>;
}
