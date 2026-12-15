# ADR 0029 — Keep navigation tied to the evidence

The [first UI change](../design/implementation-roadmap.md) lets two people open the same component view and find their way back to the question they were investigating. This updates the screen names in [ADR 0019](0019-drift-and-ledger-screens.md), [ADR 0020](0020-lenses-screen.md) and [ADR 0021](0021-contract-screen-and-signing.md).

## Decisions

- Keep the existing routes and element names. The navigation labels are Overview, Findings, Reviews, Components and History. These names describe the destination to someone who has never used Seam.
- Set the optional display name when starting the server, for example `SEAM_PROJECT_NAME=Checkout npx seam serve`. The existing coverage response carries the name for the rail and breadcrumb. Both fall back to “Local project” so an unconfigured server never claims to represent the checkout fixture.
- Store component, lens and scenario in the address. Restore changes in place on Back and Forward to preserve unsaved form input. The link identifies a live view. A scan bundle still identifies the historical evidence.
- Keep findings as ordinary links. Focus the selected heading, bring it near the top when the list stacks above it, and restore the originating row and scroll position on Back. A missing finding gets an explanation instead of selecting another item.
- When GitHub reads fail, explain what is unknown. Retry reloads the current page with its selection and filters. Signing, publishing and requesting changes remain explicit actions.

## Browser examples

The [desktop list and evidence](0029/findings.png) and [phone detail after selection](0029/mobile-detail.png) use the browser test fixture and fake GitHub data. The focus outline marks the heading reached from the list.
