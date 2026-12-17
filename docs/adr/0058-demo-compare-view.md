# 0058 · Compare production with an option in the demo's Components screen

Date: 2026-12-17
Status: Accepted (Justin asked for the comparison sketch to be built into the public demo)

This changes the public demo only. It follows [0054](0054-demo-decision-flow.md), which gave the demo one decision with one wording. It adds no phase, route, API or data, and it leaves the build plan, signing policy and research protocol alone. The [sketch](../design/sketches/compare/index.html) it grew from stays as a record.

## Decision

1. **Production sits beside one option.** The left frame is always the layout shoppers have. The right frame is the option chosen. Both are the same fictional 320px checkout, in the product's own light look, and each is measured as drawn.
2. **Each option is a link.** `#components/compact`, `#components/proposed` and `#components/signed` keep working. `#components` alone opens the agent's recommendation. The "Observed" option is gone, because production is always on screen.
3. **An agent recommendation is shown, and attributed.** It names one option, what it rests on, what it could not check and what it set aside. It is labelled as simulated and as not being any person's view.
4. **A person decides beside the comparison.** The decision is the same one the Reviews screen records. What was on screen is kept as a separate line from the reviewer's own words.
5. **A signature still covers one commit.** Only Luis's proposal can be signed. Going with the agent's layout sends Proposal 12 back to Luis asking for that layout, because the agent's build is a different commit that nobody has signed. The request carries the agent's ask, so the reviewer's comment is optional there. Asking for the 44px fix is an ordinary request for changes and needs her reason.
6. **A value can be tried, and only suggested.** Dragging the height or spacing redraws the right frame. A value nobody proposed is labelled as not a build. It can be suggested to Luis, which adds a History entry and leaves the review open.
7. **An overlay reveals the option over production** with a slider. Measurements can be hidden.

## Where the sketch gives way

The sketch let a reviewer sign the agent's recommendation in one click, and required a reason to sign anything else. The demo does neither. Decision 5 keeps the rule that all owners sign the same commit, and signing keeps the optional comment that 0054 set.

## Consequences

- The frames are illustrations, as before, and the screen says so. Comparing two real builds is not shown to work by this.
- The geometry is the evidence. The test asserts each option's measured height and whether the renewal price is cut off, at 1200 and 320 px.
- On a narrow screen the frames stack, and the height label inside the button is hidden. The readout under each frame still states it.
