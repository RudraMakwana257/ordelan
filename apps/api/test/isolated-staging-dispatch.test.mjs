import assert from "node:assert/strict";
import test from "node:test";
import { IsolatedStagingDispatch } from "../dist/booking/isolated-staging-dispatch.js";
import { PostgresIsolatedDispatch } from "../dist/booking/postgres-isolated-dispatch.js";

const booking = {
  bookingId: "booking",
  slotId: "slot",
  guardId: "guard",
  version: 1,
  status: "REQUESTED",
  cutoff: new Date("2030-01-01T10:00:00Z"),
};
const offer = {
  id: "offer",
  bookingId: "booking",
  partnerId: "partner",
  version: 1,
  status: "OPEN",
  expiresAt: new Date("2030-01-01T09:59:45Z"),
};
const initial = new Date("2030-01-01T09:59:40Z");
const accepted = {
  id: "offer",
  bookingId: "booking",
  version: 2,
  status: "ACCEPTED",
  acceptedAt: initial.toISOString(),
};
const created = {
  id: "offer",
  bookingId: "booking",
  partnerId: "partner",
  version: 1,
  status: "OPEN",
  expiresAt: offer.expiresAt.toISOString(),
};

function fixture(overrides = {}) {
  const trace = [];
  const shots = [];
  const tx = {
    async claimOffer(claim) {
      trace.push("claimOffer");
      shots.push(claim);
      return null;
    },
    async claimAccept(claim) {
      trace.push("claimAccept");
      shots.push(claim);
      return null;
    },
    async lockBooking(id, slot) {
      trace.push("lockBooking");
      assert.deepEqual([id, slot], ["booking", "slot"]);
      return booking;
    },
    async lockOffer(id, partnerId, slot) {
      trace.push("lockOffer");
      assert.deepEqual([id, partnerId, slot], ["offer", "partner", "slot"]);
      return { booking, offer };
    },
    async now() {
      trace.push("now");
      return initial;
    },
    async createOffer() {
      trace.push("create");
      return created;
    },
    async acceptOffer(_command, _offer, _booking, now) {
      trace.push("commit");
      assert.equal(now, initial);
      return accepted;
    },
    ...overrides,
  };
  const dispatch = new IsolatedStagingDispatch(
    {
      async transaction(work) {
        return work(tx);
      },
      async listOpen(partnerId, slotId) {
        trace.push("listOpen");
        assert.deepEqual([partnerId, slotId], ["partner", "slot"]);
        return [];
      },
    },
    { adminId: "admin", partnerId: "partner", slotId: "slot" },
  );
  return { dispatch, trace, shots };
}
const offerInput = {
  bookingId: "booking",
  partnerId: "partner",
  bookingVersion: 1,
  key: "same",
};
const acceptInput = { offerId: "offer", offerVersion: 1, key: "same" };

test("only fixture actors can act; time is read after the shared lock", async () => {
  const { dispatch, trace, shots } = fixture();
  await assert.rejects(dispatch.offer("other", offerInput), {
    code: "FORBIDDEN",
  });
  await assert.rejects(dispatch.accept("other", acceptInput), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(trace, []);
  assert.deepEqual(await dispatch.offer("admin", offerInput), created);
  assert.deepEqual(await dispatch.list("partner"), { offers: [] });
  assert.deepEqual(await dispatch.accept("partner", acceptInput), accepted);
  assert.deepEqual(trace, [
    "claimOffer",
    "lockBooking",
    "now",
    "create",
    "listOpen",
    "claimAccept",
    "lockOffer",
    "now",
    "commit",
  ]);
  assert.equal(shots[0].key, shots[1].key);
  assert.notEqual(shots[0].hash, shots[1].hash);
});

test("if acceptance waits through expiry it cannot write an assignment", async () => {
  const { dispatch, trace } = fixture({
    async now() {
      trace.push("now");
      return offer.expiresAt;
    },
  });
  await assert.rejects(dispatch.accept("partner", acceptInput), {
    code: "OFFER_CONFLICT",
  });
  assert.deepEqual(trace, ["claimAccept", "lockOffer", "now"]);
});

test("a saved acceptance receipt is returned without any further assignment work", async () => {
  const { dispatch, trace } = fixture({
    async claimAccept() {
      trace.push("replay");
      return accepted;
    },
  });
  assert.deepEqual(await dispatch.accept("partner", acceptInput), accepted);
  assert.deepEqual(trace, ["replay"]);
});

test("a matching historical offer receipt is returned without creating another offer", async () => {
  const { dispatch, trace } = fixture({
    async claimOffer() {
      trace.push("replay");
      return created;
    },
  });
  assert.deepEqual(await dispatch.offer("admin", offerInput), created);
  assert.deepEqual(trace, ["replay"]);
});

for (const [name, input, receipt] of [
  ["a different booking", offerInput, { ...created, bookingId: "other" }],
  ["a different partner", offerInput, { ...created, partnerId: "other" }],
  [
    "a matching partner outside the synthetic scope",
    { ...offerInput, partnerId: "other" },
    { ...created, partnerId: "other" },
  ],
]) {
  test(`a saved offer for ${name} is not replayed`, async () => {
    const { dispatch, trace } = fixture({
      async claimOffer() {
        trace.push("replay");
        return receipt;
      },
    });
    await assert.rejects(dispatch.offer("admin", input), {
      code: "SERVICE_UNAVAILABLE",
    });
    assert.deepEqual(trace, ["replay"]);
  });
}

for (const [name, receipt] of [
  ["different offer", { ...accepted, id: "other" }],
  ["incorrect version", { ...accepted, version: 3 }],
]) {
  test(`a saved acceptance with ${name} is not replayed`, async () => {
    const { dispatch, trace } = fixture({
      async claimAccept() {
        trace.push("replay");
        return receipt;
      },
    });
    await assert.rejects(dispatch.accept("partner", acceptInput), {
      code: "SERVICE_UNAVAILABLE",
    });
    assert.deepEqual(trace, ["replay"]);
  });
}

test("the dispatch transaction returns a receipt only after PostgreSQL confirms COMMIT", async (t) => {
  for (const command of ["COMMIT", "ROLLBACK"]) {
    await t.test(command, async () => {
      const queries = [];
      const releases = [];
      const store = new PostgresIsolatedDispatch(
        {
          async connect() {
            return {
              async query(statement) {
                if (statement.startsWith("SELECT current_database()"))
                  return { rows: [{ ok: true }] };
                queries.push(statement);
                return {
                  command:
                    statement === "COMMIT" ? command : statement.split(" ")[0],
                };
              },
              release(discard) {
                releases.push(discard);
              },
            };
          },
        },
        "customer",
      );
      const result = store.transaction(async () => accepted);
      if (command === "COMMIT") {
        assert.equal(await result, accepted);
        assert.deepEqual(queries, [
          "BEGIN ISOLATION LEVEL READ COMMITTED",
          "COMMIT",
        ]);
      } else {
        await assert.rejects(result, { code: "SERVICE_UNAVAILABLE" });
        assert.deepEqual(queries, [
          "BEGIN ISOLATION LEVEL READ COMMITTED",
          "COMMIT",
          "ROLLBACK",
        ]);
      }
      assert.deepEqual(releases, [false]);
    });
  }
});

test("dispatch skips offer work unless PostgreSQL confirms BEGIN", async () => {
  const queries = [];
  const store = new PostgresIsolatedDispatch(
    {
      async connect() {
        return {
          async query(statement) {
            if (statement.startsWith("SELECT current_database()"))
              return { rows: [{ ok: true }] };
            queries.push(statement);
            return {
              command: statement.startsWith("BEGIN") ? "SELECT" : statement,
            };
          },
          release() {},
        };
      },
    },
    "customer",
  );
  let worked = false;
  await assert.rejects(
    store.transaction(async () => {
      worked = true;
      return accepted;
    }),
    { code: "SERVICE_UNAVAILABLE" },
  );
  assert.equal(worked, false);
  assert.deepEqual(queries, [
    "BEGIN ISOLATION LEVEL READ COMMITTED",
    "ROLLBACK",
  ]);
});

test("dispatch discards a pooled connection unless PostgreSQL confirms ROLLBACK", async () => {
  const releases = [];
  const store = new PostgresIsolatedDispatch(
    {
      async connect() {
        return {
          async query(statement) {
            if (statement.startsWith("SELECT current_database()"))
              return { rows: [{ ok: true }] };
            return { command: statement === "ROLLBACK" ? "SELECT" : "BEGIN" };
          },
          release(discard) {
            releases.push(discard);
          },
        };
      },
    },
    "customer",
  );
  const original = new Error("Synthetic dispatch failure");
  await assert.rejects(
    store.transaction(async () => {
      throw original;
    }),
    (error) => error === original,
  );
  assert.deepEqual(releases, [true]);
});

test("dispatch requires a confirmed insert before claiming or replaying a command", async (t) => {
  for (const action of ["claimOffer", "claimAccept"]) {
    for (const [command, rowCount] of [
      ["INSERT", 1],
      ["INSERT", 0],
      ["INSERT", null],
      ["INSERT", 2],
      ["UPDATE", 0],
      ["UPDATE", 1],
      [undefined, 0],
      [undefined, 1],
    ]) {
      await t.test(`${action} with ${command} ${rowCount}`, async () => {
        const queries = [];
        const db = {
          async query(sql) {
            if (sql.startsWith("SELECT current_database()"))
              return { rows: [{ ok: true }] };
            if (
              sql.startsWith("INSERT INTO ordelan.synthetic_dispatch_commands")
            ) {
              queries.push("claim");
              return { command, rowCount };
            }
            if (sql.startsWith("SELECT request_hash")) {
              queries.push("receipt key");
              return {
                rows: [{ request_hash: "synthetic-hash", offer_id: offer.id }],
              };
            }
            if (sql.startsWith("SELECT id, booking_id, partner_id")) {
              queries.push("offer receipt");
              return {
                rows: [
                  {
                    id: offer.id,
                    booking_id: offer.bookingId,
                    partner_id: offer.partnerId,
                    expires_at: offer.expiresAt,
                  },
                ],
              };
            }
            if (sql.startsWith("SELECT offer_id, booking_id, accepted_at")) {
              queries.push("acceptance receipt");
              return {
                rows: [
                  {
                    offer_id: offer.id,
                    booking_id: offer.bookingId,
                    accepted_at: initial,
                  },
                ],
              };
            }
            queries.push(sql);
            return { command: sql.split(" ")[0] };
          },
          release() {},
        };
        const store = new PostgresIsolatedDispatch(
          { connect: async () => db },
          "customer",
        );
        const result = store.transaction((tx) =>
          tx[action]({
            actorId: "partner",
            key: "synthetic-key",
            hash: "synthetic-hash",
          }),
        );
        const started = ["BEGIN ISOLATION LEVEL READ COMMITTED", "claim"];
        if (command === "INSERT" && rowCount === 1) {
          assert.equal(await result, null);
          assert.deepEqual(queries, [...started, "COMMIT"]);
        } else if (command === "INSERT" && rowCount === 0) {
          const isOffer = action === "claimOffer";
          assert.deepEqual(await result, isOffer ? created : accepted);
          assert.deepEqual(queries, [
            ...started,
            "receipt key",
            isOffer ? "offer receipt" : "acceptance receipt",
            "COMMIT",
          ]);
        } else {
          await assert.rejects(result, { code: "SERVICE_UNAVAILABLE" });
          assert.deepEqual(queries, [...started, "ROLLBACK"]);
        }
      });
    }
  }
});

test("dispatch verifies the write and receipt link before committing", async (t) => {
  const claim = { actorId: "partner", key: "synthetic", hash: "fixture" };
  for (const action of ["offer", "accept"]) {
    const isOffer = action === "offer";
    const rows = isOffer
      ? [
          {
            id: offer.id,
            booking_id: booking.bookingId,
            partner_id: offer.partnerId,
            expires_at: booking.cutoff,
          },
        ]
      : [
          {
            offer_id: offer.id,
            booking_id: booking.bookingId,
            accepted_at: initial,
          },
        ];
    const confirmed = { command: "INSERT", rowCount: 1, rows };
    const link = { command: "UPDATE", rowCount: 1 };
    for (const [label, write, finish, code, tail, overrides] of [
      ["confirmed", confirmed, link, undefined, ["finish", "COMMIT"]],
      ...(isOffer
        ? [
            ["offer identity", { id: "different-offer" }],
            ["booking identity", { booking_id: "different-booking" }],
            ["partner identity", { partner_id: "different-partner" }],
            ["expiry", { expires_at: new Date(0) }],
          ].map(([field, overrides]) => [
            `wrong returned ${field}`,
            confirmed,
            link,
            "SERVICE_UNAVAILABLE",
            ["ROLLBACK"],
            overrides,
          ])
        : []),
      [
        "no match",
        { command: "INSERT", rowCount: 0, rows: [] },
        link,
        isOffer ? "BOOKING_CONFLICT" : "OFFER_CONFLICT",
        ["ROLLBACK"],
      ],
      [
        "wrong insert reply",
        { ...confirmed, command: "SELECT" },
        link,
        "SERVICE_UNAVAILABLE",
        ["ROLLBACK"],
      ],
      [
        "inconsistent returned rows",
        { ...confirmed, rowCount: 0 },
        link,
        "SERVICE_UNAVAILABLE",
        ["ROLLBACK"],
      ],
      [
        "wrong receipt-link reply",
        confirmed,
        { ...link, command: "SELECT" },
        "SERVICE_UNAVAILABLE",
        ["finish", "ROLLBACK"],
      ],
    ]) {
      await t.test(`${action}: ${label}`, async () => {
        const trace = [];
        let insertedId;
        const store = new PostgresIsolatedDispatch(
          {
            async connect() {
              return {
                async query(sql, values) {
                  if (sql.includes("AS ok")) return { rows: [{ ok: true }] };
                  if (
                    sql.startsWith(
                      "INSERT INTO ordelan.synthetic_dispatch_offers",
                    ) ||
                    sql.startsWith(
                      "INSERT INTO ordelan.synthetic_dispatch_reservations",
                    )
                  ) {
                    trace.push("write");
                    if (!isOffer || write.rows.length === 0) return write;
                    [insertedId] = values;
                    return {
                      ...write,
                      rows: [{ ...write.rows[0], id: insertedId, ...overrides }],
                    };
                  }
                  if (
                    sql.startsWith("UPDATE ordelan.synthetic_dispatch_commands")
                  ) {
                    trace.push("finish");
                    if (isOffer) assert.equal(values[3], insertedId);
                    return finish;
                  }
                  if (sql.startsWith("DELETE"))
                    return { command: "DELETE", rowCount: 1 };
                  if (sql.startsWith("INSERT INTO ordelan.outbox_events"))
                    return { command: "INSERT", rowCount: 1 };
                  const command = sql.split(" ")[0];
                  trace.push(command);
                  return { command };
                },
                release() {},
              };
            },
          },
          "customer",
        );
        const result = store.transaction((tx) =>
          isOffer
            ? tx.createOffer(claim, booking, offer.partnerId)
            : tx.acceptOffer(claim, offer, booking, initial),
        );
        if (code) await assert.rejects(result, { code });
        else
          assert.deepEqual(
            await result,
            isOffer
              ? {
                  ...created,
                  id: insertedId,
                  expiresAt: booking.cutoff.toISOString(),
                }
              : accepted,
          );
        assert.deepEqual(trace, ["BEGIN", "write", ...tail]);
      });
    }
  }
});
