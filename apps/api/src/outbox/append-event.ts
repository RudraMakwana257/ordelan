import type { ClientBase } from "pg";

const MAX_OUTBOX_SEQUENCE = 9_223_372_036_854_775_807n;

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

/**
 * The caller owns the transaction and supplies the aggregate's sequence.
 * Validation errors occur before SQL. If the business write requires an event,
 * correct and append it successfully before committing, or roll back.
 */
export async function appendOutboxEvent(
  transaction: ClientBase,
  event: OutboxEvent,
): Promise<void> {
  if (
    typeof event.sequence !== "bigint" ||
    event.sequence < 1n ||
    event.sequence > MAX_OUTBOX_SEQUENCE
  ) {
    throw new RangeError(
      "Outbox sequence must fit a positive PostgreSQL bigint",
    );
  }

  if (!Number.isInteger(event.payload.version) || event.payload.version < 1) {
    throw new RangeError("Outbox payload version must be a positive integer");
  }

  // PostgreSQL btrim(value) removes ordinary spaces by default.
  const { type } = event.payload;
  if (typeof type !== "string" || !/[^ ]/.test(type)) {
    throw new TypeError("Outbox payload type must be a nonblank string");
  }

  const payload = JSON.stringify(event.payload, (_key, value: unknown) => {
    // JSON.stringify would otherwise silently replace these numbers with null.
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new TypeError("Outbox payload numbers must be finite");
    }
    return value;
  });

  // Check the stored shape, since serialization can transform a value.
  const envelope: unknown = payload === undefined ? null : JSON.parse(payload);
  const data =
    envelope !== null && typeof envelope === "object" && "data" in envelope
      ? envelope.data
      : undefined;
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("Outbox payload data must serialize to a JSON object");
  }

  await transaction.query(
    `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload)
     VALUES ($1, $2, $3, $4)`,
    [event.eventId, event.aggregateId, event.sequence.toString(), payload],
  );
}
