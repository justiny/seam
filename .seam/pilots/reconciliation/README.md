# Reconciliation agreement · Revision 1

**Keep Standard as the starting layout.** Compact is available for comparison. Adopting it as the default requires another human decision. This agreement covers a fictional practice batch. It confers no authority to handle money.

## What prompted this decision?

Operations wants more payments in view. Finance Controls wants reviewers to notice a missing reference or a nearly identical payer. Those are illustrative priorities. The [pilot measurements](../../../docs/adr/0048-reconciliation.md) show that more rows fit. We have no evidence about errors or throughput. Both groups could agree that the implementation works and disagree about whether to roll it out.

## Who owes whom a decision?

The [repository policy](../../owners.json) names **@justiny** for all three concerns and allows overlap. One eligible owner can currently satisfy all three. Operations and Finance Controls supply perspectives in this exercise. They have no separate GitHub signing authority.

| Concern | What the owner must be willing to defend | Evidence to bring |
| --- | --- | --- |
| Appearance | The information that separates two transfers stays legible in each layout. | Compare the two Atlas payers, the long Westbrook name and the missing Keystone reference at both widths. |
| Behavior | An operator deliberately confirms a match. Uncertainty can be recorded and reversed. | Try the wrong reference, an exact match, a hold and undo. Inspect both IDs in history. Change density mid-hold and then change the search. |
| Accessibility | A person can identify, select and leave the comparison independently. | Check the selection targets and accessible name. Repeat the comparison with a keyboard and screen reader, including focus return and spoken discrepancies. |

The [contract](contract.json) contains four automated requirements and five manual ones. Check **all four [scenarios](scenarios.json)**. Target size is sampled on two selection buttons. The name check covers one transfer. Axe covers the initial workspace. These results cannot attest to the rest of the flow.

## What may be delegated?

- **Scripts** measure the named controls and report missing coverage. A missing scenario cannot count as a pass.
- **Agents** may summarize evidence, identify conflicts, draft alternatives or prepare a patch for review. Retain the original request, objections and uncertainty alongside any synthesis.
- **People** choose the default, accept exceptions, change authority, attest to manual checks and accept follow-up. A machine account cannot sign. There is no autonomous merge rule for this pilot. The [token swap rule](../../rules/token-swap.json) covers PlanCard only.
- **Operators** choose whether to match or hold. The app blocks a mismatched or missing reference. An exact match still permits a hold. The session log clears on reload and cannot stand in for a policy decision.

## Before changing the default

Record this in the proposal so a colleague can reconstruct the decision even if the proposal closes.

1. Link the request, author, reviewed commit, contract revision and evidence for each density and viewport. State which comparisons were unavailable.
2. Preserve each contributor’s own words, especially disagreements. Compare keeping Standard, limiting Compact to particular contexts, adopting it more broadly and deferring.
3. Name the people who chose, the tradeoff they accepted and who bears the downside. Keep human decisions separate from GitHub’s technical status.
4. Record who explicitly accepted follow-up, what they will check, who will hear back and when. Reopen on a wrong-row selection, lost reference or inaccessible comparison. If nobody accepts, mark the work unassigned.
5. Link any implementation and subsequent verification separately. A merge establishes neither usability nor improved customer outcomes.

**Current status.** No independent two-person review, rollout approval, manual attestation or accepted follow-up is claimed here. Before treating this as evidence of shared judgment, obtain distinct participants’ accounts of the same decision and record unresolved differences.
