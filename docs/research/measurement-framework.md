# Measuring a shared decision

Draft for review · [Hypotheses](hypotheses.md) · [Pilot protocol](pilot-protocol.md) · [Offline pilot report](research-report.md)

The unit of observation is one pair working on one case. The unit of comparison is the pair. A person's contribution can matter without being individually scored or ranked.

## H1 · Can both people reconstruct the commitment?

At the end of deliberation, capture what each partner publicly confirms or disputes. Freeze that account before either answers privately. A facilitator prepares a short reference from the confirmed words, with unresolved items marked explicitly. Keep the source excerpts so a reviewer can challenge the reference. An agent's draft alone cannot establish a commitment.

Two reviewers independently compare the private answers with the reference. Use one point per row only when **both** answers convey the same material meaning as the confirmed account. Accept paraphrases and different personal preferences. Require no particular wording.

| Item | What earns a point | What misses |
| --- | --- | --- |
| Choice | Both identify the action and scope, including any trial or explicit deferral. | One expects rollout everywhere and the other expects a trial. |
| Reason | Both give the intended benefit and the main reason for choosing this option. | Both repeat the requirement without explaining why. |
| Tradeoff | Both identify the material downside or unresolved concern and who bears it. | One believes the concern was resolved when it remains open. |
| Commitment | Both name the person who accepted the next action, the action and who will hear back. | An assigned person never agreed, or each thinks the other will act. |
| Reconsideration | Both describe the agreed trigger or review date and what to reconsider. | “We'll monitor it” with no shared point for action. |

For a completed task, an item left undecided earns zero even when both recognize the gap. Tag it **unspecified** so we can distinguish a missing commitment from poor recall. Tag other misses **conflicting accounts** or **shared error** as appropriate. A reasoned deferral can earn all five points if the pair agrees what evidence is needed, who will get it and when to decide again.

Sum the five items to give a count from 0 to 5 for shared understanding. Always show the five items alongside the count. This count cannot establish decision quality by itself.

### Worked example · fictional

The pair confirms a mobile trial to reduce mistaken selections. They accept the risk of obscuring renewal prices. Alex will report to Sam in a week, when they will decide whether to continue. Sam still prefers a different layout.

Both recall the trial, reason, downside and reporting commitment. Alex recalls the one-week review. Sam thinks the trial continues unless someone complains. Score **1, 1, 1, 1, 0 = 4/5**. Sam's disagreement costs no points. The different expectations about when to act matter.

## H2 · Did the pair use what each person knew?

Each case has two facts distributed separately. Code each fact against the pair's deliberation and confirmed rationale.

| Code | Evidence |
| --- | --- |
| 0 · Absent | Neither person raises the fact, or the pair relies on a materially incorrect version. |
| 1 · Mentioned | Someone states it accurately, but nobody connects it to a consequence. |
| 2 · Used | A person explains how it affects an option, constraint, test or reason to defer. A reasoned decision to accept the risk qualifies. |

Report **facts used out of two** per case. Separately track whether the holder shared the fact, whether a synthesis retained it accurately, and whether either participant corrected an omission. A fact appearing only in agent prose earns no credit.

Compare initial and final proposals. Record a specific change in option, scope, safeguard or test and the contribution that prompted it. Mark attribution unknown if the participants cannot identify it. A team can use both facts and keep its original choice.

### Review the reasoning independently of recall

Give reviewers the complete case information and the decision as it stood at commitment. Withhold outcomes. For each dimension record **supported**, **missing**, or **contradicted**, with a short excerpt or a specific gap.

| Dimension | Evidence for “supported” |
| --- | --- |
| Intent | The pair identifies the affected customer and the problem in observable terms. |
| Evidence | The rationale distinguishes supplied facts from assumptions and identifies a material uncertainty. |
| Alternatives | At least two feasible courses, including waiting where appropriate, are considered against the same goal. |
| Tradeoffs | The pair explains a downside, who bears it, and why the choice remains acceptable or needs more evidence. |

Keep these judgments separate. Two people can understand a weak rationale perfectly. A contradiction of a supplied fact warrants review even at 5/5.

## H3 and H4 · Ownership, voice and effort

- **Ownership and reconsideration.** Report each of the last two H1 items as passes over scorable tasks. Record whether the named person explicitly accepted the obligation. A signature alone cannot supply that evidence.
- **Voice.** Each partner privately rates “I could challenge the proposed decision without a penalty” from 1 (strongly disagree) to 5 (strongly agree), with a skip option. Count tasks with either response at 1 or 2 over tasks with both responses. Report partial responses separately. Review reports of pressure even when a rating is missing.
- **Effort.** Record elapsed minutes from opening the brief to commitment or timeout. Sum each person's active reading, discussion, correction and writing minutes. Ten minutes of joint discussion costs 20 person-minutes. Exclude pure waiting and research questionnaires. Report setup, model latency, cost and retries separately. A missing cost is unknown.
- **Completion.** Report confirmed decisions, explicit deferrals, timeouts and abandoned tasks over all started tasks, by condition. A timeout cannot count as a time saving.

## Review and comparison

1. Two human reviewers practice on a separate case. Agree on examples and freeze the rubric before seeing study data. Remove names, condition labels, formatting and model identifiers where feasible. Ask reviewers to note when they think they recognized a condition.
2. Review independently. Save initial codes and report exact agreements over jointly coded items by measure. Discuss discrepancies against excerpts. A third reviewer resolves remaining disputes or marks them missing. Preserve the reason for each revision.
3. Distinguish an explicit “I don't know” (a miss) from an unanswered research prompt, lost reference or withdrawal (missing). Never infer an answer from a partner. Require all five H1 items for the total. Report available item counts and missing reasons separately.
4. For each pair with both totals, subtract B from C. List the differences, median, range and counts above, at and below zero. For example, C = 4 and B = 3 contributes +1. Repeat for B minus A and C minus A. Use only the pairs available for each contrast and show denominators. Inspect case and position effects. Do not treat 18 tasks from six pairs as 18 independent teams.
5. Apply the same paired approach to facts used and active minutes. For H4 show all completed comparisons, then flag where time fell alongside weaker reasoning, lower recall or lost voice. Show unresolved tasks and missingness beside the results. Avoid a single quality score, team rankings and claims of statistical proof.

## Later field study · did the decision help?

These measures require real adoption and follow-up. Keep them outside the simulated pilot.

- **Predictions.** Before release, record a binary event, population, baseline, threshold, deadline, evidence source, owner and probability from 0 to 1. Freeze the initial prediction and timestamp revisions. Score resolved predictions using the mean of `(probability - outcome)²`, where the outcome is 1 or 0. A 0.7 forecast contributes 0.09 if the event occurs and 0.49 otherwise. Lower is better. Compare with a preselected historical forecast on the same events. Show unresolved counts and, with enough cases, observed rates by probability band.
- **Customer impact.** For a button trial, define a mistaken-selection proxy in advance, such as a selection reversed within ten seconds, per eligible checkout. Validate that proxy with customers. Track renewal-price visibility before selection over eligible small-screen sessions as a possible downside. Record the observation window and comparison group. A passing size check cannot establish either effect.
- **Delegation.** Sample both allowed and refused changes. Independent reviewers apply the rule in force at the time. Report mistaken approvals over reviewed approvals and unnecessary referrals over reviewed referrals. Record severity, reversals and who was affected.
- **Learning.** At the promised review, compare expectations with results and record what changed. Distinguish rework caused by missed information available at the time from revision prompted by genuinely new evidence.
