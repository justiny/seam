# ADR 0013: Accessibility checks and attestations

Date: 2026-12-13
Status: Accepted (the eighth kind was Justin's call)
Phase: P7

## Context

P7's card asks for the `accessible-name` kind read from the browser's accessibility tree, an axe-core run scoped to the component root whose violations are "recorded as observations", attestation files for manual requirements, and `needs-person` when an attestation is missing or stale. INV-5 says every observation names a requirement, and none of P2's seven kinds is an axe check.

## Decisions

1. **An eighth assertion kind, `axe`.** It takes no fields beyond `id` and `kind` and means "no axe-core violations inside the component root". Each scan records one observation per scenario: `pass`, or `fail` with the violated rule ids, sorted, as `observed`. A failure is a finding like any other and closes on a clean rescan. This extends P2's list of seven. The alternatives were a separate bundle section that never becomes a finding, or observations for rule ids nobody signed.
2. **axe-core runs in the page.** `npm view axe-core` reported 4.14.1 (MPL-2.0) on the day. Its `source` string and `run(context)` were read from that version's types. The source is evaluated in the page once per scenario and `axe.run` is given the root element, so rules about the surrounding page do not apply.
3. **`accessible-name` reads Chromium's accessibility tree** through the DevTools protocol (`Accessibility.getPartialAXTree`), reached with Playwright's `newCDPSession`. It is the tree a screen reader is given, so `aria-label` and `aria-hidden` are honoured. The requirement passes when the name matches its `pattern`, a regular expression. An ignored node or an empty name is reported as `no accessible name`.
4. **A pattern that is not a regular expression is refused by `seam validate`** with `contract/invalid-pattern`.
5. **An attestation is `{ by, date, method, contractRevision }`** at `.seam/attestations/<contract>/<requirement>.json`. `by` is a GitHub login and `date` a real day as `YYYY-MM-DD`. `seam validate` refuses one that belongs to no contract, to no requirement, or to a requirement that is not `manual`.
6. **A manual requirement reports `pass` only when its attestation's `contractRevision` equals the contract's current revision.** Otherwise it reports `needs-person`, with `observed` starting `missing:` or `stale:`. An attestation for a later revision is stale too. A broken attestation file never passes. The check never reports `fail`, because nothing was measured (INV-4).
7. **Every contract revision makes its attestations stale.** That is the cost of tying a hand test to what was tested. The pilot will show how heavy it is.
8. **Like a binding, a manual result is repeated for each checked scenario** the contract names (ADR 0011).
9. **`needs-person` is not a finding** (ADR 0012). It shows in the scan summary as its own count.
10. **The repo holds no attestation.** Nobody has recorded a hand test of the fixture, and a script must not invent one. The contract's manual requirement therefore reads `needs-person`.
11. **The contract moved to revision 3** with two requirements: `action-name` (`accessible-name`) and `axe-clean` (`axe`). It now has eight.

## Consequences

- The fixture has no axe violations. Removing the button's label produces `button-name`, which is how the exit check is shown.
- `accessible-name` depends on the DevTools protocol, so it is Chromium-only, as A6 already says.
- P9 must decide whether `needs-person` blocks a pull request.
