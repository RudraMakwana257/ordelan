import assert from "node:assert/strict";
import { test } from "node:test";
import { startFounderQueuePreview } from "./founder-queue-preview.mjs";

const bookingId = "10000000-0000-4000-8000-000000000001";
const row = {
  bookingId,
  bookingVersion: 1,
  confirmationDeadline: "2030-01-01T03:30:00.000Z",
  startAt: "2030-01-01T04:30:00.000Z",
  endAt: "2030-01-01T05:00:00.000Z",
};

test("only the local form can forward a selected booking and retry uncertainty", async (t) => {
  const calls = [];
  const { server, origin } = await startFounderQueuePreview({
    async list() {
      calls.push("list");
      return [row];
    },
    async offer(id) {
      calls.push(id);
      if (calls.length === 2) throw new Error("Unverified");
    },
  });
  t.after(() => server.close());
  const get = async () => {
    const response = await globalThis.fetch(origin);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.text();
  };
  const opening = await get();
  const nonce = /name="nonce" value="([^"]+)"/.exec(opening)?.[1];
  assert.ok(nonce);
  assert.match(opening, /Send test offer/);
  assert.match(opening, /IST/);
  const submit = (originHeader, id) =>
    globalThis.fetch(origin + "/offer", {
      method: "POST",
      headers: { origin: originHeader },
      body: new URLSearchParams({ nonce, bookingId: id }),
    });
  assert.equal((await submit("http://example.invalid", bookingId)).status, 403);
  assert.equal(
    (await submit(origin, "30000000-0000-4000-8000-000000000001")).status,
    403,
  );
  assert.deepEqual(calls, ["list"]);
  const uncertain = await submit(origin, bookingId);
  assert.equal(uncertain.status, 503);
  assert.match(await uncertain.text(), /Retry same test offer/);
  assert.match(await get(), /Offer result unverified/);
  const sent = await submit(origin, bookingId);
  assert.equal(sent.status, 200);
  assert.match(await sent.text(), /Test offer sent. Visit not confirmed./);
  assert.deepEqual(calls, ["list", bookingId, bookingId]);
});
