# Data model and API design — implementation contract proposal
## Data conventions
UUIDs; timestamptz UTC; integer paise with explicit INR; bounded integer arithmetic (bigint/decimal strings across JSON where needed); normalized phone/email where applicable. Version counters for mutable aggregates. Immutable snapshots for accepted quotes and commission. Never delete financial history via admin. FKs with explicit delete behavior, not blanket cascade. Separate private KYC and public profile projections. Each table has owner module and authorization tests. Initial SQL migrations and generated OpenAPI are implementation deliverables, not supplied executable artifacts.

| Owner | Tables and key fields / constraints |
|---|---|
| Identity | users(id,status), auth_identities(user_id,issuer,subject unique pair), user_roles(user_id,role_id), roles, permissions, role_permissions; explicit account linking with reauthentication |
| Customer | customer_profiles(user_id PK), addresses(id,user_id,point,formatted_address,deleted_at); scoped ownership |
| Partner | partner_profiles(user_id PK,status), partner_documents(partner_id,private_object_key,verification_state), skills, partner_skills(partner_id,skill_id,status), partner_zones, partner_guard(partner_id PK) |
| Geography | cities, service_zones(id,city_id,polygon,priority,status,version), zone_services(zone_id,service_id,enabled), area_requests(user_id,point/coarse_area,service_id,consent,status) |
| Catalogue | categories(id,parent_id,status), services(id,category_id,required_skill_id,duration,status), service_translations(service_id,locale,version,title,description), price_rules(service_id,zone_id,version,effective_at,type,amount) |
| Scheduling | working_hours(partner_id,weekday,local_start,end,timezone), availability_exceptions, reservations(partner_id,booking_id,slot tstzrange,active), exclusion on active overlapping ranges |
| Booking | bookings(customer_id,address_snapshot,service_id,state,version,dispatch_generation,slot,price_snapshot,commission_snapshot), booking_items, status_history, quotations(booking_id,version,status,expires_at,total), quotation_items |
| Dispatch | offers(booking_id,partner_id,generation,status,expires_at,score_snapshot), assignments(booking_id,partner_id,active), opportunity_events(demand_episode_id,partner_id,event_type,unique dedup key), dispatch_runs |
| Finance | payments(booking_id,provider,external_id unique within provider,amount,status), payment_events(provider,event_id unique pair), refunds(payment_id,amount,status,request_key), journal_entries(reference unique), journal_lines(entry_id,account_id,debit,credit), accounts, settlements(partner_id,period,status), settlement_items(unique journal obligation) |
| Support | tickets(actor_id,booking_id,priority,state,assignee_id,version), ticket_messages, evidence_objects, safety_incidents, safety_blocks |
| Communication | conversations(booking_id), messages(conversation_id,sender_id,client_message_id unique per sender), notifications(user_id,event_id,channel), device_tokens |
| Reviews | reviews(booking_id,author_id,target_id,rating,status,unique booking+author), review_reports |
| Platform | config_versions(key,scope,version,effective_at,value,status), feature_flags, audit_events, outbox_events(event_id,aggregate_id,sequence,payload,created_at), consumed_events(consumer,event_id unique), idempotency_records(actor,operation,key,request_hash,result,unique actor+operation+key), agent_runs, approvals |

Index FKs, booking(customer_id,created_at), assignments(partner_id,active), offers(partner_id,status,expires_at), tickets(priority,state,created_at), outbox pending and zone GiST. Query plans validated with realistic synthetic volume. Constraints: active assignment partial unique booking; active reservation exclusion; monetary nonnegative except explicit ledger adjustments; balanced posted journal via transaction-controlled posting; refund total not above captured; review uniqueness. Immutable posted entries corrected by reversing entries. Do not assume a cross-row CHECK can enforce balance: use controlled posting procedure/transaction plus reconciliation. Use `btree_gist` and PostGIS only after verifying managed DB extension support.

## State machines
Booking: REQUESTED → DISPATCHING → ASSIGNED → EN_ROUTE → ARRIVED → IN_PROGRESS → AWAITING_CONFIRMATION → COMPLETED. Pre-start cancel via policy; ASSIGNED/EN_ROUTE/ARRIVED may reenter DISPATCHING after approved release; no supply → UNFULFILLED or customer-approved alternate slot. In-progress issues create dispute and support workflow, no silent cancellation. Quotes separate DRAFT → PROPOSED → APPROVED/REJECTED/EXPIRED/SUPERSEDED. Offer: OPEN → ACCEPTED/DECLINED/EXPIRED/CLOSED. Payment: CREATED → PENDING → CAPTURED/FAILED/EXPIRED or UNKNOWN pending reconciliation; captured may become PARTIALLY_REFUNDED/REFUNDED through verified refunds; disputed is a separate flag/workflow. Settlement: DRAFT → REVIEWED → SUBMITTED → PAID/FAILED; reconciliation may reopen discrepancy, never overwrite journal. Tickets: OPEN → TRIAGED → IN_PROGRESS/WAITING_USER → RESOLVED → CLOSED; reopen to IN_PROGRESS. Safety incident separate severity and investigation state.

Every transition has authenticated actor, expected version, invariant checks, transaction, history and outbox event. No generic PATCH status. Customer completion PIN short-lived, hashed, attempt-limited, booking-specific, not login OTP; authenticated confirmation alternative. Admin exception requires reason and evidence, same constraints.

## HTTP contract
Prefix `/v1`; JSON; bearer verified session; cursor pagination; UTC ISO timestamps; stable error `{error:{code,message,requestId,details?}}`; localized message from client code; 400 invalid, 401 unauthenticated, 403 forbidden, 404 inaccessible resource as appropriate, 409 conflict, 429 limit, 503 transient. Mutation `Idempotency-Key` where retryable, `If-Match` or expectedVersion for updates. Request hash conflict 409. Generate OpenAPI and SDK; do not hand-copy types.

| Endpoint family | Actor and behavior |
|---|---|
| GET /catalogue, /zones | Public sanitized enabled data |
| POST /serviceability/check, /area-requests | Validated location; rate limit; consent for interest |
| GET/PATCH /me, /me/addresses | Own identity/addresses; no privilege edits |
| POST /partners/applications, /partners/documents/upload-intent | Own applicant; restricted signed upload |
| GET/PATCH /partners/me/availability | Approved partner; schedule guard |
| POST /quotes, GET /slots | Customer, server price/availability; expiry |
| POST /bookings, GET /bookings/:id | Customer creates; scoped participant read |
| POST /bookings/:id/cancel, /reschedule | Eligible actor; policy/locking |
| GET /partners/me/offers, POST /offers/:id/accept or /decline | Intended approved partner only |
| POST /bookings/:id/actions/:action | Explicit allowlisted job transitions, actor authorization |
| POST /bookings/:id/quotations, /quotations/:id/approve or /reject | Assigned partner proposes; customer approves |
| POST /bookings/:id/payment-intent, GET /payments/:id | Owner and valid amount |
| POST /webhooks/payments | Raw body signature, event dedup, server reconciliation |
| GET /partners/me/earnings, /settlements | Own ledger projection |
| POST /bookings/:id/reviews | Completed booking participant |
| GET/POST /tickets, POST /tickets/:id/messages | Owner or scoped staff |
| POST /safety/incidents | Participant; urgent routing independent of AI |
| GET/POST /bookings/:id/messages | Current authorized participants |
| /admin/catalogue, /zones, /config, /partners, /bookings, /finance, /support, /safety, /ai, /staff, /audit | Explicit typed commands per permission, no raw DB CRUD |
| GET /health/live, /health/ready | Minimal no-secret checks; internal diagnostics restricted |

Actual path names, schemas and permission tests are approved before coding each feature. All writes use application commands; webhook actor is not a user. Events contain IDs/version/minimal fields, not raw sensitive records. Versioned event names: BookingRequested, OfferOpened, AssignmentConfirmed, BookingCancelled, QuoteApproved, PaymentCaptured, SettlementReconciled, TicketEscalated, ConfigurationPublished. Consumers dedup by event ID; query current state for stale events.

## Additional persistence contracts (v0.1 audit)
| Owner | Required records / invariants |
|---|---|
| Dispatch | demand_episodes, eligibility_snapshots, opportunity_events unique episode/partner/event-type, offer_holds unique offer, dispatch_runs unique booking/generation with fence token + lease_until; one open exclusive offer per booking/generation; cap guarded by partner row. |
| Configuration | config_guards(key PK), published_config_pointer unique key/scope, immutable revisions; shared/exclusive guard protocol. |
| Finance | payment_intents stable reference, external_effect_intents, refund reservations, payout obligations, chargeback cases, invoices/credit notes where legally required. Unique provider account + external reference; explicit amount and currency. |
| Safety | incident access audit, subject restrictions, appeal and evidence retention metadata. |
| Platform | outbox delivery attempts, consumer dedup, idempotency expiry, agent evaluation/version records, translation publication manifests. |
These are logical schema requirements, not runnable SQL. Define ownership, types, nullability, FK/delete behavior, indexes and migration tests before affected phase. [Concurrency](algorithms/concurrency.md) governs all cross-domain lock ordering. [Finance edge cases](business/finance-edge-cases.md) governs posting timing and payment intent states.

### Contract elaboration before implementation
For each route publish request/response schema, authentication and permission, object/field projection, allowed status/versions, idempotency scope, errors and examples with synthetic fixtures. Include pagination cursor validation, max page size, upload size and MIME limits, timeouts and retry classification. Return server quote/version and expiry for monetary confirmation. Use opaque IDs and redact private customer address in pending offers. Include policy/config draft/preview/publish, area request list/export, dispute/chargeback, device/session revocation and support escalation commands where in scope. Never claim generated OpenAPI exists until CI verifies artifact and SDK drift.

## Lean pilot contract additions
Scheduling owns `admission_records` (booking ID, generation, shared capacity scope, requested interval/minutes, deadline, active/terminal state, policy version; unique booking/generation) and admission guard usage. Booking creation admits and writes the booking in one unit of work. Confirm/cancel/expire/reschedule updates admission and reservations atomically through module ports. Admission scope must account for overlapping worker pools, not only geographic counters.

Quotation requests/approval include proposed duration/end time, quote version, booking version and expected reservation version. A duration-changing approval commits the quote and reservation together or neither. Expose stable errors for admission full, request deadline expired and extension conflict, plus current authoritative state and safe alternatives. API contract tests cover these fields and authorization.

Recovery evidence records identify backup watermark, recovered-through time by source, unresolved missing events and founder reconciliation decisions. Access restricted; do not put raw PII into routine logs or analytics. These are specification additions, not migrations already supplied.
