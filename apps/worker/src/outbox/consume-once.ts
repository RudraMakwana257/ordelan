type TransactionClient = {
  query(
    statement: string,
    values?: unknown[],
  ): Promise<{ command: string; rowCount: number | null }>;
};

/**
 * Use an idle, dedicated PostgreSQL client. The callback may write only through
 * this transaction. The caller must discard the client if rollback fails.
 */
export async function consumeOutboxEvent(
  client: TransactionClient,
  receipt: { readonly consumer: string; readonly eventId: string },
  applyLocalEffect: (transaction: TransactionClient) => Promise<void>,
): Promise<boolean> {
  await client.query("BEGIN");
  try {
    const result = await client.query(
      `INSERT INTO ordelan.consumed_events (consumer, event_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [receipt.consumer, receipt.eventId],
    );
    if (result.rowCount !== 0 && result.rowCount !== 1) {
      throw new Error("Unexpected outbox receipt insert result");
    }
    const applied = result.rowCount === 1;
    if (applied) await applyLocalEffect(client);

    const commit = await client.query("COMMIT");
    if (commit.command !== "COMMIT") {
      throw new Error("Outbox consumer transaction did not commit");
    }
    return applied;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Outbox consumer transaction and rollback failed",
        { cause: rollbackError },
      );
    }
    throw error;
  }
}
