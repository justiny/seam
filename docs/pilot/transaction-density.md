# Should we fit more payments on the reconciliation screen?

**Original illustrative request · V4.1.** The team and request below are fictional. The [Carbon measurements and screenshots](../adr/0047-reference-system.md#what-we-measured) came from a real browser. The [current pilot agreement](../../.seam/pilots/reconciliation/README.md) keeps Standard as the default. [Compare the two layouts](../../examples/reconciliation/README.md#compare-the-evidence) before proposing a change.

> An analyst asks to see more payments while matching invoices. An agent suggests switching from large to small rows. Two similar payments can have the same amount. Can the analyst still tell which one they are selecting?

A teammate arriving here should be able to start with the request, see exactly what changed, and find out why someone needs their judgment. They should also be able to tell whether any action they take will affect a real repository.

## Why the checkout story is hard to follow

The [walkthrough](../../packages/ui/demo/index.html) puts a visitor in Maya’s place midway through a fictional review. “Needs your review” arrives before the visitor hears Luis’s concern about adjacent taps or Noor’s question about the renewal price. It also puts two different questions in front of Maya.

| Context | What is known | What action means |
| --- | --- | --- |
| Simulated checkout | The story reports 40px against a 44px minimum. Restoring 44px fixes that discrepancy. A separate proposal asks for 48px. | A response changes this tab’s simulated history until restart or reload. |
| Repository checkout | [The agreement changed](https://github.com/justiny/seam/commit/2d889ffbbcdf6b473516670aa7e3e7138a1b8674) from 44 × 44 to 48 × 48 at revision 6. [The CSS changed separately](https://github.com/justiny/seam/commit/cc9523a8f1e8e4f125192d6cb8f9c36b912691e2). | A live review can post to GitHub under the reviewer’s account. The commits establish the changes. They cannot establish Maya’s motivation or an improvement in customer outcomes. |
| Carbon evaluation | Two supported sizes were measured. No local minimum has been signed. | Readers can examine the evidence. There is no violation to fix and no pending signature. |

For the pilot, keep the setting, request, proposer and decision state visible together. Introduce the people through what they observed. Use “Try a response” in a simulation. Reserve “Needs your review” for a known reviewer on a real pending proposal.

## How two people would use Seam

1. **Open the request together.** Either person can initiate it. Ask the analyst which task is slow, where it happens and which details distinguish similar payments. Record the request in their words. If nobody measured a slowdown, label it a report.
2. **Inspect the agent’s proposal.** In Components, compare the same rows, amounts and viewport. The developer checks the size property, wrapping, header and toolbar pairing. The designer checks whether the distinguishing part of the payee name remains visible and whether selection is obvious. Swap roles and try selecting the same payment by keyboard. These are tasks for the complete pilot application.
3. **Check the local promise.** In Current agreement, look for an applicable revision, owner groups and exceptions. Carbon permits both sizes. If the product has no density rule, describe this as a new proposal. If a signed rule already covers the case, link it and distinguish restoring compliance from changing the rule.
4. **Decide together.** In Reviews, compare keeping large rows, trying small rows on desktop only, or deferring until realistic data is available. Preserve objections in each person’s words alongside any agent summary. Record a reason even for deferral. A designer or developer can propose either option. The affected owner groups determine whose review counts.
5. **Hand the record to a colleague.** From History, follow the reviewed commit and actual responses to the merge if one exists. Link any implementation separately, then identify a scan by build and scenario. Ask who accepted the follow-up and what would cause them to reconsider. Show missing links explicitly.

### Example of a useful decision record

**Possible outcome only.** “Defer the change. The short row saved 16px on desktop, but the narrow long row grew by 2px. We still don’t know whether analysts can distinguish near-identical payments. Keep the current layout while we compare a desktop-only option.”

For that record to be complete, a person must accept the comparison, name who will receive the result and agree when to revisit it. A possible trigger is a wrong-row selection in the representative task. Until someone accepts, show **follow-up unassigned**. A deferral should remain discoverable even if no code ever ships.

## What Seam can establish today

- The [scanner](../../packages/scanner/src/rendered.ts) can measure a named part’s bounding box. Use distinct part identifiers or separate scenarios for short and wrapped rows. It selects the first matching descendant. A minimum-size check cannot establish an exact height, a checkbox hit area from a row, or a reduction in errors.
- The [current owner file](../../.seam/owners.json) allows one account to cover all three concerns. A two-person pilot needs distinct participants and explicit responsibility before claiming independent judgment. No ownership changes are part of this selection.
- The existing screens expose parts of this path. A continuous request-to-outcome view, acceptance of follow-up and evidence of user outcomes remain unverified. Keep the source request and any missing context in the linked proposal until those details have a durable home.

## How to tell whether the story works

Give a designer and a developer the same link without narrating it. First ask each to identify the requester, the agent’s suggestion, what a click would do and whether a decision has already been made. If either mistakes a simulation for a live review, revise the entry point before testing decision quality.

After deliberation, use the existing [shared decision measure](../research/measurement-framework.md). Ask each person independently for the choice, reason, tradeoff, accepted commitment and trigger for reconsideration. Compare their answers with the confirmed record. A shared, well-explained deferral can succeed. An approval neither person can explain cannot.
