# 0059 · Fold findings that share a measurement

Date: 2026-12-17
Status: Accepted (Justin asked for the grouping sketch to be built into the Findings screen)

The [large-company day](../research/large-day.md) showed four measurements as 83 open findings in a list 12 screens long. The [sketch](../design/sketches/findings-by-cause/index.html) grouped them. This builds the part of the sketch that rests on recorded data. It revises decision 3 of [0019](0019-drift-and-ledger-screens.md), which gave every finding a row with no grouping. It adds no phase, route, API or stored data, and the screen stays read only.

## Whose decision does it help?

An owner who opens Findings after a shared change breaks many components. They need to see that one thing repeats before they read 67 rows, and they still need to reach each finding.

## Decision

1. **A script decides what folds.** Findings fold together when the same checks failed the same requirement with the same expected and observed values, in more than one component. Related checks from one scan (0040) stay together inside the fold.
2. **One component is not a repeat.** The same failure in two scenarios of one component stays as plain rows. Small projects look as they did.
3. **The fold says what was measured, and no more.** It names the expected and observed values, the check, the requirement, how many components, the count in each state, and whether the findings first failed in the same scan. Timing is shown as evidence. The detail says in words that a matching measurement is not an established cause.
4. **Every finding keeps its row and its link.** A fold is closed until opened. A direct link or a return to a finding opens its fold.
5. **Verified findings stay in their own fold,** as before. A measurement's counts cover the findings that still need attention.
6. **Largest first.** Folds are ordered by open findings and come before the rows that stand alone.

## Left in the sketch

- **An agent's reading of the cause.** Nothing produces one, and INV-4 keeps a model from being the source of a measurement.
- **One decision for a whole group.** The screen has no actions. A fix request or proposal naming many findings needs its own decision.
- **Concern colours and "on my components".** A requirement carries no concern, and Findings does not know the viewer's components.

## Consequences

- With the large-company day, Findings is 2.3 screens tall at 1360 px instead of 12.5, and 4.7 at 390 px instead of 19.2. An opened fold of 70 findings is 11 screens, with no grouping inside it.
- The match is exact. Two components that fail by different amounts for one reason do not fold.
- How to test it: one browser test serves two components with the same failure, and checks the fold's wording, that a lone component does not fold, and that a finding inside is reachable by link.
