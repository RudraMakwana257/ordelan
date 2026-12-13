import type { ClientBase } from "pg";

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonObject
  | readonly JsonValue[];
type JsonObject = { readonly [key: string]: JsonValue };

export type OutboxEvent = {
  readonly eventId: string;
  readonly aggregateId: string;
  readonly sequence: bigint;
  readonly payload: {
    readonly type: string;
    readonly version: number;
    readonly data: JsonObject;
  };
};

/** The caller owns the transaction and supplies the aggregate's sequence. */
export async function appendOutboxEvent(
  transaction: ClientBase,
  event: OutboxEvent,
): Promise<void> {
  await transaction.query(
    `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload)
     VALUES ($1, $2, $3, $4)`,
    [
      event.eventId,
      event.aggregateId,
      event.sequence.toString(),
      JSON.stringify(event.payload),
    ],
  );
}
