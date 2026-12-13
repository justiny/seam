# ADR 0006: One assertion kind per requirement

Date: 2026-12-13
Status: Accepted (Justin)
Phase: decided before P2

## Context

The addendum's sample contract has one `padding` requirement with `checks: ["binding", "rendered"]`. P2's table of typed assertion kinds gives `token-binding` and `style-equals-token` their own fields and pass conditions. The plan does not say whether a requirement can carry two kinds.

## Decision

A requirement has exactly one assertion kind. The padding rule is two requirements in `.seam/contracts/plan-card.json`: `padding-binding` (`token-binding`) and `padding-rendered` (`style-equals-token`). The addendum's `checks` array is not carried into the schema.

## Consequences

- The fixture's planted fault produces two findings, one per requirement.
- P8's finding key is `<contract>/<requirement>/<scenario>/<check>`. With one kind per requirement, P8 must say what `<check>` holds.
- A token swapped for an equal literal fails `padding-binding` and passes `padding-rendered`, which is the third acceptance case.
