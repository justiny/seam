# 0061 · One word and one status per thing across the screens

Date: 2026-12-17
Status: Accepted (Justin asked for the inconsistencies an evaluation found to be repaired)

An evaluation of the screens found the same thing named or shown two ways depending on where a person looked. This records the rules chosen to settle them. It adds no phase, route, API or stored data.

## Whose decision does it help?

Two people comparing notes from different screens. If one reads "Excepted" on Findings and the other reads "Failed" on the agreement page, they have to work out whether they are looking at the same check before they can talk about it.

## Decision

1. **"Agreement" is the word a person reads.** It names what was signed, as [0043](0043-current-agreement.md) and the [product experience](../design/product-experience.md) already do. "Contract" stays where it names the file: a path under `.seam/contracts/`, the message that no file was found there, and the developer link to the contracts JSON.
2. **"Manual check" names a requirement a person tests by hand,** on Findings and Components as on Overview. It matches the assertion kind, `manual`.
3. **A failure a signed exception covers reads "Excepted" wherever it has a status:** Findings, the agreement page and the Components rows. The expected and observed values, the exception's reason and the Components summary's count of failures stay in view, so the failure is still visible ([experience principles](../design/experience-principles.md)).
4. **The agreement page uses the shared status words,** "Pass" and "Fail", in place of its own "Passed" and "Failed".
5. **One page width and one headline size.** History and the agreement page follow the shared 1220 px width and the 64 px headline. Neither [0043](0043-current-agreement.md) nor [0044](0044-history.md) asked for a narrower page.
6. **A page inside a screen names itself in the breadcrumb.** The agreement page reads "Components / Agreement". Opened without a component, it says so and offers Components.
7. **A zero count in the demo uses the muted text colour,** as Overview has since pull request 90. This narrows [0037](0037-v3-visual-direction.md), which allowed the field-edge grey for large numerals: INV-10 has no large-text allowance.
8. **In the demo an open finding is badged "Open",** and a finding is "verified" by a passing scan. The demo no longer says a fix "closes" it.

## Left as it is

- **"Decline" in the app and "Request changes" in the demo.** [0031](0031-decision-review.md) chose "Decline" for the app. The experience principles, the product experience and the demo's whole script say "request changes". Choosing one is a product decision, not a repair.
- **The demo's check outcomes read "Passed" and "Failed"** in its coverage legend and evidence panels. They are outcomes of a check, not finding states.
- **The demo stays a separate hand-written page** ([0054](0054-demo-decision-flow.md)).
- **Most selectors declared twice in `seam.css`.** The later blocks are the V3 layer over the earlier ones, and merging them risks the cascade. Only `seam-status` and the agreement page's width were merged.

## Consequences

- Tests that asserted the old words now assert the new ones. One new browser test covers the agreement page opened without a component.
- A proposal's commit subject is still cut at 72 characters where the proposal is published, so History can show a subject that stops mid-word. That is outside the screens.
