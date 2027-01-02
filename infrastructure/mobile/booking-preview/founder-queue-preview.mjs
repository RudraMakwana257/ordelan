import { Buffer } from "node:buffer";
import { URL, URLSearchParams } from "node:url";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { FounderOfferUnavailable } from "./founder-queue-client.mjs";

const premiumCss = readFileSync(
  new URL("../../../packages/ui-mobile/src/premium.css", import.meta.url),
  "utf8",
);

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const indiaTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
const time = (value) => indiaTime.format(new Date(value)) + " IST";
const html = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );

function render(rows, nonce, message, pending, queueUnavailable = false) {
  const visibleRows = pending
    ? rows.filter((row) => row.bookingId === pending)
    : rows;
  const action = pending ? "Retry same test offer" : "Send test offer";
  const cards = visibleRows
    .map(
      (row) => `
      <article class="glass-surface">
        <div class="serviceTitle"><span class="serviceIcon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 32 32" fill="none"><path d="M20 4a7 7 0 0 0-8 9l-7 7a3 3 0 0 0 4 4l8-8a7 7 0 0 0 9-8l-4 4-4-4z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></span><h2>Cabinet hinge repair</h2></div>
        <p>Booking reference <code>${html(row.bookingId)}</code></p>
        <dl>
          <div><dt>Visit starts</dt><dd>${html(time(row.startAt))}</dd></div>
          <div><dt>Visit ends</dt><dd>${html(time(row.endAt))}</dd></div>
          <div><dt>Offer cutoff</dt><dd>${html(time(row.confirmationDeadline))}</dd></div>
        </dl>
        <form method="post" action="/offer">
          <input type="hidden" name="nonce" value="${html(nonce)}">
          <input type="hidden" name="bookingId" value="${html(row.bookingId)}">
          <input type="hidden" name="bookingVersion" value="${html(row.bookingVersion)}">
          <button type="submit" aria-label="${action} for booking ${html(row.bookingId)}">
            ${action}
          </button>
        </form>
      </article>`,
    )
    .join("");
  return previewPage(
    "Pending requests",
    `<p>Send an offer to the intended test Partner. An offer does not confirm the visit.</p>
${message ? `<p class="status" role="status">${html(message)}</p>` : ""}
${cards || (queueUnavailable ? "" : "<p>No pending synthetic requests to show.</p>")}
${pending ? "" : '<a href="/">Refresh queue</a>'}`,
  );
}

function previewPage(title, content) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Ordelan</title>
<style>
  ${premiumCss}
  main { max-width: 54rem; margin: auto; padding: var(--space-sm); }
  h1 { margin-block: var(--space-md) var(--space-sm); }
  h2, p { margin-bottom: var(--space-sm); }
  .tag { display: inline-block; border-radius: var(--radius-small); padding: var(--space-micro) var(--space-xs); background: var(--tint); color: var(--accent-dark); font-weight: 700; font-size: var(--type-caption); }
  article { padding: var(--space-md); margin-block: var(--space-md); }
  .serviceTitle { display: flex; align-items: center; gap: var(--space-sm); margin-bottom: var(--space-sm); }
  .serviceTitle h2 { margin: 0; }
  .serviceIcon { display: grid; place-items: center; min-width: var(--space-xl); height: var(--space-xl); color: var(--accent); background: var(--tint); border-radius: var(--radius-small); }
  form { display: flex; justify-content: flex-end; padding-top: var(--space-xs); border-top: 1px solid var(--border); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr)); gap: var(--space-sm); padding-block: var(--space-sm); }
  dt { font-weight: 700; font-size: var(--type-caption); color: var(--muted); }
  dd { margin: 0; }
  code { overflow-wrap: anywhere; font-size: var(--type-body); }
  .status { color: var(--warning); background: var(--warning-surface); padding: var(--space-sm); border-radius: var(--radius-control); }
  @media (min-width: 48rem) { main { padding: var(--space-xxl); } }
</style><main><span class="tag">Ordelan founder · Test only</span><h1>${title}</h1>
${content}</main></html>`;
}

async function readForm(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 512) throw new Error("Invalid form length");
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/** Loopback-only server. The client owns the signed founder token, not HTML. */
export async function startFounderQueuePreview(client, journal) {
  const release = await journal.acquire();
  try {
    return await startPreview(client, journal, release);
  } catch (error) {
    release();
    throw error;
  }
}

async function startPreview(client, journal, release) {
  let origin;
  const sent = await journal.readReceipt();
  // Receipts written before the preview stored offer references have no offerId.
  if (
    sent?.offerId !== undefined &&
    (typeof sent.offerId !== "string" || !uuid.test(sent.offerId))
  ) {
    throw new Error("Invalid saved offer reference");
  }
  let receipt = sent
    ? { ...client.restoreSelection(sent), offerId: sent.offerId }
    : null;
  const existing = receipt ? null : await journal.read();
  const resumed = existing ? client.restoreSelection(existing) : null;
  let listed = resumed ? [resumed] : [];
  let pending = resumed?.bookingId ?? null;
  let rejectedIntent = false;
  let busy = false;
  let closed = false;
  let nonce = randomUUID();
  const finishRequest = () => {
    busy = false;
    if (closed) release();
  };
  async function clearRejectedIntent() {
    try {
      await journal.clear();
    } catch (error) {
      if (error?.code !== "ENOENT") return false;
    }
    rejectedIntent = false;
    // Require a fresh form even if the queue still lists the same version.
    nonce = randomUUID();
    return true;
  }
  const sentPage = () =>
    previewPage(
      "Test offer receipt",
      `<p class="status" role="status">Test offer sent. Visit not confirmed. Request: ${html(receipt.bookingId)}${
        receipt.offerId ? ". Offer reference: " + html(receipt.offerId) : ""
      }</p>`,
    );
  const cleanupPage = () =>
    render(
      [],
      nonce,
      "Test offer not sent. Could not clear its local record. Refresh the queue to try cleanup again.",
      null,
      true,
    );
  const accessCode = randomBytes(32).toString("base64url");
  const credential = Buffer.from(
    "Basic " + Buffer.from("founder:" + accessCode).toString("base64"),
  );
  const server = createServer((request, response) => {
    const send = (status, body, headers = {}) => {
      response.writeHead(status, {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        // Same-origin form navigations must send Origin; never refer cross-origin.
        "Referrer-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        ...headers,
      });
      response.end(body);
    };
    void (async () => {
      if (request.headers.host !== new URL(origin).host) {
        send(403, "Unexpected preview host.");
        return;
      }
      const authorization = Buffer.from(request.headers.authorization ?? "");
      if (
        authorization.length !== credential.length ||
        !timingSafeEqual(authorization, credential)
      ) {
        send(
          401,
          "Use the credentials printed by the private preview runner.",
          {
            "WWW-Authenticate":
              'Basic realm="Ordelan test founder", charset="UTF-8"',
          },
        );
        return;
      }
      if (busy) {
        send(
          409,
          "The preview is already checking a request. Go back and try again.",
        );
        return;
      }
      if (request.method === "GET" && request.url === "/") {
        if (receipt) {
          send(200, sentPage());
          return;
        }
        if (pending) {
          send(
            200,
            render(
              listed,
              nonce,
              "Offer result unverified. Retry the same test offer.",
              pending,
            ),
          );
          return;
        }
        busy = true;
        try {
          if (rejectedIntent && !(await clearRejectedIntent())) {
            send(503, cleanupPage());
            return;
          }
          listed = await client.list();
          send(200, render(listed, nonce));
        } catch {
          listed = [];
          send(
            503,
            render(
              listed,
              nonce,
              "Could not check pending requests.",
              null,
              true,
            ),
          );
        } finally {
          finishRequest();
        }
        return;
      }
      if (request.method !== "POST" || request.url !== "/offer") {
        send(404, "Not found");
        return;
      }
      if (
        request.headers.origin !== origin ||
        !/^application\/x-www-form-urlencoded(?:;\s*charset=UTF-8)?$/i.test(
          request.headers["content-type"] ?? "",
        )
      ) {
        send(403, "Use the local preview form.");
        return;
      }
      busy = true;
      try {
        const form = await readForm(request);
        const id = form.get("bookingId");
        const replayingReceipt = receipt?.bookingId === id;
        const selected = listed.find((row) => row.bookingId === id);
        if (
          form.size !== 3 ||
          form.get("nonce") !== nonce ||
          !form.has("bookingVersion") ||
          !id ||
          !uuid.test(id)
        ) {
          send(403, "Select a pending request from the local preview.");
          return;
        }
        if (rejectedIntent) {
          send(503, cleanupPage());
          return;
        }
        if ((pending && pending !== id) || (!replayingReceipt && !selected)) {
          send(403, "Select a pending request from the local preview.");
          return;
        }
        const expectedVersion = (replayingReceipt ? receipt : selected)
          .bookingVersion;
        if (form.get("bookingVersion") !== String(expectedVersion)) {
          send(
            409,
            replayingReceipt
              ? sentPage()
              : render(
                  listed,
                  nonce,
                  "Request details changed. Review the current request before continuing.",
                  pending,
                ),
          );
          return;
        }
        if (replayingReceipt) {
          send(200, sentPage());
          return;
        }
        if (!pending) {
          try {
            await journal.save(selected);
          } catch {
            send(
              503,
              render(
                listed,
                nonce,
                "Could not save the test offer locally. Try again.",
              ),
            );
            return;
          }
          pending = id;
        }
        try {
          client.restoreSelection(selected);
          const { offerId } = await client.offer(id);
          const verified = { ...selected, offerId };
          await journal.recordSent(verified);
          receipt = verified;
          pending = null;
          listed = [];
          // The verified receipt takes precedence even if the old intent
          // cannot be removed. The disposable runner cleans up both files.
          try {
            await journal.clear();
          } catch {
            globalThis.console.warn(
              "Could not clear the disposable offer intent.",
            );
          }
          send(200, sentPage());
        } catch (error) {
          if (error instanceof FounderOfferUnavailable) {
            pending = null;
            listed = listed.filter((row) => row.bookingId !== id);
            rejectedIntent = true;
            if (await clearRejectedIntent()) {
              send(
                409,
                render(
                  listed,
                  nonce,
                  "Test offer not sent. Refresh the queue.",
                ),
              );
            } else {
              send(503, cleanupPage());
            }
          } else {
            send(
              503,
              render(
                listed,
                nonce,
                "Offer result unverified. Retry the same test offer.",
                pending,
              ),
            );
          }
        }
      } finally {
        finishRequest();
      }
    })().catch(() => send(400, "Invalid preview request."));
  });
  server.once("close", () => {
    closed = true;
    if (!busy) release();
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = "http://127.0.0.1:" + server.address().port;
  return { server, origin, accessCode };
}
