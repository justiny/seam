# 0049 · Protect the pilot agreement separately from checkout coverage

The [reconciliation agreement](../../.seam/pilots/reconciliation/README.md) belongs to a local application. The public scan target serves checkout. Adding reconciliation to the active scenario list now would require scanning a page that target does not serve.

Keep the pilot contract, scenarios and operating terms under `.seam/pilots/reconciliation/`. Changes go through the existing signed-file policy. These paths fall under the base branch’s repository owners. The contract mirrors those owners. No new role, exception or delegation rule is introduced.

The [pilot test](../../examples/reconciliation/agreement.test.ts) uses Seam’s existing contract, scenario and token loaders, Chromium renderer, manual check and signature policy. It builds the real application on loopback. Each scenario selects a fixture and requires the matching density in the root locator. This prevents a silently ignored Compact fixture from receiving credit for Standard.

Run `node --test examples/reconciliation/*.test.ts` or `npm run check` to exercise the pilot. The default `seam validate`, public scans, live inspection screens and scan history still cover the active workspace only. These local checks produce no deployed bundles. Move the contract and scenarios into the active workspace by reviewed change when the scanner has an appropriate target.

## What the gate can prove

The base owners file permits overlap and counts an eligible human author. A PR opened through an owner’s account can therefore satisfy the gate without an independent review, including when an agent prepared the work. Keep the human rationale in the PR before merging. GitHub identity alone does not establish deliberation.

A listed machine account needs owner approval on the current head for pilot code. The existing checkout rule cannot cover those paths. Human-authored code outside `.seam/` does not automatically trigger the signed-file gate. Treat a change to the default or an agreed safeguard as an agreement revision as well as a code change. This is a review obligation, not an automatic classification of human-authored patches.
