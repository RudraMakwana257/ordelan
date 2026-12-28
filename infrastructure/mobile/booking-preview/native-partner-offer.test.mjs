import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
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
  const startAt = "2030-01-01T04:30:00.000Z";
  const endAt = "2030-01-01T05:00:00.000Z";
  const openOffer = {
    id: offerId,
    bookingId,
    serviceId,
    version: 1,
    status: "OPEN",
    expiresAt: deadline,
    startAt,
    endAt,
  };
  const offerKeys = [];
  let inboxOffer = openOffer;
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
              startAt,
              endAt,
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
        return json({ offers: [inboxOffer] });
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
  let attempt = 0;
  const prepare = () =>
    import(`./native-partner-offer.mjs?attempt=${++attempt}`);

  inboxOffer = {
    ...openOffer,
    bookingId: "50000000-0000-4000-8000-000000000001",
  };
  await assert.rejects(prepare(), /Partner inbox booking did not match/);
  await assert.rejects(stat(output), { code: "ENOENT" });

  const mismatches = {
    serviceId: "60000000-0000-4000-8000-000000000001",
    version: 2,
    status: "ACCEPTED",
    expiresAt: "2030-01-01T03:31:00.000Z",
    startAt: "2030-01-01T04:31:00.000Z",
    endAt: "2030-01-01T05:01:00.000Z",
  };
  for (const [field, value] of Object.entries(mismatches)) {
    inboxOffer = { ...openOffer, [field]: value };
    await assert.rejects(
      prepare(),
      /Partner inbox details did not match/,
      field,
    );
    await assert.rejects(stat(output), { code: "ENOENT" });
  }

  inboxOffer = openOffer;
  const baseSession = {
    origin,
    bearer: operator.partner,
    serviceId,
    key: offerId,
  };
  const room = 1024 - Buffer.byteLength(JSON.stringify(baseSession));
  operator.partner = baseSession.bearer + "x".repeat(room + 1);
  await writeFile(operatorPath, JSON.stringify(operator));
  await assert.rejects(
    prepare(),
    /Partner session exceeds the simulator limit/,
  );
  await assert.rejects(stat(output), { code: "ENOENT" });

  operator.partner = baseSession.bearer + "x".repeat(room);
  await writeFile(operatorPath, JSON.stringify(operator));
  await prepare();
  const first = await readFile(output, "utf8");
  assert.equal(Buffer.byteLength(first), 1024);
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  await prepare();
  assert.equal(await readFile(output, "utf8"), first);
  assert.equal(JSON.parse(first).key, offerId);
  assert.equal(
    queueReads,
    1,
    "Partner handoff does not depend on a second queue read",
  );
  assert.deepEqual(
    offerKeys,
    Array(4 + Object.keys(mismatches).length).fill(
      `founder-queue-${bookingId}-1`,
    ),
  );

  const otherSession = JSON.stringify({ ...JSON.parse(first), key: serviceId });
  await writeFile(output, otherSession);
  await assert.rejects(
    prepare(),
    /Existing Partner session belongs to another offer/,
  );
  assert.equal(await readFile(output, "utf8"), otherSession);

  await writeFile(output, first);
  const open = fs.open;
  let bytesRead = 0;
  const growth = "x".repeat(4096);
  const mock = t.mock.method(fs, "open", async (path, ...args) => {
    const file = await open(path, ...args);
    if (path !== output) return file;
    const stat = file.stat.bind(file);
    const stream = file.createReadStream.bind(file);
    file.stat = async () => {
      const info = await stat();
      await fs.appendFile(output, growth);
      return info;
    };
    file.createReadStream = async function* (options) {
      for await (const chunk of stream(options)) {
        bytesRead += chunk.length;
        yield chunk;
      }
    };
    return file;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(
      prepare(),
      /Existing Partner session belongs to another offer/,
    );
    assert.equal(bytesRead, 1025);
    assert.equal(await readFile(output, "utf8"), first + growth);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});
