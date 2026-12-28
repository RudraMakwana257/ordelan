import { partnerAction } from "@ordelan/ui-mobile/execution-preview";
import type { PartnerAction } from "@ordelan/ui-mobile/execution-preview";
import { PartnerJobReadUnavailable } from "./offer-client.ts";
import type { ExecutionJob, PartnerExecutionClient } from "./offer-client.ts";

export type ExecutionState =
  | { kind: "loading" | "unavailable"; lastVerified?: ExecutionJob }
  | { kind: "empty" }
  | { kind: "ready"; job: ExecutionJob };

type Gesture = Readonly<{ job: ExecutionJob; action: PartnerAction }>;

/** Read-only snapshots and exact displayed gestures, scoped to one mounted session. */
export function createExecutionFlow(
  client: PartnerExecutionClient,
  expectedBookingId: string | undefined,
  update: (state: ExecutionState) => void,
) {
  let active = true;
  let busy = false;
  let current: ExecutionState = { kind: "loading" };
  // Retain the verified version boundary even when a read clears the display.
  let versionFloor: Pick<ExecutionJob, "bookingId" | "version"> | undefined;

  function apply(next: ExecutionState) {
    if (active) {
      current = next;
      update(next);
    }
  }

  return {
    dispose() {
      active = false;
    },
    async refresh(gesture?: Gesture) {
      if (!active || busy) return;
      const selected = current;
      if (
        gesture &&
        (selected.kind !== "ready" ||
          selected.job !== gesture.job ||
          partnerAction(gesture.job.status) !== gesture.action)
      )
        return;

      const lastVerified =
        selected.kind === "ready"
          ? selected.job
          : selected.kind === "loading" || selected.kind === "unavailable"
            ? selected.lastVerified
            : undefined;
      const snapshot = lastVerified ? { lastVerified } : {};
      busy = true;
      apply({ kind: "loading", ...snapshot });
      try {
        if (gesture) {
          // No automatic replay. An ambiguous write may have committed.
          try {
            await client.advanceJob(gesture.job);
            // A resolved command has a validated next-version receipt. Keep
            // showing only read data, but do not offer the superseded action.
            versionFloor = {
              bookingId: gesture.job.bookingId,
              version: gesture.job.version + 1,
            };
          } catch {
            /* Reconcile by signed read below. */
          }
        }
        const job = await client.listJobs();
        if (expectedBookingId && job?.bookingId !== expectedBookingId)
          throw new Error("Unexpected test job");
        if (
          job &&
          versionFloor?.bookingId === job.bookingId &&
          job.version < versionFloor.version
        ) {
          apply({ kind: "unavailable", ...snapshot });
          return;
        }
        if (job)
          versionFloor = { bookingId: job.bookingId, version: job.version };
        apply(job ? { kind: "ready", job } : { kind: "empty" });
      } catch (error) {
        apply({
          kind: "unavailable",
          ...(error instanceof PartnerJobReadUnavailable ? snapshot : {}),
        });
      } finally {
        busy = false;
      }
    },
  };
}
