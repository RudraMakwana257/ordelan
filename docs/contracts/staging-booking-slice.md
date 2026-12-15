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

Return stable contract errors with a request ID. Missing session: `401`; wrong role: `403`; missing or inaccessible quote/booking: `404`. Stale or expired quote, disallowed slot, admission full and reuse of an idempotency key with a different request body: distinct `409` codes. Malformed requests: `400`. Indeterminate identity/storage: `503`; never fall back to a demo principal. Supply no live area, quote, partner, address or availability data.

Start with only owner-scoped read and quote/request transitions, not generic booking edits. Register routes only in the approved isolated composition behind the authoritative identity adapter. The default local entry remains unchanged until configuration and grants are reviewed. No production auth flag, real identity, provider work or staging deployment is implied.

## Persistence and handoff

- One migration/contract owner. Store quote owner/version/expiry and a booking price and time snapshot with integer paise and `INR`. State begins as `REQUESTED` with version 1. No real location or payment information.
- Booking creation atomically validates the server quote, claims shared admission, writes booking, writes the scoped idempotency result and appends `BookingRequested`. An identical retry returns the same booking ID; competing same-key/different-body requests cannot both write. Recheck expiry after waiting on locks. Record no assignment or reservation at this point.
- The follow-up dispatch contract must add a founder-authorized queue and typed offer creation, an intended-partner scoped offer read/accept, and the transition to `ASSIGNED` with a valid reservation. It uses the same booking ID and enforces generation, expiry, eligibility and no overlapping reservations in one transaction. Releases and expiry follow the canonical admission model. Do not implement those endpoint shapes in the quote/request PR.
- Once the owner-scoped read exists, the Customer app can show requested and confirmed separately; the Partner app and admin queue consume their own scoped projections. An interrupted update must reread authoritative state rather than assuming success.

## Approval and verification

Confirm the three HTTP projections, server-only synthetic slot fixture and admission/storage boundary above before the first implementation PR. Complete identity wiring with approved trusted state and a restricted database role; no client role claims or privileged database credentials in apps. Generate the OpenAPI schema and SDK from the implementation. Exercise real isolated PostgreSQL for same-key retry, altered-body conflict, expiry, no-capacity and ownership boundaries. Demonstrate one booking can be reopened by its owner and that the later intended partner's acceptance changes that same ID only after commit. No customer invitation or live release follows from passing the synthetic milestone.
