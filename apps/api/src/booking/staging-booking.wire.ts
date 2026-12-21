import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type SchemaObject = ApiResponseSchemaHost["schema"];
import {
  BookingFailure,
  bookingErrors,
  executionStatuses,
} from "./staging-booking.port.js";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const parserErrorMessages = {
  413: "Request body is too large",
  415: "Request content type is not supported",
} as const;

export function isTransportRejection(
  status: unknown,
): status is keyof typeof parserErrorMessages {
  return status === 413 || status === 415;
}

export const keyPattern = /^[A-Za-z0-9_-]{1,128}$/;
const uuid: SchemaObject = { type: "string", format: "uuid" };
const version = {
  type: "integer",
  minimum: 1,
  maximum: 2_147_483_647,
} as const;
const utc: SchemaObject = {
  type: "string",
  format: "date-time",
  pattern: "Z$",
};

function object(properties: Record<string, SchemaObject>): SchemaObject {
  return {
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  };
}

export const quoteRequest = object({ serviceId: uuid, slotId: uuid });
export const bookingRequest = object({ quoteId: uuid, quoteVersion: version });
const visit = {
  id: uuid,
  version,
  serviceId: uuid,
  startAt: utc,
  endAt: utc,
  pricePaise: {
    type: "string",
    pattern: "^(0|[1-9][0-9]{0,18})$",
    description: "Integer paise, at most 9223372036854775807 inclusive",
  },
  currency: { type: "string", enum: ["INR"] },
};
export const quoteResponse = object({ ...visit, expiresAt: utc });
export const bookingResponse = object({
  ...visit,
  status: { type: "string", enum: ["REQUESTED"] },
  confirmationDeadline: utc,
});

export function errorResponse(
  status: number,
  errors: Record<string, readonly [number, string]> = bookingErrors,
) {
  const nonempty = { type: "string", minLength: 1 };
  return object({
    error: object({
      code: {
        ...nonempty,
        enum: isTransportRejection(status)
          ? ["INVALID_REQUEST"]
          : Object.entries(errors)
              .filter(([, [httpStatus]]) => httpStatus === status)
              .map(([code]) => code),
      },
      message: nonempty,
      requestId: nonempty,
    }),
  });
}

function record(value: unknown, schema: SchemaObject): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new BookingFailure("INVALID_REQUEST");
  const keys = Object.keys(value);
  if (
    keys.length !== schema.required?.length ||
    keys.some((key) => !schema.required?.includes(key))
  )
    throw new BookingFailure("INVALID_REQUEST");
  return { ...value };
}

export function parseId(value: unknown) {
  if (typeof value !== "string" || !uuidPattern.test(value))
    throw new BookingFailure("INVALID_REQUEST");
  return value.toLowerCase();
}

export function parseQuote(body: unknown) {
  const fields = record(body, quoteRequest);
  return {
    serviceId: parseId(fields.serviceId),
    slotId: parseId(fields.slotId),
  };
}

export function parseBooking(body: unknown, rawKey: unknown) {
  const fields = record(body, bookingRequest);
  const { quoteVersion } = fields;
  if (
    typeof rawKey !== "string" ||
    !keyPattern.test(rawKey) ||
    typeof quoteVersion !== "number" ||
    !Number.isInteger(quoteVersion) ||
    quoteVersion < version.minimum ||
    quoteVersion > version.maximum
  )
    throw new BookingFailure("INVALID_REQUEST");
  return {
    key: rawKey,
    input: { quoteId: parseId(fields.quoteId), quoteVersion },
  };
}

// The dispatch shapes are used only by the isolated synthetic composition.
// Keep the historical POST receipt's REQUESTED schema separate.
export const currentBookingResponse = object({
  ...visit,
  status: { type: "string", enum: ["REQUESTED", ...executionStatuses] },
  confirmationDeadline: utc,
});
export const createOfferRequest = object({
  partnerId: uuid,
  bookingVersion: version,
});
export const acceptOfferRequest = object({ offerVersion: version });
const offerIdentity = { id: uuid, bookingId: uuid, version };
const openOffer = {
  ...offerIdentity,
  status: { type: "string", enum: ["OPEN"] },
  expiresAt: utc,
};
export const createdOfferResponse = object({ ...openOffer, partnerId: uuid });
export const partnerOffersResponse = object({
  offers: {
    type: "array",
    maxItems: 1,
    items: object({ ...openOffer, serviceId: uuid, startAt: utc, endAt: utc }),
  },
});
export const acceptedOfferResponse = object({
  ...offerIdentity,
  status: { type: "string", enum: ["ACCEPTED"] },
  acceptedAt: utc,
});

function parseDispatchKey(raw: unknown) {
  if (typeof raw !== "string" || !keyPattern.test(raw))
    throw new BookingFailure("INVALID_REQUEST");
  return raw;
}
function parseDispatchVersion(raw: unknown) {
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < version.minimum ||
    raw > version.maximum
  )
    throw new BookingFailure("INVALID_REQUEST");
  return raw;
}
export function parseCreateOffer(
  bookingId: unknown,
  body: unknown,
  rawKey: unknown,
) {
  const fields = record(body, createOfferRequest);
  return {
    bookingId: parseId(bookingId),
    partnerId: parseId(fields.partnerId),
    bookingVersion: parseDispatchVersion(fields.bookingVersion),
    key: parseDispatchKey(rawKey),
  };
}
export function parseAcceptOffer(
  offerId: unknown,
  body: unknown,
  rawKey: unknown,
) {
  const fields = record(body, acceptOfferRequest);
  return {
    offerId: parseId(offerId),
    offerVersion: parseDispatchVersion(fields.offerVersion),
    key: parseDispatchKey(rawKey),
  };
}

// Separate operation receipts and Partner read projection for the opt-in fixture.
export const executionRequest = object({ bookingVersion: version });
const executionReceipt = {
  bookingId: uuid,
  version,
  status: { type: "string", enum: [...executionStatuses] },
};
export const executionResponse = object(executionReceipt);
export const partnerJobsResponse = object({
  jobs: {
    type: "array",
    maxItems: 1,
    items: object({
      ...executionReceipt,
      serviceId: uuid,
      startAt: utc,
      endAt: utc,
    }),
  },
});
export function parseExecutionCommand(
  bookingId: unknown,
  body: unknown,
  rawKey: unknown,
) {
  const fields = record(body, executionRequest);
  return {
    bookingId: parseId(bookingId),
    bookingVersion: parseDispatchVersion(fields.bookingVersion),
    key: parseDispatchKey(rawKey),
  };
}
