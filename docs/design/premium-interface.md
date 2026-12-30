# Service-first interface

## Reference research

The initial full-bleed warm glass treatment was rejected because it looked
like a generic consumer content / food-ordering app rather than a professional
home-service workflow. The revised design takes the following principles from
real home-service product screens, without copying their brand, assets, or
unavailable commercial features:

- [Urban Company's May 2026 management presentation, pp. 15–16](https://uc-investor-reports.s3.ap-southeast-1.amazonaws.com/Urban_Company_Management_presentation_FY26.pdf#page=15):
  concise service discovery, illustrated categories, legible booking decisions,
  and role-specific operational surfaces.
- [Taskrabbit customer app and press screenshots](https://www.taskrabbit.com/press):
  explicit task context, meaningful action hierarchy, and clear status.
- [Thumbtack app](https://www.thumbtack.com/app): compact service imagery,
  structured project information, and separation of planned versus booked work.

## Ordelan direction

Design system: deep ink and cobalt, light neutral canvas, subtle cool ambient
lighting, white surfaces, fine dividers, and amber/green reserved for true
warning/success state. Shared tokens enforce the 8-point grid, the
32/24/16/12 type hierarchy, at least 48 logical units for buttons, and text
contrast. Individually check link target sizes; the shared button minimum does
not automatically apply to links. Glass is restrained to supporting surfaces. Browser blur falls back
to opaque surfaces and respects reduced transparency and contrast preferences.
Native uses static gradients, translucent surfaces and inexpensive shadows
instead of live per-card blur.

- Customer discovery: original editorial carpentry illustration, small task
  thumbnail, a concise service list and explicit detail affordance; no fake
  extra categories, ratings, availability, professionals, or location.
- Service and request: factual inclusion/exclusion rows, calendar/price/
  receipt icons, clear warning and confirmed states, and compact Services /
  Request navigation for the existing isolated workflow. Navigation changes
  screen only; it does not send a booking request.
- Partner: operational offer rows, timing, reference, action, warnings, and
  progress; separate hierarchy from consumer discovery.
- Founder/private queue and public holding page: scan-friendly information
  and honest access statuses. Admin remains unavailable in the local build.
- Safety Help retains compact, non-elevated language controls and the
  original event handlers. Its full-row trigger and top-anchored stock screen
  keep the hit area steady across language restoration and panel expansion.

Visual assets: the editorial carpentry scene was generated for Ordelan,
not a photo of an actual registered partner. The existing hinge close-up is
retained as a service thumbnail. Authored SVG icons are kept alongside their
3x PNG rasterizations for native Metro support. Decorative marks do not replace
accessible text or imply ratings, certification, or live service.

Retain the five draft locales, the exact booking and execution APIs, explicit
same-request behavior, test labels, no-live-visit warnings, authorization,
test IDs, status semantics, and release/preview boundaries. Browser renders
with synthetic data are design previews, not real-device or operational
acceptance.

## Unslop design audit and refinement

A project-local installation of [Unslop](https://github.com/heydamir/unslop)
by [Damir Sokolovsky](https://heydamir.design/unslop) (CC BY 4.0) was used for
the final design pass. Audit: the previous full-screen color wash and identical
cards obscured the service; overly strong headings, tinted tabs and uppercase
preview badges competed with the content. The refined direction is:

- Character: practical confidence, not a food-delivery or note-taking feed.
- World: Indian home maintenance, real tools and crafted wood.
- Palette: quiet ink and neutral canvas; cobalt only for deliberate actions.
- Bright moment: the original editorial carpenter illustration.
- Signature: a compact image-led service row and easy-to-scan illustrated job
  information, not repeated promotional cards.

Keep the 8-point grid and four user-specified type sizes. The ambient wash is
restricted to the discovery art; other surfaces are quiet. Language becomes
a lightweight toolbar, active navigation uses an indicator instead of a large
filled pill, and nonessential all-cap labels become normal sentence case.
