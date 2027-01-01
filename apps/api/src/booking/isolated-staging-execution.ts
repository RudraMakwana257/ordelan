import { createHash } from "node:crypto";
import {
  ExecutionFailure,
  StagingExecutionPort,
} from "./staging-execution.port.js";
import type {
  ExecutionCommand,
  ExecutionInput,
  ExecutionJob,
  ExecutionReceipt,
  ExecutionStatus,
} from "./staging-execution.port.js";

type Scope = Readonly<{
  customerId: string;
  partnerId: string;
  slotId: string;
}>;
export type ExecutionClaim = Readonly<{
  actorId: string;
  operation: ExecutionCommand;
  key: string;
  hash: string;
}>;
export interface ExecutionTransaction {
  claim(command: ExecutionClaim): Promise<ExecutionReceipt | null>;
  lockJob(bookingId: string, scope: Scope): Promise<ExecutionJob | null>;
  append(
    command: ExecutionClaim,
    current: ExecutionJob,
    next: ExecutionStatus,
  ): Promise<ExecutionReceipt>;
}
export interface ExecutionStore {
  transaction<T>(work: (tx: ExecutionTransaction) => Promise<T>): Promise<T>;
  list(scope: Scope): Promise<[] | [ExecutionJob]>;
  read(bookingId: string, scope: Scope): Promise<ExecutionJob | null>;
}
const transitions: Record<
  ExecutionCommand,
  readonly [ExecutionStatus, ExecutionStatus]
> = {
  "en-route": ["ASSIGNED", "EN_ROUTE"],
  arrive: ["EN_ROUTE", "ARRIVED"],
  start: ["ARRIVED", "IN_PROGRESS"],
  "submit-completion": ["IN_PROGRESS", "AWAITING_CONFIRMATION"],
  "confirm-completion": ["AWAITING_CONFIRMATION", "COMPLETED"],
};

/** One fixture booking; no extra work, payment, cancellation or real visit policy. */
export class IsolatedStagingExecution extends StagingExecutionPort {
  constructor(
    private readonly store: ExecutionStore,
    private readonly scope: Scope,
  ) {
    super();
  }

  async list(partnerId: string) {
    if (partnerId !== this.scope.partnerId)
      throw new ExecutionFailure("FORBIDDEN");
    return { jobs: await this.store.list(this.scope) };
  }

  async readCustomer(customerId: string, bookingId: string) {
    // The booking read already authorized the owner. Other customers have no
    // execution overlay in this fixture and must not query its job store.
    if (customerId !== this.scope.customerId) return null;
    return this.store.read(bookingId, this.scope);
  }

  async advance(
    actorId: string,
    operation: ExecutionCommand,
    input: ExecutionInput,
  ) {
    const requiredActor =
      operation === "confirm-completion"
        ? this.scope.customerId
        : this.scope.partnerId;
    if (actorId !== requiredActor) throw new ExecutionFailure("NOT_FOUND");
    const [previousStatus, nextStatus] = transitions[operation];
    return this.store.transaction(async (tx) => {
      const command: ExecutionClaim = {
        actorId,
        operation,
        key: input.key,
        hash: createHash("sha256")
          .update(JSON.stringify([input.bookingId, input.bookingVersion]))
          .digest("hex"),
      };
      const previous = await tx.claim(command);
      const current = await tx.lockJob(input.bookingId, this.scope);
      // Reauthorize the object even on replay. A historical receipt is never
      // returned to a different actor, booking or fixture.
      if (!current) throw new ExecutionFailure("NOT_FOUND");
      if (current.bookingId !== input.bookingId)
        throw new ExecutionFailure("SERVICE_UNAVAILABLE");
      if (
        !previous &&
        (current.status !== previousStatus ||
          current.version !== input.bookingVersion)
      ) {
        throw new ExecutionFailure("EXECUTION_CONFLICT");
      }

      // Receipts describe the requested transition, even on a later replay.
      const result =
        previous ?? (await tx.append(command, current, nextStatus));
      if (
        result.bookingId !== current.bookingId ||
        result.version !== input.bookingVersion + 1 ||
        result.status !== nextStatus ||
        (previous &&
          (result.version > current.version ||
            (result.version === current.version &&
              result.status !== current.status)))
      ) {
        throw new ExecutionFailure("SERVICE_UNAVAILABLE");
      }
      return result;
    });
  }
}
