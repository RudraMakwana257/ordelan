# Ordelan premium interface

The shared visual vocabulary lives in `packages/ui-mobile/src/design-tokens.ts`
(native) and `premium.css` (web). The token parity test prevents the numeric
spacing, typography, color and radii values from drifting across platforms.

- Four text sizes: 32 for primary headings, 24 for sections, 16 for body and
  actions, 12 for captions and metadata. Native text respects operating-system
  scaling; the web uses rem units.
- Spacing: 8, 16, 24, 32, 40, 48 and 64; 4 is the minor increment. Responsive
  widths, border widths and intrinsic image aspect ratios are not spacing.
- Canvas: warm ivory with diffused sage and amber radial lighting. Glass cards
  use a lightly translucent surface, thin border and low-elevation shadow.
  Browser glass uses backdrop blur where available and an opaque fallback.
  Native uses the existing renderer's static gradients, translucent card
  surfaces and shadows, not a live blur view over scrolling content.
- Interaction: at least 48 logical units for actionable controls, distinct
  labels and selected states, visible web focus, short web hover transitions
  with reduced-motion support, and native press opacity.
- Responsive: handset-first layouts with flexible wrapping, centered bounded
  content and web two-column layouts only where there is sufficient width.

Apply the tokens to stock Customer and Partner holding screens, the existing
development-only Customer catalogue and booking views, Partner offer and
execution views, Safety Help, the private founder preview and both web apps.

Keep all existing contracts, actions, locale copy, test IDs, authorization
checks and preview gating intact. The public holding page is still not an
intake or booking site. Native/device rendering, locale and accessibility
acceptance are separate from code-level token contrast checks and builds.
