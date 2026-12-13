# ADR 0005: Owners for the pilot contract

Date: 2026-12-13
Status: Accepted (Justin)
Phase: decided before P2

## Context

A contract lists GitHub logins for three owner groups: appearance, behavior and accessibility. "Who reviews" was an unchecked decision in the plan. P2 writes the first contract and needs the logins.

## Decision

The pilot is a solo run. The login `justiny` is the only owner in all three groups of `.seam/contracts/plan-card.json`.

## Consequences

- P10's `allowOverlap` setting must be true, as rule S7 already says for the pilot, so one person can count for several groups.
- P10's live exit checks still need a second account or a bot to show that an approval from outside the owners, and one from a bot, count for nothing.
- A solo run tests the machinery and not the teamwork. The pilot report in P19 should say so.
