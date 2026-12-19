import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";

test("native preparation rejects a mismatched inbox and recovers the same session", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-partner-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const operatorPath = join(directory, "operator.json");
  const customerPath = join(directory, "customer.json");
  const output = join(directory, "partner.json");
  const origin = "https://127.0.0.1:12345";
  const bookingId = "10000000-0000-4000-8000-000000000001";
  const partnerId = "20000000-0000-4000-8000-000000000001";
  const offerId = "30000000-0000-4000-8000-000000000001";
  const serviceId = "40000000-0000-4000-8000-000000000001";
  const operator = {
    origin,
    partnerId,
    founder: "test.founder.jwt",
    partner: "test.partner.jwt",
  };
  const customer = {
    origin,
    bearer: "test.customer.jwt",
    fixture: { serviceId },
  };
  await writeFile(operatorPath, JSON.stringify(operator), { mode: 0o600 });
  await writeFile(customerPath, JSON.stringify(customer), { mode: 0o600 });

  const bookingPath = `/v1/bookings/${bookingId}`;
  const deadline = "2030-01-01T03:30:00.000Z";
  const offerKeys = [];
  let inboxBookingId = "50000000-0000-4000-8000-000000000001";
  let queueReads = 0;
  const json = (body, status = 200) =>
    globalThis.Response.json(body, { status });
  t.mock.method(globalThis, "fetch", async (input, init) => {
    switch (new URL(input).pathname) {
      case bookingPath:
        assert.equal(init.headers.Authorization, "Bearer " + customer.bearer);
        return json({ id: bookingId, status: "REQUESTED", version: 1 });
      case "/v1/admin/bookings/pending":
        queueReads++;
        if (offerKeys.length) return json({}, 503);
        return json({
          requests: [
            {
              bookingId,
              bookingVersion: 1,
              confirmationDeadline: deadline,
              startAt: "2030-01-01T04:30:00.000Z",
              endAt: "2030-01-01T05:00:00.000Z",
            },
          ],
        });
      case `/v1/admin/bookings/${bookingId}/offers`:
        assert.equal(init.headers.Authorization, "Bearer " + operator.founder);
        assert.deepEqual(JSON.parse(init.body), {
          bookingVersion: 1,
          partnerId,
        });
        offerKeys.push(init.headers["Idempotency-Key"]);
        return json(
          {
            id: offerId,
            bookingId,
            partnerId,
            version: 1,
            status: "OPEN",
            expiresAt: deadline,
          },
          201,
        );
      case "/v1/partners/me/offers":
        assert.equal(init.headers.Authorization, "Bearer " + operator.partner);
        return json({ offers: [{ id: offerId, bookingId: inboxBookingId }] });
      default:
        assert.fail("Unexpected native fixture request");
    }
  });
  const argv = process.argv;
  t.after(() => {
    process.argv = argv;
  });
  process.argv = [
    ...argv.slice(0, 2),
    "prepare",
    operatorPath,
    customerPath,
    bookingId,
    output,
  ];
  const prepare = (attempt) =>
    import(`./native-partner-offer.mjs?attempt=${attempt}`);

  await assert.rejects(prepare(1), /Partner inbox booking did not match/);
  await assert.rejects(stat(output), { code: "ENOENT" });

  inboxBookingId = bookingId;
  await prepare(2);
  const first = await readFile(output, "utf8");
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  await prepare(3);
  assert.equal(await readFile(output, "utf8"), first);
  assert.equal(JSON.parse(first).key, offerId);
  assert.equal(
    queueReads,
    1,
    "Partner handoff does not depend on a second queue read",
  );
  assert.deepEqual(offerKeys, Array(3).fill(`founder-queue-${bookingId}-1`));

  const otherSession = JSON.stringify({ ...JSON.parse(first), key: serviceId });
  await writeFile(output, otherSession);
  await assert.rejects(
    prepare(4),
    /Existing Partner session belongs to another offer/,
  );
  assert.equal(await readFile(output, "utf8"), otherSession);
});
