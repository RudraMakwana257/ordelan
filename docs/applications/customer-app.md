# Customer app — screen-level MVP contract

**Delivery scope:** [plan](../plan.md) governs pilot versus deferred features.
Tabs Home / Services / Bookings / Profile. Guest browsing allowed for public catalogue; authentication before personal address, booking or ticket. Every screen uses server-derived state via generated SDK; loading skeleton, no-data guidance, retryable network error, denied access and stale data indicator. Never present pending commands as successful. All text localized; critical price and terms human reviewed. Screen names are proposed information architecture, not final wireframes.

| Screen | Data and primary action | Error/offline/acceptance |
|---|---|---|
| Welcome/language | Locale registry, consent links; pick locale, continue as guest or sign in | Bundle languages; no forced location permission; preference persists |
| Sign in/recovery | Google/email OTP, optional approved SMS, iOS compliant alternative | Rate-limit/cooldown, generic errors, deep-link verified; logout/revoke tested |
| Home | Enabled zones/services, address selector, truthful banners | Unsupported area shows request link, cached public content marked stale |
| Services/search | Translated catalogue, synonyms, category list | No results suggests supported alternatives; no AI invented service |
| Service detail | Included/excluded tasks, skill, pricing type, duration, photo/terms | Starting price distinguished from final quote; unavailable service blocked |
| Address | Saved addresses, manual pin/address, permission optional | Validate coordinates; unsupported area not bookable; exact location private |
| Area request | Coarse area, desired service, notification consent | Dedup request; confirmation not a launch promise |
| Slot selection | Estimated capacity, date/time, service duration | Empty slots alternative dates; recheck on submit; no guaranteed arrival |
| Checkout | Server quote version/expiry, labour/material/tax breakdown, cancellation terms, payment method | Expired quote forces re-confirmation; duplicate taps same intent; no client-calculated total |
| Request confirmation | Booking ID, requested slot, assignment pending | Poll status; no fake partner; unfulfilled options or cancel |
| Booking detail | Confirmed partner verified profile, status timeline, quotation, support shortcut | No precise ETA without source; offline last known status; cancel/reschedule via server |
| Extra quotation | Itemized additional work/materials, total/delta, expiry | Approve/reject exact version; stale revision cannot charge |
| Completion | Authenticated confirm or secure job PIN, invoice/receipt status | Report incomplete work or dispute; no auto-confirmation on timeout without approved policy |
| Payment | Cash record or approved online intent, verified status | SDK success pending until backend confirmation; no duplicate charge on reconnect |
| Bookings/history | Own current/past jobs, filter, repeat service | Repeat opens new quote; never reuses old price or availability |
| Reviews | Completed job only, rating and optional text/report | One per author/job; review version policy, report moderation |
| Profile | Name, contact verification, addresses, language, notifications, security | Contact change reauth; do not expose tokens; account deletion request status |
| Help & Support | FAQ, booking issue, AI optional, ticket list and human escalation | AI failure leaves form/human path; safety shortcut works without AI |
| Ticket detail/chat | Scoped messages/attachments, status, SLA estimate | Send pending indicator, dedup client message ID; attachments restricted |
| Safety incident | Immediate emergency guidance, report form and restricted evidence | No dependency on AI or normal queue; if no network, display bundled guidance |

Preferred partner is an optional request, never guaranteed. No customer selection among unverified providers. App must not expose bank/KYC or other partners' performance. Reconnect refreshes booking and quote before command retry. Persist only minimal encrypted or non-sensitive cached records; clear account-scoped cache on logout. Test complete real customer flow from guest discovery to supported booking, no supply, cancel, extra quote, payment, completion and human support in all five locales; real device test on affordable Android, iOS release gates separate. Founder approves designs and actual catalogue before pilot.

## Pilot UI subset
Implement the five validated journeys, lean profile, human support and safety. Rich chat, reviews, AI and sophisticated search are deferred. Five-locale critical text remains mandatory. Navigation is provisional pending prototype evidence. Request screen shows confirmation deadline and alternatives; a pending request never looks confirmed. Additional quote shows total/delta and any proposed time change; schedule conflict preserves original work and offers founder help/follow-up. Distinguish cash evidence, online status and booking completion; show only enabled payment methods.
