# 0041 · Review a proposal in context

This applies [the v3 direction](0037-v3-visual-direction.md) to Reviews. [ADR 0031](0031-decision-review.md) describes how Seam identifies the reviewer and records a response.

## Reading the evidence

The heading identifies the viewer’s role and flags failed checks before the decision. The change card compares values for a single count or minimum size change. The full requirement diff stays visible, with labels beside each value on phones. The author’s explanation has a separate card. Seam assigns no concern to a requirement from its name.

Owner progress counts groups whose signatures are complete under the base policy. Check progress counts successful reports on this commit. A pending or skipped check contributes to the total only. When GitHub returns no checks or cannot supply them, the card explains why it has no total. The policy verdict remains visible because a rule can require additional signatures even after all groups have signed.

## Recording the decision

The form follows both columns in reading and keyboard order. When exactly one group is returned for an eligible reviewer of an open signed-file change, the Sign button names that group. The approval still applies to the displayed commit. The comment starts blank, and declining requires a reason.

## Browser examples

In the simulated [desktop](0041/review.png) and [phone](0041/phone.png) review, Ana can sign for appearance. Ben has signed for behavior and accessibility is still waiting. The scan failed. Signing leaves that failure in place.
