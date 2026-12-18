# Four UI changes before the research pilot

Start with the [experience principles](experience-principles.md) and [product walkthrough](product-experience.md). Each section proposes one independently reviewable PR. The [build plan](../plan/build-plan.md) still governs implementation. Preserve the existing policy checks, signed files and immutable scan records throughout.

Use the browser tests in [packages/ui/src](../../packages/ui/src) with fixture data and fake GitHub responses. Exercise wide and narrow layouts, keyboard navigation and automated accessibility checks for each changed screen. Run `npm run check` and include the results and representative screenshots in each implementation PR. Keep live publishing, approvals and merges out of these tests.

## PR 1 — Make navigation and evidence reliable

**Depends on** the current shell, routes and UI elements. Start here so later screens inherit the same behavior.

- Align navigation labels with the walkthrough. Preserve routes and query parameters. Use a consistent project identity in the shell and breadcrumbs, with a neutral fallback if no project name is available.
- Apply the type, focus and status conventions. Wrap long paths, contain wide previews and restore a meaningful focus position on navigation.
- Preserve lens and scenario selections in the URL. Make unavailable GitHub data understandable and recoverable without losing the current selection.

**Accept when** a keyboard user can share a scenario, open the link and return to the original list. At 390 × 844, a selected finding’s heading is visible after selection and a long component path causes no page-wide horizontal scroll.

**Regression tests** in `components.test.ts`, `screens.test.ts` and `lenses.test.ts` should cover deep links, Back, reload, a missing selection, failure followed by retry, contrast and target size. Include a list longer than the viewport and a fixed-width preview.

## PR 2 — Put actionable work first

**Depends on** PR 1 and the existing coverage, findings, activity and review data. Verify which responses identify the viewer and their outstanding concerns. If that information is missing, show a team queue and label it accordingly.

- Replace Home’s API links with Overview. Separate personal actions, work waiting on others, recent resolutions and scan coverage.
- Give findings readable titles and group related evidence while preserving individual states and links. Keep the original IDs available.
- Distinguish no scan, incomplete coverage, known failures, signed exceptions and unavailable reviews. Keep unavailable counts out of totals that imply completeness.

**Accept when** a visitor can open the next relevant item directly, identify the affected scenario and see which evidence is missing. A clean queue and a disconnected account must produce visibly different explanations.

**Regression tests** in `screens.test.ts` should exercise empty, partial, unavailable and populated responses. Include a passing rendered value with a failing source binding, two scenarios for the same property and a signed exception. Assert that grouping preserves links and does not count an unchecked scenario as passing.

## PR 3 — Put human judgment at the center of review

**Depends on** PR 2’s review links and the current server’s signature and eligibility decisions. Inspect which proposal reasons, checks and review fields are available before designing the final layout.

- Lead with the reviewer’s concern, proposed effect and reason. Show the exact diff, outstanding owners and failed checks without repeating the owner list.
- Link to primary evidence and show gaps when context is unavailable. If the review API cannot carry an optional approval comment, link to GitHub for that discussion and document the limitation.
- Keep actions beside their consequences. Preserve the required decline reason, commit binding and base-branch policy. Explain delegated coverage without attributing a personal review to a rule signer.

**Accept when** the reviewer can explain their responsibility before scrolling through technical details, identify a failed check and predict what GitHub will record. A changed head requires a fresh review of the new commit.

**Regression tests** in `contract.test.ts` should cover an eligible owner, an ineligible viewer, delegated coverage, missing rationale, failed checks, stale commits, empty decline reasons and duplicate submissions. Verify the fake service receives the intended account context, action and commit, with no write on an ineligible attempt.

## PR 4 — Connect inspection and history

**Depends on** the links and review context from PRs 1–3. Inventory the identifiers shared by contracts, proposals, pull requests and scans. Use explicit references for historical links. Similar titles or adjacent timestamps are insufficient.

- Connect Findings, Components and Reviews to an agreement view showing the signed revision, scope, owners and applicable rules.
- Add Decisions alongside All activity in History. Keep declines, delegated actions and the original ledger accessible. Distinguish live previews from captured evidence.
- Preserve the selected context on return. Where evidence is missing, link to the available source and state what cannot be established.

**Accept when** someone can trace a requirement to a change, identify who authorized it, and tell whether a later scan verified it. A merge alone leaves verification outstanding.

**Regression tests** in `screens.test.ts` and `lenses.test.ts` should cover an agreement ahead of code, a later passing scan, an absent capture, a declined proposal, a delegated merge and an unrelated scan. Verify round trips by keyboard and direct URL.

## Check usability before running the study

Give someone unfamiliar with Seam a seeded checkout example. Ask them to find an action, explain the change, locate evidence, identify the accountable people and reconstruct an earlier choice. Ask what they still cannot tell. Record where they lose context or need a facilitator’s explanation, then repeat the troublesome task after a fix.

This walkthrough checks usability. Keep it separate from the [pilot protocol](../research/pilot-protocol.md) and its independent responses. It cannot establish that Seam improves decision quality.

Defer interactive canvas selection, generated tradeoff analysis, new decision storage and quality dashboards. Revisit them when a walkthrough or study identifies a specific question the existing evidence cannot answer.

Decision storage did not stay deferred. [ADR 0033](../adr/0033-decision-durability.md) added it in the next pull request, as local files under `seam-decisions/`.
