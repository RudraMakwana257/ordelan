type TransactionClient = {
  query(
    statement: string,
    values?: unknown[],
  ): Promise<{ command: string; rowCount: number | null }>;
};

function isDuplicateReceipt(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "23505" &&
    "schema" in error &&
    error.schema === "ordelan" &&
    "table" in error &&
    error.table === "consumed_events" &&
    "constraint" in error &&
    error.constraint === "consumed_events_pkey"
  );
}

/**
 * Use an idle, dedicated PostgreSQL client. The callback may write only through
 * this transaction. The caller must discard the client if rollback fails.
 */
export async function consumeOutboxEvent(
  client: TransactionClient,
  receipt: { readonly consumer: string; readonly eventId: string },
  applyLocalEffect: (transaction: TransactionClient) => Promise<void>,
): Promise<boolean> {
  let duplicateReceipt = false;
  try {
    // A failed acknowledgement can leave BEGIN active on the connection.
    const begin = await client.query("BEGIN");
    if (begin.command !== "BEGIN") {
      throw new Error("Outbox consumer transaction did not begin");
    }
    // A plain INSERT preserves the worker's insert-only table grant.
    const result = await client
      .query(
        `INSERT INTO ordelan.consumed_events (consumer, event_id)
         VALUES ($1, $2)`,
        [receipt.consumer, receipt.eventId],
      )
      .catch((error: unknown) => {
        duplicateReceipt = isDuplicateReceipt(error);
        throw error;
      });
    if (result.command !== "INSERT" || result.rowCount !== 1) {
      throw new Error("Unexpected outbox receipt insert result");
    }
    await applyLocalEffect(client);

    const commit = await client.query("COMMIT");
    if (commit.command !== "COMMIT") {
      throw new Error("Outbox consumer transaction did not commit");
    }
    return true;
  } catch (error) {
    try {
      const rollback = await client.query("ROLLBACK");
      if (rollback.command !== "ROLLBACK") {
        throw new Error("Outbox consumer transaction did not roll back", {
          cause: error,
        });
      }
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Outbox consumer transaction and rollback failed",
        { cause: rollbackError },
      );
    }
    if (duplicateReceipt) return false;
    throw error;
  }
}
