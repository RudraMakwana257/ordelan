import type { operations } from "@ordelan/api-client/staging-booking";
import {
  executionKey,
  executionVersions,
  isExecutionStatus,
} from "@ordelan/ui-mobile/execution-preview";

type QuoteOperation = operations["createStagingQuote"];
type RequestOperation = operations["createStagingBooking"];
type ReadOperation = operations["readStagingBooking"];
export type StagingQuoteInput =
  QuoteOperation["requestBody"]["content"]["application/json"];
type BookingInput =
  RequestOperation["requestBody"]["content"]["application/json"];
export type StagingQuote =
  QuoteOperation["responses"][201]["content"]["application/json"];
export type StagingBookingReceipt =
  RequestOperation["responses"][201]["content"]["application/json"];
export type StagingBooking =
  ReadOperation["responses"][200]["content"]["application/json"];

export interface StagingBookingClient {
  quote(input: StagingQuoteInput): Promise<StagingQuote>;
  send(input: BookingInput, key: string): Promise<StagingBookingReceipt>;
  read(id: string): Promise<StagingBooking>;
  confirmCompletion?(booking: StagingBooking): Promise<void>;
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const keyPattern = /^[A-Za-z0-9_-]{1,128}$/;
const requestTimeoutMs = 12_000;
const definitive = {
  QUOTE_STALE: 409,
  SLOT_UNAVAILABLE: 409,
  ADMISSION_FULL: 409,
} as const;

export class StagingBookingRejected extends Error {
  readonly reason: keyof typeof definitive;
  constructor(reason: keyof typeof definitive) {
    super(reason);
    this.reason = reason;
  }
}

export class StagingBookingReadUnavailable extends Error {}

function isRecord(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function validTime(x: unknown): x is string {
  if (typeof x !== "string") return false;
  const utc = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z$/.exec(x);
  if (!utc) return false;

  // Date can normalize impossible dates and hour 24 to another day.
  const date = new Date(x);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().startsWith(utc[1] + ".")
  );
}

function precedes(left: string, right: string): boolean {
  // Both inputs are validated UTC timestamps. Date would truncate their
  // fractional seconds to millisecond precision.
  const [leftSecond = "", leftFraction = ""] = left.slice(0, -1).split(".");
  const [rightSecond = "", rightFraction = ""] = right.slice(0, -1).split(".");
  if (leftSecond !== rightSecond) return leftSecond < rightSecond;
  const width = Math.max(leftFraction.length, rightFraction.length);
  return leftFraction.padEnd(width, "0") < rightFraction.padEnd(width, "0");
}

function validPrice(x: unknown): x is string {
  return (
    typeof x === "string" &&
    /^(0|[1-9][0-9]{0,18})$/.test(x) &&
    BigInt(x) <= 9_223_372_036_854_775_807n
  );
}

function parseVisit(x: unknown) {
  if (
    !isRecord(x) ||
    typeof x.id !== "string" ||
    !uuid.test(x.id) ||
    typeof x.serviceId !== "string" ||
    !uuid.test(x.serviceId) ||
    typeof x.version !== "number" ||
    !Number.isInteger(x.version) ||
    x.version < 1 ||
    x.version > 2_147_483_647 ||
    x.currency !== "INR" ||
    !validPrice(x.pricePaise) ||
    !validTime(x.startAt) ||
    !validTime(x.endAt) ||
    !precedes(x.startAt, x.endAt)
  ) {
    throw new Error("Invalid test booking response");
  }
  return {
    id: x.id.toLowerCase(),
    serviceId: x.serviceId.toLowerCase(),
    version: x.version,
    currency: x.currency,
    pricePaise: x.pricePaise,
    startAt: x.startAt,
    endAt: x.endAt,
  } as const;
}

/** Constructed only by an isolated runner using its own trusted signed session. */
export function createStagingBookingClient({
  origin,
  getAccessToken,
  fetchRequest,
  executionEnabled = false,
}: {
  origin: string;
  getAccessToken: () => Promise<string | null>;
  fetchRequest: typeof fetch;
  executionEnabled?: boolean;
}): StagingBookingClient {
  const base = new URL(origin);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    !["localhost", "127.0.0.1", "10.0.2.2"].includes(base.hostname)
  ) {
    throw new Error(
      "Booking test API must use an explicitly trusted local HTTPS origin",
    );
  }

  async function request(
    path: string,
    success: 200 | 201,
    body?: unknown,
    key?: string,
  ): Promise<unknown> {
    const isStatusRead = body === undefined;
    // The caller's intent must survive an asynchronous session lookup intact.
    const requestBody = isStatusRead ? undefined : JSON.stringify(body);
    const controller = new AbortController();
    let statusReadStarted = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        reject(
          statusReadStarted
            ? new StagingBookingReadUnavailable(
                "Test booking request timed out",
              )
            : new Error("Test booking request timed out"),
        );
        controller.abort();
      }, requestTimeoutMs);
    });
    try {
      return await Promise.race([readResponse(), deadline]);
    } finally {
      clearTimeout(timeout);
    }

    async function readResponse(): Promise<unknown> {
      const token = await getAccessToken();
      if (controller.signal.aborted) return;
      if (!token || !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))
        throw new Error("No usable isolated customer session");
      const url = new URL(path, base).href;
      statusReadStarted = isStatusRead;
      let response: Response;
      try {
        response = await fetchRequest(url, {
          method: isStatusRead ? "GET" : "POST",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            ...(key === undefined ? {} : { "Idempotency-Key": key }),
          },
          ...(requestBody === undefined ? {} : { body: requestBody }),
          signal: controller.signal,
          redirect: "error",
          credentials: "omit",
        });
      } catch (cause) {
        if (!isStatusRead) throw cause;
        throw new StagingBookingReadUnavailable(
          "Test booking status is temporarily unavailable",
          { cause },
        );
      }
      if (response.redirected || (response.url && response.url !== url))
        throw new Error("Unexpected test booking endpoint");
      if (isStatusRead && response.status !== success) {
        if ([500, 502, 503, 504].includes(response.status))
          throw new StagingBookingReadUnavailable(
            "Test booking status is temporarily unavailable",
          );
        throw new Error("Test booking outcome is not available");
      }
      let data: unknown;
      if (isStatusRead) {
        let text: string;
        try {
          text = await response.text();
        } catch (cause) {
          throw new StagingBookingReadUnavailable(
            "Test booking status is temporarily unavailable",
            { cause },
          );
        }
        data = JSON.parse(text);
      } else {
        data = await response.json();
      }
      if (response.status === success) return data;
      const error =
        isRecord(data) && isRecord(data.error) ? data.error : undefined;
      const code = error?.code;
      if (
        key &&
        typeof error?.requestId === "string" &&
        error.requestId.trim().length > 0 &&
        typeof error.message === "string" &&
        error.message.trim().length > 0 &&
        (code === "QUOTE_STALE" ||
          code === "SLOT_UNAVAILABLE" ||
          code === "ADMISSION_FULL") &&
        response.status === definitive[code]
      ) {
        throw new StagingBookingRejected(code);
      }
      throw new Error("Test booking outcome is not available");
    }
  }
  function parseStatus(data: unknown): StagingBooking {
    const visit = parseVisit(data);
    if (
      !isRecord(data) ||
      !(
        (data.status === "REQUESTED" && visit.version === 1) ||
        (data.status === "ASSIGNED" && visit.version === 2) ||
        (executionEnabled &&
          isExecutionStatus(data.status) &&
          executionVersions[data.status] === visit.version)
      ) ||
      !validTime(data.confirmationDeadline) ||
      !precedes(data.confirmationDeadline, visit.startAt)
    )
      throw new Error("Invalid test booking status");
    return {
      ...visit,
      status: data.status,
      confirmationDeadline: data.confirmationDeadline,
    };
  }

  return {
    ...(executionEnabled
      ? {
          async confirmCompletion({ id, status, version }: StagingBooking) {
            if (
              !uuid.test(id) ||
              status !== "AWAITING_CONFIRMATION" ||
              version !== executionVersions.AWAITING_CONFIRMATION
            )
              throw new Error("Invalid test completion intent");
            const data = await request(
              `/v1/bookings/${id}/confirm-completion`,
              200,
              { bookingVersion: version },
              executionKey(id, version),
            );
            if (
              !isRecord(data) ||
              data.bookingId !== id ||
              data.status !== "COMPLETED" ||
              data.version !== executionVersions.COMPLETED
            )
              throw new Error("Invalid test completion receipt");
          },
        }
      : {}),
    async quote(input) {
      const serviceId = input.serviceId.toLowerCase();
      const data = await request("/v1/quotes", 201, input);
      const visit = parseVisit(data);
      if (
        !isRecord(data) ||
        !validTime(data.expiresAt) ||
        visit.serviceId !== serviceId ||
        !precedes(data.expiresAt, visit.startAt)
      )
        throw new Error("Invalid test quote");
      return { ...visit, expiresAt: data.expiresAt };
    },
    async send(input, key) {
      if (!keyPattern.test(key)) throw new Error("Invalid test request key");
      const data = await request("/v1/bookings", 201, input, key);
      if (!isRecord(data) || data.status !== "REQUESTED" || data.version !== 1)
        throw new Error("Invalid requested booking");
      const status = parseStatus(data);
      return { ...status, status: "REQUESTED" };
    },
    async read(id) {
      if (!uuid.test(id)) throw new Error("Invalid test booking ID");
      const canonicalId = id.toLowerCase();
      const booking = parseStatus(
        await request(`/v1/bookings/${canonicalId}`, 200),
      );
      if (booking.id !== canonicalId)
        throw new Error("Test booking ID did not match");
      return booking;
    },
  };
}
