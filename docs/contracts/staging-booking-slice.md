# First connected booking in staging — contract proposal

**Approval requested; not a live policy, accepted schema, or release.** This implements a subset of the [canonical contracts](../contracts.md), consistent with the [delivery gates](../plan.md) and [synthetic Gate A fixture](../operations/gate-a-desk-review.md). Acceptance: T02, T03, T06 and T07. The native Customer screens are a separate increment. Do not implement these HTTP schemas or migrations until their approval and the applicable gate prerequisites.

## First acceptance milestone

A synthetic customer chooses one scheduled cabinet hinge visit from Home, submits one request, and can reopen that booking by its ID. The founder assigns that same request to a synthetic eligible partner; only that partner can accept. The customer sees “confirmed” only once the acceptance and reservation are committed. Neither a tap, a timeout, a push notification, nor the presence of an offer constitutes confirmation. Scope excludes execution/completion, extra work, cancellation policy, payment, real notifications, and external support. They remain required separately for first-user release.

## First implementation PR: quote and requested booking

Endpoints use the existing `/v1` prefix and verified customer session. All IDs are opaque UUIDs; timestamps are UTC ISO 8601. The actor comes from the verified session, never a client-supplied identifier.

| Operation              | Request                                                                                                                                                  | Successful response                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/quotes`      | `{serviceId, slotId}`. The slot ID references a server-owned synthetic slot in this staging slice; the customer cannot set the time, duration or amount. | `201 {id, version, serviceId, startAt, endAt, pricePaise, currency, expiresAt}`. Quote belongs to the caller. A quote is not a reservation.                               |
| `POST /v1/bookings`    | `Idempotency-Key` header plus `{quoteId, quoteVersion}`. Admission, price, slot and cutoff come from the server quote and current policy.                | `201 {id, version, status, serviceId, startAt, endAt, pricePaise, currency, confirmationDeadline}` with status `REQUESTED`. No partner or exact address in this response. |
| `GET /v1/bookings/:id` | Owner-scoped read by booking ID.                                                                                                                         | `200` with the same projection and current authoritative status/version. Do not expose other users’ bookings or offer data.                                               |

### Synthetic slot input

For this slice only, the isolated API seed and opted-in Customer build use the same checked-in synthetic fixture. It supplies the service ID `10000000-0000-4000-8000-000000000001`, slot ID `20000000-0000-4000-8000-000000000001`, and a human-readable 10:00–10:30 IST visit label for the seeded test day. The isolated runner seeds both sides for the same test day before launch; the app offers only this slot and passes the two IDs verbatim. These IDs are not permissions. The API rejects unseeded or unavailable pairs and supplies the authoritative times, duration and price. A general `GET /v1/slots` or public availability feed is outside this slice.

### Wire schema

The listed keys are all required and non-null. Request JSON objects reject extra keys. `Idempotency-Key` is required on `POST /v1/bookings`: 1–128 ASCII characters from `[A-Za-z0-9_-]`, scoped to the verified actor and this operation; a same-payload replay returns the saved `201` response, while GET returns current state. The GET ID is a path parameter; there is no GET request body.

| Field                                                   | JSON type and limits                                                                                                                                                 |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `serviceId`, `slotId`, `quoteId`                  | Non-null UUID string; `id` is the operation's quote or booking ID.                                                                                                   |
| `version`, `quoteVersion`                               | Integer from 1 through 2147483647.                                                                                                                                   |
| `startAt`, `endAt`, `expiresAt`, `confirmationDeadline` | UTC RFC 3339 string ending in `Z`, with seconds and optional fractional seconds. `startAt < endAt`; for this fixture `confirmationDeadline < startAt`.               |
| `pricePaise`                                            | Base-10 nonnegative integer encoded as a JSON string, no leading zero except `"0"`, from `"0"` through `"9223372036854775807"` inclusive.                            |
| `currency`                                              | String literal `"INR"`.                                                                                                                                              |
| `status`                                                | String literal `"REQUESTED"` in the first implementation, on create and read. A follow-up contract must extend the read enum before exposing dispatch or assignment. |

For example, given a seeded visit on 2030-01-02 and the fixture IDs above, a successful quote response could be:

```json
{
  "id": "30000000-0000-4000-8000-000000000001",
  "version": 1,
  "serviceId": "10000000-0000-4000-8000-000000000001",
  "startAt": "2030-01-02T04:30:00Z",
  "endAt": "2030-01-02T05:00:00Z",
  "pricePaise": "60000",
  "currency": "INR",
  "expiresAt": "2030-01-02T02:05:00Z"
}
```

With that response, send `{ "quoteId": "30000000-0000-4000-8000-000000000001", "quoteVersion": 1 }` and `Idempotency-Key: demo-hinge-01` to create a booking. A successful `201`, and then an owner `200` before any later dispatch, could return:

```json
{
  "id": "40000000-0000-4000-8000-000000000001",
  "version": 1,
  "status": "REQUESTED",
  "serviceId": "10000000-0000-4000-8000-000000000001",
  "startAt": "2030-01-02T04:30:00Z",
  "endAt": "2030-01-02T05:00:00Z",
  "pricePaise": "60000",
  "currency": "INR",
  "confirmationDeadline": "2030-01-02T03:30:00Z"
}
```

### Errors

Error JSON is `{ "error": { "code": string, "message": string, "requestId": string } }`. All three are required nonempty strings, without private details. Use the stable code, not the message, for localized UI. Never fall back to a demo principal. Supply no live area, quote, partner, address or availability data.

| HTTP status | `error.code`           | Condition                                                                |
| ----------- | ---------------------- | ------------------------------------------------------------------------ |
| `400`       | `INVALID_REQUEST`      | Malformed body, path ID or idempotency key.                              |
| `401`       | `UNAUTHENTICATED`      | Missing or invalid verified session.                                     |
| `403`       | `FORBIDDEN`            | Verified caller lacks the Customer role.                                 |
| `404`       | `NOT_FOUND`            | Missing or inaccessible quote or booking.                                |
| `409`       | `QUOTE_STALE`          | Quote version changed or the quote expired.                              |
| `409`       | `SLOT_UNAVAILABLE`     | Pair not offered, timing or deadline invalid, or the slot was withdrawn. |
| `409`       | `ADMISSION_FULL`       | The shared pool has no remaining capacity.                               |
| `409`       | `IDEMPOTENCY_CONFLICT` | Same actor and operation reused the key with a different body.           |
| `503`       | `SERVICE_UNAVAILABLE`  | Identity or storage state cannot be determined.                          |

At the HTTP boundary, an oversized POST body or unsupported media type can be rejected before route authentication or business validation. Preserve the transport status, `413` or `415` respectively, and use the same `INVALID_REQUEST` code and request ID envelope. These are not booking outcomes, and no application command runs for either response.

Start with only owner-scoped read and quote/request transitions, not generic booking edits. Register routes only in the approved isolated composition behind the authoritative identity adapter. The default local entry remains unchanged until configuration and grants are reviewed. No production auth flag, real identity, provider work or staging deployment is implied.

## Persistence and handoff

- One migration/contract owner. Store quote owner/version/expiry and a booking price and time snapshot with integer paise and `INR`. State begins as `REQUESTED` with version 1. No real location or payment information.
- Booking creation atomically validates the server quote, claims shared admission, writes booking, writes the scoped idempotency result and appends `BookingRequested`. An identical retry returns the same booking ID; competing same-key/different-body requests cannot both write. Recheck expiry after waiting on locks. Record no assignment or reservation at this point.
- The follow-up dispatch contract must add a founder-authorized queue and typed offer creation, an intended-partner scoped offer read/accept, and the transition to `ASSIGNED` with a valid reservation. It uses the same booking ID and enforces generation, expiry, eligibility and no overlapping reservations in one transaction. Releases and expiry follow the canonical admission model. Do not implement those endpoint shapes in the quote/request PR.
- Once the owner-scoped read exists, the Customer app can show requested and confirmed separately; the Partner app and admin queue consume their own scoped projections. An interrupted update must reread authoritative state rather than assuming success.

## Approval and verification

Confirm the three HTTP projections, server-only synthetic slot fixture and admission/storage boundary above before the first implementation PR. Complete identity wiring with approved trusted state and a restricted database role; no client role claims or privileged database credentials in apps. Generate the OpenAPI schema and SDK from the implementation. Exercise real isolated PostgreSQL for same-key retry, altered-body conflict, expiry, no-capacity and ownership boundaries. Demonstrate one booking can be reopened by its owner and that the later intended partner's acceptance changes that same ID only after commit. No customer invitation or live release follows from passing the synthetic milestone.
