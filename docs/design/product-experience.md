# How a team uses Seam

This is a proposed experience for the checkout pilot. It applies the [experience principles](experience-principles.md) to one journey. The labels and sketches can change as we learn where people get lost. The [roadmap](implementation-roadmap.md) separates near-term work from ideas that need more evidence or data.

## Where to start

| Destination | Today | Question it answers |
| --- | --- | --- |
| Overview | Home | What needs my judgment, and what changed? |
| Findings | Drift | Where does the product differ from the agreement? |
| Reviews | Contract | What am I being asked to approve or challenge? |
| Components | Lenses | What does this look like and how does it work? |
| History | Activity | How did we arrive here? |
| Agreements | Requirements and ownership across existing views | What have we promised and who can change it? |

The Today column gives the names in use when this was written. The screens now carry the Destination names, and the agreement view exists ([ADR 0043](../adr/0043-current-agreement.md)).

Start with an agreement view reachable from a requirement. Promote it to a separate navigation item if people need to browse commitments across components. Keep existing links working as labels evolve.

## 1. Find the work

Overview replaces the server placeholder. Put developer links in a secondary area. Give each row a next step and explain what is holding up the work. Here is a fictional example.

```text
Checkout                                      Latest scan · 24 min ago

Needs your attention
  Increase the minimum plan button size        Review for appearance →

Waiting on others
  Adjust card spacing                          Waiting for behavior →

Recently resolved
  Plan card padding                            View verification →

Coverage
  2 scenarios checked · 1 unchecked · 1 failure covered by exception
```

Separate coverage from results. If there is no scan, explain how to get one. If GitHub is unavailable, show the last known scan and a retry action for reviews. Show a quiet “Nothing waiting for you” only when Seam can establish that. Use dated activity until a dependable last-visit marker exists.

## 2. Understand a finding

A finding should tell someone what differs and where. For example, “Plan card padding is 4px smaller than agreed” opens a comparison of 24px expected and 20px observed. Nearby, show that the source uses a literal 20px where the contract requires `space.6`.

Group the observations when they concern the same component, part, property and scenario in the same scan. Keep each requirement’s ID, evidence and derived state independently addressable. A later change to a literal 24px could resolve the visual mismatch while leaving the binding wrong.

Show open work first, followed by changes pending verification. Keep verified, excepted and dismissed findings reachable with their explanations. From a finding, offer the relevant component view, signed requirement and linked pull request where available. On a phone, selecting a row should land on the detail heading. Back should restore the list position.

## 3. Inspect the agreement together

```text
Plan card   /   Checkout default   /   Root padding
Canvas     Structure     Code

[ Live preview · open at actual size ]    [ Signed requirement ]
                                          [ Latest observation ]
                                          [ Owners and history ]
```

Canvas shows the live scenario. Label captured evidence with its build and time. Structure explains the requirement and observations. Code locates its implementation. Keep scenario and requirement selection when switching views, copying a link or reloading. If a link refers to a removed requirement, explain what is missing and offer the component overview.

On small screens, stack the inspector below the selected view. A fit control can scale a preview visually while preserving the scenario viewport and measured CSS values. Richer selection directly on the canvas can come later.

The agreement view shows the current signed revision, scope, responsible groups, applicable exceptions and delegated authority. Distinguish a local proposal from a published pull request and both from the effective agreement.

## 4. Decide whether to change the promise

A mismatch may call for a code fix. Changing the agreement is a separate choice. Suppose a team proposes raising the plan card feature limit from five to eight. The following example is hypothetical.

```text
Allow eight features on a plan card                     PR #7
Your review covers appearance                           Commit abc1234

Why now       The team wants to describe the new plan in full.
Alternative   Keep five highlights and link to the full comparison.
Tradeoff      More detail may move the price comparison off screen.

Before  5 features maximum          Proposed  8 features maximum
Evidence  Long-list check failed · See scenario and check details
Owners    Appearance waiting · Behavior approved · Accessibility waiting

[ Review evidence ]          [ Approve change ]  [ Request changes ]
```

Explain the reviewer’s role at the top. Place the actual actions after the evidence and show their GitHub consequences beside them. Identify the signed-in account and exact commit. Show what a failed check means for the merge separately from whether this person may review. When the head changes, refresh the review before accepting a signature.

Show comparable previews only when both versions are available for the same scenario. Otherwise show the exact requirement diff and explain the gap. Link to the original proposal for reasoning. Attribute any agent synthesis separately. Offer room to explain approval and retain the required reason for requesting changes. Never prefill a human endorsement.

## 5. Return to the decision

History opens a Decisions view with an All activity option for the full ledger. Connect the proposal, discussion, signatures or delegated rule, merge and later observations through explicit references. Preserve the distinction between a merged agreement and verified implementation.

For a real example, follow [the 48px agreement in #53](https://github.com/justiny/seam/pull/53) to [the implementation in #54](https://github.com/justiny/seam/pull/54). A teammate should be able to find the later scan and tell which scenarios passed. The [vision](../../VISION.md) imagines fewer mistaken selections as a possible goal. The pilot has no customer outcome data. History should make that gap clear.

When available, surface who agreed to follow up and what would prompt reconsideration. Keep a link back to the original discussion even after the requirement changes again.
