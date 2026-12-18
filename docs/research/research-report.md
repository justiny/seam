# Reading a decision pilot report

The custodian can rehearse the [pilot protocol](pilot-protocol.md) with one invented pair.

```sh
npx seam research report docs/research/synthetic.json
```

Start with `assigned.CminusB`. In this [example](synthetic.json), adding the synthesis to the worksheet saves six person-minutes and brings a second fact into the reasoning. Both people could reconstruct five items with the worksheet alone. With assistance they could reconstruct three. The reviewers also found a contradiction, and at least one partner felt less able to challenge the proposal. Investigate the discrepancy before calling the faster process an improvement.

## Prepare the export

Use only fictional data in Git. For an approved study, keep **both the input and stdout private** outside the checkout and CI. Small groups and differences can reveal a session even without names. Apply the protocol's consent, withdrawal, deletion and disclosure rules to derived reports too. Remove excluded material before recomputing. Share only reviewed group summaries.

Two people independently apply the [rubric](measurement-framework.md) before conditions are revealed. Keep their initial codes, excerpts, adjudications and revision reasons in the private study workspace. Report exact agreements over jointly coded items separately for recall, facts and reasoning. The command takes the resolved codes. It cannot verify a reference, infer acceptance from a signature or decide whether an answer was accurate.

Use version 1 and the exact keys in the example. Each entry in `pairs` represents a distinct pair, with a unique schedule row (1–6) within block 1 or the optional preplanned block 2 (up to four extra pairs). Include three task slots in chronological order. Use null for an absent slot, preserving the other positions. Omit pairs with no included tasks. Check the assignment against the private log before exporting. The command derives case and condition from the schedule.

| Field | Coding rule |
| --- | --- |
| completion | Use decision, deferral, timeout or abandoned for every started task. |
| accepted | True only for explicit acceptance, false for no acceptance, null if unknown. |
| recall | For decisions and explicit deferrals, code each item as match, unspecified, conflict, sharedError or unknownAnswer (explicit “I don't know”). Only match earns a point. Use unanswered, lost, withdrawn or unresolved for missing evidence. For timeout or abandonment set the whole field to null. |
| facts | Two card codes in order. Use 0 for absent, wrong or agent-only, 1 for accurate mention, 2 for human use, or a missing reason as above. |
| reasoning | Code each dimension as supported, missing (a gap in reasoning), contradicted or unscorable (insufficient records). |
| voice | With both ratings, use low if either is 1 or 2, otherwise clear. Use partial for one response and none for zero. |
| pressure | True for reported pressure regardless of ratings, false for none reported, null if unknown. Investigate every report. |
| active, elapsed | Give two active times excluding waiting and research questions, and one elapsed task time, all in minutes. Use null for each unknown time. |
| delivery | Use received or failed in C and null elsewhere. |

## Check the denominators

- Read completion over all starts by condition, case and position. Read recall and acceptance over completed tasks. Each recall item has its own scorable denominator. Commitment and reconsideration also cover H3. A total requires all five items. Facts used requires both card codes, including for incomplete tasks with evidence. Read low voice over both responses.
- Compare C minus B first, then B minus A and C minus A. Each measure uses only pairs with both values. Missing counts include ineligible pairs. Empty summaries have null medians and limits. Differences are sorted independently, so list positions cannot link measures. Compare the assigned results with the run excluding failed deliveries from C.
- Only completed tasks with both active times enter effort comparisons. For faster pairs, flags can overlap. Review any loss of support or new contradiction on a scorable dimension, lower recall, a shift from clear to low voice, pressure or incomplete evidence. These flags prompt inspection of the source material.
- Review case and order effects, fact sharing and correction, attribution, deviations, setup, reviewer time, latency, cost and retries against the private log. Keep unknown costs unknown. Select a counterexample and record the team's interpretation before changing the study.

The command writes JSON to stdout and stores nothing. Invalid exports return exit 1 and usage mistakes return 2. This descriptive exercise cannot establish customer impact or justify changing delegated authority.
