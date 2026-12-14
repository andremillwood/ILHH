# ILHH NYE procedural campaign and merchandise integration

The branch extends the current React/Vite website and preserves existing Supabase, RSVP, checkout and Printful integrations.

## Implemented
- Deterministic procedural Art Deco mask scene with gold/silver and wide/square parameters, implemented without a runtime WebGL dependency.
- Supplemental NYE landing creative with an admission-details CTA and a merchandise CTA. Approved event flyers remain the source of truth.
- Merchandise storefront promotion links back to NYE while preserving the existing product catalogue.
- Reusable campaign manifest in `creative/ilhh-nye-2026.json`.

## Limits and safety gates
The SVG scene is procedural 2D illustration, not a Blender/Cycles photorealistic render. A Blender/Python production pipeline, motion assets, independently optimized WebP/AVIF outputs and video exports remain a subsequent implementation.

No exclusive NYE product or preorder has been invented. Existing Printful products are promoted as available only according to existing catalog/checkout availability checks. No RSVPs, admission allocations, ticket payments, prices, tables or live database records have been modified.

## Graph
approved inputs -> geometry/materials -> cameras -> variants -> quality review -> optimized media -> website/social -> attribution

## Release checklist
1. Run `npm ci && npm run build && npm run lint`.
2. Inspect `/new-years-eve` and `/merch` in Safari and mobile. Confirm correct flyers, artwork, CTA and accessibility.
3. Verify existing ticket RSVP status and ticket checkout readiness with authorized provider in staging; do not make live dummy purchases.
4. Verify actual available merchandise variants, cart, payment and Printful fulfillment in staging.
5. Review load speed, source rights, brand fidelity, analytic tags and NYE date.
6. Merge only after successful preview and business approval. A PR alone is not a production deployment.
