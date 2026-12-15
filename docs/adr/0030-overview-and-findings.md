# ADR 0030 — From Overview to a decision

The [second UI change](../design/implementation-roadmap.md) gives a reviewer a way to find their work and check its evidence. It builds on [the shared navigation](0029-ui-foundations.md). All actions on Overview are links or read retries. The existing review page still checks eligibility when someone acts.

## Who needs to act?

The pull list identifies open changes to signed files. Show that team list while reading individual reviews two at a time. Each review loads GitHub checks and the base branch policy. A long queue can take time, so the links work during those reads.

Offer a personal action when a known viewer can sign for an outstanding concern and has no counted signature on that review. With multiple signed files, the response combines owner groups across files. Someone who owns appearance for one file may have no authority over another file missing that approval. Keep those reviews in the team queue. Treat missing identity and unavailable GitHub data explicitly.

## What does the evidence establish?

- Show open findings, pending fixes and signed dispositions separately. List up to three verified findings by their latest passing observation. That date may be later than the first verification.
- Keep scan coverage independent of review availability. Count failing observations in the matching bundle, including failures with exceptions. A missing bundle leaves results unknown. A hand test still awaiting a person links to the component and scenario.
- Group findings by component, part, property, scenario, failing run and contract revision. Preserve each finding’s state, key, original requirement ID and link. Use the current contract to identify related properties. If the requirement or kind is no longer present, show its ID in readable form and keep the finding separate.
- The table compares evidence from the last failure. Show related passes from the latest scan separately. A rendered value can pass while the source still uses a hardcoded value.

## Browser examples

The [desktop Overview](0030/overview.png), [phone Overview](0030/phone.png) and [grouped Findings](0030/findings.png) show the same seeded checkout with simulated GitHub responses.
