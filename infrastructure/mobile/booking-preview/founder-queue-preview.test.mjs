import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { URLSearchParams } from "node:url";
import {
  createFounderOfferJournal,
  publishPrivateFixture,
} from "./founder-offer-journal.mjs";
import { createFounderQueueClient } from "./founder-queue-client.mjs";
import { startFounderQueuePreview } from "./founder-queue-preview.mjs";

const bookingId = "10000000-0000-4000-8000-000000000001";
const partnerId = "20000000-0000-4000-8000-000000000001";
const offerId = "30000000-0000-4000-8000-000000000001";
const fixture = {
  origin: "https://127.0.0.1:12345",
  founder: "test.fixture.bearer",
  partnerId,
};
const row = {
  bookingId,
  bookingVersion: 1,
  confirmationDeadline: "2030-01-01T03:30:00.000Z",
  startAt: "2030-01-01T04:30:00.000Z",
  endAt: "2030-01-01T05:00:00.000Z",
};

test("temporary cleanup failure preserves both successful and refused publication", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "offer.json");
  const unlink = fs.unlink;
  const cleanup = t.mock.method(fs, "unlink", async (name) => {
    if (name.startsWith(path + "."))
      throw Object.assign(new Error("Temporary file cannot be removed"), {
        code: "EACCES",
      });
    await unlink(name);
  });
  const warning = t.mock.method(globalThis.console, "warn", () => {});
  syncBuiltinESMExports();
  try {
    await publishPrivateFixture(path, "first offer");
    assert.equal(await readFile(path, "utf8"), "first offer");
    await assert.rejects(publishPrivateFixture(path, "another offer"), {
      code: "EEXIST",
    });
    assert.equal(await readFile(path, "utf8"), "first offer");
    assert.equal(warning.mock.callCount(), 2);
  } finally {
    cleanup.mock.restore();
    syncBuiltinESMExports();
  }
});

test("only the private browser can read or offer; explicit retry survives a restart", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "offer.json");
  const journal = createFounderOfferJournal(path, fixture);
  const save = journal.save;
  let failSave = true;
  t.mock.method(journal, "save", async (selection) => {
    if (failSave) {
      failSave = false;
      throw new Error("Simulated local storage failure");
    }
    await save(selection);
  });
  const posts = [];
  let reads = 0;
  const otherBooking = {
    ...row,
    bookingId: "10000000-0000-4000-8000-000000000002",
  };
  function client() {
    return createFounderQueueClient(fixture, async (url, init) => {
      if (init.method === "GET") {
        reads++;
        return globalThis.Response.json({
          requests: posts.length ? [otherBooking] : [row, otherBooking],
        });
      }
      posts.push([url, init.headers["Idempotency-Key"], init.body]);
      // Commit the first offer and remove the row before dropping its response.
      if (posts.length === 1) throw new Error("Response lost after commit");
      assert.deepEqual(posts.at(-1), posts[0]);
      if (posts.length === 2) {
        return globalThis.Response.json(
          { error: { code: "BOOKING_CONFLICT" } },
          { status: 409 },
        );
      }
      return globalThis.Response.json(
        {
          id: offerId,
          bookingId,
          partnerId,
          version: 1,
          status: "OPEN",
          expiresAt: row.confirmationDeadline,
        },
        { status: 201 },
      );
    });
  }
  let live = await startFounderQueuePreview(client(), journal);
  function close(server) {
    return new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  t.after(() => close(live.server));
  const auth = () =>
    "Basic " + Buffer.from("founder:" + live.accessCode).toString("base64");
  const get = async () => {
    const response = await globalThis.fetch(live.origin, {
      headers: { authorization: auth() },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "same-origin");
    return response.text();
  };
  const submit = (originHeader, id, nonce, authorization = auth()) =>
    globalThis.fetch(live.origin + "/offer", {
      method: "POST",
      headers: { origin: originHeader, authorization },
      body: new URLSearchParams({
        nonce,
        bookingId: id,
        bookingVersion: String(row.bookingVersion),
      }),
    });
  const nonceOf = (html) => /name="nonce" value="([^"]+)"/.exec(html)?.[1];
  const assertReceipt = (page) => {
    assert.match(page, /<h1>Test offer receipt<\/h1>/);
    assert.match(page, /Test offer sent\. Visit not confirmed\./);
    assert.match(page, new RegExp(bookingId));
    assert.match(page, new RegExp(`Offer reference: ${offerId}`));
    assert.doesNotMatch(page, /No pending synthetic requests|Refresh queue/);
    assert.doesNotMatch(page, /Retry same test offer|Send test offer/);
  };

  const assertRetryOnly = (page) => {
    assert.match(page, /Offer result unverified/);
    assert.match(page, new RegExp(bookingId));
    assert.ok(!page.includes(otherBooking.bookingId));
    const retryLabels = page.match(/aria-label="Retry same test offer[^"]*"/g);
    assert.deepEqual(retryLabels, [
      `aria-label="Retry same test offer for booking ${bookingId}"`,
    ]);
    assert.doesNotMatch(page, /Send test offer|Refresh queue/);
  };

  const denied = await globalThis.fetch(live.origin);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate"), /^Basic /);
  assert.doesNotMatch(await denied.text(), new RegExp(bookingId));
  assert.equal(reads, 0);
  const opening = await get();
  const nonce = nonceOf(opening);
  assert.ok(nonce);
  for (const id of [bookingId, otherBooking.bookingId]) {
    const label = `aria-label="Send test offer for booking ${id}"`;
    assert.ok(opening.includes(label));
  }
  assert.match(opening, /Refresh queue/);
  assert.ok(opening.includes(otherBooking.bookingId));
  assert.match(opening, /IST/);
  assert.ok(!opening.includes(live.accessCode));
  assert.equal(
    (await submit(live.origin, bookingId, nonce, "Basic invalid")).status,
    401,
  );
  assert.equal(
    (await submit("http://example.invalid", bookingId, nonce)).status,
    403,
  );
  assert.equal((await submit("null", bookingId, nonce)).status, 403);
  assert.equal((await submit(live.origin, offerId, nonce)).status, 403);
  assert.equal(posts.length, 0);

  const preparationFailed = await submit(live.origin, bookingId, nonce);
  assert.equal(preparationFailed.status, 503);
  const preparationPage = await preparationFailed.text();
  assert.match(preparationPage, /Could not save the test offer locally/);
  assert.match(preparationPage, /Send test offer/);
  assert.doesNotMatch(preparationPage, /Offer result unverified/);
  assert.equal(await journal.read(), null);
  assert.equal(posts.length, 0);
  const retryNonce = nonceOf(preparationPage);
  assert.ok(retryNonce);

  const uncertain = await submit(live.origin, bookingId, retryNonce);
  assert.equal(uncertain.status, 503);
  assertRetryOnly(await uncertain.text());
  assertRetryOnly(await get());
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.ok(!(await readFile(path, "utf8")).includes(fixture.founder));
  await assert.rejects(
    createFounderOfferJournal(path, {
      ...fixture,
      founder: "other.fixture.token",
    }).read(),
    /another fixture/,
  );
  const earlierAccess = auth();
  await close(live.server);
  live = await startFounderQueuePreview(client(), journal);

  assert.equal(
    (
      await globalThis.fetch(live.origin, {
        headers: { authorization: earlierAccess },
      })
    ).status,
    401,
  );
  const recovered = await get();
  assertRetryOnly(recovered);
  assert.equal(reads, 1);
  assert.equal(posts.length, 1);
  assert.equal((await submit(live.origin, bookingId, nonce)).status, 403);
  const recoveredNonce = nonceOf(recovered);
  const partialConflict = await submit(live.origin, bookingId, recoveredNonce);
  assert.equal(partialConflict.status, 503);
  const retryPage = await partialConflict.text();
  assertRetryOnly(retryPage);
  assert.doesNotMatch(retryPage, /Test offer not sent/);
  assert.deepEqual(await journal.read(), row);
  assert.equal(await journal.readReceipt(), null);
  const retryAfterConflict = nonceOf(retryPage);
  const sent = await submit(live.origin, bookingId, retryAfterConflict);
  assert.equal(sent.status, 200);
  const sentPage = await sent.text();
  assertReceipt(sentPage);
  assert.equal(posts.length, 3);
  assert.equal(await journal.read(), null);
  assert.equal((await stat(path + ".sent")).mode & 0o777, 0o600);
  assert.ok(
    !(await readFile(path + ".sent", "utf8")).includes(fixture.founder),
  );

  // Repeating the same form must recover the receipt without re-sending.
  const replayed = await submit(live.origin, bookingId, retryAfterConflict);
  assert.equal(replayed.status, 200);
  assertReceipt(await replayed.text());
  assert.equal(posts.length, 3);
  for (const [origin, id, formNonce] of [
    ["http://example.invalid", bookingId, retryAfterConflict],
    [live.origin, offerId, retryAfterConflict],
    [live.origin, bookingId, nonce],
  ]) {
    const invalid = await submit(origin, id, formNonce);
    assert.equal(invalid.status, 403);
    assert.doesNotMatch(await invalid.text(), new RegExp(bookingId));
  }

  // The browser may never receive the successful POST response. A fresh
  // authenticated GET after a preview restart recovers the verified receipt.
  await close(live.server);
  live = await startFounderQueuePreview(client(), journal);
  const receipt = await get();
  assertReceipt(receipt);
  assert.equal(reads, 1);
  assert.equal(posts.length, 3);
});

test("a refreshed booking version requires submitting its updated founder form", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const journal = createFounderOfferJournal(
    join(directory, "offer.json"),
    fixture,
  );
  let version = 1;
  const posts = [];
  const client = createFounderQueueClient(fixture, async (_url, init) => {
    if (init.method === "GET")
      return globalThis.Response.json({
        requests: [{ ...row, bookingVersion: version }],
      });
    posts.push(JSON.parse(init.body));
    return globalThis.Response.json(
      {
        id: offerId,
        bookingId,
        partnerId,
        version: 1,
        status: "OPEN",
        expiresAt: row.confirmationDeadline,
      },
      { status: 201 },
    );
  });
  const { server, origin, accessCode } = await startFounderQueuePreview(
    client,
    journal,
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const authorization =
    "Basic " + Buffer.from("founder:" + accessCode).toString("base64");
  const formFields = (page) =>
    new URLSearchParams(
      Array.from(
        page.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g),
        ([, name, value]) => [name, value],
      ),
    );
  const loadPage = async () =>
    (await globalThis.fetch(origin, { headers: { authorization } })).text();
  const submit = (body) =>
    globalThis.fetch(origin + "/offer", {
      method: "POST",
      headers: { origin, authorization },
      body,
    });

  const earlier = formFields(await loadPage());
  version = 2;
  await loadPage();
  const stale = await submit(earlier);
  assert.equal(stale.status, 409);
  assert.deepEqual(posts, []);
  assert.equal(await journal.read(), null);
  const refreshed = await stale.text();
  assert.match(refreshed, /Request details changed/);
  const current = formFields(refreshed);
  assert.equal((await submit(current)).status, 200);
  const staleAfterSending = await submit(earlier);
  assert.equal(staleAfterSending.status, 409);
  assert.match(
    await staleAfterSending.text(),
    new RegExp(`Offer reference: ${offerId}`),
  );
  assert.equal((await submit(current)).status, 200);
  assert.deepEqual(posts, [{ bookingVersion: 2, partnerId }]);
  assert.equal((await journal.readReceipt()).bookingVersion, 2);
});

test("a rejected offer with a stuck journal requires a new form after cleanup", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const journal = createFounderOfferJournal(
    join(directory, "offer.json"),
    fixture,
  );
  const clear = journal.clear;
  let canClear = false;
  const cleanup = t.mock.method(journal, "clear", async () => {
    if (!canClear) throw new Error("Simulated journal cleanup failure");
    await clear();
  });
  let reads = 0;
  let posts = 0;
  const client = createFounderQueueClient(fixture, async (_url, init) => {
    if (init.method === "GET") {
      reads++;
      return globalThis.Response.json({ requests: [row] });
    }
    posts++;
    if (posts === 2) {
      return globalThis.Response.json(
        {
          id: offerId,
          bookingId,
          partnerId,
          version: 1,
          status: "OPEN",
          expiresAt: row.confirmationDeadline,
        },
        { status: 201 },
      );
    }
    return globalThis.Response.json(
      {
        error: {
          code: "PARTNER_UNAVAILABLE",
          message: "The fixture Partner is unavailable",
          requestId: "synthetic-request",
        },
      },
      { status: 409 },
    );
  });
  const { server, origin, accessCode } = await startFounderQueuePreview(
    client,
    journal,
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const authorization =
    "Basic " + Buffer.from("founder:" + accessCode).toString("base64");
  const refresh = () =>
    globalThis.fetch(origin, { headers: { authorization } });
  const page = await (await refresh()).text();
  const nonce = /name="nonce" value="([^"]+)"/.exec(page)?.[1];
  assert.ok(nonce);
  const submit = (formNonce = nonce) =>
    globalThis.fetch(origin + "/offer", {
      method: "POST",
      headers: { origin, authorization },
      body: new URLSearchParams({
        nonce: formNonce,
        bookingId,
        bookingVersion: String(row.bookingVersion),
      }),
    });

  const rejected = await submit();
  assert.equal(rejected.status, 503);
  const rejectedPage = await rejected.text();
  assert.match(rejectedPage, /Test offer not sent/);
  assert.match(rejectedPage, /Refresh queue/);
  assert.doesNotMatch(rejectedPage, /<form|Offer result unverified/);
  assert.deepEqual(await journal.read(), row);

  const repeated = await submit();
  assert.equal(repeated.status, 503);
  await repeated.text();
  assert.equal(posts, 1);
  assert.equal(cleanup.mock.callCount(), 1);

  const stillBlocked = await refresh();
  assert.equal(stillBlocked.status, 503);
  assert.doesNotMatch(await stillBlocked.text(), /<form/);
  assert.equal(reads, 1);
  assert.equal(cleanup.mock.callCount(), 2);

  canClear = true;
  const recovered = await refresh();
  assert.equal(recovered.status, 200);
  const freshPage = await recovered.text();
  assert.match(freshPage, /Send test offer/);
  const freshNonce = /name="nonce" value="([^"]+)"/.exec(freshPage)?.[1];
  assert.ok(freshNonce);
  const staleSubmission = await submit();
  assert.equal(staleSubmission.status, 403);
  await staleSubmission.text();
  assert.equal(await journal.read(), null);
  assert.equal(await journal.readReceipt(), null);
  assert.equal(reads, 2);
  assert.equal(posts, 1);
  assert.equal(cleanup.mock.callCount(), 3);

  const sent = await submit(freshNonce);
  assert.equal(sent.status, 200);
  assert.match(await sent.text(), /Test offer sent/);
  assert.equal(posts, 2);
  assert.equal((await journal.readReceipt()).offerId, offerId);
});

test("only one live preview may own a fixture journal", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "offer.json");
  const client = createFounderQueueClient(fixture, () => {
    assert.fail("Starting a preview must not contact dispatch");
  });
  const start = () =>
    startFounderQueuePreview(client, createFounderOfferJournal(path, fixture));
  const close = ({ server }) => new Promise((resolve) => server.close(resolve));
  const first = await start();
  try {
    await assert.rejects(async () => close(await start()), {
      code: "EADDRINUSE",
    });
  } finally {
    await close(first);
  }

  await close(await start());
});

test("a saved receipt from an older fixture still opens without an offer reference", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const journal = createFounderOfferJournal(
    join(directory, "offer.json"),
    fixture,
  );
  await journal.recordSent(row);
  const client = createFounderQueueClient(fixture, () => {
    assert.fail("Opening a saved receipt must not contact the dispatch API");
  });
  const { server, origin, accessCode } = await startFounderQueuePreview(
    client,
    journal,
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const authorization =
    "Basic " + Buffer.from("founder:" + accessCode).toString("base64");
  const response = await globalThis.fetch(origin, {
    headers: { authorization },
  });
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, new RegExp(`Request: ${bookingId}`));
  assert.doesNotMatch(page, /Offer reference:|Send test offer/);
});
