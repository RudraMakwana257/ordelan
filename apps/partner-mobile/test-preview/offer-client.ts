// Only the disposable Partner entry imports this module.
import {
  executionKey,
  executionVersions,
  isExecutionStatus,
  partnerAction,
} from "@ordelan/ui-mobile/execution-preview";
import type { operations } from "../../../packages/api-client/src/staging-booking";

type ListOperation = operations["list"];
type AcceptOperation = operations["accept"];
export type Offer =
  ListOperation["responses"][200]["content"]["application/json"]["offers"][number];
export type OfferReceipt =
  AcceptOperation["responses"][200]["content"]["application/json"];
type ListJobsOperation = operations["listExecutionJobs"];
export type ExecutionJob =
  ListJobsOperation["responses"][200]["content"]["application/json"]["jobs"][number];
export interface PartnerExecutionClient {
  listJobs(): Promise<ExecutionJob | null>;
  advanceJob(job: ExecutionJob): Promise<void>;
}
type AcceptInput =
  AcceptOperation["requestBody"]["content"]["application/json"];

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const keyPattern = /^[A-Za-z0-9_-]{1,128}$/;
const jwt = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const deadlineMs = 12_000;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function instant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const utc = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z$/.exec(value);
  if (!utc) return false;

  // Reject calendar and hour rollover without losing valid wire precision.
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().startsWith(utc[1] + ".")
  );
}

function precedes(left: string, right: string): boolean {
  // The timestamps are validated UTC values. Compare fractional digits
  // directly because Date truncates precision beyond milliseconds.
  const [leftSecond = "", leftFraction = ""] = left.slice(0, -1).split(".");
  const [rightSecond = "", rightFraction = ""] = right.slice(0, -1).split(".");
  if (leftSecond !== rightSecond) return leftSecond < rightSecond;
  const width = Math.max(leftFraction.length, rightFraction.length);
  return leftFraction.padEnd(width, "0") < rightFraction.padEnd(width, "0");
}

export class OfferReadDenied extends Error {}
export class PartnerJobReadUnavailable extends Error {}
export class OfferNoLongerOpen extends Error {}

export interface OfferClient {
  list(): Promise<Offer | null>;
  accept(offer: Offer, key: string): Promise<OfferReceipt>;
}

export function createOfferClient(
  options: { origin: string; bearer: string; serviceId: string },
  fetchRequest: typeof fetch,
): OfferClient & PartnerExecutionClient {
  const origin = new URL(options.origin);
  if (
    origin.protocol !== "https:" ||
    origin.hostname !== "127.0.0.1" ||
    !origin.port ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    !jwt.test(options.bearer) ||
    !uuid.test(options.serviceId)
  ) {
    throw new Error("Invalid disposable Partner session");
  }
  const serviceId = options.serviceId.toLowerCase();
  const bearer = options.bearer;

  async function request(
    path: string,
    write?: { input: AcceptInput | { bookingVersion: number }; key: string },
  ): Promise<unknown> {
    const url = new URL(path, origin).href;
    const isJobRead = !write && path === "/v1/partners/me/jobs";
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          isJobRead
            ? new PartnerJobReadUnavailable("Test job read timed out")
            : new Error("Test offer request timed out"),
        );
        abort.abort();
      }, deadlineMs);
    });
    try {
      return await Promise.race([exchange(), deadline]);
    } finally {
      clearTimeout(timer);
    }

    async function exchange(): Promise<unknown> {
      const init: RequestInit = {
        method: write ? "POST" : "GET",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + bearer,
          ...(write
            ? {
                "Content-Type": "application/json",
                "Idempotency-Key": write.key,
              }
            : {}),
        },
        ...(write ? { body: JSON.stringify(write.input) } : {}),
        credentials: "omit",
        redirect: "error",
        signal: abort.signal,
      };
      let response: Response;
      try {
        response = await fetchRequest(url, init);
      } catch (cause) {
        if (!isJobRead) throw cause;
        throw new PartnerJobReadUnavailable("Test job read unavailable", {
          cause,
        });
      }
      if (response.redirected || (response.url && response.url !== url))
        throw new Error("Unexpected test offer endpoint");
      if (!write && (response.status === 401 || response.status === 403))
        throw new OfferReadDenied("Test offer session denied");
      if (isJobRead) {
        if ([500, 502, 503, 504].includes(response.status))
          throw new PartnerJobReadUnavailable("Test job read unavailable");
        if (response.status !== 200)
          throw new Error("Test job outcome unavailable");
        let text: string;
        try {
          text = await response.text();
        } catch (cause) {
          throw new PartnerJobReadUnavailable("Test job read unavailable", {
            cause,
          });
        }
        // An invalid JSON or wire payload is not an offline snapshot.
        return JSON.parse(text);
      }
      const data: unknown = await response.json();
      if (response.status === 200) return data;
      if (
        write &&
        response.status === 409 &&
        record(data) &&
        record(data.error) &&
        data.error.code === "OFFER_CONFLICT" &&
        typeof data.error.message === "string" &&
        data.error.message.trim().length > 0 &&
        typeof data.error.requestId === "string" &&
        data.error.requestId.trim().length > 0
      )
        throw new OfferNoLongerOpen("The test offer is no longer open");
      throw new Error("Test offer response unavailable");
    }
  }

  return {
    async listJobs() {
      const data = await request("/v1/partners/me/jobs");
      if (!record(data) || !Array.isArray(data.jobs) || data.jobs.length > 1)
        throw new Error("Invalid test job list");
      if (data.jobs.length === 0) return null;
      const row: unknown = data.jobs[0];
      if (
        !record(row) ||
        typeof row.bookingId !== "string" ||
        !uuid.test(row.bookingId) ||
        !isExecutionStatus(row.status) ||
        row.version !== executionVersions[row.status] ||
        row.serviceId !== serviceId ||
        !instant(row.startAt) ||
        !instant(row.endAt) ||
        !precedes(row.startAt, row.endAt)
      )
        throw new Error("Invalid test visit");
      return {
        bookingId: row.bookingId.toLowerCase(),
        version: executionVersions[row.status],
        status: row.status,
        serviceId,
        startAt: row.startAt,
        endAt: row.endAt,
      };
    },
    async advanceJob(job) {
      const action = partnerAction(job.status);
      if (
        !action ||
        !uuid.test(job.bookingId) ||
        job.version !== executionVersions[job.status] ||
        job.serviceId !== serviceId
      )
        throw new Error("Invalid test execution intent");
      const data = await request(`/v1/bookings/${job.bookingId}/${action}`, {
        key: executionKey(job.bookingId, job.version),
        input: { bookingVersion: job.version },
      });
      if (
        !record(data) ||
        data.bookingId !== job.bookingId ||
        !isExecutionStatus(data.status) ||
        data.version !== job.version + 1 ||
        data.version !== executionVersions[data.status]
      )
        throw new Error("Invalid test execution receipt");
    },
    async list() {
      const data = await request("/v1/partners/me/offers");
      if (
        !record(data) ||
        !Array.isArray(data.offers) ||
        data.offers.length > 1
      )
        throw new Error("Invalid test inbox");
      if (data.offers.length === 0) return null;
      const row: unknown = data.offers[0];
      if (
        !record(row) ||
        typeof row.id !== "string" ||
        !uuid.test(row.id) ||
        typeof row.bookingId !== "string" ||
        !uuid.test(row.bookingId) ||
        typeof row.version !== "number" ||
        !Number.isSafeInteger(row.version) ||
        row.version < 1 ||
        row.version >= 2_147_483_647 ||
        row.status !== "OPEN" ||
        row.serviceId !== serviceId ||
        !instant(row.expiresAt) ||
        !instant(row.startAt) ||
        !instant(row.endAt) ||
        precedes(row.startAt, row.expiresAt) ||
        !precedes(row.startAt, row.endAt)
      )
        throw new Error("Invalid synthetic test offer");
      return {
        id: row.id.toLowerCase(),
        bookingId: row.bookingId.toLowerCase(),
        serviceId,
        version: row.version,
        status: row.status,
        expiresAt: row.expiresAt,
        startAt: row.startAt,
        endAt: row.endAt,
      };
    },
    async accept(offer, key) {
      if (
        !uuid.test(offer.id) ||
        !keyPattern.test(key) ||
        !instant(offer.expiresAt)
      )
        throw new Error("Invalid test acceptance intent");
      const data = await request("/v1/offers/" + offer.id + "/accept", {
        key,
        input: { offerVersion: offer.version },
      });
      if (
        !record(data) ||
        data.id !== offer.id ||
        data.bookingId !== offer.bookingId ||
        data.status !== "ACCEPTED" ||
        data.version !== offer.version + 1 ||
        !instant(data.acceptedAt) ||
        !precedes(data.acceptedAt, offer.expiresAt)
      )
        throw new Error("Invalid test acceptance receipt");
      return {
        id: data.id,
        bookingId: data.bookingId,
        version: data.version,
        status: data.status,
        acceptedAt: data.acceptedAt,
      };
    },
  };
}
