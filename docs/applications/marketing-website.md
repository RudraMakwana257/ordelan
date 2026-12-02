# Marketing web and public acquisition

**Delivery scope:** [plan](../plan.md) governs pilot versus deferred features.
Separate Next.js public web deployment; cache approved public catalogue so transient API outage does not break informational pages. Public data only; no customer booking/address/KYC in HTML or analytics. Pages: home, categories, service detail and pricing terms, supported zones, how it works, join partner, contact, app download, FAQs, about, privacy/terms/cancellation/refund/safety policies. Founder-approved original brand and real imagery; no copied competitor identity, fake reviews, fabricated partner count or guaranteed arrival. Programmatic SEO service/zone pages only for enabled combinations; canonical URLs, sitemap, metadata, no duplicate thin pages for unsupported areas. Area demand form consent and rate limit; no promise of launch. App links only when published; during private pilot show invite instructions. Mobile-first responsive, accessible, localized public content, clear CTA. Contact form minimal data with spam limits; no secrets. Validate page performance on low-end device, route errors, SEO metadata, unsupported-area messaging and safe cached content. Policy pages require actual legal review before public use; drafts clearly marked, not presented as finalized terms.

## Working brand and domains

Follow [ADR-002](../decisions/ADR-002-brand-and-domain.md). Use **Ordelan** as the visible working brand, **Ordelan Partner** for professional acquisition and **Services, done right.** only as working copy pending brand/legal review. The intended canonical production host is `https://ordelan.in`; `https://ordelancompany.com` should permanently redirect to the canonical host after both domains are registered and configured. Never treat registrar availability as proof of ownership or trademark clearance. Do not use `ordelan.com`, imply affiliation with its owner or publish store links/bundle identifiers before the specified clearance gates.

English is the initial positioning and default public copy. Language selection must still expose reviewed English, Hindi, Gujarati, Hinglish and Gujlish content as it becomes approved; do not create separate, competing locale domains for the pilot.

## Pilot public surface
Publish truthful supported services/areas, contact/support hours, required policies and actual access instructions. Do not block pilot on full SEO, campaign pages, dynamic CMS or unapproved store links. T14 initially checks this minimal surface; expansion tests apply when features ship.
