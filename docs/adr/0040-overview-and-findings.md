# 0040 · Overview and Findings

This implements the first two screen layouts in [ADR 0037](0037-v3-visual-direction.md) using the decision rules in [ADR 0030](0030-overview-and-findings.md).

## Whose decision is it?

Overview counts a review once when the viewer can sign for an outstanding concern. A manual observation says a person is needed but carries no assignment. Those cards belong to the team and link to the relevant scenario in Structure. The review card goes to the proposal, where eligibility is checked again.

## What did the scan establish?

The coverage panel counts failures even when an exception covers them. Each scenario splits those failures into excepted and other failures. Only matching findings from the same scan supply exception labels. A missing or mismatched bundle leaves the measurements unavailable. Incomplete coverage and unconfirmed pending fixes remain explicit on Findings.

A group of verified checks can fold away. If any check in a related group still needs attention, its passing neighbors stay with it. A direct link or a return to a previously focused finding opens its group. The detail preserves the last failure, its build and the separate latest observation.

## Browser examples

The simulated checkout has one personal review, one team hand test and a signed exception. Its padding has two related failures, one with a pending change.

| Screen | Desktop | Phone |
| --- | --- | --- |
| Overview | [1360 px](0040/overview-1360.png) | [390 px](0040/overview-390.png) |
| Findings | [1360 px](0040/findings-1360.png) | [390 px](0040/findings-390.png) |
