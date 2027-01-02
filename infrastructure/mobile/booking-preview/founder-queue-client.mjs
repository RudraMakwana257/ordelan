import { URL } from "node:url";

// For callers that already own the private signed disposable runner session.
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const jwt = /^[\w-]+\.[\w-]+\.[\w-]+$/;
// Match the bookingVersion bound in the staging dispatch wire contract.
const maxBookingVersion = 2_147_483_647;
const time = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function queueItem(row) {
  if (
    !row ||
    typeof row.bookingId !== "string" ||
    !uuid.test(row.bookingId) ||
    !Number.isSafeInteger(row.bookingVersion) ||
    row.bookingVersion < 1 ||
    row.bookingVersion > maxBookingVersion ||
    !time(row.startAt) ||
    !time(row.endAt) ||
    !time(row.confirmationDeadline) ||
    row.confirmationDeadline >= row.startAt ||
    row.startAt >= row.endAt
  )
    throw new Error("Invalid synthetic booking");
  return {
    bookingId: row.bookingId,
    bookingVersion: row.bookingVersion,
    startAt: row.startAt,
    endAt: row.endAt,
    confirmationDeadline: row.confirmationDeadline,
  };
}

export class FounderOfferUnavailable extends Error {}

export function createFounderQueueClient(
  { origin: endpoint, founder, partnerId },
  fetchRequest = globalThis.fetch,
) {
  const origin = new URL(endpoint);
  if (
    origin.origin !== endpoint ||
    origin.protocol !== "https:" ||
    origin.hostname !== "127.0.0.1" ||
    !origin.port ||
    !jwt.test(founder) ||
    !uuid.test(partnerId)
  )
    throw new Error("Invalid disposable founder session");

  async function request(path, status, input, key) {
    const url = origin.origin + path;
    const response = await fetchRequest(url, {
      method: input ? "POST" : "GET",
      signal: globalThis.AbortSignal.timeout(10_000),
      redirect: "error",
      credentials: "omit",
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + founder,
        ...(input
          ? { "Content-Type": "application/json", "Idempotency-Key": key }
          : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
    if (response.redirected || (response.url && response.url !== url))
      throw new Error("Synthetic dispatch endpoint was not verified");
    if (input && response.status === 409) {
      const error = (await response.json())?.error;
      // The preview clears its saved intent only for a complete dispatch error.
      if (
        typeof error?.requestId === "string" &&
        error.requestId.trim().length > 0 &&
        typeof error.message === "string" &&
        error.message.trim().length > 0 &&
        ["BOOKING_CONFLICT", "PARTNER_UNAVAILABLE"].includes(error.code)
      )
        throw new FounderOfferUnavailable(
          "The test offer is no longer available",
        );
    }
    if (response.status !== status)
      throw new Error("Synthetic dispatch request was not verified");
    return response.json();
  }

  let displayed = new Map();
  let revision = 0;
  async function list() {
    const current = ++revision;
    displayed = new Map();
    const payload = await request("/v1/admin/bookings/pending", 200);
    const rows = payload?.requests;
    if (!Array.isArray(rows) || rows.length > 20)
      throw new Error("Invalid pending requests");
    const parsed = new Map();
    for (const row of rows) {
      const selected = queueItem(row);
      if (parsed.has(selected.bookingId))
        throw new Error("Duplicate synthetic booking");
      parsed.set(selected.bookingId, selected);
    }
    if (revision !== current)
      throw new Error("Queue has already been refreshed");
    displayed = parsed;
    return [...displayed.values()].map((row) => ({ ...row }));
  }

  async function offer(bookingId) {
    const selected = displayed.get(bookingId);
    if (!selected) throw new Error("Select a pending synthetic request first");
    const reply = await request(
      "/v1/admin/bookings/" + selected.bookingId + "/offers",
      201,
      { bookingVersion: selected.bookingVersion, partnerId },
      "founder-queue-" + selected.bookingId + "-" + selected.bookingVersion,
    );
    if (
      !reply ||
      typeof reply.id !== "string" ||
      !uuid.test(reply.id) ||
      reply.bookingId !== selected.bookingId ||
      reply.partnerId !== partnerId ||
      reply.version !== 1 ||
      reply.status !== "OPEN" ||
      !time(reply.expiresAt) ||
      reply.expiresAt !== selected.confirmationDeadline
    )
      throw new Error(
        "The test offer was not verified; retry the same request",
      );
    if (displayed.get(bookingId)?.bookingVersion === selected.bookingVersion)
      displayed.delete(bookingId);
    return { offerId: reply.id, bookingId };
  }

  // Only the private runner's journal may restore a prior explicit selection.
  function restoreSelection(saved) {
    const selected = queueItem(saved);
    displayed.set(selected.bookingId, selected);
    return { ...selected };
  }

  return { list, offer, restoreSelection };
}
