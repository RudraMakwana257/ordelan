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
  assert.fail("The competing schedule write never waited on the first writer");
}

// Database primitive only: no booking workflow, product policy, or migration.
export async function assertReservationExclusion({ setup, first, second }) {
  const schema = `fixture_schedule_${randomUUID().replaceAll("-", "")}`;
  const reservations = `${schema}.reservations`;
  const approvedExtras = `${schema}.approved_extras`;
  const partner = randomUUID();
  const adjacentPartner = randomUUID();
  const firstJob = randomUUID();
  const racedJob = randomUUID();
  const nextJob = randomUUID();

  for (const client of [setup, first, second]) {
    const { rows } = await client.query(
      "SELECT current_database() AS database, current_user AS role",
    );
    assert.deepEqual(rows, [
      {
        database: "ordelan_local",
        role: "ordelan_migrator",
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
  const extend = (client, id) =>
    client.query(
      `UPDATE ${reservations} SET occupied = tstzrange($1, $2, '[)') WHERE id = $3`,
      [start, end, id],
    );

  await setup.query(`CREATE SCHEMA ${schema}`);
  try {
    await setup.query(`
      CREATE TABLE ${reservations} (
        id uuid PRIMARY KEY,
        partner uuid NOT NULL,
        occupied tstzrange NOT NULL,
        CHECK (NOT isempty(occupied) AND NOT lower_inf(occupied) AND NOT upper_inf(occupied)),
        CONSTRAINT fixture_no_partner_overlap EXCLUDE USING gist (partner WITH =, occupied WITH &&)
      );
      CREATE TABLE ${approvedExtras} (
        reservation_id uuid PRIMARY KEY REFERENCES ${reservations} (id),
        price_delta_paise integer NOT NULL
      );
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

    await assert.rejects(extend(second, firstJob), overlap);

    const { rows } = await setup.query(
      `SELECT id, upper(occupied) AS ends_at
       FROM ${reservations} WHERE partner = $1 ORDER BY lower(occupied)`,
      [partner],
    );
    assert.deepEqual(rows, [
      { id: firstJob, ends_at: new Date(boundary) },
      { id: nextJob, ends_at: new Date(end) },
    ]);

    const rollbackPartner = randomUUID();
    const abandonedJob = randomUUID();
    const waitingJob = randomUUID();
    let waitingClaim;
    try {
      await first.query("BEGIN");
      await create(first, abandonedJob, rollbackPartner, start, boundary);
      waitingClaim = create(
        second,
        waitingJob,
        rollbackPartner,
        start,
        boundary,
      );
      void waitingClaim.catch(() => {});
      await waitForBlockedClaim(setup, first, second);
    } finally {
      try {
        await first.query("ROLLBACK");
      } finally {
        if (waitingClaim) await Promise.allSettled([waitingClaim]);
      }
    }
    assert.equal((await waitingClaim).rowCount, 1);
    const { rows: releasedSchedule } = await setup.query(
      `SELECT id FROM ${reservations} WHERE partner = $1`,
      [rollbackPartner],
    );
    assert.deepEqual(releasedSchedule, [{ id: waitingJob }]);

    // Run both lock orders against fresh synthetic schedules. Stage the price
    // write before the range change so a losing extension must roll it back.
    const priceDeltaPaise = 5000;
    for (const extensionWins of [false, true]) {
      const assignee = randomUUID();
      const originalJob = randomUUID();
      const followingJob = randomUUID();
      await create(setup, originalJob, assignee, start, boundary);
      const approveExtra = async (client) => {
        await client.query(`INSERT INTO ${approvedExtras} VALUES ($1, $2)`, [
          originalJob,
          priceDeltaPaise,
        ]);
        return extend(client, originalJob);
      };
      const bookFollowing = (client) =>
        create(client, followingJob, assignee, boundary, end);
      const [win, lose] = extensionWins
        ? [approveExtra, bookFollowing]
        : [bookFollowing, approveExtra];

      let competingWrite;
      let winnerCommitted = false;
      try {
        await first.query("BEGIN");
        assert.equal((await win(first)).rowCount, 1);
        await second.query("BEGIN");
        competingWrite = assert.rejects(lose(second), overlap);
        void competingWrite.catch(() => {});
        await waitForBlockedClaim(setup, first, second);
        assert.equal((await first.query("COMMIT")).command, "COMMIT");
        winnerCommitted = true;
        await competingWrite;
      } finally {
        try {
          if (!winnerCommitted) await first.query("ROLLBACK");
          if (competingWrite) await Promise.allSettled([competingWrite]);
        } finally {
          await second.query("ROLLBACK");
        }
      }

      const { rows: schedule } = await setup.query(
        `SELECT r.id, lower(r.occupied) AS starts_at, upper(r.occupied) AS ends_at, e.price_delta_paise
         FROM ${reservations} AS r
         LEFT JOIN ${approvedExtras} AS e ON e.reservation_id = r.id
         WHERE r.partner = $1 ORDER BY lower(r.occupied)`,
        [assignee],
      );
      const expected = [
        {
          id: originalJob,
          starts_at: new Date(start),
          ends_at: new Date(extensionWins ? end : boundary),
          price_delta_paise: extensionWins ? priceDeltaPaise : null,
        },
      ];
      if (!extensionWins) {
        expected.push({
          id: followingJob,
          starts_at: new Date(boundary),
          ends_at: new Date(end),
          price_delta_paise: null,
        });
      }
      assert.deepEqual(schedule, expected);
    }
  } finally {
    await setup.query(
      `DROP TABLE IF EXISTS ${approvedExtras}; DROP TABLE IF EXISTS ${reservations}; DROP SCHEMA ${schema}`,
    );
  }
}
