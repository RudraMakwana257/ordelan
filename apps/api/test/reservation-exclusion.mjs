import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

async function waitForBlockedClaim(observer, winner, contender) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await observer.query(
      "SELECT $2::integer = ANY(pg_blocking_pids($1)) AS blocked",
      [contender.processID, winner.processID],
    );
    if (rows[0].blocked) return;
    await delay(20);
  }
  assert.fail("The competing reservation never waited on the first writer");
}

// Database primitive only: no booking workflow, product policy, or migration.
export async function assertReservationExclusion({ setup, first, second }) {
  const schema = `fixture_schedule_${randomUUID().replaceAll("-", "")}`;
  const reservations = `${schema}.reservations`;
  const partner = randomUUID();
  const adjacentPartner = randomUUID();
  const firstJob = randomUUID();
  const racedJob = randomUUID();
  const nextJob = randomUUID();

  for (const client of [setup, first, second]) {
    const { rows } = await client.query(
      "SELECT current_database() AS database, current_user AS role, host(inet_server_addr()) AS host",
    );
    assert.deepEqual(rows, [
      {
        database: "ordelan_local",
        role: "ordelan_migrator",
        host: "127.0.0.1",
      },
    ]);
  }

  const start = "2026-01-01T10:00:00Z";
  const boundary = "2026-01-01T11:00:00Z";
  const end = "2026-01-01T12:00:00Z";
  const create = (client, id, assignee, from, until) =>
    client.query(
      `INSERT INTO ${reservations} VALUES ($1, $2, tstzrange($3, $4, '[)'))`,
      [id, assignee, from, until],
    );
  const overlap = { code: "23P01", constraint: "fixture_no_partner_overlap" };

  await setup.query(`CREATE SCHEMA ${schema}`);
  try {
    await setup.query(`
      CREATE TABLE ${reservations} (
        id uuid PRIMARY KEY,
        partner uuid NOT NULL,
        occupied tstzrange NOT NULL,
        CHECK (NOT isempty(occupied) AND NOT lower_inf(occupied) AND NOT upper_inf(occupied)),
        CONSTRAINT fixture_no_partner_overlap EXCLUDE USING gist (partner WITH =, occupied WITH &&)
      )
    `);
    await first.query("BEGIN");
    let competingClaim;
    let committed = false;
    try {
      await create(first, firstJob, partner, start, boundary);
      // Attach the rejection assertion immediately while the first claim is open.
      competingClaim = assert.rejects(
        create(second, racedJob, partner, start, boundary),
        overlap,
      );
      void competingClaim.catch(() => {});
      await waitForBlockedClaim(setup, first, second);
      await first.query("COMMIT");
      committed = true;
      await competingClaim;
    } finally {
      try {
        if (!committed) await first.query("ROLLBACK");
      } finally {
        if (competingClaim) await Promise.allSettled([competingClaim]);
      }
    }

    await create(second, nextJob, partner, boundary, end);
    await create(second, randomUUID(), adjacentPartner, start, boundary);

    await assert.rejects(
      second.query(
        `UPDATE ${reservations} SET occupied = tstzrange($1, $2, '[)') WHERE id = $3`,
        [start, end, firstJob],
      ),
      overlap,
    );

    const { rows } = await setup.query(
      `SELECT id, upper(occupied) AS ends_at
       FROM ${reservations} WHERE partner = $1 ORDER BY lower(occupied)`,
      [partner],
    );
    assert.deepEqual(rows, [
      { id: firstJob, ends_at: new Date(boundary) },
      { id: nextJob, ends_at: new Date(end) },
    ]);
  } finally {
    await setup.query(
      `DROP TABLE IF EXISTS ${reservations}; DROP SCHEMA ${schema}`,
    );
  }
}
